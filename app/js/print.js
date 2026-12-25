/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Imprimir. Cada página se dibuja como imagen dentro de esta misma página y se abre el
 * cuadro de impresión del sistema: así funciona igual en Windows y en el navegador.
 */
(function (Caja) {
  'use strict';

  const { tx, h } = Caja;
  const MANY_PAGES = 60; // Con más, se pregunta cuáles antes de prepararlas
  let isPrinting = false;

  /** Aviso con el avance mientras se preparan las páginas. */
  function showProgress() {
    const status = h('p', { class: 'text-sm text-muted tabular-nums', role: 'status' });
    const state = { cancelled: false };
    const dialog = h('dialog', {
      class: 'm-auto w-[min(24rem,94vw)] max-w-none rounded-2xl bg-surface p-5 text-ink backdrop:bg-black/60', 'aria-labelledby': 'titulo-imprimir',
      onclose: () => { state.cancelled = true; dialog.remove(); },
    }, h('div', { class: 'space-y-3' },
      h('h2', { id: 'titulo-imprimir', class: 'font-title text-lg font-semibold' }, tx('Preparando la impresión…')),
      status,
      h('div', { class: 'flex justify-end' }, h('button', { type: 'button', class: Caja.styles.SECONDARY, onclick: () => dialog.close() }, tx('Cancelar')))));
    document.body.append(dialog);
    dialog.showModal();
    return Object.assign(state, { status, close: () => dialog.close() });
  }

  /** Muestra el cuadro de impresión con esas hojas: [{ url, isWide }]. */
  async function printSheets(sheets, name) {
    document.getElementById('impresion')?.remove();
    const images = sheets.map(({ url }) => h('img', { src: url, alt: '' }));
    // Una hoja girada mide lo contrario que la primera, que es la que fija las medidas.
    const holder = h('div', { id: 'impresion', 'aria-hidden': 'true' }, images.map((image, i) => h('div', {
      class: `${sheets[i].isWide ? 'hoja-ancha' : 'hoja-alta'} ${sheets[i].isWide === sheets[0].isWide ? '' : 'hoja-girada'}`,
    }, image)));
    document.body.append(holder);
    await Promise.all(images.map((image) => image.decode()));
    const title = document.title;
    document.title = Caja.baseName(name); // Es el nombre que propone «Guardar como PDF»
    window.addEventListener('afterprint', () => {
      document.title = title;
      // Los celulares avisan antes de terminar de leer las hojas.
      setTimeout(() => { holder.remove(); sheets.forEach(({ url, isShared }) => { if (!isShared) URL.revokeObjectURL(url); }); }, 5000);
    }, { once: true });
    window.print();
  }

  /**
   * Imprime un PDF. `source`: el archivo, o una función que lo crea.
   * Devuelve false si se canceló.
   */
  async function printPdf(source, name) {
    if (isPrinting) return false;
    isPrinting = true;
    let progress = null;
    let doc = null;
    const sheets = [];
    try {
      progress = showProgress();
      await Caja.yieldToUi();
      const file = typeof source === 'function' ? await source() : source;
      if (progress.cancelled) return false;
      doc = await Caja.readPdf(file);
      let pages = Array.from({ length: doc.numPages }, (_, i) => i);
      if (pages.length > MANY_PAGES) {
        progress.close();
        const answer = await Caja.choosePages({
          title: tx('¿Qué páginas quieres imprimir?'), count: doc.numPages, openThumbs: Caja.pdfThumbs(file), applyLabel: tx('Imprimir'),
        });
        if (!answer) return false;
        pages = answer.pages || pages;
        progress = showProgress();
      }
      const dpi = pages.length > MANY_PAGES ? 150 : 200;
      for (const [i, index] of pages.entries()) {
        progress.status.textContent = tx`Página ${i + 1} de ${pages.length}`;
        await Caja.yieldToUi();
        if (progress.cancelled) return false;
        const page = await doc.getPage(index + 1);
        const canvas = await Caja.renderPage(page, page.getViewport({ scale: dpi / 72 }));
        const isWide = canvas.width > canvas.height;
        const blob = await Caja.encode(canvas, 'jpg', { quality: 0.94 });
        Caja.freeCanvases(canvas);
        page.cleanup();
        sheets.push({ url: URL.createObjectURL(blob), isWide });
      }
      if (progress.cancelled) return false;
      progress.close();
      await printSheets(sheets.splice(0), name);
      return true;
    } finally {
      isPrinting = false;
      progress?.close();
      doc?.destroy();
      sheets.forEach(({ url }) => URL.revokeObjectURL(url)); // Las que no llegaron a imprimirse
    }
  }

  /** Imprime imágenes, una por hoja. `addresses`: direcciones de imágenes que el navegador sabe mostrar. */
  async function printImages(addresses, name) {
    const sheets = [];
    for (const url of addresses) {
      const image = h('img', { src: url });
      await image.decode();
      sheets.push({ url, isWide: image.naturalWidth > image.naturalHeight, isShared: true }); // La vista previa las sigue usando
    }
    await printSheets(sheets, name);
  }

  Object.assign(Caja, { printPdf, printImages });
})(window.Caja);
