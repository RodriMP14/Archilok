/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramienta «Convertir PDF»: a Word, Excel, texto o imágenes. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, formatBytes, plural } = Caja;
  const IMAGE_SCALE = 150 / 72; // 150 ppp
  const LABELS = { docx: 'Word', xlsx: 'Excel', txt: 'texto', jpg: 'JPG', png: 'PNG' };

  /** Recorre las páginas elegidas (`chosen`; null, todas), hasta `lanes` a la vez, y libera el documento al terminar. */
  async function mapPages({ file, pages: chosen }, report, transform, lanes = 1) {
    // Lo escrito encima del PDF (comentarios, campos) también debe convertirse.
    const flat = await Caja.flattenPdf(file).catch(() => file);
    const doc = await Caja.readPdf(flat);
    try {
      const numbers = (chosen || Array.from({ length: doc.numPages }, (_, i) => i)).map((index) => index + 1);
      const results = new Array(numbers.length);
      const advance = new Array(numbers.length).fill(0);
      const total = () => advance.reduce((sum, value) => sum + value, 0) / numbers.length;
      let next = 0;
      let failed = false;
      const lane = async () => {
        while (next < numbers.length && !failed) {
          const position = next;
          const number = numbers[position];
          next += 1;
          try {
            await report(total(), tx`${file.name} · página ${number} de ${doc.numPages}`);
            const page = await doc.getPage(number);
            // Reconocer una página tarda: su avance también se muestra.
            const onProgress = (fraction) => {
              advance[position] = Math.max(advance[position], fraction);
              return report(total(), tx`Reconociendo texto · página ${number} de ${doc.numPages}`);
            };
            results[position] = await transform(page, number, doc.numPages, onProgress);
            advance[position] = 1;
            page.cleanup();
          } catch (error) {
            failed = true;
            throw error;
          }
        }
      };
      // Se espera a todas antes de cerrar el documento, aunque una falle o se cancele.
      const ends = await Promise.allSettled(Array.from({ length: lanes }, lane));
      const failure = ends.find(({ status }) => status === 'rejected');
      if (failure) throw failure.reason;
      return results;
    } finally {
      doc.destroy();
    }
  }

  async function toDocument(item, target, report, { recognize, markDoubts, sheets }) {
    const { file } = item;
    const options = { recognize, onlyText: target !== 'docx', asSheet: target === 'xlsx' };
    const pages = await mapPages(item, report, async (page, number, total, onProgress) => ({ ...await Caja.analyzePage(page, { ...options, onProgress }), number }), recognize ? Caja.MAX_ENGINES : 1);
    const read = pages.filter((page) => page.recognized);
    const readNote = read.length ? ` · ${plural(read.length, tx('página escaneada leída'), tx('páginas escaneadas leídas'))}: ${read.some(({ confidence }) => confidence < 75) ? tx('se lee mal, revisa bien el texto') : tx('revisa el texto')}` : '';
    const scanned = pages.filter((page) => page.scanned).length;
    const name = `${Caja.baseName(file.name)}.${target}`;

    if (target === 'txt') {
      const text = pages.map(Caja.pageToText).filter(Boolean).join('\r\n\r\n');
      if (!text) throw new Caja.UserError(tx('No se encontró texto en este PDF. Si es un escaneo, puede estar demasiado borroso.'));
      // La marca BOM hace que el Bloc de notas reconozca los acentos.
      return { blob: new Blob(['\ufeff', text], { type: 'text/plain' }), name, text: tx`Texto extraído${readNote}` };
    }

    if (target === 'xlsx') {
      let found = Caja.toSheets(pages, sheets);
      const isAllText = sheets.onlyTables && !found.length;
      if (isAllText) found = Caja.toSheets(pages, { ...sheets, onlyTables: false });
      if (!found.length) throw new Caja.UserError(tx('No se encontró texto en este PDF. Si es un escaneo, puede estar demasiado borroso.'));
      const blob = await Caja.createXlsx(found);
      const rows = found.reduce((sum, sheet) => sum + sheet.rows.filter((row) => row.length).length, 0);
      const about = isAllText ? tx('no hay tablas, se pasó todo el texto') : plural(rows, tx('fila'), tx('filas'));
      return { blob, name, text: `Excel · ${about}${readNote}` };
    }

    const blob = await Caja.createDocx(pages, { markDoubts });
    const note = scanned ? tx` · ${plural(scanned, tx('página escaneada queda'), tx('páginas escaneadas quedan'))} como imagen` : '';
    return { blob, name, text: `Word · ${formatBytes(blob.size)}${readNote}${note}` };
  }

  async function toImages(item, target, report) {
    const base = Caja.baseName(item.file.name);
    const files = await mapPages(item, report, async (page, number, total) => {
      const canvas = await Caja.renderPage(page, page.getViewport({ scale: IMAGE_SCALE }));
      const blob = await Caja.encode(canvas, target, { quality: 0.92 });
      canvas.width = 0;
      const suffix = String(number).padStart(String(total).length, '0');
      return { blob, name: `${base}-${suffix}.${target}` };
    });
    const size = files.reduce((sum, { blob }) => sum + blob.size, 0);
    return { files, text: `${plural(files.length, tx('imagen'), tx('imágenes'))} ${LABELS[target]} · ${formatBytes(size)}` };
  }

  function create() {
    let target = 'docx';
    const hints = {
      docx: tx('Recupera texto, tablas e imágenes para editarlos. Los diseños complejos pueden necesitar retoques.'),
      xlsx: tx('Pasa las tablas a una hoja de cálculo, con los números listos para sumar.'),
      txt: tx('Solo el texto, sin formato. También lee páginas escaneadas; tarda unos segundos por página.'),
      jpg: tx('Una imagen por página, a 150 ppp.'),
      png: tx('Una imagen por página, a 150 ppp y sin pérdida.'),
    };
    let recognize = true;
    let markDoubts = true;
    const doubtChoice = Caja.segmented({
      label: tx('Marcar en amarillo las palabras dudosas'), value: 'yes',
      options: [{ value: 'yes', label: tx('Sí') }, { value: 'no', label: tx('No') }],
      onChange: (value) => { markDoubts = value === 'yes'; tool.reset(); },
    });
    const scanChoice = h('div', { class: 'space-y-2' },
      Caja.segmented({
        label: tx('Páginas escaneadas'), value: 'text',
        options: [
          { value: 'text', label: tx('Leer el texto') },
          { value: 'image', label: tx('Dejar como imagen') },
        ],
        onChange: (value) => { recognize = value === 'text'; doubtChoice.hidden = !recognize; tool.reset(); },
      }),
      h('p', { class: 'text-sm text-muted' }, tx('Reconoce español e inglés impresos, no letra manuscrita. Tarda unos segundos por página.')),
      doubtChoice);
    const sheets = { onlyTables: true, isSingle: true };
    const sheetChoice = h('div', { class: 'flex flex-wrap gap-x-6 gap-y-3', hidden: true },
      Caja.segmented({
        label: tx('Qué pasar'), value: 'tables',
        options: [{ value: 'tables', label: tx('Solo las tablas') }, { value: 'all', label: tx('Todo el contenido') }],
        onChange: (value) => { sheets.onlyTables = value === 'tables'; tool.reset(); },
      }),
      Caja.segmented({
        label: tx('Hojas'), value: 'single',
        options: [{ value: 'single', label: tx('Todo en una') }, { value: 'pages', label: tx('Una por página') }],
        onChange: (value) => { sheets.isSingle = value === 'single'; tool.reset(); },
      }));
    const hint = h('p', { class: 'text-sm text-muted' }, hints[target]);

    const tool = Caja.createBatchTool({
      kinds: ['pdf'],
      noun: [tx('archivo'), tx('archivos')],
      done: [tx('listo'), tx('listos')],
      zipName: 'pdf-convertidos.zip',
      canCancel: true,
      inspect: Caja.inspectPdf,
      pagePicker: { title: (name) => tx`Páginas de «${name}»`, hint: tx('Toca una página para ponerla o quitarla, o escribe los números. Solo se convertirán las elegidas.') },
      options: h('div', { class: 'space-y-3' },
        Caja.segmented({
          label: tx('Convertir a'), value: target,
          options: [
            { value: 'docx', label: 'Word' },
            { value: 'xlsx', label: 'Excel' },
            { value: 'txt', label: tx('Texto') },
            { value: 'jpg', label: 'JPG' },
            { value: 'png', label: 'PNG' },
          ],
          onChange: (value) => { target = value; hint.textContent = hints[value]; scanChoice.hidden = value !== 'docx'; sheetChoice.hidden = value !== 'xlsx'; tool.reset(); },
        }),
        hint, scanChoice, sheetChoice),
      action: () => ({ label: tx`Convertir a ${LABELS[target]}`, icon: 'convert' }),
      process: (item, report) => (['docx', 'xlsx', 'txt'].includes(target)
        ? toDocument(item, target, report, { recognize: target !== 'docx' || recognize, markDoubts, sheets })
        : toImages(item, target, report)),
    });
    return tool;
  }

  Caja.tools.push({
    id: 'convertir-pdf',
    label: tx('PDF a Word, Excel y más'),
    navLabel: tx('PDF a Word o Excel'),
    shortLabel: tx('PDF a Word'),
    icon: 'word',
    description: tx('Pasa tus PDF a Word editable, Excel, texto o imágenes. También lee los escaneados.'),
    summary: tx('Incluso desde escaneos'),
    create,
  });
})(window.Caja);
