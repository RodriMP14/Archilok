/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Reduce el peso de un PDF sin convertirlo en foto: el texto y los dibujos no se tocan.
 *
 * Lo que pesa casi siempre son las imágenes: cada una se ajusta al tamaño con el que
 * se ve en la página. Además se unen los datos repetidos y se quita lo que nadie usa.
 */
(function (Caja) {
  'use strict';

  const { PDFName, PDFDict, PDFArray, PDFNumber, PDFBool, PDFRef, PDFStream, PDFRawStream, decodePDFRawStream } = PDFLib;
  const name = (text) => PDFName.of(text);
  const MIN_BYTES = 3000; // Menos que eso no compensa
  const MIN_SIDE = 32;
  const MAX_DEPTH = 6;
  const LANES = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));

  const LEVELS = {
    high: { dpi: 220, quality: 0.84 },
    medium: { dpi: 150, quality: 0.72 },
    small: { dpi: 96, quality: 0.5 },
  };
  /** Del más bonito al más ligero, para cuando hay que caber en un límite. */
  const STEPS = [LEVELS.high, LEVELS.medium, { dpi: 120, quality: 0.6 }, LEVELS.small, { dpi: 72, quality: 0.35 }];

  const numberIn = (dict, key) => { const value = dict.lookup(name(key)); return value instanceof PDFNumber ? value.asNumber() : 0; };
  const isImage = (object) => object instanceof PDFRawStream && object.dict.lookup(name('Subtype')) === name('Image');

  // --- Con qué tamaño se ve cada imagen ---------------------------------------------

  /** ref -> [ancho, alto] mayores, en puntos. */
  async function measureImages(doc) {
    const sizes = new Map();
    const parsed = new Map(); // Los formularios se repiten en muchas páginas
    const { context } = doc;

    function walk(operations, resources, matrix, depth) {
      const group = resources?.lookup(name('XObject'));
      if (!(group instanceof PDFDict)) return;
      const stack = [];
      let current = matrix;
      for (const { op, args } of operations) {
        if (op === 'q') stack.push(current);
        else if (op === 'Q') current = stack.pop() || current;
        else if (op === 'cm') {
          const values = args.map(({ value }) => value);
          if (values.length === 6 && values.every(Number.isFinite)) current = Caja.multiplyMatrix(values, current);
        } else if (op === 'Do') {
          const key = args[0]?.text.slice(1).replace(/#([0-9a-f]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
          const ref = key && group.get(name(key));
          const stream = ref instanceof PDFRef ? context.lookup(ref) : null;
          if (!(stream instanceof PDFRawStream)) continue;
          if (isImage(stream)) {
            const [a, b, c, d] = current;
            const [width, height] = sizes.get(ref) || [0, 0];
            sizes.set(ref, [Math.max(width, Math.hypot(a, b)), Math.max(height, Math.hypot(c, d))]);
          } else if (depth < MAX_DEPTH) {
            if (!parsed.has(ref)) parsed.set(ref, Caja.parseContent(decodePDFRawStream(stream).decode()));
            const own = stream.dict.lookup(name('Resources'));
            const local = stream.dict.lookup(name('Matrix'));
            const values = local instanceof PDFArray ? local.asArray().map((_, i) => local.lookup(i)?.asNumber?.() ?? 0) : null;
            walk(parsed.get(ref), own instanceof PDFDict ? own : resources, values?.length === 6 ? Caja.multiplyMatrix(values, current) : current, depth + 1);
          }
        }
      }
    }

    for (const [index, page] of doc.getPages().entries()) {
      try {
        const resources = page.node.Resources();
        // Sin imágenes ni formularios no hace falta leer la página entera.
        if (resources?.lookup(name('XObject')) instanceof PDFDict) walk(Caja.parseContent(Caja.contentBytes(page.node)), resources, [1, 0, 0, 1, 0, 0], 0);
      } catch (error) {
        console.warn(`Página ${index + 1} sin medir:`, error);
      }
      if (index % 10 === 9) await Caja.yieldToUi();
    }
    return sizes;
  }

  // --- Lectura de imágenes ----------------------------------------------------------------

  const filtersOf = (dict) => {
    const filter = dict.lookup(name('Filter'));
    if (filter instanceof PDFArray) return filter.asArray().map((_, i) => String(filter.lookup(i)));
    return filter ? [String(filter)] : [];
  };

  /** Colores por píxel (1 o 3) si se pueden tratar sin alterar el tono; 0 si no. */
  function channelsOf(dict) {
    const space = dict.lookup(name('ColorSpace'));
    if (space === name('DeviceRGB')) return 3;
    if (space === name('DeviceGray')) return 1;
    if (!(space instanceof PDFArray)) return 0;
    const kind = space.lookup(0);
    if (kind === name('CalRGB')) return 3;
    if (kind === name('CalGray')) return 1;
    const profile = kind === name('ICCBased') && space.lookup(1);
    const count = profile instanceof PDFStream ? numberIn(profile.dict, 'N') : 0;
    return count === 1 || count === 3 ? count : 0;
  }

  /** Deshace el filtro previo a la compresión que usan PNG y TIFF. Devuelve null si no se conoce. */
  function undoPredictor(bytes, dict, width, height, channels) {
    let settings = dict.lookup(name('DecodeParms'));
    if (settings instanceof PDFArray) settings = settings.lookup(settings.size() - 1);
    const predictor = settings instanceof PDFDict ? numberIn(settings, 'Predictor') : 1;
    const stride = width * channels;
    if (predictor < 2) return bytes.length >= stride * height ? bytes : null;
    if (numberIn(settings, 'Columns') !== width || (numberIn(settings, 'Colors') || 1) !== channels || (numberIn(settings, 'BitsPerComponent') || 8) !== 8) return null;
    const result = new Uint8Array(stride * height);
    if (predictor === 2) {
      if (bytes.length < result.length) return null;
      for (let i = 0; i < result.length; i += 1) result[i] = bytes[i] + (i % stride >= channels ? result[i - channels] : 0);
      return result;
    }
    if (bytes.length < (stride + 1) * height) return null;
    for (let y = 0; y < height; y += 1) {
      const type = bytes[y * (stride + 1)];
      const from = y * (stride + 1) + 1;
      const row = y * stride;
      for (let x = 0; x < stride; x += 1) {
        const left = x >= channels ? result[row + x - channels] : 0;
        const above = y ? result[row + x - stride] : 0;
        let guess = 0;
        if (type === 1) guess = left;
        else if (type === 2) guess = above;
        else if (type === 3) guess = (left + above) >> 1;
        else if (type === 4) {
          const corner = y && x >= channels ? result[row + x - stride - channels] : 0;
          const estimate = left + above - corner;
          const [a, b, c] = [Math.abs(estimate - left), Math.abs(estimate - above), Math.abs(estimate - corner)];
          guess = a <= b && a <= c ? left : b <= c ? above : corner;
        }
        result[row + x] = bytes[from + x] + guess;
      }
    }
    return result;
  }

  /** Componentes de un JPG, según su cabecera. */
  function jpegChannels(bytes) {
    for (let i = 2; i + 9 < bytes.length;) {
      if (bytes[i] !== 0xff) return 0;
      const marker = bytes[i + 1];
      if (marker === 0xff) { i += 1; continue; }
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return bytes[i + 9];
      i += 2 + bytes[i + 2] * 256 + bytes[i + 3];
    }
    return 0;
  }

  const RAW = { imageOrientation: 'none', colorSpaceConversion: 'none', premultiplyAlpha: 'none' };

  /** Píxeles tal como los guarda el PDF, sin aplicarles giro ni perfil de color. */
  async function readImage({ dict, contents }) {
    const [width, height] = [numberIn(dict, 'Width'), numberIn(dict, 'Height')];
    const mask = dict.lookup(name('ImageMask'));
    if (Math.min(width, height) < MIN_SIDE || (mask instanceof PDFBool && mask.asBoolean())) return null;
    if (dict.lookup(name('Mask')) instanceof PDFArray || dict.has(name('Decode')) || dict.has(name('Alternates'))) return null; // Transparencia por color: cambiar un tono la rompería.
    const channels = channelsOf(dict);
    const filters = filtersOf(dict);
    if (!channels || (numberIn(dict, 'BitsPerComponent') || 8) !== 8) return null;
    const isJpeg = filters.at(-1) === '/DCTDecode';
    if (isJpeg) {
      if (filters.length > 1) return null;
      if (jpegChannels(contents) !== channels) return null;
      return { width, height, channels, isJpeg, bitmap: await createImageBitmap(new Blob([contents], { type: 'image/jpeg' }), RAW) };
    }
    if (filters.length !== 1 || !['/FlateDecode', '/LZWDecode'].includes(filters[0])) return null;
    const pixels = undoPredictor(decodePDFRawStream(PDFRawStream.of(dict, contents)).decode(), dict, width, height, channels);
    if (!pixels) return null;
    const image = new ImageData(width, height);
    const { data } = image;
    for (let i = 0, from = 0; i < data.length; i += 4, from += channels) {
      data[i] = pixels[from];
      data[i + 1] = pixels[channels === 3 ? from + 1 : from];
      data[i + 2] = pixels[channels === 3 ? from + 2 : from];
      data[i + 3] = 255;
    }
    return { width, height, channels, isJpeg: false, bitmap: await createImageBitmap(image, RAW) };
  }

  /** Transparencia de una imagen, reducida: se guarda sin pérdida para que no aparezcan halos. */
  function shrinkGray(context, bitmap, dict, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const drawing = canvas.getContext('2d', { willReadFrequently: true });
    drawing.imageSmoothingQuality = 'high';
    drawing.drawImage(bitmap, 0, 0, width, height);
    const { data } = drawing.getImageData(0, 0, width, height);
    Caja.freeCanvases(canvas);
    const gray = new Uint8Array(width * height);
    for (let i = 0; i < gray.length; i += 1) gray[i] = data[i * 4];
    const { dict: packed, contents } = context.flateStream(gray);
    const next = dict.clone(context);
    next.set(name('Filter'), packed.get(name('Filter')));
    next.delete(name('DecodeParms'));
    return { dict: next, bytes: contents };
  }

  async function shrinkImage(context, stream, shown, { dpi, quality }, isMask) {
    const source = await readImage(stream);
    if (!source) return null;
    try {
      const { width, height, channels, bitmap, isJpeg } = source;
      // Si no se sabe con qué tamaño se ve, se deja el suyo.
      const factor = shown ? Math.min(1, Math.max(shown[0] / 72 * dpi / width, shown[1] / 72 * dpi / height)) : 1;
      const isSmaller = factor < 0.9;
      const [w, h] = isSmaller ? [width, height].map((side) => Math.max(1, Math.round(side * factor))) : [width, height];
      let result;
      if (isMask) {
        if (!isSmaller || isJpeg) return null;
        result = shrinkGray(context, bitmap, stream.dict, w, h);
      } else {
        const blob = await Caja.encode(bitmap, 'jpg', { quality, width: w, height: h });
        const dict = stream.dict.clone(context);
        dict.set(name('Filter'), name('DCTDecode'));
        dict.set(name('BitsPerComponent'), PDFNumber.of(8));
        dict.delete(name('DecodeParms'));
        if (channels === 1) dict.set(name('ColorSpace'), name('DeviceRGB')); // El navegador siempre guarda en color.
        result = { dict, bytes: new Uint8Array(await blob.arrayBuffer()) };
      }
      if (result.bytes.length > stream.contents.length * 0.92) return null; // Perder calidad por nada, no.
      result.dict.set(name('Width'), PDFNumber.of(w));
      result.dict.set(name('Height'), PDFNumber.of(h));
      return PDFRawStream.of(result.dict, result.bytes);
    } finally {
      source.bitmap.close();
    }
  }

  // --- Lo repetido y lo que sobra ---------------------------------------------------------------

  /** Una misma foto o letra guardada varias veces pasa a estar una sola. */
  function mergeRepeated(context) {
    const groups = new Map();
    const replaced = new Map();
    for (const [ref, object] of context.enumerateIndirectObjects()) {
      if (!(object instanceof PDFRawStream) || object.contents.length < 200) continue;
      const { contents } = object;
      let print = contents.length;
      const step = Math.max(1, Math.floor(contents.length / 400));
      for (let i = 0; i < contents.length; i += step) print = (Math.imul(print, 31) + contents[i]) | 0;
      const key = `${print}|${object.dict}`;
      const same = (groups.get(key) || []).find((other) => other.contents.every((value, i) => value === contents[i]));
      if (same) replaced.set(ref, same.ref);
      else groups.set(key, [...(groups.get(key) || []), { ref, contents }]);
    }
    if (!replaced.size) return;
    const visit = (object) => {
      if (object instanceof PDFStream) visit(object.dict);
      else if (object instanceof PDFDict) {
        for (const [key, value] of object.entries()) {
          if (value instanceof PDFRef) { if (replaced.has(value)) object.set(key, replaced.get(value)); } else visit(value);
        }
      } else if (object instanceof PDFArray) {
        object.asArray().forEach((value, i) => {
          if (value instanceof PDFRef) { if (replaced.has(value)) object.set(i, replaced.get(value)); } else visit(value);
        });
      }
    };
    for (const [ref, object] of context.enumerateIndirectObjects()) if (!replaced.has(ref)) visit(object);
    replaced.forEach((_, ref) => context.delete(ref));
  }

  /** Miniaturas y datos privados del programa que lo creó: nadie los ve. */
  function dropExtras(doc) {
    for (const { node } of doc.getPages()) for (const key of ['Thumb', 'PieceInfo']) node.delete(name(key));
    doc.catalog.delete(name('PieceInfo'));
  }

  function packLoose(context) {
    for (const [ref, object] of context.enumerateIndirectObjects()) {
      if (!(object instanceof PDFRawStream) || object.dict.has(name('Filter')) || object.contents.length < 200) continue;
      const packed = context.flateStream(object.contents);
      if (packed.contents.length > object.contents.length * 0.95) continue;
      const dict = object.dict.clone(context);
      dict.set(name('Filter'), packed.dict.get(name('Filter')));
      dict.delete(name('DecodeParms'));
      context.assign(ref, PDFRawStream.of(dict, packed.contents));
    }
  }

  // --- Todo junto ---------------------------------------------------------------------------------

  async function compressOnce(file, level, report) {
    const doc = await Caja.openPdf(file);
    const { context } = doc;
    dropExtras(doc);
    Caja.dropOrphans(doc);
    mergeRepeated(context);
    await report(0.05);
    const shown = await measureImages(doc);
    const images = context.enumerateIndirectObjects().filter(([, object]) => isImage(object));
    const masks = new Set();
    const locked = new Set(); // Su transparencia exige que midan lo mismo
    for (const [ref, { dict }] of images) {
      for (const key of ['SMask', 'Mask']) {
        const mask = dict.get(name(key));
        if (!(mask instanceof PDFRef)) continue;
        masks.add(mask);
        const [width, height] = shown.get(ref) || [];
        const [w = 0, h = 0] = shown.get(mask) || [];
        if (width) shown.set(mask, [Math.max(w, width), Math.max(h, height)]);
        if (context.lookup(mask)?.dict?.has(name('Matte'))) { locked.add(mask); locked.add(ref); }
      }
    }
    // Las grandes primero: así las demás rellenan los huecos y se termina antes.
    const queue = images.filter(([ref, { contents }]) => contents.length >= MIN_BYTES && !locked.has(ref)).sort(([, a], [, b]) => b.contents.length - a.contents.length);
    const total = queue.reduce((sum, [, { contents }]) => sum + contents.length, 0) || 1;
    let done = 0;
    let failure = null;
    const lane = async () => {
      while (queue.length && !failure) {
        const [ref, stream] = queue.shift();
        try {
          const next = await shrinkImage(context, stream, shown.get(ref), level, masks.has(ref)).catch((error) => {
            console.warn('Una imagen se deja como está:', error);
            return null;
          });
          if (next) context.assign(ref, next);
          done += stream.contents.length;
          await report(0.1 + done / total * 0.8);
        } catch (error) {
          failure = error; // Se canceló
        }
      }
    };
    await Promise.all(Array.from({ length: LANES }, lane));
    if (failure) throw failure;
    packLoose(context);
    await report(0.95);
    return new Blob([await doc.save({ updateFieldAppearances: false })], { type: 'application/pdf' });
  }

  /**
   * Devuelve { blob, isUnchanged, isOverLimit }. `level`: 'high', 'medium' o 'small'; con
   * `limit` (bytes) usa la mejor calidad con la que quepa.
   */
  async function compressPdf(file, { level = 'medium', limit = 0 }, report) {
    if (limit && file.size <= limit) return { blob: file, isUnchanged: true, isOverLimit: false };
    const steps = limit ? STEPS : [LEVELS[level]];
    let best = null;
    // Se prueba por el medio y se descarta la mitad: con tres intentos bastan para cinco calidades.
    const tries = Math.ceil(Math.log2(steps.length + 1));
    for (let low = 0, high = steps.length - 1, i = 0; low <= high; i += 1) {
      const middle = (low + high) >> 1;
      const blob = await compressOnce(file, steps[middle], (fraction) => report((i + fraction) / tries));
      const fits = blob.size <= limit;
      if (!best || fits || blob.size < best.size) best = blob;
      if (fits) high = middle - 1; else low = middle + 1;
    }
    const isUnchanged = best.size > file.size * 0.97 && !(limit && best.size <= limit);
    const blob = isUnchanged ? file : best;
    return { blob, isUnchanged, isOverLimit: Boolean(limit) && blob.size > limit };
  }

  Object.assign(Caja, { compressPdf });
})(window.Caja);
