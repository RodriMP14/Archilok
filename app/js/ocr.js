/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Reconocimiento de texto en imágenes (OCR) con Tesseract, en español e inglés.
 *
 * Trabaja en un worker para no congelar la página. El worker se crea desde
 * memoria porque en file:// el navegador no deja cargarlo de un archivo.
 */
(function (Caja) {
  'use strict';

  const { tx } = Caja;

  const LANGUAGES = ['spa', 'eng'];
  const MIN_CONFIDENCE = 60; // Por debajo, quizá la hoja esté de lado
  const MIN_WORD_CONFIDENCE = 25; // Manchas y dibujos leídos como letras

  /** Código del worker. Se convierte a texto: no puede usar nada de fuera. */
  function workerMain() {
    let tesseract;
    let api;
    let worn; // El que lee copias gastadas; se prepara la primera vez que hace falta

    async function load({ wasm, languages }) {
      tesseract = await TesseractCore({
        wasmBinary: wasm,
        print() {},
        printErr() {},
        // Hasta el 30 % solo analiza la distribución de la página.
        TesseractProgress: (percent) => postMessage({ progress: Math.max(0, (percent - 30) / 70) }),
      });
      for (const [name, data] of Object.entries(languages)) tesseract.FS.writeFile(`${name}.traineddata`, new Uint8Array(data));
      api = new tesseract.TessBaseAPI();
      if (api.Init(null, Object.keys(languages).join('+'), 1) === -1) throw new Error('Tesseract no pudo cargar los idiomas');
      api.SetVariable('tessedit_pageseg_mode', '3'); // Distribución automática
    }

    function loadWorn(data) {
      tesseract.FS.writeFile('gastado.traineddata', new Uint8Array(data));
      worn = new tesseract.TessBaseAPI();
      if (worn.Init(null, 'gastado', 1) === -1) throw new Error('Tesseract no pudo cargar el lector de copias gastadas');
    }

    function setImage(image, reader = api) {
      tesseract.FS.writeFile('/input', new Uint8Array(image));
      if (reader.SetImageFile(1, 0) === 1) throw new Error('Tesseract no pudo leer la imagen');
    }

    /** Inclinación de las líneas de texto, en radianes. */
    function measureSkew(image) {
      api.SetVariable('tessedit_pageseg_mode', '3'); // Pudo quedar el de leer un solo renglón
      setImage(image);
      api.FindLines();
      return api.GetGradient();
    }

    /** `mode`: 3, distribución automática; 6, un solo bloque de renglones; 7, un solo renglón. */
    function recognize(image, mode, reader) {
      reader.SetVariable('tessedit_pageseg_mode', mode);
      setImage(image, reader);
      reader.Recognize(null);
      return { confidence: reader.MeanTextConf(), blocks: JSON.parse(reader.GetJSONText()).blocks || [] };
    }
    onmessage = async ({ data }) => {
      try {
        if (data.wasm) await load(data);
        if (data.worn) loadWorn(data.worn);
        if (data.skewOf) postMessage({ result: measureSkew(data.skewOf) });
        else postMessage({ result: data.image ? recognize(data.image, data.mode, data.isWorn && worn ? worn : api) : true });
      } catch (error) {
        postMessage({ error: String(error?.message || error) });
      }
    };
  }

  // --- Comunicación con el worker ------------------------------------------------

  // Un motor por página a la vez. Más de tres gastan mucha memoria y apenas aceleran.
  const MAX_ENGINES = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 2) / 2), Math.floor((navigator.deviceMemory || 8) / 2)));
  const IDLE_TIME = 20000;
  const LONG_IDLE_TIME = 120000;
  let engines = []; // { ready: promesa del worker, busy }
  let waiting = [];
  let idleTimer;

  function decodeBase64(text) {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  const gunzip = (bytes) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

  /** Envía un mensaje y espera la respuesta. Si `onProgress` falla (al cancelar), se detiene. */
  function ask(worker, message, onProgress) {
    let timer;
    return new Promise((resolve, reject) => {
      let progress = 0;
      const fail = (error) => {
        worker.terminate();
        engines = engines.filter((engine) => engine.worker !== worker);
        reject(error);
      };
      worker.onerror = (event) => fail(new Error(event.message || 'El reconocimiento de texto se detuvo'));
      worker.onmessage = ({ data }) => {
        if ('progress' in data) progress = data.progress;
        else if (data.error) fail(new Error(data.error));
        else resolve(data.result);
      };
      // A intervalos, y no al recibir mensajes, para poder cancelar en los cálculos largos.
      if (onProgress) timer = setInterval(() => onProgress(progress).catch(fail), 200);
      worker.postMessage(message);
    }).finally(() => clearInterval(timer));
  }

  async function startEngine() {
    for (const file of ['motor', ...LANGUAGES]) await Caja.loadScript(`vendor/ocr-${file}.js`);
    const { core, wasm } = Caja.ocrEngine;
    const url = URL.createObjectURL(new Blob([core, `\n(${workerMain})();`], { type: 'text/javascript' }));
    const worker = new Worker(url);
    const languages = {};
    for (const name of LANGUAGES) languages[name] = await gunzip(decodeBase64(Caja.ocrLanguages[name]));
    Caja.loadWords(languages.spa);
    await ask(worker, { wasm: decodeBase64(wasm), languages });
    URL.revokeObjectURL(url);
    return worker;
  }

  /**
   * El lector de copias gastadas es el de español con otra red, entrenada con letra de máquina
   * borrosa y con motas. Solo se guarda la red: lo demás se toma del archivo de español.
   */
  function withNetwork(spanish, network) {
    const NETWORK = 17; // Parte del archivo: lstm
    const view = new DataView(spanish);
    const count = view.getInt32(0, true);
    const starts = Array.from({ length: count }, (_, i) => Number(view.getBigInt64(4 + i * 8, true)));
    const end = Math.min(...starts.filter((start) => start > starts[NETWORK]));
    const change = network.byteLength - (end - starts[NETWORK]);
    const result = new Uint8Array(spanish.byteLength + change);
    result.set(new Uint8Array(spanish, 0, starts[NETWORK]));
    result.set(new Uint8Array(network), starts[NETWORK]);
    result.set(new Uint8Array(spanish, end), end + change);
    const out = new DataView(result.buffer);
    starts.forEach((start, i) => { if (start > starts[NETWORK]) out.setBigInt64(4 + i * 8, BigInt(start + change), true); });
    return result.buffer;
  }

  const prepared = new WeakSet(); // Motores que ya tienen el lector de copias gastadas

  async function prepareWorn(worker) {
    if (prepared.has(worker)) return;
    await Caja.loadScript('vendor/ocr-gastado.js');
    const [spanish, network] = await Promise.all([Caja.ocrLanguages.spa, Caja.ocrWorn].map((text) => gunzip(decodeBase64(text))));
    await ask(worker, { worn: withNetwork(spanish, network) });
    prepared.add(worker);
  }

  /** Reserva un motor libre (o arranca otro) mientras dura `work`. */
  async function withEngine(work) {
    if (!window.Worker || !window.DecompressionStream) {
      throw new Caja.UserError(tx('Este navegador no puede reconocer texto. Actualízalo o usa Chrome o Edge.'));
    }
    while (!hasRoom()) await new Promise((resolve) => waiting.push(resolve));
    return useEngine(work);
  }

  const hasRoom = () => engines.length < MAX_ENGINES || engines.some(({ busy }) => !busy);

  /** Ocupa un motor mientras dura `work`. Hay que comprobar antes que queda sitio. */
  async function useEngine(work) {
    let engine = engines.find(({ busy }) => !busy);
    if (!engine) {
      engine = { ready: startEngine(), worker: null };
      engines.push(engine);
    }
    engine.busy = true;
    try {
      try {
        engine.worker = await engine.ready;
      } catch (error) {
        engines = engines.filter((other) => other !== engine);
        console.error(error);
        throw new Caja.UserError(tx('No se pudo iniciar el reconocimiento de texto en este navegador.'));
      }
      return await work(engine.worker);
    } finally {
      engine.busy = false;
      waiting.shift()?.();
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        freeEngines(1);
        idleTimer = setTimeout(() => freeEngines(0), LONG_IDLE_TIME);
      }, IDLE_TIME);
    }
  }

  /** Espera a que acaben todos, aunque alguno falle: un motor no se suelta con trabajo a medias. */
  async function waitAll(tasks) {
    const ends = await Promise.allSettled(tasks);
    const failure = ends.find(({ status }) => status === 'rejected');
    if (failure) throw failure.reason;
    return ends.map(({ value }) => value);
  }

  /**
   * Reparte los trabajos de una hoja entre su motor y los que estén libres. Devuelve
   * `run(job)`, que da el resultado de `job(worker)`; el orden de llegada no cambia lo que se lee.
   */
  function createCrew(worker) {
    const queue = [];
    let isMainBusy = false;
    let helpers = 0;
    const drain = async (one) => { while (queue.length) await queue.shift()(one); };
    const wake = () => {
      if (!isMainBusy) {
        isMainBusy = true;
        drain(worker).finally(() => { isMainBusy = false; });
      } else if (queue.length > helpers && !waiting.length && hasRoom()) {
        helpers += 1;
        // Si no arranca otro motor, lo hace todo el de la hoja.
        useEngine(drain).catch((error) => console.warn('Sin motor de apoyo:', error)).finally(() => { helpers -= 1; });
      }
    };
    return (job) => new Promise((resolve, reject) => {
      queue.push((one) => job(one).then(resolve, reject));
      wake();
    });
  }

  /** Al terminar se queda uno listo un rato; los demás devuelven su memoria. */
  function freeEngines(keep) {
    if (engines.some(({ busy }) => busy)) return;
    engines.splice(keep).forEach(({ worker }) => worker?.terminate());
  }

  // --- Preparación de la página ----------------------------------------------------

  // Medidas en píxeles a 300 ppp.
  const RADIUS = 40; // Entorno con el que se compara cada píxel
  const MAX_THICKNESS = 9; // Más grueso no es una línea, es parte de una letra o un dibujo
  const MIN_HORIZONTAL = 45;
  const SURE_LENGTH = 80; // Más corta, solo es línea si no toca ninguna letra
  const MIN_VERTICAL = 130;
  const TILE = 32; // Cuadros para buscar fotos

  function turned(canvas, degrees) {
    const angle = degrees * Math.PI / 180;
    const copy = document.createElement('canvas');
    const sideways = Math.abs(degrees) % 180 === 90;
    copy.width = sideways ? canvas.height : canvas.width;
    copy.height = sideways ? canvas.width : canvas.height;
    const context = copy.getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, copy.width, copy.height);
    context.translate(copy.width / 2, copy.height / 2);
    context.rotate(angle);
    context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    context.resetTransform(); // Lo que se borre después va en las medidas de la hoja
    return copy;
  }

  /** Luz de cada píxel y luz media de su entorno. */
  function readLight(canvas) {
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
    const light = new Uint8Array(width * height);
    for (let i = 0; i < light.length; i += 1) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const top = Math.max(r, g, b);
      const low = Math.min(r, g, b);
      // Un marcatextos es claro y de color vivo: para leer, es papel. La tinta de color es más oscura.
      light[i] = top > 200 && low > 90 && top - low > 25 ? top : r * 0.3 + g * 0.59 + b * 0.11;
    }

    const sums = new Float64Array((width + 1) * (height + 1));
    for (let y = 0; y < height; y += 1) {
      let row = 0;
      for (let x = 0; x < width; x += 1) {
        row += light[y * width + x];
        sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1] + row;
      }
    }
    const around = new Uint8Array(width * height);
    for (let y = 0; y < height; y += 1) {
      const top = Math.max(0, y - RADIUS) * (width + 1);
      const bottom = Math.min(height, y + RADIUS + 1) * (width + 1);
      const rows = (bottom - top) / (width + 1);
      for (let x = 0; x < width; x += 1) {
        const left = Math.max(0, x - RADIUS);
        const right = Math.min(width, x + RADIUS + 1);
        around[y * width + x] = (sums[bottom + right] - sums[bottom + left] - sums[top + right] + sums[top + left]) / (rows * (right - left));
      }
    }
    return { width, height, light, around };
  }

  /**
   * Busca líneas rectas finas. `along` y `across` son los pasos entre píxeles a
   * lo largo y a lo ancho, así que sirve para horizontales y verticales.
   * Devuelve trazos { position, from, to } y apunta sus píxeles en `mask`.
   */
  function findStrokes(dark, { length, count, along, across, minimum }, mask) {
    const strokes = [];
    const isThin = (index, position) => {
      let thickness = 1;
      for (let p = position - 1, i = index - across; p >= 0 && dark[i]; p -= 1, i -= across) if ((thickness += 1) > MAX_THICKNESS) return false;
      for (let p = position + 1, i = index + across; p < count && dark[i]; p += 1, i += across) if ((thickness += 1) > MAX_THICKNESS) return false;
      return true;
    };
    for (let position = 0; position < count; position += 1) {
      let from = -1;
      let last = -10;
      for (let i = 0; i <= length + 4; i += 1) {
        if (i < length && dark[position * across + i * along]) {
          if (from < 0) from = i;
          last = i;
        } else if (from >= 0 && i - last > 3) {
          if (last - from >= minimum) {
            const marked = [];
            for (let k = from; k <= last; k += 1) {
              const index = position * across + k * along;
              // Donde una letra cruza la línea, la letra se queda.
              if (!dark[index] || isThin(index, position)) marked.push(index);
            }
            if (marked.length >= (last - from) * (last - from < SURE_LENGTH ? 0.97 : 0.6)) {
              strokes.push({ position, from, to: last });
              for (const index of marked) if (dark[index]) mask[index] = 1;
            }
          }
          from = -1;
        }
      }
    }
    return joinStrokes(strokes);
  }

  /** Junta las filas de píxeles, y los tramos seguidos, de una misma línea. */
  function joinStrokes(strokes) {
    let lines = [];
    for (const { position, from, to } of strokes) {
      const touches = (l) => position - l.last <= 6 && from <= l.to + 15 && to >= l.from - 15;
      // Un tramo puede ser el que une otros dos que parecían sueltos.
      const joined = lines.filter(touches);
      lines = lines.filter((l) => !joined.includes(l));
      lines.push({
        first: Math.min(position, ...joined.map((l) => l.first)), last: position,
        from: Math.min(from, ...joined.map((l) => l.from)), to: Math.max(to, ...joined.map((l) => l.to)),
      });
    }
    return lines.map(({ first, last, from, to }) => ({ position: (first + last) / 2, from, to }));
  }

  /** Zonas grandes sin papel a la vista: fotos y dibujos. */
  function findPictures({ width, height, light }) {
    const histogram = new Uint32Array(256);
    for (let i = 0; i < light.length; i += 7) histogram[light[i]] += 1;
    let paper = 255;
    for (let seen = 0; paper > 0 && seen < light.length / 7 * 0.2; paper -= 1) seen += histogram[paper];

    const columns = Math.floor(width / TILE);
    const rows = Math.floor(height / TILE);
    const filled = new Uint8Array(columns * rows);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        let count = 0;
        for (let y = 0; y < TILE; y += 4) {
          for (let x = 0; x < TILE; x += 4) if (light[(row * TILE + y) * width + column * TILE + x] < paper * 0.82) count += 1;
        }
        if (count > 64 * 0.6) filled[row * columns + column] = 1;
      }
    }

    const pictures = [];
    for (let start = 0; start < filled.length; start += 1) {
      if (filled[start] !== 1) continue;
      const box = { x0: columns, y0: rows, x1: 0, y1: 0 };
      const pending = [start];
      let tiles = 0;
      filled[start] = 2;
      while (pending.length) {
        const tile = pending.pop();
        const x = tile % columns;
        const y = (tile - x) / columns;
        tiles += 1;
        Object.assign(box, { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x + 1), y1: Math.max(box.y1, y + 1) });
        const near = [x > 0 && tile - 1, x < columns - 1 && tile + 1, y > 0 && tile - columns, y < rows - 1 && tile + columns];
        for (const next of near) if (next !== false && filled[next] === 1) { filled[next] = 2; pending.push(next); }
      }
      const isBig = box.x1 - box.x0 >= 5 && box.y1 - box.y0 >= 5 && tiles > (box.x1 - box.x0) * (box.y1 - box.y0) * 0.4;
      // El borde cae a medio cuadro: se deja un margen.
      if (isBig) {
        pictures.push({
          x0: Math.max(0, (box.x0 - 0.7) * TILE), y0: Math.max(0, (box.y0 - 0.7) * TILE),
          x1: Math.min(width, (box.x1 + 0.7) * TILE), y1: Math.min(height, (box.y1 + 0.7) * TILE),
        });
      }
    }
    return pictures;
  }

  /** Copia limpia para Tesseract: fondo parejo y sin líneas, que le estorban. */
  function prepare(canvas) {
    const page = readLight(canvas);
    const { width, height, light, around } = page;
    const darkerThan = (ratio) => {
      const result = new Uint8Array(light.length);
      for (let i = 0; i < result.length; i += 1) if (light[i] < around[i] * ratio) result[i] = 1;
      return result;
    };
    const dark = darkerThan(0.78);
    const mask = new Uint8Array(width * height);
    const across = { length: width, count: height, along: 1, across: width };
    const horizontal = findStrokes(dark, { ...across, minimum: MIN_HORIZONTAL }, mask);
    // Las rayas muy tenues no estorban, pero pueden ser huecos por rellenar.
    const faint = findStrokes(darkerThan(0.84), { ...across, minimum: SURE_LENGTH }, new Uint8Array(mask.length))
      .filter(({ position, from, to }) => !horizontal.some((line) => Math.abs(line.position - position) < 12 && line.to - line.from > (to - from) * 0.8 && line.from < to && line.to > from));
    const vertical = findStrokes(dark, { length: height, count: width, along: width, across: 1, minimum: MIN_VERTICAL }, mask);

    const clean = document.createElement('canvas');
    clean.width = width;
    clean.height = height;
    const context = clean.getContext('2d');
    const image = context.createImageData(width, height);
    const isLine = (x, y) => {
      // Un píxel de más a cada lado: el borde de la línea es gris.
      for (let dy = -2; dy <= 2; dy += 1) if (mask[(y + dy) * width + x] || mask[y * width + x + dy]) return true;
      return false;
    };
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = y * width + x;
        const isOnLine = isLine(x, y);
        const value = !dark[i] || isOnLine ? Math.min(255, light[i] / Math.max(90, around[i]) * 285) : light[i] / Math.max(90, around[i]) * 255;
        const shown = isOnLine && around[i] >= 90 ? 255 : value;
        image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = shown;
        image.data[i * 4 + 3] = 255;
      }
    }
    const ink = dark.map((value, i) => (mask[i] ? 0 : value));
    // Letras blancas sobre una franja oscura: se invierten, porque así no se leen.
    for (const { x0, y0, x1, y1, density } of findBlobs({ ink, width, height }).blobs.slice(1)) {
      if (density < 0.5 || y1 - y0 < 30 || y1 - y0 > 130 || x1 - x0 < (y1 - y0) * 2.5) continue;
      // Una franja tiene un borde lleno (el otro puede venir gastado); unas letras pegadas, no.
      const filled = (y) => ink.subarray(y * width + x0, y * width + x1).reduce((sum, value) => sum + value, 0) / (x1 - x0);
      const edge = (from) => Math.max(...[2, 4, 6, 8].map((inset) => filled(from < 0 ? y1 - 1 - inset : y0 + inset)));
      if (Math.max(edge(1), edge(-1)) < 0.9 || Math.min(edge(1), edge(-1)) < 0.4) continue;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const i = y * width + x;
          image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = Math.max(0, Math.min(255, 330 - light[i] * 1.5));
        }
      }
    }
    context.putImageData(image, 0, 0);
    return { clean, width, height, ink, mask, horizontal, vertical, faint, pictures: findPictures(page) };
  }

  /**
   * Relleno de guiones («- - - -») de las escrituras: rayitas iguales, seguidas y a la misma
   * distancia. Leído como texto salen palabras inventadas («heme meme»). Devuelve
   * [{ x0, x1, y0, y1 }]: de dónde a dónde va cada tira (y0 a la izquierda, y1 a la derecha).
   */
  function findLeaders(page) {
    const { blobs } = findBlobs(page);
    const specks = blobs.filter((blob) => blob && Math.max(blob.x1 - blob.x0, blob.y1 - blob.y0) <= SPECK).length;
    const minimum = specks > 1500 ? 10 : 5; // Entre muchas motas, unas pocas pueden alinearse por azar
    const middleY = ({ y0, y1 }) => (y0 + y1) / 2;
    /** Un subrayado gastado también son rayitas, pero lleva letras encima. */
    const isUnderline = (run) => {
      let [count, total] = [0, 0];
      const [first, last] = [run[0], run.at(-1)];
      for (let x = first.x0; x < last.x1; x += 2) {
        const y = Math.round(middleY(first) + (middleY(last) - middleY(first)) * (x - first.x0) / (last.x1 - first.x0));
        for (let up = 8; up <= 18; up += 2) { total += 1; count += page.ink[(y - up) * page.width + x] || 0; }
      }
      return count > total * 0.06;
    };
    const dashes = blobs.filter((blob) => {
      if (!blob) return false;
      const [across, down] = [blob.x1 - blob.x0, blob.y1 - blob.y0];
      return across >= 6 && across <= 36 && down <= 12 && across >= down * 1.3;
    }).sort((a, b) => a.x0 - b.x0);
    const used = new Set();
    const leaders = [];
    dashes.forEach((first, start) => {
      if (used.has(first)) return;
      const run = [first];
      let step = 0;
      for (let i = start + 1; i < dashes.length; i += 1) {
        const last = run.at(-1);
        const dash = dashes[i];
        const distance = dash.x0 - last.x0;
        if (distance > (step ? step * 2.4 : 70)) break; // Puede faltar una
        if (used.has(dash) || dash.x0 - last.x1 < 3 || Math.abs(middleY(dash) - middleY(last)) > 5) continue;
        if (Math.abs((dash.x1 - dash.x0) - (last.x1 - last.x0)) > 12) continue;
        run.push(dash);
        step = medianOf(run.slice(1).map(({ x0 }, n) => x0 - run[n].x0));
      }
      const steps = run.slice(1).map(({ x0 }, n) => x0 - run[n].x0);
      if (run.length < minimum || steps.filter((value) => Math.abs(value / step - 1) < 0.3).length < steps.length * 0.75 || isUnderline(run)) return;
      run.forEach((dash) => used.add(dash));
      leaders.push({ x0: first.x0, x1: run.at(-1).x1, y0: middleY(first), y1: middleY(run.at(-1)), step, dashes: run });
    });
    // Una mota o un doblez puede partir la tira en dos.
    return leaders.sort((a, b) => a.x0 - b.x0).reduce((joined, leader) => {
      const before = joined.find((other) => leader.x0 > other.x0 && leader.x0 - other.x1 < leader.step * 5 && Math.abs(leader.y0 - other.y1) < 8);
      if (before) Object.assign(before, { x1: Math.max(before.x1, leader.x1), y1: leader.y1, dashes: [...before.dashes, ...leader.dashes] });
      else joined.push(leader);
      return joined;
    }, []);
  }

  /** Quita las tiras de guiones de la copia limpia y de la tinta. */
  function eraseLeaders(clean, { ink, width, height }, leaders) {
    const context = clean.getContext('2d');
    context.fillStyle = '#fff';
    for (const { x0, y0, x1, y1 } of leaders.flatMap(({ dashes }) => dashes)) {
      context.fillRect(x0 - 3, y0 - 3, x1 - x0 + 6, y1 - y0 + 6);
      for (let y = Math.max(0, y0 - 2); y < Math.min(height, y1 + 2); y += 1) ink.fill(0, y * width + Math.max(0, x0 - 2), y * width + Math.min(width, x1 + 2));
    }
  }

  /** Descarta lo que se leyó encima de las tiras de guiones. */
  function cutLeaders(lines, leaders) {
    if (!leaders.length) return lines;
    const isDash = ({ bbox }) => {
      const [x, y] = [(bbox.x0 + bbox.x1) / 2, (bbox.y0 + bbox.y1) / 2];
      return leaders.some(({ x0, x1, y0, y1 }) => x > x0 - 6 && x < x1 + 6 && Math.abs(y0 + (y1 - y0) * (x - x0) / (x1 - x0) - y) < 22);
    };
    return lines.map((line) => ({
      ...line,
      words: line.words.flatMap((word) => {
        const symbols = word.symbols?.length ? word.symbols : [word];
        const kept = symbols.filter((symbol) => !isDash(symbol));
        if (kept.length === symbols.length) return [word];
        if (!kept.some(({ text }) => /[\p{L}\p{N}.,:;]/u.test(text))) return [];
        const bbox = kept.map((symbol) => symbol.bbox).reduce(joinBoxes);
        return [{ ...word, symbols: kept, text: kept.map(({ text }) => text).join(''), bbox, confidence: Math.min(word.confidence, 70) }];
      }),
    })).filter(({ words }) => words.length);
  }

  /** Pone cada tira de guiones en su renglón, como una sola palabra marcada con `leader`. */
  function addLeaders(lines, leaders) {
    const rows = lines.map((line) => ({ line, height: medianOf(line.words.map(({ bbox }) => bbox.y1 - bbox.y0)) }));
    const baseAt = ({ baseline }, x) => baseline.y0 + (baseline.y1 - baseline.y0) / ((baseline.x1 - baseline.x0) || 1) * (x - baseline.x0);
    const added = [];
    for (const { x0, x1, y0, y1, dashes } of leaders) {
      const gap = medianOf(dashes.slice(1).map((dash, i) => dash.x0 - dashes[i].x1)) || 0;
      const word = { text: '- - -', confidence: 100, symbols: [], leader: true, gap, bbox: { x0, x1, y0: Math.min(y0, y1) - 4, y1: Math.max(y0, y1) + 4 } };
      const away = ({ line, height }) => {
        const [left, right] = [Math.min(...line.words.map(({ bbox }) => bbox.x0)), Math.max(...line.words.map(({ bbox }) => bbox.x1))];
        // Se compara junto al texto: lejos de él, la inclinación del renglón engaña.
        const isAfter = x0 + x1 > left + right;
        const x = isAfter ? Math.max(x0, Math.min(x1, right)) : Math.min(x1, Math.max(x0, left));
        const up = (baseAt(line, x) - (isAfter ? y0 : y1)) / height;
        return up > -0.3 && up < 1 ? Math.abs(up - 0.35) : Infinity;
      };
      const best = rows.reduce((least, row) => (away(row) < away(least) ? row : least), rows[0]);
      if (best && away(best) < Infinity) {
        // Lo que se leyó con dudas encima de la tira son restos de guiones.
        best.line.words = best.line.words.filter(({ bbox, confidence, leader }) => leader || confidence >= 60 || bbox.x0 + bbox.x1 < x0 * 2 || bbox.x0 + bbox.x1 > x1 * 2);
        best.line.words.push(word);
      } else added.push({ words: [word], bbox: word.bbox, baseline: { x0, x1, y0: y0 + 8, y1: y1 + 8 } });
    }
    for (const { line } of rows) {
      line.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
      line.words.forEach((word, i) => {
        // Los guiones cierran la frase: lo de antes es un punto, y un guion pegado es del relleno.
        const next = line.words[i + 1];
        if (next?.leader) {
          word.text = word.text.replace(/,(-?)$/, '.$1');
          // «lo siguiente:- - - -»: el primer guion va pegado a la frase.
          if (line.words[0].leader) word.text = word.text.replace(/(\p{Lu})-$/u, '$1');
          if (/[.:]$/.test(word.text) && next.bbox.x0 - word.bbox.x1 < next.gap * 0.8) word.text += '-';
        }
        if (line.words[i - 1]?.leader) word.text = word.text.replace(/^-+(?=\p{L})/u, '');
      });
    }
    return [...lines, ...added];
  }

  const SPECK = 8; // Píxeles a 300 ppp: más pequeño que un punto o una tilde

  /** Fotocopia sucia: hay más motas que letras. Las borra de `clean` y suaviza los trazos rotos. */
  function removeSpecks(clean, page) {
    const { blobs, labels, columns } = findBlobs(page);
    const isSpeck = blobs.map((blob) => Boolean(blob) && Math.max(blob.x1 - blob.x0, blob.y1 - blob.y0) <= SPECK);
    const count = isSpeck.filter(Boolean).length;
    if (count < 1500 || count < blobs.length * 0.5) return false;
    const { width, height } = clean;
    const context = clean.getContext('2d');
    const image = context.getImageData(0, 0, width, height);
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const id = labels[Math.min(y >> 1, (height >> 1) - 1) * columns + Math.min(x >> 1, columns - 1)];
        if (!id || !isSpeck[id]) continue;
        // Un píxel más alrededor: el borde de la mota es gris.
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const i = (y + dy) * width + x + dx;
            const near = labels[Math.min((y + dy) >> 1, (height >> 1) - 1) * columns + Math.min((x + dx) >> 1, columns - 1)];
            if (near && !isSpeck[near]) continue;
            image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = 255;
          }
        }
      }
    }
    context.putImageData(image, 0, 0);
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    copy.getContext('2d').drawImage(clean, 0, 0);
    context.filter = 'blur(1.5px)';
    context.drawImage(copy, 0, 0);
    context.filter = 'none';
    copy.width = 0;
    return true;
  }

  /** ¿Hoja vacía? Se mira en pequeño: es rápido y las motas desaparecen. */
  function isBlank(canvas) {
    const small = document.createElement('canvas');
    small.width = Math.ceil(canvas.width / 4);
    small.height = Math.ceil(canvas.height / 4);
    small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
    const { light, around } = readLight(small);
    small.width = 0;
    return light.reduce((sum, value, i) => sum + (value < around[i] * 0.85 ? 1 : 0), 0) < 15;
  }

  // --- Dibujos y negritas ----------------------------------------------------------

  /** Manchas de tinta unidas. Se buscan a la mitad de tamaño; las medidas son de la hoja. */
  function findBlobs({ ink, width, height }) {
    const columns = width >> 1;
    const rows = height >> 1;
    const labels = new Int32Array(columns * rows); // 0: papel, -1: tinta sin visitar
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < columns; x += 1) {
        const i = y * 2 * width + x * 2;
        if (ink[i] || ink[i + 1] || ink[i + width] || ink[i + width + 1]) labels[y * columns + x] = -1;
      }
    }
    const blobs = [null];
    const pending = [];
    for (let start = 0; start < labels.length; start += 1) {
      if (labels[start] !== -1) continue;
      const id = blobs.length;
      const blob = { id, x0: columns, y0: rows, x1: 0, y1: 0, area: 0 };
      labels[start] = id;
      pending.push(start);
      while (pending.length) {
        const i = pending.pop();
        const x = i % columns;
        const y = (i - x) / columns;
        blob.area += 1;
        if (x < blob.x0) blob.x0 = x;
        if (x >= blob.x1) blob.x1 = x + 1;
        if (y < blob.y0) blob.y0 = y;
        if (y >= blob.y1) blob.y1 = y + 1;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(rows - 1, y + 1); ny += 1) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(columns - 1, x + 1); nx += 1) {
            const next = ny * columns + nx;
            if (labels[next] === -1) { labels[next] = id; pending.push(next); }
          }
        }
      }
      blob.density = blob.area / ((blob.x1 - blob.x0) * (blob.y1 - blob.y0));
      for (const side of ['x0', 'y0', 'x1', 'y1']) blob[side] *= 2;
      blobs.push(blob);
    }
    return { blobs, labels, columns };
  }

  const joinBoxes = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
  const areNear = (a, b, gap) => a.x0 - gap < b.x1 && b.x0 - gap < a.x1 && a.y0 - gap < b.y1 && b.y0 - gap < a.y1;
  const contains = (a, b, gap) => b.x0 >= a.x0 - gap && b.x1 <= a.x1 + gap && b.y0 >= a.y0 - gap && b.y1 <= a.y1 + gap;
  const medianOf = (values) => values.sort((a, b) => a - b)[values.length >> 1];

  /**
   * Logos, sellos y firmas: tinta demasiado grande para ser letras y que no se leyó
   * como texto. Lo que cruzan o rodean se queda en el dibujo, porque leído saldría mal.
   * Devuelve { drawings, lines, clear, taken }: cada dibujo lleva en `erase` el texto que
   * sí se lee; `clear` añade lo que está dentro de un dibujo sin que nada lo cruce, y
   * `taken` es la parte del texto (de 0 a 1) que se quedó en los dibujos.
   */
  function findDrawings(page, lines, column, isCopy = false) {
    const { width, height, vertical, horizontal } = page;
    const { blobs, labels, columns } = findBlobs(page);
    const words = lines.flatMap((line) => line.words);
    const good = words.filter(({ text, confidence }) => confidence >= 75 && /[\p{L}\p{N}]{2}/u.test(text));
    const letter = medianOf(good.map(({ bbox }) => bbox.y1 - bbox.y0)) || 36;
    const tall = letter * 2.1;
    const gap = letter * 0.8;

    const isPageEdge = ({ x0, y0, x1, y1 }) => (x0 < 8 || y0 < 8 || x1 > width - 8 || y1 > height - 8) && (x1 - x0 < width * 0.03 || y1 - y0 < height * 0.03);
    const isThin = ({ x0, y0, x1, y1 }) => Math.min(x1 - x0, y1 - y0) < 14 && Math.max(x1 - x0, y1 - y0) > letter * 2;
    // En un texto corrido, lo que se lee como palabra no es parte de un dibujo, aunque se lea con dudas.
    const read = column ? words.filter(({ text, confidence }) => confidence >= 40 && /[\p{L}\p{N}]{2}/u.test(text)) : good;
    const loose = blobs.slice(1).filter((blob) => Math.max(blob.x1 - blob.x0, blob.y1 - blob.y0) >= 6 && !isPageEdge(blob) && !isThin(blob)
      && !read.some(({ bbox }) => contains(bbox, blob, 4 + (bbox.y1 - bbox.y0) * 0.15)));
    const isTable = ({ x0, y0, x1, y1, density }) => density < 0.15
      && vertical.filter((v) => v.position > x0 - 9 && v.position < x1 + 9 && v.from < y1 && v.to > y0).length > 2
      && horizontal.filter((h) => h.position > y0 - 9 && h.position < y1 + 9 && h.from < x1 && h.to > x0).length > 1;
    /** Un recuadro alrededor de texto normal no es un dibujo. */
    const isFrame = (blob) => {
      if (blob.density > 0.2) return false;
      let near = 0;
      for (let y = blob.y0 >> 1; y < blob.y1 >> 1; y += 1) {
        const isBorder = y * 2 < blob.y0 + 24 || y * 2 >= blob.y1 - 24;
        for (let x = blob.x0 >> 1; x < blob.x1 >> 1; x += 1) {
          if (labels[y * columns + x] === blob.id && (isBorder || x * 2 < blob.x0 + 24 || x * 2 >= blob.x1 - 24)) near += 1;
        }
      }
      return near > blob.area * 0.75;
    };
    const big = loose.filter((blob) => blob.y1 - blob.y0 >= tall && blob.x1 - blob.x0 >= tall * 0.5 && !isTable(blob));
    const frames = big.filter(isFrame);
    const seeds = big.filter((blob) => !frames.includes(blob));
    const stamps = frames.filter((frame) => (frame.x1 - frame.x0) * (frame.y1 - frame.y0) < width * height * 0.2 && seeds.some((seed) => areNear(frame, seed, 0)));
    const drawn = new Set([...seeds, ...stamps].map(({ id }) => id));

    // Trozos de línea: un sello y una firma lejanos pueden venir en la misma.
    const parts = lines.flatMap((line) => {
      const groups = [];
      for (const word of [...line.words].sort((a, b) => a.bbox.x0 - b.bbox.x0)) {
        const last = groups.at(-1);
        if (last && word.bbox.x0 - last.box.x1 < letter * 1.6) { last.words.push(word); last.box = joinBoxes(last.box, word.bbox); } else groups.push({ words: [word], box: word.bbox });
      }
      return groups;
    });
    const isCrossed = ({ bbox }) => {
      let count = 0;
      for (let y = bbox.y0 >> 1; y < bbox.y1 >> 1; y += 1) for (let x = bbox.x0 >> 1; x < bbox.x1 >> 1; x += 1) if (drawn.has(labels[y * columns + x])) count += 1;
      return count * 4 > (bbox.x1 - bbox.x0) * (bbox.y1 - bbox.y0) * 0.015;
    };
    for (const part of parts) part.isCrossed = part.words.some(isCrossed);
    const isInside = ({ box }, area) => {
      const across = Math.min(box.x1, area.x1) - Math.max(box.x0, area.x0);
      const down = Math.min(box.y1, area.y1) - Math.max(box.y0, area.y0);
      return down > (box.y1 - box.y0) * 0.5 && across > (box.x1 - box.x0) * 0.5;
    };

    /** Un nombre en letras grandes pegado a un emblema es parte del logo. */
    const isLogotype = ({ words: own, box }, area) => own.some(({ bbox }) => bbox.y1 - bbox.y0 >= tall)
      && Math.min(box.y1, area.y1) - Math.max(box.y0, area.y0) > (box.y1 - box.y0) * 0.5 && areNear(box, area, letter * 1.5);

    let areas = [...seeds, ...stamps].map((blob) => joinBoxes(blob, blob));
    let scraps = loose.filter(({ id }) => !drawn.has(id));
    let rest = parts;
    for (let changed = true; changed;) {
      changed = false;
      const merged = [];
      for (let area of areas) {
        for (let i = merged.length - 1; i >= 0; i -= 1) {
          if (areNear(area, merged[i], gap)) { area = joinBoxes(area, merged[i]); merged.splice(i, 1); i = merged.length; changed = true; }
        }
        merged.push(area);
      }
      areas = merged;
      const absorb = (items, boxOf, belongs) => items.filter((item) => {
        const i = areas.findIndex((area) => belongs(item, area));
        if (i < 0) return true;
        areas[i] = joinBoxes(areas[i], boxOf(item));
        changed = true;
        return false;
      });
      scraps = absorb(scraps, (blob) => blob, (blob, area) => areNear(blob, area, gap));
      // En un texto corrido, un sello encima no se lleva palabras: podría ser un importe o un nombre.
      if (!column) rest = absorb(rest, ({ box }) => box, (part, area) => (part.isCrossed && areNear(part.box, area, 0)) || isInside(part, area) || isLogotype(part, area));
    }

    // Un dibujo que cruza la mayor parte del texto es una marca de fondo: el texto manda.
    const lettersIn = (some) => some.reduce((sum, { words: own }) => sum + own.reduce((n, word) => n + (good.includes(word) ? word.text.length : 0), 0), 0);
    const limit = lettersIn(parts) * 0.5;
    areas = areas.filter((area) => {
      const taken = parts.filter((part) => !rest.includes(part) && isInside(part, area));
      if (lettersIn(taken) <= limit) return true;
      rest.push(...taken);
      return false;
    });

    // Las sombras de la fotocopia se juntan en un dibujo enorme que no dice nada.
    if (column) areas = areas.filter((area) => (area.x1 - area.x0) * (area.y1 - area.y0) < width * height * 0.12);

    if (!isCopy && !page.isWorn) {
      const isLong = ({ words: own, box }) => column && own.length > 3 && box.x1 - box.x0 > (column.x1 - column.x0) * 0.6;
      const hasText = (area) => rest.some((part) => isLong(part) && part.box.y0 < area.y1 - letter * 0.5 && part.box.y1 > area.y0 + letter * 0.5);
      // Junto a una firma o dentro de una foto, lejos de los renglones, lo que se lee mal es parte del dibujo.
      const isPhoto = (area) => page.pictures.some((box) => contains(area, box, letter * 1.5) || contains(box, area, letter * 1.5));
      areas = areas.map((area) => {
        if (hasText(area)) return area;
        let box = area;
        rest = rest.filter((part) => {
          const isPart = (areNear(part.box, area, 0) && part.words.every(({ confidence }) => confidence < 60)) || (isPhoto(area) && isInside(part, area));
          if (isPart) box = joinBoxes(box, part.box);
          return !isPart;
        });
        return box;
      });
      // Un logo de trazos sueltos o una palabra que no se pudo leer: mejor como imagen que perderlos.
      let groups = scraps.filter((blob) => Math.max(blob.x1 - blob.x0, blob.y1 - blob.y0) > letter * 0.3 && !areas.some((area) => areNear(area, blob, 0)));
      if (groups.length > 2000) groups = [];
      groups = groups.map(({ x0, y0, x1, y1, area }) => ({ x0, y0, x1, y1, area: area * 4 }));
      for (let i = 0; i < groups.length; i += 1) {
        for (let j = i + 1; j < groups.length; j += 1) {
          if (!areNear(groups[i], groups[j], letter * 0.8)) continue;
          groups[i] = { ...joinBoxes(groups[i], groups[j]), area: groups[i].area + groups[j].area };
          groups.splice(j, 1);
          j = i;
        }
      }
      const found = groups.filter((group) => {
        const [across, down] = [group.x1 - group.x0, group.y1 - group.y0];
        return across > tall && down > letter * 0.9 && group.area > across * down * 0.12 && across * down < width * height * 0.06
          && !good.some(({ bbox }) => areNear(group, bbox, letter * 0.4)) && !hasText(group);
      });
      for (const group of found) {
        let box = joinBoxes(group, group);
        // Lo que rodea a un texto que sí se lee (un resaltado, un recuadro) no es un dibujo.
        const others = rest.filter((part) => {
          const isPart = areNear(part.box, box, letter * 0.8) && sureness(part.words) < 75;
          if (isPart) box = joinBoxes(box, part.box);
          return !isPart;
        });
        const isIn = ({ bbox }) => contains(box, { x0: middleOf({ bbox }), x1: middleOf({ bbox }), y0: (bbox.y0 + bbox.y1) / 2, y1: (bbox.y0 + bbox.y1) / 2 }, 0);
        if (others.some(({ words: own }) => own.some(isIn))) continue;
        rest = others;
        areas.push(box);
      }
    }

    const kept = new Set(rest.flatMap((part) => part.words));
    // Un código o un sello tupido encima de una palabra se deja entero: borrarla le haría un hueco.
    const isBuried = ({ x0, y0, x1, y1 }, box) => {
      let count = 0;
      const [from, to] = [Math.max(x0, box.x0), Math.min(x1, box.x1)];
      for (let y = y0 >> 1; y < y1 >> 1; y += 1) for (let x = from >> 1; x < to >> 1; x += 1) if (drawn.has(labels[y * columns + x])) count += 1;
      return count * 4 > (to - from) * (y1 - y0) * 0.2;
    };
    const drawings = areas.map((area) => {
      const box = { x0: Math.max(0, area.x0 - 6), y0: Math.max(0, area.y0 - 6), x1: Math.min(width, area.x1 + 6), y1: Math.min(height, area.y1 + 6) };
      return { ...box, erase: [...kept].map(({ bbox }) => bbox).filter((bbox) => areNear(box, bbox, 0) && !(column && isBuried(bbox, box))) };
    });
    const remaining = lines.map((line) => {
      const left = line.words.filter((word) => kept.has(word));
      if (left.length === line.words.length || !left.length) return { ...line, words: left };
      // Lo que se quitó pudo torcer la línea: su base se mide con lo que queda.
      const base = medianOf(left.map(({ text, bbox }) => bbox.y1 - (/[gjpqyçQ,;]/.test(text) ? (bbox.y1 - bbox.y0) * 0.2 : 0)));
      return { ...line, words: left, baseline: { x0: left[0].bbox.x0, y0: base, x1: left.at(-1).bbox.x1, y1: base } };
    }).filter((line) => line.words.length);
    const clear = parts.filter((part) => !part.isCrossed || rest.includes(part)).map((part) => ({ words: part.words }));
    return { drawings, lines: remaining, clear, taken: 1 - lettersIn(rest) / Math.max(1, lettersIn(parts)) };
  }

  // --- Sellos de una copia gastada ---------------------------------------------------

  const CELLS = 300; // Los sellos se buscan en la hoja reducida a este ancho
  const SEAL = 0.18; // Cuánto más oscuro que su entorno es, como poco, un sello

  /**
   * Sellos redondos: discos más oscuros que lo que los rodea, y parejos hacia todos los lados.
   * Devuelve [{ x, y, r }] en píxeles de la hoja, del más claro al más dudoso.
   */
  function findDiscs({ canvas, width, height }) {
    // La tinta de siempre se mide contra su entorno, y un sello lleno quedaría hueco: aquí, contra el papel.
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
    const light = new Uint8Array(width * height);
    const histogram = new Uint32Array(256);
    for (let i = 0; i < light.length; i += 1) {
      light[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
      histogram[light[i]] += 1;
    }
    let paper = 255;
    for (let seen = histogram[255]; paper > 0 && seen < light.length * 0.3; seen += histogram[paper]) paper -= 1;
    const dark = paper * 0.66;
    const cell = width / CELLS;
    const rows = Math.floor(height / cell);
    const wide = CELLS + 1;
    const counts = new Float64Array(wide * (rows + 1));
    for (let y = 0; y < height; y += 1) {
      const row = Math.floor(y / cell);
      if (row >= rows) break;
      for (let x = 0; x < width; x += 1) if (light[y * width + x] < dark) counts[(row + 1) * wide + Math.min(CELLS, Math.floor(x / cell) + 1)] += 1 / (cell * cell);
    }
    const cells = counts.slice();
    for (let y = 1; y <= rows; y += 1) for (let x = 1; x <= CELLS; x += 1) counts[y * wide + x] += counts[(y - 1) * wide + x] + counts[y * wide + x - 1] - counts[(y - 1) * wide + x - 1];
    const amount = (x, y, half) => {
      const x0 = Math.max(0, Math.round(x - half));
      const x1 = Math.min(CELLS, Math.round(x + half));
      const y0 = Math.max(0, Math.round(y - half));
      const y1 = Math.min(rows, Math.round(y + half));
      if (x1 <= x0 || y1 <= y0) return 0;
      return (counts[y1 * wide + x1] - counts[y1 * wide + x0] - counts[y0 * wide + x1] + counts[y0 * wide + x0]) / ((x1 - x0) * (y1 - y0));
    };
    const turns = Array.from({ length: 16 }, (_, i) => [Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8)]);
    const around = (x, y, r, half) => turns.map(([a, b]) => amount(x + a * r, y + b * r, half));
    const sum = (values) => values.reduce((total, value) => total + value, 0);
    const found = [];
    for (let r = CELLS * 0.055; r <= CELLS * 0.1; r += CELLS * 0.0075) {
      for (let y = r; y < rows - r; y += 2) {
        for (let x = r; x < CELLS - r; x += 2) {
          if (amount(x, y, r * 0.3) < 0.12 || amount(x, y, r * 0.7) < SEAL * 0.6) continue;
          const inside = [...around(x, y, r * 0.5, r * 0.17), ...around(x, y, r * 0.84, r * 0.12)].sort((a, b) => a - b);
          const outside = around(x, y, r * 1.22, r * 0.12).sort((a, b) => a - b).slice(0, 12);
          const score = Math.min(inside[6] * 1.6, sum(inside) / 32) - sum(outside) / 12;
          if (score >= SEAL * 0.7) found.push({ x, y, r, score });
        }
      }
    }
    // El aro de fuera: una raya redonda que se ve en casi toda la vuelta.
    const isInked = cells.map((value) => (value > 0.3 ? 1 : 0));
    const RIM = Array.from({ length: 48 }, (_, i) => [Math.cos(i * Math.PI / 24), Math.sin(i * Math.PI / 24)]);
    /** Puntos del aro con tinta. Deja de contar cuando ya no puede llegar a `least`. */
    const rimOf = (x, y, r, least = 0) => {
      let missing = 48 - least;
      let seen = 0;
      for (const [a, b] of RIM) {
        const at = (Math.floor(y + b * r - 0.5) + 1) * wide + Math.floor(x + a * r - 0.5) + 1;
        if (isInked[at] || isInked[at + 1] || isInked[at + wide] || isInked[at + wide + 1]) seen += 1;
        else if ((missing -= 1) < 0) return 0;
      }
      return seen;
    };
    const withRim = (disc) => {
      let best = null;
      for (let r = disc.r; r <= disc.r * 1.75; r += 0.5) {
        for (let y = disc.y - disc.r * 0.6; y <= disc.y + disc.r * 0.6; y += 1) {
          for (let x = disc.x - disc.r * 0.6; x <= disc.x + disc.r * 0.6; x += 1) {
            const seen = rimOf(x, y, r, 32);
            if (seen < 32) continue;
            // Por fuera del aro ya casi no hay tinta; por dentro están las letras.
            const edge = seen - (rimOf(x, y, r + 2.5) + rimOf(x, y, r + 4)) / 2;
            if (!best || edge > best.edge) best = { x, y, r, edge };
          }
        }
      }
      return best?.edge > 14 ? { ...disc, x: best.x, y: best.y, r: best.r, hasRim: true, inner: disc } : disc;
    };
    const discs = [];
    for (const disc of found.sort((a, b) => b.score - a.score)) {
      if (discs.length >= 8) break;
      if (!discs.some((other) => Math.hypot(other.x - disc.x, other.y - disc.y) < (other.r + disc.r) * 0.8)) discs.push(disc.score < SEAL ? disc : withRim(disc));
    }
    const toPixels = (disc) => ({ ...disc, x: disc.x * cell, y: disc.y * cell, r: disc.r * cell });
    return discs.map((disc) => ({ ...toPixels(disc), inner: toPixels(disc.inner || disc) }));
  }

  /** Los lados de la columna, por los renglones largos; null si no hay bastantes. */
  function findSides(lines) {
    const long = lines.filter(({ words }) => words.length >= 4 && lettersIn(words) >= 25);
    if (long.length < 5) return null;
    return { x0: medianOf(long.map(({ words }) => Math.min(...words.map(({ bbox }) => bbox.x0)))), x1: medianOf(long.map(({ words }) => Math.max(...words.map(({ bbox }) => bbox.x1)))) };
  }

  /**
   * Los sellos de una escritura gastada, enteros: con su aro y el rótulo de debajo.
   * Devuelve { seals, lines, under }: a `lines` le falta lo que se leyó dentro de un sello. Cada sello
   * lleva `lift`, lo que hay que subirlo para que no tape el primer renglón. En `under` van los
   * que se estamparon encima de los renglones, { x, y, r, bottom }: esos irán detrás del texto.
   */
  function findSeals(page, lines, { x0, x1 }) {
    // Un renglón de la escritura va lleno de lado a lado y se entiende; los del membrete llevan huecos.
    const ownOf = ({ words }) => words.filter(({ text, bbox }) => /[\p{L}\p{N}]/u.test(text) && bbox.x1 > x0 && bbox.x0 < x1);
    const filled = (line) => ownOf(line).reduce((sum, { bbox }) => sum + bbox.x1 - bbox.x0, 0) / (x1 - x0);
    const isBody = (line) => {
      const own = ownOf(line);
      const known = own.filter(({ text, confidence }) => confidence >= 50 && (Caja.isWord(text.replace(/[^\p{L}]/gu, '')) || /^[(]?\d+[)]/.test(text)));
      return own.length > 3 && lettersIn(known) >= lettersIn(own) * 0.4 && filled(line) > 0.66;
    };
    const topOf = ({ words }) => medianOf(words.map(({ bbox }) => bbox.y0));
    const bodies = lines.filter(isBody).sort((a, b) => topOf(a) - topOf(b));
    if (bodies.length < 3) return { seals: [], lines, under: [] };
    // Los primeros renglones, tapados por los sellos, se leen mal: se reconocen por ir a la misma distancia.
    const step = medianOf(bodies.slice(1).map((line, i) => topOf(line) - topOf(bodies[i])));
    const sure = bodies.map(topOf);
    for (let before = true; before;) {
      const top = topOf(bodies[0]);
      before = lines.find((line) => Math.abs(top - topOf(line) - step) < step * 0.16 && filled(line) > 0.42);
      if (before) bodies.unshift(before);
    }
    const tops = bodies.map(topOf);
    const discs = findDiscs(page).filter(({ x, score }) => score >= SEAL * 0.8 && x > x0 - (x1 - x0) * 0.03 && x < x1 + (x1 - x0) * 0.05);
    const seals = [];
    const under = [];
    for (const disc of discs.sort((a, b) => a.y - b.y)) {
      // Debajo del escudo va el nombre de la notaría, en letra muy pequeña.
      const owner = seals.find(({ x, y, r }) => Math.abs(x - disc.x) < r && disc.y - y < r * 2.4);
      if (owner) { owner.label = disc.y + disc.r; continue; }
      const over = under.find(({ x, y, r }) => Math.abs(x - disc.inner.x) < r && disc.inner.y - y < r * 2.4);
      if (over) { over.bottom = disc.inner.y + disc.inner.r * 1.2; continue; }
      // Unos renglones apretados también oscurecen la hoja; por el centro de un sello no pasa ninguno.
      const isCrossing = (top) => top > disc.y - disc.r * 0.6 && top < disc.y + disc.r * 0.15;
      if (sure.some(isCrossing) || (disc.y > tops[0] && lines.some((line) => filled(line) > 0.5 && isCrossing(topOf(line))))) {
        // Salvo que se estampara encima: suele ser en la orilla, y ahí basta con que se note menos.
        const { x, y, r, score } = disc.inner;
        if ((page.isWorn || page.pitch > 0) && x > x0 + r && (score >= SEAL * 0.94 || Math.abs(x - x1) < r * 1.3)) under.push({ x, y, r: r * 1.3, bottom: 0 });
        continue;
      }
      if (disc.score < SEAL) continue;
      if (!page.isWorn && !(disc.hasRim && disc.score > SEAL * 1.2)) continue;
      seals.push({ ...disc, next: Math.min(page.height, ...tops.filter((top) => top > disc.y + disc.r * 0.4)) });
    }
    for (const seal of seals) {
      const { x, y, r, next } = seal;
      const size = r * 1.04;
      // El rótulo que baja hasta los renglones va aparte, detrás de ellos.
      const isOver = seal.label > next - 6;
      if (isOver) under.push({ x, y, r: size, from: y + size * 0.96, bottom: seal.label, seal });
      const label = isOver ? 0 : seal.label || 0;
      const half = label > y + size ? size * 1.15 : size;
      Object.assign(seal, {
        size, label: label > y + size ? label : 0, labelEnd: seal.label || 0,
        x0: Math.max(0, x - half), y0: Math.max(0, y - size), x1: Math.min(page.width, x + half), y1: Math.min(page.height, Math.max(y + size, label)), erase: [],
      });
      seal.lift = Math.max(0, Math.min(seal.y0, seal.y1 - next + 6));
    }
    if (!seals.length) return { seals, lines, under };
    /** De una palabra que entra en un sello se queda lo que asoma: «Calle2Sur» pasa a «Calle2». */
    const outside = (word) => {
      const { x0: left, x1: right, y0, y1 } = word.bbox;
      const y = (y0 + y1) / 2;
      for (const seal of seals) {
        if (y > seal.y && y < seal.labelEnd && right > seal.x - seal.size * 1.15 && left < seal.x + seal.size * 1.15) return null;
        const reach = Math.sqrt(Math.max(0, seal.size ** 2 - (y - seal.y) ** 2));
        const [from, to] = [seal.x - reach, seal.x + reach];
        if (!reach || right <= from || left >= to) continue;
        const isLeft = from - left > right - to;
        const part = Math.max(from - left, right - to) / (right - left);
        const count = Math.floor(word.text.length * part);
        if (count < 3) return null;
        return { ...word, symbols: [], text: isLeft ? word.text.slice(0, count) : word.text.slice(-count), bbox: isLeft ? { ...word.bbox, x1: Math.floor(from) - 2 } : { ...word.bbox, x0: Math.ceil(to) + 2 } };
      }
      return word;
    };
    const kept = lines.map((line) => {
      if (bodies.includes(line)) return line;
      const isHead = topOf(line) < tops[0];
      // En el membrete, las letras sueltas y dudosas son restos del sello.
      const words = line.words.map(outside).filter((word) => word && (!isHead || word.confidence >= 70 || lettersIn([word]) > 3));
      return { ...line, words };
    }).filter(({ words }) => words.some(({ text }) => /[\p{L}\p{N}]/u.test(text)));
    return { seals, lines: kept, under };
  }

  /**
   * Sellos, firmas y rúbricas puestos encima del texto: cada uno en su propia imagen, sin las letras
   * de los renglones y más clara, para que vaya detrás sin estorbar. Devuelve { layers, lines };
   * cada capa lleva `layer`, su dibujo. A `lines` le falta lo que se creyó leer en letra a mano.
   */
  function findUnder(page, lines, { x0, x1 }, seals, under) {
    const { canvas, width, height } = page;
    const { blobs, labels, columns } = findBlobs(page);
    const words = lines.flatMap((line) => line.words);
    const read = words.filter(({ text, confidence }) => confidence >= 40 && /[\p{L}\p{N}]/u.test(text));
    const letter = medianOf(read.filter(({ text }) => text.length > 1).map(({ bbox }) => bbox.y1 - bbox.y0)) || 36;
    const sizeOf = (blob) => [blob.x1 - blob.x0, blob.y1 - blob.y0];
    const isRule = (blob) => { const [wide, high] = sizeOf(blob); return high > letter * 2.5 && wide < high * 0.15; };
    const isBar = (blob) => { const [wide, high] = sizeOf(blob); return high > letter * 1.1 && wide < high * 0.2; };
    // Una letra suelta a la altura de un renglón es de la escritura, aunque no se haya leído.
    const bases = lines.filter((line) => line.words.length > 3).map((line) => medianOf(line.words.map(({ bbox }) => bbox.y1)));
    const isLetter = (blob) => {
      const [wide, high] = sizeOf(blob);
      return high > letter * 0.55 && high < letter * 1.4 && wide > letter * 0.25 && wide < letter * 3 && bases.some((base) => Math.abs(blob.y1 - base) < letter * 0.25);
    };
    const isPrinted = (blob) => blob.y1 - blob.y0 > letter * 0.4 && read.some(({ bbox }) => contains(bbox, blob, letter * 0.2));
    const clip = ({ x0: left, y0, x1: right, y1 }) => ({ x0: Math.max(0, Math.floor(left)), y0: Math.max(0, Math.floor(y0)), x1: Math.min(width, Math.ceil(right)), y1: Math.min(height, Math.ceil(y1)) });
    /** Recorta `box` dejando solo los puntos que `keeps` diga; `part` es cuánta tinta conserva. */
    const draw = (box, keeps, part) => {
      const layer = document.createElement('canvas');
      layer.width = box.x1 - box.x0;
      layer.height = box.y1 - box.y0;
      const context = layer.getContext('2d');
      const image = canvas.getContext('2d').getImageData(box.x0, box.y0, layer.width, layer.height);
      for (let y = 0; y < layer.height; y += 1) {
        for (let x = 0; x < layer.width; x += 1) {
          const i = (y * layer.width + x) * 4;
          const isKept = keeps(x + box.x0, y + box.y0);
          for (let c = i; c < i + 3; c += 1) image.data[c] = isKept ? 255 - (255 - image.data[c]) * part : 255;
        }
      }
      context.putImageData(image, 0, 0);
      return { ...box, layer, erase: [] };
    };
    const idAt = (x, y) => labels[Math.min((height >> 1) - 1, y >> 1) * columns + Math.min(columns - 1, x >> 1)];
    /** La mancha de ese punto, o la de al lado: el borde de un trazo es más claro que la tinta. */
    const nearId = (x, y) => idAt(x, y) || idAt(Math.max(0, x - 2), y) || idAt(x + 2, y) || idAt(x, Math.max(0, y - 2)) || idAt(x, y + 2);

    /** Sin las letras, el sello se ve mejor: se centra donde hay más tinta dentro que alrededor. */
    const limit = x1 + letter * 0.4; // Más allá empieza la hoja de al lado
    const center = ({ x, y, r }) => {
      const box = { x0: x - r * 2, y0: y - r * 2, x1: Math.min(limit, x + r * 2), y1: y + r * 2 };
      const dropped = new Set(blobs.slice(1).filter((blob) => areNear(blob, box, 0) && (isBar(blob) || isPrinted(blob) || isLetter(blob))).map(({ id }) => id));
      const step = Math.max(2, Math.round(r / 24));
      const dots = [];
      for (let py = Math.max(0, Math.round(box.y0)); py < Math.min(height, box.y1); py += step) for (let px = Math.max(0, Math.round(box.x0)); px < Math.min(width, box.x1); px += step) { const id = idAt(px, py); if (id && !dropped.has(id)) dots.push([px, py]); }
      let best = { x, y, r, score: 0 };
      for (let dy = -0.3; dy <= 0.3; dy += 0.1) {
        for (let dx = -0.4; dx <= 0.4; dx += 0.1) {
          const [cx, cy] = [x + dx * r, y + dy * r];
          let [inside, outside] = [0, 0];
          for (const [px, py] of dots) { const far = Math.hypot(px - cx, py - cy) / r; if (far < 1) inside += 1; else if (far < 1.3) outside += 1; }
          const score = inside - outside / 0.69; // El anillo mide 0.69 veces lo que el disco
          if (score > best.score) best = { x: cx, y: cy, r, score };
        }
      }
      return best;
    };

    const layers = under.map((stamp) => {
      const { from, bottom, seal } = stamp;
      const { x, y, r } = from === undefined ? center(stamp) : stamp;
      const half = bottom ? r * 1.2 : r;
      const box = clip({ x0: x - half, y0: from ?? y - r, x1: from === undefined ? Math.min(limit, x + half) : x + half, y1: Math.max(from ?? y + r, bottom) });
      const dropped = new Set(blobs.slice(1).filter((blob) => areNear(blob, box, 0) && (isBar(blob) || isPrinted(blob) || isLetter(blob))).map(({ id }) => id));
      const isPart = (px, py) => (from === undefined && Math.hypot(px - x, py - y) < r) || (bottom > 0 && py > (from ?? y + r * 0.8));
      return { ...draw(box, (px, py) => isPart(px, py) && !dropped.has(nearId(px, py)), 0.65), lift: seal?.lift || 0 };
    });

    // Firmas y rúbricas: trazos mucho más altos que una letra, finos y sueltos.
    const taken = [...seals, ...layers];
    const strokes = blobs.slice(1).filter((blob) => {
      const [wide, high] = sizeOf(blob);
      return high > letter * 1.6 && wide > letter && blob.density < 0.3 && blob.area > 80 && !isRule(blob) && blob.x0 > x0 - letter && blob.x0 + blob.x1 < (x1 - letter) * 2
        && !isPrinted(blob) && !taken.some((box) => areNear(box, blob, letter * 0.3));
    });
    let groups = strokes.map((blob) => ({ ...joinBoxes(blob, blob), blobs: [blob] }));
    for (let changed = true; changed;) {
      changed = false;
      const merged = [];
      for (const group of groups) {
        const other = merged.find((box) => areNear(box, group, letter));
        if (other) { Object.assign(other, joinBoxes(other, group)); other.blobs.push(...group.blobs); changed = true; } else merged.push(group);
      }
      groups = merged;
    }
    // Unas letras dudosas y enormes, casi solas en su renglón, son letra a mano mal leída.
    const filledBy = (line) => Math.max(...line.words.map(({ bbox }) => bbox.x1)) - Math.min(...line.words.map(({ bbox }) => bbox.x0));
    const isByHand = new Set(lines.filter((line) => line.words.length < 4).flatMap((line) => line.words).filter(({ bbox, text, confidence }) => confidence < 75 && text.length < 5 && bbox.y1 - bbox.y0 > letter * 1.6 && !layers.some((box) => areNear(box, bbox, 0))));
    const inkOn = ({ bbox }, ids) => {
      let [own, all] = [0, 0];
      for (let y = bbox.y0; y < bbox.y1; y += 2) for (let x = bbox.x0; x < bbox.x1; x += 2) { const id = idAt(x, y); if (id) { all += 1; if (ids.has(id)) own += 1; } }
      return { own, part: own / Math.max(1, all) };
    };
    for (const group of groups.filter((box) => box.y1 - box.y0 > letter * 2.4 && box.x1 - box.x0 > letter * 2)) {
      const ids = new Set(group.blobs.map(({ id }) => id));
      // Lo que se creyó leer en la propia letra a mano sobra: se queda el dibujo.
      for (const word of words) {
        if (word.confidence >= 75 || !areNear(word.bbox, group, 0)) continue;
        if (inkOn(word, ids).part > (word.text.length < 3 ? 0.15 : 0.6)) isByHand.add(word);
      }
      const isLong = (line) => filledBy(line) > (x1 - x0) * 0.6 && medianOf(line.words.map(({ bbox }) => bbox.y1)) > group.y0 + letter * 0.5 && medianOf(line.words.map(({ bbox }) => bbox.y0)) < group.y1 - letter * 0.5;
      const isOver = lines.some(isLong) || words.some((word) => !isByHand.has(word) && word.confidence >= 40 && areNear(word.bbox, group, 0) && inkOn(word, ids).own > 12);
      // En un sitio libre, los trazos pequeños de alrededor también son de la firma.
      if (!isOver) for (const blob of blobs.slice(1)) if (Math.max(...sizeOf(blob)) > letter * 0.3 && contains(group, blob, letter)) { ids.add(blob.id); Object.assign(group, joinBoxes(group, blob)); }
      layers.push(draw(clip({ x0: group.x0 - 4, y0: group.y0 - 4, x1: group.x1 + 4, y1: group.y1 + 4 }), (x, y) => ids.has(nearId(x, y)), isOver ? 0.5 : 1));
    }
    // Una o dos letras dudosas solas en un renglón son restos de un trazo.
    const isScrap = ({ words: own }) => own.every(({ text, confidence }) => confidence < 75 && !/\p{N}/u.test(text)) && lettersIn(own) < 3;
    return { layers, lines: lines.map((line) => ({ ...line, words: line.words.filter((word) => !isByHand.has(word)) })).filter((line) => line.words.length && !isScrap(line)) };
  }

  /**
   * Hoja de texto corrido, como una escritura: renglones largos y del mismo ancho.
   * Devuelve los lados de la columna { x0, x1 }, o null si es otra cosa.
   */
  function findProse(lines) {
    const count = (words) => words.reduce((sum, { text }) => sum + text.length, 0);
    const long = lines.map(({ words }) => words.filter(({ confidence }) => confidence >= 50)).filter((words) => words.length >= 4 && count(words) >= 25)
      .map((words) => ({ x0: Math.min(...words.map(({ bbox }) => bbox.x0)), x1: Math.max(...words.map(({ bbox }) => bbox.x1)) }));
    if (long.length < 10 || long.length < lines.filter(({ words }) => count(words) >= 10).length * 0.6) return null;
    const at = (values, part) => values.sort((a, b) => a - b)[Math.floor(values.length * part)];
    let [x0, x1] = [at(long.map((line) => line.x0), 0.3), at(long.map((line) => line.x1), 0.7)];
    // Si se coló un trozo de la hoja de al lado, el margen es donde de verdad empiezan casi todos los renglones.
    const near = (x1 - x0) * 0.012;
    const edge = (values) => values.map((value) => ({ value, count: values.filter((other) => Math.abs(other - value) < near).length })).reduce((a, b) => (b.count > a.count ? b : a));
    const words = lines.flatMap((line) => line.words).filter(({ text, confidence }) => confidence >= 50 && /[\p{L}\p{N}]/u.test(text));
    const start = edge(words.map(({ bbox }) => bbox.x0));
    if (start.count > long.length * 0.35 && start.value > x0 + near && start.value < x0 + (x1 - x0) * 0.25) x0 = start.value;
    const finish = edge(words.map(({ bbox }) => bbox.x1));
    if (finish.count > long.length * 0.5 && finish.value < x1 - near && finish.value > x1 - (x1 - x0) * 0.25) x1 = finish.value;
    return long.filter((line) => Math.min(line.x1, x1) - Math.max(line.x0, x0) > (x1 - x0) * 0.8).length > long.length * 0.6 ? { x0, x1 } : null;
  }

  /** ¿Se saltó renglones? En un texto corrido, un hueco con tanta tinta como los renglones leídos. */
  function skipsRows({ ink, width }, lines, { x0, x1 }) {
    const rows = lines.map(({ words }) => words.filter(({ confidence }) => confidence >= 50)).filter((words) => words.length > 2)
      .map((words) => ({ top: medianOf(words.map(({ bbox }) => bbox.y0)), bottom: medianOf(words.map(({ bbox }) => bbox.y1)) })).sort((a, b) => a.top - b.top);
    const amount = (top, bottom) => {
      let sum = 0;
      for (let y = Math.round(top); y < bottom; y += 2) for (let x = Math.round(x0); x < x1; x += 2) sum += ink[y * width + x];
      return sum;
    };
    const step = medianOf(rows.slice(1).map(({ top }, i) => top - rows[i].top));
    const usual = medianOf(rows.map(({ top, bottom }) => amount(top, bottom)));
    return rows.slice(1).some(({ top }, i) => {
      const missing = Math.round((top - rows[i].top) / step) - 1;
      return missing >= 2 && amount(rows[i].bottom + 4, top - 4) > usual * missing * 0.5;
    });
  }

  /** Lo que se lee en los márgenes de un texto corrido son manchas, sellos y bordes de la copia. */
  function trimMargins(lines, { x0, x1 }) {
    const slack = (x1 - x0) * 0.05;
    return lines.map((line) => {
      const words = line.words.filter(({ text, bbox, confidence }) => {
        const isOut = bbox.x1 < x0 - slack * 0.3 || bbox.x0 > x1 + slack * 0.3;
        return !isOut || (confidence > 85 && /[\p{L}\p{N}]{3}/u.test(text) && bbox.x1 > x0 - slack * 2 && bbox.x0 < x1 + slack * 2);
      });
      return { ...line, words };
    }).filter(({ words }) => words.some(({ text, confidence }) => /[\p{L}\p{N}]{2}/u.test(text) && confidence >= 40));
  }

  /** Trozos de un sello o un escudo leídos como letras sueltas junto al texto. */
  function dropStains(lines, drawings) {
    const heightOf = (words) => medianOf(words.map(({ bbox }) => bbox.y1 - bbox.y0));
    const common = heightOf(lines.flatMap(({ words }) => words));
    const isStain = (words) => !words.some(({ text }) => /\d/.test(text)) && ((lettersIn(words) <= 2 && words.every(({ confidence }) => confidence < 60)) || (lettersIn(words) <= 3 && heightOf(words) < common * 0.65));
    return lines.map((line) => {
      const words = line.words.filter(({ text, bbox, confidence }) => {
        const [x, y] = [(bbox.x0 + bbox.x1) / 2, (bbox.y0 + bbox.y1) / 2];
        const isOver = drawings.some((box) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1);
        return !(isOver && confidence < 85 && text.replace(/[^\p{L}\p{N}]/gu, '').length <= 3);
      });
      return { ...line, words };
    }).filter(({ words }) => words.length && !isStain(words));
  }

  /** Un renglón que solo repite, en el mismo sitio, algo del renglón de al lado se leyó dos veces. */
  function dropEchoes(lines) {
    const height = medianOf(lines.flatMap(({ words }) => words.map(({ bbox }) => bbox.y1 - bbox.y0)));
    const keyOf = ({ text }) => text.replace(/[^\p{L}\p{N}]/gu, '');
    const isSame = (a, b) => keyOf(a).length > 5 && keyOf(a) === keyOf(b) && Math.abs(a.bbox.x0 - b.bbox.x0) < height * 2 && Math.abs(a.bbox.y0 - b.bbox.y0) < height * 1.6;
    return lines.filter((line) => line.words.length > 2 || !line.words.every((word) => lines.some((other) => other.words.length > line.words.length && other.words.some((some) => isSame(word, some)))));
  }

  /** Marca las palabras subrayadas: llevan una raya justo debajo, casi de lado a lado. */
  function markUnderlines({ mask, width, height }, lines) {
    for (const { words } of lines) {
      for (const word of words) {
        const { x0, x1, y0, y1 } = word.bbox;
        const tall = medianOf(words.map(({ bbox }) => bbox.y1 - bbox.y0));
        const base = Math.min(y1, y0 + tall * 1.3);
        let count = 0;
        for (let x = x0; x < x1; x += 1) {
          for (let y = Math.round(base - tall * 0.3); y < Math.min(height, base + tall * 0.35); y += 1) if (mask[y * width + x]) { count += 1; break; }
        }
        word.underline = count > (x1 - x0) * 0.6;
      }
    }
  }

  /** Manchas de tinta sueltas de una palabra, también un poco por encima de ella. */
  function inkParts({ ink, width, height }, box, above) {
    // Medidas enteras y dentro de la hoja: con fracciones no acabaría nunca.
    const [x0, x1] = [Math.max(0, Math.floor(box.x0)), Math.min(width, Math.ceil(box.x1))];
    const [y0, y1] = [Math.floor(box.y0), Math.min(height, Math.ceil(box.y1))];
    const [top, wide] = [Math.max(0, y0 - above), x1 - x0];
    if (wide < 1 || y1 <= top) return [];
    const seen = new Uint8Array(wide * (y1 - top));
    const parts = [];
    for (let start = 0; start < seen.length; start += 1) {
      if (seen[start] || !ink[(top + Math.floor(start / wide)) * width + x0 + start % wide]) continue;
      const part = { x0: Infinity, x1: 0, y0: Infinity, y1: 0, points: [] };
      const stack = [start];
      seen[start] = 1;
      while (stack.length) {
        const at = stack.pop();
        const x = at % wide;
        const y = (at - x) / wide;
        part.points.push([x0 + x, top + y]);
        if (x0 + x < part.x0) part.x0 = x0 + x;
        if (x0 + x >= part.x1) part.x1 = x0 + x + 1;
        if (top + y < part.y0) part.y0 = top + y;
        if (top + y >= part.y1) part.y1 = top + y + 1;
        for (let dy = -1; dy < 2; dy += 1) {
          for (let dx = -1; dx < 2; dx += 1) {
            const nx = x + dx;
            const ny = y + dy;
            const next = ny * wide + nx;
            if (nx < 0 || ny < 0 || nx >= wide || next >= seen.length || seen[next] || !ink[(top + ny) * width + x0 + nx]) continue;
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
      parts.push(part);
    }
    return parts;
  }

  /** Cuánto sube una marca hacia la derecha, de -1 a 1: un punto da casi 0 y una tilde, bastante más. */
  function slantOf(canvas, { x0, y0, x1, y1 }) {
    const [left, top, wide, high] = [Math.max(0, x0 - 2), Math.max(0, y0 - 2), x1 - x0 + 4, y1 - y0 + 3];
    const { data } = canvas.getContext('2d').getImageData(left, top, wide, high);
    const light = Array.from({ length: wide * high }, (_, i) => data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11);
    const paper = [...light].sort((a, b) => b - a)[Math.floor(light.length * 0.15)];
    const sums = { n: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0 };
    light.forEach((value, i) => {
      const dark = Math.max(0, paper - value - 20);
      const [x, y] = [i % wide, Math.floor(i / wide)];
      for (const [key, by] of [['n', 1], ['x', x], ['y', y], ['xx', x * x], ['yy', y * y], ['xy', x * y]]) sums[key] += dark * by;
    });
    if (!sums.n) return 0;
    const [x, y] = [sums.x / sums.n, sums.y / sums.n];
    return -(sums.xy / sums.n - x * y) / (Math.sqrt((sums.xx / sums.n - x * x) * (sums.yy / sums.n - y * y)) || 1);
  }

  /**
   * La tilde de un nombre no se adivina: se mira si está en el papel. «JOSE» pasa a «JOSÉ» si hay una
   * marca encima de la E, y «SUCESIÓN» a «SUCESION» si encima de la O no hay nada.
   */
  function checkAccents(page, lines) {
    const plain = (text) => text.normalize('NFD').replace(/\u0301/g, '').normalize('NFC');
    const pending = [];
    for (const word of lines.flatMap(({ words }) => words)) {
      const [, before, core] = word.text?.match(/^(\P{L}*)(\p{L}{3,})\P{L}*$/u) || [];
      if (!core || word.leader) continue;
      const bare = plain(core);
      const isCapital = core === core.toUpperCase();
      if (!isCapital && !/^\p{Lu}\p{Ll}+$/u.test(core)) continue;
      const tall = word.bbox.y1 - word.bbox.y0;
      if (tall < 14) continue;
      const parts = inkParts(page, word.bbox, Math.round(tall * 0.25));
      const letters = parts.filter((part) => part.y1 - part.y0 > tall * 0.45);
      if (letters.length < core.length * 0.5) continue;
      const base = medianOf(letters.map(({ y1 }) => y1));
      const isNear = (part, size) => part.y1 - part.y0 > size * 0.12 && part.y1 - part.y0 < size * 0.5 && part.x1 - part.x0 > size * 0.08 && part.x1 - part.x0 < size * 0.6 && part.points.length > 6;
      if (isCapital) {
        const top = medianOf(letters.map(({ y0 }) => y0));
        const size = base - top;
        // Suelta encima de la letra, o pegada a ella: entonces la letra sobresale.
        const marks = parts.filter((part) => !letters.includes(part) && part.y1 < top + size * 0.2 && part.y1 > top - size * 0.25 && isNear(part, size))
          .concat(letters.filter((part) => top - part.y0 > size * 0.16));
        pending.push({ word, before, core, bare, marks, isCapital, top, size });
      } else {
        const marks = parts.filter((part) => part.y1 < base - tall * 0.45 && isNear(part, tall));
        pending.push({ word, before, core, bare, marks });
      }
    }
    const seen = new Map();
    for (const { core, bare } of pending) if (core !== bare) seen.set(bare, seen.has(bare) && seen.get(bare) !== core ? null : core);
    for (const { word, before, core, bare, marks, isCapital, top, size } of pending) {
      const wanted = core === bare ? Caja.accentedName(core) || (isCapital && seen.get(core)) : core;
      if (!wanted || wanted === bare) continue;
      const at = [...wanted].findIndex((letter, i) => letter !== bare[i]);
      // Dónde cae esa letra, según lo que ocupa cada una.
      const { x0, x1 } = word.bbox;
      const wide = (text) => Caja.textWidthIn('Bookman Old Style', text);
      const total = wide(word.text);
      const middle = x0 + (wide(before + bare.slice(0, at)) + wide(bare[at]) / 2) / total * (x1 - x0);
      const reach = (x1 - x0) / word.text.length * 0.9;
      const mark = marks.find((part) => Math.abs((part.x0 + part.x1) / 2 - middle) < reach);
      // Un punto es redondo; una tilde sube hacia la derecha.
      const slant = !isCapital && bare[at] === 'i' && mark ? slantOf(page.canvas, mark) : 1;
      const isMarked = Boolean(mark) && slant > 0.25;
      // Para quitarla no puede haber nada de tinta encima: la tilde puede tocar la raya del renglón de arriba.
      const hasInk = () => {
        for (let y = Math.max(0, Math.round(top - size * 0.35)); y < top - size * 0.1; y += 1) {
          for (let x = Math.round(middle - reach * 0.6); x < middle + reach * 0.6; x += 1) if (page.ink[y * page.width + x]) return true;
        }
        return false;
      };
      if (isMarked) word.text = word.text.replace(core, wanted);
      else if (isCapital ? !marks.length && !hasInk() : slant < 0.15 && Caja.isWord(bare)) word.text = word.text.replace(core, bare);
    }
  }

  /** Lo que se repite con la misma forma (numerales, títulos, claves) va todo en negrita o todo sin ella. */
  function evenBold(lines) {
    const groups = new Map();
    const add = (key, word) => { if (!groups.has(key)) groups.set(key, []); groups.get(key).push(word); };
    for (const { words } of lines) {
      const own = words.filter(({ leader }) => !leader);
      const isCentered = words[0]?.leader && words.at(-1)?.leader && own.length < 9;
      own.forEach((word, i) => {
        if (!i && /^[IVX]+\.-?$/.test(word.text)) add('numeral', word);
        else if (!i && !isCentered && /^\p{Lu}{5,}\.-$/u.test(word.text)) add('numeral', word);
        else if (isCentered && /^\p{Lu}{4,}/u.test(word.text)) add('centrado', word);
        else if (/^\P{L}*[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3,8}\P{L}*$/u.test(word.text)) add('clave', word);
        else if (/^\(\p{Lu}{2,}\)/u.test(word.text)) add(word.text.replace(/[^\p{L}]/gu, ''), word);
      });
      // «y» entre dos palabras normales no va sola en negrita.
      own.forEach((word, i) => { if (word.bold && /^\p{Ll}{1,2}$/u.test(word.text) && own[i - 1]?.bold === false && own[i + 1]?.bold === false) word.bold = false; });
    }
    // Un título subrayado que sigue en el renglón de abajo es uno solo.
    const isTitle = ({ text, underline, leader }) => !leader && underline && !/\p{Ll}{3}/u.test(text);
    lines.slice(1).forEach(({ words }, i) => {
      const above = lines[i].words;
      const from = above.length - [...above].reverse().findIndex((word) => !isTitle(word));
      const to = words.findIndex((word) => !isTitle(word));
      const run = from > above.length ? [] : [...above.slice(from), ...words.slice(0, to < 0 ? words.length : to)];
      if (from < above.length && to !== 0 && run.filter(({ bold }) => bold).length * 3 >= run.length) for (const word of run) if (/\p{Lu}{2}/u.test(word.text)) word.bold = true;
    });
    for (const group of groups.values()) {
      const count = group.filter(({ bold }) => bold).length;
      if (group.length > 2 && Math.max(count, group.length - count) >= group.length * 0.6) for (const word of group) word.bold = count * 2 > group.length;
    }
  }

  /** Un sello o un código que tapa el final de un renglón: ahí falta texto, y se marca para revisarlo. */
  function markHidden(lines, drawings, column) {
    const tall = medianOf(lines.flatMap(({ words }) => words.map(({ bbox }) => bbox.y1 - bbox.y0)));
    for (const { words } of lines) {
      const last = words.at(-1);
      if (!last || last.leader) continue;
      const middle = (last.bbox.y0 + last.bbox.y1) / 2;
      const isHidden = drawings.some((box) => middle > box.y0 && middle < box.y1 && box.x0 < column.x1 - tall && box.x1 > column.x1 - tall && last.bbox.x1 > box.x0 - tall * 1.5 && last.bbox.x1 < box.x1);
      if (!isHidden) continue;
      // «baj»: si solo le falta una letra, y con ella hay una única palabra corriente, es esa.
      const wholes = /^\p{Ll}{3,}$/u.test(last.text) && !Caja.isWord(last.text) ? [...'aeiounrsl'].map((letter) => last.text + letter).filter(Caja.isCommon) : [];
      if (wholes.length === 1) [last.text] = wholes;
      last.confidence = Math.min(last.confidence, 50);
    }
  }

  /** Marca las palabras en negrita: su trazo es más grueso que el normal de la hoja. */
  function markBold({ ink, width, isWorn }, lines, isProse) {
    const measured = [];
    const short = []; // «DE», «(35)», «I.-»: solo en un texto corrido, donde hay con qué comparar
    const sizeOf = ({ text, bbox }) => {
      const isTall = /[\p{Lu}\p{N}bdfhijkltáéíóúñü]/u.test(text);
      return (bbox.y1 - bbox.y0) / ((isTall ? 0.72 : 0.53) + (/[gjpqyçQ,;]/.test(text) ? 0.2 : 0));
    };
    for (const { words } of lines) {
      const height = medianOf(words.map(sizeOf));
      for (const word of words) {
        const { x0, y0, x1, y1 } = word.bbox;
        // La altura engaña si el recuadro abarca una mancha: el ancho le pone un límite.
        const size = Math.min(height, (x1 - x0) / Caja.textWidthIn('Arial', word.text) * 1.15);
        // Grosor del trazo: el doble de su superficie entre su contorno.
        let area = 0;
        let outline = 0;
        for (let y = Math.max(1, y0); y < y1; y += 1) {
          for (let x = Math.max(1, x0); x < x1; x += 1) {
            const i = y * width + x;
            if (!ink[i]) continue;
            area += 1;
            outline += 4 - ink[i - 1] - ink[i + 1] - ink[i - width] - (ink[i + width] || 0);
          }
        }
        if (!outline) continue;
        const weight = 2 * area / outline / size;
        if (word.confidence > 60 && /[\p{L}\p{N}]{3}/u.test(word.text)) measured.push({ word, weight });
        else if (isProse) short.push({ word, weight });
      }
    }
    if (measured.length < 6) return;
    // El corte que mejor separa dos grosores; si no son bien distintos, no hay negritas.
    measured.sort((a, b) => a.weight - b.weight);
    const total = measured.reduce((sum, { weight }) => sum + weight, 0);
    let best = { score: 0 };
    let low = 0;
    for (let i = 1; i < measured.length; i += 1) {
      low += measured[i - 1].weight;
      const light = low / i;
      const heavy = (total - low) / (measured.length - i);
      const score = i * (measured.length - i) * (heavy - light) ** 2;
      if (score > best.score) best = { score, light, heavy, cut: (light + heavy) / 2 };
    }
    if (!(best.heavy > best.light * (isWorn ? 1.3 : 1.22))) return;
    // Las cifras son más finas que las letras; una palabrita se mide peor.
    for (const { word, weight } of measured) word.bold = weight > best.cut * (!/\p{L}/u.test(word.text) ? 0.93 : /^\p{Ll}{1,3}[^\p{L}]*$/u.test(word.text) ? 1.1 : 1);
    if (isProse) {
      const isNumber = ({ text }) => /\d/.test(text) && !/\p{L}/u.test(text);
      const isSmall = ({ text }) => /\p{Ll}/u.test(text) && !/^\p{Ll}\)/u.test(text);
      for (const { word, weight } of short) if (isNumber(word) || Math.abs(weight / best.cut - 1) > 0.08) word.bold = weight > best.cut * (isSmall(word) ? 1.1 : isNumber(word) ? 0.93 : 1);
      // Una mayúscula dudosa va como sus vecinas en mayúsculas; las minúsculas se quedan con lo medido.
      for (const { words } of lines) {
        for (const { word, weight } of measured.filter((item) => Math.abs(item.weight / best.cut - 1) < 0.15 && !isSmall(item.word) && !isNumber(item.word))) {
          const i = words.indexOf(word);
          const near = i < 0 ? [] : [words[i - 1], words[i + 1]].filter((other) => other && !isSmall(other) && other.bold !== undefined);
          if (near.length && near.every(({ bold }) => bold === near[0].bold)) word.bold = near[0].bold;
        }
        for (const word of words) if (word.bold === undefined && isSmall(word)) word.bold = false;
        // Un nombre o un título en mayúsculas va entero: basta con que nada en él sea claramente fino.
        const weightOf = (word) => [...measured, ...short].find((item) => item.word === word)?.weight ?? best.cut;
        const isCapital = ({ text }) => /\p{Lu}{2}/u.test(text) && !/[\p{Ll}\d]/u.test(text);
        for (let from = 0, to; from < words.length; from = to + 1) {
          for (to = from; to < words.length && isCapital(words[to]) && (to === from || !/[.,;:]-?$/.test(words[to - 1].text));) to += 1;
          const group = words.slice(from, to);
          if (group.some(({ bold }) => bold) && group.every((word) => weightOf(word) > best.cut * 0.8)) for (const word of group) word.bold = true;
          if (to > from && to < words.length && isCapital(words[to])) to -= 1;
        }
      }
    }
    // Si los dos grosores se parecen mucho, palabra por palabra no es seguro: solo cuenta el renglón entero.
    if (best.heavy < best.light * 1.3) {
      for (const { words } of lines) {
        const known = words.filter(({ bold, text }) => bold !== undefined && /\p{L}/u.test(text));
        const isTitle = lettersIn(known) > 7 && lettersIn(known.filter(({ bold }) => bold)) > lettersIn(known) * 0.75;
        for (const word of words) word.bold = isTitle;
      }
    }
    for (const { words } of lines) {
      words.forEach((word, i) => {
        if (word.bold !== undefined) return;
        const before = words.slice(0, i).findLast(({ bold }) => bold !== undefined)?.bold;
        const after = words.slice(i + 1).find(({ bold }) => bold !== undefined)?.bold;
        // «6 meses», «500 horas»: la cifra va como lo que cuenta.
        word.bold = Boolean((before || /^\d+$/.test(word.text)) && (after ?? (before && words.length < 3)));
      });
    }
  }

  // --- Lectura de una página ------------------------------------------------------

  /** La imagen en un formato sin comprimir (PPM): hacer y deshacer un PNG tarda más que leer un trozo. */
  function toImage(canvas) {
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
    const head = new TextEncoder().encode(`P6\n${width} ${height}\n255\n`);
    const bytes = new Uint8Array(head.length + width * height * 3);
    bytes.set(head);
    for (let from = 0, to = head.length; from < data.length; from += 4, to += 3) {
      bytes[to] = data[from];
      bytes[to + 1] = data[from + 1];
      bytes[to + 2] = data[from + 2];
    }
    return bytes.buffer;
  }
  const linesOf = ({ blocks }) => blocks.flatMap((block) => (block.paragraphs || []).flatMap(({ lines }) => lines));
  const lettersOf = (lines) => lines.reduce((sum, { words }) => sum + words.reduce((n, { text, confidence }) => n + (confidence > MIN_CONFIDENCE ? text.length : 0), 0), 0);
  const isUpright = ({ bbox, words }) => bbox.x1 - bbox.x0 > bbox.y1 - bbox.y0 || words.map(({ text }) => text).join('').length < 4;

  const middleOf = ({ bbox }) => (bbox.x0 + bbox.x1) / 2;

  /** Ancho fijo de cada letra en un texto de máquina de escribir. Devuelve 0 si la letra es normal. */
  function typewriterPitch(lines) {
    const steps = lines.flatMap(({ words }) => words.filter(({ confidence }) => confidence > 60)
      .flatMap(({ symbols = [] }) => symbols.slice(1).map((symbol, i) => middleOf(symbol) - middleOf(symbols[i]))));
    if (steps.length < 150) return 0;
    const pitch = medianOf([...steps]);
    return steps.filter((step) => Math.abs(step / pitch - 1) < 0.15).length > steps.length * 0.7 ? pitch : 0;
  }

  /** En la máquina de escribir una «i» deja mucho hueco: los espacios se sacan del ancho fijo. */
  function spaceTypewriter(words, pitch) {
    const isText = (symbol) => /[\p{L}\p{N}]/u.test(symbol.text);
    const result = [];
    for (const word of [...words].sort((a, b) => a.bbox.x0 - b.bbox.x0)) {
      if (!word.symbols?.length) { result.push(word); continue; }
      const parts = [[]];
      word.symbols.forEach((symbol, i) => {
        const last = word.symbols[i - 1];
        if (i && isText(symbol) && isText(last) && middleOf(symbol) - middleOf(last) > pitch * 1.65) parts.push([]);
        parts.at(-1).push(symbol);
      });
      parts.forEach((symbols, i) => {
        const part = parts.length === 1 ? word : {
          ...word, symbols, text: symbols.map(({ text }) => text).join(''),
          bbox: { ...word.bbox, x0: symbols[0].bbox.x0, x1: symbols.at(-1).bbox.x1 },
        };
        const before = result.at(-1);
        const end = before?.symbols?.at(-1);
        const isSame = !i && end && isText(end) && isText(symbols[0]) && middleOf(symbols[0]) - middleOf(end) < pitch * 1.35;
        if (!isSame) { result.push(part); return; }
        result[result.length - 1] = {
          ...before, text: before.text + part.text, symbols: [...before.symbols, ...symbols], bbox: joinBoxes(before.bbox, part.bbox),
          confidence: Math.min(before.confidence, part.confidence),
        };
      });
    }
    return result;
  }

  /** El relleno de guiones de las escrituras («- - - -») se lee como signos sueltos: se deja uno solo. */
  function joinDashes(words) {
    const isDash = ({ text }) => /^[-=—–_~.,:;|«»*"'wm]{1,3}$/.test(text);
    const result = [];
    for (let i = 0; i < words.length;) {
      let end = i;
      while (end < words.length && isDash(words[end])) end += 1;
      const run = words.slice(i, end);
      if (run.length >= 3 && run.some(({ text }) => /[-=—–]/.test(text))) {
        result.push({ ...run[0], text: '- - -', confidence: 100, symbols: [], bbox: run.map(({ bbox }) => bbox).reduce(joinBoxes) });
      } else result.push(...words.slice(i, Math.max(end, i + 1)));
      i = Math.max(end, i + 1);
    }
    return result;
  }

  /** Separa palabras que Tesseract pega aunque haya un espacio entre ellas. */
  function splitWord(word, { ink, width }, lineHeight, usualGap = 0) {
    const { symbols, bbox } = word;
    if (!symbols || symbols.length < 5) return [word];
    // Entre dos palabras hay un hueco parecido al de las demás de su renglón.
    const limit = Math.max(Math.min(bbox.y1 - bbox.y0, lineHeight) * 0.27, Math.min(usualGap, lineHeight) * 0.6);
    /** El hueco se mide en la hoja: los recuadros de cada letra que da Tesseract son aproximados. */
    const blankBetween = (before, after) => {
      let [widest, run] = [0, 0];
      for (let x = Math.round(middleOf(before)); x <= middleOf(after); x += 1) {
        let isEmpty = true;
        for (let y = bbox.y0; y < bbox.y1 && isEmpty; y += 1) if (ink[y * width + x]) isEmpty = false;
        run = isEmpty ? run + 1 : 0;
        widest = Math.max(widest, run);
      }
      return widest;
    };
    const parts = [[]];
    symbols.forEach((symbol, i) => {
      const isLetter = (other) => /\p{L}/u.test(other?.text);
      if (i && isLetter(symbol) && isLetter(symbols[i - 1]) && symbol.bbox.x0 - symbols[i - 1].bbox.x1 > limit
        && blankBetween(symbols[i - 1], symbol) > limit) parts.push([]);
      parts.at(-1).push(symbol);
    });
    // Muchos huecos: es un título con las letras separadas, no varias palabras.
    if (parts.length < 2 || (parts.length > symbols.length / 3 && !/\p{Ll}{3}/u.test(word.text))) return [word];
    return parts.map((part) => ({
      ...word, symbols: part, text: part.map(({ text }) => text).join(''),
      bbox: { ...bbox, x0: part[0].bbox.x0, x1: part.at(-1).bbox.x1 },
    }));
  }

  const DOUBTFUL = 75;
  const MAX_REREADS = 60;
  const UNSURE = 50;
  const SURE = 94;
  const MAX_TIES = 60;
  const lettersIn = (words) => words.reduce((sum, { text }) => sum + text.length, 0);

  const sureness = (some) => some.reduce((sum, { text, confidence }) => sum + text.length * confidence, 0) / Math.max(1, some.reduce((sum, { text }) => sum + text.length, 0));

  const coreOf = (text) => text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const digitsOf = (some) => some.map(({ text }) => text.replace(/\D/g, '')).join('');

  /** Lee un trozo de renglón, ampliado. Devuelve sus palabras con las medidas de la hoja. */
  async function readPiece(run, clean, { x0, y0, x1, y1 }, height, onProgress, scale = Math.max(1, Math.min(2.5, 48 / height)), isWorn = false) {
    const border = 24;
    const crop = document.createElement('canvas');
    crop.width = Math.round((x1 - x0) * scale) + border * 2;
    crop.height = Math.round((y1 - y0) * scale) + border * 2;
    const context = crop.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, crop.width, crop.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(clean, x0, y0, x1 - x0, y1 - y0, border, border, (x1 - x0) * scale, (y1 - y0) * scale);
    const image = toImage(crop);
    crop.width = 0;
    const result = await run(async (worker) => {
      if (isWorn) await prepareWorn(worker);
      return ask(worker, { image, mode: '7', isWorn }, onProgress);
    });
    const back = (item) => ({
      ...item,
      bbox: {
        x0: Math.round((item.bbox.x0 - border) / scale + x0), x1: Math.round((item.bbox.x1 - border) / scale + x0),
        y0: Math.round((item.bbox.y0 - border) / scale + y0), y1: Math.round((item.bbox.y1 - border) / scale + y0),
      },
    });
    return linesOf(result).flatMap(({ words }) => words).filter(({ text }) => text.trim())
      .map((word) => ({ ...back(word), symbols: (word.symbols || []).map(back) }));
  }

  /** Renglones que se saltó: filas de manchas del tamaño de una letra donde no se leyó nada. */
  async function readMissed(run, clean, page, lines, onProgress) {
    const words = lines.flatMap((line) => line.words).filter(({ confidence }) => confidence >= 40);
    const letter = medianOf(words.map(({ bbox }) => bbox.y1 - bbox.y0));
    if (words.length < 20) return [];
    const loose = findBlobs(page).blobs.slice(1).filter((blob) => {
      const [across, down] = [blob.x1 - blob.x0, blob.y1 - blob.y0];
      return down > letter * 0.5 && down < letter * 2.2 && across > letter * 0.1 && across < letter * 4
        && !words.some(({ bbox }) => areNear(bbox, blob, 0));
    }).sort((a, b) => a.x0 - b.x0);
    const rows = [];
    for (const blob of loose) {
      const row = rows.find(({ last }) => blob.x0 - last.x1 < letter * 1.6 && Math.abs(blob.y1 - last.y1) < letter * 0.4);
      if (row) { row.count += 1; row.last = blob; row.box = joinBoxes(row.box, blob); } else rows.push({ count: 1, last: blob, box: joinBoxes(blob, blob) });
    }
    const missed = await waitAll(rows.filter((row) => row.count >= 8 && row.box.x1 - row.box.x0 > letter * 6).slice(0, 20).map(async ({ box, count }) => {
      const area = { x0: Math.max(0, box.x0 - 8), x1: Math.min(clean.width, box.x1 + 8), y0: Math.max(0, box.y0 - 4), y1: Math.min(clean.height, box.y1 + 4) };
      const found = await readPiece(run, clean, area, box.y1 - box.y0, onProgress);
      if (sureness(found) < 70 || found.reduce((sum, { text }) => sum + text.length, 0) < count * 0.5) return null;
      const base = medianOf(found.map(({ text, bbox }) => bbox.y1 - (/[gjpqyçQ,;]/.test(text) ? (bbox.y1 - bbox.y0) * 0.2 : 0)));
      return { words: found, bbox: box, baseline: { x0: box.x0, x1: box.x1, y0: base, y1: base } };
    }));
    return missed.filter(Boolean);
  }

  /** Parte un renglón en trozos cortos: si viene inclinado, no se mete el renglón de al lado. */
  function lineChunks(words, widest) {
    const chunks = [];
    for (const word of words) {
      const last = chunks.at(-1);
      if (last && word.bbox.x1 - last[0].bbox.x0 < widest) last.push(word); else chunks.push([word]);
    }
    return chunks;
  }

  // Otras formas de mirar una copia gastada: con la letra cursiva puesta derecha y con las motas más borrosas.
  const LOOKS = [{ slant: 0.2, blur: 0 }, { slant: 0, blur: 2.5 }];
  // Con el lector entrenado para copias gastadas basta con él: derecha y borrosa.
  const WORN_LOOKS = [{ slant: 0, blur: 2.5, isWorn: true }];

  /** Lee la hoja entera con otro aspecto. Las medidas que devuelve son las de la hoja. */
  async function readLook(run, clean, { slant, blur, isWorn }, onProgress) {
    const canvas = document.createElement('canvas');
    canvas.width = clean.width;
    canvas.height = clean.height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (blur) context.filter = `blur(${blur}px)`;
    const middle = clean.height / 2;
    context.setTransform(1, 0, slant, 1, -slant * middle, 0);
    context.drawImage(clean, 0, 0);
    const image = toImage(canvas);
    canvas.width = 0;
    const result = await run(async (worker) => {
      if (isWorn) await prepareWorn(worker);
      return ask(worker, { image, mode: '6', isWorn }, onProgress);
    });
    return linesOf(result).flatMap(({ words }) => words).filter(({ text }) => /[\p{L}\p{N}]/u.test(text)).map((word) => {
      const shift = Math.round(slant * (middle - (word.bbox.y0 + word.bbox.y1) / 2));
      const back = (item) => ({ ...item, bbox: { ...item.bbox, x0: item.bbox.x0 + shift, x1: item.bbox.x1 + shift } });
      return { ...back(word), symbols: (word.symbols || []).map(back) };
    });
  }

  /**
   * Copia con motas: se lee varias veces y, palabra por palabra, gana la que más se repite,
   * la más segura y la que existe en el vocabulario. No añade palabras que la primera no vio.
   */
  async function voteReadings(run, clean, lines, first, looks, onProgress) {
    const known = (text) => {
      const core = text.replace(/[^\p{L}]/gu, '');
      if (/\d/.test(text)) return core ? 0 : 25;
      if (Caja.isCommon(core)) return core.length > 1 ? 40 : 15;
      return core.length > 3 && Caja.isWord(core) ? 28 : 0;
    };
    const plain = (some) => some.map(({ text }) => text).join('').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
    const spanOf = (some) => Math.max(...some.map(({ bbox }) => bbox.x1)) - Math.min(...some.map(({ bbox }) => bbox.x0));
    const others = first.length ? [first.flatMap(({ words }) => words).filter(({ text }) => /[\p{L}\p{N}]/u.test(text))] : [];
    others.push(...await waitAll(looks.map((look) => readLook(run, clean, look, onProgress))));
    const isSame = (a, b) => {
      const middle = (b.y0 + b.y1) / 2;
      return middle > a.y0 && middle < a.y1 && Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > Math.min(a.x1 - a.x0, b.x1 - b.x0) * 0.3;
    };
    const usual = medianOf(lines.flatMap(({ words }) => words).map(({ bbox }) => bbox.y1 - bbox.y0));
    return lines.map((line) => {
      // Al empezar y al acabar un renglón puede haber media palabra: «es-» y «ta». Ahí no manda el vocabulario.
      const texts = line.words.filter(({ text }) => /[\p{L}\p{N}]/u.test(text));
      const ends = [texts[0], texts.at(-1)];
      // Cada grupo es un sitio del renglón, con lo que vio ahí cada lectura.
      let groups = line.words.map((word) => ({ readings: [[word], ...others.map(() => [])] }));
      others.forEach((words, i) => {
        for (const word of words) {
          const hit = groups.filter(({ readings }) => readings[0].some(({ text, bbox }) => /[\p{L}\p{N}]/u.test(text) && bbox.y1 - bbox.y0 < usual * 1.8 && isSame(bbox, word.bbox)));
          if (!hit.length || hit.length > 3) continue;
          const joined = { readings: hit[0].readings.map((_, k) => hit.flatMap(({ readings }) => readings[k])) };
          joined.readings[i + 1].push(word);
          groups[groups.indexOf(hit[0])] = joined;
          groups = groups.filter((group) => !hit.includes(group));
        }
      });
      const words = groups.flatMap(({ readings }) => {
        const options = readings.filter((some) => some.length);
        if (options.length < 2) return readings[0];
        const widest = Math.max(...options.map(spanOf));
        const agree = (some) => options.filter((other) => plain(other) === plain(some)).length - 1;
        const points = (some) => sureness(some) * 0.6 + agree(some) * 12 - (spanOf(some) < widest * 0.85 ? 25 : 0) + (some === readings[0] ? 3 : 0)
          + (isEnd ? 0 : 1) * some.reduce((sum, { text }) => sum + text.length * known(text), 0) / some.reduce((sum, { text }) => sum + text.length, 0);
        const isEnd = readings[0].some((word) => ends.includes(word)) && plain(readings[0]).length < 5;
        // Una cifra solo se da por segura si coinciden los dos lectores; si no, se marca para revisarla.
        const digits = (some) => some.map(({ text }) => text).join('').replace(/\D/g, '');
        const best = options.reduce((a, b) => (points(b) > points(a) ? b : a)).sort((a, b) => a.bbox.x0 - b.bbox.x0);
        const isSure = agree(best) > 0 && (!first.length || !digits(best) || digits(readings[0]) === digits(readings[1]));
        for (const word of best) {
          if (isSure) word.isAgreed = true;
          else if (/\d/.test(word.text)) word.confidence = Math.min(word.confidence, UNSURE);
        }
        // Lo que vio cada lectura ayuda después a encontrar la palabra en el vocabulario.
        if (best.length === 1 && !agree(best) && options.every((some) => some.length === 1)) best[0].votes = { text: best[0].text, all: options.map(([{ text }]) => text) };
        return best;
      });
      return { ...line, words };
    });
  }

  /**
   * Segunda lectura de un texto corrido, trozo a trozo: se equivoca en palabras distintas.
   * Donde las dos coinciden, vale; donde no, una tercera lectura de cerca desempata.
   */
  async function compareReadings(run, clean, lines, onProgress) {
    const textOf = (some) => some.map(({ text }) => text).join(' ');
    const crosses = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > Math.min(a.x1 - a.x0, b.x1 - b.x0) * 0.3;
    const heightOf = (some) => medianOf(some.map(({ bbox }) => bbox.y1 - bbox.y0));
    const common = heightOf(lines.flatMap(({ words }) => words));
    // Entre lecturas distintas pesa más la que da palabras que se repiten claras en la hoja.
    const seen = new Map();
    for (const { text, confidence } of lines.flatMap(({ words }) => words)) if (confidence >= 90) seen.set(coreOf(text), (seen.get(coreOf(text)) || 0) + 1);
    // Y la que da palabras que existen: «novecientos» gana a «novectentos».
    const exists = (text) => { const core = text.replace(/[^\p{L}]/gu, ''); return core.length > 2 && Caja.isWord(core); };
    const score = (some) => sureness(some) + (some.every(({ text }) => seen.get(coreOf(text)) > 1) ? 12 : 0) + (some.filter(({ text }) => exists(text)).length / some.length) * 25;
    let left = MAX_TIES;
    const seconds = await waitAll(lines.map(async (line) => {
      const tall = heightOf(line.words);
      if (tall > common * 1.25) return null; // El membrete se relee aparte
      const pieces = [];
      const sorted = [...line.words].sort((a, b) => a.bbox.x0 - b.bbox.x0);
      for (const chunk of lineChunks(sorted, clean.width * 0.3)) {
        if (chunk.every(({ confidence }) => confidence >= SURE)) continue; // Casi nunca se equivoca
        const box = chunk.map(({ bbox }) => bbox).reduce(joinBoxes);
        const area = { x0: Math.max(0, box.x0 - 10), x1: Math.min(clean.width, box.x1 + 10), y0: Math.max(0, box.y0 - 4), y1: Math.min(clean.height, box.y1 + 4) };
        if (tall >= 10 && box.y1 - box.y0 < tall * 2.5) pieces.push(readPiece(run, clean, area, box.y1 - box.y0, onProgress));
      }
      return (await waitAll(pieces)).flat();
    }));
    await waitAll(lines.map(async (line, i) => {
      const near = seconds[i];
      if (!near) return;
      const groups = [];
      for (const item of [...line.words.map((word) => ({ word, side: 'own' })), ...near.map((word) => ({ word, side: 'other' }))].sort((a, b) => a.word.bbox.x0 - b.word.bbox.x0)) {
        const last = groups.at(-1);
        if (last && last.items.some((other) => other.side !== item.side && crosses(other.word.bbox, item.word.bbox))) last.items.push(item);
        else groups.push({ items: [item] });
      }
      const decide = async ({ items }) => {
        const [own, other] = ['own', 'other'].map((side) => items.filter((item) => item.side === side).map(({ word }) => word));
        if (!other.length) return own;
        if (!own.length) return sureness(other) > 85 && /[\p{L}\p{N}]/u.test(textOf(other)) ? other : [];
        if (textOf(own) === textOf(other)) {
          own.forEach((word, i) => { word.confidence = Math.max(word.confidence, other[i].confidence); word.isAgreed = true; });
          return own;
        }
        const box = items.map(({ word }) => word.bbox).reduce(joinBoxes);
        const height = box.y1 - box.y0;
        let third = [];
        if (left > 0 && height >= 10 && height <= 150) {
          left -= 1; // Se reparten por orden, antes de esperar a ninguna lectura
          // No debe entrar un trozo de la palabra de al lado.
          const before = Math.max(-Infinity, ...line.words.filter(({ bbox }) => bbox.x1 <= box.x0 + 2).map(({ bbox }) => bbox.x1));
          const after = Math.min(Infinity, ...line.words.filter(({ bbox }) => bbox.x0 >= box.x1 - 2).map(({ bbox }) => bbox.x0));
          const area = {
            x0: Math.max(0, box.x0 - 12, (before + box.x0) / 2), x1: Math.min(clean.width, box.x1 + 12, (after + box.x1) / 2),
            y0: Math.max(0, box.y0 - 4), y1: Math.min(clean.height, box.y1 + 4),
          };
          third = await readPiece(run, clean, area, height, onProgress);
        }
        const winner = [own, other].find((some) => textOf(some) === textOf(third));
        // Una clave que cuadra con su dígito final no puede ser casualidad.
        const key = [own, other, third].find((some) => some.length === 1 && Caja.isValidKey(some[0].text));
        const best = key || winner || [own, other, third].filter((some) => some.length).reduce((a, b) => (score(b) > score(a) ? b : a));
        const isNumber = new Set([own, other].map(digitsOf)).size > 1;
        for (const word of best) {
          word.isAgreed = true;
          if (key) continue;
          if (winner) word.confidence = Math.max(word.confidence, 76);
          else word.confidence = Math.min(word.confidence, isNumber ? UNSURE : 80);
          // Las cifras en las que no hubo acuerdo se marcan, aunque dos de tres coincidan.
          if (isNumber && /\d/.test(word.text)) word.confidence = Math.min(word.confidence, UNSURE);
        }
        return best;
      };
      line.words = (await waitAll(groups.map(decide))).flat();
    }));
  }

  /**
   * El membrete suele venir con letra grande y tramada, que se lee mal a su tamaño: se
   * reduce, y cada trozo separado por un hueco se lee aparte.
   */
  async function rereadHeadings(run, clean, { ink, width, height }, lines, { column, leaders }, onProgress) {
    const heightOf = (words) => medianOf(words.map(({ bbox }) => bbox.y1 - bbox.y0));
    const common = heightOf(lines.flatMap(({ words }) => words));
    // El membrete está por encima del primer renglón largo y de la primera tira de guiones.
    const start = Math.min(...leaders.map(({ y0, y1 }) => Math.min(y0, y1)), ...lines.filter(({ words }) => lettersIn(words) > 60).map(({ words }) => Math.min(...words.map(({ bbox }) => bbox.y0))));
    for (const line of lines.filter(({ words }) => heightOf(words) > common * 1.25 && words.every(({ bbox }) => (bbox.y0 + bbox.y1) / 2 < start - common)).slice(0, 8)) {
      const sure = line.words.filter(({ text, confidence }) => confidence >= 60 && /[\p{L}\p{N}]/u.test(text));
      if (!sure.length || sure.every(({ confidence }) => confidence > 95)) continue;
      const tall = heightOf(sure);
      const [top, bottom] = [medianOf(sure.map(({ bbox }) => bbox.y0)), medianOf(sure.map(({ bbox }) => bbox.y1))];
      // Los datos se separan por los huecos sin tinta, no por las palabras: mal leídas, se juntan.
      const groups = [];
      for (let x = Math.min(...sure.map(({ bbox }) => bbox.x0)); x < Math.min(width, column.x1 + tall); x += 1) {
        let hasInk = false;
        for (let y = top; y < bottom && !hasInk; y += 1) hasInk = ink[y * width + x] > 0;
        if (!hasInk) continue;
        const last = groups.at(-1);
        if (last && x - last.x1 < tall * 0.9) last.x1 = x + 1; else groups.push({ x0: x, x1: x + 1 });
      }
      const result = [];
      for (const { x0, x1 } of groups.filter((group) => group.x1 - group.x0 > tall * 0.4)) {
        const rowHasInk = (y) => { for (let x = x0; x < x1; x += 1) if (ink[y * width + x]) return true; return false; };
        let [y0, y1] = [top, bottom];
        while (y0 > Math.max(0, top - tall * 0.5) && rowHasInk(y0 - 1)) y0 -= 1;
        while (y1 < Math.min(height - 1, bottom + tall * 0.5) && rowHasInk(y1)) y1 += 1;
        // Lo que sigue por arriba y por abajo del renglón es un escudo o un sello, no letras.
        if (y0 <= top - tall * 0.5 && y1 >= bottom + tall * 0.5) continue;
        const old = line.words.filter(({ bbox }) => (bbox.x0 + bbox.x1) / 2 > x0 && (bbox.x0 + bbox.x1) / 2 < x1);
        const area = { x0: Math.max(0, x0 - 8), x1: Math.min(width, x1 + 8), y0: Math.max(0, y0 - 6), y1: Math.min(height, y1 + 6) };
        const readings = await waitAll([30, 26, 22, 18].map((size) => readPiece(run, clean, area, tall, onProgress, size / tall)));
        // Un número que cambia según cómo se mire hay que revisarlo; vale el que más se repite.
        const votes = (reading) => readings.filter((other) => digitsOf(other) === digitsOf(reading)).length;
        const most = Math.max(...readings.map(votes));
        const best = readings.filter((reading) => votes(reading) === most).reduce((a, b) => (sureness(b) > sureness(a) ? b : a), most > 1 && digitsOf(old) !== digitsOf(readings.find((reading) => votes(reading) === most)) ? [] : old);
        if (new Set(readings.map(digitsOf)).size > 1) for (const word of best) if (/\d{2}/.test(word.text)) word.confidence = Math.min(word.confidence, UNSURE);
        result.push(...best);
      }
      if (lettersIn(result) >= lettersIn(sure) * 0.7) line.words = result;
    }
  }

  /** Vuelve a leer, solas y más grandes, las palabras dudosas. Se queda con lo que se lea más claro. */
  async function reread(run, clean, lines, onProgress, isWorn = false) {
    const isDoubtful = ({ text, confidence, isAgreed }) => !isAgreed && /[\p{L}\p{N}]/u.test(text) && (confidence < DOUBTFUL || (/\p{N}{3}/u.test(text) && confidence < 95) || (/\p{N}/u.test(text) && confidence < 88));
    const count = lines.reduce((sum, { words }) => sum + words.length, 0);
    const groups = lines.flatMap((line) => {
      const found = [];
      line.words.forEach((word, i) => {
        if (!isDoubtful(word)) return;
        const last = found.at(-1);
        if (last && last.end === i) last.end = i + 1; else found.push({ line, start: i, end: i + 1 });
      });
      return found;
    });
    // Letra a mano o una hoja muy sucia: verla de cerca no la aclara.
    if (groups.reduce((sum, { start, end }) => sum + end - start, 0) > count * 0.3) return;
    for (const group of groups.slice(0, MAX_REREADS)) group.words = group.line.words.slice(group.start, group.end);
    const rereadGroup = async ({ line, words }) => {
      const box = words.map(({ bbox }) => bbox).reduce(joinBoxes);
      const start = line.words.indexOf(words[0]);
      const height = box.y1 - box.y0;
      const before = line.words[start - 1]?.bbox.x1 ?? -Infinity;
      const after = line.words[start + words.length]?.bbox.x0 ?? Infinity;
      const [x0, x1] = [Math.max(0, box.x0 - 12, (before + box.x0) / 2), Math.min(clean.width, box.x1 + 12, (after + box.x1) / 2)];
      const [y0, y1] = [Math.max(0, box.y0 - 4), Math.min(clean.height, box.y1 + 4)];
      if (height < 10 || height > 150 || x1 - x0 < 8) return;
      const sure = sureness(words);
      const again = await readPiece(run, clean, { x0, y0, x1, y1 }, height, onProgress, undefined, isWorn && !digitsOf(words));
      const [digits, otherDigits] = [words, again].map(digitsOf);
      if (!again.length || (!digits && lettersIn(again) < lettersIn(words) * 0.6)) return;
      const isOther = digits && digits !== otherDigits;
      // Dos lecturas con cifras distintas: una está mal y no se sabe cuál, así que se marca.
      if (isOther && sureness(again) > 60) for (const word of [...words, ...again]) if (/\d/.test(word.text)) word.confidence = Math.min(word.confidence, UNSURE);
      const isNumber = (some) => some.every(({ text }) => /^[($]*\d[\d.,]*\)?[.,;:]*$/.test(text));
      if (isOther && isNumber(words) && !(isNumber(again) && digits.length === otherDigits.length)) return;
      if (sureness(again) <= sure + (isOther ? 20 : 8)) return;
      line.words.splice(start, words.length, ...again);
    };
    // Las de un mismo renglón van en orden: cada una mira dónde acaba la anterior.
    const byLine = new Map();
    for (const group of groups.slice(0, MAX_REREADS)) byLine.set(group.line, [...(byLine.get(group.line) || []), group]);
    await waitAll([...byLine.values()].map(async (some) => { for (const group of some) await rereadGroup(group); }));
  }

  /** Lee la hoja girada `turn` grados, después de enderezarla. */
  async function readTurned(worker, canvas, turn, onProgress) {
    const run = createCrew(worker);
    let page = turn ? turned(canvas, turn) : canvas;
    const skew = await ask(worker, { skewOf: toImage(page) }, onProgress);
    // Tesseract solo mide bien inclinaciones pequeñas.
    if (Math.abs(skew) >= 0.002 && Math.abs(skew) < 0.3) {
      const crooked = page;
      page = turned(crooked, skew * 180 / Math.PI);
      if (crooked !== canvas) crooked.width = 0;
    }
    const { clean, ...found } = prepare(page);
    const isBlock = removeSpecks(clean, found); // Entre tanta mota, buscar columnas parte los renglones
    const image = toImage(clean);
    // La primera lectura lleva los guiones: sin ellos, Tesseract cree que hay columnas.
    // Una raya gastada no es un relleno de guiones.
    const leaders = findLeaders(found).filter(({ x0, x1, y0, y1 }) => !found.horizontal.some(({ position, from, to }) => Math.abs(position - (y0 + y1) / 2) < 14
      && Math.min(to, x1) - Math.max(from, x0) > (x1 - x0) * 0.4));
    eraseLeaders(clean, found, leaders);
    // La imagen se manda copiada: puede hacer falta otra vez.
    let result = await ask(worker, { image, mode: isBlock ? '6' : '3' }, onProgress);
    let lines = cutLeaders(linesOf(result), leaders);
    const column = !isBlock && findProse(lines);
    // Con el relleno de guiones de una escritura siempre es un solo bloque de renglones.
    const isTypewriter = typewriterPitch(lines) > 0;
    if (column && skipsRows(found, lines, column)) {
      const again = await ask(worker, { image, mode: '6' }, onProgress);
      const others = cutLeaders(linesOf(again), leaders);
      if (lettersOf(others) > lettersOf(lines)) { result = again; lines = others; }
    }
    let hasWorn = false;
    if (isBlock && findProse(lines)) {
      // Sin conexión puede faltar el lector de copias gastadas: entonces lee el normal, como siempre.
      hasWorn = await prepareWorn(worker).then(() => true, () => false);
      // Los renglones los pone el lector normal; el entrenado vota dos veces.
      const worn = hasWorn ? cutLeaders(linesOf(await ask(worker, { image, mode: '6', isWorn: true }, onProgress)), leaders) : [];
      const isUseful = Boolean(findProse(worn));
      lines = await voteReadings(run, clean, lines, isUseful ? worn : [], isUseful ? WORN_LOOKS : LOOKS, onProgress);
    }
    const upright = lines.filter(isUpright);
    if (lettersOf(upright) > lettersOf(lines) * 0.5) {
      if (column) await compareReadings(run, clean, upright, onProgress);
      if (column) await rereadHeadings(run, clean, found, upright, { column, leaders }, onProgress);
      await reread(run, clean, upright, onProgress, hasWorn);
      if (!isBlock && findProse(upright)) upright.push(...await readMissed(run, clean, found, upright, onProgress));
    }
    clean.width = 0;
    return {
      ...found, leaders, isWorn: isBlock, canvas: page, confidence: result.confidence, lines: upright,
      letters: lettersOf(upright), sideways: lettersOf(lines) - lettersOf(upright),
    };
  }

  /**
   * Reconoce el texto de un canvas. Devuelve { canvas, lines, horizontal,
   * vertical, faint, pictures, drawings, confidence }, donde `canvas` es la hoja ya derecha y
   * todas las medidas son píxeles suyos.
   */
  async function recognizeText(canvas, onProgress = async () => {}) {
    if (isBlank(canvas)) return { canvas, lines: [], horizontal: [], vertical: [], faint: [], pictures: [], drawings: [], clear: [], taken: 0, confidence: 0 };
    const best = await withEngine(async (worker) => {
      let found = await readTurned(worker, canvas, 0, onProgress);
      // Con bastantes letras claras la hoja está derecha, aunque lo escrito a mano baje la media.
      const isClear = found.letters > 120 && found.letters > found.sideways * 3;
      if (!isClear && (found.confidence < MIN_CONFIDENCE || found.sideways > found.letters)) {
        for (const turn of [90, 270, 180]) {
          const page = await readTurned(worker, canvas, turn, onProgress);
          const isBetter = page.letters > found.letters;
          const worse = isBetter ? found : page;
          if (worse.canvas !== canvas) worse.canvas.width = 0;
          if (isBetter) found = page;
          if (found === page && page.confidence > 80 && page.letters > page.sideways) break;
        }
      }
      return found;
    });
    // Perder una palabra o una cifra es peor que leerla mal: solo se quitan las que parecen manchas.
    const isReal = ({ text, confidence }) => /^[\p{L}\p{N}]{4,}[.,:;]?$|\p{N}.*\p{N}|^\p{Sc}$|^[IVXYLl1|]{1,5}[.,]-?$/u.test(text)
      || (text.trim() && confidence >= (text.length < 3 ? 45 : MIN_WORD_CONFIDENCE));
    const pitch = typewriterPitch(best.lines);
    best.lines = best.lines.map((line) => {
      const words = line.words.filter(isReal);
      return { ...line, words: pitch ? joinDashes(spaceTypewriter(words, pitch)) : words.flatMap((word) => splitWord(word, best, medianOf(words.map(({ bbox }) => bbox.y1 - bbox.y0)), medianOf(words.slice(1).map(({ bbox }, i) => bbox.x0 - words[i].bbox.x1).filter((gap) => gap > 0)))) };
    }).filter(({ words }) => words.length);
    best.pitch = pitch;
    const column = findProse(best.lines);
    best.isProse = Boolean(column);
    if (column) best.lines = trimMargins(best.lines, column);
    // Una hoja gastada con firmas y huecos no llega a texto corrido, pero sus renglones también marcan la columna.
    const sides = column || (best.isWorn && findSides(best.lines));
    const { seals, lines: unsealed, under } = sides ? findSeals(best, best.lines, sides) : { seals: [], lines: best.lines, under: [] };
    best.lines = unsealed;
    const isSealed = Boolean(sides) && (best.isWorn || pitch > 0 || seals.length > 0);
    best.lines = Caja.fixReading(best.lines, best.isProse, best.isWorn);
    Object.assign(best, findDrawings(best, best.lines, column, isSealed));
    // Una sola letra o cifra, mucho menor que las demás, es una mota.
    const usual = medianOf(best.lines.flatMap(({ words }) => words.map(({ bbox }) => bbox.y1 - bbox.y0)));
    best.lines = best.lines.filter(({ words: [word, next] }) => next || word.text.length > 1 || word.confidence > 85 || word.bbox.y1 - word.bbox.y0 > usual * 0.7);
    best.isCopy = isSealed;
    if (isSealed) {
      // Lo que se sale de la columna es de la hoja de al lado: bordes, sombras y medios sellos.
      const isOwn = (box) => box.x0 > sides.x0 - 20 && box.x1 < sides.x1 + 20 && !seals.some((seal) => areNear(seal, box, 0));
      best.drawings = [...seals, ...best.drawings.filter(isOwn)];
      best.pictures = best.pictures.filter(isOwn);
    }
    if (column) best.lines = dropEchoes(dropStains(best.lines, best.drawings));
    if (isSealed && (best.isWorn || seals.length || under.length)) {
      const { layers, lines } = findUnder(best, best.lines, sides, seals, under);
      best.lines = lines;
      best.drawings = [...best.drawings.filter((box) => box.size || !layers.some((layer) => areNear(box, layer, 0))), ...layers];
    }
    if (column && !best.isWorn && !pitch) checkAccents(best, best.lines);
    markUnderlines(best, best.lines);
    if (!column) {
      // Las hojas que se dejan como imagen usan también lo que hay en los dibujos; un sello no debe decidir lo demás.
      markBold(best, best.clear, false);
      for (const word of best.clear.flatMap(({ words }) => words)) [word.heavy, word.bold] = [word.bold, undefined];
    }
    if (!column || !pitch) markBold(best, best.lines, Boolean(column)); // En la máquina de escribir, el grosor es la fuerza del golpe
    best.lines = addLeaders(best.lines, best.leaders);
    if (column && !best.isWorn) {
      evenBold(best.lines);
      if (!isSealed) markHidden(best.lines, best.drawings, column);
    }
    // Solo se borra del dibujo lo que de verdad sale como texto.
    const written = best.lines.flatMap(({ words }) => words.map(({ bbox }) => bbox));
    for (const box of best.drawings) if (box.erase) box.erase = box.erase.filter((bbox) => written.some((other) => areNear(bbox, other, -2)));
    delete best.ink;
    delete best.mask;
    delete best.leaders;
    return best;
  }

  Object.assign(Caja, { recognizeText, MAX_ENGINES });
})(window.Caja);