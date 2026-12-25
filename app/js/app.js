/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Arranque: navegación, tema, arrastre global y modo sin conexión. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, icon } = Caja;
  // Cada grupo tiene su color, en el menú y en la pantalla de sus herramientas.
  const toneOf = (color) => `--tone:var(--${color});--tone-soft:var(--${color}-soft)`;
  const HOME_TONE = '--tone:var(--accent);--tone-soft:var(--soft)';
  const GROUPS = [
    { title: tx('Editar y organizar'), tone: toneOf('pdf'), ids: ['editar-pdf', 'unir-pdf', 'dividir-pdf', 'comprimir-pdf'] },
    { title: tx('Pasar a otro formato'), tone: toneOf('word'), ids: ['convertir-pdf', 'word-a-pdf', 'imagenes-a-pdf'] },
    { title: tx('Imágenes'), tone: toneOf('image'), ids: ['convertir-imagenes', 'comprimir-imagenes', 'mejorar-imagenes'] },
    { title: tx('Proteger y limpiar'), tone: toneOf('care'), ids: ['proteger-pdf', 'quitar-marca'] },
  ];
  // En el celular la barra solo lleva estas y la que esté abierta; las demás, en Inicio.
  const IN_MOBILE_BAR = ['inicio', 'editar-pdf', 'unir-pdf', 'comprimir-pdf', 'convertir-pdf'];
  const root = document.documentElement;

  const tools = [];
  let active = null;

  // --- Navegación (cada herramienta conserva sus archivos al cambiar) -----
  const nav = document.getElementById('nav');
  const main = document.getElementById('herramientas');

  addTool(Caja.createHome({
    groups: GROUPS.map(({ title, tone, ids }) => ({ title, tone, tools: ids.map((id) => Caja.tools.find((tool) => tool.id === id)) })),
    openWith(tool, files) {
      location.hash = tool.id;
      tool.workspace.addFiles(files);
    },
  }));
  for (const { title, tone, ids } of GROUPS) {
    nav.append(h('p', { class: 'px-3 pt-3.5 pb-1 text-xs font-semibold text-muted max-md:hidden' }, title));
    ids.forEach((id) => addTool(Caja.tools.find((tool) => tool.id === id), tone));
  }

  function addTool(tool, tone = HOME_TONE) {
    tools.push(tool);
    tool.link = h('a', {
      href: `#${tool.id}`, style: tone,
      class: `flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm text-ink/85 transition-colors hover:bg-page hover:text-ink aria-[current=page]:bg-(--tone-soft) aria-[current=page]:font-semibold aria-[current=page]:text-ink [@media(min-height:56rem)]:md:py-2 max-md:min-w-0 max-md:flex-1 max-md:flex-col max-md:gap-1 max-md:px-0.5 max-md:py-2 max-md:text-center max-md:text-xs ${IN_MOBILE_BAR.includes(tool.id) ? '' : 'max-md:not-aria-[current=page]:hidden'}`,
    }, icon(tool.icon, 'size-5 shrink-0 text-(--tone)'),
      h('span', { class: 'max-md:hidden' }, tool.navLabel || tool.label),
      h('span', { class: 'md:hidden' }, tool.shortLabel));
    nav.append(tool.link);

    tool.workspace = tool.create();
    const guide = Caja.guide[tool.id];
    tool.section = h('section', { hidden: true, style: tone, class: 'group/tool', 'aria-labelledby': `titulo-${tool.id}` },
      h('div', { class: 'mb-6 flex items-center gap-4 group-data-working/tool:sr-only' },
        guide && Caja.toolBadge(tool, tone, 'size-13 rounded-xl max-sm:hidden', 'size-7'),
        h('div', { class: 'min-w-0' },
          h('h1', { id: `titulo-${tool.id}`, class: 'font-title text-2xl leading-tight font-semibold tracking-tight text-balance' }, tool.label),
          h('p', { class: 'mt-1 text-muted text-pretty' }, tool.description))),
      tool.workspace.element,
      guide && guideCards(guide));
    main.append(tool.section);
  }

  /** Qué ofrece la herramienta. Se quita en cuanto hay un archivo. */
  function guideCards(guide) {
    return h('ul', { class: 'mt-5 grid gap-3 md:grid-cols-3 group-data-working/tool:hidden group-has-data-compact/tool:hidden' },
      guide.map(([name, title, detail]) => h('li', { class: 'tarjeta flex gap-3 p-4' },
        icon(name, 'mt-0.5 size-5 shrink-0 text-(--tone)'),
        h('div', { class: 'min-w-0' },
          h('p', { class: 'text-sm font-semibold' }, title),
          h('p', { class: 'mt-0.5 text-sm text-muted text-pretty' }, detail)))));
  }

  function showCurrentTool() {
    active = tools.find((tool) => `#${tool.id}` === location.hash) || tools[0];
    for (const tool of tools) {
      tool.section.hidden = tool !== active;
      if (tool === active) {
        tool.link.setAttribute('aria-current', 'page');
        tool.link.scrollIntoView({ block: 'nearest', inline: 'center' });
      } else tool.link.removeAttribute('aria-current');
    }
    document.title = active.id === 'inicio' ? 'Archilok' : `${active.label} · Archilok`;
    window.scrollTo(0, 0);
    active.workspace.onShow?.();
  }
  window.addEventListener('hashchange', showCurrentTool);
  if (!location.hash) history.replaceState(null, '', `#${Caja.settings.get('startTool')}`);
  showCurrentTool();

  // --- Soltar archivos en cualquier punto de la ventana -------------------
  const hasFiles = (event) => event.dataTransfer?.types.includes('Files');

  window.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault(); // Sin esto el navegador abriría el archivo.
    active.workspace.setDragging(true);
  });
  window.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) active.workspace.setDragging(false);
  });
  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    active.workspace.setDragging(false);
    active.workspace.addFiles([...event.dataTransfer.files]);
  });

  // --- Archivos abiertos desde Windows (doble clic o «Abrir con») ---------------
  if (Caja.isDesktop) {
    window.chrome.webview.addEventListener('message', async ({ data, additionalObjects }) => {
      if (!data.abrir) return;
      // Copia en memoria: así se puede guardar encima del original y seguir trabajando.
      const files = await Promise.all([...additionalObjects].map(async (handle) => {
        const file = await handle.getFile();
        return new File([await file.arrayBuffer()], file.name, { type: file.type, lastModified: file.lastModified });
      }));
      // Un PDF se abre para leerlo y editarlo; con lo demás se pregunta qué hacer.
      const isOnePdf = files.length === 1 && /\.pdf$/i.test(files[0].name);
      const tool = tools.find(({ id }) => id === (isOnePdf ? 'editar-pdf' : 'inicio'));
      location.hash = tool.id;
      tool.workspace.addFiles(files);
    });
    window.chrome.webview.postMessage('listo');
  }

  // --- Cambios que quedaron sin guardar -------------------------------------
  const editTool = tools.find(({ id }) => id === 'editar-pdf');
  Caja.offerMove(document.getElementById('recuperar'));
  Caja.offerDrafts(document.getElementById('recuperar'), (draft, files) => {
    location.hash = editTool.id;
    return editTool.workspace.recover(draft.state, files);
  }).catch((error) => console.warn('Sin cambios que recuperar:', error));

  // --- Tema y configuración -----------------------------------------------
  const themeButton = document.getElementById('tema');

  function paintThemeButton() {
    const dark = root.dataset.theme === 'dark';
    const label = dark ? tx('Usar modo claro') : tx('Usar modo oscuro');
    themeButton.replaceChildren(icon(dark ? 'sun' : 'moon'), h('span', { class: 'sr-only' }, label));
    themeButton.title = label;
    if (Caja.isDesktop) window.chrome.webview.postMessage({ dark, english: Caja.language === 'en' });
  }
  themeButton.addEventListener('click', () => Caja.settings.set({ theme: root.dataset.theme === 'dark' ? 'light' : 'dark' }));
  window.addEventListener('caja:ajustes', paintThemeButton);
  paintThemeButton();

  const settingsButton = document.getElementById('configuracion');
  settingsButton.append(icon('settings'), h('span', { class: 'max-md:sr-only' }, tx('Configuración')));
  const openSettings = (options) => Caja.openSettings(tools.map(({ id, label, navLabel }) => ({ id, label: navLabel || label })), options);
  settingsButton.addEventListener('click', () => openSettings());

  const noticeButton = document.getElementById('aviso');
  noticeButton.addEventListener('click', () => openSettings({ searchUpdates: true }));

  // Textos escritos en index.html
  for (const node of document.querySelectorAll('[data-tx]')) node.textContent = tx(node.textContent.trim());
  nav.setAttribute('aria-label', tx('Herramientas'));

  document.getElementById('version').textContent = tx`Versión ${Caja.version}`;
  document.getElementById('candado').append(icon('lock', 'size-4'));

  // --- Sin conexión --------------------------------------------------------
  // En file:// no hace falta: todo está ya en el disco.
  if (Caja.isWeb) {
    document.head.append(h('link', { rel: 'manifest', href: 'manifest.webmanifest' }));
    navigator.serviceWorker?.register('sw.js').catch((error) => console.warn('Sin modo offline:', error));
  }

  root.classList.remove('cargando');
  Caja.showNewsAfterUpdate();

  // Con la página ya a la vista, se prepara lo que usará el primer PDF.
  const whenIdle = window.requestIdleCallback || ((task) => setTimeout(task, 500));
  whenIdle(() => Caja.warmUpPdf().catch((error) => console.warn('Lector sin preparar:', error)), { timeout: 3000 });
  whenIdle(() => Caja.watchUpdates(noticeButton, (version) => noticeButton.replaceChildren(
    icon('rotate', 'size-5 shrink-0'),
    h('span', { class: 'font-semibold md:hidden' }, tx('Actualizar')),
    h('span', { class: 'min-w-0 max-md:sr-only' },
      h('strong', { class: 'block font-semibold' }, tx('Hay una versión nueva')),
      h('span', { class: 'block text-xs' }, tx`Actualizar a la ${version}`)))), { timeout: 5000 });
})(window.Caja);
