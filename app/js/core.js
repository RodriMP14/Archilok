/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Utilidades compartidas: DOM, formato, descargas y errores.
 *
 * Los scripts son clásicos (no `type="module"`) a propósito: los navegadores
 * bloquean los módulos ES en file://, y la app debe abrirse con doble clic.
 * Cada archivo añade su parte al único global, `Caja`.
 */

// La aplicación de escritorio (.exe) muestra esta misma página en su propia ventana.
Caja.isDesktop = location.hostname === 'caja.example' && Boolean(window.chrome?.webview);
Caja.isWeb = location.protocol.startsWith('http') && !Caja.isDesktop; // Abierta desde una página web

(function (Caja) {
  'use strict';

  const { tx } = Caja;

  /** Error cuyo mensaje se puede mostrar tal cual a la persona usuaria. */
  class UserError extends Error {}

  /** Traduce cualquier error a un texto legible y deja el detalle en consola. */
  function errorMessage(error, fallback) {
    if (error instanceof UserError) return error.message;
    console.error(error);
    return fallback;
  }

  /**
   * Crea un elemento. `props` admite atributos, `class`, `html` y manejadores
   * `onclick`, `oninput`… Los valores null/false se omiten.
   */
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'html') el.innerHTML = value; // Solo para iconos propios.
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : value);
    }
    el.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
    return el;
  }

  const ICONS = {
    merge: '<path d="M6 3v3c0 4 6 4 6 9v6M18 3v3c0 4-6 4-6 9M9 18l3 3 3-3"/>',
    split: '<path d="M12 3v6c0 5-6 5-6 11M12 9c0 5 6 5 6 11M3 17l3 3 3-3M15 17l3 3 3-3"/>',
    print: '<path d="M7 8V3h10v5M7 17H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-2M7 14h10v7H7zM16.500 11h.01"/>',
    convert: '<path d="M4 9h13l-4-4M20 15H7l4 4"/>',
    compress: '<path d="M12 3v6M9 6l3 3 3-3M12 21v-6M9 18l3-3 3 3M4 12h16"/>',
    imagePdf: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M8 18l3-4 2 2 1.500-2L17 18z"/>',
    word: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M8 12l1.500 6 2.500-5 2.500 5 1.500-6"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
    enhance: '<path d="M11 4l1.800 5.200L18 11l-5.200 1.800L11 18l-1.800-5.200L4 11l5.200-1.800zM18 15l.8 2.200L21 18l-2.200.8L18 21l-.8-2.200L15 18l2.200-.8z"/>',
    eraser: '<path d="M9 19l-5-5a1.5 1.5 0 0 1 0-2l8-8a1.5 1.5 0 0 1 2 0l6 6a1.5 1.5 0 0 1 0 2l-7 7M6 20h14M8.500 8.500l7 7"/>',
    pointer: '<path d="M6 4l12 7-5 1.500L10.500 18z"/>',
    textEdit: '<path d="M4 6V4h10v2M9 4v12M7 16h4M15 20l5-5M13 20h2"/>',
    textAdd: '<path d="M4 7V5h12v2M10 5v13M8 18h4M19 13v6M16 16h6"/>',
    cover: '<rect x="4" y="7" width="16" height="10" rx="1" fill="currentColor"/>',
    highlight: '<path d="M9 14l-2 5h4l1-2M9 14l7-9 4 3-7 9zM4 21h16"/>',
    pen: '<path d="M3 17c3-8 6-10 7-8s-4 8-2 9 5-6 7-6 0 5 2 5 2-1 4-2"/>',
    image: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M4 16l5-5 4 4 2-2 5 4M15 9h.01"/>',
    rotate: '<path d="M19 12a7 7 0 1 1-2-5l2 2M19 4v5h-5"/>',
    trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
    undo: '<path d="M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3"/>',
    redo: '<path d="M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h3"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    layers: '<path d="M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
    ellipse: '<ellipse cx="12" cy="12" rx="8" ry="6"/>',
    line: '<path d="M5 19L19 5"/>',
    arrow: '<path d="M5 19L19 5M10 5h9v9"/>',
    underline: '<path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14"/>',
    strike: '<path d="M16 7c-1-2-2.500-3-4.500-3C9 4 7.500 5.500 7.500 7.500c0 5 9 3.500 9 8.500 0 2.500-2 4-4.500 4S8 19 7 17M4 12h16"/>',
    check: '<path d="M5 13l5 5L20 6"/>',
    calendar: '<rect x="4" y="6" width="16" height="14" rx="1"/><path d="M4 10h16M8 3v4M16 3v4"/>',
    pageAdd: '<path d="M13 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M12 10v7M8.500 13.500h7M16 5h5M18.500 2.500v5"/>',
    pageBlank: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M12 9v6M9 12h6"/>',
    extract: '<path d="M12 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5M11 13l9-9M14 4h6v6"/>',
    number: '<path d="M9 4L7 20M17 4l-2 16M4 9h16M4 15h16"/>',
    left: '<path d="M15 6l-6 6 6 6"/>',
    right: '<path d="M9 6l6 6-6 6"/>',
    zoomIn: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4M11 8.500v5M8.500 11h5"/>',
    zoomOut: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4M8.500 11h5"/>',
    file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    save: '<path d="M5 4h11l4 4v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 4v5h7V4M8 20v-6h8v6"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    eye: '<path d="M3 12c3-5 6-7 9-7s6 2 9 7c-3 5-6 7-9 7s-6-2-9-7z"/><circle cx="12" cy="12" r="3"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>',
    stamp: '<path d="M9 13c1-3-1-4-1-6a4 4 0 0 1 8 0c0 2-2 3-1 6M5 17v-2a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2zM5 21h14"/>',
    note: '<path d="M5 4h14a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7l-5 4v-4H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 9h8M8 13h5"/>',
    marker: '<path d="M4 17c4-9 7-10 8-7s-3 7 0 7 4-5 8-6" stroke-width="4" opacity=".55"/>',
    dot: '<circle cx="12" cy="12" r="4" fill="currentColor"/>',
    table: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M4 10h16M4 14.500h16M10 5v14"/>',
    link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
    drop: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>',
    header: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M8 6.500h8M8 17.500h8"/>',
    crop: '<path d="M7 3v14h14M3 7h14v14"/>',
    censor: '<path d="M4 6h16M4 18h9"/><rect x="4" y="10" width="16" height="4" fill="currentColor"/>',
    grid: '<rect x="4" y="4" width="6" height="7" rx="1"/><rect x="14" y="4" width="6" height="7" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
    home: '<path d="M4 11l8-7 8 7M6 9.500V20h12V9.500M10 20v-6h4v6"/>',
    grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="2.500"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M10.300 3h3.400l.6 2.600 1.900 1.100 2.600-.8 1.700 3-2 1.800v2.600l2 1.800-1.700 3-2.600-.8-1.900 1.100-.6 2.600h-3.400l-.6-2.600-1.900-1.100-2.600.8-1.700-3 2-1.800v-2.600l-2-1.800 1.700-3 2.600.8 1.900-1.100z"/>',
    lock: '<path d="M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM8 11V7a4 4 0 0 1 8 0v4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500L19 19M5 19l1.500-1.500M17.500 6.500L19 5"/>',
    moon: '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z"/>',
  };

  function icon(name, className = 'size-5') {
    return h('span', {
      class: `inline-flex shrink-0 ${className}`,
      'aria-hidden': 'true',
      html: `<svg viewBox="0 0 24 24" class="size-full" fill="none" stroke="currentColor" stroke-width="1.750" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`,
    });
  }

  /** Color de cada tipo de archivo: rojo PDF, azul Word, violeta imágenes. */
  function tint(kind) {
    if (kind === 'pdf') return 'bg-pdf-soft text-pdf';
    if (kind === 'docx') return 'bg-word-soft text-word';
    return 'bg-image-soft text-image';
  }

  const decimal = new Intl.NumberFormat(Caja.language, { maximumFractionDigits: 1 });

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1000 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return `${decimal.format(value)} ${units[unit]}`;
  }

  const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

  const baseName = (name) => name.replace(/\.[^.]+$/, '') || name;

  /** Quita los caracteres que Windows, macOS o Linux no aceptan en un nombre. */
  function safeFileName(name, fallback) {
    return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/, '').trim() || fallback;
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = h('a', { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    // Algunos navegadores leen la URL después del clic.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  const MIME_TYPES = {
    pdf: 'application/pdf', zip: 'application/zip', txt: 'text/plain',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic',
  };

  /**
   * Pregunta dónde guardar. Devuelve null si se cancela, o { name, reusable, write(blob) }.
   * Hay que llamarla nada más pulsar el botón: el navegador exige un clic reciente.
   * Donde no se puede elegir carpeta (Firefox, Safari, móvil) se descarga. Si el
   * sitio elegido no admite escritura también, y `name` pasa a decirlo.
   */
  let isPickerBroken = false; // Este navegador deja elegir sitio, pero no escribir en él

  async function chooseTarget(suggestedName) {
    const extension = suggestedName.split('.').pop().toLowerCase();
    const mime = MIME_TYPES[extension];
    if (window.showSaveFilePicker && mime && !isPickerBroken && Caja.settings.get('saveTo') === 'ask') {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName, id: 'caja', types: [{ accept: { [mime]: [`.${extension}`] } }],
        });
        return handleTarget(handle, suggestedName);
      } catch (error) {
        if (error.name === 'AbortError') return null;
        console.warn('Se descarga en su lugar:', error);
      }
    }
    return { name: tx`${suggestedName} (en la carpeta Descargas)`, reusable: false, write: async (blob) => Caja.download(blob, suggestedName) };
  }

  function handleTarget(handle, suggestedName) {
    const target = {
      name: handle.name,
      reusable: true,
      async write(blob) {
        try {
          const stream = await handle.createWritable();
          await stream.write(blob);
          await stream.close();
        } catch (error) {
          // Archivo abierto en otro programa, carpeta protegida, permiso denegado…
          console.warn(`No se pudo escribir en «${handle.name}»; se descarga:`, error);
          if (error.name === 'NotAllowedError' || error.name === 'SecurityError') isPickerBroken = true;
          await removeEmpty(handle);
          Caja.download(blob, handle.name || suggestedName);
          target.reusable = false;
          target.name = tx`${handle.name} (en la carpeta Descargas)`;
        }
      },
    };
    return target;
  }

  /** Al elegir un nombre nuevo el navegador crea un archivo vacío: no debe quedar ahí. */
  async function removeEmpty(handle) {
    try {
      if ((await handle.getFile()).size === 0) await handle.remove?.();
    } catch { /* Sin permiso tampoco para esto. */ }
  }
  /** Empaqueta `[{ name, blob }]`; numera los nombres repetidos. */
  async function createZip(entries, onProgress) {
    const zip = new JSZip();
    const used = new Set();
    for (const { name, blob } of entries) {
      const dot = name.lastIndexOf('.');
      let unique = name;
      for (let n = 2; used.has(unique.toLowerCase()); n += 1) {
        unique = `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
      }
      used.add(unique.toLowerCase());
      zip.file(unique, blob);
    }
    // STORE: las imágenes ya están comprimidas; recomprimir solo gasta tiempo.
    return zip.generateAsync({ type: 'blob', compression: 'STORE' }, ({ percent }) => onProgress?.(percent / 100));
  }

  /** Cede el hilo para que el navegador pinte el progreso. */
  const yieldToUi = () => new Promise((resolve) => setTimeout(resolve, 0));

  const loadedScripts = new Map();

  /** Carga una librería pesada solo la primera vez que hace falta. */
  function loadScript(src) {
    if (!loadedScripts.has(src)) {
      loadedScripts.set(src, new Promise((resolve, reject) => {
        const script = h('script', { src, onload: resolve });
        script.addEventListener('error', () => {
          loadedScripts.delete(src);
          reject(new Error(`No se pudo cargar ${src}`));
        });
        document.head.append(script);
      }));
    }
    return loadedScripts.get(src);
  }

  Object.assign(Caja, {
    UserError, errorMessage, h, icon, tint, formatBytes, plural, baseName, safeFileName,
    download, chooseTarget, createZip, yieldToUi, loadScript, tools: [],
  });
})(window.Caja);
