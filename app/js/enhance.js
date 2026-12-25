/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Mejora con IA (Real-ESRGAN sobre TensorFlow.js) y enfoque, todo en el equipo. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;

  const TILE = 128;
  const OVERLAP = 12; // Contexto alrededor de cada trozo para que no se noten uniones
  const MODEL_SCALE = 4; // La red siempre amplía 4×; luego se reduce a lo pedido
  const CHANNELS = 64;
  const HIDDEN_LAYERS = 32;
  const MAX_OUTPUT_PIXELS = 36e6;
  const IDLE_TIME = 15000;

  let weights = null;
  let network = null;
  let working = 0;
  let idleTimer;

  /** Los pesos vienen en base64 y media precisión (float16). */
  function decodeWeights(text) {
    const binary = atob(text);
    const values = new Float32Array(binary.length / 2);
    for (let i = 0; i < values.length; i += 1) {
      const half = binary.charCodeAt(i * 2) | (binary.charCodeAt(i * 2 + 1) << 8);
      const sign = half & 0x8000 ? -1 : 1;
      const exponent = (half >> 10) & 31;
      const fraction = half & 1023;
      values[i] = sign * (exponent ? 2 ** (exponent - 15) * (1 + fraction / 1024) : 2 ** -24 * fraction);
    }
    return values;
  }

  /**
   * Monta la red SRVGGNetCompact: convoluciones 3×3 con PReLU y un reordenado
   * final de canales a píxeles, sumado a la imagen ampliada sin más.
   */
  function buildNetwork() {
    let offset = 0;
    const take = (length) => weights.subarray(offset, offset += length);
    const convolution = (inputs, outputs) => ({
      kernel: tf.tidy(() => tf.tensor4d(take(outputs * inputs * 9), [outputs, inputs, 3, 3]).transpose([2, 3, 1, 0])),
      bias: tf.tensor1d(take(outputs)),
    });
    const layers = [];
    for (let i = 0; i <= HIDDEN_LAYERS; i += 1) {
      layers.push({ ...convolution(i ? CHANNELS : 3, CHANNELS), slope: tf.tensor1d(take(CHANNELS)) });
    }
    const last = convolution(CHANNELS, 3 * MODEL_SCALE ** 2);
    // PyTorch agrupa por color y TensorFlow por posición: se reordena una vez.
    const order = tf.tensor1d(Array.from({ length: 3 * MODEL_SCALE ** 2 },
      (_, i) => (i % 3) * MODEL_SCALE ** 2 + Math.floor(i / 3)), 'int32');
    const kernel = last.kernel.gather(order, 3);
    const bias = last.bias.gather(order);
    tf.dispose([last, order]);

    /** `input`: [1, alto, ancho, 3] entre 0 y 1. */
    return (input) => {
      let x = input;
      for (const layer of layers) {
        x = tf.prelu(tf.conv2d(x, layer.kernel, 1, 'same').add(layer.bias), layer.slope);
      }
      const detail = tf.depthToSpace(tf.conv2d(x, kernel, 1, 'same').add(bias), MODEL_SCALE, 'NHWC');
      const [, height, width] = input.shape;
      return detail.add(tf.image.resizeNearestNeighbor(input, [height * MODEL_SCALE, width * MODEL_SCALE]));
    };
  }

  /** Devuelve la red, o null si el equipo no tiene aceleración gráfica. */
  async function loadNetwork() {
    await Caja.loadScript('vendor/tf.min.js');
    await tf.ready();
    if (tf.getBackend() !== 'webgl') return null; // En CPU tardaría demasiado.
    if (!network) {
      await Caja.loadScript('vendor/realesrgan.js');
      weights ??= decodeWeights(Caja.superResolutionWeights);
      delete Caja.superResolutionWeights;
      network = buildNetwork();
    }
    return network;
  }

  /** La red ocupa cientos de MB en la tarjeta gráfica: se devuelven cuando deja de usarse. */
  function freeNetwork() {
    if (working || !network) return;
    network = null;
    const start = tf.findBackendFactory('webgl');
    tf.removeBackend('webgl');
    tf.registerBackend('webgl', start, 2); // La próxima foto la vuelve a arrancar.
  }

  function createCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Caja.UserError(tx('El navegador se quedó sin memoria para esta imagen.'));
    context.imageSmoothingQuality = 'high';
    return { canvas, context };
  }

  /** Amplía por trozos solapados y escribe el resultado sobre `target`. */
  async function upscaleWithNetwork(run, factor, source, target, report) {
    const { width, height } = source.canvas;
    const core = TILE - OVERLAP * 2;
    const columns = Math.ceil(width / core);
    const total = columns * Math.ceil(height / core);
    const reduce = MODEL_SCALE / factor;

    for (let index = 0; index < total; index += 1) {
      const x = (index % columns) * core;
      const y = Math.floor(index / columns) * core;
      const w = Math.min(core, width - x);
      const h = Math.min(core, height - y);
      // La ventana se desplaza en los bordes para medir siempre lo mismo.
      const left = Math.max(0, Math.min(x - OVERLAP, width - TILE));
      const top = Math.max(0, Math.min(y - OVERLAP, height - TILE));
      const input = source.context.getImageData(left, top, Math.min(TILE, width), Math.min(TILE, height));

      const output = tf.tidy(() => {
        const enlarged = run(tf.browser.fromPixels(input, 3).toFloat().div(255).expandDims(0));
        const sized = reduce > 1 ? tf.avgPool(enlarged, reduce, reduce, 'valid') : enlarged;
        return sized.squeeze([0])
          .slice([(y - top) * factor, (x - left) * factor, 0], [h * factor, w * factor, 3])
          .mul(255).clipByValue(0, 255).round();
      });
      const rgb = await output.data();
      output.dispose();

      // El modelo no entiende de transparencia: se conserva la ya escalada.
      const tile = target.context.getImageData(x * factor, y * factor, w * factor, h * factor);
      for (let from = 0, to = 0; from < rgb.length; from += 3, to += 4) {
        tile.data[to] = rgb[from];
        tile.data[to + 1] = rgb[from + 1];
        tile.data[to + 2] = rgb[from + 2];
      }
      target.context.putImageData(tile, x * factor, y * factor);
      await report((index + 1) / total * 0.95);
    }
  }

  /** Máscara de enfoque sobre la luminosidad, para no crear bordes de color. */
  function sharpen({ canvas, context }, amount) {
    const { width, height } = canvas;
    if (!amount || width < 3 || height < 3) return;
    const image = context.getImageData(0, 0, width, height);
    const { data } = image;
    const luma = new Float32Array(width * height);
    for (let i = 0; i < luma.length; i += 1) {
      luma[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    }
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const i = y * width + x;
        const blurred = (luma[i] * 4
          + (luma[i - 1] + luma[i + 1] + luma[i - width] + luma[i + width]) * 2
          + luma[i - width - 1] + luma[i - width + 1] + luma[i + width - 1] + luma[i + width + 1]) / 16;
        const detail = (luma[i] - blurred) * amount;
        if (Math.abs(detail) < 0.75) continue; // No amplifica el ruido de zonas lisas.
        data[i * 4] += detail; // Uint8ClampedArray limita a 0–255.
        data[i * 4 + 1] += detail;
        data[i * 4 + 2] += detail;
      }
    }
    context.putImageData(image, 0, 0);
  }

  /** Devuelve { canvas, usedModel }. `factor`: 1 (solo limpia), 2 o 4. */
  async function enhance(bitmap, { factor, sharpness }, report) {
    const width = bitmap.width * factor;
    const height = bitmap.height * factor;
    if (width * height > MAX_OUTPUT_PIXELS) {
      const megapixels = Math.round(width * height / 1e6);
      throw new Caja.UserError(factor === 1
        ? tx`La imagen es demasiado grande (${megapixels} megapíxeles).`
        : tx`Ya es una imagen grande: ampliada ${factor}× tendría ${megapixels} megapíxeles. Usa un aumento menor.`);
    }

    const target = createCanvas(width, height);
    let source = null;
    working += 1;
    clearTimeout(idleTimer);
    try {
      target.context.drawImage(bitmap, 0, 0, width, height);
      const run = await loadNetwork();
      if (run) {
        source = createCanvas(bitmap.width, bitmap.height);
        source.context.drawImage(bitmap, 0, 0);
        await upscaleWithNetwork(run, factor, source, target, report);
      }
      await report(0.97);
      // Sin IA, al menos se compensa lo que suaviza la ampliación normal.
      sharpen(target, run ? sharpness : Math.max(sharpness, 0.5));
      return { canvas: target.canvas, usedModel: Boolean(run) };
    } catch (error) {
      Caja.freeCanvases(target.canvas);
      throw error;
    } finally {
      Caja.freeCanvases(source?.canvas);
      working -= 1;
      idleTimer = setTimeout(freeNetwork, IDLE_TIME);
    }
  }

  Object.assign(Caja, { enhance });
})(window.Caja);
