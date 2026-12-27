/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Controles de formulario y área de trabajo común a todas las herramientas. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, icon, formatBytes, plural } = Caja;

  const BUTTON = 'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40';
  const PRIMARY = `${BUTTON} min-h-11 bg-accent px-6 text-on-accent shadow-sm hover:bg-accent-strong active:translate-y-px`;
  const SECONDARY = `${BUTTON} min-h-11 border border-line px-5 hover:bg-soft`;
  const ICON_BUTTON = `${BUTTON} size-9 text-muted hover:bg-soft hover:text-ink`;

  let nextId = 1;

  /** Señal interna: la persona canceló la tarea en curso. */
  class Cancelled extends Error {}

  /** Grupo de opciones excluyentes. `options`: [{ value, label, disabled }]. Con `hideLabel` solo se lee en voz alta. */
  function segmented({ label, options, value, onChange, hideLabel = false }) {
    const name = `grupo-${nextId++}`;
    return h('fieldset', { class: 'min-w-0' },
      h('legend', { class: hideLabel ? 'sr-only' : 'mb-2 text-sm font-medium' }, label),
      h('div', { class: 'inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-page p-1' },
        options.map((option) => h('label', { class: 'cursor-pointer has-disabled:cursor-not-allowed has-disabled:opacity-40' },
          h('input', {
            type: 'radio', name, value: option.value, class: 'peer sr-only',
            checked: option.value === value, disabled: option.disabled,
            onchange: () => onChange(option.value),
          }),
          h('span', {
            class: 'block rounded-md px-3 py-1.5 text-sm text-muted hover:text-ink peer-checked:bg-soft peer-checked:font-medium peer-checked:text-accent peer-focus-visible:outline-2 peer-focus-visible:outline-accent',
          }, option.label)))));
  }

  function textField({ label, value, suffix, onInput }) {
    return h('label', { class: 'block min-w-0' },
      h('span', { class: 'mb-2 block text-sm font-medium' }, label),
      h('span', { class: 'flex items-center rounded-lg border border-line bg-page focus-within:outline-2 focus-within:outline-accent' },
        h('input', {
          type: 'text', value, maxlength: 120, spellcheck: 'false', autocomplete: 'off',
          class: 'min-w-0 flex-1 bg-transparent px-3 py-2 text-base outline-none sm:text-sm',
          oninput: (event) => onInput(event.target.value),
        }),
        h('span', { class: 'pr-3 text-sm text-muted' }, suffix)));
  }

  /** Zona para soltar o elegir archivos. */
  function createDropzone({ kinds, multiple = true, slim = false, onFiles }) {
    const input = h('input', {
      type: 'file', multiple, class: 'sr-only',
      accept: kinds.map((kind) => Caja.FORMATS[kind].accept).join(','),
      onchange: () => {
        const files = [...input.files];
        input.value = ''; // Permite volver a elegir el mismo archivo.
        onFiles(files);
      },
    });
    const title = h('span', { class: `block ${slim ? 'font-medium' : 'text-lg font-semibold group-data-compact:text-base group-data-compact:font-medium'}` });
    const element = h('label', {
      class: `${slim ? 'gap-4 p-6' : 'flex-col gap-4 px-5 py-12 text-center data-compact:flex-row data-compact:text-left'} group flex cursor-pointer items-center justify-center rounded-2xl border-2 border-dashed border-line bg-surface transition-colors hover:border-(--tone) focus-within:border-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent data-dragging:border-accent data-dragging:bg-soft data-compact:py-4`,
    },
      input,
      h('span', { class: `grid shrink-0 place-items-center rounded-2xl bg-(--tone-soft) text-(--tone) transition-transform group-hover:-translate-y-0.5 group-data-compact:size-12 ${slim ? 'size-12' : 'size-16'}` }, icon('upload', 'size-6')),
      h('span', { class: `min-w-0 ${slim ? 'flex-1' : ''}` },
        title,
        h('span', { class: 'mt-0.5 block text-sm text-muted' }, tx`Admite ${Caja.listLabels(kinds)}`)),
      // Toda la zona es la etiqueta del campo: esto solo se ve como botón.
      h('span', { class: `${BUTTON} min-h-11 bg-accent px-6 text-on-accent group-hover:bg-accent-strong group-data-compact:hidden ${slim ? 'max-sm:hidden' : ''}`, 'aria-hidden': 'true' },
        multiple ? tx('Elegir archivos') : tx('Elegir archivo')));

    function setCompact(compact, text) {
      element.toggleAttribute('data-compact', compact);
      title.textContent = text;
    }
    return { element, input, setCompact, setDragging: (active) => element.toggleAttribute('data-dragging', active) };
  }

  /** Aviso de errores que la persona puede cerrar. */
  function createNotice() {
    const element = h('div', { role: 'alert' });
    function show(messages) {
      element.replaceChildren();
      if (!messages.length) return;
      element.append(h('div', { class: 'flex items-start gap-3 rounded-xl bg-danger-soft p-4 text-sm text-danger' },
        h('ul', { class: 'min-w-0 flex-1 space-y-1 wrap-anywhere' }, messages.map((message) => h('li', {}, message))),
        h('button', {
          type: 'button', class: '-m-1 rounded p-1', 'aria-label': tx('Cerrar aviso'), onclick: () => element.replaceChildren(),
        }, icon('close', 'size-4'))));
    }
    return { element, show };
  }

  /**
   * Zona de carga + opciones + lista + barra de acción.
   *
   * config:
   *   kinds         formatos admitidos (claves de FORMATS)
   *   noun          ['imagen', 'imágenes']
   *   inspect(item) valida el archivo; devuelve { detail, thumb? } o lanza UserError
   *   options       elemento con los ajustes (opcional)
   *   sortable      permite reordenar
   *   renderResult(item)  contenido extra de la fila (opcional)
   *   getBar()      { title, detail, button? } para la barra cuando no hay tarea en curso
   *   getDocument() { blob, name } con el documento único que resulta, si ya existe (opcional)
   *   pagePicker    { title(nombre), hint } para elegir páginas de cada PDF (opcional)
   *   onChange()    la lista cambió: los resultados previos ya no valen
   */
  function createWorkspace(config) {
    const items = [];
    let locked = false;
    let progressVisible = false;
    let cancelable = false;
    let cancelled = false;
    let savedName = null;
    let draggedId = null;
    let inspection = Promise.resolve();

    // --- Estructura fija -------------------------------------------------
    const dropzone = createDropzone({ kinds: config.kinds, onFiles: (files) => addFiles(files) });
    const notice = createNotice();
    const showErrors = notice.show;
    const options = config.options && h('div', { class: 'tarjeta p-4 sm:p-5' }, config.options);
    const summary = h('p', { class: 'text-sm text-muted tabular-nums' });
    const list = h('ul', { class: 'tarjeta divide-y divide-line overflow-hidden' });
    const listSection = h('div', {},
      h('div', { class: 'mb-2 flex items-center justify-between gap-3' },
        summary,
        h('button', { type: 'button', class: `${BUTTON} px-2 py-1 text-sm text-muted hover:text-ink`, onclick: clear }, tx('Vaciar lista'))),
      list);
    const announcer = h('p', { class: 'sr-only', 'aria-live': 'polite' });

    const barTitle = h('p', { class: 'truncate font-medium' });
    const barDetail = h('p', { class: 'truncate text-sm text-muted tabular-nums' });
    const barButton = h('div', { class: 'flex shrink-0 gap-2 max-sm:w-full max-sm:flex-col' });
    const progressFill = h('div', { class: 'h-full w-full origin-left bg-accent transition-transform duration-200' });
    const progress = h('div', {
      class: 'absolute inset-x-0 top-0 h-1 overflow-hidden bg-line',
      role: 'progressbar', 'aria-label': tx('Progreso'), 'aria-valuemin': 0, 'aria-valuemax': 100,
    }, progressFill);
    const bar = h('div', {
      class: 'sticky bottom-20 z-10 overflow-hidden rounded-2xl border border-line bg-surface p-3 shadow-lg sm:p-4 md:bottom-4',
    },
      progress,
      h('div', { class: 'flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap' },
        h('div', { class: 'min-w-0 max-sm:w-full', role: 'status' }, barTitle, barDetail),
        barButton));

    const preview = Caja.createPreview();
    const mainColumn = h('div', { class: 'min-w-0 space-y-5' }, dropzone.element, notice.element, options, listSection, bar, announcer);
    const sideColumn = h('div', { class: 'min-w-0 self-start min-[1100px]:sticky min-[1100px]:top-6' });
    const element = h('div', { class: 'min-[1100px]:data-filled:grid min-[1100px]:data-filled:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] min-[1100px]:data-filled:gap-6' }, mainColumn, sideColumn);
    // Al lado si hay sitio; si no, entre la lista y la barra de acción.
    const isWide = window.matchMedia('(min-width: 1100px)');
    const placePreview = () => (isWide.matches ? sideColumn.append(preview.element) : bar.before(preview.element));
    isWide.addEventListener('change', placePreview);
    placePreview();
    let selectedId = null;

    // --- Lista de archivos -----------------------------------------------
    const ready = () => items.filter((item) => item.state === 'ready');
    const isReading = () => items.some((item) => item.state === 'reading');

    async function addFiles(files) {
      if (locked || !files.length) return;
      const rejected = [];
      const added = [];
      for (const file of files) {
        try {
          const kind = await Caja.identify(file, config.kinds);
          added.push({ id: nextId++, file, kind, state: 'reading' });
        } catch (error) {
          rejected.push(Caja.errorMessage(error, tx`No se pudo leer «${file.name}».`));
        }
      }
      showErrors(rejected);
      if (!added.length) return;
      items.push(...added);
      changed();
      // De uno en uno: decodificar muchas fotos a la vez agota la memoria.
      for (const item of added) inspection = inspection.then(() => inspect(item));
      for (const item of added) inspection = inspection.then(() => addThumb(item));
    }

    async function inspect(item) {
      if (!items.includes(item)) return;
      try {
        if (item.kind === 'pdf') item.file = await Caja.openProtected(item.file);
        const { detail, thumb, pageCount } = await config.inspect(item);
        item.detail = detail;
        item.pageCount = pageCount;
        item.pages = null; // Todas
        if (thumb && items.includes(item)) item.thumbUrl = URL.createObjectURL(thumb);
        item.state = 'ready';
      } catch (error) {
        item.state = 'error';
        item.error = Caja.errorMessage(error, tx('No se pudo leer el archivo.'));
      }
      changed();
    }

    /** La primera página como miniatura; si falla, se queda el icono. */
    async function addThumb(item) {
      if (item.kind !== 'pdf' || item.state !== 'ready' || !items.includes(item)) return;
      try {
        const thumb = await Caja.pdfThumb(item.file);
        if (!items.includes(item)) return;
        item.thumbUrl = URL.createObjectURL(thumb);
        render();
      } catch (error) {
        console.warn('Sin miniatura:', error);
      }
    }

    // --- Vista previa -----------------------------------------------------
    function updatePreview() {
      if (progressVisible) return; // Al terminar se muestra el resultado.
      const available = ready();
      const item = available.find(({ id }) => id === selectedId) || available[0];
      selectedId = item?.id ?? null;
      const whole = config.getDocument?.();
      if (!item) { preview.show(null); return; }
      const views = [{ label: 'Original', files: [item] }];
      if (item.result) views.push({ label: tx('Resultado'), files: Caja.describeResult(item.result) });
      if (whole) views.push({ label: tx('PDF final'), files: Caja.describeResult(whole) });
      preview.show({ id: String(item.id), title: item.file.name, views });
    }

    function selectItem(item) {
      if (progressVisible) return;
      if (item.state !== 'ready' || item.id === selectedId) return;
      selectedId = item.id;
      render();
    }

    /** Abre el resultado de un archivo por una de sus páginas. */
    function showResult(item, page) {
      if (progressVisible) return;
      selectedId = item.id;
      render();
      preview.openLast(page);
      if (!isWide.matches) preview.element.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    function discard(item) {
      if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
    }

    function remove(item) {
      items.splice(items.indexOf(item), 1);
      discard(item);
      changed();
    }

    function clear() {
      items.splice(0).forEach(discard);
      showErrors([]);
      changed();
      dropzone.input.focus();
    }

    function move(item, target) {
      const from = items.indexOf(item);
      if (target < 0 || target >= items.length || target === from) return;
      items.splice(from, 1);
      items.splice(target, 0, item);
      announcer.textContent = tx`${item.file.name}: posición ${target + 1} de ${items.length}`;
      changed();
    }

    async function pickPages(item) {
      if (locked) return;
      const { title, hint } = config.pagePicker;
      const touched = await Caja.askPages(item, ready(), { file: item.file, title: title(item.file.name), hint });
      if (touched.length) changed();
    }

    function changed() {
      savedName = null;
      config.onChange?.();
      render();
    }

    // --- Arrastrar para reordenar ----------------------------------------
    function dropIndex(event, row, item) {
      const { top, height } = row.getBoundingClientRect();
      const after = event.clientY > top + height / 2;
      return { after, index: items.indexOf(item) + (after ? 1 : 0) };
    }

    function clearDropMarks() {
      list.querySelectorAll('[data-drop]').forEach((row) => row.removeAttribute('data-drop'));
    }

    function makeDraggable(row, item) {
      row.draggable = true;
      row.addEventListener('dragstart', (event) => {
        draggedId = item.id;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', item.file.name);
        row.classList.add('opacity-40');
      });
      row.addEventListener('dragend', () => {
        draggedId = null;
        row.classList.remove('opacity-40');
        clearDropMarks();
      });
      row.addEventListener('dragover', (event) => {
        if (draggedId === null) return;
        event.preventDefault();
        clearDropMarks();
        row.dataset.drop = dropIndex(event, row, item).after ? 'after' : 'before';
      });
      row.addEventListener('drop', (event) => {
        const dragged = items.find(({ id }) => id === draggedId);
        if (!dragged) return;
        event.preventDefault();
        const { index } = dropIndex(event, row, item);
        move(dragged, index > items.indexOf(dragged) ? index - 1 : index);
      });
    }

    // --- Pintado ----------------------------------------------------------
    function renderRow(item, index) {
      const { name, size } = item.file;
      const action = (key, iconName, label, onclick, disabled, extra = '') => h('button', {
        type: 'button', class: `${ICON_BUTTON} ${extra}`, 'aria-label': `${label} ${name}`, title: label,
        'data-key': `${key}-${item.id}`, onclick, disabled,
      }, icon(iconName));

      const meta = item.state === 'reading'
        ? tx('Leyendo…')
        : [Caja.FORMATS[item.kind].label, formatBytes(size), item.detail].filter(Boolean).join(' · ');

      const below = item.state === 'ready' && config.renderBelow?.(item);
      const row = h('li', {
        'data-selected': item.id === selectedId && items.length > 1,
        onclick: (event) => { if (event.target.closest('button')) return;
          selectItem(item);
          if (!isWide.matches) preview.element.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        },
        class: 'relative flex flex-wrap items-center gap-3 px-3 py-3 transition-colors data-selected:bg-soft data-[drop=after]:shadow-[inset_0_-3px_var(--accent)] data-[drop=before]:shadow-[inset_0_3px_var(--accent)] sm:px-4',
      },
        config.sortable && h('span', { class: 'flex shrink-0 cursor-grab items-center text-muted max-sm:hidden' },
          icon('grip'), h('span', { class: 'w-6 text-center text-sm tabular-nums' }, String(index + 1))),
        item.thumbUrl
          ? h('img', { src: item.thumbUrl, alt: '', draggable: 'false', class: 'size-12 shrink-0 rounded-lg border border-line bg-white object-cover object-top' })
          : h('span', { class: `grid size-12 shrink-0 place-items-center rounded-lg ${Caja.tint(item.kind)}` }, icon('file')),
        h('div', { class: 'min-w-0 flex-1' },
          h('p', { class: 'truncate text-sm font-medium', title: name }, name),
          item.state === 'error'
            ? h('p', { class: 'text-sm text-danger' }, item.error)
            : h('p', { class: 'truncate text-sm text-muted tabular-nums' }, meta),
          item.failure && h('p', { class: 'text-sm text-danger' }, item.failure),
          item.state === 'ready' && config.pagePicker && item.pageCount > 1 && h('div', { class: 'mt-1.5 flex' },
            Caja.pagesButton({ count: item.pageCount, pages: item.pages, 'data-key': `pages-${item.id}`, onclick: () => pickPages(item) })),
          item.state === 'ready' && config.renderResult?.(item)),
        h('div', { class: 'flex shrink-0 items-center' },
          item.state === 'ready' && items.length > 1 && action('view', 'eye', tx('Ver'), () => { selectItem(item); preview.element.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, false, 'max-sm:hidden'),
          // Con un solo archivo y sus partes a la vista, ya lo hace el botón grande.
          item.result && !(below && items.length === 1) && action('save', 'save', tx('Guardar'), () => saveResults(workspace, item.result.files || [item.result], `${Caja.baseName(name)}.zip`)),
          config.sortable && action('up', 'up', tx('Subir'), () => move(item, index - 1), index === 0),
          config.sortable && action('down', 'down', tx('Bajar'), () => move(item, index + 1), index === items.length - 1),
          action('remove', 'close', tx('Quitar'), () => remove(item))),
        below && h('div', { class: 'w-full min-w-0 border-t border-line pt-3' }, below));

      if (config.sortable && items.length > 1) makeDraggable(row, item);
      return row;
    }

    function renderBar() {
      progress.hidden = !progressVisible;
      if (progressVisible) {
        barButton.hidden = !cancelable;
        barButton.replaceChildren(h('button', {
          type: 'button', class: SECONDARY, 'data-key': 'cancel', onclick: () => { cancelled = true; },
        }, tx('Cancelar')));
        return;
      }
      const reading = isReading();
      const { title, button, ...bar } = config.getBar();
      const detail = savedName ? tx`Guardado: ${savedName}` : bar.detail;
      barTitle.textContent = reading ? tx('Leyendo archivos…') : title;
      barDetail.textContent = reading ? '' : detail || '';
      barButton.hidden = !button;
      // Ya guardado, lo normal es terminar: se ofrece dejar la herramienta vacía.
      const finish = savedName && h('button', { type: 'button', class: SECONDARY, 'data-key': 'finish', onclick: clear },
        icon('close'), items.length > 1 ? tx('Vaciar lista') : tx('Quitar archivo'));
      barButton.replaceChildren(finish || '', button ? h('button', {
        type: 'button', class: PRIMARY, 'data-key': 'primary', onclick: button.onClick, disabled: reading || button.disabled,
      }, icon(button.icon), button.label) : '');
    }

    function render() {
      const focusKey = element.contains(document.activeElement) && document.activeElement.dataset.key;
      const hasItems = items.length > 0;
      const total = items.reduce((sum, { file }) => sum + file.size, 0);

      dropzone.setCompact(hasItems, hasItems ? tx('Añadir más archivos') : tx('Arrastra tus archivos aquí o haz clic para elegirlos'));
      summary.textContent = `${plural(items.length, ...config.noun)} · ${formatBytes(total)}`;
      if (options) options.hidden = !hasItems;
      listSection.hidden = !hasItems;
      bar.hidden = !hasItems;
      element.toggleAttribute('data-filled', ready().length > 0);
      updatePreview();
      list.replaceChildren(...items.map(renderRow));
      for (const part of [dropzone.element, options, listSection]) if (part) part.inert = locked;
      // Con la lista vacía la barra está oculta (y la herramienta puede no existir aún).
      if (hasItems) renderBar();

      // Redibujar destruye los botones: devuelve el foco al equivalente.
      if (focusKey) restoreFocus(focusKey);
    }

    function restoreFocus(key) {
      const find = (wanted) => element.querySelector(`[data-key="${wanted}"]:not(:disabled)`);
      const [action, id] = key.split('-');
      const opposite = { up: 'down', down: 'up' }[action];
      (find(key) || (opposite && find(`${opposite}-${id}`)))?.focus({ preventScroll: true });
    }

    /** Actualiza la barra (0–1) y cede el hilo. Lanza Cancelled si se pulsó «Cancelar». */
    async function report(fraction, detail) {
      const percent = Math.round(fraction * 100);
      progressFill.style.transform = `scaleX(${fraction})`;
      progress.setAttribute('aria-valuenow', percent);
      barTitle.textContent = tx`Procesando… ${percent} %`;
      barDetail.textContent = detail || '';
      await Caja.yieldToUi();
      if (cancelled) throw new Cancelled();
    }

    /** Ejecuta una tarea con progreso. `lock` impide tocar la lista mientras. */
    async function run(task, { lock = true, canCancel = false } = {}) {
      locked = lock;
      cancelable = canCancel;
      cancelled = false;
      progressVisible = true;
      if (lock) showErrors([]);
      render();
      try {
        await report(0);
        await task(report);
      } catch (error) {
        if (!(error instanceof Cancelled)) showErrors([Caja.errorMessage(error, tx('Algo falló al procesar los archivos. Prueba con menos archivos o con otros más pequeños.'))]);
      } finally {
        locked = false;
        progressVisible = false;
        render();
      }
    }

    /** Nombre del archivo guardado, o null cuando los resultados dejan de valer. */
    function setSaved(name) {
      savedName = name;
    }

    function setDragging(active) {
      dropzone.setDragging(active && !locked);
    }

    const workspace = { element, items, ready, isReading, addFiles, render, run, setDragging, setSaved, showResult };
    render();
    return workspace;
  }

  /** Guarda los resultados donde se elija: suelto si hay uno, en ZIP si hay varios. */
  async function saveResults(workspace, results, zipName = '') {
    const isSingle = results.length === 1;
    const target = await Caja.chooseTarget(isSingle ? results[0].name : zipName);
    if (!target) return;
    await workspace.run(async (report) => {
      const blob = isSingle
        ? results[0].blob
        : await Caja.createZip(results, (fraction) => { report(fraction, tx('Creando el ZIP')); });
      await target.write(blob);
      workspace.setSaved(target.name);
    });
  }

  /**
   * Herramienta por lotes: elegir archivos, pulsar un botón y guardar.
   *
   * config: además de lo que admite createWorkspace,
   *   action()              { label, icon, title?, disabled? } del botón principal; `title` dice qué falta
   *   process(item, report) devuelve { blob, name, text } o { files, text }
   *   zipName, canCancel
   *   renderBelow(archivo)  algo más ancho debajo de su fila
   *   describeDone(files)   { title, detail, label } de la barra al terminar
   *   resultPicker          como `pagePicker`, pero sobre el PDF ya creado. Pide que
   *                         `process` devuelva también { pageCount, describe(páginas, blob) }
   */
  function createBatchTool({ action, process, zipName, canCancel, resultPicker, describeDone, ...config }) {
    let finished = false;

    async function pickResultPages({ file, result }) {
      const done = workspace.ready().flatMap((item) => (item.result ? [item.result] : []));
      const touched = await Caja.askPages(result, done, { file: result.whole, title: resultPicker.title(file.name), hint: resultPicker.hint });
      if (!touched.length) return;
      workspace.setSaved(null);
      await workspace.run(async (report) => {
        for (const [i, one] of touched.entries()) {
          await report(i / touched.length, one.name);
          one.blob = one.pages ? await Caja.keepPages(one.whole, one.pages) : one.whole;
          one.text = one.describe(one.pages ? one.pages.length : one.pageCount, one.blob);
        }
      });
    }

    function invalidate() {
      finished = false;
      for (const item of workspace.items) {
        item.result = null;
        item.failure = null;
      }
    }

    /** Todos los archivos generados; en carpetas si cada entrada produce varios. */
    function outputs(done) {
      return done.flatMap(({ file, result }) => {
        if (!result.files) return [result];
        const folder = done.length > 1 && result.files.length > 1 ? `${Caja.baseName(file.name)}/` : '';
        return result.files.map(({ blob, name }) => ({ blob, name: folder + name }));
      });
    }

    function start() {
      workspace.run(async (report) => {
        invalidate();
        const items = workspace.ready();
        for (const [index, item] of items.entries()) {
          const reportItem = (fraction, detail) => report((index + fraction) / items.length, detail || item.file.name);
          await reportItem(0);
          try {
            item.result = await process(item, reportItem);
            if (resultPicker) Object.assign(item.result, { whole: item.result.blob, pages: null });
          } catch (error) {
            if (error instanceof Cancelled) throw error;
            // Un archivo fallido no debe detener el resto del lote.
            item.failure = Caja.errorMessage(error, tx('No se pudo procesar este archivo.'));
          }
        }
        finished = true;
      }, { canCancel });
    }

    const workspace = createWorkspace({
      ...config,
      onChange: invalidate,
      renderResult: ({ result, ...item }) => result && h('div', {},
        result.text && h('p', { class: 'text-sm text-accent tabular-nums' }, result.text),
        resultPicker && result.pageCount > 1 && h('div', { class: 'mt-1.5 flex' },
          Caja.pagesButton({ count: result.pageCount, pages: result.pages, 'data-key': `pages-${item.id}`, onclick: () => pickResultPages({ result, ...item }) })),
        config.renderExtra?.({ result, ...item })),
      getBar: () => {
        const items = workspace.ready();
        const done = items.filter((item) => item.result);
        if (finished && done.length) {
          const failed = items.length - done.length;
          const files = outputs(done);
          const own = describeDone?.(files);
          return {
            title: own?.title || plural(done.length, `${config.noun[0]} ${config.done[0]}`, `${config.noun[1]} ${config.done[1]}`),
            detail: failed ? tx`${plural(failed, tx('falló'), tx('fallaron'))}; revisa la lista` : own?.detail || '',
            button: {
              label: own?.label || tx('Guardar cambios'), icon: 'save',
              onClick: () => saveResults(workspace, files, zipName),
            },
          };
        }
        const { title, ...button } = action();
        return {
          title: items.length ? title || tx('Listo para empezar') : tx('No hay archivos válidos en la lista'),
          button: { ...button, disabled: !items.length || button.disabled, onClick: start },
        };
      },
    });

    /** Llamar cuando cambie un ajuste: descarta los resultados anteriores. */
    workspace.reset = () => { invalidate(); workspace.setSaved(null); workspace.render(); };
    return workspace;
  }

  Object.assign(Caja, {
    segmented, textField, createDropzone, createNotice, createWorkspace, createBatchTool, saveResults,
    styles: { BUTTON, PRIMARY, SECONDARY, ICON_BUTTON },
  });
})(window.Caja);
