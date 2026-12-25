/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Pantalla de inicio: todas las herramientas, o las que sirven para el archivo que sueltes. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;
  const { h, icon, plural } = Caja;
  const IMAGES = Caja.IMAGE_KINDS;

  // Qué abre cada herramienta.
  const ACCEPTS = {
    'unir-pdf': ['pdf'], 'editar-pdf': ['pdf'], 'quitar-marca': ['pdf'], 'convertir-pdf': ['pdf'], 'word-a-pdf': ['docx'],
    'dividir-pdf': ['pdf'], 'comprimir-pdf': ['pdf'], 'proteger-pdf': ['pdf'],
    'convertir-imagenes': IMAGES, 'comprimir-imagenes': IMAGES, 'mejorar-imagenes': IMAGES, 'imagenes-a-pdf': IMAGES,
  };
  const ONE_FILE = ['editar-pdf', 'quitar-marca'];

  /** Icono de la herramienta con el color de su grupo. */
  function toolBadge(tool, tone, size = 'size-10 rounded-lg', iconSize = 'size-5') {
    return h('span', { style: tone, class: `grid shrink-0 place-items-center bg-(--tone-soft) text-(--tone) ${size}` }, icon(tool.icon, iconSize));
  }

  function createHome({ groups, openWith }) {
    let files = [];
    const notice = Caja.createNotice();
    const dropzone = Caja.createDropzone({ kinds: ['pdf', 'docx', ...IMAGES], onFiles: addFiles, slim: true });
    dropzone.setCompact(false, tx('Suelta aquí un archivo y te decimos qué puedes hacer'));
    const content = h('div', { class: 'space-y-6', 'aria-live': 'polite' });

    const tones = new Map(groups.flatMap(({ tone, tools }) => tools.map(({ id }) => [id, tone])));

    function card(tool) {
      const body = [
        Caja.toolBadge(tool, tones.get(tool.id)),
        h('span', { class: 'min-w-0' },
          h('span', { class: 'block font-medium' }, tool.label),
          h('span', { class: 'block text-sm text-muted text-pretty' }, tool.summary)),
      ];
      const look = 'tarjeta flex items-center gap-3 p-3 text-left transition-colors hover:border-accent';
      if (!files.length) return h('a', { href: `#${tool.id}`, class: look }, body);
      return h('button', {
        type: 'button', class: look,
        onclick: () => {
          const chosen = files;
          clear();
          openWith(tool, chosen);
        },
      }, body);
    }

    const grid = (tools) => h('div', { class: 'grid gap-3 sm:grid-cols-2 min-[68.75rem]:grid-cols-3' }, tools.map(card));

    async function addFiles(picked) {
      notice.show([]);
      const kinds = new Set();
      const errors = [];
      const valid = [];
      for (const file of picked) {
        try {
          kinds.add(await Caja.identify(file, ['pdf', 'docx', ...IMAGES]));
          valid.push(file);
        } catch (error) {
          errors.push(Caja.errorMessage(error, tx`No se pudo leer «${file.name}».`));
        }
      }
      const tools = groups.flatMap((group) => group.tools).filter(({ id }) => [...kinds].every((kind) => ACCEPTS[id].includes(kind))
        && (valid.length === 1 || !ONE_FILE.includes(id)));
      if (valid.length && !tools.length) errors.push(tx('Esos archivos son de tipos distintos. Suéltalos por separado: PDF, Word o imágenes.'));
      notice.show(errors);
      if (!valid.length || !tools.length) return;
      files = valid;
      dropzone.setCompact(true, tx('Elegir otros archivos'));
      const name = valid.length === 1 ? tx`«${valid[0].name}»` : tx`estos ${plural(valid.length, tx('archivo'), tx('archivos'))}`;
      content.replaceChildren(h('div', { class: 'space-y-3' },
        h('div', { class: 'flex items-start justify-between gap-3' },
          h('h2', { class: 'min-w-0 font-title text-lg font-semibold wrap-anywhere' }, tx`¿Qué hacemos con ${name}?`),
          h('button', { type: 'button', class: `${Caja.styles.BUTTON} shrink-0 px-2 py-1 text-sm text-muted hover:text-ink`, onclick: clear }, tx('Ver todas'))),
        grid(tools)));
      content.querySelector('button.tarjeta')?.focus({ preventScroll: true });
    }

    function clear() {
      files = [];
      dropzone.setCompact(false, tx('Suelta aquí un archivo y te decimos qué puedes hacer'));
      content.replaceChildren(...groups.map(({ title, tools }) => h('div', { class: 'space-y-2.5' },
        h('h2', { class: 'text-sm font-semibold' }, title), grid(tools))));
    }

    clear();
    return {
      id: 'inicio', label: tx('¿Qué necesitas hacer?'), navLabel: tx('Inicio'), shortLabel: tx('Inicio'), icon: 'home',
      description: tx('PDF, Word e imágenes, sin subir nada a internet.'),
      create: () => ({
        element: h('div', { class: 'space-y-6' }, h('div', { class: 'space-y-3' }, dropzone.element, notice.element), content),
        addFiles, setDragging: dropzone.setDragging,
      }),
    };
  }

  Object.assign(Caja, { createHome, toolBadge });
})(window.Caja);
