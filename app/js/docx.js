/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Escribe documentos de Word. Un .docx es un ZIP con XML: basta con JSZip. */
(function (Caja) {
  'use strict';

  const TWIPS = 20; // Por punto
  const EMU = 12700; // Por punto
  const MAX_PAGE_TWIPS = 31680; // Word no admite páginas de más de 22 pulgadas

  const NAMESPACES = [
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
  ].join(' ');
  const HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  const twips = (points) => Math.round(points * TWIPS);

  function escapeXml(text) {
    return text
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // En las fuentes de símbolos cada signo ocupa el lugar de una letra: con el texto
  // ya leído como Unicode, Word mostraría un cuadro vacío.
  const SYMBOL_FONT = /symbol|wingdings|webdings|dingbats/i;
  const PRIVATE_BULLETS = /[\uf0b7\uf0a7\uf0d8\uf0fc\uf076]/g;

  let marksDoubts = true; // Resaltar lo que se leyó con dudas en un escaneo

  const OFFICE_FONTS = /^(arial|calibri|cambria|times new roman|courier new|georgia|verdana|tahoma|trebuchet ms|segoe ui|bookman old style|century schoolbook|garamond)\b/i;
  const knownFonts = new Map();

  /** La letra del documento si Word la va a tener; si no, una parecida: Word pondría cualquiera. */
  function familyOf({ family, generic }) {
    if (!knownFonts.has(family)) {
      const widthIn = (names) => { ruler.font = `100px ${names}`; return ruler.measureText('El veloz murciélago hindú 0123').width; };
      const name = `"${family.replace(/["\\]/g, '')}"`;
      knownFonts.set(family, OFFICE_FONTS.test(family) || ['serif', 'monospace'].some((other) => widthIn(`${name}, ${other}`) !== widthIn(other)));
    }
    return knownFonts.get(family) ? family : { mono: 'Courier New', serif: 'Times New Roman' }[generic] || 'Arial';
  }

  function runXml({ text: original, font, size, color, stretch, isTab }) {
    const text = original.replace(PRIVATE_BULLETS, '•');
    const family = SYMBOL_FONT.test(font.family) ? 'Arial' : escapeXml(familyOf(font));
    const halfPoints = Math.max(2, Math.round(size * 2));
    return '<w:r><w:rPr>'
      + `<w:rFonts w:ascii="${family}" w:hAnsi="${family}" w:cs="${family}"/>`
      + (font.bold ? '<w:b/>' : '')
      + (font.italic ? '<w:i/>' : '')
      + (color && color !== '#000000' ? `<w:color w:val="${color.slice(1)}"/>` : '')
      + (font.tracking ? `<w:spacing w:val="${twips(font.tracking)}"/>` : '')
      + (stretch ? `<w:w w:val="${stretch}"/>` : '')
      + `<w:sz w:val="${halfPoints}"/><w:szCs w:val="${halfPoints}"/>`
      + (font.needsReview && marksDoubts && !isTab ? '<w:highlight w:val="yellow"/>' : '')
      + (font.underline ? '<w:u w:val="single"/>' : '')
      + `</w:rPr>${isTab ? '<w:tab/>' : text.split('\n').map((part) => (part ? `<w:t xml:space="preserve">${escapeXml(part)}</w:t>` : '')).join('<w:br/>')}</w:r>`;
  }

  const ruler = document.createElement('canvas').getContext('2d');

  /** Un renglón fijo en su sitio de la hoja, estirado o encogido para ocupar lo mismo que el original. */
  function frameXml({ x, right, baseline, size, runs }) {
    const lineHeight = size * 1.2;
    const natural = runs.reduce((sum, { text, font }) => {
      ruler.font = `${font.italic ? 'italic ' : ''}${font.bold ? 'bold ' : ''}100px "${familyOf(font)}"`;
      return sum + ruler.measureText(text).width / 100 * size;
    }, 0);
    const stretch = Math.max(50, Math.min(200, Math.round((right - x) / natural * 100)));
    return '<w:p><w:pPr>'
      + `<w:framePr w:w="${twips((right - x) * 1.03 + 3)}" w:h="${twips(lineHeight)}" w:hRule="exact" w:wrap="around" w:vAnchor="page" w:hAnchor="page" w:x="${Math.max(1, twips(x))}" w:y="${Math.max(1, twips(baseline - lineHeight * 0.8))}"/>`
      + `<w:spacing w:before="0" w:after="0" w:line="${twips(lineHeight)}" w:lineRule="exact"/></w:pPr>`
      + `${runs.map((run) => runXml({ ...run, stretch })).join('')}</w:p>`;
  }

  const isLeader = ({ font, text }) => Boolean(font.leader && text.trim());

  // --- Escaneos de texto corrido: que queden en orden --------------------------
  // La hoja pudo entrar al escáner chueca o corrida. En Word, el texto va derecho, con los
  // mismos márgenes en todas las hojas y cada renglón termina donde terminaba en el papel.

  const medianOf = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];
  const isBodyRun = ({ font }) => !font.leader && Math.abs(font.tracking || 0) <= 0.6;

  /** Palabras de un párrafo, con su ancho sin separación de letras, y cuáles empezaban renglón. */
  function wordsOf({ lines }, size) {
    const words = [];
    const starts = [];
    let isOpen = false; // La última palabra sigue
    for (const { runs } of lines) {
      const joins = isOpen && /\p{Ll}-$/u.test(words.at(-1).text) && /^\p{Ll}/u.test(runs[0].text);
      if (words.length && !joins) { isOpen = false; starts.push(words.length); }
      for (const run of runs.filter((item) => !isLeader(item))) {
        const { family, bold, tracking } = run.font;
        for (const text of run.text.match(/\s+|[^\s-]*-+|[^\s-]+/g) || []) {
          const width = Caja.textWidthIn(family, text, bold) * size + (isBodyRun(run) ? 0 : tracking * text.length);
          const letters = isBodyRun(run) ? text.length : 0;
          if (!text.trim()) {
            if (words.length) Object.assign(words.at(-1), { gap: width, gapLetters: letters });
            isOpen = false;
          } else if (isOpen && !words.at(-1).text.endsWith('-')) {
            const last = words.at(-1);
            Object.assign(last, { text: last.text + text, width: last.width + width, letters: last.letters + letters });
          } else {
            if (isOpen) Object.assign(words.at(-1), { gap: 0, gapLetters: 0 });
            words.push({ text, width, letters, gap: Caja.textWidthIn(family, ' ', bold) * size, gapLetters: 1 });
            isOpen = true;
          }
        }
      }
    }
    return { words, starts: starts.filter((start) => start < words.length) };
  }

  /** Cuántos renglones empezarían en Word con la misma palabra que en el papel. */
  function sameBreaks({ words, starts }, width, tracking) {
    const wanted = new Set(starts);
    let count = 0;
    let x = 0;
    words.forEach((word, i) => {
      const own = word.width + word.letters * tracking;
      if (x && x + own > width) { x = 0; count += wanted.has(i) ? 1 : -1; }
      x += own + word.gap + word.gapLetters * tracking;
    });
    return count;
  }

  /** De las separaciones que mejor respetan los renglones, la más holgada; a igual holgura, la más cercana a `usual`. */
  function bestTracking(texts, width, options, usual) {
    const scores = options.map((tracking) => texts.reduce((sum, text) => sum + sameBreaks(text, width, tracking), 0));
    const top = Math.max(...scores);
    const roomOf = (i) => { let room = 0; while (scores[i - room - 1] === top && scores[i + room + 1] === top) room += 1; return room; };
    const best = options.map((tracking, i) => ({ tracking, i })).filter(({ i }) => scores[i] === top)
      .sort((a, b) => roomOf(b.i) - roomOf(a.i) || Math.abs(a.tracking - usual) - Math.abs(b.tracking - usual))[0];
    return { tracking: best.tracking, score: top };
  }

  const steps = (from, to) => Array.from({ length: Math.round((to - from) * 20) + 1 }, (_, i) => Math.round((from + i / 20) * 100) / 100);

  const MOVES = { x: 'x', right: 'x', indent: 'x', top: 'y', bottom: 'y', baseline: 'y' };

  function moveElement(element, move) {
    const shift = (item) => Object.fromEntries(Object.entries(item).map(([key, value]) => [key, MOVES[key] && Number.isFinite(value) ? value + move[MOVES[key]] : value]));
    if (element.type === 'image') return shift(element);
    return {
      ...shift(element), runs: element.runs.map(shift), lines: element.lines.map((line) => ({ ...shift(line), runs: line.runs.map(shift) })),
      ...(element.rule && { rule: shift(element.rule) }),
    };
  }

  const MIN_MARGIN = 20; // Lo más cerca del borde que se deja un sello
  const MIN_TOP = 28; // Un centímetro
  const BESIDE = 4; // Entre un sello del margen y el texto

  /** Un sello del margen se queda en el margen, reducido si no cabe; así no tapa el texto. */
  function besideText(image, side, { left, right }, pageWidth) {
    const width = image.right - image.x;
    const room = (side === 'left' ? left : pageWidth - right) - BESIDE - MIN_MARGIN;
    const scale = Math.max(0.6, Math.min(1, room / width));
    const x = side === 'left' ? left - BESIDE - width * scale : right + BESIDE;
    return { ...image, x, right: x + width * scale, bottom: image.top + (image.bottom - image.top) * scale };
  }

  /** Pone el texto en el centro de la hoja; el membrete y los sellos lo acompañan. */
  function centerPage({ page, body, left }, width) {
    const column = { left: (page.width - width) / 2, right: (page.width + width) / 2 };
    const middle = ({ x, right }) => (x + right) / 2;
    const sideOf = (image) => (middle(image) < left ? 'left' : middle(image) > left + width ? 'right' : '');
    const start = body[0].top;
    const isHead = (element) => !body.includes(element) && element.top < start;
    const x = column.left - left;
    // Lo que va dentro del membrete, como un escudo, no se sale de la columna.
    const crest = Math.min(...page.elements.filter((element) => element.type === 'image' && isHead(element) && !sideOf(element)).map((image) => image.x + x));
    const extra = Math.max(0, Math.min(left * 0.5, column.left - crest));
    const [top, bottom] = [Math.min(...page.elements.map((element) => element.top)), Math.max(...page.elements.map((element) => element.bottom))];
    const y = Math.max(0, Math.min(MIN_TOP - top, page.height - MIN_TOP - bottom));
    return new Map(page.elements.map((element) => {
      const moved = moveElement(element, { x: x + (isHead(element) ? extra : 0), y });
      const side = element.type === 'image' && sideOf(element);
      return [element, side ? besideText(moved, side, column, page.width) : moved];
    }));
  }

  /** Si casi todo el documento es una copia gastada, lo del margen en las demás hojas también es de la hoja de al lado. */
  function dropNeighbours(pages) {
    const scans = pages.filter(({ recognized, isFramed }) => recognized && !isFramed);
    if (scans.length < 4 || scans.filter(({ isCopy }) => isCopy).length < scans.length * 0.7) return pages;
    return pages.map((page) => {
      if (!scans.includes(page) || page.isCopy) return page;
      const lines = page.elements.filter(({ type }) => type === 'paragraph').flatMap((element) => element.lines).filter(({ x, right }) => right - x > page.width * 0.4);
      if (lines.length < 10) return page;
      const [left, right] = [medianOf(lines.map((line) => line.x)), medianOf(lines.map((line) => line.right))];
      const isOut = (element) => element.type === 'image' && !element.seal && (element.x < left - 8 || element.right > right + 8);
      return { ...page, elements: page.elements.filter((element) => !isOut(element)) };
    });
  }

  function tidyScans(all) {
    const pages = dropNeighbours(all);
    const sheets = pages.map((page, index) => {
      const body = page.isFramed || page.elements.some(({ type }) => type === 'table') ? [] : page.elements.filter(({ isExact }) => isExact);
      const lines = body.flatMap((element) => element.lines);
      if (lines.length < 10) return null;
      const left = medianOf(lines.map(({ x }) => x));
      return { page, index, body, left, width: body[0].right - left, size: lines[0].size, letters: lines.length };
    }).filter(Boolean);
    if (!sheets.length) return pages;
    // Hojas del mismo documento: igual letra, igual ancho e igual distancia entre renglones.
    const main = sheets.reduce((a, b) => (b.letters > a.letters ? b : a));
    const alike = sheets.filter(({ width, size }) => Math.abs(width / main.width - 1) < 0.04 && Math.abs(size - main.size) <= 1);
    const width = medianOf(alike.map((sheet) => sheet.width));
    const { size } = main;
    const lineHeight = medianOf(alike.flatMap(({ body }) => body.map((element) => element.lineHeight)));

    const usual = medianOf(main.body.flatMap(({ runs }) => runs.filter(isBodyRun).map(({ font }) => font.tracking || 0)));
    const texts = new Map(alike.flatMap(({ body }) => body.filter(({ lines, keepsLines }) => lines.length > 1 && !keepsLines).map((element) => [element, wordsOf(element, size)])));
    const common = texts.size ? bestTracking([...texts.values()], width, steps(-0.6, 0.6), usual).tracking : usual;

    const result = [...pages];
    for (const sheet of alike) {
      const { page, index, body } = sheet;
      const places = centerPage(sheet, width);
      const newLeft = (page.width - width) / 2;
      const elements = page.elements.map((element) => {
        const moved = places.get(element);
        if (!body.includes(element)) return moved;
        const text = texts.get(element);
        // Los renglones de un membrete van más juntos que los de la escritura.
        const isHead = page.elements.some(({ seal, bottom }) => seal && element.top < bottom);
        const before = isHead && body[body.indexOf(element) - 1];
        const close = before && element.lines.length === 1 ? element.lines[0].baseline - before.lines.at(-1).baseline : Infinity;
        const own = close > 0 && close < lineHeight * 0.85 ? Math.max(size, close) : lineHeight;
        const score = text && sameBreaks(text, width, common);
        // Un párrafo que no cuadra se ajusta un poco él solo; a la vista no se nota.
        const near = score < text?.starts.length && bestTracking([text], width, steps(common - 0.15, common + 0.15), common);
        const tracking = near && near.score > score ? near.tracking : common;
        const isFlush = Math.abs(moved.indent - newLeft) < size;
        return {
          ...moved, lineHeight: own, right: newLeft + width, ...(isFlush && { indent: newLeft, firstIndent: moved.firstIndent < size * 0.6 ? 0 : moved.firstIndent }),
          runs: moved.runs.map((run) => ({ ...run, size: Math.abs(run.size - element.lines[0].size) < 0.1 ? size : run.size, font: isBodyRun(run) || isLeader(run) ? { ...run.font, tracking } : run.font })),
        };
      });
      result[index] = { ...page, elements, isTidy: true, column: { left: newLeft, right: newLeft + width } };
    }
    return result;
  }

  /** Tabuladores que llenan de guiones («- - - -») los huecos que los llevaban, a cualquier ancho. */
  function tabsXml({ runs, right }, margin) {
    const leaders = runs.filter((run) => isLeader(run) || run.tab);
    if (!leaders.length) return '';
    const last = runs.findLast(({ text }) => text.trim());
    const stops = leaders.map((leader, i) => {
      if (leader.tab) return ['left', leader.x, 'none'];
      const next = leaders[i + 1];
      if (leader === last) return ['right', Math.abs(margin.end - right) < 30 ? margin.end : Math.max(right, leader.right)];
      // Un título entre dos tiras de guiones va centrado entre ellas.
      if (leader === runs[0] && next === last) {
        const center = (leader.right + next.x) / 2;
        const middle = (margin.left + margin.end) / 2;
        return ['center', Math.abs(center - middle) < (margin.end - margin.left) * 0.06 ? middle : center];
      }
      return ['left', leader.right];
    });
    return `<w:tabs>${stops.map(([kind, at, fill = 'hyphen']) => `<w:tab w:val="${kind}" w:leader="${fill}" w:pos="${Math.max(1, twips(at - margin.left))}"/>`).join('')}</w:tabs>`;
  }

  /** El hueco entre dos datos no se resalta en amarillo, solo las palabras. */
  function splitGaps(run) {
    if (!run.font?.needsReview || run.tab || !/ {2,}/.test(run.text)) return [run];
    return run.text.split(/( {2,})/).filter(Boolean).map((text) => ({ ...run, text, ...(!text.trim() && { font: { ...run.font, needsReview: false } }) }));
  }

  function paragraphXml(paragraph, spaceBefore, margin) {
    const { align, runs, lineHeight } = paragraph;
    const usesIndent = align === 'left' || align === 'both';
    const left = usesIndent ? Math.max(0, twips(paragraph.indent - margin.left)) : 0;
    const first = usesIndent ? twips(paragraph.firstIndent) : 0;
    const { rule, isExact } = paragraph;
    // Un renglón de máquina que no cabe por una letra no debe bajar: puede salirse un poco del margen.
    const slack = paragraph.keepsLines || (paragraph.lines.length === 1 && runs.some((run) => run.tab)) ? Math.max(0, (margin.right ?? 40) - 12) : 0;
    // Un texto de varios renglones, centrado o a la derecha se mide con su propio borde, aunque algo suelto llegue más lejos.
    const isOwn = !rule && !slack && paragraph.right && (align !== 'left' || paragraph.lines.length > 1) && paragraph.lines.every((line) => line.right <= paragraph.right + 2);
    const own = isOwn ? Math.max(0, twips(margin.end - paragraph.right)) : 0;
    const start = isOwn && align === 'center' ? Math.max(0, twips(paragraph.left - margin.left)) : left;
    const border = rule ? `<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="${Math.max(1, Math.min(20, Math.round(rule.gap - sizeOf(runs) * DESCENT)))}" w:color="444444"/></w:pBdr>` : '';
    return `<w:p><w:pPr>${border}${tabsXml(paragraph, margin)}`
      + `<w:spacing w:before="${twips(spaceBefore)}" w:after="0" w:line="${twips(lineHeight)}" w:lineRule="${isExact ? 'exact' : 'atLeast'}"/>`
      + `<w:ind w:left="${start}"${rule ? ` w:right="${Math.max(0, twips(margin.end - rule.right))}"` : slack ? ` w:right="${-twips(slack)}"` : own ? ` w:right="${own}"` : ''} w:firstLine="${Math.max(0, first)}"/>`
      + `<w:jc w:val="${align}"/>`
      + `</w:pPr>${runs.flatMap(splitGaps).map((run) => runXml({ ...run, isTab: isLeader(run) || run.tab })).join('')}</w:p>`;
  }

  function tableXml({ rows, columns, bordered }, margin) {
    // Cada columna llega hasta el inicio de la siguiente.
    const widths = columns.map((column, i) => twips((columns[i + 1]?.x ?? column.right + 8) - column.x));
    const sides = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
    const border = sides.map((side) => `<w:${side} w:val="${bordered ? 'single' : 'nil'}" w:sz="4" w:space="0" w:color="999999"/>`).join('');

    const cellXml = (cell, i) => {
      const content = cell.flatMap((segment, n) => (n ? [{ ...segment.runs[0], text: ' ' }, ...segment.runs] : segment.runs));
      return `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/></w:tcPr>`
        + `<w:p><w:pPr><w:spacing w:before="20" w:after="20"/></w:pPr>${content.map(runXml).join('')}</w:p></w:tc>`;
    };
    return '<w:tbl><w:tblPr>'
      + `<w:tblW w:w="${widths.reduce((sum, width) => sum + width, 0)}" w:type="dxa"/>`
      + `<w:tblInd w:w="${Math.max(0, twips(columns[0].x - margin.left))}" w:type="dxa"/>`
      + `<w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/>`
      + '<w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar>'
      + `</w:tblPr><w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>`
      + rows.map((row) => `<w:tr>${row.map(cellXml).join('')}</w:tr>`).join('')
      // Word exige un párrafo entre tablas; se deja casi sin altura.
      + '</w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>';
  }

  const pictureXml = (id, size) => '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'
    + `<pic:nvPicPr><pic:cNvPr id="${id}" name="imagen${id}.jpg"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="img${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
    + '</pic:pic></a:graphicData></a:graphic>';

  /** Imágenes sueltas detrás del texto. Cuelgan de un párrafo mínimo al inicio de la página. */
  function floatingXml(images, addImage, margin) {
    if (!images.length) return '';
    const drawings = images.map((image) => {
      const id = addImage(image.blob);
      const emu = (points) => Math.round(points * EMU);
      const size = `cx="${emu(image.right - image.x)}" cy="${emu(image.bottom - image.top)}"`;
      return '<w:r><w:drawing>'
        + `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>`
        + `<wp:positionH relativeFrom="column"><wp:posOffset>${emu(image.x - margin.left)}</wp:posOffset></wp:positionH>`
        + `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${emu(image.top - margin.top)}</wp:posOffset></wp:positionV>`
        + `<wp:extent ${size}/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="Imagen ${id}"/><wp:cNvGraphicFramePr/>`
        + `${pictureXml(id, size)}</wp:anchor></w:drawing></w:r>`;
    });
    return `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>${drawings.join('')}</w:p>`;
  }

  function imageXml(image, id, margin, page) {
    const available = page.width - margin.left - margin.right;
    const availableHeight = page.height - margin.top - margin.bottom - 4;
    const width = image.right - image.x;
    const height = image.bottom - image.top;
    const scale = Math.min(1, available / width, availableHeight / height);
    const size = `cx="${Math.round(width * scale * EMU)}" cy="${Math.round(height * scale * EMU)}"`;
    const left = Math.min(Math.max(0, image.x - margin.left), available - width * scale);
    return `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="${Math.max(0, twips(left))}"/></w:pPr><w:r><w:drawing>`
      + `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr id="${id}" name="Imagen ${id}"/>`
      + `${pictureXml(id, size)}</wp:inline></w:drawing></w:r></w:p>`;
  }

  /** Márgenes según el contenido, para que cada página de Word calce con la del PDF. */
  function pageMargins({ width, height, elements, column }) {
    const boxes = elements.map((element) => {
      if (element.type === 'table') return { x: element.columns[0].x, right: element.columns.at(-1).right, top: element.top };
      if (element.type === 'image') return element;
      // En un texto corrido manda el margen de la columna, no una mancha que lo pase.
      return { x: element.indent, right: element.isProse ? element.right : Math.max(...element.lines.map((line) => line.right)), top: element.top };
    });
    const clamp = (value, max) => Math.max(0, Math.min(value, max));
    const end = column ? column.right : Math.max(...boxes.map((box) => box.right));
    return {
      end,
      left: column ? column.left : clamp(Math.min(...boxes.map((box) => box.x)), width * 0.3),
      // Un poco de holgura: las fuentes de Word pueden ser algo más anchas.
      right: column ? width - end : clamp(width - end - 4, width * 0.3),
      top: clamp(Math.min(...boxes.map((box) => box.top)), height * 0.3),
      bottom: Math.min(18, height * 0.03),
    };
  }

  function sectionXml(page, margin) {
    const width = Math.min(MAX_PAGE_TWIPS, twips(page.width));
    const height = Math.min(MAX_PAGE_TWIPS, twips(page.height));
    return '<w:sectPr><w:type w:val="nextPage"/>'
      + `<w:pgSz w:w="${width}" w:h="${height}"${width > height ? ' w:orient="landscape"' : ''}/>`
      + `<w:pgMar w:top="${twips(margin.top)}" w:right="${twips(margin.right)}" w:bottom="${twips(margin.bottom)}" w:left="${twips(margin.left)}" w:header="0" w:footer="0" w:gutter="0"/>`
      + '</w:sectPr>';
  }

  /** Las tablas e imágenes no admiten espacio previo: se reserva con un párrafo vacío. */
  const spacerXml = (points) => (points < 2 ? ''
    : `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${twips(points)}" w:lineRule="exact"/></w:pPr></w:p>`);

  const DESCENT = 0.25; // Lo que baja una línea de su base, en fracción del tamaño
  const sizeOf = (runs) => Math.max(0, ...runs.map((run) => run.size));

  /** Lo que ocupará un elemento en Word, sin el espacio previo. */
  function heightInWord(element) {
    if (element.isExact) return element.lines.length * element.lineHeight;
    if (element.type === 'paragraph') return element.lines.length * Math.max(element.lineHeight, sizeOf(element.runs) * 1.2);
    if (element.type === 'image') return element.bottom - element.top;
    // Cada fila: su línea más alta y 1 punto por encima y por debajo.
    return element.rows.reduce((sum, row) => sum + 2 + 1.25 * Math.max(0, ...row.flat().map((segment) => segment.size)), 0);
  }

  /** Si los renglones de una escritura no caben en la hoja, se juntan un poco: dos no pueden irse solos a otra. */
  function fitPage(elements, room) {
    const exact = elements.filter(({ isExact }) => isExact);
    const taken = exact.reduce((sum, element) => sum + heightInWord(element), 0);
    const others = elements.filter((element) => !element.isExact).reduce((sum, element) => sum + heightInWord(element), 0);
    const scale = (room - others) / taken;
    if (!exact.length || scale >= 1 || scale < 0.8) return elements;
    return elements.map((element) => (element.isExact ? { ...element, lineHeight: element.lineHeight * scale } : element));
  }

  /**
   * Al emparejar los renglones, el texto sube o baja un poco: cada imagen suelta se mueve lo mismo que
   * el texto que tiene a su altura. `marks`: [{ y, drift }], de arriba abajo.
   */
  function followText(image, marks) {
    const y = (image.top + image.bottom) / 2;
    const next = marks.findIndex((mark) => mark.y >= y);
    const [before, after] = [marks[next < 0 ? marks.length - 1 : Math.max(0, next - 1)], marks[next < 0 ? marks.length - 1 : next]];
    const part = after.y > before.y ? Math.max(0, Math.min(1, (y - before.y) / (after.y - before.y))) : 0;
    const drift = Math.max(-image.top, before.drift + (after.drift - before.drift) * part);
    return { ...image, top: image.top + drift, bottom: image.bottom + drift };
  }

  const END_XML = '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>';

  function pageXml(page, addImage, isLast) {
    if (page.isFramed) {
      const margin = { left: 0, right: 0, top: 0, bottom: 0 };
      const frames = page.elements.filter(({ type }) => type === 'frame').map(frameXml).join('');
      return endPage(floatingXml(page.elements.filter(({ type }) => type === 'image'), addImage, margin) + frames, sectionXml(page, margin), isLast);
    }
    const floating = page.elements.filter((element) => element.floating);
    const flowing = page.elements.filter((element) => !element.floating);
    const margin = pageMargins({ ...page, elements: flowing });
    const elements = page.isTidy ? fitPage(flowing, page.height - margin.top - margin.bottom - 20) : flowing;
    const maxSpace = floating.length ? page.height : 60; // El texto debe calzar con lo que va suelto
    let cursor = margin.top + (floating.length ? 1 : 0); // Altura a la que Word va colocando lo siguiente
    let previousTop = 0;
    let above = null;
    const marks = [];
    const body = elements.map((element) => {
      if (element.top < previousTop) cursor = element.top; // Empieza otra columna
      previousTop = element.top;
      const height = heightInWord(element);
      const wanted = element.type === 'paragraph' ? element.bottom + sizeOf(element.runs) * DESCENT - height : element.top;
      // Lo último de la hoja (un pie, un número) no debe pasar a una página nueva.
      const room = page.height - margin.bottom - 18 - height - cursor;
      let gap = wanted - cursor;
      // Entre renglones seguidos de una escritura no hay huecos: los que se miden son de la hoja chueca.
      if (page.isTidy && element.isExact && above?.isExact) {
        gap = element.lines[0].baseline - above.bottom - element.lineHeight;
        if (gap < element.lineHeight * 0.6) gap = 0;
      }
      above = element;
      const space = Math.max(0, Math.min(maxSpace, gap, room));
      cursor += space + height;
      if (page.isTidy && element.isExact) {
        const descent = sizeOf(element.runs) * DESCENT;
        marks.push({ y: element.lines[0].baseline, drift: cursor - height + element.lineHeight - descent - element.lines[0].baseline }, { y: element.bottom, drift: cursor - descent - element.bottom });
      }
      if (element.type === 'table') return spacerXml(space) + tableXml(element, margin);
      if (element.type === 'image') return spacerXml(space) + imageXml(element, addImage(element.blob), margin, page);
      return paragraphXml(element, space, margin);
    }).join('');
    const images = marks.length ? floating.map((image) => followText(image, marks)) : floating;
    return endPage(floatingXml(images, addImage, margin) + body, sectionXml(page, margin), isLast, true);
  }

  /** El salto de sección vive en un párrafo mínimo al final de cada página. */
  function endPage(body, section, isLast, isFlow) {
    if (isLast) return body + (isFlow ? '' : END_XML) + section;
    return `${body}<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${section}</w:pPr></w:p>`;
  }

  /** `pages`: resultado de analyzePage por cada página. */
  async function createDocx(pages, { markDoubts = true } = {}) {
    marksDoubts = markDoubts;
    const zip = new JSZip();
    const images = [];
    const addImage = (blob) => images.push(blob);
    const body = tidyScans(pages).map((page, i) => pageXml(page, addImage, i === pages.length - 1)).join('');

    zip.file('[Content_Types].xml', `${HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      + '</Types>');
    zip.file('_rels/.rels', `${HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + '<Relationship Id="doc" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file('word/document.xml', `${HEADER}<w:document ${NAMESPACES}><w:body>${body}</w:body></w:document>`);
    zip.file('word/_rels/document.xml.rels', `${HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + images.map((_, i) => `<Relationship Id="img${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/imagen${i + 1}.jpg"/>`).join('')
      + '</Relationships>');
    images.forEach((blob, i) => zip.file(`word/media/imagen${i + 1}.jpg`, blob));

    return zip.generateAsync({
      type: 'blob', compression: 'DEFLATE',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  }

  Object.assign(Caja, { createDocx });
})(window.Caja);
