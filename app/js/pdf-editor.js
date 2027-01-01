/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Parte del editor de PDF que no depende de la pantalla: geometría de los
 * elementos y escritura del documento final.
 *
 * Cada elemento guarda su esquina superior izquierda (`x`, `y`) y su giro
 * (`angle`, en radianes) en coordenadas del PDF, y su contenido en coordenadas
 * propias con la Y hacia abajo. Así sobrevive a girar la página, al zoom y al
 * guardado sin conversiones intermedias.
 */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { FONTS, UserError } = Caja;
  const LINE_HEIGHT = 1.2;
  const HIGHLIGHT_OPACITY = 0.45;
  const CURVE = 0.5523; // Aproxima un cuarto de elipse con una curva de Bézier

  const localToPdf = ({ x, y, angle }, localX, localY) => [
    x + Math.cos(angle) * localX + Math.sin(angle) * localY,
    y + Math.sin(angle) * localX - Math.cos(angle) * localY,
  ];

  /** Recuadro que ocupa un elemento en la página. El ancho de un texto es aproximado. */
  function boundsOf(object) {
    const lines = object.type === 'text' ? object.text.split('\n') : [];
    const width = object.width || Math.max(1, ...lines.map((line) => line.length)) * (object.size || 1) * 0.5;
    const height = object.height || Math.max(1, lines.length) * (object.size || 1) * LINE_HEIGHT;
    const corners = [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => localToPdf(object, x, y));
    const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
    return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
  }

  const linePath = (points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join('');

  /** Trazado SVG de un dibujo o una forma. Sirve igual para la pantalla y para el PDF. */
  function objectPath(object) {
    const { width: w, height: hgt } = object;
    if (object.type === 'stamp') {
      const r = Math.min(hgt * 0.22, w / 2);
      const k = r * (1 - CURVE);
      return `M${r} 0L${w - r} 0C${w - k} 0 ${w} ${k} ${w} ${r}L${w} ${hgt - r}C${w} ${hgt - k} ${w - k} ${hgt} ${w - r} ${hgt}`
        + `L${r} ${hgt}C${k} ${hgt} 0 ${hgt - k} 0 ${hgt - r}L0 ${r}C0 ${k} ${k} 0 ${r} 0Z`;
    }
    if (object.shape === 'table') {
      const { rows, cols } = object;
      const across = Array.from({ length: rows + 1 }, (_, i) => linePath([[0, hgt * i / rows], [w, hgt * i / rows]]));
      const down = Array.from({ length: cols + 1 }, (_, i) => linePath([[w * i / cols, 0], [w * i / cols, hgt]]));
      return across.join('') + down.join('');
    }
    if (object.type === 'draw') {
      const scaleX = w / object.baseWidth;
      const scaleY = hgt / object.baseHeight;
      return object.strokes.map((points) => linePath(points.map(([x, y]) => [x * scaleX, y * scaleY]))).join('');
    }
    if (object.shape === 'rect') return `${linePath([[0, 0], [w, 0], [w, hgt], [0, hgt]])}Z`;
    if (object.shape === 'ellipse') {
      const [rx, ry] = [w / 2, hgt / 2];
      const [kx, ky] = [rx * CURVE, ry * CURVE];
      const curves = [
        [rx + kx, 0, w, ry - ky, w, ry], [w, ry + ky, rx + kx, hgt, rx, hgt],
        [rx - kx, hgt, 0, ry + ky, 0, ry], [0, ry - ky, rx - kx, 0, rx, 0],
      ];
      return `M${rx.toFixed(2)} 0${curves.map((curve) => `C${curve.map((value) => value.toFixed(2)).join(' ')}`).join('')}Z`;
    }
    const start = [object.flipX ? w : 0, object.flipY ? hgt : 0];
    const end = [w - start[0], hgt - start[1]];
    if (object.shape === 'line') return linePath([start, end]);
    const direction = Math.atan2(end[1] - start[1], end[0] - start[0]);
    const head = Math.min(Math.hypot(w, hgt) * 0.5, 6 + object.stroke * 3);
    const side = (turn) => [end[0] - head * Math.cos(direction + turn), end[1] - head * Math.sin(direction + turn)];
    return linePath([start, end]) + linePath([side(0.5), end, side(-0.5)]);
  }

  // --- Numeración ---------------------------------------------------------------

  const NUMBER_FORMATS = {
    plain: { label: '1', text: (n) => `${n}` },
    total: { label: tx('1 de 8'), text: (n, total) => tx`${n} de ${total}` },
    word: { label: tx('Página 1'), text: (n) => tx`Página ${n}` },
  };
  const NUMBER_MARGIN = 28;

  /** Línea base y alineación del número en una página tal como se ve. */
  function numberPlace({ position, size }, height) {
    const [edge, align] = position.split('-');
    return { align, baseline: edge === 'top' ? NUMBER_MARGIN + size * 0.7 : height - NUMBER_MARGIN };
  }

  /** De un punto de la página vista (Y hacia abajo) a coordenadas del PDF. */
  function viewToPdf({ x, y, width, height }, rotation, viewX, viewY) {
    if (rotation === 90) return [x + viewY, y + viewX];
    if (rotation === 180) return [x + width - viewX, y + viewY];
    if (rotation === 270) return [x + width - viewY, y + height - viewX];
    return [x + viewX, y + height - viewY];
  }

  /** Cuánto se suma al número de cada página para que la primera numerada sea `start`. */
  function numberShift(pages, numbering) {
    const first = pages.findIndex(({ skip }) => !skip?.numbering);
    return numbering?.start === undefined || first < 0 ? 0 : numbering.start - (first + 1);
  }

  function drawNumber(target, font, numbering, number, total) {
    const rotation = ((target.getRotation().angle % 360) + 360) % 360;
    const box = target.getCropBox();
    const sideways = rotation % 180 !== 0;
    const viewWidth = sideways ? box.height : box.width;
    const viewHeight = sideways ? box.width : box.height;
    const text = NUMBER_FORMATS[numbering.format].text(number, total);
    const width = font.widthOfTextAtSize(text, numbering.size);
    const { align, baseline } = numberPlace(numbering, viewHeight);
    const left = { left: NUMBER_MARGIN * 1.5, center: (viewWidth - width) / 2, right: viewWidth - width - NUMBER_MARGIN * 1.5 }[align];
    const [x, y] = viewToPdf(box, rotation, left, baseline);
    target.drawText(text, { x, y, size: numbering.size, font, color: PDFLib.rgb(0.2, 0.2, 0.2), rotate: PDFLib.degrees(rotation) });
  }

  // --- Encabezado, pie y marca de agua ---------------------------------------------

  /** Textos de encabezado y pie. Si el número ocupa ese sitio, se apartan hacia dentro. */
  function runningPlaces({ header, footer, align, size }, numbering, height) {
    return [['top', header], ['bottom', footer]].filter(([, text]) => text.trim()).map(([edge, text]) => {
      const { baseline } = numberPlace({ position: `${edge}-${align}`, size }, height);
      const shift = numbering?.position === `${edge}-${align}` ? numbering.size * 1.5 : 0;
      return { text, align, baseline: baseline + (edge === 'top' ? shift : -shift) };
    });
  }

  /** Medidas de la página tal como se ve al guardarla. */
  function frameOf(target) {
    const rotation = ((target.getRotation().angle % 360) + 360) % 360;
    const box = target.getCropBox();
    const sideways = rotation % 180 !== 0;
    return { rotation, box, width: sideways ? box.height : box.width, height: sideways ? box.width : box.height };
  }

  function drawRunning(target, font, running, numbering) {
    const { rotation, box, width, height } = frameOf(target);
    for (const { text, align, baseline } of runningPlaces(running, numbering, height)) {
      checkText(font, text);
      const length = font.widthOfTextAtSize(text, running.size);
      const left = { left: NUMBER_MARGIN * 1.5, center: (width - length) / 2, right: width - length - NUMBER_MARGIN * 1.5 }[align];
      const [x, y] = viewToPdf(box, rotation, left, baseline);
      target.drawText(text, { x, y, size: running.size, font, color: PDFLib.rgb(0.2, 0.2, 0.2), rotate: PDFLib.degrees(rotation) });
    }
  }

  function drawWatermark(target, font, { text, size, color, opacity, turn }) {
    if (!text.trim()) return;
    checkText(font, text);
    const { rotation, box, width, height } = frameOf(target);
    const [centerX, centerY] = viewToPdf(box, rotation, width / 2, height / 2);
    const angle = (rotation + turn) * Math.PI / 180;
    const back = font.widthOfTextAtSize(text, size) / 2;
    const down = size * 0.35; // Media altura de las mayúsculas
    target.drawText(text, {
      x: centerX - Math.cos(angle) * back + Math.sin(angle) * down, y: centerY - Math.sin(angle) * back - Math.cos(angle) * down,
      size, font, color: hexToRgb(color), opacity, rotate: PDFLib.radians(angle),
    });
  }

  // --- Enlaces y notas ----------------------------------------------------------------

  /** Dirección completa a partir de lo que se escribe, o null si no vale. */
  function linkTarget(text) {
    const value = text.trim();
    if (!value || /\s/.test(value)) return null;
    if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(value)) return `mailto:${value}`;
    if (/^(mailto|tel):.+/i.test(value)) return value;
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : null;
    } catch {
      return null;
    }
  }

  const isAnnotation = ({ type }) => type === 'link' || type === 'note';

  function addAnnotation(output, target, object, pageNumber) {
    const { left, right, bottom, top } = boundsOf(object);
    const values = { Type: 'Annot', Rect: [left, bottom, right, top], F: 4 };
    if (object.type === 'link') {
      const address = linkTarget(object.address);
      if (!address) throw new UserError(tx`En la página ${pageNumber} hay un enlace sin una dirección válida. Escríbela o quita el enlace.`);
      Object.assign(values, { Subtype: 'Link', Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFLib.PDFString.of(encodeURI(address).replace(/%25/g, '%').replace(/[()\\]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)) } });
    } else {
      if (!object.note.trim()) throw new UserError(tx`En la página ${pageNumber} hay una nota vacía. Escríbela o quítala.`);
      Object.assign(values, {
        Subtype: 'Text', Name: 'Comment', C: [1, 0.85, 0.3], Contents: PDFLib.PDFHexString.fromText(object.note.trim()), M: PDFLib.PDFString.fromDate(new Date()),
      });
    }
    const name = PDFLib.PDFName.of('Annots');
    const list = target.node.lookup(name);
    const reference = output.context.register(output.context.obj(values));
    // Lista nueva: la original puede estar compartida con otra página.
    target.node.set(name, output.context.obj([...(list instanceof PDFLib.PDFArray ? list.asArray() : []), reference]));
  }

  // --- Censura ------------------------------------------------------------------------

  const CENSOR_DPI = 200;

  /**
   * Convierte esas páginas en una imagen y elimina todo su contenido original: lo
   * que hay debajo de una zona censurada deja de existir en el archivo.
   */
  async function burnPages(output, targets, indexes) {
    const { PDFName, PDFDict } = PDFLib;
    const key = (text) => PDFName.of(text);
    const reader = await Caja.readPdf(new Blob([await output.save({ updateFieldAppearances: false })]));
    try {
      // Lo que las páginas heredan pasa a cada una, para no dejar copias en los nodos superiores.
      const nodes = output.getPages().map(({ node }) => node);
      for (const node of nodes) {
        const resources = node.getInheritableAttribute(key('Resources'));
        if (resources && !node.get(key('Resources'))) node.set(key('Resources'), resources);
      }
      for (const node of nodes) {
        for (let up = node.lookup(key('Parent')), depth = 0; up instanceof PDFDict && depth < 50; up = up.lookup(key('Parent')), depth += 1) up.delete(key('Resources'));
      }
      for (const index of indexes) {
        const page = await reader.getPage(index + 1);
        const canvas = await Caja.renderPage(page, page.getViewport({ scale: CENSOR_DPI / 72, rotation: 0 }));
        const jpg = await Caja.encode(canvas, 'jpg', { quality: 0.92 });
        canvas.width = 0;
        const image = await output.embedJpg(await jpg.arrayBuffer());
        const [left, bottom, right, top] = page.view;
        const { node } = targets[index];
        const rotate = targets[index].getRotation().angle;
        for (const name of node.keys()) if (!['Type', 'Parent', 'UserUnit'].includes(name.decodeText())) node.delete(name);
        const { context } = output;
        node.set(key('MediaBox'), context.obj([left, bottom, right, top]));
        node.set(key('CropBox'), context.obj([left, bottom, right, top]));
        node.set(key('Rotate'), context.obj(rotate));
        node.set(key('Resources'), context.obj({ XObject: { Pagina: image.ref } }));
        node.set(key('Contents'), context.register(context.flateStream(`q ${right - left} 0 0 ${top - bottom} ${left} ${bottom} cm /Pagina Do Q`)));
      }
      // La estructura para lectores de pantalla puede repetir el texto censurado.
      output.catalog.delete(key('StructTreeRoot'));
      output.catalog.delete(key('MarkInfo'));
    } finally {
      reader.destroy();
    }
  }

  // --- Escritura --------------------------------------------------------------------

  function checkText(font, text) {
    try {
      font.encodeText(text);
    } catch {
      throw new UserError(tx`«${text}» tiene símbolos que no se pueden guardar, como emojis o letras de otro alfabeto. Cámbialos e inténtalo de nuevo.`);
    }
  }

  function hexToRgb(hex) {
    const value = parseInt(hex.slice(1), 16);
    return PDFLib.rgb((value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
  }

  async function drawObject(output, target, object, getFont, getImage) {
    const rotate = PDFLib.radians(object.angle);
    const color = hexToRgb(object.color || '#000000');
    const opacity = object.opacity ?? 1;
    const [left, bottom] = localToPdf(object, 0, object.height || 0);

    if (object.type === 'text') {
      const font = await getFont(object);
      for (const [i, line] of object.text.normalize('NFC').split('\n').entries()) {
        const clean = line.replace(/\t/g, '    ').replace(/\u200b/g, '');
        if (!clean.trim()) continue;
        checkText(font, clean);
        const [x, y] = localToPdf(object, 0, object.size * (FONTS[object.font].baseline + i * LINE_HEIGHT));
        target.drawText(clean, { x, y, size: object.size, font, color, rotate, opacity });
      }
    } else if (object.type === 'stamp') {
      const font = await getFont({ font: 'sans', bold: true });
      const text = object.text.normalize('NFC');
      checkText(font, text);
      target.drawSvgPath(objectPath(object), { x: object.x, y: object.y, rotate, borderColor: color, borderWidth: object.size * 0.09, borderOpacity: opacity });
      const [x, y] = localToPdf(object, (object.width - font.widthOfTextAtSize(text, object.size)) / 2, object.height / 2 + object.size * 0.36);
      target.drawText(text, { x, y, size: object.size, font, color, rotate, opacity });
    } else if (object.type === 'cover' || object.type === 'redact') {
      target.drawRectangle({ x: left, y: bottom, width: object.width, height: object.height, color, rotate, opacity });
    } else if (object.type === 'highlight') {
      target.drawRectangle({
        x: left, y: bottom, width: object.width, height: object.height, color, rotate,
        opacity: HIGHLIGHT_OPACITY, blendMode: PDFLib.BlendMode.Multiply,
      });
    } else if (object.type === 'image') {
      const image = await getImage(object.item);
      target.drawImage(image, { x: left, y: bottom, width: object.width, height: object.height, rotate, opacity });
    } else {
      // Sin uniones redondeadas, un trazo grueso a mano saldría con picos.
      target.pushOperators(PDFLib.pushGraphicsState(), PDFLib.setLineJoin(object.type === 'draw' ? PDFLib.LineJoinStyle.Round : PDFLib.LineJoinStyle.Miter));
      target.drawSvgPath(objectPath(object), {
        x: object.x, y: object.y, rotate, borderColor: color, borderWidth: object.stroke, borderOpacity: opacity,
        borderLineCap: PDFLib.LineCapStyle.Round, ...(object.fill ? { color, opacity } : {}),
        ...(object.blend ? { blendMode: PDFLib.BlendMode.Multiply } : {}),
      });
      target.pushOperators(PDFLib.popGraphicsState());
    }
  }

  /** Copia las páginas en su orden; una repetida necesita su propia copia. */
  async function assemble(output, pages, openSource) {
    const targets = new Array(pages.length);
    const pending = pages.map((item, index) => ({ item, index }));
    while (pending.length) {
      const { origin } = pending[0].item;
      const batch = [];
      for (let i = 0; i < pending.length;) {
        const { item } = pending[i];
        const isRepeated = batch.some((entry) => entry.item.source === item.source);
        if (item.origin === origin && !isRepeated) batch.push(...pending.splice(i, 1));
        else i += 1;
      }
      const copies = await output.copyPages(await openSource(origin), batch.map(({ item }) => item.source));
      batch.forEach(({ index }, i) => { targets[index] = copies[i]; });
    }
    targets.forEach((target) => output.addPage(target));
    return targets;
  }

  /**
   * Genera el PDF. `pages`: [{ origin, source, rotation, objects, erased, crop }];
   * `files`: archivo de cada `origin` («main» es el documento abierto). `numbers`:
   * número de cada página, si solo se guardan algunas. `skip` de cada página dice
   * qué no lleva: { numbering, running, watermark }. `numberShift` se suma al número.
   */
  async function buildEditedPdf({ pages, files, numbering, running, watermark, numbers = pages.map((_, i) => i + 1), total = pages.length, numberShift = 0 }) {
    const sources = new Map();
    const openSource = async (origin) => {
      if (!sources.has(origin)) sources.set(origin, await Caja.openPdf(files.get(origin)));
      return sources.get(origin);
    };
    const main = await openSource('main');
    const isSameStructure = pages.length === main.getPageCount() && pages.every((item, i) => item.origin === 'main' && item.source === i);
    // Copiar pierde marcadores y formularios, así que solo se hace si hace falta.
    const output = isSameStructure ? main : await PDFLib.PDFDocument.create();
    const targets = isSameStructure ? main.getPages() : await assemble(output, pages, openSource);

    const cleaners = new Map();
    const hasErased = pages.some(({ erased }) => erased.length);
    for (const [index, { origin, source, erased }] of pages.entries()) {
      if (!erased.length || Caja.eraseInPlace(output, targets[index], new Set(erased))) continue;
      if (!cleaners.has(origin)) cleaners.set(origin, Caja.createPageCleaner(await Caja.openPdf(files.get(origin))));
      await cleaners.get(origin).cleanInto(output, targets[index], source, new Set(erased));
    }

    const fonts = new Map();
    const getFont = async ({ font, bold, italic }) => {
      const name = FONTS[font].names[(bold ? 1 : 0) + (italic ? 2 : 0)];
      if (!fonts.has(name)) fonts.set(name, await output.embedFont(PDFLib.StandardFonts[name]));
      return fonts.get(name);
    };
    // La misma imagen repetida en muchas páginas (un logo, una firma) se guarda una sola vez.
    const images = new Map();
    const getImage = (item) => {
      if (!images.has(item.file)) images.set(item.file, Caja.embedImage(output, item));
      return images.get(item.file);
    };
    for (const [index, item] of pages.entries()) {
      const target = targets[index];
      if (item.rotation) target.setRotation(PDFLib.degrees((target.getRotation().angle + item.rotation) % 360));
      if (item.crop) target.setCropBox(item.crop.left, item.crop.bottom, item.crop.right - item.crop.left, item.crop.top - item.crop.bottom);
      const visible = item.objects.filter((object) => !isAnnotation(object));
      Caja.flattenUnder(output, target, visible.map(boundsOf));
      for (const object of visible) await drawObject(output, target, object, getFont, getImage);
      const { skip = {} } = item;
      const ownNumbering = skip.numbering ? null : numbering;
      if (watermark && !skip.watermark) drawWatermark(target, await getFont({ font: 'sans', bold: true }), watermark);
      if (running && !skip.running) drawRunning(target, await getFont({ font: 'sans' }), running, ownNumbering);
      if (ownNumbering) drawNumber(target, await getFont({ font: 'sans' }), ownNumbering, numbers[index] + numberShift, total + numberShift);
    }
    const censored = pages.flatMap(({ objects }, i) => (objects.some(({ type }) => type === 'redact') ? [i] : []));
    if (censored.length) await burnPages(output, targets, censored);
    pages.forEach(({ objects }, i) => objects.filter(isAnnotation).forEach((object) => addAnnotation(output, targets[i], object, numbers[i])));
    const hasLost = !isSameStructure && Caja.dropLostPages(output);
    if (hasErased || censored.length || hasLost) {
      await output.flush();
      Caja.dropOrphans(output); // Lo borrado no debe quedar escondido en el archivo.
    }
    return new Blob([await output.save()], { type: 'application/pdf' });
  }

  Object.assign(Caja, { localToPdf, linePath, objectPath, numberPlace, numberShift, runningPlaces, linkTarget, buildEditedPdf, NUMBER_FORMATS, NUMBER_MARGIN, HIGHLIGHT_OPACITY, LINE_HEIGHT });
})(window.Caja);
