/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Opiniones guardadas en Firestore (Firebase). Lo que se puede leer y escribir lo deciden
 * las reglas de opiniones/firestore.rules, no este archivo: el ID del proyecto es público.
 */
const PROYECTO = ''; // ID del proyecto de Firebase. Pasos en opiniones/LEEME.md
const BASE = `https://firestore.googleapis.com/v1/projects/${PROYECTO}/databases/(default)/documents`;
const MAXIMO = 100;
const TIPOS = { opinion: 'Opinión', idea: 'Idea', error: 'Algo falla' };

const formulario = document.getElementById('formulario');
const estado = document.getElementById('estado');
const lista = document.getElementById('lista');
const avisoLista = document.getElementById('aviso-lista');
const recargar = document.getElementById('recargar');

async function pedir(ruta, cuerpo) {
  const respuesta = await fetch(BASE + ruta, {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
  });
  if (!respuesta.ok) throw Object.assign(new Error('Firestore'), { codigo: respuesta.status });
  return respuesta.json();
}

/** Siempre con textContent: lo que escribe la gente nunca se interpreta como HTML. */
function crear(etiqueta, clase, texto) {
  const elemento = document.createElement(etiqueta);
  if (clase) elemento.className = clase;
  if (texto) elemento.textContent = texto;
  return elemento;
}

function pintar({ fields, createTime }) {
  const estrellas = Math.min(5, Math.max(1, Number(fields.estrellas?.integerValue) || 1));
  const fila = crear('li');
  const arriba = crear('div', 'quien');
  arriba.append(crear('strong', '', fields.nombre?.stringValue.trim() || 'Sin nombre'));
  const nota = crear('span', 'puntos', '★'.repeat(estrellas));
  nota.setAttribute('role', 'img');
  nota.setAttribute('aria-label', `${estrellas} de 5 estrellas`);
  arriba.append(nota);
  const fecha = new Date(createTime).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
  fila.append(arriba, crear('p', 'dato', `${TIPOS[fields.tipo?.stringValue] ?? TIPOS.opinion}, ${fecha}`), crear('p', 'mensaje', fields.texto?.stringValue));
  if (fields.respuesta?.stringValue) {
    const respuesta = crear('div', 'respuesta');
    respuesta.append(crear('strong', '', 'Respuesta de Archilok'), crear('p', 'mensaje', fields.respuesta.stringValue));
    fila.append(respuesta);
  }
  return fila;
}

async function cargar() {
  recargar.hidden = true;
  avisoLista.hidden = false;
  avisoLista.textContent = 'Cargando opiniones…';
  try {
    // Sin orderBy no hace falta crear un índice: el nombre de cada opinión ya las ordena.
    const filas = await pedir(':runQuery', { structuredQuery: {
      from: [{ collectionId: 'opiniones' }],
      where: { fieldFilter: { field: { fieldPath: 'aprobado' }, op: 'EQUAL', value: { booleanValue: true } } },
      limit: MAXIMO,
    } });
    const opiniones = filas.filter((fila) => fila.document).map((fila) => pintar(fila.document));
    lista.replaceChildren(...opiniones);
    avisoLista.hidden = opiniones.length > 0;
    avisoLista.textContent = 'Todavía no hay opiniones publicadas. La primera puede ser la tuya.';
  } catch {
    avisoLista.textContent = 'No se pudieron cargar las opiniones. Revisa tu internet.';
    recargar.hidden = false;
  }
}

/** Números que bajan con el tiempo: así las más nuevas salen primero. */
function nuevoNombre() {
  const letras = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join('');
  return `${9999999999999 - Date.now()}-${letras}`;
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
    if (!datos.get('sitio')) {
      await pedir(`/opiniones?documentId=${nuevoNombre()}`, { fields: {
        nombre: { stringValue: datos.get('nombre').trim() },
        tipo: { stringValue: datos.get('tipo') },
        estrellas: { integerValue: datos.get('estrellas') },
        texto: { stringValue: texto },
        aprobado: { booleanValue: false },
      } });
    }
    formulario.reset();
    estado.textContent = '¡Gracias! Recibimos tu opinión. Aparecerá aquí cuando la revisemos.';
  } catch ({ codigo }) {
    estado.textContent = codigo
      ? 'No se pudo guardar tu opinión. Vuelve a intentarlo más tarde; tu mensaje sigue aquí.'
      : 'No hay conexión. Revisa tu internet y vuelve a enviarla; tu mensaje sigue aquí.';
  } finally {
    boton.disabled = false;
  }
}

// Sin proyecto, la página se queda como viene: «Disponible próximamente».
if (PROYECTO) {
  document.getElementById('entrada').textContent = 'Cuenta qué te gusta, qué falla o qué le falta. No necesitas una cuenta.';
  formulario.hidden = false;
  document.getElementById('opiniones').hidden = false;
  formulario.addEventListener('submit', enviar);
  recargar.addEventListener('click', cargar);
  cargar();
}
