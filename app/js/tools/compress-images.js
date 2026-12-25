/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramienta «Comprimir imágenes»: recalcula sola al mover el control. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, formatBytes, FORMATS } = Caja;
  const DEBOUNCE_MS = 250;

  /** «−62 %», «+4 %» o «0 %» */
  function change(before, after) {
    const percent = Math.round((after / before - 1) * 100);
    return `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent)} %`;
  }

  function create() {
    let quality = 75;
    let format = 'auto';
    let timer = null;
    let running = false;

    /** PNG no tiene ajuste de calidad: en automático pasa a WebP, que conserva la transparencia. */
    function targetKind(kind) {
      if (format !== 'auto') return format;
      if (kind === 'png' || kind === 'webp') return Caja.supportsWebp ? 'webp' : 'jpg';
      return 'jpg';
    }

    const settingsKey = () => `${format}-${quality}`;
    const isCurrent = (item) => item.settingsKey === settingsKey();
    const pending = () => workspace.ready().filter((item) => !isCurrent(item));

    async function compress(item, key) {
      const kind = targetKind(item.kind);
      const ratio = quality / 100; // El control puede moverse durante la espera.
      let result = null;
      let failure = null;
      try {
        const blob = await Caja.withBitmap(item, (bitmap) => Caja.encode(bitmap, kind, { quality: ratio }));
        // Un HEIC se entrega convertido aunque crezca: el original casi no se puede abrir fuera de Apple.
        const keepOriginal = blob.size >= item.file.size && item.kind !== 'heic';
        result = keepOriginal
          ? { blob: item.file, name: Caja.trueName(item), unchanged: true }
          : { blob, name: tx`${Caja.baseName(item.file.name)}-comprimida.${FORMATS[kind].ext}`, kind };
      } catch (error) {
        failure = Caja.errorMessage(error, tx('No se pudo comprimir esta imagen.'));
      }
      Object.assign(item, { result, failure, settingsKey: key });
    }

    /** Procesa lo pendiente; si los ajustes cambian a mitad, sigue con los nuevos. */
    async function processPending() {
      if (running || !pending().length) return;
      running = true;
      await workspace.run(async (report) => {
        for (let queue = pending(); queue.length; queue = pending()) {
          const [item] = queue;
          const total = workspace.ready().length;
          await report((total - queue.length) / total, item.file.name);
          await compress(item, settingsKey());
          workspace.render();
        }
      }, { lock: false });
      running = false;
    }

    function schedule() {
      clearTimeout(timer);
      workspace.setSaved(null);
      timer = setTimeout(processPending, DEBOUNCE_MS);
    }

    const output = h('output', { class: 'text-sm font-medium tabular-nums' }, `${quality} %`);
    const slider = h('input', {
      type: 'range', min: 10, max: 100, step: 5, value: quality, 'aria-label': tx('Calidad'),
      class: 'block w-full cursor-pointer accent-accent',
      oninput: () => {
        quality = Number(slider.value);
        output.textContent = `${quality} %`;
        workspace.render();
        schedule();
      },
    });

    const options = h('div', { class: 'grid gap-5 sm:grid-cols-2' },
      h('div', {},
        h('div', { class: 'mb-3 flex justify-between' }, h('span', { class: 'text-sm font-medium' }, tx('Calidad')), output),
        slider,
        h('div', { class: 'mt-1 flex justify-between text-xs text-muted' }, h('span', {}, tx('Menos peso')), h('span', {}, tx('Más detalle')))),
      h('div', {},
        Caja.segmented({
          label: tx('Formato de salida'), value: format,
          options: [
            { value: 'auto', label: tx('Automático') },
            { value: 'jpg', label: 'JPG' },
            { value: 'webp', label: 'WebP', disabled: !Caja.supportsWebp },
          ],
          onChange: (value) => { format = value; workspace.render(); schedule(); },
        }),
        h('p', { class: 'mt-2 text-sm text-muted' },
          tx`Automático guarda los PNG como ${Caja.supportsWebp ? 'WebP' : 'JPG'}, porque PNG no permite ajustar la calidad.`)));

    function renderResult(item) {
      const { result, file } = item;
      if (!result) return null;
      const ratio = Math.min(1, result.blob.size / file.size);
      return h('div', { class: `mt-1 transition-opacity ${isCurrent(item) ? '' : 'opacity-40'}` },
        h('p', { class: 'text-sm tabular-nums' }, result.unchanged
          ? tx('Sin cambios: comprimirla no reduce su peso')
          : [
            `${formatBytes(file.size)} → `,
            h('strong', { class: 'font-semibold' }, formatBytes(result.blob.size)),
            h('span', { class: 'ml-2 text-accent' }, change(file.size, result.blob.size)),
            h('span', { class: 'ml-2 text-muted' }, FORMATS[result.kind].label),
          ]),
        h('div', { class: 'mt-1.5 h-1 max-w-xs overflow-hidden rounded-full bg-line', 'aria-hidden': 'true' },
          h('div', { class: 'h-full rounded-full bg-accent', style: `width:${ratio * 100}%` })));
    }

    const workspace = Caja.createWorkspace({
      kinds: Caja.IMAGE_KINDS,
      noun: [tx('imagen'), tx('imágenes')],
      inspect: Caja.inspectImage,
      options,
      renderResult,
      onChange: schedule,
      getBar: () => {
        const items = workspace.ready();
        const done = items.filter((item) => item.result);
        if (!done.length) {
          const waiting = items.some((item) => !item.failure);
          return { title: waiting ? tx('Calculando el peso final…') : tx('No hay imágenes válidas en la lista') };
        }
        const before = done.reduce((sum, { file }) => sum + file.size, 0);
        const after = done.reduce((sum, { result }) => sum + result.blob.size, 0);
        return {
          title: `${formatBytes(before)} → ${formatBytes(after)} (${change(before, after)})`,
          detail: tx('Peso original y peso final'),
          button: {
            label: tx('Guardar cambios'), icon: 'save',
            disabled: pending().length > 0,
            onClick: () => Caja.saveResults(workspace, done.map(({ result }) => result), 'imagenes-comprimidas.zip'),
          },
        };
      },
    });
    return workspace;
  }

  Caja.tools.push({
    id: 'comprimir-imagenes',
    label: tx('Comprimir imágenes'),
    shortLabel: tx('Comprimir'),
    icon: 'compress',
    description: tx('Reduce el peso de tus imágenes y compara el resultado antes de guardar.'),
    summary: tx('Menos peso, casi igual a la vista'),
    create,
  });
})(window.Caja);
