/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramientas que producen un PDF: «Unir PDFs» e «Imágenes a PDF». */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, formatBytes, plural, safeFileName } = Caja;

  /** Ambas comparten flujo: ordenar, generar y guardar un único documento. */
  function createPdfTool({ defaultName, minItems, isEnough = (items) => items.length >= minItems, actionLabel, emptyHint, buildOptions, generate, ...workspaceConfig }) {
    let result = null;
    let fileName = defaultName;

    const invalidate = () => {
      result = null;
      workspace.setSaved(null);
    };
    const nameField = Caja.textField({
      label: tx('Nombre del archivo'), value: defaultName, suffix: '.pdf',
      onInput: (value) => { fileName = value; },
    });

    const workspace = Caja.createWorkspace({
      ...workspaceConfig,
      sortable: true,
      options: h('div', { class: 'grid gap-5 sm:grid-cols-2' },
        buildOptions?.(() => { invalidate(); workspace.render(); }), nameField),
      onChange: invalidate,
      getDocument: () => result && { blob: result.blob, name: 'documento.pdf' },
      getBar: () => {
        if (result) {
          return {
            title: tx('Tu PDF está listo'),
            detail: `${plural(result.pages, tx('página'), tx('páginas'))} · ${formatBytes(result.blob.size)}`,
            button: {
              label: tx('Guardar cambios'), icon: 'save',
              onClick: () => Caja.saveResults(workspace, [{ blob: result.blob, name: `${safeFileName(fileName, defaultName)}.pdf` }]),
            },
          };
        }
        const count = workspace.ready().length;
        const enough = isEnough(workspace.ready());
        return {
          title: enough ? tx('Listo para generar') : emptyHint,
          detail: enough ? tx('Se usará el orden de la lista') : '',
          button: { label: actionLabel(count), icon: 'file', disabled: !enough, onClick: start },
        };
      },
    });

    function start() {
      workspace.run(async (report) => { result = await generate(workspace.ready(), report); });
    }

    return workspace;
  }

  Caja.tools.push({
    id: 'unir-pdf',
    label: tx('Unir PDFs'),
    shortLabel: tx('Unir'),
    icon: 'merge',
    description: tx('Combina varios PDF en uno solo, con las páginas y el orden que elijas.'),
    summary: tx('Varios archivos en uno solo'),
    create: () => createPdfTool({
      kinds: ['pdf'],
      noun: [tx('archivo'), tx('archivos')],
      inspect: Caja.inspectPdf,
      defaultName: tx('documento-unido'),
      minItems: 2,
      // De un solo PDF también se puede sacar una parte.
      isEnough: (items) => items.length > 1 || Boolean(items[0]?.pages),
      pagePicker: { title: (name) => tx`Páginas de «${name}»`, hint: tx('Toca una página para ponerla o quitarla, o escribe los números. En el PDF unido solo irán las elegidas.') },
      emptyHint: tx('Añade otro PDF, o elige qué páginas quieres de este'),
      actionLabel: (count) => (count > 1 ? tx`Unir ${count} PDFs` : tx('Crear PDF')),
      generate: Caja.mergePdfs,
    }),
  });

  Caja.tools.push({
    id: 'imagenes-a-pdf',
    label: tx('Imágenes a PDF'),
    shortLabel: tx('A PDF'),
    icon: 'imagePdf',
    description: tx('Junta varias imágenes en un documento, una por página.'),
    summary: tx('Una imagen en cada página'),
    create: () => {
      const settings = { pageSize: 'a4', margin: 0 };
      return createPdfTool({
        kinds: Caja.IMAGE_KINDS,
        noun: [tx('imagen'), tx('imágenes')],
        inspect: Caja.inspectImage,
        defaultName: tx('imagenes'),
        minItems: 1,
        emptyHint: tx('Añade al menos una imagen'),
        actionLabel: () => tx('Crear PDF'),
        buildOptions: (changed) => [
          Caja.segmented({
            label: tx('Tamaño de página'), value: settings.pageSize,
            options: [
              { value: 'a4', label: 'A4' },
              { value: 'letter', label: tx('Carta') },
              { value: 'fit', label: tx('Según la imagen') },
            ],
            onChange: (value) => { settings.pageSize = value; changed(); },
          }),
          Caja.segmented({
            label: tx('Margen'), value: '0',
            options: [
              { value: '0', label: tx('Sin margen') },
              { value: '24', label: tx('Pequeño') },
              { value: '56', label: tx('Amplio') },
            ],
            onChange: (value) => { settings.margin = Number(value); changed(); },
          }),
        ],
        generate: (items, report) => Caja.imagesToPdf(items, settings, report),
      });
    },
  });
})(window.Caja);
