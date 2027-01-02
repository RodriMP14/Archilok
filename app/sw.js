/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Modo sin conexión cuando la app se sirve por http(s).
 * Al publicar cambios, sube VERSION para que los navegadores los descarguen.
 */
const VERSION = '2.26.0';
const CACHE = `archilok-${VERSION}`;
// Lo que pesa mucho (HEIC, lectura de escaneos, mejora de imágenes) se guarda la primera vez que se usa.
const ASSETS = [
  './',
  'index.html',
  'icon.svg',
  'manifest.webmanifest',
  'archilok.css',
  'vendor/pdf-lib.min.js',
  'vendor/jszip.min.js',
  'vendor/docx-preview.min.js',
  'vendor/pdf.min.js',
  'vendor/pdf.worker.min.js',
  'js/i18n.js',
  'js/en.js',
  'js/settings.js',
  'js/novedades.js',
  'js/updates.js',
  'js/moved.js',
  'js/core.js',
  'js/files.js',
  'js/images.js',
  'js/pdf-crypto.js',
  'js/pdf.js',
  'js/pdf-reader.js',
  'js/ocr.js',
  'js/ocr-words.js',
  'js/ocr-fix.js',
  'js/pdf-layout.js',
  'js/watermark.js',
  'js/pdf-flatten.js',
  'js/pdf-compress.js',
  'js/pdf-editor.js',
  'js/signature.js',
  'js/page-organizer.js',
  'js/docx.js',
  'js/xlsx.js',
  'js/docx-pdf.js',
  'js/enhance.js',
  'js/preview.js',
  'js/print.js',
  'js/ui.js',
  'js/page-picker.js',
  'js/drafts.js',
  'js/guia.js',
  'js/home.js',
  'js/tools/pdf-tools.js',
  'js/tools/convert-images.js',
  'js/tools/compress-images.js',
  'js/tools/convert-pdf.js',
  'js/tools/word-to-pdf.js',
  'js/tools/split-pdf.js',
  'js/tools/compress-pdf.js',
  'js/tools/protect-pdf.js',
  'js/tools/edit-pdf.js',
  'js/tools/remove-watermark.js',
  'js/tools/enhance-images.js',
  'js/app.js',
];

self.addEventListener('install', (event) => {
  // `reload` evita guardar copias viejas de la caché HTTP.
  const requests = ASSETS.map((url) => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => /^(archilok|caja-de-archivos)-/.test(name) && name !== CACHE)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(request, { ignoreSearch: true });
    if (saved) return saved;
    const response = await fetch(request);
    if (response.ok && new URL(request.url).pathname.includes('/vendor/')) {
      // Se espera a guardarlo sin retrasar la respuesta; si no hay sitio, se usa igual.
      event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
    }
    return response;
  })());
});
