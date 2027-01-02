/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Lectura y dibujo de PDF con pdf.js (pdf-lib escribe PDF, pero no los muestra). */
(function (Caja) {
  'use strict';

  const { tx } = Caja;

  const MAX_CANVAS_SIDE = 8000;

  async function loadPdfJs() {
    await Caja.loadScript('vendor/pdf.min.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    // En file:// el navegador prohíbe los workers; cargado como script normal,
    // pdf.js lo detecta y trabaja en el hilo principal.
    if (location.protocol === 'file:') await Caja.loadScript('vendor/pdf.worker.min.js');
  }

  let sharedWorker = null;

  /** Un solo worker para todos los documentos: arrancar uno por cada PDF es lento. */
  function getWorker() {
    if (location.protocol === 'file:') return null;
    if (!sharedWorker || sharedWorker.destroyed) sharedWorker = new pdfjsLib.PDFWorker();
    return sharedWorker;
  }

  /** Deja listo el lector para que el primer PDF se abra antes. */
  async function warmUpPdf() {
    await loadPdfJs();
    getWorker();
  }

  /** Abre el PDF para lectura. Quien llama debe ejecutar `doc.destroy()`. */
  async function readPdf(file) {
    await loadPdfJs();
    const worker = getWorker();
    try {
      return await pdfjsLib.getDocument({
        ...(worker ? { worker } : {}),
        data: await file.arrayBuffer(),
        isEvalSupported: false, // Un PDF malicioso no debe poder ejecutar código.
        useSystemFonts: true,
        verbosity: 0,
      }).promise;
    } catch (error) {
      if (error.name === 'PasswordException') {
        throw new Caja.UserError(tx('Este PDF está protegido. Quítale la contraseña e inténtalo de nuevo.'));
      }
      console.error(error);
      if (sharedWorker === worker) sharedWorker = null; // Por si el fallo fue suyo; los documentos abiertos lo conservan.
      throw new Caja.UserError(tx('No se pudo leer este PDF: el archivo está dañado.'));
    }
  }

  /**
   * Devuelve ya la memoria de esos canvas, o de los que haya dentro de esos elementos.
   * Quitarlos de la página no basta: el navegador puede tardar minutos en soltarla.
   */
  function freeCanvases(...nodes) {
    for (const node of nodes) {
      const found = node instanceof HTMLCanvasElement ? [node] : node?.querySelectorAll?.('canvas') || [];
      for (const canvas of found) canvas.width = canvas.height = 0;
    }
  }

  /** Pone `next` en lugar de lo que hubiera y libera lo anterior. */
  function swapContent(holder, ...next) {
    const old = [...holder.childNodes].filter((node) => !next.includes(node));
    holder.replaceChildren(...next);
    freeCanvases(...old);
  }

  /** El mismo pincel, pero sin las letras horizontales: lo demás se dibuja igual. */
  function skipText(context) {
    for (const name of ['fillText', 'strokeText']) {
      const draw = context[name].bind(context);
      context[name] = (...args) => {
        const { a, b } = context.getTransform();
        if (a <= 0 || Math.abs(b) > a * 0.1) draw(...args);
      };
    }
  }

  /** Las zonas transparentes se dibujan en lienzos aparte que pide pdf.js: esos tampoco llevan letras. */
  function renderWithoutText(page, context, viewport) {
    skipText(context);
    const transport = page._transport;
    const factory = transport.canvasFactory;
    const create = (width, height) => {
      const made = factory.create(width, height);
      skipText(made.context);
      return made;
    };
    // pdf.js la toma al empezar: enseguida se devuelve la suya para los demás dibujos.
    transport.canvasFactory = { create, reset: (...args) => factory.reset(...args), destroy: (...args) => factory.destroy(...args) };
    try {
      return page.render({ canvasContext: context, viewport, intent: 'print' }).promise;
    } finally {
      transport.canvasFactory = factory;
    }
  }

  /** Dibuja la página en un canvas nuevo. Quien llama lo libera con `freeCanvases`. */
  async function renderPage(page, viewport, { hideText = false } = {}) {
    const longest = Math.max(viewport.width, viewport.height);
    if (longest > MAX_CANVAS_SIDE) {
      viewport = viewport.clone({ scale: viewport.scale * MAX_CANVAS_SIDE / longest });
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    // Con «display» pdf.js se detiene si la pestaña pasa a segundo plano; con «print», no.
    try {
      if (hideText) await renderWithoutText(page, context, viewport);
      else await page.render({ canvasContext: context, viewport, intent: 'print' }).promise;
    } catch (error) {
      freeCanvases(canvas);
      throw error;
    }
    return canvas;
  }

  const toHex = (rgb) => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;

  /** Color de fondo (el más repetido) y de tinta (el más distinto) en una zona del canvas. */
  function sampleColors(canvas, x, y, width, height) {
    const left = Math.max(0, Math.floor(x));
    const top = Math.max(0, Math.floor(y));
    const w = Math.min(canvas.width - left, Math.ceil(width));
    const h = Math.min(canvas.height - top, Math.ceil(height));
    if (w < 1 || h < 1) return { background: '#ffffff', ink: '#000000', isLight: true };

    // Cada punto como un solo número (azul, verde y rojo), contando de una vez los iguales seguidos.
    const points = new Uint32Array(canvas.getContext('2d').getImageData(left, top, w, h).data.buffer);
    const counts = new Map();
    for (let i = 0; i < points.length;) {
      const key = points[i] & 0xffffff;
      const start = i;
      do i += 1; while (i < points.length && (points[i] & 0xffffff) === key);
      counts.set(key, (counts.get(key) || 0) + i - start);
    }
    let common = 0xffffff;
    let best = 0;
    for (const [key, count] of counts) if (count > best) [common, best] = [key, count];

    const split = (key) => [key & 255, (key >> 8) & 255, key >> 16];
    const background = split(common);
    let ink = [0, 0, 0];
    let farthest = 0;
    for (const key of counts.keys()) {
      const rgb = split(key);
      const distance = Math.hypot(rgb[0] - background[0], rgb[1] - background[1], rgb[2] - background[2]);
      if (distance > farthest) [ink, farthest] = [rgb, distance];
    }
    return {
      background: toHex(background),
      ink: toHex(ink),
      isLight: (background[0] * 0.3 + background[1] * 0.59 + background[2] * 0.11) > 200,
    };
  }

  Object.assign(Caja, { readPdf, warmUpPdf, renderPage, sampleColors, freeCanvases, swapContent });
})(window.Caja);
