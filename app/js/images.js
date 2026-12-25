/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Lectura y escritura de imágenes con Canvas y heic2any. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { UserError } = Caja;
  const HEIC_TIMEOUT_MS = 90000;

  /** File HEIC -> PNG ya decodificado. Se libera junto con el archivo. */
  const heicCache = new WeakMap();

  async function heicToPng(file) {
    if (heicCache.has(file)) return heicCache.get(file);

    await Caja.loadScript('vendor/heic2any.min.js');
    let timer;
    try {
      const output = await Promise.race([
        heic2any({ blob: file, toType: 'image/png' }),
        // Con ciertos archivos dañados heic2any no responde nunca.
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('heic2any: tiempo agotado')), HEIC_TIMEOUT_MS);
        }),
      ]);
      const png = Array.isArray(output) ? output[0] : output;
      heicCache.set(file, png);
      return png;
    } catch (error) {
      console.error(error);
      throw new UserError(tx('No se pudo leer este HEIC: está dañado o usa una variante no compatible.'));
    } finally {
      clearTimeout(timer);
    }
  }

  async function decode({ file, kind }) {
    try {
      // Safari abre HEIC de forma nativa; los demás navegadores fallan aquí.
      return await createImageBitmap(file);
    } catch {
      if (kind !== 'heic') throw new UserError(tx('No se pudo leer la imagen: el archivo está dañado.'));
    }
    return createImageBitmap(await heicToPng(file));
  }

  /** Decodifica, ejecuta `use(bitmap)` y libera la memoria pase lo que pase. */
  async function withBitmap(item, use) {
    const bitmap = await decode(item);
    try {
      return await use(bitmap);
    } finally {
      bitmap.close();
    }
  }

  /** Dibuja el mapa de bits y lo codifica como 'jpg', 'png' o 'webp'. */
  async function encode(bitmap, kind, { quality, width = bitmap.width, height = bitmap.height } = {}) {
    const { mime, label } = Caja.FORMATS[kind];
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new UserError(tx('El navegador se quedó sin memoria para esta imagen.'));

    if (kind === 'jpg') {
      // JPG no admite transparencia: sin fondo, las zonas vacías saldrían negras.
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
    canvas.width = 0; // Libera la memoria del canvas de inmediato (Safari).
    if (!blob) throw new UserError(tx`La imagen es demasiado grande para este navegador (${width} × ${height} px).`);
    if (blob.type !== mime) throw new UserError(tx`Este navegador no puede crear archivos ${label}.`);
    return blob;
  }

  /** Verifica que la imagen se abre y obtiene medidas y miniatura. */
  function inspectImage(item) {
    return withBitmap(item, async (bitmap) => {
      const scale = Math.min(1, 112 / Math.min(bitmap.width, bitmap.height));
      const thumb = await encode(bitmap, 'png', {
        width: Math.max(1, Math.round(bitmap.width * scale)),
        height: Math.max(1, Math.round(bitmap.height * scale)),
      });
      return { detail: `${bitmap.width} × ${bitmap.height} px`, thumb };
    });
  }

  /** Safari antiguo no codifica WebP y devuelve PNG sin avisar. */
  const supportsWebp = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    return canvas.toDataURL('image/webp').startsWith('data:image/webp');
  })();

  Object.assign(Caja, { withBitmap, encode, inspectImage, supportsWebp });
})(window.Caja);
