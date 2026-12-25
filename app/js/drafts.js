/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Copia de seguridad de lo que se está editando, por si Archilok se cierra de golpe.
 *
 * Vive en este equipo (IndexedDB) y se borra al guardar, al quitar el archivo o a los
 * siete días. Si el navegador no lo permite, todo sigue funcionando sin copia.
 */
(function (Caja) {
  'use strict';

  const { tx, h, icon } = Caja;
  const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
  const LOCK = 'archilok-borrador-';
  const isEnabled = () => Caja.settings.get('drafts') === 'on';

  let database = null;
  let wipes = 0; // Veces que se ha borrado todo: los archivos hay que volver a escribirlos

  function openDatabase() {
    database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('archilok', 1);
      request.onupgradeneeded = () => { request.result.createObjectStore('drafts'); request.result.createObjectStore('files'); };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return database;
  }

  /** Ejecuta `work(borradores, archivos)` en una sola operación: o se guarda todo, o nada. */
  async function transact(mode, work) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(['drafts', 'files'], mode, { durability: 'strict' }); // Escrito de verdad en el disco, por si se va la luz
      let request;
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
      request = work(transaction.objectStore('drafts'), transaction.objectStore('files'));
    });
  }
  const filesOf = (id) => IDBKeyRange.bound(`${id}/`, `${id}/\uffff`);

  const removeDraft = (id) => transact('readwrite', (drafts, files) => { drafts.delete(id); files.delete(filesOf(id)); });

  /** Guarda las copias de una herramienta en esta ventana. Los fallos no interrumpen a nadie. */
  function createDraft(tool) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    // Mientras la ventana viva tiene el candado: así otra no ofrece recuperar lo que sigue abierto.
    try { navigator.locks?.request(LOCK + id, () => new Promise(() => {})).catch(() => {}); } catch { /* Sin candados. */ }
    let stored = new Set();
    let wipe = wipes;
    let queue = Promise.resolve();
    const run = (work) => { queue = queue.then(work).catch((error) => console.warn('Sin copia de seguridad:', error)); return queue; };
    return {
      /** `files`: Map de clave a archivo; cada uno se escribe una sola vez. */
      save: (name, state, files) => run(async () => {
        if (!isEnabled()) return;
        if (wipe !== wipes) { stored = new Set(); wipe = wipes; }
        const added = [...files].filter(([key]) => !stored.has(key));
        await transact('readwrite', (drafts, saved) => {
          for (const [key, file] of added) saved.put(file, `${id}/${key}`);
          return drafts.put({ id, tool, name, state, savedAt: Date.now() }, id);
        });
        added.forEach(([key]) => stored.add(key));
      }),
      clear: () => run(async () => {
        if (!stored.size) return;
        stored = new Set();
        await removeDraft(id);
      }),
    };
  }

  /** Copias de ventanas que ya no existen, la más reciente primero. Borra las caducadas. */
  async function listDrafts() {
    if (!isEnabled() || !window.indexedDB) return [];
    const all = await transact('readonly', (drafts) => drafts.getAll());
    const { held = [] } = await navigator.locks?.query().catch(() => ({})) || {};
    const alive = new Set(held.map(({ name }) => name));
    const lost = all.filter(({ id }) => !alive.has(LOCK + id));
    for (const { id } of lost.filter(({ savedAt }) => Date.now() - savedAt > MAX_AGE)) await removeDraft(id);
    return lost.filter(({ savedAt }) => Date.now() - savedAt <= MAX_AGE).sort((a, b) => b.savedAt - a.savedAt);
  }

  async function readDraftFiles(id) {
    const files = new Map();
    await transact('readonly', (_, saved) => {
      saved.openCursor(filesOf(id)).onsuccess = ({ target: { result: cursor } }) => {
        if (!cursor) return;
        files.set(cursor.key.slice(id.length + 1), cursor.value);
        cursor.continue();
      };
    });
    return files;
  }

  async function forgetDrafts() {
    wipes += 1;
    if (window.indexedDB) await transact('readwrite', (drafts, files) => { drafts.clear(); files.clear(); });
  }

  /** Aviso al abrir Archilok. `restore(draft, files)` devuelve si se pudo recuperar. */
  async function offerDrafts(holder, restore) {
    const drafts = await listDrafts();
    const when = new Intl.DateTimeFormat(Caja.language, { dateStyle: 'medium', timeStyle: 'short' });
    holder.replaceChildren(...drafts.slice(0, 3).map((draft) => {
      const note = h('p', { class: 'text-sm text-muted text-pretty' }, tx`Archilok se cerró sin guardarlos. Copia del ${when.format(draft.savedAt)}, solo en este equipo.`);
      const act = async (work) => {
        buttons.forEach((button) => { button.disabled = true; });
        try {
          if (await work()) { card.remove(); return; }
        } catch (error) {
          note.textContent = Caja.errorMessage(error, tx('No se pudieron recuperar los cambios.'));
        }
        buttons.forEach((button) => { button.disabled = false; });
      };
      const buttons = [
        h('button', { type: 'button', class: Caja.styles.SECONDARY, onclick: () => act(async () => { await removeDraft(draft.id); return true; }) }, tx('Descartar')),
        h('button', {
          type: 'button', class: Caja.styles.PRIMARY,
          onclick: () => act(async () => {
            if (!await restore(draft, await readDraftFiles(draft.id))) return false;
            await removeDraft(draft.id); // La ventana ya guarda la suya.
            return true;
          }),
        }, tx('Recuperar')),
      ];
      const card = h('div', { class: 'tarjeta mb-5 flex flex-wrap items-center gap-4 border-accent p-4', role: 'status' },
        h('span', { class: 'grid size-11 shrink-0 place-items-center rounded-xl bg-soft text-accent' }, icon('undo', 'size-6')),
        h('div', { class: 'min-w-0 flex-1 basis-56' }, h('p', { class: 'font-semibold wrap-anywhere' }, tx`Tienes cambios sin guardar en «${draft.name}»`), note),
        h('div', { class: 'flex flex-wrap gap-2' }, buttons));
      return card;
    }));
  }

  Object.assign(Caja, { createDraft, offerDrafts, forgetDrafts });
})(window.Caja);
