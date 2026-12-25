/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * La versión web se mudó a otra dirección. Quien abre la antigua por primera vez va
 * directo a la nueva; quien ya la usaba se queda, porque sus ajustes, su firma y lo que
 * tenga sin guardar viven en la antigua, y solo ve un aviso.
 */
(function (Caja) {
  'use strict';

  const { h, icon, styles, tx } = Caja;
  const OLD_HOST = 'rodrimp14.github.io';
  const NEW_APP = 'https://archilok.pages.dev/app/';
  const HIDDEN_KEY = 'mudanza'; // Ya leyó el aviso

  function offerMove(holder) {
    if (location.hostname !== OLD_HOST) return;
    let used = true;
    let hidden = false;
    try {
      // `version` se apunta la primera vez que se abre Archilok.
      used = ['version', 'ajustes', 'tema'].some((key) => localStorage.getItem(key) !== null);
      hidden = localStorage.getItem(HIDDEN_KEY) !== null;
    } catch { /* Sin memoria no se sabe si ya la usaba: se queda y se avisa. */ }
    if (!used) { location.replace(NEW_APP + location.hash); return; }
    if (hidden) return;

    const card = h('div', { class: 'tarjeta mb-5 flex flex-wrap items-center gap-4 border-accent p-4', role: 'status' },
      h('span', { class: 'grid size-11 shrink-0 place-items-center rounded-xl bg-soft text-accent' }, icon('link', 'size-6')),
      h('div', { class: 'min-w-0 flex-1 basis-56' },
        h('p', { class: 'font-semibold wrap-anywhere' }, tx('Archilok tiene dirección nueva: archilok.pages.dev')),
        h('p', { class: 'text-sm text-muted text-pretty' }, tx('Aquí puedes seguir como siempre. Si te cambias, tendrás que poner otra vez tus ajustes y tu firma.'))),
      h('div', { class: 'flex flex-wrap gap-2' },
        h('button', {
          type: 'button', class: styles.SECONDARY,
          onclick: () => {
            try { localStorage.setItem(HIDDEN_KEY, '1'); } catch { /* Volverá a salir. */ }
            card.remove();
          },
        }, tx('Entendido')),
        h('a', { href: NEW_APP, target: '_blank', rel: 'noopener noreferrer', class: styles.PRIMARY }, tx('Ir a la nueva'))));
    holder.before(card);
  }

  Caja.offerMove = offerMove;
})(window.Caja);
