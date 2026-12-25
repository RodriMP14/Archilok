/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
const raiz = document.documentElement;

// El instalador solo sirve en Windows: en lo demás se destaca la versión del navegador.
if (!/Windows/.test(navigator.userAgent)) raiz.classList.add('otro-sistema');

// Sin JavaScript, o si se pidieron menos animaciones, todo se ve quieto y completo.
const seMueve = 'IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches;
if (seMueve) raiz.classList.add('anima');

document.addEventListener('DOMContentLoaded', () => {
  if (!seMueve) return;

  const vista = new IntersectionObserver((entradas) => {
    for (const { target, isIntersecting } of entradas) {
      if (!isIntersecting) continue;
      target.classList.add('visto');
      vista.unobserve(target);
    }
  }, { threshold: 0.2 });
  document.querySelectorAll('.aparece').forEach((elemento) => vista.observe(elemento));

  const escena = document.querySelector('.escena');
  const pausa = document.querySelector('.pausa');
  if (!escena || !pausa) return;
  pausa.hidden = false;
  // Fuera de la pantalla la animación no gasta nada.
  new IntersectionObserver(([{ isIntersecting }]) => escena.classList.toggle('fuera', !isIntersecting)).observe(escena);
  pausa.addEventListener('click', () => {
    const quieta = escena.classList.toggle('quieta');
    pausa.textContent = quieta ? 'Seguir animación' : 'Pausar animación';
  });
});

// Al acercarse a un botón de Archilok se adelanta lo que más tarda en bajar, para que abra antes.
const PRIMERO = ['app/index.html', 'app/archilok.css', 'app/vendor/pdf-lib.min.js', 'app/vendor/jszip.min.js'];
function adelantar({ target }) {
  if (!target.closest?.('a[href^="app/"]') || navigator.connection?.saveData) return;
  for (const tipo of ['pointerover', 'focusin']) document.removeEventListener(tipo, adelantar);
  for (const href of PRIMERO) document.head.append(Object.assign(document.createElement('link'), { rel: 'prefetch', href }));
}
for (const tipo of ['pointerover', 'focusin']) document.addEventListener(tipo, adelantar, { passive: true });
