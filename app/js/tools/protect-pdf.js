/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Herramienta «Contraseña de PDF»: ponerla o quitarla. */
(function (Caja) {
  'use strict';

  const { tx, h } = Caja;

  function create() {
    let mode = 'add';
    let password = '';
    let repeated = '';

    const hint = h('p', { class: 'text-sm text-muted text-pretty' });
    const problem = h('p', { class: 'text-sm text-danger', role: 'status' });
    const field = (label, onInput) => Caja.passwordField({
      label, onInput: (value) => { onInput(value); check(); tool.reset(); },
      onEnter: () => { if (isReady()) tool.element.querySelector('[data-key=primary]')?.click(); },
    });
    const first = field(tx('Contraseña nueva'), (value) => { password = value; });
    const second = field(tx('Repítela'), (value) => { repeated = value; });
    const fields = h('div', { class: 'space-y-2' }, h('div', { class: 'grid gap-4 sm:grid-cols-2' }, first.element, second.element), problem);

    const isReady = () => mode === 'remove' || (password && password === repeated);
    function check() {
      problem.textContent = repeated && password !== repeated && !password.startsWith(repeated) ? tx('Las dos contraseñas no son iguales.') : '';
    }
    function setMode(value) {
      mode = value;
      fields.hidden = mode === 'remove';
      hint.textContent = mode === 'add'
        ? tx('Pedirá la contraseña para abrirse en cualquier programa. Apúntala: si la olvidas, nadie puede recuperarla.')
        : tx('Añade un PDF con contraseña, o uno que se abre pero no deja editar ni imprimir. Se guarda una copia libre; el original no cambia.');
    }
    setMode(mode);

    const choice = Caja.segmented({
      label: tx('Qué hacer'), value: mode,
      options: [{ value: 'add', label: tx('Poner contraseña') }, { value: 'remove', label: tx('Quitar contraseña') }],
      onChange: (value) => { setMode(value); tool.reset(); },
    });

    const tool = Caja.createBatchTool({
      kinds: ['pdf'],
      noun: [tx('archivo'), tx('archivos')],
      done: [tx('listo'), tx('listos')],
      zipName: tx('pdf-protegidos.zip'),
      async inspect(item) {
        const details = await Caja.inspectPdf(item);
        // Quien trae un PDF con contraseña casi siempre viene a quitársela.
        if (mode === 'add' && !password && tool.items.length === 1 && Caja.hadPassword(item.file)) choice.querySelector('[value=remove]').click();
        return details;
      },
      options: h('div', { class: 'space-y-4' }, choice, hint, fields),
      action: () => ({
        label: mode === 'add' ? tx('Proteger') : tx('Quitar contraseña'), icon: 'lock', disabled: !isReady(),
        title: mode === 'add' && !isReady() ? tx('Escribe la contraseña dos veces') : null,
      }),
      async process({ file }) {
        const base = Caja.baseName(file.name);
        if (mode === 'remove') {
          const kind = Caja.unlockedKind(file);
          if (!kind) throw new Caja.UserError(tx('Este PDF no tiene contraseña ni candado que quitar.'));
          return kind === 'password'
            ? { blob: file, name: tx`${base}-sin-clave.pdf`, text: tx('Se abre sin contraseña') }
            : { blob: file, name: tx`${base}-sin-candado.pdf`, text: tx('Sin el candado de editar e imprimir') };
        }
        return { blob: await Caja.encryptPdf(file, password), preview: file, name: tx`${base}-protegido.pdf`, text: tx('Protegido con contraseña (AES de 256 bits)') };
      },
    });
    return tool;
  }

  Caja.tools.push({
    id: 'proteger-pdf',
    label: tx('Contraseña de PDF'),
    shortLabel: tx('Contraseña'),
    icon: 'lock',
    description: tx('Protege tus PDF con contraseña, quita la que ya tienen si la conoces, o libera los que se abren pero no dejan editar ni imprimir.'),
    summary: tx('Ponla, quítala o desbloquea'),
    create,
  });
})(window.Caja);
