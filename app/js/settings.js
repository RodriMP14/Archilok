/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Cuadro de configuración. Todo se aplica al momento, menos el idioma. */
(function (Caja) {
  'use strict';

  const { h, icon, styles, tx, settings } = Caja;

  /**
   * `starts`: [{ id, label }], las pantallas con las que puede abrirse la aplicación.
   * Con `searchUpdates` se abre buscando la versión nueva.
   */
  function openSettings(starts, { searchUpdates = false } = {}) {
    let active = searchUpdates ? 'actualizaciones' : 'apariencia';

    /** Una opción: qué es a la izquierda, el control a la derecha y, si hace falta, algo debajo. */
    const row = (title, detail, control, below) => h('div', { class: 'py-4 first:pt-0' },
      h('div', { class: 'flex flex-wrap items-center justify-between gap-x-6 gap-y-3' },
        h('div', { class: 'min-w-0 flex-1 basis-52' },
          h('p', { class: 'text-sm font-medium' }, title),
          detail && h('p', { class: 'mt-0.5 text-sm text-muted text-pretty' }, detail)),
        control),
      below);

    const choice = (key, label, options, detail, onChange) => row(label, detail, Caja.segmented({
      label, hideLabel: true, value: settings.get(key), options: options.map(([value, text]) => ({ value, label: text })),
      onChange: (value) => { settings.set({ [key]: value }); warnStorage(); onChange?.(value); },
    }));

    /** Windows solo deja que elija la persona: el botón abre su pantalla de aplicaciones predeterminadas. */
    const openWithRow = () => (window.archilokInstalado || window.archilokTienda
      ? row(tx('Abrir los PDF con doble clic'), tx('En la pantalla de Windows que se abre, busca «.pdf» y elige Archilok.'), h('button', {
        type: 'button', class: `${styles.SECONDARY} text-sm`, onclick: () => window.chrome.webview.postMessage('predeterminada'),
      }, tx('Elegir en Windows')))
      : '');

    function languageRow() {
      let wanted = Caja.language;
      const confirm = h('div', { class: 'mt-3 space-y-3 rounded-xl bg-page p-4 text-sm', hidden: true, role: 'status' },
        h('p', { class: 'text-pretty' }, tx('Para cambiar el idioma, la aplicación vuelve a empezar y se cierran los archivos abiertos. Guarda antes lo que tengas a medias.')),
        h('button', {
          type: 'button', class: styles.PRIMARY,
          onclick: () => {
            settings.set({ language: wanted });
            if (settings.isStorageBroken()) warnStorage();
            else location.reload();
          },
        }, tx('Cambiar y reiniciar')));
      return row(tx('Idioma'), null, Caja.segmented({
        label: tx('Idioma'), hideLabel: true, value: wanted,
        options: [{ value: 'es', label: 'Español' }, { value: 'en', label: 'English' }],
        onChange: (value) => { wanted = value; confirm.hidden = value === Caja.language; },
      }), confirm);
    }

    function startRow() {
      const current = settings.get('startTool');
      const label = tx('Al abrir la aplicación, mostrar');
      return row(label, null, h('select', {
        'aria-label': label, class: 'w-56 max-w-full rounded-lg border border-line bg-page px-3 py-2 text-base sm:text-sm',
        onchange: (event) => { settings.set({ startTool: event.target.value }); warnStorage(); },
      }, starts.map(({ id, label: name }) => h('option', { value: id, selected: id === current }, name))));
    }

    function signatureRow() {
      const saved = Caja.hasStoredSignature();
      return row(tx('Firma guardada en este equipo'), saved ? tx('Se propone al firmar un PDF') : tx('No hay ninguna'), saved && h('button', {
        type: 'button', class: styles.SECONDARY,
        onclick: () => { Caja.forgetSignature(); render(); close.focus(); },
      }, tx('Borrar firma')));
    }

    const warning = h('p', { class: 'mb-4 rounded-xl bg-danger-soft p-3 text-sm text-danger', role: 'status', hidden: true },
      tx('Este navegador no permite recordar los ajustes: durarán hasta que cierres la aplicación.'));
    const warnStorage = () => { warning.hidden = !settings.isStorageBroken(); };

    const updates = h('div', { class: 'pb-4' }, Caja.createUpdateRow(searchUpdates));
    const YES_NO = [['on', tx('Sí')], ['off', tx('No')]];

    const SECTIONS = [
      { id: 'apariencia', label: tx('Apariencia'), icon: 'sun', rows: () => [
        choice('theme', tx('Aspecto'), [['system', tx('Como el sistema')], ['light', tx('Claro')], ['dark', tx('Oscuro')]]),
        choice('textSize', tx('Tamaño de la letra'), [['normal', 'Normal'], ['large', tx('Grande')], ['larger', tx('Muy grande')]]),
        languageRow(),
      ] },
      { id: 'guardar', label: tx('Al abrir y guardar'), icon: 'save', rows: () => [
        startRow(),
        window.showSaveFilePicker
          ? choice('saveTo', tx('Al guardar'), [['ask', tx('Preguntar dónde')], ['downloads', tx('Usar Descargas')]])
          : row(tx('Al guardar'), tx('Este navegador siempre guarda en Descargas.')),
        openWithRow(),
      ] },
      { id: 'editor', label: tx('Editor de PDF'), icon: 'edit', rows: () => [
        choice('drafts', tx('Guardar una copia mientras editas un PDF'), YES_NO,
          tx('Si se va la luz o Archilok se cierra, al volver te ofrece recuperar los cambios. La copia se queda en este equipo y se borra al guardar o a los 7 días.'),
          (value) => { if (value === 'off') Caja.forgetDrafts().catch((error) => console.warn('Sin copias que borrar:', error)); }),
        choice('dateFormat', tx('Formato de la fecha en el editor de PDF'), [['dmy', tx('Día/mes/año')], ['mdy', tx('Mes/día/año')], ['ymd', tx('Año-mes-día')]]),
        signatureRow(),
      ] },
      { id: 'actualizaciones', label: tx('Actualizaciones'), icon: 'rotate', rows: () => [
        updates,
        Caja.updatesItself ? '' : choice('updateNotice', tx('Avisar si hay una versión nueva'), YES_NO,
          tx('Al abrir Archilok se comprueba por internet, como mucho una vez al día. Nada se descarga sin que tú lo pidas.')),
      ] },
    ];

    const tabs = SECTIONS.map(({ id, label, icon: name }) => h('button', {
      type: 'button', role: 'tab', id: `ajustes-${id}`, 'aria-controls': 'ajustes-panel',
      class: 'flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-muted transition-colors hover:text-ink aria-selected:bg-soft aria-selected:font-medium aria-selected:text-accent max-sm:justify-center max-sm:text-center max-sm:text-xs',
      onclick: () => open(id),
    }, icon(name, 'size-5 shrink-0 max-sm:hidden'), label));
    const tabList = h('div', {
      role: 'tablist', 'aria-label': tx('Configuración'), class: 'grid content-start gap-1 max-sm:grid-cols-2 max-sm:px-4 max-sm:pb-3 sm:border-r sm:border-line sm:px-3 sm:py-2',
      onkeydown: (event) => {
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next = (SECTIONS.findIndex(({ id }) => id === active) + step + SECTIONS.length) % SECTIONS.length;
        open(SECTIONS[next].id);
        tabs[next].focus();
      },
    }, tabs);
    const body = h('div', { class: 'divide-y divide-line' });
    const panel = h('div', { id: 'ajustes-panel', role: 'tabpanel', class: 'relative min-h-0 min-w-0 overflow-y-auto px-4 py-3 sm:px-6' }, warning, body);

    function open(id) {
      active = id;
      panel.scrollTop = 0;
      render();
    }

    function render() {
      tabs.forEach((tab, i) => {
        const isActive = SECTIONS[i].id === active;
        tab.setAttribute('aria-selected', String(isActive));
        tab.tabIndex = isActive ? 0 : -1;
      });
      panel.setAttribute('aria-labelledby', `ajustes-${active}`);
      body.replaceChildren(...SECTIONS.find(({ id }) => id === active).rows());
      warnStorage();
    }

    const close = h('button', {
      type: 'button', class: styles.ICON_BUTTON, 'aria-label': tx('Cerrar la configuración'), title: tx('Cerrar'), onclick: () => dialog.close(),
    }, icon('close'));
    const dialog = h('dialog', {
      // Alto fijo: al cambiar de apartado el cuadro no salta.
      class: 'm-auto h-[min(34rem,92dvh)] max-h-none w-[min(54rem,96vw)] max-w-none flex-col overflow-hidden rounded-2xl bg-surface text-ink shadow-lg backdrop:bg-black/60 open:flex',
      'aria-labelledby': 'titulo-ajustes',
      onclose: () => dialog.remove(),
    },
      h('div', { class: 'flex items-center justify-between gap-3 px-4 py-3 sm:border-b sm:border-line sm:px-6' },
        h('h2', { id: 'titulo-ajustes', class: 'font-title text-lg font-semibold' }, tx('Configuración')), close),
      h('div', { class: 'grid min-h-0 flex-1 max-sm:grid-rows-[auto_minmax(0,1fr)] sm:grid-cols-[13.5rem_minmax(0,1fr)]' }, tabList, panel),
      h('div', { class: 'flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 sm:px-6' },
        h('p', { class: 'text-sm text-muted' }, 'Archilok · ', tx`Versión ${Caja.version}`),
        h('button', { type: 'button', class: styles.SECONDARY, onclick: () => { settings.reset(); render(); } }, tx('Restablecer ajustes'))));
    render();
    document.body.append(dialog);
    dialog.showModal();
  }

  Object.assign(Caja, { openSettings });
})(window.Caja);
