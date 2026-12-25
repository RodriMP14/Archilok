/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Word -> PDF.
 *
 * 1. docx-preview convierte el documento en HTML dentro de un iframe aislado.
 * 2. Se mide dónde ha colocado el navegador cada palabra, borde e imagen.
 * 3. Se reparten en páginas y se dibujan con pdf-lib como texto real, que se
 *    puede seleccionar y buscar (no como una captura).
 */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { UserError } = Caja;
  const PT = 0.75; // Puntos por píxel CSS
  const PAGE_MARK = '\ue0f1';
  const TOTAL_MARK = '\ue0f2';
  const SAMPLE = 'El veloz murciélago hindú comía feliz cardillo y kiwi 0123456789';
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

  // --- Lectura y preparación del archivo ------------------------------------

  async function openDocx(file) {
    let zip = null;
    try {
      zip = await JSZip.loadAsync(file);
    } catch (error) {
      console.error(error);
    }
    if (!zip?.file('word/document.xml')) {
      throw new UserError(tx('No se pudo leer: no es un documento de Word (.docx) o está dañado.'));
    }
    return zip;
  }

  async function inspectDocx({ file }) {
    await openDocx(file);
    return { detail: '' };
  }

  async function editXml(zip, path, edit) {
    const xml = new DOMParser().parseFromString(await zip.file(path).async('string'), 'application/xml');
    if (xml.querySelector('parsererror')) throw new UserError(tx('El documento de Word está dañado.'));
    edit(xml);
    zip.file(path, new XMLSerializer().serializeToString(xml));
  }

  const all = (node, name) => [...node.getElementsByTagNameNS(W, name)];

  /** docx-preview no salta de página entre secciones: se hace explícito. */
  function prepareBody(xml) {
    // Son las páginas que calculó Word la última vez; aquí se recalculan.
    all(xml, 'lastRenderedPageBreak').forEach((node) => node.remove());
    const sections = all(xml, 'sectPr').filter((node) => node.parentNode.localName !== 'sectPrChange');
    // Una sección sin encabezado o pie propio usa el de la anterior.
    const inherited = new Map();
    for (const section of sections) {
      const own = [...all(section, 'headerReference'), ...all(section, 'footerReference')];
      const keyOf = (node) => `${node.localName}-${node.getAttributeNS(W, 'type')}`;
      const present = new Set(own.map(keyOf));
      const missing = [...inherited].filter(([key]) => !present.has(key)).map(([, node]) => node.cloneNode());
      own.forEach((node) => inherited.set(keyOf(node), node));
      section.prepend(...missing);
    }
    sections.slice(0, -1).forEach((section, i) => {
      const type = all(sections[i + 1], 'type')[0]?.getAttributeNS(W, 'val');
      const paragraph = section.parentNode.parentNode;
      if (type === 'continuous' || paragraph.localName !== 'p') return;
      if (all(paragraph, 'br').some((node) => node.getAttributeNS(W, 'type') === 'page')) return;
      const run = xml.createElementNS(W, 'w:r');
      const pageBreak = xml.createElementNS(W, 'w:br');
      pageBreak.setAttributeNS(W, 'w:type', 'page');
      run.append(pageBreak);
      paragraph.append(run);
    });
  }

  /** «No agregar espacio entre párrafos del mismo estilo», habitual en las listas. */
  function joinSameStyle(body, styles) {
    const byId = new Map(styles ? all(styles, 'style').map((node) => [node.getAttributeNS(W, 'styleId'), node]) : []);
    const flag = (node) => {
      const setting = node && all(node, 'contextualSpacing')[0];
      return setting ? !/^(0|false|off)$/.test(setting.getAttributeNS(W, 'val') || '') : null;
    };
    const fromStyle = (id, depth = 0) => {
      const style = byId.get(id);
      if (!style || depth > 10) return false;
      return flag(style) ?? fromStyle(all(style, 'basedOn')[0]?.getAttributeNS(W, 'val'), depth + 1);
    };
    const styleOf = (paragraph) => all(paragraph, 'pStyle')[0]?.getAttributeNS(W, 'val') || '';
    const isJoined = (paragraph) => flag([...paragraph.children].find((node) => node.localName === 'pPr')) ?? fromStyle(styleOf(paragraph));
    const setSpacing = (paragraph, side) => {
      let properties = [...paragraph.children].find((node) => node.localName === 'pPr');
      if (!properties) paragraph.prepend(properties = body.createElementNS(W, 'w:pPr'));
      let spacing = [...properties.children].find((node) => node.localName === 'spacing');
      if (!spacing) properties.append(spacing = body.createElementNS(W, 'w:spacing'));
      spacing.setAttributeNS(W, `w:${side}`, '0');
    };
    for (const paragraph of all(body, 'p')) {
      const next = paragraph.nextElementSibling;
      if (next?.localName !== 'p' || styleOf(next) !== styleOf(paragraph)) continue;
      if (isJoined(paragraph)) setSpacing(paragraph, 'after');
      if (isJoined(next)) setSpacing(next, 'before');
    }
  }

  /** Cambia los campos «número de página» por marcas que se resuelven al dibujar. */
  function preparePageFields(xml) {
    const markFor = (code) => (/\bNUMPAGES\b/.test(code) ? TOTAL_MARK : /\bPAGE\b/.test(code) ? PAGE_MARK : null);
    const setResult = (texts, mark) => texts.forEach((node, i) => { node.textContent = i ? '' : mark; });

    for (const field of all(xml, 'fldSimple')) {
      const mark = markFor(field.getAttributeNS(W, 'instr') || '');
      if (mark) setResult(all(field, 't'), mark);
    }
    let code = '';
    let texts = null;
    for (const node of xml.getElementsByTagNameNS(W, '*')) {
      if (node.localName === 'fldChar') {
        const type = node.getAttributeNS(W, 'fldCharType');
        if (type === 'begin') [code, texts] = ['', null];
        if (type === 'separate') texts = [];
        if (type === 'end') {
          const mark = markFor(code);
          if (mark && texts) setResult(texts, mark);
          texts = null;
        }
      } else if (node.localName === 'instrText') code += node.textContent;
      else if (node.localName === 't' && texts) texts.push(node);
    }
  }

  async function prepareDocx(file) {
    const zip = await openDocx(file);
    const source = await zip.file('word/document.xml').async('string');
    const stylesXml = await zip.file('word/styles.xml')?.async('string');
    const styles = stylesXml && new DOMParser().parseFromString(stylesXml, 'application/xml');
    await editXml(zip, 'word/document.xml', (xml) => {
      prepareBody(xml);
      markFrames(xml);
      joinSameStyle(xml, styles);
    });
    for (const path of Object.keys(zip.files).filter((name) => /^word\/(header|footer)\d*\.xml$/.test(name))) {
      await editXml(zip, path, preparePageFields);
    }
    return {
      blob: await zip.generateAsync({ type: 'blob' }),
      hasDrawings: /<c:chart\b|<dgm:relIds\b|<wps:wsp\b|<wpg:wgp\b/.test(source),
    };
  }

  // --- Maquetación en HTML ----------------------------------------------------

  /** Muestra el documento en un iframe oculto, a salvo de los estilos de la app. */
  async function withLayout(blob, use) {
    await Caja.loadScript('vendor/docx-preview.min.js');
    const frame = Caja.h('iframe', {
      'aria-hidden': 'true', tabindex: -1, title: 'Maquetación',
      style: 'position:fixed;left:-10000px;top:0;width:2400px;height:1200px;border:0;visibility:hidden',
    });
    document.body.append(frame);
    try {
      const inner = frame.contentDocument;
      inner.body.style.cssText = 'margin:0;background:#fff';
      try {
        await docx.renderAsync(blob, inner.body, inner.head, {
          inWrapper: false, experimental: true, ignoreLastRenderedPageBreak: false, renderComments: false,
          renderAltChunks: false, // Son páginas web incrustadas: podrían traer código.
        });
      } catch (error) {
        console.error(error);
        throw new UserError(tx('No se pudo interpretar este documento de Word.'));
      }
      await Promise.all([...inner.images].map((image) => image.decode().catch(() => {})));
      await inner.fonts.ready;
      releaseFloating(inner);
      writeListMarkers(inner);
      await replaceMissingFonts(inner);
      applyLineSpacing(inner);
      placeFrames(inner);
      // docx-preview coloca las tabulaciones medio segundo después de dibujar.
      await new Promise((resolve) => setTimeout(resolve, 650));
      return await use(inner);
    } finally {
      frame.remove();
    }
  }

  /** docx-preview no conoce los marcos: su sitio viaja en un marcador hasta la maquetación. */
  function markFrames(xml) {
    all(xml, 'framePr').forEach((frame, i) => {
      const read = (name) => frame.getAttributeNS(W, name);
      const paragraph = frame.parentNode.parentNode;
      if (read('hAnchor') !== 'page' || read('vAnchor') !== 'page' || paragraph.localName !== 'p') return;
      const place = ['x', 'y', 'w'].map((name) => Number(read(name)));
      if (!place.every((value) => value > 0)) return;
      const mark = xml.createElementNS(W, 'w:bookmarkStart');
      mark.setAttributeNS(W, 'w:id', String(900000 + i));
      // El último dato: si la letra está estirada o encogida para llenar el marco.
      mark.setAttributeNS(W, 'w:name', `marco-${place.join('-')}-${all(paragraph, 'w').length ? 1 : 0}`);
      frame.parentNode.after(mark);
    });
  }

  function placeFrames(inner) {
    for (const mark of inner.querySelectorAll('[id^="marco-"]')) {
      const paragraph = mark.closest('p');
      const section = mark.closest('section');
      if (!paragraph || !section) continue;
      const [x, y, width, isStretched] = mark.id.split('-').slice(1).map(Number);
      const pixels = (twips) => twips / 15;
      section.style.position = 'relative';
      Object.assign(paragraph.style, { position: 'absolute', left: `${pixels(x)}px`, top: `${pixels(y)}px`, margin: '0' });
      if (!isStretched) {
        paragraph.style.width = `${pixels(width)}px`;
        continue;
      }
      paragraph.style.whiteSpace = 'nowrap';
      const letters = paragraph.textContent.length;
      const spare = (pixels(width) - 4) / 1.03 - paragraph.getBoundingClientRect().width;
      if (letters > 1) paragraph.style.letterSpacing = `${Math.max(-2, Math.min(4, spare / letters))}px`;
    }
  }

  /** Las imágenes sueltas no ocupan sitio en Word; docx-preview les da un renglón a cada una. */
  function releaseFloating(inner) {
    for (const { style } of inner.querySelectorAll('div[style]')) {
      if (style.position !== 'relative' || style.width !== '0px' || style.height !== '0px') continue;
      Object.assign(style, { position: 'absolute', marginLeft: style.left, marginTop: style.top, left: 'auto', top: 'auto' });
    }
  }

  const isSerif = (family) => /times|cambria|georgia|garamond|roman|palatino|book|century|(?<!sans.?)serif/i.test(family);
  const isMono = (family) => /courier|consol|mono/i.test(family);
  const firstFamily = (style) => style.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');

  // Anchura respecto a Arial/Times y altura de línea de las fuentes habituales de Word.
  const WORD_FONTS = {
    aptos: { width: 96, line: 1.22 }, 'aptos display': { width: 94, line: 1.22 },
    calibri: { width: 90.7, line: 1.22 }, 'calibri light': { width: 90.5, line: 1.22 },
    cambria: { width: 106.4, line: 1.17 },
  };

  /** Si falta una fuente, la imita con Arial, Times o Courier ajustadas a su anchura. */
  async function replaceMissingFonts(inner) {
    const view = inner.defaultView;
    const context = inner.createElement('canvas').getContext('2d');
    const widthOf = (font) => { context.font = `100px ${font}`; return context.measureText(SAMPLE).width; };
    const exists = (family) => ['serif', 'monospace'].some((generic) => widthOf(`"${family}", ${generic}`) !== widthOf(generic));
    const families = new Set([...inner.querySelectorAll('span')].map((span) => firstFamily(view.getComputedStyle(span))));
    const missing = [...families].filter((family) => family && !/^(serif|sans-serif|monospace)$/.test(family) && !exists(family));
    const faces = missing.flatMap((family) => {
      const locals = isMono(family) ? ['Courier New', 'Liberation Mono', 'Cousine']
        : isSerif(family) ? ['Times New Roman', 'Liberation Serif', 'Tinos', 'Noto Serif']
          : ['Arial', 'Liberation Sans', 'Arimo', 'Roboto', 'Helvetica'];
      const width = WORD_FONTS[family.toLowerCase()]?.width || 100;
      return [['normal', 'normal', ''], ['bold', 'normal', ' Bold'], ['normal', 'italic', ' Italic'], ['bold', 'italic', ' Bold Italic']]
        .map(([weight, slant, suffix]) => `@font-face{font-family:"${family.replace(/["\\]/g, '')}";font-weight:${weight};font-style:${slant};size-adjust:${width}%;src:${locals.map((name) => `local("${name}${suffix}")`).join(',')}}`);
    });
    if (!faces.length) return;
    inner.head.append(Caja.h('style', {}, faces.join('\n')));
    await Promise.all([...inner.fonts].map((face) => face.load().catch(() => {})));
  }

  /**
   * En Word el interlineado multiplica la altura propia de la letra; en CSS, su
   * tamaño. Se traduce tramo a tramo para que quepan las mismas líneas.
   */
  function applyLineSpacing(inner) {
    const view = inner.defaultView;
    const translate = (style) => {
      const value = style.lineHeight;
      if (!value) return;
      // «Al menos X» llega como calc(100% + Xpx).
      const atLeast = value.match(/([\d.]+)px\)/);
      style.setProperty('--linea', /^[\d.]+$/.test(value) ? value : atLeast ? `min${atLeast[1]}` : 'fija');
    };
    for (const sheet of inner.styleSheets) for (const rule of sheet.cssRules) if (rule.style) translate(rule.style);
    inner.querySelectorAll('[style]').forEach((node) => translate(node.style));

    const natural = new Map();
    const naturalLine = (style) => {
      const family = firstFamily(style);
      if (!natural.has(family)) {
        const probe = Caja.h('span', {}, 'x');
        probe.style.cssText = 'position:absolute;display:inline-block;font-size:100px;line-height:normal';
        probe.style.fontFamily = style.fontFamily;
        inner.body.append(probe);
        natural.set(family, WORD_FONTS[family.toLowerCase()]?.line || probe.offsetHeight / 100);
        probe.remove();
      }
      return natural.get(family);
    };

    const paragraphs = [...inner.querySelectorAll('p')];
    // Un párrafo vacío también ocupa una línea.
    for (const paragraph of paragraphs) {
      if (!paragraph.textContent && !paragraph.querySelector('img,svg')) paragraph.append(Caja.h('span', {}, '\u00a0'));
    }
    const changes = [];
    for (const paragraph of paragraphs) {
      const spacing = view.getComputedStyle(paragraph).getPropertyValue('--linea').trim() || '1';
      if (spacing === 'fija') continue;
      changes.push([paragraph, '0']);
      for (const span of paragraph.querySelectorAll('span')) {
        const style = view.getComputedStyle(span);
        const line = naturalLine(style);
        changes.push([span, spacing.startsWith('min')
          ? `${Math.max(line * parseFloat(style.fontSize), Number(spacing.slice(3)))}px`
          : String(line * Number(spacing))]);
      }
    }
    for (const [node, value] of changes) node.style.lineHeight = value;
  }

  // Viñetas de las fuentes Symbol y Wingdings, que solo existen en Windows.
  const BULLETS = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖', '\uf0a8': '□' };

  function toRoman(number) {
    const table = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let text = '';
    for (const [value, letters] of table) for (; number >= value; number -= value) text += letters;
    return text;
  }

  function toLetters(number) {
    let text = '';
    for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) text = String.fromCharCode(97 + (n - 1) % 26) + text;
    return text;
  }

  function formatCounter(value, style = 'decimal') {
    switch (style.trim()) {
      case 'lower-alpha': return toLetters(value);
      case 'upper-alpha': return toLetters(value).toUpperCase();
      case 'lower-roman': return toRoman(value);
      case 'upper-roman': return toRoman(value).toUpperCase();
      case 'decimal-leading-zero': return String(value).padStart(2, '0');
      default: return String(value);
    }
  }

  /**
   * Viñetas y números son contadores CSS (::before), que no se pueden medir:
   * se calculan aquí y se escriben como texto normal.
   */
  function writeListMarkers(inner) {
    const view = inner.defaultView;
    const counters = new Map();
    const pairs = (value) => [...value.matchAll(/([\w-]+)\s+(-?\d+)/g)].map(([, name, number]) => [name, Number(number)]);
    pairs(view.getComputedStyle(inner.documentElement).counterReset).forEach(([name, value]) => counters.set(name, value));

    const markers = [];
    for (const paragraph of inner.querySelectorAll('p[class*="-num-"]')) {
      const style = view.getComputedStyle(paragraph);
      const before = view.getComputedStyle(paragraph, '::before');
      pairs(style.counterSet).forEach(([name, value]) => counters.set(name, value));
      if (!before.content || before.content === 'none' || before.content === 'normal') continue;
      pairs(before.counterIncrement).forEach(([name, step]) => counters.set(name, (counters.get(name) || 0) + step));

      let text = '';
      for (const [, literal, name, format] of before.content.matchAll(/"((?:\\.|[^"\\])*)"|counter\(([^,)]+)(?:,([^)]+))?\)/g)) {
        text += name
          ? formatCounter(counters.get(name.trim()) || 0, format)
          : literal.replace(/\\([0-9a-f]{1,6}) ?/gi, (_, code) => String.fromCodePoint(parseInt(code, 16))).replace(/\\(.)/g, '$1');
      }
      const isSymbol = /[\ue000-\uf8ff]/.test(text);
      text = text.replace(/[\ue000-\uf8ff]/g, (char) => BULLETS[char] || '•');
      const { fontSize, fontWeight, fontStyle, color } = before;
      // El párrafo no tiene letra propia: el número usa la del texto que acompaña.
      const sibling = paragraph.querySelector('span');
      const inherits = sibling && before.fontFamily === style.fontFamily;
      const fontFamily = isSymbol ? 'Arial' : inherits ? view.getComputedStyle(sibling).fontFamily : before.fontFamily;
      const hanging = Math.max(0, -parseFloat(style.textIndent) || 0);
      markers.push({ paragraph, text: text.trim(), hanging, css: { fontFamily, fontSize, fontWeight, fontStyle, color } });
    }

    inner.head.append(Caja.h('style', {}, '.con-marca::before { content: none !important }'));
    for (const { paragraph, text, hanging, css } of markers) {
      const marker = Caja.h('span', {}, text);
      Object.assign(marker.style, css, {
        display: 'inline-block', textIndent: '0', whiteSpace: 'pre',
        minWidth: `${hanging}px`, marginRight: hanging ? '0' : '0.5em',
      });
      paragraph.classList.add('con-marca');
      paragraph.prepend(marker);
    }
  }

  // --- HTML -> elementos con posición -------------------------------------------

  function parseColor(value) {
    const [red, green, blue, alpha = 1] = (value.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number);
    return { red, green, blue, alpha, isVisible: alpha > 0.05 };
  }

  /** Datos de la fuente en pantalla; `ratio` ajusta la fuente estándar a su anchura. */
  function createFontReader(inner) {
    // Del propio iframe: es donde están las fuentes sustituidas.
    const measure = inner.createElement('canvas').getContext('2d');
    const cache = new Map();
    return (style) => {
      const css = `${style.fontStyle} ${style.fontWeight} 100px ${style.fontFamily}`;
      if (!cache.has(css)) {
        measure.font = css;
        const { width, fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = measure.measureText(SAMPLE);
        const family = style.fontFamily.split(',')[0];
        cache.set(css, {
          css, width,
          ascent: ascent / (ascent + descent),
          font: isMono(family) ? 'mono' : isSerif(family) ? 'serif' : 'sans',
          bold: Number(style.fontWeight) >= 600,
          italic: style.fontStyle !== 'normal',
        });
      }
      return cache.get(css);
    };
  }

  /** Recorre una sección y devuelve lo que hay que dibujar, en orden. */
  function collectItems(section, readFont) {
    const view = section.ownerDocument.defaultView;
    const origin = section.getBoundingClientRect();
    const items = [];
    const place = (rect) => ({
      x: rect.left - origin.left, top: rect.top - origin.top,
      right: rect.right - origin.left, bottom: rect.bottom - origin.top,
    });

    function visit(node, region, decoration) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.data.trim()) addWords(node, region, decoration);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const style = view.getComputedStyle(node);
      if (style.display === 'none') return;
      const box = place(node.getBoundingClientRect());

      if (node.localName === 'img') {
        items.push({ type: 'image', region, solid: true, ...box, node });
        return;
      }
      const background = parseColor(style.backgroundColor);
      if (background.isVisible) items.push({ type: 'box', region, ...box, color: background });
      addBorders(box, style, region);

      // El subrayado no se hereda en CSS, pero sí se dibuja bajo los descendientes.
      const line = style.textDecorationLine;
      const next = {
        underline: decoration.underline || line.includes('underline'),
        strike: decoration.strike || line.includes('line-through'),
      };
      if (/tab-stop/.test(node.className) && line.includes('underline')) {
        const color = parseColor(style.color);
        const y = box.bottom - (box.bottom - box.top) * 0.22;
        items.push({ type: 'line', region, x: box.x, right: box.right, top: y, bottom: y, width: 0.8, color, dotted: style.textDecorationStyle !== 'solid' });
        return;
      }
      node.childNodes.forEach((child) => visit(child, region, next));
    }

    function addBorders(box, style, region) {
      const sides = {
        Top: { ...box, bottom: box.top }, Bottom: { ...box, top: box.bottom },
        Left: { ...box, right: box.x }, Right: { ...box, x: box.right },
      };
      for (const [side, edge] of Object.entries(sides)) {
        const width = parseFloat(style[`border${side}Width`]);
        const kind = style[`border${side}Style`];
        const color = parseColor(style[`border${side}Color`]);
        if (!width || kind === 'none' || kind === 'hidden' || !color.isVisible) continue;
        items.push({ type: 'line', region, ...edge, width, color, dotted: kind === 'dotted' || kind === 'dashed' });
      }
    }

    function addWords(node, region, decoration) {
      const style = view.getComputedStyle(node.parentElement);
      if (style.visibility === 'collapse') return;
      const font = readFont(style);
      const color = parseColor(style.color);
      const paragraph = node.parentElement.closest('p');
      const heading = /_(t.{0,2}tulo|heading|title|titre|berschrift)/i.test(paragraph?.className) ? paragraph : null;
      const range = node.ownerDocument.createRange();
      const add = (start, end) => {
        range.setStart(node, start);
        range.setEnd(node, end);
        const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
        if (!rects.length) return;
        if (rects.length > 1 && end - start > 1) { // Palabra partida entre dos líneas
          for (let i = start; i < end; i += 1) add(i, i + 1);
          return;
        }
        let text = node.data.slice(start, end);
        if (style.textTransform === 'uppercase' || style.fontVariantCaps === 'small-caps') text = text.toUpperCase();
        const box = place(rects[0]);
        items.push({
          type: 'text', region, solid: true, ...box, text, font, color, size: parseFloat(style.fontSize), heading,
          baseline: box.top + (box.bottom - box.top) * font.ascent, ...decoration,
        });
      };
      for (const { index, 0: word } of node.data.matchAll(/\S+/g)) add(index, index + word.length);
    }

    for (const child of section.children) {
      const region = { header: 'header', footer: 'footer' }[child.localName] || 'body';
      visit(child, region, { underline: false, strike: false });
    }
    return items;
  }

  // --- Reparto en páginas --------------------------------------------------------

  /** Busca dónde cortar sin partir ninguna línea de texto ni imagen. */
  function findCut(solids, start, available) {
    let cut = start + available;
    for (let changed = true; changed;) {
      changed = false;
      for (const item of solids) {
        if (item.top < cut - 0.5 && item.bottom > cut + 0.5 && item.top > start + 1) {
          cut = item.top;
          changed = true;
        }
      }
    }
    // Un título no se queda solo al final de la página.
    for (;;) {
      const above = solids.filter((item) => item.top >= start - 0.5 && item.top < cut - 0.5);
      const last = above.reduce((lowest, item) => (item.bottom > (lowest?.bottom ?? 0) ? item : lowest), null);
      if (!last?.heading) return cut;
      const top = Math.min(...above.filter((item) => item.heading === last.heading).map((item) => item.top));
      if (top <= start + 1) return cut;
      cut = top;
    }
  }

  function paginate(section, readFont) {
    const items = collectItems(section, readFont);
    const style = section.ownerDocument.defaultView.getComputedStyle(section);
    const box = section.getBoundingClientRect();
    const width = box.width;
    const height = parseFloat(style.minHeight) || width * Math.SQRT2;
    const article = section.querySelector('article').getBoundingClientRect();
    const footerNode = section.querySelector('footer');
    const footer = footerNode?.getBoundingClientRect();
    // En Word el pie se apoya en su margen inferior, no cuelga del texto.
    const footerGap = footer ? Math.max(0, footer.bottom - Math.max(footer.top, ...[...footerNode.children].map((node) => node.getBoundingClientRect().bottom))) : 0;
    const top = article.top - box.top;
    const reserved = footer ? box.bottom - footer.top : parseFloat(style.paddingBottom);
    const available = Math.max(100, height - top - reserved);

    const body = items.filter((item) => item.region === 'body');
    const solids = body.filter((item) => item.solid);
    const fixed = {
      header: items.filter((item) => item.region === 'header'),
      footer: items.filter((item) => item.region === 'footer'),
      // El pie se mide desde abajo, por si el contenido ha estirado la sección.
      footerShift: height - box.height + footerGap,
    };
    const page = (values) => ({ width, height, top, left: parseFloat(style.paddingLeft), scale: 1, ...fixed, ...values });
    if (!body.length) return [page({ body: [], start: top, end: top, isBlank: true })];

    const end = Math.max(...(solids.length ? solids : body).map((item) => item.bottom));
    const total = end - top;
    if (total > available && total < available * 1.05) {
      // Word lo encajó en una página: se reduce un poco en vez de dejar una línea suelta.
      return [page({ body, start: top, end: Infinity, scale: available / total })];
    }

    const pages = [];
    let start = top;
    while (end - start > 1) {
      const isLast = end - start <= available;
      const cut = isLast ? Infinity : findCut(solids, start, available);
      const from = start;
      pages.push(page({
        start: from, end: cut,
        body: body.filter((item) => (item.solid
          // Las letras grandes pueden asomar por encima de su línea.
          ? (!pages.length || item.top >= from - 0.5) && item.top < cut - 0.5
          : item.bottom >= from - 0.5 && item.top <= cut + 0.5)),
      }));
      if (isLast) break;
      start = cut;
      // El espacio en blanco del corte no pasa a la página siguiente.
      const next = Math.min(...solids.filter((item) => item.top >= cut - 0.5).map((item) => item.top));
      const boxes = body.some((item) => !item.solid && item.top < next && item.bottom > cut + 1);
      if (Number.isFinite(next) && !boxes) start = next;
    }
    return pages;
  }

  // --- Dibujo ------------------------------------------------------------------------

  function createPainter(output) {
    const fonts = new Map();
    const images = new Map();
    let skipped = 0;

    async function getFont(font) {
      const name = Caja.FONTS[font.font].names[(font.bold ? 1 : 0) + (font.italic ? 2 : 0)];
      if (!fonts.has(name)) fonts.set(name, await output.embedFont(PDFLib.StandardFonts[name]));
      return fonts.get(name);
    }

    const toRgb = ({ red, green, blue }) => PDFLib.rgb(red / 255, green / 255, blue / 255);

    async function embedImage(node) {
      if (!images.has(node.src)) images.set(node.src, readImage(node).catch((error) => {
        console.warn('Imagen omitida:', error);
        skipped += 1;
        return null;
      }));
      return images.get(node.src);
    }

    async function readImage(node) {
      const file = new File([await (await fetch(node.src)).blob()], tx('imagen'));
      const kind = await Caja.identify(file, Caja.IMAGE_KINDS).catch(() => null);
      if (kind) return Caja.embedImage(output, { file, kind });
      if (!node.naturalWidth) throw new Error('Formato que el navegador no abre (EMF, WMF…)');
      return output.embedPng(await (await Caja.encode(node, 'png', { width: node.naturalWidth, height: node.naturalHeight })).arrayBuffer());
    }

    /** Emojis, símbolos y otros alfabetos no caben en las fuentes estándar: van como imagen. */
    async function textAsImage(item) {
      const key = `${item.font.css}|${item.size}|${item.text}|${item.color.red},${item.color.green},${item.color.blue}`;
      if (!images.has(key)) {
        const scale = 4;
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil((item.right - item.x) * scale) + 2;
        canvas.height = Math.ceil((item.bottom - item.top) * scale) + 2;
        const context = canvas.getContext('2d');
        context.scale(scale, scale);
        context.font = item.font.css.replace('100px', `${item.size}px`);
        context.fillStyle = `rgb(${item.color.red},${item.color.green},${item.color.blue})`;
        context.fillText(item.text, 0, item.baseline - item.top);
        images.set(key, output.embedPng(canvas.toDataURL('image/png')));
        canvas.width = 0;
      }
      return images.get(key);
    }

    async function drawPage(layout, number, total) {
      const page = output.addPage([layout.width * PT, layout.height * PT]);
      const pageFonts = new Map();
      const flip = (y) => (layout.height - y) * PT;

      async function draw(item, mapX, mapY, scale) {
        const x = mapX(item.x);
        const right = mapX(item.right);
        const top = mapY(item.top);
        const bottom = mapY(item.bottom);
        if (item.type === 'box') {
          page.drawRectangle({ x: x * PT, y: flip(bottom), width: (right - x) * PT, height: (bottom - top) * PT, color: toRgb(item.color), opacity: item.color.alpha });
        } else if (item.type === 'line') {
          const thickness = Math.max(0.25, item.width * PT * scale);
          page.drawLine({
            start: { x: x * PT, y: flip(top) }, end: { x: right * PT, y: flip(bottom) },
            thickness, color: toRgb(item.color), dashArray: item.dotted ? [thickness, thickness * 2.5] : undefined,
          });
        } else if (item.type === 'image') {
          const image = await embedImage(item.node);
          if (image) page.drawImage(image, { x: x * PT, y: flip(bottom), width: (right - x) * PT, height: (bottom - top) * PT });
        } else {
          await drawText(item, x, right, mapY, scale);
        }
      }

      async function drawText(item, x, right, mapY, scale) {
        const isField = item.text.includes(PAGE_MARK) || item.text.includes(TOTAL_MARK);
        const text = item.text.replaceAll(PAGE_MARK, number).replaceAll(TOTAL_MARK, total);
        const font = await getFont(item.font);
        const baseline = mapY(item.baseline);
        let encoded = null;
        try {
          encoded = font.encodeText(`${text} `); // El espacio separa las palabras al copiar.
        } catch {
          const image = await textAsImage({ ...item, text });
          const top = mapY(item.top);
          page.drawImage(image, { x: x * PT, y: flip(mapY(item.bottom)), width: (right - x) * PT, height: (mapY(item.bottom) - top) * PT });
          return;
        }

        if (!pageFonts.has(font)) pageFonts.set(font, page.node.newFontDictionary(font.name, font.ref));
        // Tamaño que iguala la anchura media de la fuente original, y un retoque por palabra.
        const ratio = Math.max(0.8, Math.min(1.15, item.font.width / font.widthOfTextAtSize(SAMPLE, 100)));
        const size = item.size * PT * ratio * scale;
        const natural = font.widthOfTextAtSize(text, size);
        const squeeze = isField || !natural ? 100 : Math.max(70, Math.min(140, (right - x) * PT / natural * 100));
        const { red, green, blue } = item.color;
        page.pushOperators(
          PDFLib.pushGraphicsState(),
          PDFLib.beginText(),
          PDFLib.setFillingRgbColor(red / 255, green / 255, blue / 255),
          PDFLib.setFontAndSize(pageFonts.get(font), size),
          PDFLib.setCharacterSqueeze(squeeze),
          PDFLib.setTextMatrix(1, 0, 0, 1, x * PT, flip(baseline)),
          PDFLib.showText(encoded),
          PDFLib.endText(),
          PDFLib.popGraphicsState(),
        );
        for (const [active, offset] of [[item.underline, 0.12], [item.strike, -0.28]]) {
          if (!active) continue;
          const y = flip(baseline + item.size * offset * scale);
          page.drawLine({ start: { x: x * PT, y }, end: { x: right * PT, y }, thickness: Math.max(0.4, size * 0.055), color: toRgb(item.color) });
        }
      }

      const same = (value) => value;
      for (const item of layout.header) await draw(item, same, same, 1);
      for (const item of layout.footer) await draw(item, same, (y) => y + layout.footerShift, 1);
      const { scale, left, top, start, end } = layout;
      const mapX = (x) => left + (x - left) * scale;
      const mapY = (y) => top + (y - start) * scale;
      for (const item of layout.body) {
        // Fondos y bordes que cruzan el corte se reparten entre las dos páginas.
        const clipped = item.solid ? item : { ...item, top: Math.max(item.top, start), bottom: Math.min(item.bottom, end) };
        if (clipped.bottom >= clipped.top) await draw(clipped, mapX, mapY, scale);
      }
    }

    return { drawPage, skippedImages: () => skipped };
  }

  /** Une subrayados de palabras seguidas para que la línea no se corte en los espacios. */
  function joinDecorations(items) {
    items.forEach((item, i) => {
      const next = items[i + 1];
      if (item.type !== 'text' || next?.type !== 'text' || Math.abs(next.baseline - item.baseline) > 1) return;
      const gap = next.x - item.right;
      if (gap <= 0 || gap > item.size * 2) return;
      for (const kind of ['underline', 'strike']) {
        if (!item[kind] || !next[kind]) continue;
        const y = item.baseline + item.size * (kind === 'underline' ? 0.12 : -0.28);
        items.push({ type: 'line', region: item.region, x: item.right, right: next.x, top: y, bottom: y, width: Math.max(0.5, item.size * 0.055), color: item.color });
      }
    });
    return items;
  }

  /** Devuelve { blob, pages, warnings }. */
  async function docxToPdf(file, report) {
    await report(0.05);
    const { blob, hasDrawings } = await prepareDocx(file);
    return withLayout(blob, async (inner) => {
      const readFont = createFontReader(inner);
      const layouts = [];
      const sections = [...inner.querySelectorAll('section')];
      for (const [i, section] of sections.entries()) {
        await report(0.1 + 0.3 * i / sections.length);
        layouts.push(...paginate(section, readFont));
      }
      // Un salto de página al principio o al final deja una hoja vacía que Word no muestra.
      while (layouts.length > 1 && layouts[0].isBlank) layouts.shift();
      while (layouts.length > 1 && layouts.at(-1).isBlank) layouts.pop();
      layouts.forEach((layout) => joinDecorations(layout.body));

      const output = await PDFLib.PDFDocument.create();
      output.setTitle(Caja.baseName(file.name));
      const painter = createPainter(output);
      for (const [i, layout] of layouts.entries()) {
        await report(0.4 + 0.55 * i / layouts.length, tx`${file.name} · página ${i + 1} de ${layouts.length}`);
        await painter.drawPage(layout, String(i + 1), String(layouts.length));
      }
      const warnings = [];
      if (painter.skippedImages()) warnings.push(Caja.plural(painter.skippedImages(), tx('imagen no compatible omitida'), tx('imágenes no compatibles omitidas')));
      if (hasDrawings) warnings.push(tx('revisa los gráficos, formas o cuadros de texto: pueden faltar'));
      return { blob: new Blob([await output.save()], { type: 'application/pdf' }), pages: layouts.length, warnings };
    });
  }

  Object.assign(Caja, { inspectDocx, docxToPdf });
})(window.Caja);
