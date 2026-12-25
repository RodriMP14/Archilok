/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramienta «Mejorar imágenes»: más resolución y nitidez. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, icon, formatBytes, styles } = Caja;
  const SHARPNESS = { natural: 0, medium: 0.4, high: 0.9 };

  /** Ventana con el antes y el después separados por un control deslizante. */
  async function openComparison(item) {
    const before = await Caja.withBitmap(item, (bitmap) => Caja.encode(bitmap, 'png'));
    const urls = [before, item.result.blob].map((blob) => URL.createObjectURL(blob));
    let actualSize = false;

    const image = (src, alt) => h('img', { src, alt, draggable: 'false', class: 'absolute inset-0 size-full' });
    const after = image(urls[1], tx('Imagen mejorada'));
    const divider = h('div', { class: 'absolute inset-y-0 w-0.5 bg-accent', 'aria-hidden': 'true' });
    const { width, height } = item.result;
    const frame = h('div', { class: 'relative mx-auto', style: `aspect-ratio:${width}/${height}` }, image(urls[0], tx('Imagen original')), after, divider);
    const viewport = h('div', { class: 'min-h-0 flex-1 overflow-auto rounded-lg bg-page' }, frame);

    const slider = h('input', {
      type: 'range', min: 0, max: 100, value: 50, class: 'min-w-0 flex-1 cursor-pointer accent-accent',
      'aria-label': tx('Separación entre original y mejorada'), oninput: update,
    });
    function update() {
      after.style.clipPath = `inset(0 0 0 ${slider.value}%)`;
      divider.style.left = `${slider.value}%`;
    }
    function resize() {
      frame.style.width = actualSize ? `${width}px` : `min(100%, calc(62dvh * ${width / height}))`;
      sizeButton.textContent = actualSize ? tx('Ajustar a la ventana') : tx('Ver a tamaño real');
      if (actualSize) viewport.scrollTo((viewport.scrollWidth - viewport.clientWidth) / 2, (viewport.scrollHeight - viewport.clientHeight) / 2);
    }
    const sizeButton = h('button', {
      type: 'button', class: styles.SECONDARY, onclick: () => { actualSize = !actualSize; resize(); },
    });

    const dialog = h('dialog', {
      class: 'm-auto h-fit max-h-[94dvh] w-[min(64rem,96vw)] flex-col gap-4 rounded-xl bg-surface p-4 text-ink backdrop:bg-black/60 open:flex',
      'aria-label': tx`Comparación de ${item.file.name}`,
      onclose: () => { urls.forEach((url) => URL.revokeObjectURL(url)); dialog.remove(); },
    },
      h('div', { class: 'flex items-center justify-between gap-3' },
        h('p', { class: 'truncate font-medium' }, item.file.name),
        h('button', { type: 'button', class: styles.ICON_BUTTON, 'aria-label': tx('Cerrar'), onclick: () => dialog.close() }, icon('close'))),
      viewport,
      h('div', { class: 'flex items-center gap-3 text-sm' }, h('span', {}, 'Original'), slider, h('span', {}, tx('Mejorada'))),
      sizeButton);
    document.body.append(dialog);
    update();
    dialog.showModal();
    resize();
  }

  function create() {
    let factor = 2;
    let sharpness = 'natural';

    const tool = Caja.createBatchTool({
      kinds: Caja.IMAGE_KINDS,
      noun: [tx('imagen'), tx('imágenes')],
      done: [tx('mejorada'), tx('mejoradas')],
      zipName: 'imagenes-mejoradas.zip',
      canCancel: true,
      inspect: Caja.inspectImage,
      options: h('div', { class: 'space-y-4' },
        h('div', { class: 'grid gap-5 sm:grid-cols-2' },
          Caja.segmented({
            label: tx('Resolución'), value: '2',
            options: [
              { value: '1', label: tx('Igual') },
              { value: '2', label: '2×' },
              { value: '4', label: '4×' },
            ],
            onChange: (value) => { factor = Number(value); tool.reset(); },
          }),
          Caja.segmented({
            label: tx('Nitidez'), value: sharpness,
            options: [
              { value: 'natural', label: 'Natural' },
              { value: 'medium', label: tx('Media') },
              { value: 'high', label: tx('Alta') },
            ],
            onChange: (value) => { sharpness = value; tool.reset(); },
          })),
        h('p', { class: 'text-sm text-muted' },
          tx('La IA limpia el ruido y define los bordes. Los detalles finos son una estimación: no la uses para leer una matrícula o identificar a alguien. Las fotos grandes pueden tardar varios minutos.'))),
      action: () => ({ label: tx('Mejorar calidad'), icon: 'enhance' }),
      async process(item, report) {
        return Caja.withBitmap(item, async (bitmap) => {
          const { canvas, usedModel } = await Caja.enhance(bitmap, { factor, sharpness: SHARPNESS[sharpness] }, report);
          // PNG y WebP pueden tener transparencia, que JPG perdería.
          const kind = { png: 'png', webp: Caja.supportsWebp ? 'webp' : 'png' }[item.kind] || 'jpg';
          const { width, height } = canvas;
          const blob = await Caja.encode(canvas, kind, { quality: 0.95 });
          canvas.width = 0;
          const note = !usedModel ? tx(' · sin IA: este equipo no ofrece aceleración gráfica') : '';
          return {
            blob, width, height,
            name: tx`${Caja.baseName(item.file.name)}-mejorada.${kind}`,
            text: `${width} × ${height} px · ${formatBytes(blob.size)}${note}`,
          };
        });
      },
      renderExtra: (item) => h('button', {
        type: 'button', class: 'mt-1 text-sm font-medium underline underline-offset-4 hover:text-accent',
        onclick: () => openComparison(item),
      }, tx('Comparar antes y después')),
    });
    return tool;
  }

  Caja.tools.push({
    id: 'mejorar-imagenes',
    label: tx('Mejorar imágenes'),
    shortLabel: tx('Mejorar'),
    icon: 'enhance',
    description: tx('Aumenta la resolución y limpia fotos con inteligencia artificial que se ejecuta en tu equipo.'),
    summary: tx('Más resolución y nitidez con IA'),
    create,
  });
})(window.Caja);
