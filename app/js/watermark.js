/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Marcas de agua en PDF: las localiza y las elimina del archivo.
 *
 * No tapa nada: lee las instrucciones con las que se dibuja cada página, las
 * separa en elementos (texto, imagen, dibujo…) y borra solo las de la marca. Lo
 * que había debajo queda intacto porque nunca se toca.
 */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFStream, PDFRawStream, PDFNumber, decodePDFRawStream } = PDFLib;
  const { UserError } = Caja;
  const name = (text) => PDFName.of(text);
  const WATERMARK_NAME = /watermark|water mark|marca de agua|filigrana/i;
  const MAX_FORM_DEPTH = 8;

  // --- Lectura de instrucciones ---------------------------------------------

  const SPACES = new Set([0, 9, 10, 12, 13, 32]);
  const DELIMITERS = new Set([...'()<>[]{}/%'].map((char) => char.charCodeAt(0)));
  const latin = (bytes, start, end) => {
    let text = '';
    for (let i = start; i < end; i += 1) text += String.fromCharCode(bytes[i]);
    return text;
  };

  /** Divide un flujo en [{ op, args, start, end }], con las posiciones en bytes. */
  function parseContent(bytes) {
    const operations = [];
    let position = 0;
    const isRegular = (i) => i < bytes.length && !SPACES.has(bytes[i]) && !DELIMITERS.has(bytes[i]);

    function skipSpace() {
      while (position < bytes.length) {
        if (SPACES.has(bytes[position])) position += 1;
        else if (bytes[position] === 0x25) while (position < bytes.length && bytes[position] !== 10 && bytes[position] !== 13) position += 1;
        else return;
      }
    }

    function skipString() {
      let depth = 0;
      do {
        const byte = bytes[position];
        if (byte === 0x5c) position += 1;
        else if (byte === 0x28) depth += 1;
        else if (byte === 0x29) depth -= 1;
        position += 1;
      } while (depth > 0 && position < bytes.length);
    }

    /** Listas y diccionarios: solo interesa dónde acaban. */
    function skipNested() {
      let depth = 0;
      do {
        skipSpace();
        const byte = bytes[position];
        const isDouble = bytes[position + 1] === byte;
        if (byte === 0x28) skipString();
        else if (byte === 0x5b) { depth += 1; position += 1; }
        else if (byte === 0x5d) { depth -= 1; position += 1; }
        else if (byte === 0x3c && isDouble) { depth += 1; position += 2; }
        else if (byte === 0x3e && isDouble) { depth -= 1; position += 2; }
        else position += 1;
      } while (depth > 0 && position < bytes.length);
    }

    /** Imagen incrustada: termina en un «EI» suelto. */
    function skipInlineImage() {
      while (position < bytes.length && !(bytes[position] === 0x49 && bytes[position + 1] === 0x44 && SPACES.has(bytes[position + 2]))) position += 1;
      position += 3;
      while (position < bytes.length && !(SPACES.has(bytes[position]) && bytes[position + 1] === 0x45 && bytes[position + 2] === 0x49 && !isRegular(position + 3))) position += 1;
      position = Math.min(bytes.length, position + 3);
    }

    let args = [];
    let start = null;
    for (;;) {
      skipSpace();
      if (position >= bytes.length) return operations;
      const from = position;
      start ??= from;
      const byte = bytes[position];
      let type = 'other';
      if (byte === 0x28) { skipString(); type = 'string'; }
      else if (byte === 0x5b) { skipNested(); type = 'array'; }
      else if (byte === 0x3c && bytes[position + 1] === 0x3c) { skipNested(); type = 'dict'; }
      else if (byte === 0x3c) {
        while (position < bytes.length && bytes[position] !== 0x3e) position += 1;
        position += 1;
        type = 'string';
      } else if (byte === 0x2f) {
        position += 1;
        while (isRegular(position)) position += 1;
        type = 'name';
      } else if (DELIMITERS.has(byte)) position += 1;
      else {
        while (isRegular(position)) position += 1;
        const word = latin(bytes, from, position);
        if (/^[+-]?[\d.]/.test(word)) args.push({ type: 'number', text: word, value: parseFloat(word) || 0 });
        else if (/^(true|false|null)$/.test(word)) args.push({ type: 'other', text: word });
        else {
          if (word === 'BI') skipInlineImage();
          operations.push({ op: word, args, start, end: position });
          args = [];
          start = null;
        }
        continue;
      }
      args.push({ type, text: latin(bytes, from, position) });
    }
  }

  // --- Geometría y utilidades -------------------------------------------------

  const IDENTITY = [1, 0, 0, 1, 0, 0];
  const multiply = (m, n) => [
    m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
  ];
  const applyTo = ([a, b, c, d, e, f], x, y) => [a * x + c * y + e, b * x + d * y + f];
  /** Giro en grados, 0–180. */
  const angleOf = ([a, b]) => ((Math.round(Math.atan2(b, a) * 180 / Math.PI) % 180) + 180) % 180;
  const isDiagonal = (angle) => angle % 90 >= 8 && angle % 90 <= 82;
  const round = (values, digits = 1) => values.map((value) => value.toFixed(digits)).join(',');

  function hash(data) {
    let value = 5381;
    const isText = typeof data === 'string';
    for (let i = 0; i < data.length; i += 1) value = ((value * 33) ^ (isText ? data.charCodeAt(i) : data[i])) >>> 0;
    return `${value.toString(36)}.${data.length}`;
  }

  function contentBytes(node) {
    const contents = node.lookup(name('Contents'));
    if (!contents) return new Uint8Array();
    const streams = contents instanceof PDFArray ? contents.asArray().map((_, i) => contents.lookup(i)) : [contents];
    const parts = streams.filter((stream) => stream instanceof PDFRawStream).map((stream) => decodePDFRawStream(stream).decode());
    const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length + 1, 0));
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      joined[offset + part.length] = 10; // Cada trozo es independiente: no deben pegarse.
      offset += part.length + 1;
    }
    return joined;
  }

  // --- De instrucciones a elementos ----------------------------------------------

  function createAnalyzer(doc) {
    const { context } = doc;
    const forms = new Map(); // ref -> { bytes, operations, stream }
    const images = new Map(); // ref -> huella
    const lookupIn = (resources, category, key) => {
      const group = resources?.lookup(name(category));
      return group instanceof PDFDict ? group.lookup(name(key)) : undefined;
    };

    function readForm(ref, stream) {
      if (!forms.has(ref)) {
        const bytes = decodePDFRawStream(stream).decode();
        forms.set(ref, { ref, bytes, operations: parseContent(bytes), print: hash(bytes) });
      }
      return forms.get(ref);
    }

    /** Capa («OCG») cuyo nombre dice que es una marca de agua. */
    function isWatermarkLayer(layer) {
      if (!(layer instanceof PDFDict)) return false;
      const title = layer.lookup(name('Name'));
      if (title?.decodeText && WATERMARK_NAME.test(title.decodeText())) return true;
      const group = layer.lookup(name('OCGs'));
      if (group instanceof PDFArray) return group.asArray().some((_, i) => isWatermarkLayer(group.lookup(i)));
      return group instanceof PDFDict && isWatermarkLayer(group);
    }

    function walk(source, resources, initial, pageArea, depth) {
      const { operations, bytes } = source;
      const objects = [];
      const stack = [];
      const marks = [];
      let state = { ...initial };
      let tm = IDENTITY;
      let line = IDENTITY;
      let leading = 0;
      let path = null; // { start, clips, curved, points }

      const last = () => objects[objects.length - 1];
      const inMark = () => initial.marked || marks.includes(true);
      const look = () => ({ fill: state.fill, alpha: state.alpha, marked: inMark() });
      const sameLook = (a, b) => a && a.source === b.source && a.marked === b.marked && a.alpha === b.alpha && a.fill.join() === b.fill.join();
      const isLight = () => Math.min(...state.fill) > 0.55;
      const nextLine = (x, y) => { line = multiply([1, 0, 0, 1, x, y], line); tm = line; };

      function addText({ op, args, start, end }) {
        const matrix = multiply(tm, state.ctm);
        const angle = angleOf(matrix);
        const size = Math.abs(state.size) * Math.hypot(matrix[2], matrix[3]);
        const length = Math.hypot(matrix[0], matrix[1]) || 1;
        const baseline = (matrix[4] * -matrix[1] + matrix[5] * matrix[0]) / length;
        const range = { start, end, text: op === "'" ? ' T* ' : op === '"' ? ` ${args[0]?.text} Tw ${args[1]?.text} Tc T* ` : ' ' };
        const object = {
          kind: 'text', source, ranges: [range], ...look(), light: isLight(), angle, size, baseline,
          font: state.font, raw: args.map((arg) => arg.text).join(' '), at: [matrix[4], matrix[5]],
          area: 0, label: '', invisible: state.render === 3, start: [matrix[4], matrix[5]], reach: 0, starts: [[matrix[4], matrix[5]]],
        };
        if (!state.composite && op !== 'TJ') object.label = readable(args[args.length - 1]?.text);
        if (!state.composite && op === 'TJ') object.label = readable((args[0]?.text.match(/\((?:\\.|[^\\)])*\)/g) || []).join(''));
        const previous = last();
        // Lo más que puede ocupar: evita unir celdas separadas de una misma fila.
        object.reach = size * (countCharacters(args[args.length - 1]?.text, state.composite) * 0.62 + 2);
        const gap = previous?.start ? Math.hypot(object.start[0] - previous.start[0], object.start[1] - previous.start[1]) : 0;
        // Los trozos de una misma línea forman un solo elemento.
        if (previous?.kind === 'text' && sameLook(previous, object) && previous.font === object.font && previous.angle === angle
          && Math.abs(previous.size - size) < 0.1 && Math.abs(previous.baseline - baseline) < 1 && gap < previous.reach) {
          previous.ranges.push(range);
          previous.raw += object.raw;
          previous.label += object.label;
          previous.start = object.start;
          previous.starts.push(object.start);
          previous.reach = object.reach;
        } else objects.push(object);
      }

      function addPath({ op, end }) {
        const { start, clips, curved, points } = path || {};
        path = null;
        if (op === 'n' || start === undefined) return;
        const xs = points.map(([x]) => x);
        const ys = points.map(([, y]) => y);
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const object = {
          kind: 'path', source, ...look(), light: isLight(), angle: 0, curved, box,
          // Si además recorta, el trazado debe seguir ahí.
          ranges: [clips ? { start: end - op.length, end, text: 'n' } : { start, end, text: ' ' }],
          raw: round(points.flat()), count: points.length, at: box, size: 0, label: '',
        };
        const previous = last();
        // Las letras convertidas en dibujo son muchos trazados seguidos iguales.
        if (curved && previous?.kind === 'path' && previous.curved && sameLook(previous, object)) {
          previous.ranges.push(...object.ranges);
          previous.raw += object.raw;
          previous.count += object.count;
          previous.box = previous.box.map((value, i) => Math[i < 2 ? 'min' : 'max'](value, box[i]));
        } else objects.push(object);
      }

      function addXObject({ args, start, end }) {
        const key = args[0]?.text.slice(1);
        const group = resources?.lookup(name('XObject'));
        if (!key || !(group instanceof PDFDict)) return;
        const ref = group.get(PDFName.of(key.replace(/#([0-9a-f]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))));
        const stream = ref instanceof PDFRef ? context.lookup(ref) : ref;
        if (!(stream instanceof PDFRawStream)) return;
        const marked = inMark() || isWatermarkLayer(stream.dict.lookup(name('OC')));
        const base = { source, ranges: [{ start, end, text: ' ' }], ...look(), marked, use: { group, key: ref, name: key }, label: '', light: false, size: 0 };

        if (stream.dict.lookup(name('Subtype')) === name('Image')) {
          if (!images.has(ref)) images.set(ref, hash(stream.contents));
          const [a, b, c, d] = state.ctm;
          objects.push({
            ...base, kind: 'image', angle: angleOf(state.ctm), raw: `${images.get(ref)} ${round([a, b, c, d], 0)}`,
            at: state.ctm.slice(4), area: Math.abs(a * d - b * c) / pageArea,
            translucent: state.alpha < 1 || stream.dict.has(name('SMask')) || stream.dict.has(name('Mask')),
          });
          return;
        }
        if (depth >= MAX_FORM_DEPTH) return;
        const form = readForm(ref, stream);
        const own = stream.dict.lookup(name('Resources'));
        const matrix = stream.dict.lookup(name('Matrix'));
        const local = matrix instanceof PDFArray ? matrix.asArray().map((_, i) => matrix.lookup(i, PDFNumber).asNumber()) : IDENTITY;
        const inner = walk(form, own instanceof PDFDict ? own : resources, { ...state, marked, ctm: multiply(local, state.ctm) }, pageArea, depth + 1);
        const isOverlay = inner.every((object) => object.alpha < 1 || isDiagonal(object.angle));
        if (!marked && !isOverlay && inner.length > 3) {
          objects.push(...inner); // Es un contenedor de la página, no una marca.
          return;
        }
        if (!inner.length) return;
        const texts = inner.filter((object) => object.kind === 'text');
        objects.push({
          ...base, kind: texts.length ? 'text' : inner[0].kind, isForm: true,
          angle: inner.find((object) => isDiagonal(object.angle))?.angle ?? inner[0].angle,
          alpha: Math.min(...inner.map((object) => object.alpha)),
          light: inner.every((object) => object.light), size: Math.max(...inner.map((object) => object.size)),
          area: Math.max(...inner.map((object) => object.area || 0)), translucent: inner.some((object) => object.translucent),
          label: texts.map((object) => object.label).join(' ').trim(), starts: texts.flatMap((object) => object.starts),
          raw: `${form.print} ${round(state.ctm.slice(0, 4), 2)}`, at: state.ctm.slice(4),
        });
      }

      for (const operation of operations) {
        const { op, args } = operation;
        const numbers = args.filter((arg) => arg.type === 'number').map((arg) => arg.value);
        const [x = 0, y = 0] = numbers;
        switch (op) {
          case 'q': stack.push(state); state = { ...state }; break;
          case 'Q': state = stack.pop() || state; break;
          case 'cm': if (numbers.length === 6) state.ctm = multiply(numbers, state.ctm); break;
          case 'g': state.fill = [x, x, x]; break;
          case 'rg': case 'sc': case 'scn': case 'k':
            if (numbers.length === 1) state.fill = [x, x, x];
            if (numbers.length === 3) state.fill = numbers;
            if (numbers.length === 4) state.fill = numbers.slice(0, 3).map((value) => (1 - value) * (1 - numbers[3]));
            break;
          case 'gs': {
            const settings = lookupIn(resources, 'ExtGState', args[0]?.text.slice(1) || '');
            const alpha = settings instanceof PDFDict && settings.lookup(name('ca'));
            if (alpha instanceof PDFNumber) state.alpha = initial.alpha * alpha.asNumber();
            break;
          }
          case 'BT': tm = IDENTITY; line = IDENTITY; break;
          case 'Tf': {
            const font = lookupIn(resources, 'Font', args[0]?.text.slice(1) || '');
            state.font = font instanceof PDFDict ? String(font.lookup(name('BaseFont')) || '').replace(/^\/[A-Z]{6}\+/, '/') : '';
            state.composite = font instanceof PDFDict && font.lookup(name('Subtype')) === name('Type0');
            state.size = x;
            break;
          }
          case 'Tr': state.render = x; break;
          case 'TL': leading = x; break;
          case 'Tm': if (numbers.length === 6) { line = numbers; tm = numbers; } break;
          case 'Td': nextLine(x, y); break;
          case 'TD': leading = -y; nextLine(x, y); break;
          case 'T*': nextLine(0, -leading); break;
          case "'": case '"': nextLine(0, -leading); addText(operation); break;
          case 'Tj': case 'TJ': addText(operation); break;
          case 'm': case 'l': case 'c': case 'v': case 'y': case 're': {
            path ??= { start: operation.start, clips: false, curved: false, points: [] };
            if (op === 're') path.points.push(applyTo(state.ctm, x, y), applyTo(state.ctm, x + numbers[2], y + numbers[3]));
            else for (let i = 0; i + 1 < numbers.length; i += 2) path.points.push(applyTo(state.ctm, numbers[i], numbers[i + 1]));
            if (op === 'c' || op === 'v' || op === 'y') path.curved = true;
            break;
          }
          case 'W': case 'W*': if (path) path.clips = true; break;
          case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'S': case 's': case 'n': addPath(operation); break;
          case 'BMC': marks.push(false); break;
          case 'BDC': {
            const layer = args[0]?.text === '/OC' && args[1]?.type === 'name' && lookupIn(resources, 'Properties', args[1].text.slice(1));
            const listed = args[0]?.text === '/Artifact' && args[1]?.type === 'name' && lookupIn(resources, 'Properties', args[1].text.slice(1));
            marks.push(Boolean((args[0]?.text === '/Artifact' && /\/Watermark\b/.test(args[1]?.text))
              || (listed instanceof PDFDict && listed.lookup(name('Subtype')) === name('Watermark')) || isWatermarkLayer(layer)));
            break;
          }
          case 'EMC': marks.pop(); break;
          case 'Do': addXObject(operation); break;
          case 'BI': case 'sh':
            objects.push({
              kind: op === 'sh' ? 'path' : 'image', source, ranges: [{ start: operation.start, end: operation.end, text: ' ' }], ...look(),
              light: false, angle: angleOf(state.ctm), size: 0, area: 0, label: '', at: state.ctm.slice(4),
              raw: `${hash(bytes.subarray(operation.start, operation.end))} ${round(state.ctm.slice(0, 4), 0)}`,
            });
            break;
          default:
        }
      }
      return objects;
    }

    /** Elementos de una página en orden de dibujo, cada uno con su `key`. */
    return function analyzePage(page) {
      const { width, height } = page.getSize();
      const bytes = contentBytes(page.node);
      const source = { page, bytes, operations: parseContent(bytes) };
      const start = { ctm: IDENTITY, fill: [0, 0, 0], alpha: 1, font: '', size: 0, render: 0, composite: false, marked: false };
      const objects = walk(source, page.node.Resources(), start, width * height, 0).filter((object) => !object.invisible);
      for (const object of objects) {
        if (object.box) {
          const [left, bottom, right, top] = object.box;
          object.area = Math.max(0, right - left) * Math.max(0, top - bottom) / (width * height);
        }
        // Un dibujo translúcido es el mismo aunque la hoja cambie de tamaño.
        if (object.box && object.alpha < 1) {
          const [left, bottom, right, top] = object.box;
          object.raw = `${object.count} ${round([right - left, top - bottom], 0)}`;
        }
        // Un texto normal solo es «el mismo» si además está en el mismo sitio.
        const floats = isDiagonal(object.angle) || object.alpha < 1 || (object.kind === 'image' && object.translucent);
        object.key = object.marked ? 'declarada' : [
          object.kind, hash(object.raw), object.font || '', object.size.toFixed(0), object.angle,
          object.alpha.toFixed(2), round(object.fill, 2), floats ? '' : round(object.at, 0),
        ].join('|');
      }

      const annotations = page.node.lookup(name('Annots'));
      if (annotations instanceof PDFArray) {
        annotations.asArray().forEach((entry, i) => {
          const annotation = annotations.lookup(i);
          const subtype = annotation instanceof PDFDict && annotation.lookup(name('Subtype'));
          if (subtype === name('Watermark')) objects.push({ kind: 'annotation', key: 'declarada', marked: true, entry, annotations, label: '' });
          if (subtype === name('Stamp')) objects.push({ kind: 'annotation', key: 'sello', entry, annotations, label: '' });
        });
      }
      return objects;
    };
  }

  function countCharacters(raw = '', composite) {
    const strings = raw.match(/\((?:\\.|[^\\)])*\)|<[0-9a-f\s]*>/gi) || [];
    return strings.reduce((sum, text) => sum + (text[0] === '<' ? (text.length - 2) / (composite ? 4 : 2) : text.length - 2), 0);
  }

  /** Texto legible de una cadena literal, para poder nombrar la marca. */
  function readable(raw = '') {
    if (!raw.startsWith('(')) return '';
    const text = raw.replace(/\)\(/g, '').slice(1, -1).replace(/\\([()\\])/g, '$1').replace(/\\(\d{3})/g, (_, code) => String.fromCharCode(parseInt(code, 8)));
    return /^[\x20-\x7e\xa0-\xff]*$/.test(text) ? text : '';
  }

  // --- Borrado ---------------------------------------------------------------------

  function eraseRanges(bytes, ranges) {
    const sorted = [...new Map(ranges.map((range) => [range.start, range])).values()].sort((a, b) => a.start - b.start);
    const parts = [];
    let position = 0;
    for (const { start, end, text } of sorted) {
      if (start < position) continue;
      parts.push(bytes.subarray(position, start), new TextEncoder().encode(text));
      position = end;
    }
    parts.push(bytes.subarray(position));
    const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) { output.set(part, offset); offset += part.length; }
    return output;
  }

  /** `all`: elementos de todo el documento. `removed`: los que hay que borrar. */
  function removeObjects(doc, all, removed) {
    const { context } = doc;
    const bySource = new Map();
    for (const object of removed) {
      if (object.kind === 'annotation') {
        const index = object.annotations.asArray().indexOf(object.entry);
        if (index >= 0) object.annotations.remove(index);
        continue;
      }
      if (!bySource.has(object.source)) bySource.set(object.source, []);
      bySource.get(object.source).push(...object.ranges);
    }
    for (const [source, ranges] of bySource) {
      const stream = context.flateStream(eraseRanges(source.bytes, ranges));
      if (source.page) source.page.node.set(name('Contents'), context.register(stream));
      else {
        for (const [key, value] of context.lookup(source.ref).dict.entries()) {
          if (!['/Filter', '/DecodeParms', '/Length'].includes(String(key))) stream.dict.set(key, value);
        }
        context.assign(source.ref, stream);
      }
    }
    // Quita de los recursos lo que ya no usa nadie, para que no quede dentro del archivo.
    const inUse = new Map();
    for (const object of all) {
      if (!object.use || removed.has(object)) continue;
      if (!inUse.has(object.use.group)) inUse.set(object.use.group, new Set());
      inUse.get(object.use.group).add(object.use.key);
    }
    for (const { use } of removed) {
      if (!use || inUse.get(use.group)?.has(use.key)) continue;
      for (const [key, value] of use.group.entries()) if (value === use.key) use.group.delete(key);
    }
  }

  /** Elimina los objetos a los que ya no se llega desde el documento. */
  function dropOrphans({ context }) {
    const reached = new Set();
    const pending = Object.values(context.trailerInfo).filter(Boolean);
    while (pending.length) {
      const item = pending.pop();
      if (item instanceof PDFRef) {
        if (reached.has(item)) continue;
        reached.add(item);
        pending.push(context.lookup(item));
      } else if (item instanceof PDFStream) pending.push(item.dict);
      else if (item instanceof PDFDict) pending.push(...item.values());
      else if (item instanceof PDFArray) pending.push(...item.asArray());
    }
    for (const [ref] of context.enumerateIndirectObjects()) if (!reached.has(ref)) context.delete(ref);
  }

  /**
   * Al copiar páginas, un enlace o un formulario puede traer consigo otras que no
   * se eligieron. Se vacían, para que no queden escondidas en el archivo.
   * Devuelve si había alguna; después hay que llamar a `dropOrphans`.
   */
  function dropLostPages(doc) {
    const own = new Set(doc.getPages().map(({ node }) => node));
    let isAny = false;
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
      if (!(object instanceof PDFDict) || own.has(object) || object.get(name('Type')) !== name('Page')) continue;
      for (const key of object.keys()) if (key !== name('Type')) object.delete(key);
      isAny = true;
    }
    return isAny;
  }

  // --- Detección -------------------------------------------------------------------

  function describe(object) {
    if (object.key === 'declarada') return tx('Marca de agua');
    if (object.kind === 'annotation') return tx('Sello o comentario');
    const text = object.label.trim().replace(/\s+/g, ' ');
    const title = { text: isDiagonal(object.angle) ? tx('Texto en diagonal') : tx('Texto'), image: tx('Imagen'), path: tx('Dibujo') }[object.kind];
    return text.length > 2 ? tx`${title} «${text.length > 40 ? `${text.slice(0, 40)}…` : text}»` : title;
  }

  /** ¿Parece una marca de agua? Se exige que se repita y que tenga su aspecto típico. */
  function looksLikeWatermark(object, pagesWithIt, pageCount) {
    if (object.marked) return true;
    if (object.kind === 'annotation' || pagesWithIt < Math.max(1, pageCount * 0.5)) return false;
    const isFaint = object.alpha < 0.95 || object.light;
    if (object.kind === 'text') {
      return (isDiagonal(object.angle) && (object.size >= 18 || isFaint)) || (object.alpha < 0.95 && object.size >= 18) || (object.light && object.size >= 36);
    }
    if (pageCount < 2 && object.alpha >= 0.95) return false;
    if (object.kind === 'image') return object.translucent && (object.area > 0.12 || (isDiagonal(object.angle) && object.area > 0.02)) && (object.alpha < 0.95 || pageCount > 1);
    return isFaint && object.area > 0.08 && object.area < 0.9 && (object.alpha < 0.95 || object.curved);
  }

  const analyzers = new WeakMap(); // Documento de salida -> su analizador

  /**
   * Borra elementos directamente en una página de `output`, que sigue compartiendo
   * fuentes e imágenes con las demás. Devuelve false si no se puede: hay algo dentro
   * de un contenedor que quizá usen otras páginas.
   */
  function eraseInPlace(output, target, keys) {
    if (keys.has('declarada') || keys.has('sello')) return false;
    const resources = target.node.Resources();
    if (resources) {
      const own = resources.clone(output.context);
      const images = own.lookup(name('XObject'));
      if (images instanceof PDFDict) own.set(name('XObject'), images.clone(output.context));
      target.node.set(name('Resources'), own);
    }
    if (!analyzers.has(output)) analyzers.set(output, createAnalyzer(output));
    const objects = analyzers.get(output)(target);
    const removed = new Set(objects.filter(({ key }) => keys.has(key)));
    const found = new Set([...removed].map(({ key }) => key));
    if (!keys.size || [...keys].some((key) => !found.has(key)) || [...removed].some(({ source }) => source.page !== target)) return false;
    removeObjects(output, objects, removed);
    return true;
  }

  const MAX_OPENED = 4;
  const COMPARE_SCALE = 1.5;

  /** Borra elementos de páginas sueltas. `original` es un documento de pdf-lib. */
  function createPageCleaner(original) {
    const analyze = createAnalyzer(original);
    const opened = new Map(); // Últimas páginas limpias abiertas; la más reciente, al final
    let analyzed = { index: -1, objects: [] };

    function objectsOf(index) {
      if (analyzed.index !== index) analyzed = { index, objects: analyze(original.getPage(index)) };
      return analyzed.objects;
    }

    async function cleanPage(index, keys, extra) {
      const single = await PDFDocument.create();
      const [page] = await single.copyPages(original, [index]);
      single.addPage(page);
      const objects = createAnalyzer(single)(single.getPage(0));
      const removed = new Set(objects.filter((object, i) => keys.has(object.key) || extra?.(object, i)));
      if (removed.size) removeObjects(single, objects, removed);
      return { single, objects };
    }

    const readDocument = async (doc) => Caja.readPdf(new Blob([await doc.save({ updateFieldAppearances: false })]));

    async function drawFirst(reader, scale) {
      const page = await reader.getPage(1);
      const base = page.getViewport({ scale: 1 });
      return Caja.renderPage(page, page.getViewport({ scale: typeof scale === 'function' ? scale(base) : scale }));
    }

    async function drawDocument(doc, scale) {
      const reader = await readDocument(doc);
      try {
        return await drawFirst(reader, scale);
      } finally {
        reader.destroy();
      }
    }

    const discard = (reader) => reader.then((doc) => doc.destroy(), () => {});

    /** Documento de pdf.js con esa única página, ya limpia. Lo cierra el propio limpiador. */
    function openClean(index, keys) {
      const key = JSON.stringify([index, ...keys]);
      const reader = opened.get(key) || cleanPage(index, keys).then(({ single }) => readDocument(single));
      opened.delete(key);
      opened.set(key, reader);
      reader.catch(() => opened.delete(key));
      if (opened.size > MAX_OPENED) {
        const [oldest, unused] = opened.entries().next().value;
        opened.delete(oldest);
        discard(unused);
      }
      return reader;
    }

    function close() {
      opened.forEach(discard);
      opened.clear();
    }

    /** Dibuja una página sin los elementos indicados. */
    async function render(index, keys, scale) {
      return drawFirst(await openClean(index, keys), scale);
    }

    /** Lleva el contenido limpio a una página de `output`, que conserva lo demás. */
    async function cleanInto(output, target, index, keys) {
      const { single } = await cleanPage(index, keys);
      const [copy] = await output.copyPages(single, [0]);
      for (const part of ['Contents', 'Resources']) {
        const value = copy.node.get(name(part));
        if (value) target.node.set(name(part), value);
        else target.node.delete(name(part));
      }
      const annotations = target.node.lookup(name('Annots'));
      const unwanted = [keys.has('declarada') && name('Watermark'), keys.has('sello') && name('Stamp')].filter(Boolean);
      if (!unwanted.length || !(annotations instanceof PDFArray)) return;
      // Se quitan de la propia página: los enlaces y formularios siguen siendo los suyos.
      target.node.set(name('Annots'), output.context.obj(annotations.asArray().filter((_, i) => {
        const annotation = annotations.lookup(i);
        return !(annotation instanceof PDFDict && unwanted.includes(annotation.lookup(name('Subtype'))));
      })));
    }

    /**
     * Elemento que se ve en un punto (fracciones 0–1 de la página). Dibuja la
     * página cada vez con menos elementos hasta dar con el que pinta ese punto.
     */
    async function pick(index, x, y, keys) {
      const shot = async (count) => {
        const { single, objects } = await cleanPage(index, keys, (object, i) => i >= count);
        const canvas = await drawDocument(single, 1.5);
        const radius = 3;
        const left = Math.max(0, Math.round(x * canvas.width) - radius);
        const top = Math.max(0, Math.round(y * canvas.height) - radius);
        const { data } = canvas.getContext('2d').getImageData(left, top, radius * 2 + 1, radius * 2 + 1);
        Caja.freeCanvases(canvas);
        return { data, objects };
      };
      const complete = await shot(Infinity);
      const isEqual = ({ data }) => data.every((value, i) => Math.abs(value - complete.data[i]) <= 4);
      let low = 0;
      let high = complete.objects.length;
      if (!high || isEqual(await shot(0))) return null;
      while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (isEqual(await shot(middle))) high = middle;
        else low = middle;
      }
      const object = complete.objects[high - 1];
      if (object.kind === 'image' && object.area > 0.8 && object.alpha > 0.95) {
        throw new UserError(tx('Esta página es una sola imagen, como un escaneo: ese elemento forma parte de la foto y no se puede separar.'));
      }
      return object;
    }

    /**
     * Claves que pueden formar un texto, del grupo más ajustado al más amplio.
     * `starts`: dónde empieza cada trozo; `from` y `to`: extremos de su línea base,
     * en puntos del PDF.
     */
    function candidatesFor(index, { from, to, starts, size }, keys) {
      const objects = objectsOf(index);
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
      const isInside = ([x, y]) => {
        const along = (x - from[0]) * ux + (y - from[1]) * uy;
        const across = Math.abs((y - from[1]) * ux - (x - from[0]) * uy);
        return along > -size * 0.3 && along < length && across < size * 0.35;
      };
      const isStart = ([x, y]) => starts.some((start) => Math.hypot(x - start[0], y - start[1]) < size * 0.2);
      const candidates = [isStart, isInside].map((test) =>
        objects.filter((object) => !keys.has(object.key) && object.starts?.some(test)).map(({ key }) => key));
      if (candidates[0].join() === candidates[1].join()) candidates.pop();
      return candidates.filter((found) => found.length);
    }

    /** ¿Son iguales las dos imágenes fuera de esos recuadros (en fracciones 0–1)? */
    function differOnlyIn(before, after, boxes) {
      const { width, height } = before;
      if (after.width !== width || after.height !== height) return false;
      const [a, b] = [before, after].map((canvas) => canvas.getContext('2d').getImageData(0, 0, width, height).data);
      const [wholeA, wholeB] = [new Uint32Array(a.buffer), new Uint32Array(b.buffer)];
      for (let pixel = 0; pixel < wholeA.length; pixel += 1) {
        if (wholeA[pixel] === wholeB[pixel]) continue;
        const i = pixel * 4;
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) < 30) continue;
        const x = pixel % width / width;
        const y = Math.floor(pixel / width) / height;
        if (!boxes.some((box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)) return false;
      }
      return true;
    }

    /** Comprueba en la imagen que quitar algo solo cambia esos recuadros. Al acabar, `free()`. */
    function createCheck(index, keys, drawPage) {
      let own = null;
      async function check(found, boxes) {
        const after = await render(index, new Set([...keys, ...found]), COMPARE_SCALE);
        try {
          if (differOnlyIn(await drawPage(), after, boxes)) return true;
          // Suelta, una página puede verse distinta (capas, campos): se compara también así.
          own ??= await render(index, keys, COMPARE_SCALE);
          return differOnlyIn(own, after, boxes);
        } finally {
          Caja.freeCanvases(after);
        }
      }
      return { check, free: () => Caja.freeCanvases(own) };
    }

    /**
     * Conjuntos de claves que forman un texto y se quitan sin tocar nada más.
     * `box`: su recuadro en fracciones (0–1). `drawPage` dibuja la página tal como
     * está ahora, a COMPARE_SCALE.
     */
    async function findText(index, target, keys, drawPage) {
      const { check, free } = createCheck(index, keys, drawPage);
      const valid = [];
      try {
        for (const found of candidatesFor(index, target, keys)) if (await check(found, [target.box])) valid.push(found);
      } finally {
        free();
      }
      return valid;
    }

    /** Lo mismo para varios textos a la vez: las claves de cada uno, o null si hay que ir uno a uno. */
    async function findTexts(index, targets, keys, drawPage) {
      const groups = targets.map((target) => candidatesFor(index, target, keys)[0]);
      if (groups.some((found) => !found)) return null;
      const all = groups.flatMap((found) => [...new Set(found)]);
      if (new Set(all).size !== all.length) return null; // Dos textos comparten elemento.
      const { check, free } = createCheck(index, keys, drawPage);
      try {
        return await check(groups.flat(), targets.map(({ box }) => box)) ? groups : null;
      } finally {
        free();
      }
    }

    return { render, openClean, close, cleanInto, pick, findText, findTexts };
  }

  /**
   * Abre un PDF para limpiarlo. Las marcas se identifican por `key`:
   * { key, title, pages, firstPage }.
   */
  async function createWatermarkRemover(file, report = async () => {}) {
    const original = await Caja.openPdf(file);
    const cleaner = createPageCleaner(original);
    const pageCount = original.getPageCount();
    const found = new Map();
    const analyze = createAnalyzer(original);
    for (const [index, page] of original.getPages().entries()) {
      await report(index / pageCount);
      let objects = [];
      try {
        objects = analyze(page);
      } catch (error) {
        console.warn(`Página ${index + 1} no analizada:`, error);
      }
      for (const object of objects) {
        if (!found.has(object.key)) found.set(object.key, { key: object.key, object, pages: new Set() });
        found.get(object.key).pages.add(index);
      }
    }
    const toMark = ({ key, object, pages }) => ({ key, title: describe(object), pages: pages.size, firstPage: Math.min(...pages) });
    const marks = [...found.values()]
      .filter(({ object, pages }) => looksLikeWatermark(object, pages.size, pageCount))
      .sort((a, b) => Number(b.object.marked) - Number(a.object.marked) || b.pages.size - a.pages.size)
      .slice(0, 12).map((entry) => {
        const mark = toMark(entry);
        const isNamed = entry.object.marked || /[«“]/.test(mark.title);
        return isNamed ? mark : { ...mark, title: tx`Marca de agua (${mark.title.toLowerCase()})` };
      });

    async function pick(index, x, y, keys) {
      const object = await cleaner.pick(index, x, y, keys);
      const known = object && found.get(object.key);
      return known ? toMark(known) : null;
    }
    /** Quita las marcas solo en esas páginas; lo compartido con las demás no se toca. */
    async function buildSome(keys, indexes) {
      const doc = await Caja.openPdf(file);
      const targets = doc.getPages();
      for (const [i, index] of indexes.entries()) {
        const own = new Set([...keys].filter((key) => found.get(key)?.pages.has(index)));
        if (own.size && !eraseInPlace(doc, targets[index], own)) await cleaner.cleanInto(doc, targets[index], index, own);
        if (i % 20 === 0) await Caja.yieldToUi();
      }
      await doc.flush();
      dropLostPages(doc);
      dropOrphans(doc);
      return new Blob([await doc.save({ updateFieldAppearances: false })], { type: 'application/pdf' });
    }

    /** PDF completo sin las marcas indicadas. `pages`: dónde quitarlas; null, en todas. */
    async function build(keys, pages = null) {
      if (pages) return buildSome(keys, pages);
      const doc = await Caja.openPdf(file);
      const analyzePage = createAnalyzer(doc);
      const all = [];
      for (const [index, page] of doc.getPages().entries()) {
        try {
          all.push(...analyzePage(page));
        } catch (error) {
          console.warn(`Página ${index + 1} sin cambios:`, error);
        }
        if (index % 20 === 0) await Caja.yieldToUi();
      }
      removeObjects(doc, all, new Set(all.filter((object) => keys.has(object.key))));
      dropOrphans(doc);
      return new Blob([await doc.save({ updateFieldAppearances: false })], { type: 'application/pdf' });
    }

    return { pageCount, marks, render: cleaner.render, close: cleaner.close, pick, build };
  }

  Object.assign(Caja, { parseContent, contentBytes, multiplyMatrix: multiply, createWatermarkRemover, createPageCleaner, eraseInPlace, dropOrphans, dropLostPages, COMPARE_SCALE });
})(window.Caja);
