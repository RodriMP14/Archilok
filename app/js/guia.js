/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/** Lo que se cuenta de cada herramienta mientras no hay archivos: [icono, título, detalle]. */
(function (Caja) {
  'use strict';

  const { tx } = Caja;

  Caja.guide = {
    'editar-pdf': [
      ['textEdit', tx('Cambia los textos'), tx('Toca una línea para reescribirla, o busca y reemplaza en todo el documento.')],
      ['pen', tx('Firma y marca'), tx('Añade tu firma, sellos, imágenes, notas y resaltados.')],
      ['grid', tx('Ordena las páginas'), tx('Muévelas, gíralas, elimínalas o añade las de otro PDF.')],
    ],
    'unir-pdf': [
      ['merge', tx('Junta varios PDF'), tx('Añade todos los que quieras y guarda un solo archivo.')],
      ['grip', tx('Elige el orden'), tx('Arrastra los archivos en la lista para colocarlos.')],
      ['grid', tx('Solo lo que necesitas'), tx('Escoge las páginas de cada PDF. También sirve para sacar una parte de uno solo.')],
    ],
    'dividir-pdf': [
      ['split', tx('Como tú quieras'), tx('Página por página, cada varias páginas o las partes que escribas.')],
      ['compress', tx('Por peso'), tx('Archivos que no pasen, por ejemplo, de 10 MB para enviarlos por correo.')],
      ['layers', tx('Todo junto en un ZIP'), tx('Con nombres que dicen qué páginas lleva cada archivo.')],
    ],
    'comprimir-pdf': [
      ['compress', tx('Tú decides cuánto'), tx('Elige la calidad, o pide un peso máximo, por ejemplo 2 MB.')],
      ['search', tx('El texto se conserva'), tx('Se puede seguir copiando y buscando.')],
      ['layers', tx('Varios a la vez'), tx('Comprime una lista completa y guárdala en un ZIP.')],
    ],
    'convertir-pdf': [
      ['word', tx('Word editable'), tx('Recupera texto, tablas e imágenes para que los edites.')],
      ['table', tx('Tablas a Excel'), tx('Con los números listos para sumar.')],
      ['eye', tx('Lee escaneos'), tx('Reconoce el texto impreso en español e inglés.')],
    ],
    'word-a-pdf': [
      ['file', tx('Texto de verdad'), tx('En el PDF se puede seleccionar, copiar y buscar.')],
      ['grid', tx('Elige las páginas'), tx('Al terminar, guarda todas o solo las que quieras.')],
      ['layers', tx('Varios a la vez'), tx('Convierte una lista completa y guárdala en un ZIP.')],
    ],
    'imagenes-a-pdf': [
      ['imagePdf', tx('Una por página'), tx('Fotos, capturas o recibos en un solo documento.')],
      ['grip', tx('Elige el orden'), tx('Arrastra las imágenes en la lista para colocarlas.')],
      ['crop', tx('Ajusta la hoja'), tx('A4, carta o según la imagen, con el margen que prefieras.')],
    ],
    'convertir-imagenes': [
      ['convert', tx('JPG, PNG y WebP'), tx('Pasa de uno a otro con un clic.')],
      ['image', tx('Fotos del iPhone'), tx('Abre los HEIC y los convierte a un formato que se ve en todas partes.')],
      ['layers', tx('Varias a la vez'), tx('Convierte una lista completa y guárdala en un ZIP.')],
    ],
    'comprimir-imagenes': [
      ['compress', tx('Menos peso'), tx('Para enviarlas o subirlas más rápido.')],
      ['eye', tx('Compara antes'), tx('Mira el resultado junto al original antes de guardar.')],
      ['layers', tx('Varias a la vez'), tx('Comprime una lista completa y guárdala en un ZIP.')],
    ],
    'mejorar-imagenes': [
      ['zoomIn', tx('Más resolución'), tx('Hasta 4 veces más grande.')],
      ['enhance', tx('Más nitidez'), tx('Limpia el ruido y define los bordes.')],
      ['lock', tx('En tu equipo'), tx('La inteligencia artificial trabaja aquí, sin subir tus fotos.')],
    ],
    'proteger-pdf': [
      ['lock', tx('Pon una contraseña'), tx('La pedirá para abrirse en cualquier programa.')],
      ['eye', tx('Quita la que ya tiene'), tx('Si la conoces, guarda una copia que se abre sola.')],
      ['edit', tx('Libera el documento'), tx('Para los que se abren, pero no dejan editar ni imprimir.')],
    ],
    'quitar-marca': [
      ['search', tx('La busca por ti'), tx('Detecta las marcas y te deja elegir cuáles quitar.')],
      ['layers', tx('Respeta el contenido'), tx('No tapa ni borra lo que hay debajo.')],
      ['grid', tx('Elige las páginas'), tx('Quítala de todo el documento o solo de una parte.')],
    ],
  };
})(window.Caja);
