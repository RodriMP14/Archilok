/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Reconstruye la estructura de una página: un PDF solo guarda letras sueltas
 * con su posición, así que líneas, columnas, tablas y párrafos se deducen.
 *
 * Todas las medidas están en puntos, con el origen arriba a la izquierda.
 */
(function (Caja) {
  'use strict';

  const RENDER_SCALE = 2;
  const MAX_COLUMNS = 63; // Word da por dañado un documento con más
  const BULLET = /^\s*([•·▪◦‣●○–—-]|\d{1,3}[.)]|[a-z][.)])\s/i;

  // --- Tipografía ---------------------------------------------------------

  const KNOWN_SERIF = /times|georgia|garamond|cambria|roman|palatino|bookman|century schoolbook|(?<!sans.?)serif/i;
  const KNOWN_SANS = /sans|aptos|calibri|carlito|arial|helvetica|segoe|verdana|tahoma|trebuchet|roboto|lato|montserrat|poppins|inter|gothic|gill|futura|franklin|candara|corbel/i;
  const measure = document.createElement('canvas').getContext('2d');
  const arialWidth = (text) => { measure.font = '100px Arial, Helvetica, sans-serif'; return measure.measureText(text).width / 100; };

  // Ancho de cada letra (centésimas de em, en base 36), normal y negrita: la computadora
  // puede no tener la letra del escaneo, y sin medidas no se podría reconocer.
  const WIDTH_LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const FAMILY_WIDTHS = {
    'Arial': ['1k1k1e1k1k0s1k1k0m0m1e0m2b1k1k1k1k0x1e0s1k1e201e1e1e1v1v20201v1p26200s1e1v1k2b20261v26201v1p201v2m1v1v1p', '1k1p1k1p1k0x1p1p0s0s1k0s2h1p1p1p1p131k0x1p1k261k1k1e202020201v1p26200s1k201p2b20261v26201v1p201v2m1v1v1p'],
    'Times New Roman': ['181e181e180x1e1e0s0s1e0s261e1e1e1e0x130s1e1e201e1e18201v1v201p1k20200x13201p2h20201k201v1k1p20202m20201p', '1e1k181k180x1e1k0s0x1k0s2b1k1e1k1k18130x1k1e201e1e18201v20201v1p2626131e261v2m20261p26201k1v20202s20201v'],
    'Bookman Old Style': ['1m1q1g1q1g0w1i1u0u0u1q0u2m1u1k1q1m181g121w1g261k1i1c1w222228201s28280y1o201o2k22281q28201u1q261y2o201s1s', '1m1o1m1s1m121m1w100y1u0y2s1w1q1s1q1a1g1a1u1o281o1q1k20202226201w262a141s281s2m22281u28261u1y22202m261y1s'],
    'Georgia': ['1e1k191l1c0x1f1m0t0t1i0t2g1n1i1l1k15170z1m1e221e1d181v1t1s231t1o2129131g1x1o2l25221p221y1k1q241v2q1z1q1o', '1o1t1h1u1l131m1w0z0z1r0y2u1x1s1u1t1g1f141w1l2e1n1k1h2424202b201v292j191o2a1x2u2c2a1y2a281t1w2b243529211x'],
    'Cambria': ['1d1j181j1d0u1d1j0s0r1g0r2b1k1h1k1j15170y1j1e251c1e191q1p1k1u1m1i1p1x0w0v1r1i2a1w1t1l1t1q1e1n1t1o2k1l1l1i', '1i1n1b1o1h0x1g1o0v0u1n0v2h1o1l1o1n1a1a111o1h281h1h1c1t1t1l1y1m1j1t200z0y1w1j2d1w1y1p1y1u1f1s1w1r2o1q1o1l'],
    'Calibri': ['1c1h161h1e0v1b1h0n0o190n281h1h1h1h0z130x1h191z1719141m1i1h1q1d1a1r1q0p0w1g162d1t1u1g1v1i1a1d1s1l2h1g1d1b', '1d1i161i1e0w1b1i0p0q1c0p291i1i1i1i10140z1i1b231a1b141p1k1h1r1d1a1s1r0r0x1j162f1u1w1h1x1k1b1e1t1n2j1j1g1c'],
    'Century Schoolbook': ['1k1k181l1e0x1i1p0v0u1n0v2h1p1e1l1k181a131p1i261i1i1c20202026201v262b151k261v2m29261v26201r1v29202q1y1y1p', '1p1t1k1v1l131p1x110z1v0z2o1x1p1v1t1g1e171x1p2h1p1p1i2426262b24202b2f181t29202q2b2b242b291v202b242q20201v'],
    'Verdana': ['1o1q1g1q1o0z1q1r0r0y1n0r2p1r1p1q1q171g131r1n2a1n1n1h1w1x1y251r1l262316191x1k2c23271o271y1w1q211w2r1x1q1x', '1v1y1n1y1u161y1z0y141v0y2y1z1x1y1y1e1n1a1z1t2q1v1t1o2624202b1w1t292c1j1k251s2n2d2d212d261z1w29243524221x'],
  };
  const widthTables = new Map();

  /** Ancho de un texto con letra de tamaño 1. */
  function textWidthIn(family, text, bold = false) {
    const key = `${family}|${bold}`;
    if (!widthTables.has(key)) {
      const packed = FAMILY_WIDTHS[family]?.[bold ? 1 : 0] || '';
      widthTables.set(key, new Map(packed.match(/../g)?.map((pair, i) => [WIDTH_LETTERS[i], parseInt(pair, 36) / 100])));
    }
    const table = widthTables.get(key);
    let sum = 0;
    for (const char of text.normalize('NFD').replace(/\p{M}/gu, '')) {
      if (!table.has(char)) {
        measure.font = `${bold ? 'bold ' : ''}100px "${family}"`;
        table.set(char, measure.measureText(char).width / 100);
      }
      sum += table.get(char);
    }
    return sum;
  }

  /** ¿Las letras miden más parecido a Arial que a Times? */
  function looksLikeArial(glyphs = new Map()) {
    const distance = (width, family, char) => Math.min(...['', 'bold '].map((weight) => {
      measure.font = `${weight}100px ${family}`;
      return Math.abs(width - measure.measureText(char).width / 100);
    }));
    let balance = 0;
    for (const [char, width] of glyphs) {
      if (!/^[a-z]$/i.test(char)) continue;
      balance += distance(width, '"Times New Roman", Times, serif', char) - distance(width, 'Arial, Helvetica, sans-serif', char);
    }
    return balance > 0;
  }

  /** «ABCDEF+TimesNewRomanPS-BoldMT» -> { family, bold, italic, generic } */
  function describeFont(page, fontName, styles) {
    let font = null;
    try {
      if (page.commonObjs.has(fontName)) font = page.commonObjs.get(fontName);
    } catch { /* La fuente no llegó a cargarse. */ }
    const raw = (font?.name || '').replace(/^[A-Z]{6}\+/, '');
    const fallback = styles[fontName]?.fontFamily || 'sans-serif';

    let family = raw
      .split(/[-,]/)[0]
      .replace(/(PS)?MT$|PS$/, '')
      .replace(/(Bold|Italic|Oblique|Regular)+$/i, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .trim();
    if (/^helvetica|^nimbus sans|^liberation sans/i.test(family)) family = 'Arial';
    if (/^times|^nimbus roman|^liberation serif/i.test(family)) family = 'Times New Roman';
    if (/^courier/i.test(family)) family = 'Courier New';

    const mono = fallback === 'monospace' || /courier|mono|consol/i.test(family);
    const isSans = KNOWN_SANS.test(family);
    const serif = !mono && !isSans && (fallback === 'serif' || KNOWN_SERIF.test(family));
    const isNameless = !family || /^(g_|f\d|cidfont|type)/i.test(family);
    if (isNameless) family = mono ? 'Courier New' : serif ? 'Times New Roman' : 'Arial';

    return {
      family, isNameless,
      generic: mono ? 'mono' : serif ? 'serif' : 'sans',
      // Hay PDF que no dicen la letra y la marcan como serif sin serlo.
      isDoubtful: serif && !KNOWN_SERIF.test(raw),
      bold: Boolean(font?.bold || font?.black) || /bold|black|heavy|demi/i.test(raw),
      italic: Boolean(font?.italic) || /italic|oblique/i.test(raw),
    };
  }

  // --- Letras -> segmentos (trozos de línea sin huecos grandes) -----------

  /** Anchura real de cada letra de cada fuente: Map(fuente -> Map(letra -> em)). */
  function readGlyphWidths({ fnArray, argsArray }) {
    const fonts = new Map();
    let current = new Map();
    fnArray.forEach((fn, i) => {
      if (fn === pdfjsLib.OPS.setFont) {
        const [name] = argsArray[i];
        if (!fonts.has(name)) fonts.set(name, new Map());
        current = fonts.get(name);
      } else if (fn === pdfjsLib.OPS.showText) {
        for (const glyph of argsArray[i][0]) if (glyph?.unicode) current.set(glyph.unicode, glyph.width / 1000);
      }
    });
    return fonts;
  }

  const textWidth = (text, { glyphs }) =>
    [...text].reduce((sum, char) => sum + (glyphs?.get(char) ?? arialWidth(char)), 0);

  /**
   * Lee el texto horizontal de la página tal como se ve en `viewport` (escala 1).
   * Un segmento: { x, right, baseline, size, runs: [{ text, font }] }.
   */
  async function readSegments(page, viewport, content = null) {
    const glyphWidths = readGlyphWidths(await page.getOperatorList()); // También carga las fuentes.
    const { items, styles } = content || await page.getTextContent();
    const fonts = new Map();
    const pieces = [];

    for (const [order, item] of items.entries()) {
      if (!item.str || !item.str.trim()) continue; // Los espacios se deducen de los huecos.
      const [a, b, c, d, x, y] = pdfjsLib.Util.transform(viewport.transform, item.transform);
      if (Math.abs(b) > Math.abs(a) * 0.1 || a < 0) continue; // Texto girado
      if (!fonts.has(item.fontName)) fonts.set(item.fontName, describeFont(page, item.fontName, styles));
      const size = Math.hypot(c, d);
      if (size < 1) continue;
      const font = fonts.get(item.fontName);
      font.glyphs = glyphWidths.get(item.fontName);
      pieces.push({ text: item.str, x, right: x + item.width, baseline: y, size, font, order });
    }
    for (const font of fonts.values()) {
      if (font.isDoubtful && looksLikeArial(font.glyphs)) {
        font.generic = 'sans';
        if (font.family === 'Times New Roman') font.family = 'Arial';
      }
    }

    pieces.sort((p, q) => p.baseline - q.baseline);
    const lines = [];
    for (const piece of pieces) {
      // Tolerancia amplia para que superíndices y negritas queden en su línea.
      const line = lines.findLast?.((l) => Math.abs(l.baseline - piece.baseline) < 0.35 * Math.max(l.size, piece.size))
        || lines.slice(-3).find((l) => Math.abs(l.baseline - piece.baseline) < 0.35 * Math.max(l.size, piece.size));
      if (line) {
        line.pieces.push(piece);
        if (piece.size > line.size) Object.assign(line, { size: piece.size, baseline: piece.baseline });
      } else {
        lines.push({ baseline: piece.baseline, size: piece.size, pieces: [piece] });
      }
    }
    return lines.flatMap(splitLine);
  }

  function splitLine({ pieces }) {
    pieces.sort((p, q) => p.x - q.x);
    const segments = [];
    let current = null;
    for (const piece of pieces) {
      const gap = current ? piece.x - current.right : 0;
      // Hay PDF que imitan la negrita escribiendo dos veces lo mismo.
      if (current?.pieces.some((other) => other.text === piece.text && Math.abs(other.x - piece.x) < piece.size * 0.1)) continue;
      // Un hueco grande separa columnas; un solape grande, textos escritos uno encima de otro.
      if (!current || gap > piece.size * 1.5 || gap < -piece.size * 0.8) {
        current = { x: piece.x, right: piece.right, baseline: piece.baseline, size: piece.size, runs: [], pieces: [] };
        segments.push(current);
      }
      current.pieces.push(piece);
      const last = current.runs.at(-1);
      const needsSpace = last && (piece.isWord || gap > piece.size * 0.15) && !/\s$/.test(last.text) && !/^\s/.test(piece.text);
      if (last && last.font === piece.font && Math.abs(last.size - piece.size) < 0.5) {
        last.text += (needsSpace ? ' ' : '') + piece.text;
      } else {
        // El espacio tras un subrayado o un título espaciado va con lo que sigue.
        const isMarked = needsSpace && !piece.font.leader && (last.font.underline || last.font.needsReview || last.font.tracking > 1);
        if (needsSpace && !isMarked) last.text += ' ';
        current.runs.push({ text: (isMarked ? ' ' : '') + piece.text, font: piece.font, size: piece.size, ...(piece.font.leader && { x: piece.x, right: piece.right }) });
      }
      current.right = Math.max(current.right, piece.right);
      if (piece.size > current.size) Object.assign(current, { size: piece.size, baseline: piece.baseline });
    }
    return segments;
  }

  /**
   * Separa los huecos para rellenar («____», «.....») del texto que los rodea.
   * Devuelve { texts, blanks }: los textos son segmentos normales, más cortos.
   */
  function splitBlanks(segment) {
    const BLANK = /_{3,}|\.{6,}|…{3,}/g;
    if (textOf(segment).search(BLANK) < 0) return { texts: [segment], blanks: [] };
    const parts = [];
    for (const piece of segment.pieces) {
      // La posición dentro del trozo se reparte según lo que ocupa cada letra.
      const scale = (piece.right - piece.x) / (textWidth(piece.text, piece.font) || 1);
      const xAt = (index) => piece.x + textWidth(piece.text.slice(0, index), piece.font) * scale;
      let from = 0;
      const add = (start, end, isBlank) => {
        const text = piece.text.slice(start, end);
        if (text.trim()) parts.push({ ...piece, text: text.trim(), x: xAt(start + text.search(/\S/)), right: xAt(start + text.trimEnd().length), isBlank });
      };
      for (const match of piece.text.matchAll(BLANK)) {
        add(from, match.index, false);
        from = match.index + match[0].length;
        add(match.index, from, true);
      }
      add(from, piece.text.length, false);
    }
    const blanks = [];
    const texts = [];
    let group = [];
    const close = () => { if (group.length) texts.push(...splitLine({ pieces: group })); group = []; };
    for (const part of parts) {
      if (!part.isBlank) { group.push(part); continue; }
      close();
      const last = blanks.at(-1);
      // Word parte una misma línea en varios trozos seguidos.
      if (last && part.x - last.right < part.size * 0.3 && !(texts.at(-1)?.x >= last.right - 1)) last.right = part.right;
      else blanks.push(part);
    }
    close();
    return { texts: texts.filter((text) => /[\p{L}\p{N}]/u.test(textOf(text))), blanks };
  }

  const textOf = (segment) => segment.runs.map((run) => run.text).join('');

  // --- Imágenes y líneas dibujadas ----------------------------------------

  /** Recorre lo que se dibuja: `visit(fn, args, matriz, siguiente fn)`. */
  async function walkGraphics(page, viewport, visit) {
    const { OPS, Util } = pdfjsLib;
    const { fnArray, argsArray } = await page.getOperatorList();
    const stack = [];
    let matrix = viewport.transform;
    fnArray.forEach((fn, i) => {
      const args = argsArray[i];
      if (fn === OPS.save) stack.push(matrix);
      else if (fn === OPS.restore) matrix = stack.pop() || matrix;
      else if (fn === OPS.transform) matrix = Util.transform(matrix, args);
      else if (fn === OPS.paintFormXObjectBegin) {
        stack.push(matrix);
        if (args[0]) matrix = Util.transform(matrix, args[0]);
      } else if (fn === OPS.paintFormXObjectEnd) matrix = stack.pop() || matrix;
      else visit(fn, args, matrix, fnArray[i + 1]);
    });
  }

  async function readGraphics(page, viewport) {
    const { OPS, Util } = pdfjsLib;
    const images = [];
    const rules = [];

    const box = (matrix, x0, y0, x1, y1) => {
      const [left, top, right, bottom] = Util.normalizeRect([
        ...Util.applyTransform([x0, y0], matrix), ...Util.applyTransform([x1, y1], matrix),
      ]);
      return {
        x: Math.max(0, left), top: Math.max(0, top),
        right: Math.min(viewport.width, right), bottom: Math.min(viewport.height, bottom),
      };
    };

    await walkGraphics(page, viewport, (fn, args, matrix) => {
      if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) images.push(box(matrix, 0, 0, 1, 1));
      else if (fn === OPS.constructPath && args[2]) {
        const [minX, maxX, minY, maxY] = args[2];
        const path = box(matrix, minX, minY, maxX, maxY);
        if (path.right - path.x > 30) rules.push(path);
      }
    });

    const visible = images.filter((image) => image.right - image.x > 8 && image.bottom - image.top > 8);
    return { images: mergeTouching(visible), rules };
  }

  /** Rayas rectas de la página, para encontrar las tablas dibujadas: { position, from, to }. */
  async function readStrokes(page, viewport) {
    const { OPS, Util } = pdfjsLib;
    const horizontal = [];
    const vertical = [];
    const COORDS = { [OPS.moveTo]: 2, [OPS.lineTo]: 2, [OPS.curveTo]: 6, [OPS.curveTo2]: 4, [OPS.curveTo3]: 4, [OPS.rectangle]: 4 };

    function add([x0, y0], [x1, y1]) {
      const [width, height] = [Math.abs(x1 - x0), Math.abs(y1 - y0)];
      if (height < 1.5 && width > 4) horizontal.push({ position: (y0 + y1) / 2, from: Math.min(x0, x1), to: Math.max(x0, x1) });
      else if (width < 1.5 && height > 4) vertical.push({ position: (x0 + x1) / 2, from: Math.min(y0, y1), to: Math.max(y0, y1) });
    }

    await walkGraphics(page, viewport, (fn, args, matrix, next) => {
      // Un trazado que solo recorta no se ve.
      if (fn !== OPS.constructPath || [OPS.clip, OPS.eoClip, OPS.endPath].includes(next)) return;
      const [operations, coords] = args;
      const at = (x, y) => Util.applyTransform([x, y], matrix);
      let position = 0;
      let start = null;
      let last = null;
      for (const operation of operations) {
        const values = coords.slice(position, position + (COORDS[operation] || 0));
        position += values.length;
        if (operation === OPS.rectangle) {
          const [x, y, width, height] = values;
          const [a, b, c, d] = [at(x, y), at(x + width, y), at(x + width, y + height), at(x, y + height)];
          const isWholePage = Math.abs(c[0] - a[0]) > viewport.width * 0.95 && Math.abs(c[1] - a[1]) > viewport.height * 0.95;
          if (!isWholePage) [[a, b], [b, c], [c, d], [d, a]].forEach((edge) => add(...edge));
        } else if (operation === OPS.closePath) {
          if (last && start) add(last, start);
          last = start;
        } else {
          const point = at(...values.slice(-2));
          if (operation === OPS.lineTo && last) add(last, point);
          if (operation === OPS.moveTo) start = point;
          last = point;
        }
      }
    });
    return { horizontal, vertical };
  }

  /** Muchos programas trocean una foto en tiras: se vuelven a unir. */
  function mergeTouching(boxes) {
    const merged = [];
    for (const box of boxes) {
      let current = { ...box };
      for (let i = merged.length - 1; i >= 0; i -= 1) {
        const other = merged[i];
        const touches = current.x <= other.right + 1 && other.x <= current.right + 1
          && current.top <= other.bottom + 1 && other.top <= current.bottom + 1;
        if (!touches) continue;
        current = {
          x: Math.min(current.x, other.x), top: Math.min(current.top, other.top),
          right: Math.max(current.right, other.right), bottom: Math.max(current.bottom, other.bottom),
        };
        merged.splice(i, 1);
        i = merged.length;
      }
      merged.push(current);
    }
    return merged;
  }

  // --- Orden de lectura ----------------------------------------------------

  /** Busca el pasillo vertical de un texto a dos columnas (no el de una tabla). */
  function findGutter(segments) {
    if (segments.length < 12) return null;
    const left = Math.min(...segments.map((s) => s.x));
    const right = Math.max(...segments.map((s) => s.right));
    let best = null;
    for (let x = left + (right - left) * 0.3; x < left + (right - left) * 0.7; x += 3) {
      const before = segments.filter((s) => s.right <= x);
      const after = segments.filter((s) => s.x >= x);
      const crossing = segments.length - before.length - after.length;
      if (before.length < 5 || after.length < 5 || crossing > segments.length * 0.3) continue;
      const average = (list) => list.reduce((sum, s) => sum + textOf(s).length, 0) / list.length;
      if (average(before) < 20 || average(after) < 20) continue; // Celdas cortas: es una tabla
      if (!best || crossing < best.crossing) best = { x, crossing };
    }
    return best?.x ?? null;
  }

  /** Divide la página en bloques que se leen de arriba abajo, uno tras otro. */
  function readingBlocks(segments) {
    const gutter = findGutter(segments);
    if (gutter === null) return [segments];
    const blocks = [];
    let columns = [[], []];
    const flush = () => {
      const [first, second] = columns.map((column) => ({ top: column[0]?.baseline, bottom: column.at(-1)?.baseline }));
      // El membrete a la derecha y el destinatario debajo, a la izquierda, no son dos columnas: nunca van lado a lado.
      const shared = Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top);
      const isBeside = shared > Math.min(first.bottom - first.top, second.bottom - second.top) * 0.5;
      if (columns[0].length && columns[1].length && !isBeside) blocks.push(columns.flat().sort((a, b) => a.baseline - b.baseline));
      else blocks.push(...columns.filter((column) => column.length));
      columns = [[], []];
    };
    for (const segment of segments) {
      if (segment.right <= gutter) columns[0].push(segment);
      else if (segment.x >= gutter) columns[1].push(segment);
      else {
        flush();
        blocks.push([segment]);
      }
    }
    flush();
    return blocks;
  }

  // --- Segmentos -> párrafos y tablas --------------------------------------

  function toRows(segments) {
    const rows = [];
    for (const segment of segments) {
      const row = rows.at(-1);
      if (row && Math.abs(row.baseline - segment.baseline) < 0.35 * Math.max(row.size, segment.size)) {
        row.cells.push(segment);
        row.size = Math.max(row.size, segment.size);
      } else {
        rows.push({ baseline: segment.baseline, size: segment.size, cells: [segment] });
      }
    }
    rows.forEach((row) => row.cells.sort((a, b) => a.x - b.x));
    return rows;
  }

  /** Une los intervalos horizontales que se solapan: cada grupo es una columna. */
  function findColumns(rows) {
    const spans = rows.flatMap((row) => row.cells.map(({ x, right }) => ({ x, right }))).sort((a, b) => a.x - b.x);
    const columns = [];
    for (const span of spans) {
      const last = columns.at(-1);
      if (last && span.x < last.right) last.right = Math.max(last.right, span.right);
      else columns.push(span);
    }
    return columns;
  }

  function buildTable(rows, rules) {
    const columns = findColumns(rows);
    if (columns.length < 2 || columns.length > MAX_COLUMNS) return null;
    const top = rows[0].baseline - rows[0].size * 2;
    const bottom = rows.at(-1).baseline + rows.at(-1).size * 1.5;
    const drawn = rules.filter((rule) => rule.top >= top - 4 && rule.bottom <= bottom + 8);
    return {
      type: 'table',
      top: rows[0].baseline - rows[0].size,
      bottom: rows.at(-1).baseline,
      columns,
      bordered: drawn.length >= 2,
      rows: rows.map((row) => columns.map((column) => row.cells.filter((cell) => cell.x < column.right && cell.right > column.x))),
    };
  }

  function buildParagraphs(rows, bounds, isProse, isCopy) {
    const width = bounds.right - bounds.x;
    const paragraphs = [];
    let current = null;
    let previous = null;
    // En un texto corrido, todos los renglones van a la misma distancia, también a doble espacio.
    const steps = rows.slice(1).map((row, i) => row.baseline - rows[i].baseline).sort((a, b) => a - b);
    const sizes = rows.map(({ size }) => size).sort((a, b) => a - b);
    const [pitch, common] = [steps[steps.length >> 1], sizes[sizes.length >> 1]];
    const isWide = isProse && rows.length > 10 && pitch >= common * 1.6 && pitch < common * 2.4;

    for (const row of rows) {
      const [line] = row.cells;
      const step = previous ? row.baseline - previous.baseline : 0;
      const continues = current && previous
        && step < (isWide ? pitch * 1.25 : row.size * 1.75)
        && Math.abs(line.size - previous.size) < previous.size * 0.12
        // Si la primera palabra cabía en la línea anterior, el salto era intencionado.
        && bounds.right - previous.right < Math.max(firstWordWidth(line) + line.size * 0.5, isProse ? width * 0.05 : 0)
        && !previous.runs.some((run) => run.tab) && !line.runs.some((run) => run.tab)
        && line.x < previous.x + line.size // Sin sangría de párrafo nuevo
        // Renglones alineados a la derecha: cada uno empieza donde le toca.
        && !(line.x - bounds.x > width * 0.4 && Math.abs(line.x - previous.x) > 1)
        && !BULLET.test(textOf(line))
        // Un relleno de guiones cierra su párrafo.
        && !previous.runs.at(-1).font.leader && !line.runs[0].font.leader;
      if (continues) current.lines.push(line);
      else {
        current = { type: 'paragraph', top: line.baseline - line.size, lines: [line] };
        paragraphs.push(current);
      }
      current.bottom = line.baseline;
      previous = line;
    }

    for (const paragraph of paragraphs) {
      const { lines } = paragraph;
      paragraph.indent = Math.min(...lines.map((line) => line.x));
      paragraph.firstIndent = lines[0].x - paragraph.indent;
      paragraph.align = alignment(lines, bounds, width);
      // La máquina de escribir da siempre el mismo ancho: cada renglón acaba donde acababa en el papel.
      // En una copia sellada también, para que sellos y firmas sigan a la altura de su renglón.
      paragraph.keepsLines = isProse && rows.length > 10 && (isCopy || lines.every((line) => line.runs.every(({ font }) => /^Courier/.test(font.family))));
      paragraph.runs = joinLines(lines, paragraph.keepsLines);
      paragraph.left = bounds.x;
      paragraph.right = bounds.right;
      paragraph.isProse = isProse;
      paragraph.lineHeight = lines.length > 1
        ? (lines.at(-1).baseline - lines[0].baseline) / (lines.length - 1)
        : lines[0].size * 1.2;
      if (isProse && lines.length > 1) paragraph.align = paragraph.keepsLines ? 'left' : 'both';
      if (isProse && rows.length > 10 && pitch > common && (isWide || pitch < common * 1.6) && lines.every(({ size }) => size === common)) Object.assign(paragraph, { lineHeight: pitch, isExact: true });
    }
    return paragraphs;
  }

  /** Ancho aproximado, repartiendo el de la línea entre sus letras. */
  function firstWordWidth(line) {
    const text = textOf(line);
    return text.trim().split(/\s/)[0].length * (line.right - line.x) / text.length;
  }

  function alignment(lines, bounds, width) {
    const centered = lines.every((line) => {
      const before = line.x - bounds.x;
      const after = bounds.right - line.right;
      return Math.abs(before - after) < width * 0.03 && before > width * 0.06;
    });
    if (centered) return 'center';
    if (lines.every((line) => line.x - bounds.x > width * 0.4 && Math.abs(bounds.right - line.right) < 3)) return 'right';
    if (lines.length > 2 && lines.slice(0, -1).every((line) => bounds.right - line.right < 2)) return 'both';
    return 'left';
  }

  function joinLines(lines, keepsLines = false) {
    const runs = [];
    for (const line of lines) {
      const last = runs.at(-1);
      const [first] = line.runs;
      if (last) {
        const hyphenated = /[a-záéíóúüñ]-$/i.test(last.text) && /^[a-záéíóúüñ]/.test(first.text);
        if (keepsLines) last.text = `${last.text.trimEnd()}\n`;
        else if (hyphenated) last.text = last.text.slice(0, -1);
        else if (!/\s$/.test(last.text)) last.text += ' ';
      }
      for (const run of line.runs) {
        const tail = runs.at(-1);
        const same = tail && !tail.tab && !run.tab && tail.font === run.font && tail.color === run.color && Math.abs(tail.size - run.size) < 0.5;
        if (same) tail.text += run.text;
        else runs.push({ ...run });
      }
    }
    return runs;
  }

  /** Margen derecho de un escaneo: donde terminan más líneas. Una marca suelta no lo mueve. */
  function commonRight(segments) {
    const ends = segments.map(({ right }) => right).sort((a, b) => a - b);
    const near = (end) => ends.filter((other) => Math.abs(other - end) < 4);
    const best = ends.reduce((most, end) => (near(end).length >= most.length ? near(end) : most), []);
    return best.length > 2 ? best.at(-1) : ends.at(-1);
  }

  // --- Tablas para una hoja de cálculo ---------------------------------------
  // En Word importa que se vea igual; en Excel, que cada dato caiga en su celda.

  const NUMERIC = /^[\s$€£¥().,%+−-]*\d[\d\s$€£¥().,%−-]*$/;
  const cellText = (cell) => cell.map(textOf).join(' ');

  /** Columnas sin contar los textos que cruzan varias, como un título centrado. */
  function sheetColumns(rows) {
    const crosses = (cell) => rows.filter(({ cells }) => cells.filter((other) => other !== cell && other.x < cell.right && other.right > cell.x).length > 1).length;
    const kept = rows.map((row) => ({ cells: row.cells.filter((cell) => crosses(cell) <= rows.length * 0.25) }));
    return findColumns(kept);
  }

  /** Cada texto va a la columna con la que más coincide, o a la más cercana. */
  function placeInColumns(cells, columns) {
    const row = columns.map(() => []);
    for (const cell of cells) {
      const shared = columns.map(({ x, right }) => Math.min(cell.right, right) - Math.max(cell.x, x));
      row[shared.indexOf(Math.max(...shared))].push(cell);
    }
    return row;
  }

  /** `lines`: [{ baseline, size, cells }]. El segundo renglón de una celda vuelve con el primero. */
  function joinWrapped(lines) {
    const steps = lines.slice(1).map((line, i) => line.baseline - lines[i].baseline).sort((a, b) => a - b);
    const common = steps[steps.length >> 1] || 0;
    const rows = [];
    let previous = null;
    for (const line of lines) {
      const filled = line.cells.flatMap((cell, i) => (cell.length ? [i] : []));
      const step = previous ? line.baseline - previous.baseline : Infinity;
      const isText = filled.every((i) => !NUMERIC.test(cellText(line.cells[i])));
      const isWrapped = previous && isText && filled.length < line.cells.length && filled.every((i) => previous.cells[i].length)
        && previous.cells.filter((cell) => cell.length).length > filled.length
        // Sin nada en la primera columna es la misma fila, aunque los renglones estén igual de separados.
        && (filled[0] > 0 ? step < line.size * 2.2 && step < common * 1.2 : step < line.size * 1.7 && step < common * 0.8);
      if (isWrapped) {
        filled.forEach((i) => previous.cells[i].push(...line.cells[i]));
        previous.baseline = line.baseline;
      } else {
        previous = { ...line };
        rows.push(previous);
      }
    }
    return rows.map(({ cells }) => cells);
  }

  /** Grupo de filas alineadas en columnas, sin líneas dibujadas. Devuelve null si no lo es. */
  function buildSheetTable(rows) {
    const columns = sheetColumns(rows.filter(({ cells }) => cells.length > 1));
    if (columns.length < 2) return null;
    const lines = rows.map((row) => ({ ...row, cells: placeInColumns(row.cells, columns) }));
    return { type: 'table', bordered: false, columns, top: rows[0].baseline - rows[0].size, bottom: rows.at(-1).baseline, rows: joinWrapped(lines) };
  }

  /** Dónde acaba la tabla que empieza en `index`: puede tener filas con un solo dato. */
  function sheetTableEnd(rows, index) {
    let last = index;
    for (let i = index + 1; i < rows.length && i - last <= 3 && rows[i].baseline - rows[i - 1].baseline <= rows[i].size * 4; i += 1) if (rows[i].cells.length > 1) last = i;
    const columns = sheetColumns(rows.slice(index, last + 1).filter(({ cells }) => cells.length > 1));
    // Una frase que cruza varias columnas ya no es de la tabla.
    const cut = rows.slice(index, last + 1).findIndex(({ cells: [cell], cells }) => cells.length === 1 && columns.filter(({ x, right }) => cell.x < right && cell.right > x).length > 1);
    return cut < 0 ? last + 1 : index + cut;
  }

  /** Celdas unidas y filas sin línea entre ellas: lo que la cuadrícula sola no dice. */
  function refineGrid({ xs, ys }, table, { horizontal, vertical }) {
    const { rows } = table;
    const isDrawn = (lines, position, at) => lines.some((line) => Math.abs(line.position - position) < 5 && line.from - 2 <= at && line.to + 2 >= at);
    rows.forEach((row, r) => {
      const middle = (ys[r] + ys[r + 1]) / 2;
      const filled = row.filter((cell) => cell.length);
      if (filled.length === 1 && !row[0].length && !xs.slice(1, -1).some((x) => isDrawn(vertical, x, middle))) {
        const [only] = filled; // Título de lado a lado
        row[row.indexOf(only)] = [];
        row[0] = only;
        return;
      }
      for (let c = row.length - 1; c > 0; c -= 1) {
        const [left, right] = [row[c - 1], row[c]];
        if (!left.length || !right.length || isDrawn(vertical, xs[c], middle)) continue;
        const gap = Math.min(...right.map(({ x }) => x)) - Math.max(...left.map((segment) => segment.right));
        if (gap > left[0].size * 1.2) continue;
        left.push(...right);
        row[c] = [];
      }
    });
    for (let c = 0; c < xs.length - 1; c += 1) {
      const middle = (xs[c] + xs[c + 1]) / 2;
      for (let r = rows.length - 1; r > 0; r -= 1) {
        const [above, cell] = [rows[r - 1][c], rows[r][c]];
        if (!cell.length || isDrawn(horizontal, ys[r], middle)) continue;
        const step = above.length ? cell[0].baseline - above.at(-1).baseline : 0;
        if (step > cell[0].size * 1.4) continue;
        above.push(...cell);
        rows[r][c] = [];
      }
    }
    table.rows = rows.flatMap(splitRow);
  }

  /** Una fila dibujada que en realidad contiene varias: solo tenía líneas verticales. */
  function splitRow(row) {
    const lines = [];
    row.forEach((cell, c) => {
      for (const segment of cell) {
        let line = lines.find(({ baseline, size }) => Math.abs(baseline - segment.baseline) < Math.max(size, segment.size) * 0.4);
        if (!line) lines.push(line = { baseline: segment.baseline, size: segment.size, cells: row.map(() => []) });
        line.cells[c].push(segment);
      }
    });
    lines.sort((a, b) => a.baseline - b.baseline);
    const dense = lines.filter(({ cells }) => cells.filter((cell) => cell.length).length > 1);
    // Números uno debajo de otro en la misma columna: son filas, no un texto partido.
    const hasAmounts = row.some((_, c) => dense.filter(({ cells }) => cells[c].length && NUMERIC.test(cellText(cells[c]))).length >= Math.max(2, dense.length * 0.6));
    return lines.length > 1 && dense.length >= lines.length * 0.5 && hasAmounts ? joinWrapped(lines) : [row];
  }

  /** Separa de `lines` (renglones de trozos) las tablas dibujadas con líneas. */
  function takeDrawnTables(lines, strokes) {
    const tables = [];
    let rest = lines;
    for (const grid of findGrids(strokes.horizontal, strokes.vertical, true)) {
      const found = fillGrid(grid, rest);
      if (found.table.rows.flat(2).length < 2) continue;
      refineGrid(grid, found.table, strokes);
      tables.push(found.table);
      ({ rest } = found);
    }
    return { tables, rest };
  }

  function buildBlock(segments, rules, pageBounds, isScan, asSheet, isProse, isCopy) {
    const rows = toRows(segments);
    const bounds = segments.length > 1
      ? { x: Math.min(...segments.map((s) => s.x)), right: isScan ? commonRight(segments) : Math.max(...segments.map((s) => s.right)) }
      : pageBounds;
    const elements = [];
    let index = 0;
    while (index < rows.length) {
      const hasCells = (row) => !isProse && row.cells.length > 1; // En un texto corrido, un hueco no es una columna
      const isTabular = hasCells(rows[index]);
      let end = index + 1;
      while (end < rows.length && hasCells(rows[end]) === isTabular
        && !(isTabular && rows[end].baseline - rows[end - 1].baseline > rows[end].size * 4)) end += 1;
      if (asSheet && isTabular) end = Math.max(index + 1, sheetTableEnd(rows, index));
      const group = rows.slice(index, end);
      const table = isTabular && (asSheet ? buildSheetTable(group) : buildTable(group, rules));
      if (table) elements.push(table);
      else {
        // Varias piezas en una línea que no forman columnas: se leen seguidas.
        const flat = group.map((row) => ({ ...row, cells: [mergeCells(row.cells, isProse)] }));
        elements.push(...buildParagraphs(flat, bounds, isProse, isCopy));
      }
      index = end;
    }
    return elements;
  }

  function mergeCells(cells, isProse) {
    if (cells.length === 1) return cells[0];
    return {
      ...cells[0],
      right: cells.at(-1).right,
      runs: cells.flatMap((cell, i) => {
        if (!i) return cell.runs;
        const before = cells[i - 1];
        // «NOTARÍA N° 2      FOLIO N°    1234»: cada dato en su sitio, con un tabulador.
        const isTab = isProse && cell.x - before.right > cell.size * 1.5 && !before.runs.at(-1).font.leader && !cell.runs[0].font.leader;
        return [{ ...cell.runs[0], text: isTab ? '\t' : ' ', ...(isTab && { tab: true, x: cell.x }) }, ...cell.runs];
      }),
    };
  }

  // --- Página completa ------------------------------------------------------

  const inside = (segment, box) => segment.x >= box.x - 2 && segment.right <= box.right + 2
    && segment.baseline > box.top && segment.baseline <= box.bottom + 2;

  function cropImage(canvas, box, scale = RENDER_SCALE) {
    if (box.layer) return new Promise((resolve) => box.layer.toBlob(resolve, 'image/jpeg', 0.92)).finally(() => Caja.freeCanvases(box.layer));
    const crop = document.createElement('canvas');
    crop.width = Math.max(1, Math.round((box.right - box.x) * scale));
    crop.height = Math.max(1, Math.round((box.bottom - box.top) * scale));
    const context = crop.getContext('2d');
    if (box.seal) {
      // Un sello va recortado en redondo, sin lo que tenía alrededor; su rótulo, en recto.
      const { x, y, size, label } = box.seal;
      const [left, top] = [x * scale - Math.round(box.x * scale), y * scale - Math.round(box.top * scale)];
      context.fillStyle = '#fff';
      context.fillRect(0, 0, crop.width, crop.height);
      context.beginPath();
      context.arc(left, top, size * scale, 0, Math.PI * 2);
      if (label) context.rect(0, top + size * scale * 0.8, crop.width, crop.height);
      context.clip();
    }
    context.drawImage(canvas, -Math.round(box.x * scale), -Math.round(box.top * scale));
    return new Promise((resolve) => crop.toBlob(resolve, 'image/jpeg', 0.92)).finally(() => Caja.freeCanvases(crop));
  }

  /**
   * Lee el texto en las cuatro direcciones. La página se pone derecha según la
   * que más texto tenga: hay hojas apaisadas guardadas de lado.
   */
  async function readDirections(page) {
    const directions = [];
    const content = await page.getTextContent(); // El mismo para las cuatro
    for (const turn of [0, 90, 180, 270]) {
      const rotation = (page.rotate + turn) % 360;
      const segments = await readSegments(page, page.getViewport({ scale: 1, rotation }), content);
      directions.push({ rotation, segments, letters: segments.reduce((sum, segment) => sum + textOf(segment).length, 0) });
    }
    const main = directions.reduce((best, direction) => (direction.letters > best.letters ? direction : best));
    return { ...main, others: directions.filter((direction) => direction !== main).flatMap(({ segments }) => segments) };
  }

  // --- Páginas escaneadas -----------------------------------------------------

  const OCR_SCALE = 300 / 72; // Tesseract rinde mejor con letras de 300 ppp
  const OCR_MAX_SIDE = 4300; // Una hoja oficio a 300 ppp: reducirla emborrona las letras
  // Seguridad por debajo de la cual una palabra se marca para revisarla. Una cifra mal leída es peor.
  const DOUBTFUL = 70;
  const DOUBTFUL_NUMBER = 88;
  const SANS = ['Arial', 'Calibri', 'Verdana'];
  const scanFont = (family, bold, needsReview = false) => ({ family, generic: family === 'Courier New' ? 'mono' : SANS.includes(family) ? 'sans' : 'serif', bold, italic: false, needsReview });

  /** Tamaño de letra de una línea, según la altura de sus palabras. */
  function lineSize({ words }) {
    const sizes = words.filter(({ text }) => /[\p{L}\p{N}]/u.test(text)).map(({ text, bbox }) => {
      const isTall = /[\p{Lu}\p{N}bdfhijkltáéíóúñü]/u.test(text);
      const goesBelow = /[gjpqyçQ,;]/.test(text);
      return (bbox.y1 - bbox.y0) / ((isTall ? 0.72 : 0.53) + (goesBelow ? 0.2 : 0));
    }).sort((a, b) => a - b);
    // La altura engaña si el recuadro abarca una mancha: el ancho le pone un límite.
    const read = words.filter(({ text, leader }) => !leader && /[\p{L}\p{N}]/u.test(text));
    const widest = read.reduce((sum, { bbox }) => sum + bbox.x1 - bbox.x0, 0) / read.reduce((sum, { text }) => sum + arialWidth(text), 0);
    return Math.min(sizes[sizes.length >> 1] || 0, widest * 1.3 || Infinity);
  }

  /** Tamaño de cada línea; las parecidas a la más común se igualan a ella. */
  function lineSizes(lines) {
    const sizes = lines.map(lineSize);
    const letters = lines.flatMap(({ words }, i) => words.flatMap(({ text }) => Array(text.length).fill(sizes[i]))).sort((a, b) => a - b);
    const common = letters[letters.length >> 1] || 1;
    return sizes.map((size) => (!size || Math.abs(size / common - 1) < 0.18 ? common : size));
  }

  /** Arial o Times: la que reparte los anchos de las palabras como el escaneo. */
  function guessFamily(lines) {
    const words = lines.flatMap((line) => line.words).filter(({ text, confidence }) => /^\p{L}{4,}$/u.test(text) && confidence > 80);
    if (words.length < 8) return 'Arial';
    const spread = (family) => {
      const ratios = words.map(({ text, bbox, bold }) => (bbox.x1 - bbox.x0) / textWidthIn(family, text, bold)).sort((a, b) => a - b);
      const middle = ratios[ratios.length >> 1];
      return ratios.reduce((sum, ratio) => sum + Math.min(0.2, Math.abs(ratio / middle - 1)), 0);
    };
    const usual = spread('Times New Roman') < spread('Arial') ? 'Times New Roman' : 'Arial';
    // Otra letra solo si encaja claramente mejor y hay bastante texto para saberlo.
    const best = Object.keys(FAMILY_WIDTHS).reduce((least, family) => (spread(family) < spread(least) ? family : least), usual);
    return words.length > 60 && spread(best) < spread(usual) * 0.8 ? best : usual;
  }

  /** En un texto corrido, un renglón solo es de otro tamaño si también es más ancho: la altura engaña con manchas o subrayados. */
  function evenSizes(lines, sizes, family) {
    const common = [...sizes].sort((a, b) => a - b)[sizes.length >> 1];
    const ratios = lines.map(({ words }) => {
      const read = words.filter(({ text, leader }) => !leader && /[\p{L}\p{N}]/u.test(text));
      const natural = read.reduce((sum, { text, bold }) => {
        return sum + textWidthIn(family, text, bold);
      }, 0);
      return natural ? read.reduce((sum, { bbox }) => sum + bbox.x1 - bbox.x0, 0) / natural : 0;
    });
    const usual = ratios.filter(Boolean).sort((a, b) => a - b)[ratios.filter(Boolean).length >> 1];
    lines.forEach(({ words }, i) => {
      if (words.some(({ leader }) => leader) || Math.abs(ratios[i] / usual - 1) < 0.25) sizes[i] = common;
    });
    return { common, real: usual };
  }

  /** Una hoja copiada de lado queda con los márgenes inclinados: se ponen a plomo. */
  function straightenMargin(lines) {
    const starts = lines.map((pieces) => ({ x: Math.min(...pieces.map((piece) => piece.x)), y: pieces[0].baseline, right: Math.max(...pieces.map((piece) => piece.right)) }));
    const width = Math.max(...starts.map(({ right }) => right)) - Math.min(...starts.map(({ x }) => x));
    const long = starts.filter(({ x, right }) => right - x > width * 0.7);
    if (long.length < 10) return;
    const slopes = long.flatMap((a, i) => long.slice(i + 1).filter((b) => Math.abs(b.y - a.y) > 60).map((b) => (b.x - a.x) / (b.y - a.y))).sort((a, b) => a - b);
    const slope = slopes[slopes.length >> 1] || 0;
    if (Math.abs(slope) > 0.06) return; // No es una inclinación: el texto cambia de forma
    const offsets = long.map(({ x, y }) => x - slope * y).sort((a, b) => a - b);
    const start = offsets[offsets.length >> 1];
    const left = start + slope * long[long.length >> 1].y;
    for (const pieces of lines) {
      const move = left - start - slope * pieces[0].baseline;
      const first = Math.min(...pieces.map(({ x }) => x)) + move;
      for (const piece of pieces) { piece.x += move; piece.right += move; }
      // Lo que empieza casi en el margen empieza en el margen.
      if (Math.abs(first - left) < 5) for (const piece of pieces) if (piece.x === first) piece.x = left;
    }
  }

  /** Palabras reconocidas -> los mismos trozos de línea que da un PDF con texto. */
  function toPieces(read, scale, { pitch = 0, isProse = false } = {}) {
    const lines = isProse ? [...read].sort((a, b) => a.baseline.y0 - b.baseline.y0) : read;
    // En la máquina de escribir, el ancho de la letra dice su tamaño exacto.
    const sizes = pitch ? lines.map(() => pitch / 0.6) : lineSizes(lines);
    const family = pitch ? 'Courier New' : guessFamily(lines);
    const body = isProse && !pitch && evenSizes(lines, sizes, family);
    const halves = (value) => Math.max(4, Math.round(value / scale * 2) / 2);
    // El tamaño va de medio en medio punto; lo que falte para dar el ancho del papel se reparte entre las letras.
    const bodySize = body && (Math.abs(body.real / body.common - 1) < 0.09 ? halves(body.common) : halves(body.real));
    const bodyTracking = body ? Math.max(-0.6, Math.min(0.6, Math.round((body.real / scale - bodySize) * 0.6 * 20) / 20)) : 0;
    // El membrete va antes del primer renglón largo o con relleno, y puede llevar otra letra.
    const spanOf = ({ words }) => words.at(-1).bbox.x1 - words[0].bbox.x0;
    const widest = Math.max(...lines.map(spanOf));
    const start = body ? Math.max(0, lines.findIndex((line, i) => line.words.some(({ leader }) => leader)
      || (lettersOf(line.words) > 35 && spanOf(line) > widest * 0.8 && sizes[i] === body.common))) : 0;
    const headFamily = start ? guessFormFamily(lines.slice(0, start).map(({ words }) => words)) : family;
    const fonts = new Map();
    const fontOf = (...kind) => {
      const key = kind.join('|');
      if (!fonts.has(key)) {
        const [name, bold, needsReview, underline, tracking] = kind;
        fonts.set(key, { ...scanFont(name, bold, needsReview), underline, tracking });
      }
      return fonts.get(key);
    };
    const leaderFont = { ...fontOf(family, false, false, false, bodyTracking), leader: true };
    /** Tamaño y separación de letras de una palabra o de un trozo del membrete. */
    const fit = (name, some, height) => {
      const text = some.map((word) => word.text).join(' ');
      const width = some.at(-1).bbox.x1 - some[0].bbox.x0;
      const natural = textWidthIn(name, text, some.filter(({ bold }) => bold).length * 2 > some.length);
      const size = halves(Math.min(width / natural, height * 1.12));
      const extra = (width / scale - natural * size) / Math.max(1, text.length - 1);
      return { size, tracking: Math.abs(extra) < size * 0.02 ? 0 : Math.round(extra * 5) / 5 };
    };
    return lines.map(({ words, baseline }, i) => {
      const isHead = i < start;
      const parts = new Map(); // Palabra del membrete -> medidas de su trozo
      if (isHead) {
        const groups = [];
        for (const word of words) {
          const last = groups.at(-1);
          if (last && word.bbox.x0 - last.at(-1).bbox.x1 < sizes[i] * 1.2) last.push(word); else groups.push([word]);
        }
        for (const group of groups) for (const word of group) parts.set(word, fit(headFamily, group, lineSize({ words: group }) || sizes[i]));
      }
      const isBody = body && !isHead && sizes[i] === body.common;
      const size = isBody ? bodySize : halves(sizes[i]);
      const slope = (baseline.y1 - baseline.y0) / ((baseline.x1 - baseline.x0) || 1);
      return words.filter(({ text }) => !/^[|_—–~]+$/.test(text)).flatMap((word, n) => {
        const { text, bbox, bold, confidence, leader, underline } = word;
        // Una viñeta es un punto pequeño que se confunde con una letra o un símbolo.
        const isBullet = n === 0 && words.length > 1 && /^([a-z]|[^\p{L}\p{N}(¿¡"“]{1,2}|\*e)$/u.test(text)
          && bbox.y1 - bbox.y0 < sizes[i] * 0.45 && words[1].bbox.x0 - bbox.x1 > sizes[i] * 0.3;
        const needsReview = !isBullet && /[\p{L}\p{N}]/u.test(text) && confidence < (/\p{N}/u.test(text) ? DOUBTFUL_NUMBER : DOUBTFUL);
        let tracking = isBody ? bodyTracking : 0;
        // «P R I M E R A»: un título en mayúsculas con las letras separadas.
        if (isBody && /^\p{Lu}{4,}[^\p{L}]*$/u.test(text)) {
          const wide = (bbox.x1 - bbox.x0) - textWidthIn(family, text, bold) * body.real;
          if (wide > textWidthIn(family, text, bold) * body.real * 0.3) tracking = Math.round(wide / (text.length - 1) / scale * 2) / 2;
        }
        const own = parts.get(word) || { size, tracking };
        const piece = {
          isWord: true, // Lo leído ya viene separado en palabras
          text: isBullet ? '•' : text, x: bbox.x0 / scale, right: bbox.x1 / scale, size: own.size,
          font: leader ? leaderFont : fontOf(isHead ? headFamily : family, Boolean(bold), needsReview, Boolean(underline) && !isHead, own.tracking),
          baseline: (baseline.y0 + slope * (words[0].bbox.x0 - baseline.x0)) / scale,
        };
        // Lo que sigue a un título espaciado («.-») va con la letra normal.
        const [, title, after] = (tracking > 1 && text.match(/^(\p{Lu}+)([^\p{L}]+)$/u)) || [];
        if (title) {
          const middle = piece.right - textWidthIn(family, after, bold) * size;
          return [{ ...piece, text: title, right: middle }, { ...piece, isWord: false, text: after, x: middle, font: fontOf(family, Boolean(bold), false, false, bodyTracking) }];
        }
        return [piece];
      });
    }).filter((pieces) => pieces.length);
  }

  /** Tablas dibujadas: líneas que se cruzan. Con `isOpen` también valen las que no tienen el borde de fuera. */
  function findGrids(horizontal, vertical, isOpen = false) {
    const NEAR = 5; // Puntos
    const groups = [];
    for (const v of vertical) {
      const crossing = horizontal.filter((h) => h.from - NEAR <= v.position && h.to + NEAR >= v.position && h.position >= v.from - NEAR && h.position <= v.to + NEAR);
      if (crossing.length < 2) continue;
      const joined = groups.filter((group) => crossing.some((h) => group.h.has(h)));
      const group = { h: new Set(crossing), v: [v] };
      for (const other of joined) {
        other.h.forEach((h) => group.h.add(h));
        group.v.push(...other.v);
        groups.splice(groups.indexOf(other), 1);
      }
      groups.push(group);
    }
    const unique = (values) => values.sort((a, b) => a - b).filter((value, i, all) => !i || value - all[i - 1] > NEAR);
    const edges = (own, crossing) => unique([...own.map(({ position }) => position),
      ...(isOpen ? [Math.min(...crossing.map(({ from }) => from)), Math.max(...crossing.map(({ to }) => to))] : [])]);
    return groups.map(({ h, v }) => ({ h, xs: edges(v, [...h]), ys: edges([...h], v) }))
      .filter(({ xs, ys }) => xs.length > 2 && xs.length <= MAX_COLUMNS && ys.length > 1);
  }

  /** Un encabezado sombreado termina donde cambia el fondo, aunque no haya línea. */
  function addShadeEdges({ xs, ys }, canvas, scale) {
    const left = Math.round(xs[0] * scale) + 4;
    const top = Math.round(ys[0] * scale);
    const width = Math.round(xs.at(-1) * scale) - 4 - left;
    const height = Math.round(ys.at(-1) * scale) - top;
    if (width < 20 || height < 20) return;
    const { data } = canvas.getContext('2d').getImageData(left, top, width, height);
    // Fondo de cada fila de píxeles: el tono claro más común, sin contar las letras.
    const shades = Array.from({ length: height }, (_, y) => {
      const row = [];
      for (let x = 0; x < width; x += 5) row.push(data[(y * width + x) * 4 + 1]);
      return row.sort((a, b) => a - b)[Math.floor(row.length * 0.6)];
    });
    for (let y = 12; y < height - 12; y += 1) {
      const step = Math.abs(shades[y + 6] - shades[y - 6]);
      const isPeak = step > 25 && Math.abs(shades[y + 12] - shades[y - 12]) > 25 && Math.abs(shades[y + 12] - shades[y + 6]) < step / 2;
      const position = (top + y) / scale;
      if (isPeak && ys.every((other) => Math.abs(other - position) > 9)) ys.push(position);
    }
    ys.sort((a, b) => a - b);
  }

  /** Reparte en las celdas de una tabla dibujada las palabras que caen dentro. */
  function fillGrid({ xs, ys }, lines) {
    const slot = (edges, value) => edges.findLastIndex((edge) => edge <= value);
    const cells = ys.slice(1).map(() => xs.slice(1).map(() => []));
    const isInside = ({ x, right, baseline }) => slot(xs, (x + right) / 2) in cells[0] && slot(ys, baseline) in cells;
    const inside = lines.flat().filter(isInside).sort((a, b) => a.size - b.size);
    const common = inside[inside.length >> 1]?.size;
    // Dentro de una tabla la letra suele ser la misma; los bordes engañan al medirla.
    for (const piece of inside) if (piece.size < common * 1.7 && piece.size > common * 0.6) piece.size = common;
    const rest = lines.map((pieces) => {
      const inCells = new Map(); // Celda -> palabras de esta línea
      const outside = pieces.filter((piece) => {
        const column = slot(xs, (piece.x + piece.right) / 2);
        const row = slot(ys, piece.baseline - piece.size * 0.3);
        const cell = cells[row]?.[column];
        if (!cell) return true;
        inCells.set(cell, [...(inCells.get(cell) || []), piece]);
        return false;
      });
      for (const [cell, found] of inCells) cell.push(...splitLine({ pieces: found }));
      return outside;
    }).filter((pieces) => pieces.length);
    for (const row of cells) for (const cell of row) cell.sort((a, b) => (Math.abs(a.baseline - b.baseline) < a.size * 0.35 ? a.x - b.x : a.baseline - b.baseline));
    const table = {
      type: 'table', bordered: true, top: ys[0], bottom: ys.at(-1), rows: cells,
      columns: xs.slice(1).map((right, i) => ({ x: xs[i], right })),
    };
    return { table, rest };
  }

  /** Las rayas para rellenar de un formulario vuelven al texto como «____». */
  function addBlanks(lines, horizontal, isProse) {
    for (const line of lines) {
      const pieces = [...line].sort((a, b) => a.x - b.x);
      const { size, font, baseline } = pieces[0];
      const strokes = horizontal.filter(({ position, from, to }) => position > baseline - size * 0.3 && position < baseline + size * 0.5
        && pieces.some((piece) => piece.right > from - size * 4 && piece.x < to + size * 4)
        // Junto a un escudo, una rayita es parte de él; pegada a una palabra, es un dato por llenar.
        && !(isProse && to - from < size * 4 && !(to - from > size && pieces.some((piece) => Math.min(Math.abs(piece.x - to), Math.abs(piece.right - from)) < size * 0.8))));
      // Si alguna pasa por debajo de palabras, es un subrayado o la línea de una tabla.
      const isRule = strokes.some(({ from, to }) => pieces.some((piece) => {
        const shared = Math.min(piece.right, to) - Math.max(piece.x, from);
        return /[\p{L}\p{N}]/u.test(piece.text) && shared > size * 0.5 && shared > Math.min(piece.right - piece.x, to - from) * 0.5;
      }));
      if (isRule) continue;
      const add = (x, right) => {
        const count = Math.round((right - x) / (arialWidth('_') * size));
        if (count > 1) line.push({ text: '_'.repeat(count), x, right, size, font, baseline });
      };
      for (const stroke of strokes) stroke.isBlank = true;
      let end = -Infinity; // Una misma raya puede venir dos veces
      for (const { from, to } of strokes.sort((a, b) => a.from - b.from)) {
        // Lo escrito sobre la raya la parte: «__/__/__».
        let x = Math.max(from, end);
        for (const piece of pieces) {
          if (piece.right <= x || piece.x >= to) continue;
          add(x, piece.x);
          x = piece.right;
        }
        add(x, to);
        end = Math.max(end, to);
      }
    }
  }

  /** Borra de la imagen las palabras que ya van como texto, para que no salgan dos veces. */
  function eraseText(canvas, boxes) {
    const context = canvas.getContext('2d');
    for (const { x0, y0, x1, y1 } of boxes) {
      context.fillStyle = Caja.sampleColors(canvas, x0 - 3, y0 - 3, x1 - x0 + 6, y1 - y0 + 6).background;
      context.fillRect(x0 - 3, y0 - 3, x1 - x0 + 6, y1 - y0 + 6);
    }
  }

  /** Lo que tiene algo al lado va suelto en su sitio; si no, empujaría el texto hacia abajo. */
  function floatPictures(elements) {
    const topOf = (element) => (element.type === 'paragraph' ? element.lines[0].baseline - element.lines[0].size * 0.7 : element.top);
    for (const image of elements.filter(({ type }) => type === 'image')) {
      image.floating = elements.some((other) => other !== image && topOf(other) < image.bottom && other.bottom > image.top);
    }
  }

  // --- Páginas complejas: se conservan como se ven -------------------------------

  const PRINTED = 88; // Seguridad con la que se lee el texto impreso; lo manuscrito queda muy por debajo
  const HANDWRITTEN = 65;
  const lettersOf = (words) => words.reduce((sum, { text }) => sum + text.length, 0);

  /** ¿Hay letra a mano, firmas o sellos sobre tablas? Rehacerla como texto corrido la estropearía. */
  function isComplex(words, { drawings, taken }, tables, scale, splitsTable) {
    if (taken > 0.45) return true; // Los dibujos se llevaron casi todo el texto
    const doubtful = lettersOf(words.filter(({ confidence }) => confidence < HANDWRITTEN));
    if (doubtful > 25 && doubtful > lettersOf(words) * 0.12) return true;
    if (splitsTable) return true;
    return drawings.some((box) => tables.some(({ columns, top, bottom }) => box.x0 / scale < columns.at(-1).right && box.x1 / scale > columns[0].x
      && box.y0 / scale < bottom - 4 && box.y1 / scale > top + 4));
  }

  /**
   * Grupos de palabras impresas seguidas que se leen sin duda. Lo demás se queda en
   * la imagen: ante la duda, es mejor que se vea bien a que se pueda editar mal.
   */
  function printedGroups(lines, smallest) {
    const heights = lines.flatMap(({ words }) => words).filter(({ confidence }) => confidence >= PRINTED).map(({ bbox }) => bbox.y1 - bbox.y0).sort((a, b) => a - b);
    const common = heights[heights.length >> 1] || 0;
    const isWorthIt = (part) => {
      const height = Math.max(...part.map(({ bbox }) => bbox.y1 - bbox.y0));
      if (part.length === 1 && height > common * 1.35) return false; // Una palabra grande y sola: otro logo
      return height >= smallest && lettersOf(part) >= 5 && part.some(({ text }) => /\p{L}{4}/u.test(text));
    };
    const groups = [];
    for (const { words } of lines) {
      let run = []; // Palabras seguidas, sin un hueco grande
      const close = () => {
        let group = [];
        const parts = [];
        // Las letras enormes son de un logo: su forma importa más que poder editarlas.
        const clear = run.map(({ confidence, text, bbox }) => confidence >= PRINTED && bbox.y1 - bbox.y0 <= common * 2.1 && /[\p{L}\p{N}]/u.test(text));
        run.forEach((word, i) => {
          const isClear = clear[i] || (word.text.length <= 3 && word.confidence >= HANDWRITTEN && clear[i - 1] && clear[i + 1]);
          if (isClear) group.push(word);
          if ((!isClear || i === run.length - 1) && group.length) { parts.push(group); group = []; }
        });
        // Media frase impresa mal leída: se deja entera como estaba.
        const isMixed = run.some(({ confidence, text }) => confidence >= HANDWRITTEN && confidence < PRINTED && /\p{L}{3}/u.test(text));
        if (!isMixed) groups.push(...parts.filter(isWorthIt));
        run = [];
      };
      for (const word of [...words].sort((a, b) => a.bbox.x0 - b.bbox.x0)) {
        const last = run.at(-1)?.bbox;
        if (last && (word.bbox.x0 - last.x1 > common * 1.2 || Math.abs(word.bbox.y1 - last.y1) > common * 0.6)) close();
        run.push(word);
      }
      close();
    }
    return groups;
  }

  /** Cuánta tinta hay en un recuadro, de 0 a 1. No depende de si el escaneo está borroso. */
  function inkAmount(context, x, y, width, height) {
    const { data } = context.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
    const light = Array.from({ length: data.length / 4 }, (_, i) => data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11);
    const order = [...light].sort((a, b) => a - b);
    const paper = order[Math.floor(order.length * 0.8)];
    const ink = order[Math.floor(order.length * 0.02)];
    return light.reduce((sum, value) => sum + Math.max(0, paper - value), 0) / light.length / Math.max(1, paper - ink);
  }

  /** ¿Es negrita? Se escribe el mismo texto normal y grueso, y se mira a cuál se parece más. */
  function looksBold(canvas, text, { x, baseline, width, size }) {
    const height = size * 0.72;
    const probe = document.createElement('canvas');
    probe.width = Math.ceil(width);
    probe.height = Math.ceil(height);
    const context = probe.getContext('2d', { willReadFrequently: true });
    const [regular, heavy] = ['', 'bold '].map((weight) => {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.fillStyle = '#fff';
      context.fillRect(0, 0, probe.width, probe.height);
      context.fillStyle = '#000';
      context.font = `${weight}${size}px Arial, Helvetica, sans-serif`;
      context.scale(width / context.measureText(text).width, 1);
      context.fillText(text, 0, height);
      return inkAmount(context, 0, 0, probe.width, probe.height);
    });
    probe.width = 0;
    return inkAmount(canvas.getContext('2d'), x, baseline - height, width, height) > (regular + heavy) / 2;
  }

  /** Borra solo la tinta de una palabra; el papel y las líneas que la cruzan se quedan. */
  function eraseInk(canvas, { x0, y0, x1, y1 }) {
    const left = Math.max(0, x0 - 3);
    const top = Math.max(0, y0 - 3);
    const width = Math.min(canvas.width, x1 + 3) - left;
    const height = Math.min(canvas.height, y1 + 3) - top;
    if (width < 1 || height < 1) return;
    const context = canvas.getContext('2d');
    const image = context.getImageData(left, top, width, height);
    const { data } = image;
    const light = Array.from({ length: width * height }, (_, i) => data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11);
    const order = [...light.keys()].sort((a, b) => light[a] - light[b]);
    const paper = order[Math.floor(order.length * 0.8)];
    const color = [0, 1, 2].map((n) => data[paper * 4 + n]);
    const isInk = light.map((value) => value < light[paper] * 0.9);
    // Una línea de verdad sigue más allá de la palabra; en medio, una fila llena son sus propios trazos.
    const isRule = Array.from({ length: height }, (_, y) => (y < height * 0.2 || y > height * 0.8) && isInk[y * width] && isInk[(y + 1) * width - 1] && isInk.slice(y * width, (y + 1) * width).filter(Boolean).length > width * 0.9);
    for (let y = 0; y < height; y += 1) {
      if (isRule[y]) continue;
      for (let x = 0; x < width; x += 1) {
        let near = false;
        for (let dy = -2; dy <= 2 && !near; dy += 1) {
          for (let dx = -2; dx <= 2 && !near; dx += 1) {
            if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height && !isRule[y + dy]) near = isInk[(y + dy) * width + x + dx];
          }
        }
        if (near) for (let n = 0; n < 3; n += 1) data[(y * width + x) * 4 + n] = color[n];
      }
    }
    context.putImageData(image, left, top);
  }

  const BACKGROUND_SIDE = 2000; // Píxeles: unos 170 ppp en una hoja

  /** Como guessFamily, pero cada grupo se mide aparte: un formulario mezcla muchos tamaños. */
  function guessFormFamily(groups, isForm = false) {
    const heights = groups.flat().map(({ bbox }) => bbox.y1 - bbox.y0).sort((a, b) => a - b);
    const common = heights[heights.length >> 1];
    const body = groups.map((words) => words.filter(({ bbox }) => Math.abs((bbox.y1 - bbox.y0) / common - 1) < 0.35)); // Sin la letra pequeña ni los títulos
    const spread = (font) => {
      return (isForm ? body : groups).filter((words) => words.length > 2).reduce((total, words) => {
        const pairs = words.map(({ text, bbox, heavy = true }) => {
          measure.font = `${heavy ? 'bold ' : ''}100px ${font}`;
          return [bbox.x1 - bbox.x0, measure.measureText(text).width];
        });
        const ratio = pairs.reduce((sum, [real]) => sum + real, 0) / pairs.reduce((sum, [, natural]) => sum + natural, 0);
        return total + pairs.reduce((sum, [real, natural]) => sum + Math.min(0.2, Math.abs(real / natural / ratio - 1)), 0);
      }, 0);
    };
    // En los formularios manda la letra sin remates: Times solo si está claro.
    const usual = spread('Arial, Helvetica, sans-serif');
    const [best] = [['Times New Roman', '"Times New Roman", Times, serif'], ['Cambria', 'Cambria, "Times New Roman", serif'], ['Calibri', 'Calibri, Arial, sans-serif']]
      .map(([name, font]) => ({ name, value: spread(font) })).sort((a, b) => a.value - b.value);
    return best.value < usual * (isForm ? 0.85 : 0.8) ? best.name : 'Arial';
  }

  /** Una hoja entera como imagen de fondo. */
  async function backgroundOf(canvas, scale, quality = 0.85, longest = BACKGROUND_SIDE) {
    const box = { x: 0, top: 0, right: canvas.width / scale, bottom: canvas.height / scale };
    const ratio = Math.min(1, longest / Math.max(canvas.width, canvas.height));
    const small = document.createElement('canvas');
    small.width = Math.round(canvas.width * ratio);
    small.height = Math.round(canvas.height * ratio);
    const context = small.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(canvas, 0, 0, small.width, small.height);
    const blob = await new Promise((resolve) => small.toBlob(resolve, 'image/jpeg', quality));
    small.width = 0;
    return { type: 'image', floating: true, ...box, blob };
  }

  /** La página como imagen de fondo y, encima, cada texto impreso en su sitio. */
  async function framePage(canvas, lines, scale, isOutlined = false) {
    const groups = printedGroups(lines, 4 * scale); // Más pequeño, suele ser de un sello
    const family = guessFormFamily(groups, true);
    const hasBold = groups.flat().some(({ heavy }) => heavy);
    const usual = lineSizes(groups.map((words) => ({ words }))).sort((a, b) => a - b)[groups.length >> 1] / scale;
    const found = groups.flatMap((words) => {
      const text = words.map((word) => word.text).join(' ');
      const x = words[0].bbox.x0;
      const right = words.at(-1).bbox.x1;
      // La altura engaña si la palabra toca una línea; la anchura pone el límite.
      const size = Math.max(4, Math.round(Math.min(lineSize({ words }), (right - x) / arialWidth(text) * 1.15) / scale * 2) / 2);
      const pixels = size * scale;
      const middleOf = (values) => values.sort((a, b) => a - b)[values.length >> 1];
      // Un recuadro mucho más alto que su letra abarca algo más: no se sabe dónde está el renglón.
      if (middleOf(words.map(({ bbox }) => bbox.y1 - bbox.y0)) > pixels * 1.4) return [];
      const baseline = middleOf(words.map(({ text, bbox }) => bbox.y1 - (/[gjpqyçQ,;]/.test(text) ? (bbox.y1 - bbox.y0) * 0.2 : 0)));
      // Las negritas ya vienen medidas palabra por palabra; en la letra pequeña, el grosor engaña.
      const isHeavy = hasBold ? size < usual * 0.75 && words.some((word) => word.heavy) && looksBold(canvas, text, { x, baseline, width: right - x, size: pixels })
        : looksBold(canvas, text, { x, baseline, width: right - x, size: pixels });
      const runs = [];
      for (const word of words) {
        const bold = hasBold && size >= usual * 0.75 ? Boolean(word.heavy) : isHeavy;
        const last = runs.at(-1);
        if (last?.font.bold === bold) last.text += ` ${word.text}`;
        else {
          if (last) last.text += ' ';
          runs.push({ text: word.text, font: scanFont(family, bold), size });
        }
      }
      // Solo la altura de su renglón, para no llevarse el de arriba ni el de abajo.
      const erase = words.map(({ bbox }) => ({ ...bbox, y0: Math.round(Math.max(bbox.y0, baseline - pixels)), y1: Math.round(Math.min(bbox.y1, baseline + pixels * 0.3)) }));
      return [{ erase, isShort: lettersOf(words) < 12, frame: { type: 'frame', x: x / scale, right: right / scale, baseline: baseline / scale, size, runs } }];
    });
    const sizes = found.map(({ frame }) => frame.size).sort((a, b) => a - b);
    // Una palabra suelta y mucho mayor que el resto es otro logo.
    const kept = found.filter(({ isShort, frame }) => !isShort || frame.size <= sizes[sizes.length >> 1] * 1.4);
    if (isOutlined) {
      for (const { erase, frame } of kept) {
        // Con aire alrededor: en un recuadro ceñido, una letra gruesa ocupa más que el papel.
        const [x0, y0, x1, y1] = [erase[0].x0, Math.min(...erase.map((box) => box.y0)), erase.at(-1).x1, Math.max(...erase.map((box) => box.y1))];
        const air = Math.round((y1 - y0) * 0.25);
        const { ink } = Caja.sampleColors(canvas, x0 - air, y0 - air, x1 - x0 + air * 2, y1 - y0 + air * 2);
        for (const run of frame.runs) run.color = ink;
      }
    }
    for (const box of kept.flatMap(({ erase }) => erase)) eraseInk(canvas, box);
    const frames = kept.map(({ frame }) => frame);
    return [await backgroundOf(canvas, scale), ...frames];
  }

  // --- PDF con diseño: formularios, horarios, calendarios -------------------------

  const DESIGN_SCALE = 3;
  // Casillas, viñetas y demás dibujitos: en otra letra saldrían distintos, así que se quedan en el fondo.
  const SYMBOLS = /[^\p{L}\p{M}\p{N}\p{P}\p{Sc}\p{Zs}+<>=|~^`´¨°ºª®©™×÷±\t]+|[•◦▪●○■□]+/gu;

  /** Parte los trozos de un renglón en texto y símbolos. */
  function splitSymbols(segment) {
    const symbols = [];
    const pieces = segment.pieces.flatMap((piece) => {
      // Si el PDF no dice lo que mide un símbolo, más o menos como una M.
      const { glyphs } = piece.font;
      const widthOf = (text) => textWidth(text.replace(SYMBOLS, (found) => [...found].map((char) => (glyphs?.has(char) ? char : 'M')).join('')), piece.font);
      const scale = (piece.right - piece.x) / (widthOf(piece.text) || 1);
      const xAt = (index) => piece.x + widthOf(piece.text.slice(0, index)) * scale;
      const parts = [];
      let from = 0;
      const add = (start, end, list) => {
        const text = piece.text.slice(start, end);
        if (text.trim()) list.push({ ...piece, text: text.trim(), x: xAt(start + text.search(/\S/)), right: xAt(start + text.trimEnd().length) });
      };
      for (const match of piece.text.matchAll(SYMBOLS)) {
        add(from, match.index, parts);
        from = match.index + match[0].length;
        add(match.index, from, symbols);
      }
      if (!from) return [piece];
      add(from, piece.text.length, parts);
      return parts;
    });
    // Lo que separa una casilla no se junta: «Titulado: ☐ Sí» son dos textos.
    const groups = [];
    for (const piece of pieces) {
      const last = groups.at(-1);
      if (last && !symbols.some(({ x }) => x > last.at(-1).x && x < piece.x)) last.push(piece);
      else groups.push([piece]);
    }
    return { texts: groups.flatMap((group) => splitLine({ pieces: group })), symbols };
  }

  /** Cuánto cambia cada punto de un recuadro (en puntos de la hoja) al quitar las letras. */
  function eachChange(shown, bare, { x, right, top, bottom }, visit) {
    const clamp = (value, max) => Math.max(0, Math.min(max, Math.round(value * DESIGN_SCALE)));
    const [x0, x1, y0, y1] = [clamp(x, shown.width), clamp(right, shown.width), clamp(top, shown.height), clamp(bottom, shown.height)];
    const [one, other] = [shown.data, bare.data];
    for (let row = y0; row < y1; row += 1) {
      for (let i = (row * shown.width + x0) * 4, end = (row * shown.width + x1) * 4; i < end; i += 4) {
        visit(Math.abs(one[i] - other[i]) + Math.abs(one[i + 1] - other[i + 1]) + Math.abs(one[i + 2] - other[i + 2]), i);
      }
    }
  }

  /** Puntos con letra en un recuadro y parte de él con fondo de color. */
  function textInk(shown, bare, box) {
    let [ink, tinted, total] = [0, 0, 0];
    eachChange(shown, bare, box, (change, i) => {
      total += 1;
      if (change > 90) ink += 1;
      if (Math.min(bare.data[i], bare.data[i + 1], bare.data[i + 2]) < 245) tinted += 1;
    });
    return { ink, tinted: tinted / (total || 1) };
  }

  /** Un texto con otro escrito después encima está tapado: es lo que hacen los editores de PDF al corregir. */
  function isCovered({ x, right, baseline, size, pieces }, all) {
    const order = Math.max(...pieces.map((piece) => piece.order));
    const above = all.flatMap((segment) => segment.pieces).filter((piece) => piece.order > order && Math.abs(piece.baseline - baseline) < size * 0.4);
    const covered = above.reduce((sum, piece) => sum + Math.max(0, Math.min(piece.right, right) - Math.max(piece.x, x)), 0);
    return covered > (right - x) * 0.5;
  }

  /** Letras en dos columnas de texto, una junto a otra, que no van a la misma altura. */
  function columnLetters(texts, content, vertical) {
    const wide = texts.filter(({ x, right }) => right - x > content * 0.25);
    // Con una raya en medio son las celdas de una tabla.
    const isSplit = (one, other) => vertical.some(({ position, from, to }) => position > Math.min(one.right, other.right) - 2 && position < Math.max(one.x, other.x) + 2
      && from < one.baseline && to > one.baseline - one.size);
    return wide.filter((one) => wide.some((other) => (other.x > one.right || other.right < one.x)
      && Math.abs(other.baseline - one.baseline) < one.size && !isSplit(one, other))).reduce((sum, segment) => sum + textOf(segment).length, 0);
  }

  /** Parte de la hoja pintada de algo, sin contar el texto ni las fotos. */
  function paintedShare(bare, pictures) {
    const STEP = 12;
    const { data } = bare;
    let count = 0;
    let total = 0;
    for (let y = STEP; y < bare.height; y += STEP) {
      for (let x = STEP; x < bare.width; x += STEP) {
        const i = (y * bare.width + x) * 4;
        total += 1;
        const isPainted = Math.min(data[i], data[i + 1], data[i + 2]) < 235;
        if (isPainted && !pictures.some((box) => x / DESIGN_SCALE > box.x && x / DESIGN_SCALE < box.right && y / DESIGN_SCALE > box.top && y / DESIGN_SCALE < box.bottom)) count += 1;
      }
    }
    return count / total;
  }

  /**
   * Formularios, horarios, calendarios y hojas con recuadros de color: rehacerlos como texto
   * corrido los desarma. Se conservan como se ven, con cada texto editable en su sitio.
   * Devuelve null si la hoja es un documento normal, que se edita mejor con sus párrafos.
   */
  async function designPage(page, { rotation, segments }) {
    const viewport = page.getViewport({ scale: 1, rotation });
    const { images } = await readGraphics(page, viewport);
    const strokes = await readStrokes(page, viewport);
    const parts = segments.map((segment) => {
      const { texts, symbols } = splitSymbols(segment);
      const split = texts.map(splitBlanks);
      return { texts: split.flatMap((item) => item.texts), blanks: split.flatMap((item) => item.blanks), symbols };
    });
    const texts = parts.flatMap((part) => part.texts);
    const blanks = parts.flatMap((part) => part.blanks);
    if (!texts.length) return null;

    const lettersIn = (some) => some.reduce((sum, segment) => sum + textOf(segment).length, 0);
    const all = lettersIn(texts);
    const content = Math.max(...texts.map(({ right }) => right)) - Math.min(...texts.map(({ x }) => x));
    const prose = lettersIn(texts.filter(({ x, right }) => right - x > content * 0.55)) / all;
    const isForm = blanks.length > 4;
    if (!isForm && prose >= 0.5 && columnLetters(texts, content, strokes.vertical) < all * 0.1) return null;

    const scaled = page.getViewport({ scale: DESIGN_SCALE, rotation });
    const shown = await Caja.renderPage(page, scaled);
    const bare = await Caja.renderPage(page, scaled, { hideText: true });
    try {
      const [inked, blank] = [shown, bare].map((canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height));
      const measured = texts.map((segment) => ({
        segment, ...textInk(inked, blank, { x: segment.x, right: segment.right, top: segment.baseline - segment.size * 0.75, bottom: segment.baseline + segment.size * 0.05 }),
      }));
      // El texto invisible de un escaneo, o el que se dibujó como figura, no se puede separar del fondo.
      const visible = measured.filter(({ ink, segment }) => ink > textOf(segment).replace(/\s/g, '').length * 2 && !isCovered(segment, texts));
      if (lettersIn(visible.map(({ segment }) => segment)) < all * 0.6) return null;
      const tinted = lettersIn(visible.filter((item) => item.tinted > 0.6).map(({ segment }) => segment)) / all;
      const isDesigned = strokes.vertical.length > 3 || blanks.length > 2 || strokes.horizontal.length > 5 || tinted > 0.03
        || paintedShare(blank, images) > 0.04;
      if (!isDesigned) return null;

      const context = bare.getContext('2d');
      for (const { x, right, baseline, size } of parts.flatMap((part) => part.symbols)) {
        const box = [x - 0.5, baseline - size * 1.05, right - x + 1, size * 1.35].map((value) => Math.round(value * DESIGN_SCALE));
        context.drawImage(shown, ...box, ...box);
      }
      context.fillStyle = '#222';
      for (const { x, right, baseline, size } of blanks) context.fillRect(x * DESIGN_SCALE, (baseline + size * 0.1) * DESIGN_SCALE, (right - x) * DESIGN_SCALE, Math.max(1, size * 0.055 * DESIGN_SCALE));
      const frames = visible.map(({ segment }) => {
        for (const run of segment.runs) {
          const own = segment.pieces.filter(({ font, size }) => font === run.font && Math.abs(size - run.size) < 0.5);
          const [from, to] = [Math.min(...own.map(({ x }) => x)), Math.max(...own.map(({ right }) => right))];
          run.color = inkColor(inked, blank, { x: from, right: to, top: segment.baseline - segment.size * 0.75, bottom: segment.baseline + segment.size * 0.05 });
        }
        return { type: 'frame', x: segment.x, right: segment.right, baseline: segment.baseline, size: segment.size, runs: segment.runs };
      });
      return [await backgroundOf(bare, DESIGN_SCALE, 0.92, 2600), ...frames];
    } finally {
      Caja.freeCanvases(shown, bare);
    }
  }

  /** Color de las letras: el más repetido entre los puntos donde más cambia la hoja al quitarlas. */
  function inkColor(shown, bare, box) {
    let most = 0;
    eachChange(shown, bare, box, (change) => { if (change > most) most = change; });
    const counts = new Map();
    eachChange(shown, bare, box, (change, i) => {
      if (change < most * 0.85) return;
      const key = (shown.data[i] << 16) | (shown.data[i + 1] << 8) | shown.data[i + 2];
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const [best] = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0]);
    return `#${best.toString(16).padStart(6, '0')}`;
  }

  /** Reconoce el texto de una página escaneada. Devuelve null si no encuentra. */
  async function recognizePage(page, { onProgress, onlyText, asSheet, isOutlined }) {
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(OCR_SCALE, OCR_MAX_SIDE / Math.max(base.width, base.height));
    const drawn = await Caja.renderPage(page, page.getViewport({ scale }));
    let found;
    try {
      found = await Caja.recognizeText(drawn, onProgress);
    } finally {
      if (found?.canvas !== drawn) Caja.freeCanvases(drawn); // Hubo que enderezarla: vale la otra.
    }
    // El sello que ponen las aplicaciones de escanear no es del documento.
    found.lines = found.lines.filter(({ words }) => !/^(Escaneado con|Scanned (with|by)) CamScanner$/i.test(words.map(({ text }) => text).join(' ')));
    const { canvas, confidence } = found;
    const width = canvas.width / scale;
    const height = canvas.height / scale;
    const isIn = (box, x, y) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1;
    const toPoints = (box) => Object.fromEntries(Object.entries(box).map(([key, value]) => [key, value / scale]));
    const isDrawn = (x, y) => found.drawings.some((box) => isIn(box, x, y));
    const horizontal = found.horizontal.filter(({ position, from, to }) => !isDrawn((from + to) / 2, position)).map(toPoints);
    const vertical = found.vertical.filter(({ position, from, to }) => !isDrawn(position, (from + to) / 2)).map(toPoints);

    const middle = ({ bbox }) => [(bbox.x0 + bbox.x1) / 2, (bbox.y0 + bbox.y1) / 2];
    // Un fondo de color lleno de texto no es una foto: el texto manda.
    const pictures = found.pictures.filter((box) => !isDrawn((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2)).filter((box) => found.lines.flatMap(({ words }) => words)
      .filter((word) => word.confidence > 80 && isIn(box, ...middle(word)))
      .reduce((sum, { bbox }) => sum + (bbox.x1 - bbox.x0) * (bbox.y1 - bbox.y0), 0) < (box.x1 - box.x0) * (box.y1 - box.y0) * 0.1);
    const withoutPictures = (lines) => lines
      .map((line) => ({ ...line, words: line.words.filter((word) => !pictures.some((box) => isIn(box, ...middle(word)))) }))
      .filter(({ words }) => words.length);
    // En una hoja de cálculo, el relleno de guiones uniría el concepto con su importe.
    const read = asSheet ? found.lines.map((line) => ({ ...line, words: line.words.filter(({ leader }) => !leader) })) : found.lines;
    const recognized = withoutPictures(read);
    if (recognized.flatMap(({ words }) => words).reduce((sum, { text }) => sum + text.length, 0) < 3) {
      Caja.freeCanvases(canvas);
      return null;
    }

    let lines = toPieces(recognized, scale, { pitch: found.isProse ? found.pitch : 0, isProse: found.isProse });
    if (found.isProse && !asSheet && !findGrids(horizontal, vertical).length) straightenMargin(lines);
    const tables = [];
    const used = new Set();
    for (const grid of findGrids(horizontal, vertical)) {
      addShadeEdges(grid, canvas, scale);
      const { table, rest } = fillGrid(grid, lines);
      if (!table.rows.flat(2).length) continue;
      if (asSheet) refineGrid(grid, table, { horizontal, vertical });
      grid.h.forEach((line) => used.add(line));
      tables.push(table);
      lines = rest;
    }
    const isInTable = ({ position }) => tables.some(({ top, bottom }) => position > top - 4 && position < bottom + 4);
    addBlanks(lines, [...found.faint.map(toPoints), ...horizontal].filter((line) => !used.has(line) && !isInTable(line)), found.isProse);
    const segments = lines.flatMap((pieces) => splitLine({ pieces })).sort((a, b) => a.baseline - b.baseline);

    const toBox = ({ x0, y0, x1, y1, ...rest }) => ({
      x: x0 / scale, top: y0 / scale, right: x1 / scale, bottom: y1 / scale,
      ...(rest.size && { seal: toPoints({ x: rest.x, y: rest.y, size: rest.size, label: rest.label, lift: rest.lift }) }),
      ...(rest.layer && { layer: rest.layer, lift: (rest.lift || 0) / scale }),
    });
    /** Un sello o una firma que se llevó las últimas filas de una tabla: rehecha saldría partida. */
    const splitsTable = () => {
      const rows = toRows(segments).filter(({ cells }) => cells.length > 1);
      return found.drawings.map(toPoints).some((box) => {
        const inBox = found.clear.flatMap(({ words }) => words).filter((word) => word.confidence >= PRINTED && isIn(box, ...middle(word).map((value) => value / scale)));
        const above = rows.filter(({ baseline, size, cells }) => baseline < box.y0 + size * 2 && baseline > box.y0 - size * 25 && cells[0].x < box.x1 && cells.at(-1).right > box.x0);
        return lettersOf(inBox) > 60 && above.length > 3 && above.some(({ baseline, size }) => baseline > box.y0 - size * 4);
      });
    };
    const frames = !onlyText && !found.isProse && (isOutlined || isComplex(recognized.flatMap(({ words }) => words), found, tables, scale, splitsTable())) && await framePage(canvas, withoutPictures(found.clear), scale, isOutlined);
    if (!frames && !onlyText) for (const box of found.drawings) eraseText(canvas, box.erase);
    const elements = await buildElements({
      segments, tables, canvas, scale, width, isScan: true, isProse: found.isProse, isCopy: found.isCopy, asSheet,
      rules: horizontal.filter(({ isBlank }) => !isBlank).map(({ position, from, to }) => ({ x: from, right: to, top: position, bottom: position })),
      pictures: onlyText ? [] : [...pictures, ...found.drawings].map(toBox),
    });
    for (const element of elements) {
      const lift = element.seal?.lift || element.lift || 0;
      element.top -= lift;
      element.bottom -= lift;
    }
    floatPictures(elements);
    canvas.width = 0;
    // Para extraer solo el texto sirve todo lo leído, también lo dudoso.
    if (frames) return { width, height, scanned: false, recognized: true, confidence, isFramed: true, elements: frames, readable: elements };
    return { width, height, scanned: false, recognized: true, confidence, isCopy: found.isCopy, elements };
  }

  /**
   * Devuelve { width, height, scanned, elements }. Cada elemento es un párrafo,
   * una tabla o una imagen, en orden de lectura. Con `recognize`, las páginas
   * escaneadas pasan por el reconocimiento de texto (y llevan `recognized`).
   * Con `onlyText` no se dibuja la página: va mucho más rápido. Con `asSheet` las
   * tablas se ordenan para una hoja de cálculo.
   */
  async function analyzePage(page, { recognize = false, onlyText = false, asSheet = false, onProgress } = {}) {
    const directions = await readDirections(page);
    const origin = recognize ? await looksScanned(page, directions) : 'text';
    if (origin !== 'text') {
      const recognized = await recognizePage(page, { onProgress, onlyText, asSheet, isOutlined: origin === 'outline' });
      if (recognized && (origin !== 'mixed' || readsBetter(recognized, directions))) return recognized;
    }
    if (onlyText || asSheet) return readTextPage(page, directions, asSheet);
    const flow = await analyzeTextPage(page, directions);
    const frames = directions.segments.length && await designPage(page, directions);
    return frames ? { width: flow.width, height: flow.height, scanned: false, isFramed: true, elements: frames, readable: flow.elements } : flow;
  }

  /**
   * 'outline': sin texto ni foto de la hoja: un diseño con las letras convertidas en dibujos.
   * 'scan': sin texto, o con apenas un sello («Escaneado con…») sobre una imagen grande.
   * 'mixed': las imágenes llenan la hoja, pero trae texto. Puede ser un fondo, o un escaneo
   * al que otro programa le puso letras, a veces mal leídas o solo en algunos renglones.
   */
  async function looksScanned(page, { segments, others }) {
    const own = [...segments, ...others].map(textOf).join(' ');
    const letters = own.length;
    const viewport = page.getViewport({ scale: 1 });
    const { images } = await readGraphics(page, viewport);
    const covered = coverage(images, viewport);
    if (!letters || (covered >= 0.5 && letters <= 100)) {
      // Una hoja escaneada es una foto y nada más; un diseño lleva muchos dibujos encima del fondo.
      const { fnArray } = await page.getOperatorList();
      return fnArray.filter((fn) => fn === pdfjsLib.OPS.constructPath).length >= 15 ? 'outline' : 'scan';
    }
    if (covered >= 0.5) return 'mixed';
    // Una hoja con mucho blanco, partida en recortes y con palabras imposibles («Ca5a.tJp»).
    return covered > 0.15 && images.length > 5 && wellFormed(own) < own.replace(/[^\p{L}\p{N}]/gu, '').length * 0.85 ? 'mixed' : 'text';
  }

  /** Parte de la hoja que ocupan las imágenes, sin contar dos veces las encimadas. */
  function coverage(images, { width, height }) {
    const SIDE = 40;
    let count = 0;
    for (let row = 0; row < SIDE; row += 1) {
      for (let column = 0; column < SIDE; column += 1) {
        const [x, y] = [(column + 0.5) / SIDE * width, (row + 0.5) / SIDE * height];
        if (images.some((box) => x > box.x && x < box.right && y > box.top && y < box.bottom)) count += 1;
      }
    }
    return count / SIDE ** 2;
  }

  /** Letras que están en palabras bien formadas: «Casa» o «CASA», pero no «CAs4». */
  function wellFormed(text) {
    return text.split(/\s+/).reduce((sum, word) => {
      const core = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      return sum + (/^(\p{Lu}{2,}|\p{L}\p{Ll}+|\p{L}|[\d.,/:-]+)$/u.test(core) ? core.length : 0);
    }, 0);
  }

  /** ¿Dice más lo leído de la imagen que el texto que ya traía? Solo cuentan las palabras bien formadas. */
  function readsBetter(recognized, { segments, others }) {
    const own = [...segments, ...others].map(textOf).join('\n');
    return wellFormed(pageToText(recognized)) > wellFormed(own) * 1.15;
  }

  /** Como analyzeTextPage, sin imágenes ni colores: no hace falta dibujar nada. */
  async function readTextPage(page, { rotation, segments: main, others }, asSheet) {
    const viewport = page.getViewport({ scale: 1, rotation });
    const { width, height } = viewport;
    if (!main.length) return { width, height, scanned: (await readGraphics(page, viewport)).images.length > 0, elements: [] };
    let segments = main;
    let tables = [];
    if (asSheet) {
      const found = takeDrawnTables(main.map(({ pieces }) => pieces), await readStrokes(page, viewport));
      if (found.tables.length) {
        ({ tables } = found);
        segments = found.rest.flatMap((pieces) => splitLine({ pieces })).sort((a, b) => a.baseline - b.baseline);
      }
    }
    const { rules } = await readGraphics(page, viewport);
    const elements = await buildElements({ segments, tables, rules, pictures: [], width, asSheet });
    const end = elements.at(-1)?.bottom ?? height;
    for (const { runs } of others) elements.push({ type: 'paragraph', top: end, bottom: end, runs });
    return { width, height, scanned: false, elements };
  }

  const COMMON_FONTS = [
    ...['Arial', 'Calibri', 'Verdana', 'Segoe UI', 'Trebuchet MS', 'Corbel'].map((family) => ({ family, generic: 'sans' })),
    ...['Times New Roman', 'Georgia', 'Cambria', 'Garamond', 'Bookman Old Style', 'Century'].map((family) => ({ family, generic: 'serif' })),
  ];

  /** Tinta de cada fila de puntos, como parte del total: dice la forma de la letra aunque no case punto por punto. */
  function inkByRow({ data, width, height }) {
    const light = new Uint8Array(width * height);
    const counts = new Uint32Array(256);
    for (let i = 0; i < light.length; i += 1) {
      light[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
      counts[light[i]] += 1;
    }
    const paper = counts.reduce((best, count, value) => (count > counts[best] ? value : best), 0);
    let most = 1;
    const rows = new Array(height).fill(0);
    for (let i = 0; i < light.length; i += 1) {
      const ink = Math.abs(light[i] - paper);
      if (ink > most) most = ink;
      rows[Math.floor(i / width)] += ink;
    }
    return rows.map((ink) => ink / most / width);
  }

  /**
   * Muchos PDF hechos al imprimir no dicen qué letra llevan. Se escribe el mismo texto con las
   * letras más usadas, normal y en negrita, y se mira a cuál se parece más el dibujo.
   */
  function recognizeFonts(canvas, scale, segments) {
    const samples = new Map(); // Letra -> sus trozos más largos
    for (const piece of segments.flatMap(({ pieces }) => pieces)) {
      if (!piece.font.isNameless || piece.font.generic === 'mono' || piece.text.replace(/[^\p{L}\p{N}]/gu, '').length < 3) continue;
      if (!samples.has(piece.font)) samples.set(piece.font, []);
      samples.get(piece.font).push(piece);
    }
    if (!samples.size) return;
    const probe = document.createElement('canvas');
    const context = probe.getContext('2d', { willReadFrequently: true });
    const installed = COMMON_FONTS.filter(({ family }) => document.fonts.check(`20px "${family}"`));
    const results = [];
    for (const [font, pieces] of samples) {
      const crops = pieces.sort((a, b) => Math.abs(a.text.length - 20) - Math.abs(b.text.length - 20)).slice(0, 2).map(({ text, x, right, baseline, size }) => {
        const [left, top] = [Math.max(0, Math.round(x * scale)), Math.max(0, Math.round((baseline - size * 0.8) * scale))];
        const width = Math.min(canvas.width - left, Math.round((right - x) * scale));
        const height = Math.min(canvas.height - top, Math.round(size * scale));
        if (width < 8 || height < 8) return null;
        const rows = inkByRow(canvas.getContext('2d').getImageData(left, top, width, height));
        return { text, width, height, size: size * scale, base: baseline * scale - top, rows, total: rows.reduce((sum, value) => sum + value, 0) || 1 };
      }).filter(Boolean);
      if (!crops.length) continue;

      const best = { sans: { distance: Infinity }, serif: { distance: Infinity } };
      const options = installed.flatMap((option) => [false, true].flatMap((bold) => [0.94, 1, 1.06].map((zoom) => ({ ...option, bold, zoom, distance: zoom === 1 ? 0 : 0.06 * crops.length }))));
      for (const crop of crops) {
        // Todas las pruebas en un solo lienzo, una debajo de otra: leerlo una vez es mucho más rápido.
        const step = crop.height * 2;
        probe.width = crop.width;
        probe.height = step * options.length;
        context.fillStyle = '#fff';
        context.fillRect(0, 0, probe.width, probe.height);
        context.fillStyle = '#000';
        options.forEach(({ family, bold, zoom }, i) => {
          context.font = `${bold ? 'bold ' : ''}${crop.size * zoom}px "${family}"`;
          context.setTransform(crop.width / context.measureText(crop.text).width, 0, 0, 1, 0, i * step);
          context.fillText(crop.text, 0, crop.base);
        });
        const { data } = context.getImageData(0, 0, probe.width, probe.height);
        options.forEach((option, i) => {
          const rows = inkByRow({ data: data.subarray(i * step * crop.width * 4), width: crop.width, height: crop.height });
          option.distance += rows.reduce((total, value, y) => total + Math.abs(value - crop.rows[y]), 0) / crop.total;
        });
      }
      for (const { zoom, ...option } of options) if (option.distance < best[option.generic].distance) best[option.generic] = option;
      results.push({ font, best, letters: pieces.reduce((sum, { text }) => sum + text.length, 0) });
    }
    probe.width = 0;
    // Un documento rara vez mezcla letras con remates y sin ellos: en la duda, la de la mayoría.
    const lead = results.reduce((sum, { best, letters }) => sum + (best.sans.distance <= best.serif.distance ? letters : -letters), 0) >= 0 ? 'sans' : 'serif';
    for (const { font, best } of results) {
      const other = best[lead === 'sans' ? 'serif' : 'sans'];
      const { distance, ...chosen } = best[lead].distance <= other.distance * 1.4 ? best[lead] : other;
      if (chosen.family) Object.assign(font, chosen);
    }
  }

  async function analyzeTextPage(page, { rotation, segments: main, others }) {
    const viewport = page.getViewport({ scale: 1, rotation });
    const { width, height } = viewport;
    const canvas = await Caja.renderPage(page, page.getViewport({ scale: RENDER_SCALE, rotation }));
    let segments = main;

    if (!segments.length) {
      // Escaneo o página dibujada: se conserva como imagen (vacía si no hay nada).
      const box = { x: 0, top: 0, right: width, bottom: height };
      const { images } = await readGraphics(page, viewport);
      const elements = [{ type: 'image', ...box, blob: await cropImage(canvas, box) }];
      Caja.freeCanvases(canvas);
      return { width, height, scanned: images.length > 0, elements };
    }

    const { images, rules } = await readGraphics(page, viewport);
    // Una imagen que ocupa la página bajo el texto es fondo o un escaneo con OCR.
    const pictures = images.filter((box) => (box.right - box.x) * (box.bottom - box.top) < width * height * 0.8);
    // El recorte ya incluye el texto que hay encima; no debe salir repetido.
    segments = segments.filter((segment) => !pictures.some((box) => inside(segment, box)));

    const ratio = canvas.width / width;
    recognizeFonts(canvas, ratio, main);
    for (const segment of segments) {
      const colors = Caja.sampleColors(canvas, segment.x * ratio, (segment.baseline - segment.size * 0.8) * ratio,
        (segment.right - segment.x) * ratio, segment.size * ratio);
      // Tinta clara sobre fondo oscuro sería invisible en el papel blanco de Word.
      if (colors.isLight) segment.runs.forEach((run) => { run.color = colors.ink; });
    }

    const elements = await buildElements({ segments, rules, pictures, canvas, scale: RENDER_SCALE, width });
    canvas.width = 0;

    // El texto escrito en otra dirección (etiquetas verticales) va al final, en horizontal.
    const end = elements.at(-1)?.bottom ?? height;
    for (const segment of others) {
      elements.push({
        type: 'paragraph', top: end, bottom: end, indent: main[0].x, firstIndent: 0, align: 'left',
        lineHeight: segment.size * 1.2, lines: [{ right: main[0].right }], runs: segment.runs,
      });
    }
    return { width, height, scanned: false, elements };
  }

  /** Párrafos, tablas e imágenes de una página, en orden de lectura. */
  async function buildElements({ segments, tables = [], rules, pictures, canvas, scale, width, isScan = false, isProse = false, isCopy = false, asSheet = false }) {
    const pageBounds = segments.length
      ? { x: Math.min(...segments.map((s) => s.x)), right: Math.max(...segments.map((s) => s.right)) }
      : { x: 0, right: width };
    // Una tabla dibujada corta el texto: lo de arriba y lo de abajo se leen aparte.
    const cuts = tables.map(({ top }) => top).sort((a, b) => a - b);
    const parts = [...cuts, Infinity].map((end, i) => segments.filter(({ baseline }) => baseline < end && baseline >= (cuts[i - 1] ?? -Infinity)));
    const blocks = parts.flatMap((part) => (part.length ? readingBlocks(part) : []));
    const elements = blocks.flatMap((block) => {
      const built = buildBlock(block, rules, pageBounds, isScan, asSheet, isProse && !asSheet, isCopy);
      const left = Math.min(...block.map((segment) => segment.x));
      const isSecondColumn = blocks.length > 1 && block.length > 1 && left > pageBounds.x + (pageBounds.right - pageBounds.x) * 0.3;
      // Las columnas se leen seguidas: la segunda empieza en el mismo margen que la primera.
      if (isSecondColumn) for (const element of built) if (element.type === 'paragraph') element.indent -= left - pageBounds.x;
      return built;
    });

    const insert = (added) => {
      const next = elements.findIndex((element) => element.top >= added.top);
      elements.splice(next === -1 ? elements.length : next, 0, added);
    };
    tables.forEach(insert);
    // La raya de un membrete, justo debajo de su renglón.
    if (isProse) {
      for (const rule of rules.filter(({ x, right }) => right - x > width * 0.15)) {
        const owner = elements.find((element) => element.type === 'paragraph' && element.lines.length === 1 && !element.runs.some(({ font }) => font.underline || font.leader)
          && rule.top > element.bottom && rule.top < element.bottom + element.lines[0].size * 1.1);
        const [line] = owner?.lines || [];
        // Del mismo ancho que el texto, es su subrayado.
        if (owner && rule.top - owner.bottom < line.size * 0.2 && Math.abs(rule.x - line.x) < line.size && Math.abs(rule.right - line.right) < line.size) for (const run of owner.runs) run.font = { ...run.font, underline: true };
        else if (owner) owner.rule = { right: Math.max(rule.right, owner.rule?.right || 0), gap: rule.top - owner.bottom };
      }
    }
    for (const box of pictures) insert({ type: 'image', ...box, blob: await cropImage(canvas, box, scale) });
    return elements;
  }

  function pageToText({ elements, readable = elements }) {
    return readable.map((element) => {
      if (element.type === 'paragraph') return element.runs.map((run) => run.text).join('').trim();
      if (element.type === 'table') {
        return element.rows.map((row) => row.map((cell) => cell.map(textOf).join(' ')).join('\t')).join('\r\n');
      }
      return '';
    }).filter(Boolean).join('\r\n\r\n');
  }

  Object.assign(Caja, { textWidthIn, readSegments, readGraphics, splitBlanks, segmentText: textOf, analyzePage, pageToText });
})(window.Caja);
