/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramienta «Comprimir PDF». */
(function (Caja) {
  'use strict';

  const { tx, h, formatBytes } = Caja;
  const MEGABYTE = 1024 * 1024;

  function create() {
    let level = 'medium';
    let limit = 2;
    const hints = {
      high: tx('Se ve igual, incluso al imprimir. Baja menos de peso.'),
      medium: tx('Buena para enviar por correo y leer en pantalla. Es la que conviene casi siempre.'),
      small: tx('La que menos pesa. Las fotos pierden detalle; el texto sigue nítido.'),
      limit: tx('Usa la mejor calidad con la que quepa. Útil cuando una página pide un tamaño máximo.'),
    };
    const hint = h('p', { class: 'text-sm text-muted text-pretty' }, hints[level]);
    const limitInput = h('input', {
      type: 'number', min: 0.1, step: 0.5, value: limit, inputmode: 'decimal', 'aria-label': tx('Peso máximo en megabytes'),
      class: 'w-24 rounded-lg border border-line bg-page px-3 py-2 text-base tabular-nums sm:text-sm',
      oninput: () => { limit = Number(limitInput.value); tool.reset(); },
    });
    const limitRow = h('label', { class: 'flex items-center gap-2 text-sm', hidden: true }, tx('Que pese como máximo'), limitInput, 'MB');
    const isReady = () => level !== 'limit' || limit >= 0.05;

    const tool = Caja.createBatchTool({
      kinds: ['pdf'],
      noun: [tx('archivo'), tx('archivos')],
      done: [tx('listo'), tx('listos')],
      zipName: tx('pdf-comprimidos.zip'),
      canCancel: true,
      inspect: Caja.inspectPdf,
      options: h('div', { class: 'space-y-3' },
        Caja.segmented({
          label: tx('Calidad'), value: level,
          options: [
            { value: 'high', label: tx('Alta') }, { value: 'medium', label: tx('Recomendada') },
            { value: 'small', label: tx('Mínimo peso') }, { value: 'limit', label: tx('Con límite') },
          ],
          onChange: (value) => {
            level = value;
            hint.textContent = hints[value];
            limitRow.hidden = value !== 'limit';
            tool.reset();
            if (value === 'limit') limitInput.select();
          },
        }), limitRow, hint),
      action: () => ({ label: tx('Comprimir'), icon: 'compress', disabled: !isReady() }),
      async process({ file }, report) {
        const { blob, isUnchanged, isOverLimit } = await Caja.compressPdf(file, level === 'limit' ? { limit: limit * MEGABYTE } : { level }, report);
        const percent = Math.round((1 - blob.size / file.size) * 100);
        const summary = isUnchanged ? tx`${formatBytes(file.size)} · ya estaba bien comprimido` : `${formatBytes(file.size)} → ${formatBytes(blob.size)} (−${percent} %)`;
        return {
          blob, name: isUnchanged ? file.name : tx`${Caja.baseName(file.name)}-comprimido.pdf`,
          text: isOverLimit ? tx`${summary}. No se puede bajar más: prueba a dividirlo en partes.` : summary,
        };
      },
    });
    return tool;
  }

  Caja.tools.push({
    id: 'comprimir-pdf',
    label: tx('Comprimir PDF'),
    shortLabel: tx('Reducir'),
    icon: 'compress',
    description: tx('Haz que pesen menos para enviarlos o subirlos. El texto se puede seguir copiando y buscando.'),
    summary: tx('Menos peso para enviarlo o subirlo'),
    create,
  });
})(window.Caja);
