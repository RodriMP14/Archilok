/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramienta «Convertir imágenes». */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, formatBytes, FORMATS } = Caja;
  const QUALITY = 0.92;

  function create() {
    let target = 'jpg';

    const tool = Caja.createBatchTool({
      kinds: Caja.IMAGE_KINDS,
      noun: [tx('imagen'), tx('imágenes')],
      done: [tx('lista'), tx('listas')],
      zipName: 'imagenes-convertidas.zip',
      inspect: Caja.inspectImage,
      options: h('div', { class: 'space-y-3' },
        Caja.segmented({
          label: tx('Convertir a'), value: target,
          options: [
            { value: 'jpg', label: 'JPG' },
            { value: 'png', label: 'PNG' },
            { value: 'webp', label: Caja.supportsWebp ? 'WebP' : tx('WebP (no disponible aquí)'), disabled: !Caja.supportsWebp },
          ],
          onChange: (value) => { target = value; tool.reset(); },
        }),
        h('p', { class: 'text-sm text-muted' },
          tx('Puedes convertir desde HEIC, pero no hacia HEIC: los navegadores no saben crear ese formato.'))),
      action: () => ({ label: tx`Convertir a ${FORMATS[target].label}`, icon: 'convert' }),
      async process(item) {
        const { label, ext } = FORMATS[target];
        if (item.kind === target) {
          return { blob: item.file, name: Caja.trueName(item), text: tx`Ya era ${label}: se conserva igual` };
        }
        const blob = await Caja.withBitmap(item, (bitmap) => Caja.encode(bitmap, target, { quality: QUALITY }));
        return { blob, name: `${Caja.baseName(item.file.name)}.${ext}`, text: `${label} · ${formatBytes(blob.size)}` };
      },
    });
    return tool;
  }

  Caja.tools.push({
    id: 'convertir-imagenes',
    label: tx('Convertir imágenes'),
    shortLabel: tx('Convertir'),
    icon: 'convert',
    description: tx('Pasa fotos entre JPG, PNG y WebP, o abre los HEIC del iPhone.'),
    summary: tx('Entre JPG, PNG y WebP; abre HEIC'),
    create,
  });
})(window.Caja);
