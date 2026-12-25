/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Cuadro con todas las páginas en miniatura: ordenar, girar, eliminar y extraer varias a la vez. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, icon, plural, styles } = Caja;

  /**
   * `pages`: páginas del editor. `getThumb(página)` -> canvas.
   * `onExtract([{ page, number }])` guarda las elegidas en otro archivo y cuenta cómo fue.
   * Devuelve las páginas en su nuevo orden, o null si no hay cambios.
   */
  function organizePages({ pages, getThumb, onExtract }) {
    return new Promise((resolve) => {
      let cards = pages.map((page) => ({ page: { ...page }, origin: page, thumb: null }));
      let chosen = new Set();
      let anchor = null; // Última página tocada, para elegir un intervalo con Mayús
      let dragged = null;
      let changed = false;
      let result = null;
      let queue = Promise.resolve(); // Las miniaturas se dibujan de una en una
      let isOpen = true;

      const grid = h('ol', { class: 'grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] content-start gap-3 overflow-y-auto rounded-xl bg-page p-3' });
      const status = h('p', { class: 'text-sm text-muted', 'aria-live': 'polite' });
      const action = (name, label, onclick) => h('button', {
        type: 'button', class: `${styles.BUTTON} px-3 py-2 text-sm hover:bg-soft`, onclick,
      }, icon(name), label);
      const all = action('check', tx('Elegir todas'), () => {
        chosen = chosen.size === cards.length ? new Set() : new Set(cards);
        render();
      });
      const choose = (test) => { chosen = new Set(cards.filter((_, i) => test(i))); render(); };
      const typed = h('input', {
        type: 'text', placeholder: tx('Ejemplo: 1-3, 5, 8-'), 'aria-label': tx('Elegir por número'), title: tx('Elegir por número'), autocomplete: 'off', spellcheck: 'false',
        class: 'w-44 rounded-lg border border-line bg-page px-3 py-2 text-base tabular-nums aria-invalid:border-danger sm:text-sm',
        oninput: () => {
          typed.removeAttribute('aria-invalid');
          try {
            const wanted = Caja.parsePages(typed.value, cards.length);
            choose((i) => wanted.has(i));
          } catch (error) {
            typed.setAttribute('aria-invalid', 'true');
            status.textContent = Caja.errorMessage(error, tx('No se entienden esas páginas.'));
          }
        },
      });
      const actions = {
        before: action('left', tx('Antes'), () => shift(-1)),
        after: action('right', tx('Después'), () => shift(1)),
        rotate: action('rotate', tx('Girar'), rotate),
        remove: action('trash', tx('Eliminar'), remove),
        extract: action('extract', tx('Extraer'), async () => {
          status.textContent = await onExtract(cards.map((card, i) => ({ card, page: card.page, number: i + 1 })).filter(({ card }) => chosen.has(card))) || status.textContent;
        }),
      };
      const apply = h('button', {
        type: 'button', class: styles.PRIMARY, onclick: () => { result = cards; dialog.close(); },
      }, tx('Aplicar'));

      const observer = new IntersectionObserver((entries) => entries.forEach(({ isIntersecting, target }) => {
        if (!isIntersecting) return;
        observer.unobserve(target);
        const card = cards.find((item) => item.node === target);
        if (!card || card.thumb) return;
        card.thumb = 'pendiente';
        queue = queue.then(async () => {
          if (!isOpen || !cards.includes(card)) return;
          const { rotation } = card.page;
          const canvas = await getThumb(card.page);
          if (!isOpen || card.page.rotation !== rotation) { Caja.freeCanvases(canvas); return; } // Se giró mientras tanto: hay otra en camino.
          canvas.className = 'max-h-full max-w-full shadow-sm';
          card.thumb = canvas;
          Caja.swapContent(card.frame, canvas);
        }).catch((error) => { card.frame.textContent = tx('Sin miniatura'); console.warn(error); });
      }), { root: grid, rootMargin: '200px' });

      function nodeOf(card) {
        card.frame = h('span', { class: 'grid h-36 w-full place-items-center overflow-hidden text-xs text-muted' });
        const button = h('button', {
          type: 'button', class: 'flex w-full cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-transparent bg-surface p-2 text-sm tabular-nums transition-colors hover:border-line aria-pressed:border-accent aria-pressed:bg-soft',
          onclick: (event) => toggle(card, event.shiftKey),
        }, card.frame, card.label = h('span', {}));
        card.button = button;
        card.node = h('li', {
          draggable: 'true', class: 'rounded-xl data-over:outline-2 data-over:outline-accent',
          ondragstart: (event) => { dragged = card; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', ''); },
          ondragover: (event) => { if (dragged) { event.preventDefault(); card.node.toggleAttribute('data-over', dragged !== card); } },
          ondragleave: () => card.node.removeAttribute('data-over'),
          ondragend: () => { dragged = null; },
          ondrop: (event) => {
            card.node.removeAttribute('data-over');
            if (!dragged) return;
            event.preventDefault();
            event.stopPropagation();
            dropOn(card);
          },
        }, button);
        observer.observe(card.node);
        return card.node;
      }

      function toggle(card, isRange) {
        if (isRange && anchor && cards.includes(anchor)) {
          const [from, to] = [cards.indexOf(anchor), cards.indexOf(card)].sort((a, b) => a - b);
          cards.slice(from, to + 1).forEach((item) => chosen.add(item));
        } else if (!chosen.delete(card)) chosen.add(card);
        anchor = card;
        typed.value = '';
        render();
      }

      /** Si se arrastra una de las elegidas, van todas juntas. */
      function dropOn(card) {
        const moving = chosen.has(dragged) ? cards.filter((item) => chosen.has(item)) : [dragged];
        if (moving.includes(card)) return;
        const isForward = cards.indexOf(dragged) < cards.indexOf(card);
        const rest = cards.filter((item) => !moving.includes(item));
        rest.splice(rest.indexOf(card) + (isForward ? 1 : 0), 0, ...moving);
        cards = rest;
        changed = true;
        dragged = null;
        render();
      }

      function shift(step) {
        const order = step < 0 ? [...cards] : [...cards].reverse();
        for (const card of order.filter((item) => chosen.has(item))) {
          const from = cards.indexOf(card);
          const to = from + step;
          if (to < 0 || to >= cards.length || chosen.has(cards[to])) continue;
          cards.splice(to, 0, ...cards.splice(from, 1));
          changed = true;
        }
        render();
        cards.find((card) => chosen.has(card))?.node.scrollIntoView({ block: 'nearest' });
      }

      function rotate() {
        for (const card of chosen) {
          card.page.rotation = (card.page.rotation + 90) % 360;
          card.thumb = null;
          observer.unobserve(card.node);
          observer.observe(card.node);
        }
        changed = true;
        render();
      }

      function remove() {
        Caja.freeCanvases(...[...chosen].map(({ node }) => node));
        cards = cards.filter((card) => !chosen.has(card));
        chosen = new Set();
        changed = true;
        render();
      }

      function render() {
        cards.forEach((card, i) => {
          card.node ??= nodeOf(card);
          card.label.textContent = i + 1;
          card.button.setAttribute('aria-label', tx`Página ${i + 1}`);
          card.button.setAttribute('aria-pressed', String(chosen.has(card)));
        });
        // Volver a colocar todo solo si cambió el orden: conserva el foco.
        if (cards.length !== grid.children.length || cards.some((card, i) => grid.children[i] !== card.node)) {
          const focused = document.activeElement;
          grid.replaceChildren(...cards.map(({ node }) => node));
          if (grid.contains(focused)) focused.focus({ preventScroll: true });
        }
        const none = !chosen.size;
        actions.before.disabled = actions.after.disabled = actions.rotate.disabled = actions.extract.disabled = none;
        actions.remove.disabled = none || chosen.size === cards.length;
        apply.disabled = !changed;
        status.textContent = none
          ? tx('Toca las páginas para elegirlas, o arrástralas para cambiar el orden.')
          : tx`${plural(chosen.size, tx('página elegida'), tx('páginas elegidas'))} de ${cards.length}`;
      }

      const dialog = h('dialog', {
        class: 'm-auto h-[92dvh] w-[min(70rem,96vw)] max-w-none flex-col gap-3 rounded-2xl bg-surface p-4 text-ink backdrop:bg-black/60 open:flex',
        'aria-labelledby': 'titulo-organizar',
        onclose: () => { isOpen = false; observer.disconnect(); dialog.remove(); Caja.freeCanvases(grid); resolve(result); },
      },
        h('div', { class: 'flex items-center justify-between gap-3' },
          h('h2', { id: 'titulo-organizar', class: 'font-title text-lg font-semibold' }, tx('Organizar páginas')),
          h('button', { type: 'button', class: styles.ICON_BUTTON, 'aria-label': tx('Cerrar sin aplicar'), title: tx('Cerrar sin aplicar'), onclick: () => dialog.close() }, icon('close'))),
        h('div', { class: 'flex flex-wrap items-center gap-1' }, typed, all,
          action('grid', tx('Impares'), () => choose((i) => i % 2 === 0)), action('grid', tx('Pares'), () => choose((i) => i % 2 === 1)), Object.values(actions)),
        status, grid,
        h('div', { class: 'flex flex-wrap items-center justify-between gap-3' },
          h('p', { class: 'text-sm text-muted' }, tx('Las miniaturas muestran el documento sin lo que has añadido, pero no se pierde.')),
          h('div', { class: 'flex gap-2' }, h('button', { type: 'button', class: styles.SECONDARY, onclick: () => dialog.close() }, tx('Cancelar')), apply)));
      document.body.append(dialog);
      dialog.showModal();
      render();
    });
  }

  Object.assign(Caja, { organizePages });
})(window.Caja);
