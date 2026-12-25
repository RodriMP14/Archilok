/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Operaciones con PDF sobre pdf-lib. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { PDFDocument } = PDFLib;
  const { UserError } = Caja;

  /** Fuentes estándar del PDF y su equivalente en pantalla. `baseline`: fracción del tamaño. */
  const FONTS = {
    sans: { css: 'Arial, Helvetica, sans-serif', baseline: 0.947, names: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'] },
    serif: { css: '"Times New Roman", Times, serif', baseline: 0.938, names: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'] },
    mono: { css: '"Courier New", Courier, monospace', baseline: 0.867, names: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'] },
  };

  const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] }; // Puntos (1/72")
  const PX_TO_PT = 72 / 96;
  const MAX_PAGE_PT = 14400; // Límite de Acrobat
  const JPG_QUALITY = 0.92;

  async function openPdf(file) {
    try {
      const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
      if (doc.getPageCount() === 0) throw new Error('PDF sin páginas');
      return doc;
    } catch (error) {
      if (/encrypt/i.test(error.message)) {
        throw new UserError(tx('Este PDF está protegido. Quítale la contraseña e inténtalo de nuevo.'));
      }
      console.error(error);
      throw new UserError(tx('No se pudo leer este PDF: el archivo está dañado.'));
    }
  }

  async function inspectPdf({ file }) {
    const doc = await openPdf(file);
    const pageCount = doc.getPageCount();
    return { detail: Caja.plural(pageCount, tx('página'), tx('páginas')), pageCount };
  }

  const toBlob = async (doc) => new Blob([await doc.save()], { type: 'application/pdf' });

  /** Nuevo PDF solo con esas páginas (índices desde 0). */
  async function keepPages(file, pages) {
    return copyToBlob(await openPdf(file), pages);
  }

  /** Nuevo PDF con esas páginas de un documento ya abierto. */
  async function copyToBlob(source, pages) {
    const output = await PDFDocument.create();
    (await output.copyPages(source, pages)).forEach((page) => output.addPage(page));
    if (Caja.dropLostPages(output)) Caja.dropOrphans(output);
    return toBlob(output);
  }

  // Al copiar páginas se pierde el formulario: lo rellenado se integra para no perderlo.
  const openToCopy = async (file) => openPdf(await Caja.flattenPdf(file, { fieldsOnly: true }));

  /** Un PDF por cada grupo de páginas (índices desde 0): [{ blob, pages }]. */
  async function splitPdf(file, groups, onProgress) {
    const source = await openToCopy(file);
    const pieces = [];
    for (const [i, pages] of groups.entries()) {
      await onProgress(i / groups.length);
      pieces.push({ blob: await copyToBlob(source, pages), pages });
    }
    return pieces;
  }

  /**
   * Reparte las páginas en orden, con todas las que quepan en `limit` bytes por archivo.
   * Una página que sola ya pasa del límite va en su propio archivo.
   */
  async function splitPdfBySize(file, limit, onProgress) {
    const source = await openToCopy(file);
    const count = source.getPageCount();
    const pieces = [];
    let guess = Math.max(1, Math.floor(count * limit / file.size));
    for (let start = 0; start < count;) {
      const rest = count - start;
      let best = null; // El mayor que cabe
      let tooMany = rest + 1; // El menor que no cabe
      let size = Math.min(guess, rest);
      while (tooMany - (best?.pages.length || 0) > 1) {
        await onProgress(start / count);
        const pages = Array.from({ length: size }, (_, i) => start + i);
        const blob = await copyToBlob(source, pages);
        if (blob.size <= limit) {
          best = { blob, pages };
          if (blob.size > limit * 0.92) break; // Casi lleno: no compensa seguir probando
        } else if (size === 1) {
          best = { blob, pages };
          break;
        } else tooMany = size;
        const fits = blob.size <= limit ? size : best?.pages.length || 0;
        size = Math.max(fits + 1, Math.min(tooMany - 1, Math.floor(size * limit / blob.size)));
      }
      pieces.push(best);
      start += best.pages.length;
      guess = best.pages.length;
    }
    return pieces;
  }

  /** `items`: [{ file, pages }], con `pages` null si van todas. */
  async function mergePdfs(items, onProgress) {
    const output = await PDFDocument.create();
    for (const [index, { file, pages: chosen }] of items.entries()) {
      await onProgress(index / items.length, file.name);
      const source = await openToCopy(file);
      const pages = await output.copyPages(source, chosen || source.getPageIndices());
      pages.forEach((page) => output.addPage(page));
    }
    if (Caja.dropLostPages(output)) Caja.dropOrphans(output);
    await onProgress(0.98, tx('Guardando el PDF'));
    return { blob: await toBlob(output), pages: output.getPageCount() };
  }

  /** Orientación EXIF de un JPG (1 = sin girar). pdf-lib la ignora. */
  function jpgOrientation(buffer) {
    const view = new DataView(buffer);
    try {
      let offset = 2;
      while (view.getUint8(offset) === 0xff) {
        const marker = view.getUint16(offset);
        if (marker === 0xffda) return 1; // Empiezan los datos de imagen
        const isExif = marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966;
        if (isExif) {
          const tiff = offset + 10;
          const little = view.getUint16(tiff) === 0x4949;
          const directory = tiff + view.getUint32(tiff + 4, little);
          const count = view.getUint16(directory, little);
          for (let i = 0; i < count; i += 1) {
            const entry = directory + 2 + i * 12;
            if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
          }
        }
        offset += 2 + view.getUint16(offset + 2);
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error; // EXIF truncado
    }
    return 1;
  }

  /** Incrusta JPG y PNG sin pérdida cuando se puede; el resto pasa por Canvas. */
  async function embedImage(doc, item) {
    if (item.kind === 'jpg' || item.kind === 'png') {
      const buffer = await item.file.arrayBuffer();
      try {
        if (item.kind === 'png') return await doc.embedPng(buffer);
        if (jpgOrientation(buffer) === 1) return await doc.embedJpg(buffer);
      } catch (error) {
        console.warn('Se recodifica la imagen:', error);
      }
    }
    const jpg = await Caja.withBitmap(item, (bitmap) => Caja.encode(bitmap, 'jpg', { quality: JPG_QUALITY }));
    return doc.embedJpg(await jpg.arrayBuffer());
  }

  function layout(image, pageSize, margin) {
    if (pageSize === 'fit') {
      const longest = Math.max(image.width, image.height);
      const scale = Math.min(PX_TO_PT, (MAX_PAGE_PT - margin * 2) / longest);
      const width = image.width * scale;
      const height = image.height * scale;
      return { page: [width + margin * 2, height + margin * 2], box: { x: margin, y: margin, width, height } };
    }
    const [short, long] = PAGE_SIZES[pageSize];
    const page = image.width > image.height ? [long, short] : [short, long];
    const scale = Math.min((page[0] - margin * 2) / image.width, (page[1] - margin * 2) / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    return { page, box: { x: (page[0] - width) / 2, y: (page[1] - height) / 2, width, height } };
  }

  async function imagesToPdf(items, { pageSize, margin }, onProgress) {
    const doc = await PDFDocument.create();
    for (const [index, item] of items.entries()) {
      await onProgress(index / items.length, item.file.name);
      const image = await embedImage(doc, item);
      const { page, box } = layout(image, pageSize, margin);
      doc.addPage(page).drawImage(image, box);
    }
    await onProgress(0.98, tx('Guardando el PDF'));
    return { blob: await toBlob(doc), pages: doc.getPageCount() };
  }

  Object.assign(Caja, { FONTS, openPdf, embedImage, inspectPdf, keepPages, splitPdf, splitPdfBySize, mergePdfs, imagesToPdf });
})(window.Caja);
