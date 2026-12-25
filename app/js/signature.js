/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Cuadro para dibujar la firma, que puede recordarse en este dispositivo. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, styles } = Caja;
  const STORAGE_KEY = 'firma';
  let current = null;

  /** Última firma: { strokes, width, height, color, stroke }, o null. */
  function savedSignature() {
    if (current) return current;
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(stored?.strokes) && stored.width > 0 && stored.height > 0) current = stored;
    } catch { /* Sin almacenamiento o dato dañado: se dibuja de nuevo. */ }
    return current;
  }

  function remember(signature, keep) {
    current = signature;
    try {
      if (keep) localStorage.setItem(STORAGE_KEY, JSON.stringify(signature));
      else localStorage.removeItem(STORAGE_KEY);
    } catch { /* Almacenamiento bloqueado: dura lo que la pestaña. */ }
  }

  function hasStoredSignature() {
    try { return Boolean(localStorage.getItem(STORAGE_KEY)); } catch { return false; }
  }

  /** Recorta los trazos a su contorno. */
  function crop(strokes, color, stroke) {
    const xs = strokes.flat().map(([x]) => x);
    const ys = strokes.flat().map(([, y]) => y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return {
      strokes: strokes.map((points) => points.map(([x, y]) => [Math.round((x - left) * 10) / 10, Math.round((y - top) * 10) / 10])),
      width: Math.max(1, Math.max(...xs) - left), height: Math.max(1, Math.max(...ys) - top), color, stroke,
    };
  }

  /** Pide una firma. Devuelve la firma, o null si se cancela. */
  function askSignature() {
    return new Promise((resolve) => {
      let strokes = [];
      let result = null;
      const svg = h('div', { class: 'size-full', html: '<svg class="size-full"><path fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
      const path = svg.querySelector('path');
      const pad = h('div', {
        class: 'h-52 cursor-crosshair touch-none overflow-hidden rounded-lg border border-line bg-white', role: 'img', 'aria-label': tx('Zona para firmar'),
      }, svg);
      const color = h('input', { type: 'color', value: savedSignature()?.color || '#1a3fae', class: 'h-8 w-10 cursor-pointer rounded border border-line bg-page p-0.5', oninput: paint });
      const keep = h('input', { type: 'checkbox', class: 'size-4 accent-(--accent)' });
      const confirm = h('button', {
        type: 'button', class: styles.PRIMARY, disabled: true,
        onclick: () => { result = crop(strokes, color.value, 3); remember(result, keep.checked); finish(); },
      }, tx('Usar firma'));

      function finish() {
        dialog.remove();
        resolve(result);
      }

      function paint() {
        path.setAttribute('d', strokes.map(Caja.linePath).join(''));
        path.setAttribute('stroke', color.value);
        confirm.disabled = !strokes.some((points) => points.length > 1);
      }

      pad.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        pad.setPointerCapture(event.pointerId);
        const box = pad.getBoundingClientRect();
        const toPoint = ({ clientX, clientY }) => [clientX - box.left, clientY - box.top];
        const points = [toPoint(event)];
        strokes.push(points);
        const move = (next) => {
          const point = toPoint(next);
          const last = points.at(-1);
          if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 1.5) return;
          points.push(point);
          paint();
        };
        const end = () => {
          pad.removeEventListener('pointermove', move);
          strokes = strokes.filter((stroke) => stroke.length > 1);
          paint();
        };
        pad.addEventListener('pointermove', move);
        pad.addEventListener('lostpointercapture', end, { once: true });
      });

      const dialog = h('dialog', {
        class: 'm-auto w-[min(34rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-5 text-ink shadow-lg backdrop:bg-black/60',
        'aria-labelledby': 'titulo-firma',
        onclose: finish, // También al pulsar Esc
      },
        h('div', { class: 'space-y-4' },
          h('h2', { id: 'titulo-firma', class: 'text-lg font-semibold' }, tx('Dibuja tu firma')),
          pad,
          h('div', { class: 'flex flex-wrap items-center justify-between gap-3 text-sm' },
            h('label', { class: 'flex items-center gap-2' }, 'Color', color),
            h('label', { class: 'flex items-center gap-2' }, keep, tx('Recordarla en este dispositivo'))),
          h('div', { class: 'flex flex-wrap justify-end gap-2' },
            h('button', { type: 'button', class: styles.SECONDARY, onclick: finish }, tx('Cancelar')),
            h('button', { type: 'button', class: styles.SECONDARY, onclick: () => { strokes = []; paint(); } }, tx('Empezar de nuevo')),
            confirm)));
      document.body.append(dialog);
      paint();
      dialog.showModal();
    });
  }

  Object.assign(Caja, { savedSignature, askSignature, hasStoredSignature, forgetSignature: () => remember(null, false) });
})(window.Caja);
