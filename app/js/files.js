/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Identificación de archivos por su contenido, no por su extensión. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;

  const FORMATS = {
    pdf: { label: 'PDF', ext: 'pdf', mime: 'application/pdf', accept: '.pdf,application/pdf' },
    docx: { label: 'Word (.docx)', ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    jpg: { label: 'JPG', ext: 'jpg', mime: 'image/jpeg', accept: '.jpg,.jpeg,image/jpeg' },
    png: { label: 'PNG', ext: 'png', mime: 'image/png', accept: '.png,image/png' },
    webp: { label: 'WebP', ext: 'webp', mime: 'image/webp', accept: '.webp,image/webp' },
    heic: { label: 'HEIC', ext: 'heic', mime: 'image/heic', accept: '.heic,.heif,image/heic,image/heif' },
  };

  const IMAGE_KINDS = ['jpg', 'png', 'webp', 'heic'];
  const EXTENSIONS = { pdf: 'pdf', docx: 'docx', jpg: 'jpg', jpeg: 'jpg', png: 'png', webp: 'webp', heic: 'heic', heif: 'heic' };
  const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];

  /** Devuelve la clave de FORMATS que corresponde a los primeros bytes, o null. */
  async function detectKind(file) {
    const bytes = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
    const text = String.fromCharCode(...bytes);

    if (text.startsWith('\xff\xd8\xff')) return 'jpg';
    if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
    // Un .docx es un ZIP; al abrirlo se comprueba que contiene un documento.
    if (text.startsWith('PK\x03\x04') && /\.docx$/i.test(file.name)) return 'docx';
    if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'webp';
    if (text.slice(4, 8) === 'ftyp') {
      // AVIF comparte contenedor con HEIC, pero heic2any no lo decodifica.
      const boxEnd = Math.min(new DataView(bytes.buffer).getUint32(0), bytes.length);
      const isAvif = /avif|avis/.test(text.slice(8, boxEnd));
      return !isAvif && HEIC_BRANDS.includes(text.slice(8, 12)) ? 'heic' : null;
    }
    // La especificación permite datos antes de la cabecera del PDF.
    if (text.includes('%PDF-')) return 'pdf';
    return null;
  }

  function listLabels(kinds) {
    return new Intl.ListFormat(Caja.language).format(kinds.map((kind) => FORMATS[kind].label));
  }

  /** Comprueba que el archivo sirve para la herramienta y devuelve su tipo. */
  async function identify(file, allowed) {
    if (file.size === 0) throw new Caja.UserError(tx`«${file.name}» está vacío.`);

    let kind;
    try {
      kind = await detectKind(file);
    } catch {
      // Ocurre al soltar una carpeta o si el archivo se movió o se borró.
      throw new Caja.UserError(tx`No se pudo leer «${file.name}». Si es una carpeta, abre y selecciona sus archivos.`);
    }
    if (allowed.includes(kind)) return kind;
    if (allowed.includes('docx') && /\.docx?$/i.test(file.name)) {
      throw new Caja.UserError(tx`«${file.name}» es un Word antiguo (.doc), está protegido o está dañado. Ábrelo en Word y guárdalo como .docx sin contraseña.`);
    }

    const claimed = EXTENSIONS[file.name.split('.').pop().toLowerCase()];
    if (!kind && allowed.includes(claimed)) {
      throw new Caja.UserError(tx`«${file.name}» parece dañado: su contenido no es ${FORMATS[claimed].label}.`);
    }
    throw new Caja.UserError(tx`«${file.name}» no es compatible. Aquí puedes usar ${listLabels(allowed)}.`);
  }

  /** Nombre del archivo con la extensión que corresponde a su contenido real. */
  function trueName({ file, kind }) {
    const extension = file.name.split('.').pop().toLowerCase();
    return EXTENSIONS[extension] === kind ? file.name : `${Caja.baseName(file.name)}.${FORMATS[kind].ext}`;
  }

  Object.assign(Caja, { FORMATS, IMAGE_KINDS, identify, listLabels, trueName });
})(window.Caja);
