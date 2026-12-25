/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Elegir páginas: a mano sobre las miniaturas o escribiéndolas («1-3, 5, 8-»). */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, icon, plural, styles } = Caja;

  // --- Páginas escritas ------------------------------------------------------------

  /**
   * «1-3, 5, 8-» -> Set de índices (desde 0). Admite «8-» (hasta el final), «-4»
   * (desde el principio), «2 a 5» y números separados por espacios.
   * Lanza UserError si algo no se entiende o esa página no existe.
   */
  function parsePages(text, count) {
    const chosen = new Set();
    const clean = text.toLowerCase()
      .replace(/\s*(?:[-–—]|\b(?:a|al|hasta|to)\b)\s*/g, '-').replace(/\s+(?:y|e|and)\s+/g, ',');
    for (const part of clean.split(/[,;\s]+/).filter(Boolean)) {
      const [, start, dash, end] = part.match(/^(\d*)(-?)(\d*)$/) || [];
      if (!start && !end) throw new Caja.UserError(tx`No se entiende «${part}». Escribe, por ejemplo: 1-3, 5, 8-`);
      let from = start ? Number(start) : 1;
      let to = end ? Number(end) : dash ? Math.max(count, from) : from;
      if (from > to) [from, to] = [to, from];
      if (from < 1) throw new Caja.UserError(tx('Las páginas empiezan en la 1.'));
      if (from > count) throw new Caja.UserError(tx`No hay página ${from}: el documento tiene ${count}.`);
      for (let number = from; number <= Math.min(to, count); number += 1) chosen.add(number - 1);
    }
    return chosen;
  }

  /** Índices ordenados -> «1-3, 5». */
  function formatPages(indexes) {
    const runs = [];
    for (const index of indexes) {
      const last = runs.at(-1);
      if (last && index === last[1] + 1) last[1] = index;
      else runs.push([index, index]);
    }
    return runs.map(([from, to]) => (from === to ? `${from + 1}` : `${from + 1}-${to + 1}`)).join(', ');
  }

  const range = (count) => Array.from({ length: count }, (_, i) => i);

  /**
   * Lleva una elección a un documento con otro número de páginas: las que no
   * existían siguen a la última. Así «todas menos la 1» vale para cualquiera.
   * null si ahí no quedaría ninguna, o quedan todas.
   */
  function adaptPages(pages, from, to) {
    if (!pages) return null;
    const chosen = new Set(pages);
    const result = range(to).filter((i) => chosen.has(Math.min(i, from - 1)));
    return result.length && result.length < to ? result : null;
  }

  // --- Botón ------------------------------------------------------------------------

  /** Botón que dice qué páginas hay elegidas. `pages`: índices, o null si son todas. */
  function pagesButton({ label = tx('Páginas'), count, pages, onclick, ...props }) {
    const text = pages && !pages.length ? tx('ninguna') : pages ? formatPages(pages) : tx`todas (${count})`;
    const full = `${label}: ${text}`;
    return h('button', {
      type: 'button', title: pages ? tx`${full} (${pages.length} de ${count})` : full, 'data-pages': true, onclick, ...props,
      class: `${styles.BUTTON} max-w-full border bg-surface px-2.5 py-1 text-sm hover:border-accent hover:bg-soft ${pages ? 'border-accent text-accent' : 'border-line'}`,
    }, icon('grid', 'size-4'), h('span', { class: 'truncate tabular-nums' }, full));
  }

  // --- Cuadro ------------------------------------------------------------------------

  /** Miniaturas de un PDF para `choosePages`. */
  const pdfThumbs = (file) => async () => {
    const doc = await Caja.readPdf(file);
    return {
      async draw(index) {
        const page = await doc.getPage(index + 1);
        const { width, height } = page.getViewport({ scale: 1 });
        return Caja.renderPage(page, page.getViewport({ scale: 220 / Math.max(width, height) }));
      },
      close: () => doc.destroy(),
    };
  };

  /**
   * Abre el cuadro para elegir páginas.
   *   count     cuántas hay
   *   pages     índices elegidos al abrir (null: todas)
   *   openThumbs()  -> { draw(índice) -> canvas, close() }
   *   others    cuántos documentos más podrían usar la misma elección
   * Devuelve null si se cancela, o { pages, forAll } con `pages` null si son todas.
   */
  function choosePages({ title, hint, count, pages = null, openThumbs, others = 0, applyLabel = tx('Usar estas páginas') }) {
    return new Promise((resolve) => {
      let chosen = new Set(pages || range(count));
      let anchor = null; // Última página tocada, para elegir un intervalo con Mayús
      let problem = '';
      let result = null;
      let isOpen = true;
      let queue = Promise.resolve(); // Las miniaturas se dibujan de una en una
      let thumbs = null;

      const sorted = (isWanted) => range(count).filter((i) => chosen.has(i) === isWanted);

      const field = (label, placeholder, isWanted) => {
        const input = h('input', {
          type: 'text', placeholder, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'estado-paginas',
          class: 'w-full rounded-lg border border-line bg-page px-3 py-2 text-base tabular-nums aria-invalid:border-danger sm:text-sm',
          oninput: () => {
            [wanted, unwanted].forEach((other) => other.removeAttribute('aria-invalid'));
            try {
              const typed = parsePages(input.value, count);
              chosen = isWanted ? typed : new Set(range(count).filter((i) => !typed.has(i)));
              problem = '';
            } catch (error) {
              problem = Caja.errorMessage(error, tx('No se entienden esas páginas.'));
              input.setAttribute('aria-invalid', 'true');
            }
            render(input);
          },
          onchange: () => { if (!problem) render(); },
          onkeydown: (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (!apply.disabled) apply.click();
          },
        });
        return [input, h('label', { class: 'block min-w-0 flex-1 basis-52' }, h('span', { class: 'mb-1 block text-sm font-medium' }, label), input)];
      };
      const [wanted, wantedField] = field(tx('Páginas que quiero'), tx('Ejemplo: 1-3, 5, 8-'), true);
      const [unwanted, unwantedField] = field(tx('Páginas que no quiero'), tx('Ninguna'), false);

      const set = (test) => { chosen = new Set(range(count).filter(test)); problem = ''; render(); };
      const quick = (label, test) => h('button', {
        type: 'button', class: `${styles.BUTTON} border border-line px-3 py-1.5 text-sm hover:bg-soft`, onclick: () => set(test),
      }, label);

      const status = h('p', { id: 'estado-paginas', class: 'text-sm text-muted data-problem:text-danger', 'aria-live': 'polite' });
      const grid = h('ol', { class: 'grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] content-start gap-3 overflow-y-auto rounded-xl bg-page p-3' });
      const cards = range(count).map((index) => {
        const frame = h('span', { class: 'grid h-32 w-full place-items-center overflow-hidden text-xs text-muted transition-opacity group-aria-[pressed=false]:opacity-30' });
        const button = h('button', {
          type: 'button', 'aria-label': tx`Página ${index + 1}`,
          class: 'group relative flex w-full cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-line bg-surface p-2 text-sm tabular-nums transition-colors hover:bg-soft aria-pressed:border-accent',
          onclick: (event) => toggle(index, event.shiftKey),
        }, frame, h('span', { class: 'group-aria-[pressed=false]:text-muted group-aria-[pressed=false]:line-through' }, String(index + 1)),
        h('span', { class: 'absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-accent text-on-accent group-aria-[pressed=false]:hidden' }, icon('check', 'size-4')));
        return { index, frame, button, node: h('li', {}, button) };
      });
      grid.append(...cards.map(({ node }) => node));

      const byNode = new Map(cards.map((card) => [card.node, card]));
      const observer = new IntersectionObserver((entries) => entries.forEach(({ isIntersecting, target }) => {
        if (!isIntersecting) return;
        observer.unobserve(target);
        const { index, frame } = byNode.get(target);
        queue = queue.then(async () => {
          if (!isOpen) return;
          thumbs ??= await openThumbs();
          const canvas = await thumbs.draw(index);
          if (!isOpen) { Caja.freeCanvases(canvas); return; }
          canvas.className = 'max-h-full max-w-full shadow-sm';
          frame.replaceChildren(canvas);
        }).catch((error) => { frame.textContent = tx('Sin miniatura'); console.warn(error); });
      }), { root: grid, rootMargin: '200px' });

      function toggle(index, isRange) {
        const isWanted = isRange && anchor !== null ? chosen.has(anchor) : !chosen.has(index);
        const [from, to] = isRange && anchor !== null ? [anchor, index].sort((a, b) => a - b) : [index, index];
        for (let i = from; i <= to; i += 1) {
          if (isWanted) chosen.add(i);
          else chosen.delete(i);
        }
        anchor = index;
        problem = '';
        render();
      }

      const forAll = others > 0 && h('input', { type: 'checkbox', class: 'size-5 shrink-0 accent-(--accent)' });
      const apply = h('button', {
        type: 'button', class: styles.PRIMARY,
        onclick: () => {
          result = { pages: chosen.size === count ? null : sorted(true), forAll: Boolean(forAll && forAll.checked) };
          dialog.close();
        },
      }, applyLabel);

      /** `typing`: el campo en el que se escribe, que no se debe tocar. */
      function render(typing = null) {
        cards.forEach(({ index, button }) => button.setAttribute('aria-pressed', String(chosen.has(index))));
        if (!problem) [wanted, unwanted].forEach((input) => input.removeAttribute('aria-invalid'));
        if (typing !== wanted && !(typing && problem)) wanted.value = formatPages(sorted(true));
        if (typing !== unwanted && !(typing && problem)) unwanted.value = formatPages(sorted(false));
        apply.disabled = Boolean(problem) || !chosen.size;
        status.toggleAttribute('data-problem', apply.disabled);
        status.textContent = problem || (chosen.size
          ? tx`${plural(chosen.size, tx('página elegida'), tx('páginas elegidas'))} de ${count}`
          : tx('Elige al menos una página.'));
      }

      const dialog = h('dialog', {
        class: 'm-auto h-[92dvh] w-[min(62rem,96vw)] max-w-none flex-col gap-3 rounded-2xl bg-surface p-4 text-ink backdrop:bg-black/60 open:flex',
        'aria-labelledby': 'titulo-paginas',
        onclose: () => {
          isOpen = false;
          observer.disconnect();
          queue.then(() => thumbs?.close());
          dialog.remove();
          Caja.freeCanvases(grid);
          resolve(result);
        },
      },
        h('div', { class: 'flex items-center justify-between gap-3' },
          h('h2', { id: 'titulo-paginas', class: 'min-w-0 truncate font-title text-lg font-semibold', title }, title),
          h('button', { type: 'button', class: styles.ICON_BUTTON, 'aria-label': tx('Cerrar sin aplicar'), title: tx('Cerrar sin aplicar'), onclick: () => dialog.close() }, icon('close'))),
        h('p', { class: 'text-sm text-muted text-pretty' }, hint || tx('Toca una página para ponerla o quitarla, o escribe los números.')),
        h('div', { class: 'flex flex-wrap gap-3' }, wantedField, unwantedField),
        h('div', { class: 'flex flex-wrap items-center gap-2' },
          quick(tx('Todas'), () => true), quick(tx('Ninguna'), () => false),
          quick(tx('Impares'), (i) => i % 2 === 0), quick(tx('Pares'), (i) => i % 2 === 1),
          quick(tx('Al revés'), (i) => !chosen.has(i))),
        status, grid,
        h('div', { class: 'flex flex-wrap items-center justify-between gap-3' },
          forAll ? h('label', { class: 'flex cursor-pointer items-center gap-2 text-sm' }, forAll, tx('Lo mismo en los demás archivos')) : h('span', {}),
          h('div', { class: 'flex flex-wrap gap-2' }, h('button', { type: 'button', class: styles.SECONDARY, onclick: () => dialog.close() }, tx('Cancelar')), apply)));
      document.body.append(dialog);
      dialog.showModal();
      cards.forEach(({ node }) => observer.observe(node));
      render();
      cards[Math.min(...chosen)]?.node.scrollIntoView({ block: 'nearest' });
      if (window.matchMedia('(pointer: fine)').matches) { wanted.focus({ preventScroll: true }); wanted.select(); }
    });
  }

  /**
   * Pregunta las páginas de un documento de una lista y las guarda en `entry.pages`.
   * Cada `entry`: { pageCount, pages }. Devuelve las que han cambiado.
   */
  async function askPages(entry, entries, { file, ...options }) {
    const others = entries.filter((other) => other !== entry && other.pageCount > 1);
    const answer = await choosePages({ ...options, count: entry.pageCount, pages: entry.pages, openThumbs: pdfThumbs(file), others: others.length });
    if (!answer) return [];
    entry.pages = answer.pages;
    if (!answer.forAll) return [entry];
    for (const other of others) other.pages = adaptPages(answer.pages, entry.pageCount, other.pageCount);
    return [entry, ...others];
  }

  Object.assign(Caja, { parsePages, formatPages, adaptPages, pagesButton, pdfThumbs, choosePages, askPages });
})(window.Caja);
