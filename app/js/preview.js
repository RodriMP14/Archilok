/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Vista previa de cualquier archivo que entra o sale de las herramientas.
 *
 * Cada tipo de archivo se convierte en un «lector»: { count, note, draw(índice,
 * ancho) -> elemento, close() }. El panel solo sabe pasar páginas y ampliar.
 */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, icon } = Caja;
  const MAX_TEXT = 200000; // Letras: más de eso bloquearía la página
  const ZOOMS = [1, 1.5, 2, 3];

  // --- Lectores -----------------------------------------------------------------

  async function readPdfPages(blob, note = '') {
    const doc = await Caja.readPdf(blob);
    return {
      count: doc.numPages,
      note,
      print: (name) => Caja.printPdf(blob, name),
      async draw(index, width) {
        const page = await doc.getPage(index + 1);
        const natural = page.getViewport({ scale: 1 });
        const density = Math.min(2, window.devicePixelRatio || 1);
        const canvas = await Caja.renderPage(page, page.getViewport({ scale: width * density / natural.width }));
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', tx`Página ${index + 1} de ${doc.numPages}`);
        return { element: canvas, ratio: natural.width / natural.height };
      },
      close: () => doc.destroy(),
    };
  }

  /** Varios PDF que salieron de uno. Si se sabe cuántas páginas tiene cada uno se recorren todas; si no, la primera de cada uno. */
  function readPdfParts(files) {
    if (files.every(({ pageCount }) => pageCount)) {
      const sheets = files.flatMap(({ file, name, pageCount }, part) => Array.from({ length: pageCount }, (_, page) => ({ file, name, pageCount, part, page })));
      return {
        count: sheets.length,
        note: '',
        label: (index) => {
          const { part, page, pageCount } = sheets[index];
          const place = tx`Archivo ${part + 1} de ${files.length}`;
          return pageCount > 1 ? `${place} · ${tx`página ${page + 1} de ${pageCount}`}` : place;
        },
        async draw(index, width) {
          const { file, name, page } = sheets[index];
          const reader = await readPdfPages(file);
          try {
            return { ...await reader.draw(page, width), info: name };
          } finally {
            reader.close();
          }
        },
        close() {},
      };
    }
    return {
      count: files.length,
      note: tx('Se muestra la primera página de cada archivo.'),
      async draw(index, width) {
        const reader = await readPdfPages(files[index].file);
        try {
          const drawn = await reader.draw(0, width);
          return { ...drawn, info: `${files[index].name} · ${Caja.plural(reader.count, tx('página'), tx('páginas'))}` };
        } finally {
          reader.close();
        }
      },
      close() {},
    };
  }

  const wordCopies = new WeakMap(); // Documento de Word -> PDF equivalente

  async function readWord(blob, isWanted) {
    if (!wordCopies.has(blob)) {
      const file = blob instanceof File ? blob : new File([blob], 'documento.docx');
      const report = async () => {
        await Caja.yieldToUi();
        if (!isWanted()) throw new Error('Se eligió otro archivo');
      };
      wordCopies.set(blob, (await Caja.docxToPdf(file, report)).blob);
    }
    return readPdfPages(wordCopies.get(blob), tx('Aproximada: en Word puede cambiar algún salto de línea.'));
  }

  async function readText(blob) {
    const text = (await blob.text()).replace(/^\ufeff/, '');
    return {
      count: 1,
      note: text.length > MAX_TEXT ? tx('Solo se muestra el principio.') : '',
      draw: async () => ({
        element: h('pre', { class: 'bg-white p-5 text-left font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-neutral-900 wrap-anywhere', tabindex: '0' }, text.slice(0, MAX_TEXT)),
      }),
      close() {},
    };
  }

  /** Una o varias imágenes; cada una cuenta como una página. */
  async function readImages(images) {
    const urls = new Map();
    const urlOf = async (item) => {
      if (!urls.has(item)) {
        // El navegador no sabe mostrar HEIC: se convierte.
        const blob = item.kind === 'heic' ? await Caja.withBitmap(item, (bitmap) => Caja.encode(bitmap, 'jpg', { quality: 0.9 })) : item.file;
        urls.set(item, URL.createObjectURL(blob));
      }
      return urls.get(item);
    };
    return {
      count: images.length,
      note: '',
      async draw(index) {
        const image = h('img', { src: await urlOf(images[index]), alt: tx`Imagen ${index + 1} de ${images.length}`, draggable: 'false', class: 'cuadros' });
        await image.decode();
        return { element: image, ratio: image.naturalWidth / image.naturalHeight, info: `${image.naturalWidth} × ${image.naturalHeight} px` };
      },
      print: async (name) => {
        for (const item of images) await urlOf(item);
        await Caja.printImages(images.map((item) => urls.get(item)), name);
      },
      close: () => urls.forEach((url) => URL.revokeObjectURL(url)),
    };
  }

  const extensionOf = (name) => name.split('.').pop().toLowerCase().replace('jpeg', 'jpg');

  /** `files`: [{ file, kind }], todos del mismo tipo. */
  function openReader(files, isWanted) {
    const [{ file, kind }] = files;
    if (kind === 'pdf') return files.length > 1 ? readPdfParts(files) : readPdfPages(file);
    if (kind === 'docx') return readWord(file, isWanted);
    if (kind === 'txt') return readText(file);
    if (kind === 'xlsx') return Caja.readBook(file);
    return readImages(files);
  }

  /** Resultado de una herramienta -> lo que entiende el panel. `preview`: otro archivo que enseñar en su lugar. */
  function describeResult({ files, blob, name, preview }) { // `pageCount` solo lo dan las que cortan un PDF
    return (files || [{ blob, name, preview }]).map((entry) => ({ file: entry.preview || entry.blob, name: entry.name, kind: extensionOf(entry.name), pageCount: entry.pageCount }));
  }

  // --- Panel ---------------------------------------------------------------------

  function createPreview() {
    let views = []; // [{ label, files }]
    let chosen = 0;
    let shown = null; // Primer archivo de la vista abierta, para no repetir trabajo
    let reader = null;
    let index = 0;
    let token = 0;

    const { styles } = Caja;
    const arrow = (name, label, step) => h('button', {
      type: 'button', class: styles.ICON_BUTTON, 'aria-label': label, title: label, onclick: () => go(index + step),
    }, icon(name));
    const title = h('h2', { class: 'truncate text-sm font-semibold' }, tx('Vista previa'));
    const tabs = h('div', { class: 'flex gap-1 rounded-lg bg-page p-1', role: 'group', 'aria-label': tx('Qué ver') });
    const stage = h('button', {
      type: 'button', title: tx('Ampliar'), 'aria-label': tx('Ampliar la vista previa'), onclick: () => enlarge(),
      class: 'grid h-[min(27rem,56dvh)] w-full cursor-zoom-in place-items-center overflow-hidden rounded-xl bg-page p-3 text-sm text-muted',
    });
    const [previous, next] = [arrow('left', tx('Página anterior'), -1), arrow('right', tx('Página siguiente'), 1)];
    const counter = h('span', { class: 'min-w-16 text-center text-sm tabular-nums', 'aria-live': 'polite' });
    const pager = h('div', { class: 'flex items-center' }, previous, counter, next);
    const enlargeButton = h('button', { type: 'button', class: `${styles.BUTTON} h-9 px-3 text-sm text-muted hover:bg-soft hover:text-ink`, onclick: () => enlarge() }, icon('zoomIn', 'size-4'), tx('Ampliar'));
    const printButton = h('button', { type: 'button', class: `${styles.BUTTON} h-9 px-3 text-sm text-muted hover:bg-soft hover:text-ink`, onclick: print }, icon('print', 'size-4'), tx('Imprimir'));
    const note = h('p', { class: 'text-xs text-muted text-pretty' });
    const element = h('aside', { class: 'tarjeta space-y-3 p-4', 'aria-label': tx('Vista previa'), hidden: true },
      h('div', { class: 'flex min-h-9 items-center justify-between gap-3' }, title, tabs),
      stage,
      h('div', { class: 'flex min-h-9 flex-wrap items-center gap-x-1 gap-y-2' }, pager, h('div', { class: 'ml-auto flex items-center' }, printButton, enlargeButton)), note);

    const labelOf = (source) => source.label?.(index) ?? tx`${index + 1} de ${source.count}`;

    async function print() {
      if (!reader?.print) return;
      printButton.disabled = true;
      try {
        await reader.print(title.textContent);
      } catch (error) {
        note.textContent = Caja.errorMessage(error, tx('No se pudo preparar la impresión.'));
      } finally {
        printButton.disabled = false;
      }
    }

    /** Ajusta lo dibujado al hueco, sin deformarlo ni agrandarlo de más. */
    function fit({ element: drawn, ratio }, box) {
      if (!ratio) {
        drawn.classList.add('max-h-full', 'w-full', 'overflow-auto', 'rounded-md', 'shadow-sm');
        return;
      }
      const width = Math.min(box.width, box.height * ratio);
      drawn.style.cssText = `width:${width}px;height:${width / ratio}px`;
      drawn.classList.add('rounded-sm', 'shadow-md');
    }

    async function paint() {
      token += 1;
      const mine = token;
      const { clientWidth, clientHeight } = stage;
      if (!clientWidth) return; // Pestaña oculta: se dibuja al volver a mostrarla.
      const box = { width: clientWidth - 24, height: clientHeight - 24 };
      try {
        if (!reader) {
          Caja.swapContent(stage, tx('Preparando la vista previa…'));
          pager.hidden = true;
          note.textContent = '';
          enlargeButton.disabled = true;
          const opened = await openReader(views[chosen].files, () => mine === token);
          if (mine !== token) { opened.close(); return; }
          reader = opened;
          index = Math.min(index, reader.count - 1);
        }
        const drawn = await reader.draw(index, box.width);
        if (mine !== token) { Caja.freeCanvases(drawn.element); return; }
        fit(drawn, box);
        Caja.swapContent(stage, drawn.element);
        note.textContent = [drawn.info, reader.note].filter(Boolean).join(' · ');
      } catch (error) {
        if (mine !== token) return;
        Caja.swapContent(stage, Caja.errorMessage(error, tx('No se puede mostrar este archivo.')));
        note.textContent = '';
      }
      enlargeButton.disabled = stage.disabled = !reader;
      printButton.hidden = !reader?.print;
      pager.hidden = !reader || reader.count < 2;
      if (reader) counter.textContent = labelOf(reader);
      previous.disabled = index === 0;
      next.disabled = !reader || index === reader.count - 1;
    }

    function go(to) {
      if (!reader || to < 0 || to >= reader.count) return;
      index = to;
      paint();
    }

    function closeReader() {
      token += 1;
      reader?.close();
      reader = null;
    }

    function choose(position) {
      chosen = position;
      renderTabs();
      if (views[chosen].files[0].file === shown) return;
      shown = views[chosen].files[0].file;
      closeReader();
      paint();
    }

    /** Abre la última vista (el resultado) por una página. */
    function openLast(page) {
      index = page;
      choose(views.length - 1);
      paint();
    }

    function renderTabs() {
      tabs.hidden = views.length < 2;
      tabs.replaceChildren(...views.map(({ label }, i) => h('button', {
        type: 'button', 'aria-pressed': String(i === chosen), onclick: () => choose(i),
        class: 'rounded-md px-2.5 py-1 text-sm text-muted transition-colors hover:text-ink aria-pressed:bg-surface aria-pressed:font-medium aria-pressed:text-ink aria-pressed:shadow-sm',
      }, label)));
    }

    /**
     * Muestra un archivo. `next.views`: [{ label, files }]; la última es la más
     * nueva y se abre sola cuando aparece.
     */
    function show(wanted) {
      element.hidden = !wanted;
      if (!wanted) {
        views = [];
        shown = null;
        closeReader();
        Caja.swapContent(stage);
        return;
      }
      const isOther = title.dataset.of !== wanted.id;
      const isNew = wanted.views.length > views.length;
      title.dataset.of = wanted.id;
      title.textContent = wanted.title;
      title.title = wanted.title;
      if (isOther) index = 0;
      views = wanted.views;
      choose(isOther || isNew || chosen >= views.length ? views.length - 1 : chosen);
    }

    // --- Ampliada ---------------------------------------------------------------
    function enlarge() {
      if (!reader) return;
      const source = reader;
      let zoom = 0;
      let turn = 0;
      const area = h('div', { class: 'min-h-0 flex-1 overflow-auto rounded-xl bg-page p-4', tabindex: '0' });
      const label = h('span', { class: 'min-w-16 text-center text-sm tabular-nums' });
      const control = (name, text, onclick) => h('button', { type: 'button', class: styles.ICON_BUTTON, 'aria-label': text, title: text, onclick }, icon(name));
      const back = control('left', tx('Página anterior'), () => move(-1));
      const forward = control('right', tx('Página siguiente'), () => move(1));
      const out = control('zoomOut', tx('Alejar'), () => setZoom(zoom - 1));
      const into = control('zoomIn', tx('Acercar'), () => setZoom(zoom + 1));
      const dialog = h('dialog', {
        class: 'm-auto h-[94dvh] w-[min(76rem,96vw)] max-w-none flex-col gap-3 rounded-2xl bg-surface p-4 text-ink backdrop:bg-black/60 open:flex',
        'aria-label': tx`Vista ampliada de ${title.textContent}`,
        onclose: () => { turn += 1; dialog.remove(); Caja.freeCanvases(area); if (reader === source) paint(); },
        onclick: (event) => { if (event.target === dialog) dialog.close(); },
        onkeydown: (event) => {
          if (event.key === 'ArrowLeft') move(-1);
          if (event.key === 'ArrowRight') move(1);
        },
      },
        h('div', { class: 'flex flex-wrap items-center justify-between gap-2' },
          h('p', { class: 'min-w-0 flex-1 truncate font-medium' }, title.textContent),
          h('div', { class: 'flex items-center' }, source.count > 1 && [back, label, forward], out, into, control('close', tx('Cerrar'), () => dialog.close()))),
        area);

      async function draw() {
        turn += 1;
        const mine = turn;
        const box = { width: area.clientWidth - 32, height: area.clientHeight - 32 };
        const wide = Math.min(box.width, 1000) * ZOOMS[zoom];
        const drawn = await source.draw(index, wide);
        if (mine !== turn) { Caja.freeCanvases(drawn.element); return; }
        if (drawn.ratio) {
          // Sin ampliar cabe entera; con zoom, manda el ancho.
          const width = zoom ? wide : Math.min(box.width, box.height * drawn.ratio);
          drawn.element.style.cssText = `width:${width}px;height:${width / drawn.ratio}px;max-width:none`;
        }
        drawn.element.classList.add('mx-auto', 'block', 'shadow-md');
        Caja.swapContent(area, drawn.element);
        label.textContent = labelOf(source);
        back.disabled = index === 0;
        forward.disabled = index === source.count - 1;
        out.disabled = zoom === 0;
        into.disabled = zoom === ZOOMS.length - 1 || !drawn.ratio;
      }
      function move(step) {
        if (index + step < 0 || index + step >= source.count) return;
        index += step;
        area.scrollTo(0, 0);
        draw();
      }
      function setZoom(to) { zoom = Math.max(0, Math.min(ZOOMS.length - 1, to)); draw(); }

      document.body.append(dialog);
      dialog.showModal();
      // Se dibuja al conocer el hueco, y otra vez si cambia la ventana.
      let measured = '';
      new ResizeObserver(() => {
        const size = `${area.offsetWidth}x${area.offsetHeight}`;
        if (size === measured || !dialog.open || area.offsetHeight < 80) return;
        measured = size;
        draw();
      }).observe(area);
    }

    let lastWidth = 0;
    let timer = null;
    new ResizeObserver(() => {
      if (!views.length || !stage.clientWidth || Math.abs(stage.clientWidth - lastWidth) < 4) return;
      lastWidth = stage.clientWidth;
      clearTimeout(timer);
      timer = setTimeout(paint, 80);
    }).observe(stage);

    return { element, show, openLast };
  }

  /** Miniatura de la primera página, para la lista. */
  async function pdfThumb(file) {
    const reader = await readPdfPages(file);
    try {
      const { element } = await reader.draw(0, 60);
      const thumb = await Caja.encode(element, 'png');
      Caja.freeCanvases(element);
      return thumb;
    } finally {
      reader.close();
    }
  }

  Object.assign(Caja, { createPreview, describeResult, pdfThumb });
})(window.Caja);
