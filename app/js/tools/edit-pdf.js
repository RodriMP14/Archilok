/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Herramienta «Editar PDF»: pantalla e interacción.
 * La geometría de los elementos y el guardado están en `pdf-editor.js`.
 */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, icon, plural, styles, FONTS, LINE_HEIGHT, HIGHLIGHT_OPACITY, NUMBER_FORMATS, NUMBER_MARGIN, localToPdf, objectPath, linePath, runningPlaces } = Caja;

  const MAX_HISTORY = 60;
  const ZOOMS = [1, 1.5, 2, 3];
  const EMPTY_TEXT = tx('Arrastra un PDF aquí o haz clic para elegirlo');

  /** Modos: qué hace el puntero sobre la página. `style`: ajustes que comparte. */
  const MODES = {
    select: { hint: tx('Toca un elemento añadido para moverlo o cambiarlo.') },
    edit: { hint: tx('Toca un texto para reescribirlo, o una línea vacía (____) para escribir encima. La letra puede variar un poco.') },
    text: { style: 'text', cursor: 'text', hint: tx('Toca el lugar donde quieras escribir. Si es una línea, el texto se apoya en ella.') },
    date: { style: 'text', cursor: 'text', hint: tx('Toca donde quieras poner la fecha de hoy.') },
    find: { hint: tx('Escribe lo que buscas. Un texto partido en dos líneas no se encuentra, y uno más largo que el original puede salirse de su sitio.') },
    marker: { style: 'marker', drag: true, hint: tx('Pasa el resaltador a mano sobre lo que quieras destacar. Sirve también en escaneos.') },
    note: { cursor: 'crosshair', hint: tx('Toca donde quieras la nota. Quien abra el PDF la leerá al pulsar el icono.') },
    dot: { style: 'check', cursor: 'crosshair', hint: tx('Toca donde quieras el punto, por ejemplo en un círculo de opciones.') },
    table: { style: 'table', drag: true, hint: tx('Arrastra para dibujar la tabla; después escribe en ella con «Añadir texto».') },
    stamp: { style: 'stamp', cursor: 'crosshair', hint: tx('Elige o escribe el sello y toca donde quieras ponerlo.') },
    link: { drag: true, hint: tx('Arrastra sobre el texto o la imagen que deba abrir una página web o un correo.') },
    crop: { drag: true, hint: tx('Arrastra sobre la parte que quieras conservar. Lo de fuera deja de verse, pero sigue dentro del archivo.') },
    redact: { drag: true, hint: tx('Arrastra sobre los datos que deban desaparecer. Al guardar, esta página se convierte en imagen y lo censurado ya no se puede recuperar.') },
    highlight: { style: 'highlight', drag: true, hint: tx('Arrastra sobre lo que quieras resaltar.') },
    underline: { style: 'mark', drag: true, hint: tx('Arrastra sobre el texto que quieras subrayar.') },
    strike: { style: 'mark', drag: true, hint: tx('Arrastra sobre el texto que quieras tachar.') },
    check: { style: 'check', cursor: 'crosshair', hint: tx('Toca donde quieras la marca, por ejemplo en una casilla.') },
    cross: { style: 'check', cursor: 'crosshair', hint: tx('Toca donde quieras la marca, por ejemplo en una casilla.') },
    draw: { style: 'draw', drag: true, hint: tx('Dibuja con el ratón, el dedo o un lápiz.') },
    line: { style: 'shape', drag: true, hint: tx('Arrastra de un extremo al otro.') },
    arrow: { style: 'shape', drag: true, hint: tx('Arrastra desde el inicio hasta la punta.') },
    rect: { style: 'shape', drag: true, hint: tx('Arrastra para dibujar el rectángulo.') },
    ellipse: { style: 'shape', drag: true, hint: tx('Arrastra para dibujar la elipse.') },
    erase: { cursor: 'crosshair', hint: tx('Toca un texto, imagen o dibujo del documento para borrarlo de verdad. No se borra lo que hay debajo.') },
    cover: { style: 'cover', drag: true, hint: tx('Arrastra para tapar una zona. Solo la oculta a la vista: el contenido original sigue dentro del archivo.') },
  };
  const FONT_LABELS = { sans: 'Arial', serif: 'Times', mono: 'Courier' };
  const NUMBER_POSITIONS = {
    'bottom-center': tx('Abajo, centro'), 'bottom-right': tx('Abajo, derecha'), 'bottom-left': tx('Abajo, izquierda'),
    'top-center': tx('Arriba, centro'), 'top-right': tx('Arriba, derecha'), 'top-left': tx('Arriba, izquierda'),
  };
  const STAMPS = [tx('APROBADO'), tx('PAGADO'), tx('RECIBIDO'), tx('REVISADO'), tx('URGENTE'), tx('BORRADOR'), tx('COPIA'), tx('CONFIDENCIAL'), tx('ANULADO')];
  const ALIGNMENTS = { left: tx('Izquierda'), center: tx('Centro'), right: tx('Derecha') };
  // Al redimensionar conservan su proporción.
  const PROPORTIONAL = ['image', 'draw', 'stamp'];

  const measure = document.createElement('canvas').getContext('2d');
  function textWidth(text, size, css, bold = false) {
    measure.font = `${bold ? 700 : 400} ${size}px ${css}`;
    return measure.measureText(text).width;
  }
  const stampBox = ({ text, size }) => ({ width: textWidth(text, size, FONTS.sans.css, true) + size * 1.2, height: size * 1.7 });

  /** Posiciones en las que aparece `term`, sin distinguir mayúsculas. */
  function occurrences(text, term) {
    const [where, what] = [text.toLowerCase(), term.toLowerCase()];
    const found = [];
    for (let at = where.indexOf(what); what && at >= 0; at = where.indexOf(what, at + what.length)) found.push(at);
    return found;
  }

  // Trazos de las marcas de casilla, en una caja de 14 × 12.
  const CHECK_STROKES = { check: [[[0, 7], [5, 12], [14, 0]]], cross: [[[1, 0], [13, 12]], [[13, 0], [1, 12]]] };

  let nextId = 1;

  function create() {
    let docs = new Map(); // origen -> { file, reader, cleaner }
    let pages = []; // [{ origin, source, rotation, objects, erased, crop, skip }]; `skip`: qué no lleva esa página
    let numbering = null; // { format, position, size, start }
    let running = null; // { header, footer, align, size }
    let watermark = null; // { text, size, color, opacity, turn }
    let clipboard = null; // Elemento copiado, para pegarlo en cualquier página
    let search = { key: '', hits: [], index: -1 };
    let segmentCache = new Map(); // Textos de cada página, para buscar
    let current = 0;
    let mode = 'edit';
    let tab = 'texto';
    let selectedId = null;
    let editingId = null;
    let zoom = 1;
    let past = [];
    let future = [];
    let stateId = 0; // Identifica el estado actual, para saber si está guardado
    let savedId = 0;
    let lastState = 0;
    let view = null; // { viewport, base, canvas, scale, segments }

    const imageUrls = []; // De las imágenes añadidas; siguen valiendo al deshacer
    let renderToken = 0;
    let drawing = Promise.resolve(); // Las páginas se dibujan de una en una
    let busy = false;
    let message = '';
    let savedName = '';
    const draft = Caja.createDraft('editar-pdf');
    let draftTimer = null;
    let target = null; // Archivo elegido la primera vez; después se guarda directamente en él
    const defaults = {
      text: { size: 14, color: '#000000', font: 'sans' }, cover: { color: '#ffffff' }, highlight: { color: '#ffe14d' },
      mark: { color: '#d92d20', stroke: 1.5 }, check: { color: '#111827', stroke: 2 },
      draw: { color: '#1a3fae', stroke: 2 }, shape: { color: '#d92d20', stroke: 2, fill: false },
      marker: { color: '#ffe14d', stroke: 12 }, table: { color: '#111827', stroke: 1, rows: 4, cols: 3 },
      stamp: { text: tx('APROBADO'), color: '#b42318', size: 24 },
    };

    const mainFile = () => docs.get('main')?.file;
    const isUnsaved = () => stateId !== savedId;

    // --- Estructura -------------------------------------------------------
    const dropzone = Caja.createDropzone({ kinds: ['pdf'], multiple: false, onFiles: open });
    const notice = Caja.createNotice();
    const filePicker = (accept, onPick) => {
      const input = h('input', {
        type: 'file', class: 'hidden', accept,
        onchange: () => { const [picked] = input.files; input.value = ''; if (picked) onPick(picked); },
      });
      return input;
    };
    const imageInput = filePicker(Caja.IMAGE_KINDS.map((kind) => Caja.FORMATS[kind].accept).join(','), addImage);
    const pdfInput = filePicker(Caja.FORMATS.pdf.accept, addPdf);

    // `mode` activa un modo; `run` hace algo en el momento. DIVIDER separa las que se parecen.
    const DIVIDER = {};
    const divider = () => h('span', { class: 'mx-1 h-6 w-px shrink-0 self-center bg-line max-sm:hidden', 'aria-hidden': 'true' });
    const TABS = [
      { id: 'texto', label: tx('Texto'), tools: [
        { mode: 'edit', label: tx('Editar texto'), icon: 'textEdit' }, { mode: 'text', label: tx('Añadir texto'), icon: 'textAdd' },
        { mode: 'date', label: tx('Fecha'), icon: 'calendar' }, { mode: 'find', label: tx('Buscar y reemplazar'), icon: 'search' },
      ] },
      { id: 'marcar', label: tx('Marcar'), tools: [
        { mode: 'highlight', label: tx('Resaltar'), icon: 'highlight' }, { mode: 'marker', label: tx('Resaltar a mano'), icon: 'marker' }, { mode: 'underline', label: tx('Subrayar'), icon: 'underline' },
        { mode: 'strike', label: tx('Tachar'), icon: 'strike' }, DIVIDER, { mode: 'check', label: tx('Visto'), icon: 'check' }, { mode: 'cross', label: tx('Cruz'), icon: 'close' },
        { mode: 'dot', label: tx('Punto'), icon: 'dot' }, DIVIDER, { mode: 'note', label: tx('Nota'), icon: 'note' },
      ] },
      { id: 'dibujar', label: tx('Dibujar'), tools: [
        { mode: 'draw', label: tx('A mano'), icon: 'pen' }, { mode: 'line', label: tx('Línea'), icon: 'line' }, { mode: 'arrow', label: tx('Flecha'), icon: 'arrow' },
        { mode: 'rect', label: tx('Rectángulo'), icon: 'rect' }, { mode: 'ellipse', label: tx('Elipse'), icon: 'ellipse' },
        DIVIDER, { mode: 'table', label: tx('Tabla'), icon: 'table' },
      ] },
      { id: 'insertar', label: tx('Insertar'), tools: [
        { run: () => placeSignature(false), label: tx('Firma'), icon: 'pen' }, { run: () => placeSignature(true), label: tx('Firma nueva'), icon: 'edit', when: () => Caja.savedSignature() },
        DIVIDER, { run: () => imageInput.click(), label: tx('Imagen'), icon: 'image' },
        { mode: 'stamp', label: tx('Sello'), icon: 'stamp' }, { mode: 'link', label: tx('Enlace'), icon: 'link' },
        { run: toggleWatermark, label: tx('Marca de agua'), icon: 'drop', pressed: () => Boolean(watermark) },
      ], hint: tx('La firma y la imagen se colocan en el centro; después puedes moverlas y cambiar su tamaño. La marca de agua sale en todas las páginas, salvo que elijas otras.') },
      { id: 'quitar', label: tx('Quitar'), tools: [
        { mode: 'erase', label: tx('Borrar contenido'), icon: 'eraser' }, { mode: 'cover', label: tx('Tapar'), icon: 'cover' },
        { mode: 'redact', label: tx('Censurar'), icon: 'censor' },
      ] },
      { id: 'paginas', label: tx('Páginas'), tools: [
        { run: organize, label: tx('Organizar'), icon: 'grid' }, { run: duplicatePage, label: tx('Duplicar'), icon: 'copy' }, { run: addBlankPage, label: tx('En blanco'), icon: 'pageBlank' },
        { run: () => pdfInput.click(), label: tx('Añadir otro PDF'), icon: 'pageAdd' }, DIVIDER, { run: extractPage, label: tx('Extraer página'), icon: 'extract' },
        { run: extractSome, label: tx('Extraer varias'), icon: 'extract', when: () => pages.length > 1 },
        DIVIDER, { run: toggleNumbering, label: tx('Numerar'), icon: 'number', pressed: () => Boolean(numbering) },
        { run: toggleRunning, label: tx('Encabezado y pie'), icon: 'header', pressed: () => Boolean(running) }, { mode: 'crop', label: tx('Recortar'), icon: 'crop' },
      ], hint: tx('Las páginas nuevas se añaden detrás de la actual.') },
    ];

    const TOOL = `${styles.BUTTON} shrink-0 px-2.5 py-1.5 text-sm text-muted hover:bg-page hover:text-ink aria-pressed:bg-soft aria-pressed:text-accent`;
    const moveButton = h('button', { type: 'button', class: TOOL, 'data-tool': tx('Mover'), onclick: () => setMode('select') }, icon('pointer'), tx('Mover'));
    const tabButtons = TABS.map((entry) => h('button', {
      type: 'button', 'data-tab': entry.id,
      class: 'shrink-0 rounded-md px-3 py-1.5 text-sm text-muted transition-colors hover:text-ink aria-pressed:bg-surface aria-pressed:font-medium aria-pressed:text-ink aria-pressed:shadow-sm',
      onclick: () => openTab(entry),
    }, entry.label));
    const toolRow = h('div', { class: 'flex flex-wrap gap-1 px-2 py-1.5' });
    const hint = h('p', { class: 'text-sm text-muted text-pretty', 'aria-live': 'polite' });
    const properties = h('div', { class: 'flex flex-wrap items-center gap-x-3 gap-y-2 text-sm empty:hidden' });
    const history = h('div', { class: 'ml-auto flex' });
    const toolbar = h('div', { class: 'tarjeta divide-y divide-line md:sticky md:top-2 md:z-10 md:shadow-md' },
      h('div', { class: 'flex flex-wrap items-center gap-2 p-2' }, h('div', { class: 'flex flex-wrap gap-1 rounded-lg bg-page p-1' }, tabButtons), history),
      toolRow,
      h('div', { class: 'flex min-h-13 flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2' }, hint, properties));

    const canvasHolder = h('div', { class: 'absolute inset-0 bg-white' });
    const overlay = h('div', { class: 'absolute top-0 left-0 origin-top-left overflow-hidden' });
    const stage = h('div', { class: 'relative mx-auto shadow-md' }, canvasHolder, overlay);
    const scroller = h('div', { class: 'overflow-auto rounded-xl border border-line bg-page p-2' }, stage);

    const pageLabel = h('span', { class: 'px-1 text-sm tabular-nums', 'aria-live': 'polite' });
    const control = (name, label, onclick) => h('button', {
      type: 'button', class: styles.ICON_BUTTON, 'aria-label': label, title: label, onclick,
    }, icon(name));
    const controls = {
      previous: control('left', tx('Página anterior'), () => showPage(current - 1)),
      next: control('right', tx('Página siguiente'), () => showPage(current + 1)),
      zoomOut: control('zoomOut', tx('Alejar'), () => changeZoom(-1)),
      zoomIn: control('zoomIn', tx('Acercar'), () => changeZoom(1)),
      rotate: control('rotate', tx('Girar página'), rotatePage),
      up: control('up', tx('Adelantar página'), () => movePage(-1)),
      down: control('down', tx('Atrasar página'), () => movePage(1)),
      remove: control('trash', tx('Eliminar página'), removePage),
      undo: control('undo', tx('Deshacer (Ctrl+Z)'), undo),
      redo: control('redo', tx('Rehacer (Ctrl+Y)'), redo),
    };
    history.append(controls.undo, controls.redo);
    const pageBar = h('div', { class: 'flex flex-wrap items-center justify-between gap-2' },
      h('div', { class: 'flex items-center' }, controls.previous, pageLabel, controls.next),
      h('div', { class: 'flex flex-wrap items-center' },
        controls.zoomOut, controls.zoomIn, divider(), controls.rotate, controls.up, controls.down, controls.remove));

    const barTitle = h('p', { class: 'truncate font-medium' });
    const barDetail = h('p', { class: 'truncate text-sm text-muted tabular-nums' });
    const saveButton = h('button', { type: 'button', class: `${styles.PRIMARY} max-sm:w-full`, onclick: save }, icon('save'), tx('Guardar cambios'));
    const closeButton = (props) => h('button', { type: 'button', class: `${styles.SECONDARY} shrink-0`, onclick: closeFile, ...props }, icon('close'), tx('Quitar archivo'));
    const printButton = h('button', { type: 'button', class: `${styles.SECONDARY} shrink-0 max-sm:px-3`, title: tx('Imprimir (Ctrl+P)'), onclick: print }, icon('print'), h('span', { class: 'max-sm:sr-only' }, tx('Imprimir')));
    const heading = h('div', { class: 'flex items-center justify-between gap-3 max-sm:flex-wrap' },
      h('div', { class: 'min-w-0 flex-1 max-sm:basis-full', role: 'status' }, barTitle, barDetail),
      printButton,
      closeButton({ 'data-close': 'arriba' }),
      h('button', { type: 'button', class: `${styles.SECONDARY} shrink-0`, onclick: () => dropzone.input.click() }, tx('Abrir otro')));
    const saveTitle = h('p', { class: 'truncate font-medium', role: 'status' });
    const closeSaved = closeButton({ 'data-close': 'guardado' });
    const saveBar = h('div', {
      class: 'sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-3 shadow-lg sm:flex-nowrap md:bottom-4',
    }, saveTitle, h('div', { class: 'flex shrink-0 gap-2 max-sm:w-full max-sm:flex-col' }, closeSaved, saveButton));
    const editor = h('div', { class: 'space-y-4 [overflow-anchor:none]', hidden: true }, heading, toolbar, pageBar, scroller, saveBar);
    const element = h('div', { class: 'space-y-5' }, dropzone.element, notice.element, imageInput, pdfInput, editor);
    dropzone.setCompact(false, EMPTY_TEXT);

    /** Durante una tarea no se cambia de página ni se mueven: trabaja sobre la que está abierta. */
    function setBusy(value) {
      busy = value;
      pageBar.inert = value;
    }

    /** Con un archivo abierto, el título de la herramienta deja su sitio al documento. */
    function showEditor(visible) {
      editor.hidden = !visible;
      dropzone.element.hidden = visible;
      element.parentElement.toggleAttribute('data-working', visible);
    }

    // --- Estado e historial ---------------------------------------------------
    const page = () => pages[current];
    const selected = () => page()?.objects.find((object) => object.id === selectedId) || null;
    const newPage = (origin, source) => ({ origin, source, rotation: 0, objects: [], erased: [], crop: null, skip: {} });
    const cloneObjects = (objects) => {
      // Un texto y el parche que tapa el original deben seguir emparejados.
      const ids = new Map(objects.map(({ id }) => [id, nextId++]));
      return objects.map((object) => ({ ...object, id: ids.get(object.id), ...(object.owner ? { owner: ids.get(object.owner) } : {}) }));
    };

    const snapshot = () => ({
      stateId, numbering, running, watermark, current,
      pages: pages.map((item) => ({ ...item, objects: item.objects.map((object) => ({ ...object })) })),
    });

    /** Guarda el estado actual para «Deshacer». Llamar antes de modificar. */
    function remember() {
      past.push(snapshot());
      if (past.length > MAX_HISTORY) past.shift();
      future = [];
      lastState += 1;
      stateId = lastState;
      message = '';
      keepDraft();
    }

    // --- Copia por si Archilok se cierra de golpe --------------------------------
    /** Como mucho una vez cada segundo y medio, y nunca en medio de una tarea. */
    function keepDraft() {
      draftTimer ??= setTimeout(() => {
        draftTimer = null;
        if (busy) keepDraft();
        else storeDraft();
      }, 1500);
    }
    // Mover, escribir y cambiar propiedades modifica el elemento sin pasar por el historial.
    for (const type of ['input', 'change', 'pointerup', 'keyup']) element.addEventListener(type, () => { if (isUnsaved()) keepDraft(); });

    function storeDraft() {
      if (!isUnsaved()) return draft.clear();
      const used = new Set(['main', ...pages.map(({ origin }) => origin)]);
      // Lo que tenía contraseña no se deja abierto en el disco.
      if ([...used].some((origin) => docs.get(origin).isPrivate)) return null;
      const stored = new Map([...used].map((origin) => [`doc-${origin}`, docs.get(origin).file]));
      const state = {
        numbering, running, watermark, current,
        pages: pages.map((item) => ({
          ...item,
          objects: item.objects.map(({ url, item: image, ...object }) => {
            if (!image) return object;
            // Las copias de una imagen comparten archivo, y con él la clave.
            const key = `img-${url.split('/').pop()}`;
            stored.set(key, image.file);
            return { ...object, image: { key, kind: image.kind } };
          }),
        })),
      };
      return draft.save(mainFile().name, state, stored);
    }

    /** Vuelve a abrir lo que guardó `storeDraft`. Devuelve si se pudo. */
    async function recover(state, stored) {
      if (busy || (isUnsaved() && !window.confirm(tx('Perderás los cambios que no hayas guardado. ¿Abrir otro PDF?')))) return false;
      setBusy(true);
      notice.show([]);
      dropzone.setCompact(false, tx('Recuperando los cambios…'));
      const loaded = new Map();
      const urls = new Map();
      try {
        for (const [key, file] of stored) if (key.startsWith('doc-')) loaded.set(key.slice(4), await loadDocument(file));
        const objectsOf = async (objects) => {
          const result = [];
          for (const { image, ...object } of objects) {
            if (image) {
              const item = { file: stored.get(image.key), kind: image.kind };
              if (!urls.has(image.key)) urls.set(image.key, URL.createObjectURL(await Caja.withBitmap(item, (bitmap) => Caja.encode(bitmap, 'png'))));
              Object.assign(object, { item, url: urls.get(image.key) });
            }
            nextId = Math.max(nextId, object.id + 1);
            if (object.type !== 'text' || object.replaces || object.text.trim()) result.push(object);
          }
          return result;
        };
        const recovered = [];
        // Los nombres de los PDF añadidos llevan un número: que no se repita.
        for (const origin of loaded.keys()) nextId = Math.max(nextId, (Number(origin.split('-')[1]) || 0) + 1);
        for (const item of state.pages) recovered.push({ ...item, objects: await objectsOf(item.objects) });
        forget();
        docs = loaded;
        pages = recovered;
        ({ numbering, running, watermark } = state);
        imageUrls.push(...urls.values());
        lastState += 1;
        stateId = lastState;
        savedName = '';
        showEditor(true);
        tab = 'texto';
        setMode('edit');
        await showPage(Math.min(state.current, pages.length - 1));
        message = tx('Cambios recuperados. Guárdalos cuando termines.');
        keepDraft();
        return true;
      } catch (error) {
        if (docs !== loaded) {
          loaded.forEach(({ reader }) => reader.destroy());
          urls.forEach((url) => URL.revokeObjectURL(url));
        }
        throw error;
      } finally {
        setBusy(false);
        dropzone.setCompact(false, EMPTY_TEXT);
        refresh();
      }
    }

    function restore(from, to) {
      if (!from.length || busy) return;
      stopEditing();
      if (!from.length) return; // Cerrar un texto vacío ya deshizo ese paso.
      to.push(snapshot());
      ({ stateId, numbering, running, watermark, pages, current } = from.pop());
      selectedId = null;
      message = '';
      keepDraft();
      showPage(current);
    }
    function undo() { restore(past, future); }
    function redo() { restore(future, past); }

    /** Ejecuta una tarea lenta; mientras dura no se admite otra. */
    async function runTask(text, fallback, task) {
      if (busy) return;
      stopEditing();
      setBusy(true);
      notice.show([]);
      message = text;
      refresh();
      message = '';
      try {
        await task();
      } catch (error) {
        notice.show([Caja.errorMessage(error, fallback)]);
        notice.element.scrollIntoView({ block: 'center' });
      } finally {
        setBusy(false);
        refresh();
      }
    }

    /** Cierra los documentos abiertos y olvida todo lo que se hizo en ellos. */
    function forget() {
      docs.forEach(({ reader, cleaner }) => { reader.destroy(); cleaner?.close(); });
      imageUrls.splice(0).forEach((url) => URL.revokeObjectURL(url));
      docs = new Map();
      pages = [];
      numbering = running = watermark = null;
      segmentCache = new Map();
      search = { key: '', hits: [], index: -1 };
      past = [];
      future = [];
      savedId = stateId;
      draft.clear();
      target = null;
      selectedId = null;
      zoom = 1;
    }

    /** Quita el archivo y devuelve su memoria: la herramienta queda como al abrirla. */
    function closeFile() {
      if (busy || !mainFile()) return;
      stopEditing();
      if (isUnsaved() && !window.confirm(tx('Perderás los cambios que no hayas guardado. ¿Quitar el archivo?'))) return;
      renderToken += 1;
      forget();
      freeView();
      view = null;
      overlay.replaceChildren();
      Caja.swapContent(canvasHolder);
      message = savedName = '';
      current = 0;
      notice.show([]);
      showEditor(false);
      dropzone.input.focus();
    }

    async function open([picked]) {
      if (!picked || busy) return;
      if (isUnsaved() && !window.confirm(tx('Perderás los cambios que no hayas guardado. ¿Abrir otro PDF?'))) return;
      setBusy(true);
      notice.show([]);
      dropzone.setCompact(false, tx('Abriendo el PDF…'));
      try {
        const loaded = await loadDocument(picked);
        forget();
        docs = new Map([['main', loaded]]);
        pages = Array.from({ length: loaded.reader.numPages }, (_, source) => newPage('main', source));
        showEditor(true);
        tab = 'texto';
        setMode('edit');
        await showPage(0);
      } catch (error) {
        notice.show([Caja.errorMessage(error, tx('No se pudo abrir este PDF.'))]);
      } finally {
        setBusy(false);
        dropzone.setCompact(false, EMPTY_TEXT);
        refresh(); // La página se dibujó con las herramientas aún desactivadas.
      }
    }

    async function loadDocument(file) {
      await Caja.identify(file, ['pdf']);
      // También comprueba que pdf-lib puede con él: mejor saberlo antes de editar.
      const clear = await Caja.openProtected(file);
      const flat = await Caja.flattenPdf(clear);
      return { file: flat, reader: await Caja.readPdf(flat), cleaner: null, isPrivate: Caja.hadPassword(clear) };
    }

    async function getCleaner(origin) {
      const doc = docs.get(origin);
      doc.cleaner ??= Caja.createPageCleaner(await Caja.openPdf(doc.file));
      return doc.cleaner;
    }

    /** Página de pdf.js, sin lo que se haya borrado. */
    async function readPage({ origin, source, erased }) {
      if (!erased.length) return docs.get(origin).reader.getPage(source + 1);
      return (await (await getCleaner(origin)).openClean(source, new Set(erased))).getPage(1);
    }

    // --- Página -------------------------------------------------------------
    /** Libera el dibujo anterior, salvo que siga a la vista. */
    function freeView() {
      if (view && !view.canvas.isConnected) Caja.freeCanvases(view.canvas);
    }

    async function showPage(index) {
      if (index < 0 || index >= pages.length) return;
      stopEditing();
      current = index;
      selectedId = null;
      renderToken += 1;
      const token = renderToken;
      pageLabel.textContent = tx`Página ${current + 1} de ${pages.length}`;
      overlay.inert = true; // Aún se ve la página anterior: lo que se toque en ella caería en la nueva.
      let canvas = null;
      // Al pasar páginas deprisa solo se dibujan la que ya estaba en marcha y la última.
      const previous = drawing;
      let finish;
      drawing = new Promise((resolve) => { finish = resolve; });
      try {
        await previous;
        if (token !== renderToken) return;
        const pdfPage = await readPage(page());
        if (token !== renderToken) return;
        const rotation = (pdfPage.rotate + page().rotation) % 360;
        const viewport = pdfPage.getViewport({ scale: 1, rotation });
        const available = scroller.clientWidth - 16;
        if (available <= 0) return; // Pestaña oculta: se dibuja al volver a mostrarla.
        const scale = available / viewport.width * zoom;
        canvas = await Caja.renderPage(pdfPage, pdfPage.getViewport({ scale: scale * Math.min(2, window.devicePixelRatio || 1), rotation }));
        if (token !== renderToken) return; // Ya se pidió otra página.
        const [segments, { rules }] = await Promise.all([Caja.readSegments(pdfPage, viewport), Caja.readGraphics(pdfPage, viewport)]);
        const fields = segments.map(Caja.splitBlanks);
        if (token !== renderToken) return;

        canvas.className = 'size-full';
        freeView();
        view = { viewport, base: pdfPage.getViewport({ scale: 1 }), canvas, scale, segments, rules };
        view.texts = fields.flatMap(({ texts }) => texts);
        view.blanks = fields.flatMap(({ blanks }) => blanks);
        Caja.swapContent(canvasHolder, canvas);
        stage.style.width = `${viewport.width * scale}px`;
        stage.style.height = `${viewport.height * scale}px`;
        overlay.style.width = `${viewport.width}px`;
        overlay.style.height = `${viewport.height}px`;
        overlay.style.transform = `scale(${scale})`;
        refresh();
      } catch (error) {
        if (token === renderToken) notice.show([Caja.errorMessage(error, tx('No se pudo mostrar esta página.'))]);
      } finally {
        if (canvas && view?.canvas !== canvas) Caja.freeCanvases(canvas); // No llegó a mostrarse
        if (token === renderToken) overlay.inert = false;
        finish();
      }
    }

    function changeZoom(step) {
      zoom = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + step))];
      showPage(current);
    }

    function rotatePage() {
      stopEditing();
      remember();
      page().rotation = (page().rotation + 90) % 360;
      showPage(current);
    }

    function movePage(step) {
      const to = current + step;
      if (to < 0 || to >= pages.length) return;
      stopEditing();
      remember();
      pages.splice(to, 0, ...pages.splice(current, 1));
      showPage(to);
    }

    function removePage() {
      if (pages.length === 1) return;
      stopEditing();
      remember();
      pages.splice(current, 1);
      showPage(Math.min(current, pages.length - 1));
    }

    function duplicatePage() {
      if (busy) return;
      stopEditing();
      remember();
      pages.splice(current + 1, 0, { ...page(), objects: cloneObjects(page().objects) });
      showPage(current + 1);
    }

    /** Pregunta por páginas del documento tal como está. Devuelve sus índices, o null si se cancela. */
    async function pickPages(options) {
      if (busy) return null;
      stopEditing();
      const answer = await Caja.choosePages({ count: pages.length, openThumbs: async () => ({ draw: (index) => thumbOf(pages[index]), close() {} }), ...options });
      return answer && (answer.pages || pages.map((_, i) => i));
    }

    const TITLES = {
      numbering: tx('¿Qué páginas llevan número?'), running: tx('¿Qué páginas llevan encabezado y pie?'), watermark: tx('¿Qué páginas llevan la marca de agua?'),
    };

    /** Botón con las páginas que llevan número, encabezado o marca de agua. */
    function scopeButton(kind) {
      if (pages.length < 2) return [];
      const included = pages.flatMap(({ skip }, i) => (skip[kind] ? [] : [i]));
      const chosen = included.length === pages.length ? null : included;
      return [Caja.pagesButton({
        count: pages.length, pages: chosen,
        onclick: async () => {
          const wanted = await pickPages({ title: TITLES[kind], pages: chosen });
          if (!wanted) return;
          remember();
          setScope(kind, wanted);
          refresh();
        },
      })];
    }

    function setScope(kind, wanted) {
      pages.forEach((item, i) => { item.skip = { ...item.skip, [kind]: Boolean(wanted) && !wanted.includes(i) }; });
    }

    function insertPages(loaded, chosen = null) {
      const origin = `extra-${nextId++}`;
      docs.set(origin, loaded);
      remember();
      pages.splice(current + 1, 0, ...(chosen || Array.from({ length: loaded.reader.numPages }, (_, i) => i)).map((source) => newPage(origin, source)));
      return showPage(current + 1);
    }

    function addBlankPage() {
      return runTask(tx('Añadiendo la página…'), tx('No se pudo añadir la página.'), async () => {
        const blank = await PDFLib.PDFDocument.create();
        blank.addPage([view.viewport.width, view.viewport.height]);
        await insertPages(await loadDocument(new File([await blank.save()], tx('en-blanco.pdf'))));
      });
    }

    function addPdf(picked) {
      return runTask(tx('Añadiendo el PDF…'), tx('No se pudo añadir este PDF.'), async () => {
        const loaded = await loadDocument(picked);
        const count = loaded.reader.numPages;
        const answer = count > 1 ? await Caja.choosePages({
          title: tx`Páginas de «${picked.name}»`, hint: tx('Elige qué páginas añadir. Irán detrás de la página actual.'), count, applyLabel: tx('Añadir páginas'),
          openThumbs: Caja.pdfThumbs(loaded.file),
        }) : { pages: null };
        if (!answer) {
          loaded.reader.destroy();
          message = '';
          return;
        }
        await insertPages(loaded, answer.pages);
        message = tx`${plural(answer.pages?.length ?? count, tx('página añadida'), tx('páginas añadidas'))} de «${picked.name}».`;
      });
    }

    const files = () => new Map([...docs].map(([origin, { file }]) => [origin, file]));

    function extractPage() { return extractPages([{ page: page(), number: current + 1 }]); }

    async function extractSome() {
      const wanted = await pickPages({ title: tx('¿Qué páginas quieres extraer?'), hint: tx('Se guardan juntas en un PDF nuevo. Este documento no cambia.'), pages: [current], applyLabel: tx('Extraer') });
      if (wanted) await extractPages(wanted.map((index) => ({ page: pages[index], number: index + 1 })));
    }

    async function extractPages(list) {
      if (busy) return '';
      const only = list.length === 1 && list[0].number;
      const chosen = await Caja.chooseTarget(`${Caja.baseName(mainFile().name)}-${only ? tx`pagina-${only}` : tx('paginas')}.pdf`);
      if (!chosen) return '';
      let outcome = tx('No se pudieron extraer las páginas. Cierra este cuadro para ver el motivo.');
      await runTask(tx('Extrayendo…'), tx('No se pudieron extraer las páginas.'), async () => {
        await chosen.write(await Caja.buildEditedPdf({
          pages: list.map((item) => item.page), files: files(), numbering, running, watermark, numbers: list.map(({ number }) => number), total: pages.length, numberShift: Caja.numberShift(pages, numbering),
        }));
        message = outcome = tx`${only ? tx`Página ${only} guardada` : tx`${list.length} páginas guardadas`} en «${chosen.name}».`;
      });
      return outcome;
    }

    /** Miniatura de una página del documento, girada como está ahora. */
    async function thumbOf(item) {
      const pdfPage = await readPage(item);
      const rotation = (pdfPage.rotate + item.rotation) % 360;
      const { width, height } = pdfPage.getViewport({ scale: 1, rotation });
      return Caja.renderPage(pdfPage, pdfPage.getViewport({ scale: 220 / Math.max(width, height), rotation }));
    }

    async function organize() {
      if (busy) return;
      stopEditing();
      const now = page();
      const cards = await Caja.organizePages({ pages, onExtract: extractPages, getThumb: thumbOf });
      if (!cards) return;
      remember();
      pages = cards.map((card) => card.page);
      showPage(Math.max(0, cards.findIndex(({ origin }) => origin === now)));
    }

    function toggleRunning() {
      stopEditing();
      remember();
      setScope('running', null);
      running = running ? null : { header: '', footer: '', align: 'left', size: 10 };
      selectedId = null;
      refresh();
      if (running) focusField();
    }

    function toggleWatermark() {
      const wasOn = Boolean(watermark);
      setMode('select'); // «Sello» y «Enlace» tienen sus propios ajustes.
      remember();
      setScope('watermark', null);
      const text = tx('BORRADOR');
      const { width, height } = frame();
      // Que quepa en diagonal también en hojas pequeñas.
      const size = Math.round(Math.min(90, 0.8 * Math.min(width, height) * Math.SQRT2 / textWidth(text, 1, FONTS.sans.css, true)));
      watermark = wasOn ? null : { text, size: Math.max(10, size), color: '#8a8a8a', opacity: 0.25, turn: 45 };
      refresh();
    }

    /** Recuadro visible de la página, en puntos de la vista. */
    function frame() {
      const { crop } = page();
      if (!crop) return { left: 0, top: 0, width: view.viewport.width, height: view.viewport.height };
      const [ax, ay] = view.viewport.convertToViewportPoint(crop.left, crop.bottom);
      const [bx, by] = view.viewport.convertToViewportPoint(crop.right, crop.top);
      return { left: Math.min(ax, bx), top: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
    }

    /** Recorte en coordenadas del PDF a partir de fracciones de lo que se ve. */
    function cropFrom([left, top, right, bottom], { width, height }, viewport) {
      const limit = (value) => Math.max(0, Math.min(1, value));
      const [ax, ay] = viewport.convertToPdfPoint(limit(left) * width, limit(top) * height);
      const [bx, by] = viewport.convertToPdfPoint(limit(right) * width, limit(bottom) * height);
      return { left: Math.min(ax, bx), right: Math.max(ax, bx), bottom: Math.min(ay, by), top: Math.max(ay, by) };
    }

    function setCrop(crop) {
      remember();
      page().crop = crop;
      refresh();
    }

    async function cropSomePages() {
      const wanted = await pickPages({ title: tx('¿Qué páginas quieres recortar igual?'), hint: tx('Se recortan por el mismo sitio que la página actual.'), applyLabel: tx('Recortar') });
      if (wanted) await cropPages(wanted);
    }

    function cropPages(indexes) {
      const { left, top, width, height } = frame();
      const { viewport } = view;
      const share = [left / viewport.width, top / viewport.height, (left + width) / viewport.width, (top + height) / viewport.height];
      return runTask(tx('Recortando las páginas…'), tx('No se pudieron recortar las páginas.'), async () => {
        const crops = [];
        for (const index of indexes) {
          const item = pages[index];
          const pdfPage = await docs.get(item.origin).reader.getPage(item.source + 1);
          const other = pdfPage.getViewport({ scale: 1, rotation: (pdfPage.rotate + item.rotation) % 360 });
          crops.push(cropFrom(share, other, other));
        }
        remember();
        indexes.forEach((index, i) => { pages[index].crop = crops[i]; });
        message = tx`Recorte aplicado a ${plural(indexes.length, tx('página'), tx('páginas'))}.`;
      });
    }

    function toggleNumbering() {
      stopEditing();
      remember();
      setScope('numbering', null);
      numbering = numbering ? null : { format: 'plain', position: 'bottom-center', size: 11 };
      selectedId = null;
      refresh();
    }

    // --- Geometría ----------------------------------------------------------

    /** Posición del puntero en puntos de la página tal como se ve. */
    function toView(event) {
      const box = overlay.getBoundingClientRect();
      return [(event.clientX - box.left) / view.scale, (event.clientY - box.top) / view.scale];
    }

    /** Ancla un elemento en un punto de la vista, derecho para quien mira. */
    function anchor(viewX, viewY, viewport = view.viewport) {
      const [x, y] = viewport.convertToPdfPoint(viewX, viewY);
      const [x1, y1] = viewport.convertToPdfPoint(viewX + 1, viewY);
      return { x, y, angle: Math.atan2(y1 - y, x1 - x) };
    }

    function cssMatrix(object) {
      const convert = (localX, localY) => view.viewport.convertToViewportPoint(...localToPdf(object, localX, localY));
      const [e, f] = convert(0, 0);
      const [ax, ay] = convert(1, 0);
      const [cx, cy] = convert(0, 1);
      return `matrix(${ax - e},${ay - f},${cx - e},${cy - f},${e},${f})`;
    }

    // --- Pintado de elementos -----------------------------------------------
    function textStyle({ font, size, color, bold, italic }) {
      return `font-family:${FONTS[font].css};font-size:${size}px;line-height:${LINE_HEIGHT};color:${color};`
        + `font-weight:${bold ? 700 : 400};font-style:${italic ? 'italic' : 'normal'};white-space:pre;`;
    }

    function objectNode(object) {
      const isSelected = object.id === selectedId;
      const interactive = mode === 'select' && !object.owner;
      const node = h('div', {
        'data-id': object.id,
        class: `absolute top-0 left-0 origin-top-left ${interactive ? 'cursor-move touch-none' : 'pointer-events-none'} ${isSelected ? 'outline-accent' : ''}`,
      });
      let style = `transform:${cssMatrix(object)};opacity:${object.type === 'highlight' ? HIGHLIGHT_OPACITY : object.opacity ?? 1};`;
      if (object.blend) style += 'mix-blend-mode:multiply;';
      if (isSelected) style += `outline-style:solid;outline-width:${1.5 / view.scale}px;`;

      if (object.type === 'text') {
        style += textStyle(object);
        node.textContent = object.text;
        if (object.id === editingId) prepareTextEditing(node, object);
      } else {
        style += `width:${object.width}px;height:${object.height}px;`;
        if (object.type === 'cover') style += `background:${object.color};`;
        if (object.type === 'redact') style += 'background:#000;';
        if (object.type === 'link') style += `background:rgb(36 87 184 / .12);border:${1 / view.scale}px dashed #2457b8;`;
        if (object.type === 'note') node.append(h('span', { class: 'grid size-full place-items-center rounded-xs border border-[#b98900] bg-[#ffd84d] p-px text-[#5c4300]', title: object.note }, icon('note', 'size-full')));
        if (object.type === 'highlight') style += `background:${object.color};mix-blend-mode:multiply;`;
        if (object.type === 'image') node.append(h('img', { src: object.url, alt: '', draggable: 'false', class: 'size-full' }));
        if (object.type === 'stamp') {
          node.append(h('span', {
            class: 'absolute inset-0 grid place-items-center', style: textStyle({ font: 'sans', size: object.size, color: object.color, bold: true }),
          }, object.text));
        }
        if (object.type === 'draw' || object.type === 'shape' || object.type === 'stamp') {
          node.insertAdjacentHTML('beforeend', '<svg class="absolute top-0 left-0 overflow-visible" width="1" height="1"><path stroke-linecap="round"/></svg>');
          const path = node.querySelector('path');
          path.setAttribute('d', objectPath(object));
          path.setAttribute('stroke', object.color);
          path.setAttribute('stroke-width', object.type === 'stamp' ? object.size * 0.09 : object.stroke);
          path.setAttribute('stroke-linejoin', object.type === 'draw' ? 'round' : 'miter');
          path.setAttribute('fill', object.fill ? object.color : 'none');
          // Una línea fina sería casi imposible de acertar con el dedo.
          if (interactive) node.append(h('span', { class: 'absolute', style: `inset:${-8 / view.scale}px` }));
        }
      }
      node.style.cssText = style;

      if (isSelected && interactive && object.type !== 'text' && object.type !== 'note') {
        const size = 16 / view.scale;
        node.append(h('span', {
          'data-resize': true, class: 'absolute cursor-nwse-resize touch-none rounded-full bg-accent',
          style: `width:${size}px;height:${size}px;right:${-size / 2}px;bottom:${-size / 2}px`,
        }));
      }
      return node;
    }

    function segmentNodes() {
      const replaced = new Set(page().objects.map((object) => object.replaces).filter(Boolean));
      // Primero los huecos: si ya hay algo escrito encima, manda el texto.
      return [...view.blanks.map(blankNode), ...view.texts.filter((segment) => !replaced.has(segmentKey(segment))).map((segment) => {
        const pad = segment.size * 0.1;
        const label = Caja.segmentText(segment);
        return h('button', {
          type: 'button', 'aria-label': tx`Editar: ${label}`,
          class: 'absolute cursor-text rounded-xs outline-accent/40 hover:bg-accent/15',
          style: `left:${segment.x - pad}px;top:${segment.baseline - segment.size * 0.95}px;`
            + `width:${segment.right - segment.x + pad * 2}px;height:${segment.size * 1.25}px;outline-style:dashed;outline-width:${1 / view.scale}px`,
          onclick: () => editSegment(segment),
        });
      })];
    }

    /** Hueco de formulario: se escribe encima de la línea, sin tocarla. */
    function blankNode(blank) {
      return h('button', {
        type: 'button', 'aria-label': tx('Escribir en la línea'), title: tx('Escribir en la línea'),
        class: 'absolute cursor-text rounded-xs bg-accent/10 hover:bg-accent/25',
        style: `left:${blank.x}px;top:${blank.baseline - blank.size}px;width:${blank.right - blank.x}px;height:${blank.size * 1.2}px`,
        onclick: () => writeOnBlank(blank),
      });
    }

    function writeOnBlank(blank) {
      remember();
      const font = blank.font.generic;
      startEditing(addObject({
        type: 'text', ...anchor(blank.x + blank.size * 0.3, lineBaseline(blank) - blank.size * FONTS[font].baseline),
        text: '', size: blank.size, color: defaults.text.color, font, bold: false, italic: false,
      }));
    }

    /** Altura a la que el texto queda apoyado en un hueco sin tocar la línea. */
    const lineBaseline = ({ baseline, size }) => baseline - size * 0.06;

    /** Línea base para escribir en un punto: la de la línea que haya ahí, si la hay. */
    function baselineAt(viewX, viewY, size) {
      const blank = view.blanks.find((item) => viewX >= item.x && viewX <= item.right
        && viewY > item.baseline - item.size * 1.2 && viewY < item.baseline + item.size * 0.5);
      if (blank) return lineBaseline(blank);
      const rule = view.rules.filter((item) => item.bottom - item.top < 3 && viewX >= item.x && viewX <= item.right
        && viewY > item.top - size * 1.3 && viewY < item.bottom + size * 0.4)
        .sort((a, b) => Math.abs(a.top - viewY) - Math.abs(b.top - viewY))[0];
      return rule ? rule.top - size * 0.2 : null;
    }

    function numberNode() {
      if (!numbering || page().skip.numbering) return [];
      const shift = Caja.numberShift(pages, numbering);
      return [marginNode({ ...Caja.numberPlace(numbering, frame().height), text: NUMBER_FORMATS[numbering.format].text(current + 1 + shift, pages.length + shift) }, numbering.size)];
    }

    /** Texto de los márgenes: número, encabezado o pie. */
    function marginNode({ align, baseline, text }, size) {
      const { left, top, width } = frame();
      const margin = NUMBER_MARGIN * 1.5;
      // Un texto más ancho que la hoja sobresale por donde lo hará en el PDF.
      const place = { left: `left:${left + margin}px`, right: `right:${view.viewport.width - left - width + margin}px`, center: `left:${left + width / 2}px;transform:translateX(-50%)` }[align];
      return h('div', {
        class: 'pointer-events-none absolute',
        style: `${textStyle({ font: 'sans', size, color: '#333' })}${place};top:${top + baseline - size * FONTS.sans.baseline}px`,
      }, text);
    }

    const runningNodes = () => (running && !page().skip.running ? runningPlaces(running, page().skip.numbering ? null : numbering, frame().height).map((item) => marginNode(item, running.size)) : []);

    function watermarkNode() {
      if (!watermark || page().skip.watermark) return [];
      const { left, top, width, height } = frame();
      const { size, color, opacity, turn, text } = watermark;
      return [h('div', {
        class: 'pointer-events-none absolute',
        style: `${textStyle({ font: 'sans', size, color, bold: true })}opacity:${opacity};left:${left + width / 2}px;top:${top + height / 2}px;transform:translate(-50%,-50%) rotate(${-turn}deg)`,
      }, text)];
    }

    function cropNode() {
      if (!page().crop) return [];
      const { left, top, width, height } = frame();
      return [h('div', {
        class: 'pointer-events-none absolute', 'data-crop': true,
        style: `left:${left}px;top:${top}px;width:${width}px;height:${height}px;box-shadow:0 0 0 9999px rgb(15 25 23 / .62);outline:${1.5 / view.scale}px dashed #5bd3ae`,
      })];
    }

    /** Resultados de la búsqueda en esta página. */
    function hitNodes() {
      if (mode !== 'find') return [];
      return search.hits.flatMap((hit, i) => {
        if (hit.page !== current) return [];
        const isCurrent = i === search.index;
        const look = `background:${isCurrent ? '#ff9f1a' : '#ffe14d'};opacity:.5;mix-blend-mode:multiply;`;
        if (!hit.segment) {
          const object = page().objects.find(({ id }) => id === hit.objectId);
          if (!object) return [];
          return [h('div', { class: 'pointer-events-none absolute top-0 left-0 origin-top-left', 'data-hit': String(isCurrent), style: `${look}transform:${cssMatrix(object)};width:${textWidth(object.text.split('\n')[0], object.size, FONTS[object.font].css, object.bold)}px;height:${object.size * LINE_HEIGHT}px` })];
        }
        const { x, right, baseline, size, runs } = hit.segment;
        const widthOf = (text) => textWidth(text, size, FONTS[runs[0].font.generic].css);
        const ratio = (right - x) / Math.max(1, widthOf(hit.text));
        const from = x + widthOf(hit.text.slice(0, hit.at)) * ratio;
        return [h('div', { class: 'pointer-events-none absolute', 'data-hit': String(isCurrent), style: `${look}left:${from}px;width:${widthOf(hit.text.substr(hit.at, hit.length)) * ratio}px;top:${baseline - size * 0.9}px;height:${size * 1.15}px` })];
      });
    }

    /** Con `keepProperties` no se tocan los ajustes: se está escribiendo en ellos. */
    function refresh(keepProperties = false) {
      if (!view) return;
      const settings = MODES[mode];
      const topBefore = stage.getBoundingClientRect().top;
      overlay.replaceChildren(...page().objects.map(objectNode), ...watermarkNode(), ...runningNodes(), ...numberNode(), ...cropNode(), ...hitNodes(), ...(mode === 'edit' && editingId === null ? segmentNodes() : []));
      overlay.style.cursor = busy ? 'progress' : settings.cursor || (settings.drag ? 'crosshair' : '');
      overlay.style.touchAction = settings.drag ? 'none' : '';

      pageLabel.textContent = tx`Página ${current + 1} de ${pages.length}`;
      controls.previous.disabled = controls.up.disabled = current === 0;
      controls.next.disabled = controls.down.disabled = current === pages.length - 1;
      controls.remove.disabled = pages.length === 1;
      controls.undo.disabled = !past.length;
      controls.redo.disabled = !future.length;
      controls.zoomOut.disabled = zoom === ZOOMS[0];
      controls.zoomIn.disabled = zoom === ZOOMS.at(-1);

      if (!keepProperties) {
        renderTools();
        renderProperties();
      }
      const isScan = mode === 'edit' && !view.segments.length;
      hint.textContent = message || (isScan
        ? tx('Esta página no tiene texto editable: es una imagen o un escaneo. Puedes tapar y escribir encima.')
        : (mode === 'select' && selectedId === null && TABS.find(({ id }) => id === tab).hint) || settings.hint);

      barTitle.textContent = mainFile().name;
      barDetail.textContent = `${plural(pages.length, tx('página'), tx('páginas'))} · ${isUnsaved() ? tx('cambios sin guardar') : past.length ? tx('cambios guardados') : tx('sin cambios')}`;
      saveBar.hidden = !past.length && !isUnsaved();
      saveTitle.textContent = isUnsaved() ? tx('Tienes cambios sin guardar') : tx`Guardado: ${savedName}`;
      saveButton.disabled = busy || !isUnsaved();
      closeSaved.hidden = isUnsaved();
      saveButton.classList.toggle('max-sm:hidden', !isUnsaved()); // En el móvil no caben los dos.
      editor.querySelectorAll('[data-close]').forEach((button) => { button.disabled = busy; });
      // Si los ajustes ocupan más o menos filas, la página no debe moverse bajo el puntero.
      const shift = stage.getBoundingClientRect().top - topBefore;
      if (Math.abs(shift) >= 1) window.scrollBy({ top: shift, behavior: 'instant' });
    }

    function renderTools() {
      moveButton.setAttribute('aria-pressed', String(mode === 'select'));
      tabButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.tab === tab)));
      const focused = toolRow.contains(document.activeElement) && document.activeElement.dataset.tool;
      toolRow.replaceChildren(moveButton, divider(), ...TABS.find(({ id }) => id === tab).tools.filter(({ when }) => !when || when()).map((tool) => {
        if (tool === DIVIDER) return divider();
        const pressed = tool.mode ? tool.mode === mode : tool.pressed?.();
        return h('button', {
          type: 'button', class: TOOL, 'data-tool': tool.label, disabled: busy,
          'aria-pressed': pressed === undefined ? null : String(pressed),
          onclick: () => (tool.mode ? setMode(tool.mode) : tool.run()),
        }, icon(tool.icon), tool.label);
      }));
      // Redibujar destruye los botones: devuelve el foco al equivalente.
      if (focused) toolRow.querySelector(`[data-tool="${focused}"]`)?.focus({ preventScroll: true });
    }

    function openTab(entry) {
      tab = entry.id;
      setMode(entry.tools[0].mode || 'select');
    }

    // --- Propiedades ----------------------------------------------------------
    const FIELD = 'rounded-lg border border-line bg-page px-2 py-1.5';

    function numberField(label, { min, max, step = 1, value }, onChange) {
      return h('label', { class: 'flex items-center gap-2' }, label, h('input', {
        type: 'number', min, max, step, value: Math.round(value * 10) / 10, class: `${FIELD} w-18 tabular-nums`,
        onchange: (event) => {
          const next = event.target.valueAsNumber;
          if (Number.isFinite(next)) onChange(Math.max(min, Math.min(max, next)));
        },
      }));
    }

    function selectField(label, options, value, onChange) {
      return h('label', { class: 'flex items-center gap-2' }, label, h('select', { class: FIELD, onchange: (event) => onChange(event.target.value) },
        Object.entries(options).map(([key, text]) => h('option', { value: key, selected: key === value }, text))));
    }

    function toggleButton(label, pressed, onclick) {
      return h('button', {
        type: 'button', 'aria-pressed': String(Boolean(pressed)),
        class: `${styles.BUTTON} px-3 py-1.5 aria-pressed:bg-soft aria-pressed:text-accent hover:bg-soft`, onclick,
      }, label);
    }

    function smallButton(name, label, onclick) {
      return h('button', { type: 'button', class: styles.ICON_BUTTON, 'aria-label': label, title: label, onclick }, icon(name));
    }

    /**
     * Campo de texto que se ve en la página mientras se escribe. `record`: hay que
     * poder deshacerlo (un ajuste para lo siguiente que se añada, no).
     */
    function wordField(label, { value, placeholder, list, record = true, wide = false }, apply) {
      let isRecorded = !record;
      return h('label', { class: `flex items-center gap-2 ${wide ? 'grow' : ''}` }, label, h('input', {
        type: 'text', value, placeholder, list, 'data-word': true, spellcheck: 'false', autocomplete: 'off', class: `${FIELD} ${wide ? 'w-full min-w-40' : 'w-44'}`,
        oninput: (event) => {
          if (!isRecorded) remember();
          isRecorded = true;
          apply(event.target.value);
          refresh(true);
        },
      }));
    }

    function focusField() { properties.querySelector('[data-word]')?.focus({ preventScroll: true }); }

    function colorField(value, onChange) {
      return h('label', { class: 'flex items-center gap-2' }, 'Color', h('input', {
        type: 'color', value, class: 'h-8 w-10 cursor-pointer rounded border border-line bg-page p-0.5', onchange: (event) => onChange(event.target.value),
      }));
    }

    /** Ajustes de lo que afecta a todo el documento. */
    function documentParts() {
      const parts = [];
      if (tab === 'paginas' && mode === 'crop') {
        if (page().crop) {
          parts.push(toggleButton(tx('Quitar recorte'), false, () => setCrop(null)));
          if (pages.length > 1) {
            parts.push(toggleButton(tx('Recortar igual todas las páginas'), false, () => cropPages(pages.map((_, i) => i))),
              toggleButton(tx('Recortar igual algunas…'), false, cropSomePages));
          }
        }
        return parts;
      }
      if (tab === 'paginas' && numbering) {
        const change = (values) => { remember(); numbering = { ...numbering, ...values }; refresh(); };
        const first = Math.max(0, pages.findIndex(({ skip }) => !skip.numbering));
        parts.push(
          ...scopeButton('numbering'),
          numberField(tx('Empieza en'), { min: 1, max: 99999, value: numbering.start ?? first + 1 }, (start) => change({ start: Math.round(start) })),
          selectField(tx('Números'), Object.fromEntries(Object.entries(NUMBER_FORMATS).map(([key, { label }]) => [key, label])), numbering.format, (format) => change({ format })),
          selectField(tx('Lugar'), NUMBER_POSITIONS, numbering.position, (position) => change({ position })),
          numberField(tx('Tamaño'), { min: 6, max: 36, value: numbering.size }, (size) => change({ size })));
      }
      if (tab === 'paginas' && running) {
        const change = (values) => { remember(); running = { ...running, ...values }; refresh(); };
        parts.push(
          ...scopeButton('running'),
          wordField(tx('Encabezado'), { value: running.header, placeholder: tx('Texto de arriba') }, (header) => { running = { ...running, header }; }),
          wordField(tx('Pie'), { value: running.footer, placeholder: tx('Texto de abajo') }, (footer) => { running = { ...running, footer }; }),
          selectField(tx('Alineación'), ALIGNMENTS, running.align, (align) => change({ align })),
          numberField(tx('Letra'), { min: 6, max: 36, value: running.size }, (size) => change({ size })));
      }
      if (tab === 'insertar' && watermark) {
        const change = (values) => { remember(); watermark = { ...watermark, ...values }; refresh(); };
        parts.push(
          ...scopeButton('watermark'),
          wordField(tx('Marca de agua'), { value: watermark.text }, (text) => { watermark = { ...watermark, text }; }),
          colorField(watermark.color, (color) => change({ color })),
          numberField(tx('Tamaño'), { min: 10, max: 300, value: watermark.size }, (size) => change({ size })),
          numberField(tx('Opacidad %'), { min: 5, max: 100, step: 5, value: watermark.opacity * 100 }, (value) => change({ opacity: value / 100 })),
          numberField(tx('Giro °'), { min: -90, max: 90, step: 5, value: watermark.turn }, (turn) => change({ turn })));
      }
      return parts;
    }

    function removeButton(label) {
      return h('button', {
        type: 'button', class: `${styles.BUTTON} px-3 py-1.5 text-danger hover:bg-danger-soft`, onclick: removeSelected,
      }, icon('trash', 'size-4'), label);
    }

    function renderProperties() {
      if (mode === 'find') {
        // Siempre el mismo elemento: rehacerlo quitaría el foco al escribir.
        if (findBar.parentElement !== properties) properties.replaceChildren(findBar);
        return;
      }
      const object = selected();
      if (object?.type === 'link' || object?.type === 'note') {
        const isLink = object.type === 'link';
        properties.replaceChildren(
          isLink
            ? wordField(tx('Dirección'), { value: object.address, placeholder: tx('www.ejemplo.com o nombre@correo.com'), wide: true }, (value) => { object.address = value; })
            : wordField(tx('Nota'), { value: object.note, placeholder: tx('Escribe la nota'), wide: true }, (value) => { object.note = value; }),
          removeButton(tx('Quitar')));
        return;
      }
      if (!object && !MODES[mode].style) {
        properties.replaceChildren(...documentParts());
        return;
      }
      const style = object ? object.type : MODES[mode].style;
      if (!style) {
        properties.replaceChildren();
        return;
      }
      const source = object || defaults[style];
      const change = (values) => {
        if (!object) {
          Object.assign(source, values);
          refresh();
          return;
        }
        finishEditing();
        if (!page().objects.includes(object)) return; // Era un texto nuevo y vacío
        remember();
        Object.assign(object, values);
        if (object.type === 'stamp') Object.assign(object, stampBox(object));
        refresh();
      };

      const parts = [];
      if (style === 'stamp') {
        parts.push(wordField(tx('Sello'), { value: source.text, list: 'sellos', record: Boolean(object) }, (text) => {
          source.text = text;
          if (object) Object.assign(object, stampBox(object));
        }), h('datalist', { id: 'sellos' }, STAMPS.map((value) => h('option', { value }))));
      }
      if (source.color) parts.push(colorField(source.color, (color) => change({ color })));
      if (source.rows) {
        parts.push(numberField(tx('Filas'), { min: 1, max: 60, value: source.rows }, (value) => change({ rows: Math.round(value) })),
          numberField(tx('Columnas'), { min: 1, max: 30, value: source.cols }, (value) => change({ cols: Math.round(value) })));
      }
      if (source.size) parts.push(numberField(tx('Tamaño'), { min: 4, max: 200, step: 0.5, value: source.size }, (size) => change({ size })));
      if (source.stroke) parts.push(numberField(tx('Grosor'), { min: 0.5, max: 30, step: 0.5, value: source.stroke }, (stroke) => change({ stroke })));
      if (source.font) parts.push(selectField(tx('Letra'), FONT_LABELS, source.font, (font) => change({ font })));
      if (object?.type === 'text') {
        parts.push(toggleButton(tx('Negrita'), object.bold, () => change({ bold: !object.bold })), toggleButton(tx('Cursiva'), object.italic, () => change({ italic: !object.italic })));
      }
      if (object ? ['rect', 'ellipse'].includes(object.shape) : ['rect', 'ellipse'].includes(mode)) {
        parts.push(toggleButton(tx('Relleno'), source.fill, () => change({ fill: !source.fill })));
      }
      if (object) {
        if (object.type !== 'highlight' && object.type !== 'redact') {
          parts.push(numberField(tx('Opacidad %'), { min: 5, max: 100, step: 5, value: (object.opacity ?? 1) * 100 }, (value) => change({ opacity: value / 100 })));
        }
        if (!object.replaces) {
          const degrees = Math.round((anchor(0, 0).angle - object.angle) * 180 / Math.PI);
          parts.push(numberField(tx('Giro °'), { min: -180, max: 180, step: 5, value: ((degrees + 540) % 360) - 180 }, (value) => rotateObject(object, value)));
        }
        if (object.type === 'text' && object.id !== editingId) parts.push(smallButton('textEdit', tx('Cambiar texto'), () => startEditing(object)));
        if (!object.replaces) {
          parts.push(smallButton('copy', tx('Duplicar (Ctrl+D)'), duplicateSelected));
          if (pages.length > 1) {
            parts.push(smallButton('layers', tx('Repetir en todas las páginas'), () => repeatOn(pages.map((_, i) => i))),
              smallButton('grid', tx('Repetir en algunas páginas…'), repeatOnSome));
          }
        }
        parts.push(removeButton(object.replaces ? tx('Restaurar') : tx('Quitar')));
      }
      properties.replaceChildren(...parts);
    }

    function setMode(next) {
      stopEditing();
      mode = next;
      selectedId = null;
      message = '';
      refresh();
    }

    function select(id) {
      mode = 'select';
      selectedId = id;
      refresh();
    }

    /** Añade un elemento a la página. Quien llama ya ha hecho `remember()`. */
    function addObject(object) {
      const added = { id: nextId++, ...object };
      page().objects.push(added);
      return added;
    }

    function removeSelected() {
      const object = selected();
      if (!object) return;
      finishEditing();
      if (!page().objects.includes(object)) return;
      remember();
      page().objects = page().objects.filter((other) => other !== object && other.owner !== object.id);
      selectedId = null;
      if (object.erased) { // «Restaurar»: vuelve el texto original.
        page().erased = page().erased.filter((key) => !object.erased.includes(key));
        showPage(current);
      } else refresh();
    }

    function sizeOf(object) {
      if (object.type !== 'text') return [object.width, object.height];
      const node = overlay.querySelector(`[data-id="${object.id}"]`);
      return [node.offsetWidth, node.offsetHeight];
    }

    /** Gira alrededor del centro; `degrees` en sentido horario según se ve. */
    function rotateObject(object, degrees) {
      finishEditing();
      if (!page().objects.includes(object)) return;
      const [width, height] = sizeOf(object);
      const center = localToPdf(object, width / 2, height / 2);
      const angle = anchor(0, 0).angle - degrees * Math.PI / 180;
      const moved = localToPdf({ x: 0, y: 0, angle }, width / 2, height / 2);
      remember();
      Object.assign(object, { angle, x: center[0] - moved[0], y: center[1] - moved[1] });
      refresh();
    }

    function duplicateSelected() {
      finishEditing();
      const object = selected();
      if (!object || object.replaces) return;
      const [x, y] = view.viewport.convertToViewportPoint(object.x, object.y);
      const [nextX, nextY] = view.viewport.convertToPdfPoint(x + 14, y + 14);
      remember();
      select(addObject({ ...object, id: nextId++, x: nextX, y: nextY }).id);
    }

    function copySelected() {
      const object = selected();
      if (!object) return;
      const { id, replaces, erased, ...copied } = object;
      const [x, y] = view.viewport.convertToViewportPoint(object.x, object.y);
      clipboard = { object: copied, x, y, turn: object.angle - anchor(0, 0).angle, page: page() };
      message = tx('Copiado. Ve a la página que quieras y pulsa Ctrl+V.');
      refresh();
    }

    function paste() {
      if (!clipboard || busy) return;
      const step = clipboard.page === page() ? 14 : 0; // Encima del original no se vería
      const x = Math.min(clipboard.x + step, view.viewport.width - 10);
      const y = Math.min(clipboard.y + step, view.viewport.height - 10);
      const place = anchor(x, y);
      stopEditing();
      remember();
      Object.assign(clipboard, { x, y, page: page() });
      select(addObject({ ...clipboard.object, ...place, angle: place.angle + clipboard.turn }).id);
    }

    async function repeatOnSome() {
      const id = selectedId;
      const wanted = await pickPages({ title: tx('¿En qué páginas quieres repetirlo?'), hint: tx('Se coloca en el mismo sitio. En la página actual no cambia nada.'), applyLabel: tx('Repetir') });
      if (!wanted) return;
      selectedId = id;
      await repeatOn(wanted);
    }

    function repeatOn(indexes) {
      finishEditing();
      const object = selected();
      if (!object) return;
      const { viewport } = view;
      const [viewX, viewY] = viewport.convertToViewportPoint(object.x, object.y);
      const turn = object.angle - anchor(0, 0).angle;
      const from = current;
      return runTask(tx('Repitiendo en las páginas…'), tx('No se pudo repetir el elemento.'), async () => {
        const places = [];
        for (const index of indexes) {
          if (index === from) continue;
          const item = pages[index];
          const pdfPage = await docs.get(item.origin).reader.getPage(item.source + 1);
          const other = pdfPage.getViewport({ scale: 1, rotation: (pdfPage.rotate + item.rotation) % 360 });
          // Mismo sitio en proporción, por si la hoja tiene otro tamaño.
          const place = anchor(viewX / viewport.width * other.width, viewY / viewport.height * other.height, other);
          places.push([item, { ...place, angle: place.angle + turn }]);
        }
        if (!places.length) { message = ''; return; }
        remember();
        for (const [item, place] of places) item.objects.push({ ...object, ...place, id: nextId++ });
        message = tx`Repetido en ${plural(places.length + 1, tx('página'), tx('páginas'))}.`;
      });
    }

    // --- Texto ------------------------------------------------------------------
    const segmentKey = (segment, rotation = view.viewport.rotation) => `${segment.x.toFixed(1)}-${segment.baseline.toFixed(1)}-${rotation}`;

    /** Dónde está ese texto, en las medidas que usa el limpiador de páginas. */
    function textTarget({ x, right, baseline, size, pieces }) {
      const { viewport, base } = view;
      const corners = [[x - size * 0.2, baseline - size * 1.1], [right + size * 0.2, baseline + size * 0.4]]
        .map((corner) => base.convertToViewportPoint(...viewport.convertToPdfPoint(...corner)))
        .map(([left, top]) => [left / base.width, top / base.height]);
      const [xs, ys] = [corners.map(([value]) => value), corners.map(([, value]) => value)];
      return {
        from: viewport.convertToPdfPoint(x, baseline), to: viewport.convertToPdfPoint(right, baseline), size,
        starts: pieces.map((piece) => viewport.convertToPdfPoint(piece.x, piece.baseline)),
        box: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) },
      };
    }

    /** ¿Sigue ese texto entre los que quedan? Puede haber otro distinto escrito encima. */
    function remainsIn(texts, segment) {
      const { x, right, baseline, size } = segment;
      const label = Caja.segmentText(segment);
      return texts.some((other) => Math.abs(other.baseline - baseline) < size * 0.3 && other.x < right - 1 && other.right > x + 1
        && label.includes(Caja.segmentText(other).trim()));
    }

    /** Textos que quedan en la página actual al quitar además `found`. */
    async function textsWithout(item, found) {
      const rest = await Caja.readSegments(await readPage({ ...item, erased: [...item.erased, ...found] }), view.viewport);
      return rest.flatMap((other) => Caja.splitBlanks(other).texts);
    }

    /** Dibuja la página una sola vez para compararla. Al acabar, `free()`. */
    function pageDrawer(item) {
      let drawing = null;
      const draw = () => (drawing ??= readPage(item).then((pdfPage) => Caja.renderPage(pdfPage, pdfPage.getViewport({ scale: Caja.COMPARE_SCALE }))));
      draw.free = () => drawing?.then(Caja.freeCanvases, () => {});
      return draw;
    }

    /** Elementos del documento que forman ese texto, o null si no se puede separar. */
    async function separateText(segment) {
      const item = page();
      const cleaner = await getCleaner(item.origin);
      const drawPage = pageDrawer(item);
      const candidates = await cleaner.findText(item.source, textTarget(segment), new Set(item.erased), drawPage).finally(drawPage.free);
      for (const found of candidates) {
        if (!remainsIn(await textsWithout(item, found), segment)) return found; // Ha desaparecido del todo.
      }
      return null;
    }

    /** Varios textos de la página a la vez: { groups, texts }, o null si hay que separarlos uno a uno. */
    async function separateTexts(segments, drawPage) {
      const item = page();
      const cleaner = await getCleaner(item.origin);
      const groups = await cleaner.findTexts(item.source, segments.map(textTarget), new Set(item.erased), drawPage);
      if (!groups) return null;
      const texts = await textsWithout(item, groups.flat());
      return segments.some((segment) => remainsIn(texts, segment)) ? null : { groups, texts };
    }

    /**
     * Cambia una línea del documento por un texto editable equivalente. El original
     * se quita de verdad; si está unido a otra cosa, se tapa.
     */
    async function editSegment(segment) {
      if (busy) return;
      let object = null;
      await runTask(tx('Preparando el texto…'), tx('No se pudo editar ese texto.'), async () => {
        object = await swapSegment(segment, Caja.segmentText(segment), remember);
        if (object.erased) await showPage(current);
      });
      if (object) startEditing(object);
    }

    /**
     * Sustituye la línea; `beforeChange` se llama justo antes de tocar la página.
     * `known`: los elementos que la forman, si ya se sabe.
     */
    async function swapSegment(segment, text, beforeChange, known) {
      const ratio = view.canvas.width / view.viewport.width;
      const top = segment.baseline - segment.size * 0.95;
      const colors = Caja.sampleColors(view.canvas, segment.x * ratio, top * ratio,
        (segment.right - segment.x) * ratio, segment.size * 1.22 * ratio);
      const { font } = segment.runs[0];
      const place = anchor(segment.x, segment.baseline - segment.size * FONTS[font.generic].baseline);
      const patch = {
        type: 'cover', ...anchor(segment.x - 1, top),
        width: segment.right - segment.x + 2, height: segment.size * 1.22, color: colors.background,
      };
      const replaces = segmentKey(segment);
      const erased = known || await separateText(segment).catch((error) => { console.warn('No se pudo separar el texto; se tapa:', error); return null; });
      beforeChange?.();
      const id = nextId++;
      if (erased) page().erased = [...page().erased, ...erased];
      else addObject({ ...patch, owner: id });
      return addObject({
        id, type: 'text', ...place, text, size: segment.size, color: colors.ink,
        font: font.generic, bold: font.bold, italic: font.italic, replaces, erased,
      });
    }

    // --- Buscar y reemplazar ----------------------------------------------------
    const findInput = h('input', {
      type: 'text', placeholder: tx('Buscar'), 'aria-label': tx('Buscar'), autocomplete: 'off', class: `${FIELD} min-w-36 grow`,
      onkeydown: (event) => { if (event.key === 'Enter') findNext(event.shiftKey ? -1 : 1); },
    });
    const replaceInput = h('input', {
      type: 'text', placeholder: tx('Reemplazar por'), 'aria-label': tx('Reemplazar por'), autocomplete: 'off', class: `${FIELD} min-w-36 grow`,
      onkeydown: (event) => { if (event.key === 'Enter') replaceCurrent(); },
    });
    const findBar = h('div', { class: 'flex w-full flex-wrap items-center gap-2' },
      findInput, smallButton('up', tx('Anterior'), () => findNext(-1)), smallButton('down', tx('Siguiente'), () => findNext(1)),
      replaceInput, toggleButton(tx('Reemplazar'), false, () => replaceCurrent()), toggleButton(tx('Reemplazar todo'), false, () => replaceAll()));

    /** Textos de una página en las mismas coordenadas en que se muestra. */
    const textsKey = (item) => JSON.stringify([item.origin, item.source, item.rotation, item.erased]);

    async function textsOf(item) {
      const key = textsKey(item);
      if (!segmentCache.has(key)) {
        const pdfPage = await readPage(item);
        const viewport = pdfPage.getViewport({ scale: 1, rotation: (pdfPage.rotate + item.rotation) % 360 });
        const segments = (await Caja.readSegments(pdfPage, viewport)).flatMap((segment) => Caja.splitBlanks(segment).texts);
        segmentCache.set(key, { segments, rotation: viewport.rotation });
      }
      return segmentCache.get(key);
    }

    /** Busca en todo el documento si algo cambió desde la última vez. */
    async function scan() {
      const term = findInput.value;
      const key = `${stateId}|${term}`;
      if (search.key === key) return;
      const hits = [];
      let shownAt = performance.now();
      for (const [index, item] of pages.entries()) {
        if (performance.now() - shownAt > 60) { // Que la ventana siga respondiendo.
          hint.textContent = tx`Buscando… página ${index + 1} de ${pages.length}`;
          await Caja.yieldToUi();
          shownAt = performance.now();
        }
        const { segments, rotation } = await textsOf(item);
        const replaced = new Set(item.objects.map(({ replaces }) => replaces).filter(Boolean));
        const add = (text, values) => occurrences(text, term).forEach((at) => hits.push({ page: index, at, length: term.length, text, ...values }));
        for (const segment of segments) if (!replaced.has(segmentKey(segment, rotation))) add(Caja.segmentText(segment), { segment });
        for (const { id, type, text } of item.objects) if (type === 'text') add(text, { objectId: id });
      }
      search = { key, hits, index: -1 };
    }

    async function goToHit(index) {
      search.index = index;
      const { hits } = search;
      if (!hits.length) {
        message = tx`«${findInput.value}» no aparece en el documento.`;
        return;
      }
      message = tx`${index + 1} de ${hits.length} · página ${hits[index].page + 1}`;
      if (hits[index].page !== current) {
        const text = message;
        await showPage(hits[index].page);
        message = text;
      }
    }

    function searchTask(task) {
      if (!findInput.value) {
        findInput.focus();
        return undefined;
      }
      return runTask(tx('Buscando…'), tx('No se pudo completar la búsqueda.'), task)
        .then(() => overlay.querySelector('[data-hit=true]')?.scrollIntoView({ block: 'center' }));
    }

    function findNext(step) {
      return searchTask(async () => {
        await scan();
        const { hits, index } = search;
        const first = hits.findIndex((hit) => hit.page >= current);
        await goToHit(index < 0 ? Math.max(0, first) : (index + step + hits.length) % hits.length);
      });
    }

    /** Cambia los resultados de una misma línea. La página tiene que estar a la vista. */
    async function replaceHits(hits, beforeChange, known) {
      const [{ text, segment, objectId }] = hits;
      const changed = [...hits].sort((a, b) => b.at - a.at)
        .reduce((result, { at, length }) => result.slice(0, at) + replaceInput.value + result.slice(at + length), text);
      if (segment) {
        await swapSegment(segment, changed, beforeChange, known);
        return;
      }
      beforeChange?.();
      page().objects.find(({ id }) => id === objectId).text = changed;
    }

    function replaceCurrent() {
      return searchTask(async () => {
        await scan();
        if (search.index < 0 || search.hits[search.index].page !== current) { // Primero, ver qué se va a cambiar.
          await goToHit(Math.max(0, search.hits.findIndex((hit) => hit.page >= current)));
          return;
        }
        const { index } = search;
        await replaceHits([search.hits[index]], remember);
        await showPage(current);
        await scan();
        const next = index + occurrences(replaceInput.value, findInput.value).length;
        if (search.hits.length) await goToHit(next % search.hits.length);
        else message = tx('Reemplazado. No queda ninguno.');
      });
    }

    /** Prepara una página para cambiar sus textos sin llegar a mostrarla. */
    async function openForChanges(index) {
      current = index;
      const item = page();
      const pdfPage = await readPage(item);
      const rotation = (pdfPage.rotate + item.rotation) % 360;
      const canvas = await Caja.renderPage(pdfPage, pdfPage.getViewport({ scale: Caja.COMPARE_SCALE, rotation }));
      freeView();
      view = {
        viewport: pdfPage.getViewport({ scale: 1, rotation }), base: pdfPage.getViewport({ scale: 1 }),
        canvas, scale: Caja.COMPARE_SCALE, segments: [], rules: [], texts: [], blanks: [],
      };
      return item.rotation ? pageDrawer(item) : async () => canvas;
    }

    function replaceAll() {
      return searchTask(async () => {
        await scan();
        const { hits } = search;
        if (!hits.length) {
          await goToHit(0);
          return;
        }
        const from = current;
        remember();
        const byPage = new Map();
        for (const hit of hits) {
          if (!byPage.has(hit.page)) byPage.set(hit.page, new Map());
          const lines = byPage.get(hit.page);
          const line = hit.segment || hit.objectId;
          lines.set(line, [...(lines.get(line) || []), hit]);
        }
        try {
          for (const [index, lines] of byPage) {
            hint.textContent = tx`Reemplazando… página ${index + 1} de ${pages.length}`;
            await Caja.yieldToUi();
            const drawPage = await openForChanges(index);
            const segments = [...lines.keys()].filter((line) => line.pieces);
            const separated = segments.length
              ? await separateTexts(segments, drawPage).catch((error) => { console.warn('Se separan uno a uno:', error); return null; }) : null;
            drawPage.free?.();
            for (const [line, lineHits] of lines) await replaceHits(lineHits, null, separated?.groups[segments.indexOf(line)]);
            // Lo que queda ya se ha leído: la próxima búsqueda no tiene que repetirlo.
            if (separated) segmentCache.set(textsKey(page()), { segments: separated.texts, rotation: view.viewport.rotation });
          }
        } finally {
          await showPage(from);
        }
        search = { key: '', hits: [], index: -1 };
        message = tx`${plural(hits.length, tx('cambio hecho'), tx('cambios hechos'))} en ${plural(new Set(hits.map((hit) => hit.page)).size, tx('página'), tx('páginas'))}.`;
      });
    }
    function addText(viewX, viewY, text = '') {
      remember();
      const { size, color, font } = defaults.text;
      const baseline = baselineAt(viewX, viewY, size);
      const object = addObject({
        type: 'text', ...anchor(viewX, baseline === null ? viewY - size * LINE_HEIGHT / 2 : baseline - size * FONTS[font].baseline), text, size, color, font, bold: false, italic: false,
      });
      if (text) select(object.id);
      else startEditing(object);
    }

    /** ¿Se creó en el último paso del historial? */
    const isNewObject = (object) => Boolean(past.length) && !past.at(-1).pages.some((item) => item.objects.some(({ id }) => id === object.id));

    function startEditing(object) {
      editingId = object.id;
      selectedId = object.id;
      refresh();
      const node = overlay.querySelector(`[data-id="${object.id}"]`);
      node.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(node);
      if (!object.replaces) range.collapse(false);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }

    function prepareTextEditing(node, object) {
      node.contentEditable = 'plaintext-only';
      if (node.contentEditable !== 'plaintext-only') node.contentEditable = 'true';
      node.setAttribute('role', 'textbox');
      node.setAttribute('aria-label', tx('Texto'));
      node.classList.remove('pointer-events-none', 'cursor-move', 'touch-none');
      node.classList.add('min-w-2', 'cursor-text', 'select-text', 'outline-accent');
      let isRecorded = isNewObject(object); // Crear el texto ya guardó un paso en el historial.
      node.addEventListener('input', () => {
        if (!isRecorded) remember();
        isRecorded = true;
        object.text = node.innerText.replace(/\n$/, '');
      });
      node.addEventListener('keydown', (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') return; // Guardar
        event.stopPropagation(); // Suprimir y Ctrl+Z actúan sobre el texto.
        if (event.key === 'Escape') finishEditing();
      });
      node.addEventListener('blur', (event) => {
        // Al pasar al color o al tamaño, redibujar quitaría el control que se acaba de tocar.
        if (editingId === object.id && !properties.contains(event.relatedTarget)) finishEditing();
      });
    }

    /** Termina de escribir y deja el texto seleccionado para moverlo o darle formato. */
    function finishEditing() {
      if (editingId === null) return;
      const id = editingId;
      stopEditing();
      if (page().objects.some((object) => object.id === id)) select(id);
      else refresh();
    }

    /** Cierra la edición en curso; un texto vacío nuevo se descarta. */
    function stopEditing() {
      if (editingId === null) return;
      const object = page().objects.find(({ id }) => id === editingId);
      editingId = null;
      if (!object || object.text.trim()) return;
      if (object.replaces) return; // Vaciar una línea original equivale a borrarla.
      const wasNew = isNewObject(object);
      page().objects = page().objects.filter((other) => other !== object);
      if (wasNew) ({ stateId } = past.pop());
      selectedId = null;
    }

    // --- Imágenes y firma -----------------------------------------------------------
    /** Coloca un elemento de ese tamaño en el centro de la página. */
    function placeCentered({ width, height }, share, values) {
      const { width: pageWidth, height: pageHeight } = view.viewport;
      const scale = Math.min(pageWidth * share / width, pageHeight * share / height);
      const size = { width: width * scale, height: height * scale };
      stopEditing();
      remember();
      select(addObject({ ...values, ...anchor((pageWidth - size.width) / 2, (pageHeight - size.height) / 2), ...size }).id);
    }

    async function addImage(picked) {
      notice.show([]);
      try {
        const kind = await Caja.identify(picked, Caja.IMAGE_KINDS);
        const item = { file: picked, kind };
        const preview = await Caja.withBitmap(item, async (bitmap) => ({
          blob: await Caja.encode(bitmap, 'png'), width: bitmap.width, height: bitmap.height,
        }));
        const url = URL.createObjectURL(preview.blob);
        imageUrls.push(url);
        placeCentered(preview, 0.4, { type: 'image', item, url });
      } catch (error) {
        notice.show([Caja.errorMessage(error, tx('No se pudo añadir la imagen.'))]);
      }
    }

    async function placeSignature(isNew) {
      stopEditing();
      const signature = (!isNew && Caja.savedSignature()) || await Caja.askSignature();
      if (!signature) return;
      const { width, height, strokes, color } = signature;
      placeCentered(signature, 0.3, { type: 'draw', strokes, color, stroke: 1.5, baseWidth: width, baseHeight: height });
    }

    // --- Borrar contenido del documento -------------------------------------------------
    function eraseAt(viewX, viewY) {
      const [x, y] = view.base.convertToViewportPoint(...view.viewport.convertToPdfPoint(viewX, viewY));
      const { width, height } = view.base;
      const item = page();
      return runTask(tx('Identificando el elemento…'), tx('No se pudo borrar ese elemento.'), async () => {
        const cleaner = await getCleaner(item.origin);
        const found = await cleaner.pick(item.source, x / width, y / height, new Set(item.erased));
        if (!found) {
          message = tx('Ahí no hay nada del documento que borrar. Toca justo encima. Lo que tú has añadido se quita con «Mover».');
          return;
        }
        remember();
        item.erased = [...item.erased, found.key];
        await showPage(current);
        message = tx('Borrado. Si no era eso, pulsa Deshacer.');
      });
    }

    // --- Puntero --------------------------------------------------------------------
    /** Sigue el puntero hasta soltarlo. */
    function track(event, onMove, onEnd) {
      const move = (next) => { if (next.pointerId === event.pointerId) onMove(next); };
      const end = (next) => {
        if (next.pointerId !== event.pointerId) return;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        onEnd();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    }

    let closedText = false; // El toque que cierra un texto no debe crear otro.
    overlay.addEventListener('pointerdown', (event) => {
      closedText = false;
      if (!view || busy || event.button !== 0 || event.target.isContentEditable) return;
      if (editingId !== null) {
        finishEditing();
        closedText = true;
        return;
      }
      if (mode === 'select') startDragging(event);
      else if (mode === 'draw' || mode === 'marker') startStroke(event);
      else if (MODES[mode].drag) startBox(event);
    });
    // Con click, y no con pointerdown, para que el foco llegue al texto nuevo.
    overlay.addEventListener('click', (event) => {
      if (!view || busy || closedText || editingId !== null) return;
      const [x, y] = toView(event);
      if (mode === 'text') addText(x, y);
      if (mode === 'date') addText(x, y, Caja.formatDate(new Date()));
      if (mode === 'erase') eraseAt(x, y);
      if (mode === 'dot') {
        remember();
        addObject({ type: 'shape', shape: 'ellipse', color: defaults.check.color, stroke: 1, fill: true, ...anchor(x - 3.5, y - 3.5), width: 7, height: 7 });
        refresh();
      }
      if (mode === 'stamp') {
        if (!defaults.stamp.text.trim()) { focusField(); return; }
        const box = stampBox(defaults.stamp);
        remember();
        select(addObject({ type: 'stamp', ...defaults.stamp, ...anchor(x - box.width / 2, y - box.height / 2), ...box }).id);
      }
      if (mode === 'note') {
        remember();
        select(addObject({ type: 'note', note: '', ...anchor(x - 10, y - 10), width: 20, height: 20 }).id);
        focusField();
      }
      if (mode === 'check' || mode === 'cross') {
        remember();
        addObject({
          type: 'draw', ...defaults.check, strokes: CHECK_STROKES[mode], ...anchor(x - 7, y - 6), width: 14, height: 12, baseWidth: 14, baseHeight: 12,
        });
        refresh();
      }
    });
    overlay.addEventListener('dblclick', (event) => {
      const object = selected();
      if (mode === 'select' && object?.type === 'text' && event.target.closest('[data-id]')) startEditing(object);
    });

    function startDragging(event) {
      const id = Number(event.target.closest('[data-id]')?.dataset.id);
      if (!id) {
        if (selectedId !== null) select(null);
        return;
      }
      event.preventDefault();
      const resizing = event.target.hasAttribute('data-resize');
      message = '';
      if (selectedId !== id) select(id);
      const object = selected();
      let node = overlay.querySelector(`[data-id="${id}"]`);
      const [startX, startY] = toView(event);
      const original = { ...object };
      let moved = false;

      track(event, (next) => {
        const [x, y] = toView(next);
        if (!moved) {
          if (Math.hypot(x - startX, y - startY) * view.scale < 3) return;
          remember();
          moved = true;
        }
        const from = view.viewport.convertToPdfPoint(startX, startY);
        const to = view.viewport.convertToPdfPoint(x, y);
        const dx = to[0] - from[0];
        const dy = to[1] - from[1];
        if (!resizing) {
          object.x = original.x + dx;
          object.y = original.y + dy;
          node.style.transform = cssMatrix(object);
          return;
        }
        const { angle } = object;
        const isLine = object.shape === 'line' || object.shape === 'arrow';
        const smallest = isLine ? 0 : 6;
        let width = Math.max(smallest, original.width + dx * Math.cos(angle) + dy * Math.sin(angle));
        let height = Math.max(smallest, original.height + dx * Math.sin(angle) - dy * Math.cos(angle));
        if (PROPORTIONAL.includes(object.type)) {
          const factor = Math.max(width / original.width, height / original.height);
          width = original.width * factor;
          height = original.height * factor;
          if (object.type === 'stamp') object.size = original.size * factor;
        }
        Object.assign(object, { width, height });
        const redrawn = objectNode(object);
        node.replaceWith(redrawn);
        node = redrawn;
      }, () => { if (moved) refresh(); });
    }

    /** Elemento que resulta de arrastrar entre dos puntos de la vista. */
    function boxObject([startX, startY], [endX, endY]) {
      const box = { width: Math.abs(endX - startX), height: Math.abs(endY - startY) };
      const place = anchor(Math.min(startX, endX), Math.min(startY, endY));
      const { style } = MODES[mode];
      if (mode === 'link') return { type: 'link', address: '', ...place, ...box };
      if (mode === 'crop') return { type: 'link', ...place, ...box }; // Solo mientras se arrastra
      if (mode === 'redact') return { type: 'redact', ...place, ...box };
      if (mode === 'table') return { type: 'shape', shape: 'table', ...defaults.table, ...place, ...box };
      if (style === 'shape') {
        return { type: 'shape', shape: mode, ...defaults.shape, fill: ['rect', 'ellipse'].includes(mode) && defaults.shape.fill, flipX: endX < startX, flipY: endY < startY, ...place, ...box };
      }
      return { type: style === 'mark' ? 'highlight' : mode, color: defaults[style].color, ...place, ...box };
    }

    /** Líneas para subrayar o tachar el texto que toca la zona arrastrada. */
    function markLines([startX, startY], [endX, endY]) {
      const [left, right] = [Math.min(startX, endX), Math.max(startX, endX)];
      const [top, bottom] = [Math.min(startY, endY), Math.max(startY, endY)];
      const touched = view.segments.filter((segment) => segment.right > left && segment.x < right
        && segment.baseline + segment.size * 0.2 > top && segment.baseline - segment.size * 0.8 < bottom);
      const isOneLine = touched.every((segment) => Math.abs(segment.baseline - touched[0].baseline) < 3);
      const lines = touched.map((segment) => ({
        from: isOneLine ? Math.max(left, segment.x) : segment.x,
        to: isOneLine ? Math.min(right, segment.right) : segment.right,
        y: segment.baseline + segment.size * (mode === 'underline' ? 0.14 : -0.28),
      }));
      if (!lines.length) lines.push({ from: left, to: right, y: endY }); // Escaneo o zona sin texto
      return lines.map(({ from, to, y }) => ({ type: 'shape', shape: 'line', ...defaults.mark, ...anchor(from, y), width: to - from, height: 0 }));
    }

    function startBox(event) {
      event.preventDefault();
      const start = toView(event);
      let end = null;
      let ghost = null;
      track(event, (next) => {
        end = toView(next);
        const drawn = objectNode({ id: 0, ...boxObject(start, end) });
        if (ghost) ghost.replaceWith(drawn);
        else overlay.append(drawn);
        ghost = drawn;
      }, () => {
        ghost?.remove();
        if (!end) return;
        const width = Math.abs(end[0] - start[0]);
        const height = Math.abs(end[1] - start[1]);
        const { style } = MODES[mode];
        const isLine = style === 'mark' || mode === 'line' || mode === 'arrow';
        if (isLine ? Math.hypot(width, height) < 4 : width < 3 || height < 3) return;
        if (mode === 'crop') {
          if (width < 20 || height < 20) return;
          const { viewport } = view;
          const [left, right] = [start[0], end[0]].sort((a, b) => a - b);
          const [top, bottom] = [start[1], end[1]].sort((a, b) => a - b);
          setCrop(cropFrom([left / viewport.width, top / viewport.height, right / viewport.width, bottom / viewport.height], viewport, viewport));
          return;
        }
        const added = style === 'mark' ? markLines(start, end) : [boxObject(start, end)];
        remember();
        const [first] = added.map(addObject);
        if (mode === 'link') {
          select(first.id);
          focusField();
        } else refresh();
      });
    }

    function startStroke(event) {
      event.preventDefault();
      const isMarker = mode === 'marker';
      const { color, stroke } = isMarker ? defaults.marker : defaults.draw;
      const points = [toView(event)];
      overlay.insertAdjacentHTML('beforeend', '<svg class="pointer-events-none absolute inset-0 size-full"><path fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>');
      const svg = overlay.lastElementChild;
      const path = svg.firstElementChild;
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', stroke);
      if (isMarker) svg.style.cssText = `opacity:${HIGHLIGHT_OPACITY};mix-blend-mode:multiply`;
      track(event, (next) => {
        const point = toView(next);
        const last = points.at(-1);
        if (Math.hypot(point[0] - last[0], point[1] - last[1]) * view.scale < 1.5) return;
        points.push(point);
        path.setAttribute('d', linePath(points));
      }, () => {
        svg.remove();
        if (points.length < 2) return;
        const xs = points.map(([x]) => x);
        const ys = points.map(([, y]) => y);
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        const width = Math.max(1, Math.max(...xs) - x);
        const height = Math.max(1, Math.max(...ys) - y);
        remember();
        addObject({
          type: 'draw', color, stroke, ...(isMarker ? { blend: true, opacity: HIGHLIGHT_OPACITY } : {}), ...anchor(x, y), width, height, baseWidth: width, baseHeight: height,
          strokes: [points.map(([px, py]) => [px - x, py - y])],
        });
        refresh();
      });
    }

    // Los botones de formato no deben quitar el foco al texto antes de recibir el clic.
    properties.addEventListener('mousedown', (event) => { if (event.target.closest('button')) event.preventDefault(); });

    document.addEventListener('keydown', (event) => {
      if (!mainFile() || element.closest('[hidden]') || document.querySelector('dialog[open]')) return;
      const key = event.key.toLowerCase();
      const isCommand = event.ctrlKey || event.metaKey;
      const shortcut = (action) => { event.preventDefault(); action(); };
      if (isCommand && key === 's') return shortcut(save);
      if (isCommand && key === 'p') return shortcut(print);
      if (event.target.matches('input, textarea, select, [contenteditable]')) return;
      if (isCommand && (key === 'y' || (key === 'z' && event.shiftKey))) return shortcut(redo);
      if (isCommand && key === 'z') return shortcut(undo);
      if (isCommand && key === 'f') return shortcut(() => { tab = 'texto'; setMode('find'); findInput.focus(); });
      if (isCommand && key === 'v' && clipboard) return shortcut(paste);
      const object = selected();
      if (!object || busy) return;
      if (isCommand && key === 'd') return shortcut(duplicateSelected);
      if (isCommand && key === 'c') return shortcut(copySelected);
      if (event.key === 'Delete' || event.key === 'Backspace') return shortcut(removeSelected);
      if (event.key === 'Escape') return shortcut(() => select(null));
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!arrow) return;
      event.preventDefault();
      if (!event.repeat) remember();
      const from = view.viewport.convertToPdfPoint(0, 0);
      const to = view.viewport.convertToPdfPoint(...arrow);
      object.x += to[0] - from[0];
      object.y += to[1] - from[1];
      refresh();
    });

    window.addEventListener('beforeunload', (event) => { if (isUnsaved()) event.preventDefault(); });

    let resizeTimer = null;
    let lastWidth = 0;
    new ResizeObserver(() => {
      const width = scroller.clientWidth;
      if (!mainFile() || !width || Math.abs(width - lastWidth) < 2) return;
      lastWidth = width;
      clearTimeout(resizeTimer);
      // Redibujar cerraría el texto a medias (el teclado del móvil cambia el tamaño).
      const redraw = () => {
        if (busy) resizeTimer = setTimeout(redraw, 300);
        else if (mainFile() && editingId === null) showPage(current);
      };
      resizeTimer = setTimeout(redraw, 150);
    }).observe(scroller);

    const build = () => Caja.buildEditedPdf({ pages, files: files(), numbering, running, watermark, numberShift: Caja.numberShift(pages, numbering) });

    /** Imprime el documento como se ve, con los cambios aunque no se hayan guardado. */
    async function print() {
      if (busy || !mainFile()) return;
      stopEditing();
      refresh();
      setBusy(true);
      notice.show([]);
      try {
        await Caja.printPdf(past.length || isUnsaved() ? build : mainFile(), mainFile().name);
      } catch (error) {
        notice.show([Caja.errorMessage(error, tx('No se pudo preparar la impresión.'))]);
      } finally {
        setBusy(false);
        refresh();
      }
    }

    // --- Guardado -------------------------------------------------------------------
    async function save() {
      if (!isUnsaved() || busy) return;
      stopEditing();
      refresh();
      if (!isUnsaved()) return;
      setBusy(true);
      notice.show([]);
      try {
        const chosen = target || await Caja.chooseTarget(tx`${Caja.baseName(mainFile().name)}-editado.pdf`);
        if (!chosen) return;
        saveButton.disabled = true;
        saveTitle.textContent = tx('Guardando…');
        await Caja.yieldToUi();
        const saving = stateId;
        await chosen.write(await build());
        target = chosen.reusable ? chosen : null;
        savedName = chosen.name;
        savedId = saving;
        storeDraft();
      } catch (error) {
        target = null; // Permite elegir otro sitio en el siguiente intento.
        notice.show([Caja.errorMessage(error, tx('No se pudo guardar el PDF.'))]);
        notice.element.scrollIntoView({ block: 'center' });
      } finally {
        setBusy(false);
        refresh();
      }
    }

    return {
      element,
      addFiles: open,
      recover,
      setDragging: dropzone.setDragging,
      onShow: () => { if (mainFile() && !view) showPage(current); },
    };
  }

  Caja.tools.push({
    id: 'editar-pdf',
    label: tx('Editar PDF'),
    shortLabel: tx('Editar'),
    icon: 'edit',
    description: tx('Cambia y busca textos, firma, sella, dibuja, censura datos y organiza las páginas.'),
    summary: tx('Textos, firmas, sellos y páginas'),
    create,
  });
})(window.Caja);
