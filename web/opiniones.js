/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Opiniones: las guarda y las entrega opiniones/functions/api/opiniones.js, en Cloudflare.
 * Lo que se acepta lo decide ese programa, no este.
 */
const DIRECCION = '/api/opiniones';
const TIPOS = { opinion: 'Opinión', idea: 'Idea', error: 'Algo falla' };

const formulario = document.getElementById('formulario');
const estado = document.getElementById('estado');
const lista = document.getElementById('lista');
const avisoLista = document.getElementById('aviso-lista');
const recargar = document.getElementById('recargar');

async function pedir(opciones) {
  const respuesta = await fetch(DIRECCION, { credentials: 'omit', cache: 'no-store', ...opciones });
  if (!respuesta.ok) throw Object.assign(new Error('Opiniones'), { codigo: respuesta.status });
  return respuesta.json();
}

/** Siempre con textContent: lo que escribe la gente nunca se interpreta como HTML. */
function crear(etiqueta, clase, texto) {
  const elemento = document.createElement(etiqueta);
  if (clase) elemento.className = clase;
  if (texto) elemento.textContent = texto;
  return elemento;
}

function pintar({ estrellas, tipo, nombre, texto, respuesta, creado }) {
  const puntos = Math.min(5, Math.max(1, Number(estrellas) || 1));
  const fila = crear('li');
  const arriba = crear('div', 'quien');
  arriba.append(crear('strong', '', nombre || 'Sin nombre'));
  const nota = crear('span', 'puntos', '★'.repeat(puntos));
  nota.setAttribute('role', 'img');
  nota.setAttribute('aria-label', `${puntos} de 5 estrellas`);
  arriba.append(nota);
  const fecha = new Date(creado).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
  fila.append(arriba, crear('p', 'dato', `${TIPOS[tipo] ?? TIPOS.opinion}, ${fecha}`), crear('p', 'mensaje', texto));
  if (respuesta) {
    const caja = crear('div', 'respuesta');
    caja.append(crear('strong', '', 'Respuesta de Archilok'), crear('p', 'mensaje', respuesta));
    fila.append(caja);
  }
  return fila;
}

async function cargar() {
  recargar.hidden = true;
  avisoLista.hidden = false;
  avisoLista.textContent = 'Cargando opiniones…';
  try {
    const opiniones = (await pedir()).opiniones.map(pintar);
    lista.replaceChildren(...opiniones);
    avisoLista.hidden = opiniones.length > 0;
    avisoLista.textContent = 'Todavía no hay opiniones publicadas. La primera puede ser la tuya.';
  } catch {
    avisoLista.textContent = 'No se pudieron cargar las opiniones. Revisa tu internet.';
    recargar.hidden = false;
  }
}

async function enviar(evento) {
  evento.preventDefault();
  const datos = new FormData(formulario);
  const texto = datos.get('texto').trim();
  if (texto.length < 5) {
    estado.textContent = 'Escribe un mensaje un poco más largo.';
    formulario.elements.texto.focus();
    return;
  }
  const boton = formulario.querySelector('[type=submit]');
  boton.disabled = true;
  estado.textContent = 'Enviando…';
  try {
    await pedir({
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre: datos.get('nombre'), tipo: datos.get('tipo'), estrellas: Number(datos.get('estrellas')), texto, sitio: datos.get('sitio'),
      }),
    });
    formulario.reset();
    estado.textContent = '¡Gracias! Recibimos tu opinión. Aparecerá aquí cuando la revisemos.';
  } catch ({ codigo }) {
    if (codigo === 429) estado.textContent = 'Ya enviaste varias opiniones. Espera una hora para mandar otra; tu mensaje sigue aquí.';
    else if (codigo) estado.textContent = 'No se pudo guardar tu opinión. Vuelve a intentarlo más tarde; tu mensaje sigue aquí.';
    else estado.textContent = 'No hay conexión. Revisa tu internet y vuelve a enviarla; tu mensaje sigue aquí.';
  } finally {
    boton.disabled = false;
  }
}

formulario.addEventListener('submit', enviar);
recargar.addEventListener('click', cargar);
cargar();
