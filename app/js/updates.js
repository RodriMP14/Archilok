/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Actualizaciones y novedades. Es lo único que usa internet: pide la lista de
 * versiones publicadas y no envía nada. Lo hace al pulsar «Buscar actualizaciones»
 * y, si no se ha apagado el aviso, al abrirse, como mucho una vez al día.
 * Si cambia LIST, hay que cambiar también la dirección permitida en index.html,
 * y si cambia PAGE, la de escritorio/Programa.cs.
 */
(function (Caja) {
  'use strict';

  const { h, icon, styles, tx } = Caja;
  const PAGE = 'https://github.com/RodriMP14/Archilok/releases';
  const WEBSITE = 'https://rodrimp14.github.io/Archilok/#descargar';
  const LIST = 'https://api.github.com/repos/RodriMP14/Archilok/releases';
  const SEEN_KEY = 'version'; // La última versión que se abrió en este equipo
  const NOTICE_KEY = 'aviso'; // { at, version }: cuándo se preguntó y la más reciente que había
  const DAY = 24 * 60 * 60 * 1000;
  // Microsoft Store y la página web ponen al día la aplicación sin preguntar.
  const updatesItself = Boolean(window.archilokTienda) || Caja.isWeb;

  /** Mayor que cero si `a` es más nueva que `b`. */
  function compareVersions(a, b) {
    const [left, right] = [a, b].map((version) => version.split('.').map(Number));
    return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
  }

  /** Los puntos («- …») de la descripción de una versión, como texto sin formato. */
  function readNotes(markdown) {
    return (markdown || '').split(/^## Qué descargar/m)[0].split(/\r?\n/)
      .filter((line) => line.startsWith('- '))
      .map((line) => line.slice(2).replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim());
  }

  /** Versiones publicadas más nuevas que esta, de la más reciente a la más antigua. */
  async function findUpdates() {
    const response = await fetch(`${LIST}?per_page=30`, {
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`GitHub respondió ${response.status}`);
    return (await response.json())
      .filter((release) => !release.draft && !release.prerelease && /^v\d+\.\d+\.\d+$/.test(release.tag_name))
      .map((release) => ({
        version: release.tag_name.slice(1), notes: readNotes(release.body), files: release.assets,
      }))
      .filter(({ version }) => compareVersions(version, Caja.version) > 0)
      .sort((a, b) => compareVersions(b.version, a.version));
  }

  // Las novedades se escriben solo en español (CAMBIOS.md).
  const notesList = (versions) => versions.map(({ version, notes }) => h('div', {},
    h('h3', { class: 'text-sm font-semibold' }, tx`Versión ${version}`),
    h('ul', { class: 'mt-1 list-disc space-y-1 pl-5 text-sm text-pretty', lang: 'es' }, notes.map((note) => h('li', {}, note)))));

  let runningCard = null; // Descarga en marcha o lista: sigue ahí al cerrar y volver a abrir la configuración

  /** Descarga la versión dentro del programa instalado y ofrece reiniciar. La descarga la hace Programa.cs. */
  function installSection(version, digest, fallback) {
    const { webview } = window.chrome;
    const section = h('div', { class: 'space-y-3' });
    const button = (text, onclick) => h('button', { type: 'button', class: styles.PRIMARY, onclick }, text);

    function start() {
      const fill = h('div', { class: 'h-full w-full origin-left bg-accent transition-transform duration-200' });
      const bar = h('div', { class: 'h-2 overflow-hidden rounded-full bg-line', role: 'progressbar', 'aria-label': tx('Descargando…'), 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill);
      const paint = (percent) => { fill.style.transform = `scaleX(${percent / 100})`; bar.setAttribute('aria-valuenow', percent); };
      paint(0);
      runningCard = section.parentElement;
      section.replaceChildren(h('p', { class: 'text-sm' }, tx('Descargando…')), bar);
      webview.addEventListener('message', function listen({ data }) {
        if (!data.actualizacion) return;
        if (data.actualizacion === 'avance') { paint(data.porcentaje); return; }
        webview.removeEventListener('message', listen);
        if (data.actualizacion === 'lista') {
          section.replaceChildren(
            h('p', { class: 'text-sm font-medium' }, tx`La versión ${version} está lista.`),
            button(tx('Reiniciar y actualizar'), () => webview.postMessage('reiniciar')),
            h('p', { class: 'text-sm text-muted text-pretty' }, tx('Archilok se cierra, se actualiza y vuelve a abrirse. Guarda antes lo que tengas a medias; tus ajustes y tu firma se conservan.')));
        } else {
          runningCard = null;
          section.replaceChildren(
            h('p', { class: 'rounded-xl bg-danger-soft p-3 text-sm text-danger' }, tx('No se pudo descargar la actualización. Revisa tu internet y vuelve a intentarlo.')),
            h('div', { class: 'flex flex-wrap gap-3' }, button(tx('Reintentar'), start), fallback));
        }
      });
      webview.postMessage(`descargar ${version} ${digest}`);
    }

    section.append(button(tx`Actualizar a la ${version}`, start));
    return section;
  }

  function updateCard(updates) {
    const [{ version, files }] = updates;
    const file = Caja.isDesktop ? `Archilok-Instalador-${version}.exe` : 'archilok.zip';
    // Los archivos tardan unos minutos en aparecer tras publicar la versión.
    const asset = files.find(({ name }) => name === file);
    const href = asset ? `${PAGE}/download/v${version}/${file}` : `${PAGE}/tag/v${version}`;
    const link = (address, className, text) => h('a', { href: address, target: '_blank', rel: 'noopener noreferrer', class: className }, text);
    const digest = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest)?.[1];
    if (window.archilokInstalado && digest) {
      return h('div', { class: 'space-y-4 rounded-xl bg-page p-4' },
        h('p', { class: 'font-medium' }, tx`Hay una versión nueva: ${version}`),
        notesList(updates),
        installSection(version, digest, link(href, styles.SECONDARY, tx('Descargar en el navegador'))));
    }
    return h('div', { class: 'space-y-4 rounded-xl bg-page p-4' },
      h('p', { class: 'font-medium' }, tx`Hay una versión nueva: ${version}`),
      notesList(updates),
      h('div', { class: 'flex flex-wrap items-center gap-3' },
        link(href, styles.PRIMARY, tx`Descargar la ${version}`),
        link(`${PAGE}/tag/v${version}`, styles.SECONDARY, tx('Ver en GitHub'))),
      h('p', { class: 'text-sm text-muted text-pretty' }, Caja.isDesktop
        ? tx('Se descarga en tu navegador. Después guarda tu trabajo, cierra Archilok y abre el instalador: tus ajustes y tu firma se conservan.')
        : tx('Se descarga un ZIP. Descomprímelo en la misma carpeta, reemplaza los archivos y vuelve a abrir la aplicación.')));
  }

  function readNotice() {
    try {
      const { at, version } = JSON.parse(localStorage.getItem(NOTICE_KEY)) || {};
      return { at: Number(at) || 0, version: /^\d+\.\d+\.\d+$/.test(version) ? version : null };
    } catch { return { at: 0, version: null }; }
  }

  function writeNotice(updates) {
    try {
      localStorage.setItem(NOTICE_KEY, JSON.stringify({ at: Date.now(), version: updates[0]?.version ?? null }));
    } catch { /* Sin memoria: se volverá a preguntar al abrir. */ }
  }

  /**
   * Muestra `button` cuando hay una versión nueva. Sin conexión no dice nada.
   * `setText(versión)` escribe el botón.
   */
  async function watchUpdates(button, setText) {
    if (updatesItself) return;
    let version = null;
    const paint = () => {
      button.hidden = !version || compareVersions(version, Caja.version) <= 0 || Caja.settings.get('updateNotice') === 'off';
      if (!button.hidden) setText(version);
    };
    const check = async () => {
      const last = readNotice();
      const age = Date.now() - last.at;
      version = last.version;
      if (Caja.settings.get('updateNotice') === 'on' && !(age >= 0 && age < DAY)) {
        try {
          const updates = await findUpdates();
          writeNotice(updates);
          version = updates[0]?.version ?? null;
        } catch (error) {
          console.info('Sin aviso de versiones:', error);
        }
      }
      paint();
    };
    window.addEventListener('caja:ajustes', paint);
    await check();
  }

  /** Apartado «Actualizaciones» de la configuración. Con `searchNow` busca al momento. */
  function createUpdateRow(searchNow = false) {
    const newsButton = h('button', { type: 'button', class: styles.SECONDARY, onclick: () => openNews(tx('Novedades'), Caja.news) }, tx('Ver novedades'));
    if (updatesItself) {
      return h('div', {},
        h('p', { class: 'text-sm font-medium' }, tx('Actualizaciones')),
        h('p', { class: 'mt-1 mb-3 text-sm text-muted text-pretty' }, Caja.isWeb
          ? tx`Usas la versión web ${Caja.version}, que se actualiza sola. También puedes instalar Archilok en Windows.`
          : tx`Tienes la versión ${Caja.version}. Microsoft Store se encarga de las actualizaciones.`),
        h('div', { class: 'flex flex-wrap gap-3' }, newsButton,
          Caja.isWeb && h('a', { href: WEBSITE, target: '_blank', rel: 'noopener noreferrer', class: styles.SECONDARY }, tx('Descargar para Windows'))));
    }
    const result = h('div', { class: 'mt-3 text-sm', 'aria-live': 'polite', hidden: true });
    const show = (content) => { result.replaceChildren(content); result.hidden = false; };
    const button = h('button', {
      type: 'button', class: styles.SECONDARY,
      onclick: async () => {
        if (button.getAttribute('aria-disabled') === 'true') return;
        if (runningCard) { show(runningCard); return; }
        button.setAttribute('aria-disabled', 'true');
        show(h('p', {}, tx('Buscando…')));
        try {
          const updates = await findUpdates();
          writeNotice(updates);
          show(updates.length ? updateCard(updates) : h('p', {}, tx('Ya tienes la versión más reciente.')));
        } catch (error) {
          console.warn('No se pudieron buscar actualizaciones:', error);
          show(h('p', { class: 'rounded-xl bg-danger-soft p-3 text-danger' }, error instanceof TypeError
            ? tx('No hay conexión con GitHub. Revisa tu internet y vuelve a intentarlo.')
            : tx('No se pudo consultar la lista de versiones. Vuelve a intentarlo más tarde.')));
        }
        button.removeAttribute('aria-disabled');
        result.scrollIntoView({ block: 'nearest' });
      },
    }, tx('Buscar actualizaciones'));
    if (runningCard) show(runningCard);
    else if (searchNow) button.click();
    return h('div', {},
      h('p', { class: 'text-sm font-medium' }, tx('Actualizaciones')),
      h('p', { class: 'mt-1 text-sm text-muted text-pretty' }, tx`Tienes la versión ${Caja.version}. La lista de versiones se consulta en GitHub por internet; tus archivos no se envían.`),
      h('div', { class: 'mt-3 flex flex-wrap gap-3' }, button,
        newsButton),
      result);
  }

  function openNews(title, versions) {
    const dialog = h('dialog', {
      class: 'm-auto max-h-[92dvh] w-[min(34rem,96vw)] max-w-none flex-col rounded-2xl bg-surface text-ink backdrop:bg-black/60 open:flex',
      'aria-labelledby': 'titulo-novedades', onclose: () => dialog.remove(),
    },
      h('div', { class: 'flex items-center justify-between gap-3 p-4 pb-2 sm:px-6' },
        h('h2', { id: 'titulo-novedades', class: 'font-title text-lg font-semibold' }, title),
        h('button', { type: 'button', class: styles.ICON_BUTTON, 'aria-label': tx('Cerrar'), title: tx('Cerrar'), onclick: () => dialog.close() }, icon('close'))),
      h('div', { class: 'min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-2 sm:px-6', tabindex: '0' }, notesList(versions)),
      h('div', { class: 'flex justify-end border-t border-line p-4 sm:px-6' },
        h('button', { type: 'button', class: styles.PRIMARY, autofocus: true, onclick: () => dialog.close() }, tx('Entendido'))));
    document.body.append(dialog);
    dialog.showModal();
  }

  /** La primera vez que se abre una versión nueva, cuenta qué ha cambiado. En un equipo nuevo no dice nada. */
  function showNewsAfterUpdate() {
    let seen;
    try {
      seen = localStorage.getItem(SEEN_KEY);
      if (seen === Caja.version) return;
      // Hasta la 2.6.0 no se apuntaba la versión: si hay ajustes, ya se usaba.
      if (!seen && localStorage.getItem('ajustes')) seen = '2.6.0';
      localStorage.setItem(SEEN_KEY, Caja.version);
    } catch { return; }
    if (!/^\d+\.\d+\.\d+$/.test(seen || '')) return;
    const news = Caja.news.filter(({ version }) => compareVersions(version, seen) > 0);
    if (news.length) openNews(tx`Archilok se actualizó a la ${Caja.version}`, news);
  }

  Object.assign(Caja, { updatesItself, createUpdateRow, showNewsAfterUpdate, watchUpdates });
})(window.Caja);
