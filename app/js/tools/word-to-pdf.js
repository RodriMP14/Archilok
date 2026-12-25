/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramienta «Word a PDF». */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, formatBytes, plural } = Caja;

  Caja.tools.push({
    id: 'word-a-pdf',
    label: tx('Word a PDF'),
    shortLabel: tx('Word a PDF'),
    icon: 'file',
    description: tx('Convierte documentos .docx en PDF, con texto que se puede seleccionar.'),
    summary: tx('Desde documentos .docx'),
    create: () => Caja.createBatchTool({
      kinds: ['docx'],
      noun: [tx('documento'), tx('documentos')],
      done: [tx('listo'), tx('listos')],
      zipName: 'documentos-pdf.zip',
      canCancel: true,
      inspect: Caja.inspectDocx,
      options: h('p', { class: 'text-sm text-muted' },
        tx('Se usan letras parecidas a las del documento, así que algún salto de línea o de página puede cambiar. Revisa el PDF si tiene gráficos o cuadros de texto. Al terminar puedes elegir qué páginas guardar.')),
      resultPicker: { title: (name) => tx`Páginas de «${name}»`, hint: tx('Toca una página para ponerla o quitarla, o escribe los números. Solo se guardarán las elegidas.') },
      action: () => ({ label: tx('Convertir a PDF'), icon: 'convert' }),
      async process({ file }, report) {
        const { blob, pages, warnings } = await Caja.docxToPdf(file, report);
        const describe = (count, { size }) => ['PDF', plural(count, tx('página'), tx('páginas')), formatBytes(size), ...warnings].join(' · ');
        return { blob, name: `${Caja.baseName(file.name)}.pdf`, text: describe(pages, blob), pageCount: pages, describe };
      },
    }),
  });
})(window.Caja);
