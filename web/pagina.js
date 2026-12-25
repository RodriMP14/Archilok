/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
// La página se mudó: la dirección antigua de GitHub lleva a la misma página en la nueva.
if (location.hostname === 'rodrimp14.github.io') {
  location.replace('https://archilok.pages.dev' + location.pathname.replace(/^\/Archilok/i, '') + location.search + location.hash);
}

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
  pausa.addEventListener('click', () => {
    const quieta = escena.classList.toggle('quieta');
    pausa.textContent = quieta ? 'Seguir animación' : 'Pausar animación';
  });
});
