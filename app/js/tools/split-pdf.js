/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramienta «Dividir PDF». */
(function (Caja) {
  'use strict';

  const { tx, h, plural, formatBytes } = Caja;
  const MEGABYTE = 1024 * 1024;

  /** «1-3, 4-8, 9-» -> un grupo de índices por cada parte escrita. Lanza UserError si no se entiende. */
  function parseParts(text, count) {
    const parts = text.split(/[,;\n]|\s+(?:y|e|and)\s+/i).map((part) => part.trim()).filter(Boolean);
    if (!parts.length) throw new Caja.UserError(tx('Escribe qué páginas lleva cada archivo, por ejemplo: 1-3, 4-8, 9-'));
    return parts.map((part) => [...Caja.parsePages(part, count)].sort((a, b) => a - b));
  }

  function create() {
    let mode = 'page';
    let every = 2;
    let limit = 10;
    let parts = '';
    const hints = {
      page: tx('Cada página queda en su propio PDF.'),
      every: tx('Corta el documento en grupos del mismo tamaño. El último puede llevar menos páginas.'),
      parts: tx('Separa cada archivo con una coma. «9-» significa de la 9 hasta el final.'),
      size: tx('Pone en cada archivo todas las páginas que quepan. Útil para enviarlo en varios correos.'),
    };
    const hint = h('p', { class: 'text-sm text-muted text-pretty' }, hints[mode]);
    const INPUT = 'rounded-lg border border-line bg-page px-3 py-2 text-base tabular-nums sm:text-sm';
    const everyInput = h('input', {
      type: 'number', min: 1, step: 1, value: every, inputmode: 'numeric', class: `w-24 ${INPUT}`,
      oninput: () => { every = Number(everyInput.value); tool.reset(); },
    });
    const partsInput = h('input', {
      type: 'text', placeholder: tx('Ejemplo: 1-3, 4-8, 9-'), autocomplete: 'off', spellcheck: 'false', class: `w-full max-w-sm ${INPUT}`,
      oninput: () => { parts = partsInput.value; tool.reset(); },
    });
    const limitInput = h('input', {
      type: 'number', min: 0.1, step: 0.5, value: limit, inputmode: 'decimal', class: `w-24 ${INPUT}`,
      oninput: () => { limit = Number(limitInput.value); tool.reset(); },
    });
    const field = (...content) => h('label', { class: 'flex flex-wrap items-center gap-2 text-sm', hidden: true }, content);
    const fields = {
      every: field(tx('Páginas en cada archivo'), everyInput),
      parts: field(tx('Páginas de cada archivo'), partsInput),
      size: field(tx('Que cada uno pese como máximo'), limitInput, 'MB'),
    };
    const isReady = () => (mode === 'every' ? Number.isInteger(every) && every > 0 : mode === 'parts' ? Boolean(parts.trim()) : mode !== 'size' || limit >= 0.05);

    const tool = Caja.createBatchTool({
      kinds: ['pdf'],
      noun: [tx('archivo'), tx('archivos')],
      done: [tx('dividido'), tx('divididos')],
      zipName: tx('pdf-divididos.zip'),
      canCancel: true,
      inspect: Caja.inspectPdf,
      options: h('div', { class: 'space-y-3' },
        Caja.segmented({
          label: tx('Cómo dividirlo'), value: mode,
          options: [
            { value: 'page', label: tx('Cada página') }, { value: 'every', label: tx('Cada varias') },
            { value: 'parts', label: tx('Por partes') }, { value: 'size', label: tx('Por peso') },
          ],
          onChange: (value) => {
            mode = value;
            hint.textContent = hints[value];
            for (const [key, element] of Object.entries(fields)) element.hidden = key !== value;
            tool.reset();
            fields[value]?.querySelector('input').select();
          },
        }), Object.values(fields), hint),
      action: () => ({
        label: tx('Dividir'), icon: 'split', disabled: !isReady(),
        title: isReady() ? '' : mode === 'parts' ? tx('Escribe las páginas de cada archivo') : tx('Escribe un número válido'),
      }),
      async process({ file, pageCount }, report) {
        const all = Array.from({ length: pageCount }, (_, i) => i);
        const step = mode === 'every' ? every : 1;
        const groups = mode === 'size' ? null : mode === 'parts' ? parseParts(parts, pageCount) : all.filter((i) => i % step === 0).map((i) => all.slice(i, i + step));
        const pieces = groups ? await Caja.splitPdf(file, groups, report) : await Caja.splitPdfBySize(file, limit * MEGABYTE, report);
        if (pieces.length === 1 && pieces[0].pages.length === pageCount) {
          throw new Caja.UserError(mode === 'size' ? tx('Ya cabe entero en ese peso: no hace falta dividirlo.') : tx('Con esa opción queda entero, en un solo archivo.'));
        }
        const digits = String(pageCount).length;
        const number = (index) => String(index + 1).padStart(digits, '0');
        const base = Caja.baseName(file.name);
        const files = pieces.map(({ blob, pages }) => {
          const isRun = pages.at(-1) - pages[0] === pages.length - 1;
          const range = isRun ? `${number(pages[0])}-${number(pages.at(-1))}` : Caja.formatPages(pages).replace(/, /g, '_');
          return { blob, name: pages.length === 1 ? tx`${base}-pagina-${number(pages[0])}.pdf` : tx`${base}-paginas-${range}.pdf` };
        });
        const heaviest = Math.max(...pieces.map(({ blob }) => blob.size));
        const summary = `${plural(files.length, tx('archivo'), tx('archivos'))} · ${tx`el mayor pesa ${formatBytes(heaviest)}`}`;
        return { files, text: mode === 'size' && heaviest > limit * MEGABYTE ? tx`${summary}. Hay una página que sola ya pasa de ese peso: prueba a comprimirlo antes.` : summary };
      },
    });
    return tool;
  }

  Caja.parseParts = parseParts;
  Caja.tools.push({
    id: 'dividir-pdf',
    label: tx('Dividir PDF'),
    shortLabel: tx('Dividir'),
    icon: 'split',
    description: tx('Separa un PDF en varios archivos: por páginas, por partes o por peso.'),
    summary: tx('Un archivo en varios'),
    create,
  });
})(window.Caja);
