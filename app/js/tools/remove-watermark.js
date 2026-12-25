/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramienta «Quitar marca de agua». */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, icon, plural, styles } = Caja;
  const EMPTY_TEXT = tx('Arrastra un PDF aquí o haz clic para elegirlo');

  function create() {
    let file = null;
    let remover = null;
    let marks = []; // [{ key, title, pages, firstPage }]
    let selected = new Set();
    let scope = null; // Páginas en las que se quita; null, en todas
    let savedKeys = '';
    let savedName = '';
    let target = null;
    let current = 0;
    let showOriginal = false;
    let busy = false;
    let token = 0;

    // --- Estructura -------------------------------------------------------
    const dropzone = Caja.createDropzone({ kinds: ['pdf'], multiple: false, onFiles: open });
    const notice = Caja.createNotice();
    const title = h('p', { class: 'truncate font-medium' });
    const detail = h('p', { class: 'text-sm text-muted tabular-nums' });
    const closeButton = (props) => h('button', { type: 'button', class: `${styles.SECONDARY} shrink-0`, onclick: closeFile, ...props }, icon('close'), tx('Quitar archivo'));
    const heading = h('div', { class: 'flex items-center justify-between gap-3 max-sm:flex-wrap' },
      h('div', { class: 'min-w-0 flex-1 max-sm:basis-full', role: 'status' }, title, detail),
      closeButton({ 'data-close': 'arriba' }),
      h('button', { type: 'button', class: `${styles.SECONDARY} shrink-0`, onclick: () => dropzone.input.click() }, tx('Abrir otro')));

    const list = h('ul', { class: 'space-y-1' });
    const help = h('p', { class: 'text-sm text-muted text-pretty', 'aria-live': 'polite' });
    const scopeRow = h('div', { class: 'flex' });
    const panel = h('div', { class: 'tarjeta space-y-3 p-4' }, list, help, scopeRow);

    const pageLabel = h('span', { class: 'px-1 text-sm tabular-nums', 'aria-live': 'polite' });
    const arrow = (name, label, step) => h('button', {
      type: 'button', class: styles.ICON_BUTTON, 'aria-label': label, title: label, onclick: () => showPage(current + step),
    }, icon(name));
    const previous = arrow('left', tx('Página anterior'), -1);
    const next = arrow('right', tx('Página siguiente'), 1);
    const originalButton = h('button', {
      type: 'button', 'aria-pressed': 'false',
      class: `${styles.BUTTON} px-3 py-2 text-sm text-muted hover:text-ink aria-pressed:bg-soft aria-pressed:text-accent`,
      onclick: () => { showOriginal = !showOriginal; refresh(); showPage(current); },
    }, tx('Ver original'));
    const pageBar = h('div', { class: 'flex items-center justify-between gap-2' },
      h('div', { class: 'flex items-center' }, previous, pageLabel, next), originalButton);
    const stage = h('div', { class: 'min-h-40 cursor-crosshair overflow-hidden rounded-xl border border-line bg-page p-2', onclick: pickAt });

    const saveTitle = h('p', { class: 'truncate font-medium', role: 'status' });
    const saveButton = h('button', { type: 'button', class: `${styles.PRIMARY} max-sm:w-full`, onclick: save }, icon('save'), tx('Guardar cambios'));
    const closeSaved = closeButton({ 'data-close': 'guardado' });
    const saveBar = h('div', {
      class: 'sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-3 shadow-lg sm:flex-nowrap md:bottom-4',
    }, saveTitle, h('div', { class: 'flex shrink-0 gap-2 max-sm:w-full max-sm:flex-col' }, closeSaved, saveButton));

    const editor = h('div', { class: 'space-y-4', hidden: true }, heading, panel, pageBar, stage, saveBar);
    const element = h('div', { class: 'space-y-5' }, dropzone.element, notice.element, editor);
    dropzone.setCompact(false, EMPTY_TEXT);

    // --- Estado -------------------------------------------------------------
    const keysText = () => [...[...selected].sort(), scope].join('\n');
    const isInScope = (index) => !scope || scope.includes(index);
    /** Lo que se quita en esa página. */
    const keysOn = (index) => (isInScope(index) ? selected : new Set());
    const isUnsaved = () => selected.size > 0 && keysText() !== savedKeys;

    async function open([picked]) {
      if (!picked || busy) return;
      if (isUnsaved() && !window.confirm(tx('Perderás los cambios que no hayas guardado. ¿Abrir otro PDF?'))) return;
      busy = true;
      notice.show([]);
      dropzone.setCompact(false, tx('Buscando marcas de agua…'));
      try {
        await Caja.identify(picked, ['pdf']);
        picked = await Caja.openProtected(picked);
        const found = await Caja.createWatermarkRemover(picked, async (fraction) => {
          dropzone.setCompact(false, tx`Buscando marcas de agua… ${Math.round(fraction * 100)} %`);
          await Caja.yieldToUi();
        });
        remover?.close();
        remover = found;
        file = picked;
        marks = [...found.marks];
        selected = new Set(marks.map(({ key }) => key));
        scope = null;
        savedKeys = '';
        target = null;
        showOriginal = false;
        editor.hidden = false;
        dropzone.element.hidden = true;
        element.parentElement.toggleAttribute('data-working', true); // Esconde el título y las sugerencias
        refresh();
        await showPage(marks[0]?.firstPage || 0);
      } catch (error) {
        notice.show([Caja.errorMessage(error, tx('No se pudo abrir este PDF.'))]);
      } finally {
        busy = false;
        dropzone.setCompact(false, EMPTY_TEXT);
        refresh();
      }
    }

    /** Quita el archivo y devuelve su memoria: la herramienta queda como al abrirla. */
    function closeFile() {
      if (!file || busy) return;
      if (isUnsaved() && !window.confirm(tx('Perderás los cambios que no hayas guardado. ¿Quitar el archivo?'))) return;
      token += 1;
      remover.close();
      file = remover = scope = target = null;
      marks = [];
      selected = new Set();
      savedKeys = savedName = '';
      current = 0;
      showOriginal = false;
      list.replaceChildren();
      stage.removeAttribute('aria-busy');
      Caja.swapContent(stage);
      notice.show([]);
      editor.hidden = true;
      dropzone.element.hidden = false;
      element.parentElement.toggleAttribute('data-working', false);
      dropzone.input.focus();
    }

    function refresh() {
      if (!file) return;
      title.textContent = file.name;
      detail.textContent = plural(remover.pageCount, tx('página'), tx('páginas'));
      list.hidden = !marks.length;
      list.replaceChildren(...marks.map((mark) => h('li', {}, h('label', { class: 'flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-soft' },
        h('input', {
          type: 'checkbox', class: 'size-5 shrink-0 accent-(--accent)', checked: selected.has(mark.key), disabled: busy,
          onchange: () => toggle(mark.key),
        }),
        h('span', { class: 'min-w-0' },
          h('span', { class: 'block text-sm font-medium wrap-anywhere' }, mark.title),
          h('span', { class: 'block text-sm text-muted' }, tx`En ${plural(mark.pages, tx('página'), tx('páginas'))}`))))));
      help.textContent = marks.length
        ? tx('Se quitará lo que esté marcado. ¿Falta algo? Tócalo en la página.')
        : tx('No se ha encontrado ninguna marca clara. Si ves una, tócala en la página para quitarla.');
      scopeRow.hidden = remover.pageCount < 2 || !selected.size;
      scopeRow.replaceChildren(Caja.pagesButton({ label: tx('Quitar en las páginas'), count: remover.pageCount, pages: scope, disabled: busy, onclick: chooseScope }));
      pageLabel.textContent = tx`Página ${current + 1} de ${remover.pageCount}`;
      previous.disabled = current === 0;
      next.disabled = current === remover.pageCount - 1;
      originalButton.setAttribute('aria-pressed', String(showOriginal));
      saveBar.hidden = !selected.size;
      saveButton.disabled = busy || !isUnsaved();
      closeSaved.hidden = isUnsaved();
      saveButton.classList.toggle('max-sm:hidden', !isUnsaved()); // En el móvil no caben los dos.
      editor.querySelectorAll('[data-close]').forEach((button) => { button.disabled = busy; });
      saveTitle.textContent = isUnsaved()
        ? `${plural(selected.size, tx('marca se quitará'), tx('marcas se quitarán'))}`
        : tx`Guardado: ${savedName}`;
    }

    async function chooseScope() {
      const answer = await Caja.choosePages({
        title: tx('¿En qué páginas quitar la marca?'), hint: tx('En las que no elijas, la marca se queda. No se borra ninguna página.'),
        count: remover.pageCount, pages: scope, openThumbs: Caja.pdfThumbs(file),
      });
      if (!answer) return;
      scope = answer.pages;
      showOriginal = false;
      refresh();
      showPage(current);
    }

    function toggle(key) {
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      showOriginal = false;
      refresh();
      showPage(current);
    }

    async function showPage(index) {
      if (!remover || index < 0 || index >= remover.pageCount) return;
      const width = stage.clientWidth - 16;
      current = index;
      refresh();
      if (width <= 0) return; // Pestaña oculta: se dibuja al volver a mostrarla.
      token += 1;
      const mine = token;
      stage.setAttribute('aria-busy', 'true');
      try {
        const density = Math.min(2, window.devicePixelRatio || 1);
        const canvas = await remover.render(index, showOriginal ? new Set() : keysOn(index), (page) => width * density / page.width);
        if (mine !== token) { Caja.freeCanvases(canvas); return; }
        canvas.className = 'mx-auto block w-full bg-white shadow-md';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', tx`Página ${index + 1}${showOriginal ? tx(', original') : isInScope(index) ? tx(', sin las marcas elegidas') : ''}`);
        Caja.swapContent(stage, canvas);
      } catch (error) {
        if (mine === token) notice.show([Caja.errorMessage(error, tx('No se pudo mostrar esta página.'))]);
      } finally {
        if (mine === token) stage.removeAttribute('aria-busy');
      }
    }

    /** Señalar a mano algo que no se ha detectado. */
    async function pickAt(event) {
      const canvas = stage.querySelector('canvas');
      if (!canvas || busy || showOriginal || event.target !== canvas) return;
      const box = canvas.getBoundingClientRect();
      busy = true;
      notice.show([]);
      refresh();
      help.textContent = tx('Identificando el elemento…');
      let message = '';
      try {
        const mark = await remover.pick(current, (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height, keysOn(current));
        if (mark) {
          if (!marks.some(({ key }) => key === mark.key)) marks.push(mark);
          selected.add(mark.key);
          // Si se señala en una página que no estaba elegida, es que ahí también se quiere quitar.
          if (!isInScope(current)) scope = [...scope, current].sort((a, b) => a - b);
          if (scope?.length === remover.pageCount) scope = null;
        } else message = tx('Ahí no hay nada que quitar. Toca justo encima de la marca.');
      } catch (error) {
        notice.show([Caja.errorMessage(error, tx('No se pudo identificar ese elemento.'))]);
        notice.element.scrollIntoView({ block: 'center' });
      } finally {
        busy = false;
        refresh();
        if (message) help.textContent = message;
      }
      if (!message) await showPage(current);
    }

    async function save() {
      if (busy || !isUnsaved()) return;
      busy = true;
      notice.show([]);
      try {
        const chosen = target || await Caja.chooseTarget(tx`${Caja.baseName(file.name)}-sin-marca.pdf`);
        if (!chosen) return;
        refresh();
        saveTitle.textContent = tx('Guardando…');
        await Caja.yieldToUi();
        const keys = keysText();
        await chosen.write(await remover.build(new Set(selected), scope));
        target = chosen.reusable ? chosen : null;
        savedName = chosen.name;
        savedKeys = keys;
      } catch (error) {
        target = null;
        notice.show([Caja.errorMessage(error, tx('No se pudo guardar el PDF.'))]);
        notice.element.scrollIntoView({ block: 'center' });
      } finally {
        busy = false;
        refresh();
      }
    }

    document.addEventListener('keydown', (event) => {
      if (!file || element.closest('[hidden]') || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      save();
    });
    window.addEventListener('beforeunload', (event) => { if (isUnsaved()) event.preventDefault(); });

    return {
      element,
      addFiles: open,
      setDragging: dropzone.setDragging,
      onShow: () => { if (file && !stage.querySelector('canvas')) showPage(current); },
    };
  }

  Caja.tools.push({
    id: 'quitar-marca',
    label: tx('Quitar marca de agua'),
    shortLabel: tx('Sin marca'),
    icon: 'eraser',
    description: tx('Elimina la marca del PDF sin tapar ni borrar lo que hay debajo. Úsala con documentos tuyos o con permiso de su autor.'),
    summary: tx('Sin tapar ni borrar lo que hay debajo'),
    create,
  });
})(window.Caja);
