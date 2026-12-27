/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramienta «Dividir PDF». */
(function (Caja) {
  'use strict';

  const { tx, h, icon, plural, formatBytes } = Caja;
  const MEGABYTE = 1024 * 1024;

  /** «1-3, 4-8, 9-» -> un grupo de índices por cada parte escrita. Lanza UserError si no se entiende. */
  function parseParts(text, count) {
    const parts = text.split(/[,;\n]|\s+(?:y|e|and)\s+/i).map((part) => part.trim()).filter(Boolean);
    if (!parts.length) throw new Caja.UserError(tx('Escribe qué páginas lleva cada archivo, por ejemplo: 1-3, 4-8, 9-'));
    return parts.map((part) => [...Caja.parsePages(part, count)].sort((a, b) => a - b));
  }

  /** «Página 9», «Páginas 1 a 4» o «Páginas 1, 3, 5-6». `pages`: índices desde 0. */
  function describePages(pages) {
    if (pages.length === 1) return tx`Página ${pages[0] + 1}`;
    const isRun = pages.at(-1) - pages[0] === pages.length - 1;
    return isRun ? tx`Páginas ${pages[0] + 1} a ${pages.at(-1) + 1}` : tx`Páginas ${Caja.formatPages(pages)}`;
  }

  /** Miniaturas de las hojas. Se guardan por archivo: la lista se redibuja con cada tecla. */
  function createSheets(root, isInList) {
    const known = new WeakMap(); // Archivo -> { urls, wanted, busy }

    async function load(file, sheets) {
      sheets.busy = true;
      let source;
      try {
        source = await Caja.pdfThumbs(file)();
        while (sheets.wanted.size && isInList(file)) {
          const [index] = sheets.wanted;
          sheets.wanted.delete(index);
          const canvas = await source.draw(index);
          sheets.urls.set(index, canvas.toDataURL('image/jpeg', 0.75));
          Caja.freeCanvases(canvas);
          for (const image of root().querySelectorAll(`img[data-hoja="${index}"]`)) if (image.file === file) image.src = sheets.urls.get(index);
          await Caja.yieldToUi();
        }
      } catch (error) {
        console.warn('Sin miniaturas:', error);
        sheets.failed = true;
      } finally {
        source?.close();
        sheets.busy = false;
      }
    }

    return (file, index) => {
      if (!known.has(file)) known.set(file, { urls: new Map(), wanted: new Set(), busy: false });
      const sheets = known.get(file);
      const url = sheets.urls.get(index);
      const image = h('img', { alt: '', src: url, draggable: 'false', 'data-hoja': index, class: 'h-16 w-12 rounded-sm border border-line bg-white object-contain' });
      image.file = file;
      if (!url && !sheets.failed) {
        sheets.wanted.add(index);
        if (!sheets.busy) load(file, sheets);
      }
      return image;
    };
  }

  function create() {
    let mode = 'page';
    let every = 2;
    let limit = 10;
    let parts = '';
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
    const field = (hint, ...content) => h('div', { class: 'space-y-1.5 rounded-xl bg-page p-3', hidden: true },
      h('label', { class: 'flex flex-wrap items-center gap-2 text-sm font-medium' }, content), h('p', { class: 'text-sm text-muted text-pretty' }, hint));
    const fields = {
      every: field(tx('El último archivo puede llevar menos páginas.'), tx('Páginas en cada archivo'), everyInput),
      parts: field(tx('Separa cada archivo con una coma. «9-» significa de la 9 hasta el final.'), tx('Páginas de cada archivo'), partsInput),
      size: field(tx('Verás cuántos archivos salen al dividirlo.'), tx('Que cada uno pese como máximo'), limitInput, 'MB'),
    };
    const isReady = () => (mode === 'every' ? Number.isInteger(every) && every > 0 : mode === 'parts' ? Boolean(parts.trim()) : mode !== 'size' || limit >= 0.05);

    const choice = (value, label, detail) => h('label', {
      class: 'flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 transition-colors hover:bg-soft has-checked:border-accent has-checked:bg-soft has-focus-visible:outline-2 has-focus-visible:outline-accent',
    },
      h('input', {
        type: 'radio', name: 'como-dividir', value, checked: value === mode, class: 'mt-0.5 size-4 shrink-0 accent-(--accent) outline-none',
        onchange: () => {
          mode = value;
          for (const [key, element] of Object.entries(fields)) element.hidden = key !== value;
          tool.reset();
          fields[value]?.querySelector('input').select();
        },
      }),
      h('span', { class: 'min-w-0' }, h('span', { class: 'block text-sm font-medium' }, label), h('span', { class: 'block text-sm text-muted text-pretty' }, detail)));

    /** Qué páginas irán en cada archivo: { groups } o { problem }. null si aún no se puede saber. */
    function planFor(pageCount) {
      if (mode === 'size' || !isReady()) return null;
      try {
        const all = Array.from({ length: pageCount }, (_, i) => i);
        const step = mode === 'every' ? every : 1;
        const groups = mode === 'parts' ? parseParts(parts, pageCount) : all.filter((i) => i % step === 0).map((i) => all.slice(i, i + step));
        if (groups.length === 1 && groups[0].length === pageCount) return { problem: tx('Con esa opción queda entero, en un solo archivo.') };
        const used = new Set(groups.flat());
        return { groups, unused: all.filter((i) => !used.has(i)) };
      } catch (error) {
        return { problem: Caja.errorMessage(error, tx('No se entienden esas páginas.')) };
      }
    }

    const SHEETS = 4; // Hojas que se enseñan de cada archivo
    const CARDS = 12; // Archivos que se enseñan antes de «Ver todos»
    const opened = new WeakSet(); // Elementos de la lista con todos sus archivos a la vista
    const sheet = createSheets(() => tool.element, (file) => tool.items.some((item) => item.file === file));

    function renderCard(item, pages, index) {
      const made = item.result?.files[index];
      const shown = pages.length > SHEETS ? pages.slice(0, SHEETS - 1) : pages;
      const name = tx`Archivo ${index + 1}`;
      const body = [
        h('span', { class: 'flex h-20 items-center justify-center gap-1 rounded-lg bg-page px-2' },
          shown.map((page) => sheet(item.file, page)),
          pages.length > shown.length && h('span', { class: 'grid h-16 w-10 place-items-center text-sm text-muted tabular-nums' }, `+${pages.length - shown.length}`)),
        h('span', { class: 'block min-w-0' },
          h('span', { class: 'block text-sm font-medium' }, name),
          h('span', { class: 'block truncate text-sm text-muted tabular-nums' }, describePages(pages)),
          made && h('span', { class: 'block text-sm text-muted tabular-nums' }, formatBytes(made.blob.size))),
      ];
      const first = made && item.result.files.slice(0, index).reduce((sum, { pageCount }) => sum + pageCount, 0);
      return h('li', { class: 'relative min-w-0 rounded-xl border border-line bg-surface' },
        made
          ? h('button', {
            type: 'button', title: made.name, 'aria-label': tx`Ver ${made.name}`, 'data-key': `parte${index}-${item.id}`,
            class: 'grid w-full cursor-pointer gap-2 rounded-xl p-2 text-left hover:bg-soft', onclick: () => tool.showResult(item, first),
          }, body)
          : h('div', { class: 'grid gap-2 p-2' }, body),
        made && h('button', {
          type: 'button', class: `${Caja.styles.ICON_BUTTON} absolute right-1.5 bottom-1.5 bg-surface`, title: tx('Guardar solo este'), 'aria-label': tx`Guardar ${made.name}`,
          'data-key': `guardar${index}-${item.id}`, onclick: () => Caja.saveResults(tool, [made]),
        }, icon('save')));
    }

    /** Debajo de cada PDF: los archivos que saldrán, o los que ya salieron. */
    function renderParts(item) {
      if (item.failure) return null;
      const plan = item.result ? { groups: item.result.files.map(({ pages }) => pages), unused: item.result.unused } : planFor(item.pageCount);
      if (!plan) return null;
      if (plan.problem) return h('p', { class: 'text-sm text-danger text-pretty', role: 'status' }, plan.problem);
      const { groups, unused } = plan;
      const visible = opened.has(item) ? groups : groups.slice(0, CARDS);
      const total = plural(groups.length, tx('archivo'), tx('archivos'));
      return h('div', { class: 'space-y-3' },
        h('p', { class: 'text-sm text-pretty' },
          h('strong', { class: `font-semibold ${item.result ? 'text-accent' : ''}` }, item.result ? tx`Listo: ${total}` : tx`Así quedará: ${total}`),
          item.result && h('span', { class: 'text-muted' }, ` · ${tx('Toca uno para verlo.')}`)),
        h('ol', { class: `grid gap-2 ${groups.every(({ length }) => length === 1) ? 'grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(min(100%,14.5rem),1fr))]'}` }, visible.map((pages, index) => renderCard(item, pages, index))),
        visible.length < groups.length && h('button', {
          type: 'button', class: `${Caja.styles.BUTTON} border border-line px-3 py-1.5 text-sm hover:bg-soft`, 'data-key': `todos-${item.id}`,
          onclick: () => { opened.add(item); tool.render(); },
        }, tx`Ver los ${groups.length} archivos`),
        unused?.length > 0 && h('p', { class: 'text-sm text-muted text-pretty' }, tx`No van en ningún archivo: ${describePages(unused)}`));
    }

    const tool = Caja.createBatchTool({
      kinds: ['pdf'],
      noun: [tx('archivo'), tx('archivos')],
      done: [tx('dividido'), tx('divididos')],
      zipName: tx('pdf-divididos.zip'),
      canCancel: true,
      inspect: Caja.inspectPdf,
      options: h('div', { class: 'space-y-3' },
        h('fieldset', { class: 'min-w-0' },
          h('legend', { class: 'mb-2 text-sm font-medium' }, tx('¿Cómo quieres dividirlo?')),
          h('div', { class: 'grid gap-2 sm:grid-cols-2' },
            choice('page', tx('Una por una'), tx('Un archivo por cada página')),
            choice('every', tx('En grupos iguales'), tx('Por ejemplo, de 4 en 4 páginas')),
            choice('parts', tx('Yo elijo las páginas'), tx('Escribes qué lleva cada archivo')),
            choice('size', tx('Por peso'), tx('Para que quepan en un correo')))),
        Object.values(fields)),
      renderBelow: renderParts,
      action: () => {
        const plans = tool.ready().map(({ pageCount }) => planFor(pageCount));
        const total = plans.reduce((sum, plan) => sum + (plan?.groups?.length || 0), 0);
        const isStuck = plans.length > 0 && plans.every((plan) => plan?.problem);
        return {
          label: total ? tx`Dividir en ${plural(total, tx('archivo'), tx('archivos'))}` : tx('Dividir'), icon: 'split', disabled: !isReady() || isStuck,
          title: isStuck ? tx('Revisa cómo dividirlo') : isReady() ? '' : mode === 'parts' ? tx('Escribe las páginas de cada archivo') : tx('Escribe un número válido'),
        };
      },
      describeDone: (files) => (files.length === 1 ? { title: tx('1 archivo listo'), label: tx('Guardar archivo') } : {
        title: tx`${files.length} archivos listos`, detail: tx('Se guardan juntos en un ZIP.'), label: tx`Guardar los ${files.length}`,
      }),
      async process({ file, pageCount }, report) {
        const plan = planFor(pageCount);
        if (plan?.problem) throw new Caja.UserError(plan.problem);
        const pieces = plan ? await Caja.splitPdf(file, plan.groups, report) : await Caja.splitPdfBySize(file, limit * MEGABYTE, report);
        if (pieces.length === 1 && pieces[0].pages.length === pageCount) throw new Caja.UserError(tx('Ya cabe entero en ese peso: no hace falta dividirlo.'));
        const digits = String(pageCount).length;
        const number = (index) => String(index + 1).padStart(digits, '0');
        const base = Caja.baseName(file.name);
        const files = pieces.map(({ blob, pages }) => {
          const isRun = pages.at(-1) - pages[0] === pages.length - 1;
          const range = isRun ? `${number(pages[0])}-${number(pages.at(-1))}` : Caja.formatPages(pages).replace(/, /g, '_');
          return { blob, pages, pageCount: pages.length, name: pages.length === 1 ? tx`${base}-pagina-${number(pages[0])}.pdf` : tx`${base}-paginas-${range}.pdf` };
        });
        const isHeavy = mode === 'size' && pieces.some(({ blob }) => blob.size > limit * MEGABYTE);
        return { files, unused: plan?.unused, text: isHeavy ? tx('Hay una página que sola ya pasa de ese peso: prueba a comprimirlo antes.') : '' };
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
