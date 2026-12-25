/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Páginas analizadas (ver pdf-layout.js) -> libro de Excel, con los números como números. */
(function (Caja) {
  'use strict';

  const { tx, h } = Caja;
  const HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
  const MAX_CELL = 32000; // Límite de Excel: 32 767 letras
  const PREVIEW_ROWS = 200;
  const MAX_HEADING = 4; // Filas de encabezado que puede repetir una tabla larga

  // Los caracteres de control no se admiten en XML.
  const escape = (text) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // --- Números ---------------------------------------------------------------------

  const CURRENCY = /^(?:MXN|USD|EUR|MX\$|US\$|S\/\.?|[$€£¥])/i;
  const CURRENCY_END = /(?:MXN|USD|EUR|[$€£¥])$/i;

  /** ¿Este documento escribe los decimales con coma? Se decide con todos sus números. */
  function usesCommaDecimals(texts) {
    let votes = 0;
    for (const text of texts) {
      if (/\d\.\d{3},\d+|(?<![\d.])\d+,\d{1,2}(?!\d)/.test(text)) votes += 1;
      if (/\d,\d{3}\.\d+|(?<![\d,])\d+\.\d{1,2}(?![\d.])/.test(text)) votes -= 1;
    }
    return votes > 0;
  }

  /** { value, format } si el texto es una cantidad; null si debe seguir como texto. */
  function parseNumber(original, commaDecimals) {
    let text = original.replace(/[\s\u00a0\u202f]+/g, ' ').trim();
    const isNegative = /^\(.*\)$/.test(text) || /^[-−–]/.test(text) || /^\D{1,4}[-−]\s?\d/.test(text);
    text = text.replace(/^\((.*)\)$/, '$1').replace(/^[-−–+]\s?/, '');
    const prefix = text.match(CURRENCY)?.[0] || '';
    text = text.slice(prefix.length).trim().replace(/^[-−]\s?/, '');
    const isPercent = /%$/.test(text);
    if (isPercent) text = text.slice(0, -1).trim();
    const suffix = !prefix && !isPercent ? text.match(CURRENCY_END)?.[0] || '' : '';
    if (suffix) text = text.slice(0, -suffix.length).trim();
    text = text.replace(/(\d) (?=\d{3}(?:\D|$))/g, '$1'); // «1 234 567»
    if (!/^\d[\d.,]*$/.test(text) || /[.,]$/.test(text)) return null;

    const [point, thousands] = commaDecimals ? [',', '.'] : ['.', ','];
    const separators = text.match(/[.,]/g) || [];
    let decimals = '';
    let whole = text;
    const cut = Math.max(text.lastIndexOf(','), text.lastIndexOf('.'));
    if (separators.length) {
      const last = text[cut];
      const isMixed = new Set(separators).size > 1;
      const isGrouped = /^\d{1,3}([.,]\d{3})+$/.test(text) && !isMixed;
      if (isMixed || (!isGrouped && separators.length === 1) || (isGrouped && separators.length === 1 && last === point)) {
        decimals = text.slice(cut + 1);
        whole = text.slice(0, cut);
      } else if (!isGrouped) return null; // «10.2.1», «12.05.2024»: un apartado o una fecha
      if (whole.match(/[.,]/) && !/^\d{1,3}([.,]\d{3})+$/.test(whole)) return null;
    }
    const digits = whole.replace(/[.,]/g, '');
    // Un código («007»), un teléfono o una tarjeta perderían cifras al volverse números.
    if ((digits.length > 1 && digits.startsWith('0')) || digits.length + decimals.length > 15) return null;
    if (!separators.length && digits.length > 9 && !prefix && !suffix) return null;
    const value = Number(`${digits}.${decimals || 0}`) * (isNegative ? -1 : 1);
    const places = decimals ? `.${'0'.repeat(decimals.length)}` : '';
    if (isPercent) return { value: value / 100, format: `0${places}%` };
    const hasGroups = whole.length !== digits.length || whole.includes(thousands);
    const base = `${hasGroups || prefix || suffix ? '#,##0' : '0'}${places}`;
    const quoted = (sign) => `"${sign}"`;
    return { value, format: `${prefix ? quoted(prefix) : ''}${base}${suffix ? quoted(` ${suffix}`) : ''}` };
  }

  // --- De elementos a filas ------------------------------------------------------------

  const runsText = (runs) => runs.map(({ text }) => text).join('').replace(/\s+/g, ' ').trim();
  const isBold = (runs) => runs.length > 0 && runs.every(({ font, text }) => font.bold || !text.trim());

  function tableRows({ rows, bordered }) {
    return rows.map((row) => row.map((cell) => {
      // Cada renglón de la celda es un segmento; en Excel van en la misma, uno debajo de otro.
      let text = '';
      let previous = null;
      for (const segment of cell) {
        const isSameLine = previous && Math.abs(previous.baseline - segment.baseline) < segment.size * 0.35;
        text += `${previous ? (isSameLine ? ' ' : '\n') : ''}${runsText(segment.runs)}`;
        previous = segment;
      }
      return { text, bold: isBold(cell.flatMap(({ runs }) => runs)), border: bordered, isCell: true };
    })).filter((row) => row.some(({ text }) => text));
  }

  /**
   * [{ name, rows }], con cada fila como lista de { text, bold, border, isCell }.
   * `onlyTables` descarta el texto suelto; `isSingle` lo pone todo en una hoja.
   */
  function toSheets(pages, { onlyTables, isSingle }) {
    const sheets = [];
    let previousTable = null;
    for (const { number, elements, readable = elements } of pages) {
      const rows = [];
      for (const element of readable) {
        if (element.type === 'table') {
          let found = tableRows(element);
          if (!found.length) continue;
          const width = element.columns.length;
          const top = found.slice(0, MAX_HEADING).map((row) => row.map(({ text }) => text).join('|'));
          // La misma tabla sigue en otra página: sin huecos y sin repetir el encabezado.
          const isNext = isSingle && previousTable?.width === width && previousTable.isLast;
          const repeated = isNext ? top.findIndex((text, i) => text !== previousTable.top[i]) : 0;
          // Una primera fila distinta y sin cifras es el encabezado de otra tabla.
          const continues = isNext && (repeated !== 0 || /\d/.test(top[0]));
          if (continues) found = found.slice(repeated < 0 ? top.length : repeated);
          else if (rows.length || (isSingle && sheets[0]?.rows.length)) rows.push([]);
          rows.push(...found);
          previousTable = { width, top: continues ? previousTable.top : top, isLast: true };
        } else if (element.type === 'paragraph' && !onlyTables) {
          const text = runsText(element.runs);
          if (!text) continue;
          // Un número de página suelto no corta la tabla que sigue en la siguiente.
          const isPageNumber = /^\D{0,12}\d{1,4}(\s*(de|of|\/)\s*\d{1,4})?$/i.test(text) && element === readable.at(-1);
          if (isPageNumber && isSingle) continue;
          if (rows.length && rows.at(-1).at(0)?.isCell) rows.push([]);
          rows.push([{ text, bold: isBold(element.runs) }]);
          if (previousTable) previousTable.isLast = false;
        }
      }
      if (isSingle) {
        sheets[0] ??= { name: tx('Contenido'), rows: [] };
        sheets[0].rows.push(...rows);
      } else if (rows.length) sheets.push({ name: tx`Página ${number}`, rows });
    }
    return sheets.filter(({ rows }) => rows.length);
  }

  // --- Libro ---------------------------------------------------------------------------------

  function columnName(index) {
    let text = '';
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) text = String.fromCharCode(65 + (n - 1) % 26) + text;
    return text;
  }

  /** Estilos usados, sin repetir. Cada uno es una combinación de formato, negrita, borde y ajuste. */
  function createStyles() {
    const formats = new Map();
    const styles = new Map([['|||', 0]]);
    return {
      id({ format = '', bold, border, wrap }) {
        if (format && !formats.has(format)) formats.set(format, 164 + formats.size);
        const key = [format, bold ? 1 : '', border ? 1 : '', wrap ? 1 : ''].join('|');
        if (!styles.has(key)) styles.set(key, styles.size);
        return styles.get(key);
      },
      xml() {
        const side = (tag) => `<${tag} style="thin"><color rgb="FFB0B0B0"/></${tag}>`;
        const list = [...styles.keys()].map((key) => {
          const parts = key.split('|');
          const [bold, border, wrap] = parts.slice(-3);
          const format = parts.slice(0, -3).join('|');
          return `<xf numFmtId="${format ? formats.get(format) : 0}" fontId="${bold ? 1 : 0}" fillId="0" borderId="${border ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"${wrap ? ' wrapText="1"' : ''}/></xf>`;
        });
        return `${HEADER}<styleSheet xmlns="${MAIN}">`
          + (formats.size ? `<numFmts count="${formats.size}">${[...formats].map(([format, id]) => `<numFmt numFmtId="${id}" formatCode="${escape(format)}"/>`).join('')}</numFmts>` : '')
          + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
          + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
          + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border></borders>`
          + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
          + `<cellXfs count="${list.length}">${list.join('')}</cellXfs></styleSheet>`;
      },
    };
  }

  function sheetXml({ rows }, styles, commaDecimals) {
    const widths = [];
    const body = rows.map((row, r) => {
      const cells = row.map(({ text, bold, border, isCell }, c) => {
        if (!text && !border) return '';
        const number = isCell ? parseNumber(text, commaDecimals) : null;
        const lines = text.split('\n');
        const longest = Math.max(...lines.map((line) => line.length));
        if (isCell) widths[c] = Math.max(widths[c] || 8, Math.min(48, longest + 2));
        const style = styles.id({ format: number?.format, bold, border, wrap: isCell && (lines.length > 1 || longest > 46) });
        const at = `r="${columnName(c)}${r + 1}" s="${style}"`;
        if (number) return `<c ${at}><v>${number.value}</v></c>`;
        // Como texto fijo: aunque empiece por «=», Excel nunca lo ejecuta.
        return text ? `<c ${at} t="inlineStr"><is><t xml:space="preserve">${escape(text.slice(0, MAX_CELL))}</t></is></c>` : `<c ${at}/>`;
      }).join('');
      return cells && `<row r="${r + 1}">${cells}</row>`;
    }).join('');
    const columns = Array.from(widths, (width = 12, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('');
    return `${HEADER}<worksheet xmlns="${MAIN}">${columns ? `<cols>${columns}</cols>` : ''}<sheetData>${body}</sheetData></worksheet>`;
  }

  const books = new WeakMap(); // Archivo creado -> sus hojas, para la vista previa

  async function createXlsx(sheets) {
    const zip = new JSZip();
    const styles = createStyles();
    const commaDecimals = usesCommaDecimals(sheets.flatMap(({ rows }) => rows.flat().filter(({ isCell }) => isCell).map(({ text }) => text)));
    sheets.forEach((sheet, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sheet, styles, commaDecimals)));
    zip.file('[Content_Types].xml', `${HEADER}<Types xmlns="${PACKAGE}/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '</Types>');
    zip.file('_rels/.rels', `${HEADER}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
    zip.file('xl/workbook.xml', `${HEADER}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets>`
      + sheets.map(({ name }, i) => `<sheet name="${escape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>');
    zip.file('xl/_rels/workbook.xml.rels', `${HEADER}<Relationships xmlns="${PACKAGE}/relationships">`
      + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${RELATIONS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${sheets.length + 1}" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`);
    zip.file('xl/styles.xml', styles.xml());
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    books.set(blob, { sheets, commaDecimals });
    return blob;
  }

  /** Lector para la vista previa: una hoja por «página». */
  function readBook(blob) {
    const { sheets, commaDecimals } = books.get(blob);
    return {
      count: sheets.length,
      note: tx('Aproximada: revisa los datos en Excel.'),
      draw: async (index) => {
        const { rows } = sheets[index];
        const width = Math.max(...rows.map((row) => row.length));
        return {
          info: sheets[index].name,
          element: h('div', { class: 'bg-white p-3 text-left text-[12px] text-neutral-900', tabindex: '0' },
            h('table', { class: 'border-collapse' }, rows.slice(0, PREVIEW_ROWS).map((row) => h('tr', {}, row.length === 1 && !row[0].isCell
              ? h('td', { colspan: width, class: `px-1.5 py-0.5 ${row[0].bold ? 'font-semibold' : ''}` }, row[0].text)
              : Array.from({ length: Math.max(1, row.length) }, (_, i) => h('td', {
                class: `px-1.5 py-0.5 align-top whitespace-pre-line ${row[i] ? 'border border-neutral-300' : 'h-4'} ${row[i]?.bold ? 'font-semibold' : ''} ${row[i] && parseNumber(row[i].text, commaDecimals) ? 'text-right tabular-nums' : ''}`,
              }, row[i]?.text || '')))))),
        };
      },
      close() {},
    };
  }

  Object.assign(Caja, { toSheets, createXlsx, readBook, parseCellNumber: parseNumber });
})(window.Caja);
