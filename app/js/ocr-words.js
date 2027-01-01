/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Vocabulario para corregir lo leído en un escaneo. Son las palabras que ya trae el
 * modelo de idioma de Tesseract, guardadas como un árbol de letras, más las de una escritura.
 */
(function (Caja) {
  'use strict';

  // Lo que se repite en escrituras y actas. A igual parecido, gana la palabra de esta lista.
  const COMMON = new Set(('el la los las un una de del al a en y o e que se su sus con por para sin como quien no ni es fue ser lo le les este esta estos estas ese esa dicho dicha antes '
    + 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve '
    + 'treinta cuarenta cincuenta sesenta setenta ochenta noventa cien ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos mil millón pesos centavos '
    + 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre fecha día mes año años '
    + 'primero primera segundo segunda tercero tercera cuarto cuarta quinto quinta sexto sexta séptimo séptima octavo octava noveno novena décimo décima ducentésimo decimonoveno '
    + 'notario notaría notarial público pública escritura escrituras instrumento volumen número folio foja fojas tomo libro protocolo testimonio apéndice acta actas auto autos expediente oficio juzgado juez registro estado civil ciudad ciudadano ciudadana población municipio distrito capital calle casa domicilio '
    + 'señor señora señores señorita don doña licenciado licenciada titular mexicano mexicana soltero soltera casado casada viudo viuda hijo hija hijos hermano hermana hermanos padre padres madre nacimiento nació matrimonio legítimo legítima mayor edad '
    + 'sucesión intestamentaria testamentaria testamento herencia hereditario heredero heredera herederos albacea definitiva definitivo provisional cónyuge difunto fallecido falleció fallecimiento defunción bienes adjudicación aplicación partición inventario avalúo proyecto liquidación '
    + 'otorgante otorgantes otorgan otorga otorgamiento compareciente comparecientes comparecen promoventes promovieron vendedor vendedora comprador compradora compraventa donación contrato cláusula cláusulas antecedentes declaraciones exposición certifico manifestaron manifiestan expusieron '
    + 'inmueble propiedad predio terreno superficie metros centímetros cuadrados norte sur oriente poniente colinda colindancias medidas linda mide lindando fracción línea recta ángulo vértice '
    + 'así más muy ya sí mí tal hay han ha he hoy son era eran sea cada otro otra otros otras todo todos toda todas cual cuyo cuya ante bajo entre sobre hasta desde sino pero cuando donde ley uso usos vez tener tiene hace hacer favor parte partes causa valor total suma cargo sala foro lote zona alta bajo plan obra copia hora horas '
    + 'consta dice dijo dio nada solo sólo mismo misma obtuvo tuvo quedó quedando ambos ambas paso pasó aquí allí luego fin él mi me nos yo os si tan ir va ve muerte vista calidad motivo '
    + 'evicción saneamiento valedero conceptúo habiéndose habiéndoles habiéndonos usufructo gravamen gravámenes erección fraccionamiento lotificación subdivisión colindante enajenación apoderado apoderada mandato poder comparece protesto protestaron conozco idóneo capacidad '
    + 'impuesto impuestos traslación dominio pago derechos obligación conformidad personalidad autorizo rúbrica rúbricas firma firman sello doy fe siguiente siguientes presente respectiva autorizar').split(' '));

  // Nombres de pila y apellidos corrientes: el vocabulario casi no trae.
  const NAMES = new Set(('maría josé juan luis carlos jorge jesús miguel ángel francisco antonio manuel pedro pablo alejandro alberto alfredo alfonso alicia alma amalia amelia ana andrés andrea angélica antonia araceli armando arturo aurelio aurora beatriz benito bernardo blanca carmen carolina catalina cecilia celia césar clara claudia concepción cristina cristóbal cruz daniel david delfina delia diana diego dolores domingo eduardo elena elías eligio elisa eliseo elvira emilia emilio enrique erasmo ernesto esperanza esteban estela esther eugenia eugenio eva evangelina federico felipe félix fernando fidel flor florencia florencio francisca gabriel gabriela gerardo gilberto gloria gonzalo graciela gregorio guadalupe guillermo gustavo héctor hermenegilda hermenegildo hilario hugo ignacio inés irene irma isabel ismael jaime javier joaquín josefa josefina juana julia julián julio laura leonardo leonila leonor leopoldo leticia lidia lorenzo lourdes lucía lucio luisa luz maclovio magdalena marcela marcelino marco marcos margarita mariana mariano mario marta martha martín mateo matilde mauricio mercedes micaela mónica nicolás norma ofelia olga óscar patricia paula paulina petra pilar rafael ramiro ramón raquel raúl rebeca refugio ricardo rita roberto rocío rodolfo rodrigo rogelio román rosa rosalía rosario rubén salvador samuel sandra santiago sara saúl sergio silvia simón socorro sofía susana teodoro teresa tomás trinidad verónica vicente víctor victoria virginia yolanda '
    + 'aguilar álvarez bautista campos castillo castro chávez contreras cortés díaz domínguez espinoza estrada fernández flores garcía garza gómez gonzález guerrero gutiérrez guzmán hernández herrera jiménez juárez larios lópez luna martínez medina méndez mendoza morales moreno muñoz navarro núñez ortega ortiz pacheco parra peña pérez ramírez ramos reyes ríos rivera rodríguez rojas romero ruiz salazar salgado sánchez sandoval santos silva soto suárez torres valdez vargas vázquez vega velázquez zamora').split(' '));

  const plain = (text) => text.normalize('NFD').replace(/[\u0300\u0301]/g, '').normalize('NFC').toLowerCase();
  const COMMON_PLAIN = new Set([...COMMON].map(plain));

  // Letras que se confunden en una copia gastada. Cada grupo, con lo que cuesta cambiar una por otra.
  const LOWER = [['iltíj1!|', 0.3], ['eaoc', 0.35], ['asgz', 0.45], ['es', 0.5], ['nuv', 0.4], ['nmrñ', 0.5], ['tfr', 0.5], ['gqy9', 0.45], ['hbk6', 0.5], ['yfv', 0.5], ['yp', 0.6], ['dol', 0.7], ['o0', 0.1], ['z2', 0.3], ['s5', 0.3]];
  const UPPER = [['MNHW', 0.3], ['ILTJ1', 0.4], ['OQDCG0', 0.4], ['EFBR', 0.45], ['PRF', 0.5], ['UVY', 0.45], ['AÁ', 0.1], ['KXH', 0.5], ['S58', 0.35], ['Z27', 0.35], ['NÑ', 0.3], ['RAK', 0.6]];
  const pairs = (groups) => {
    const costs = new Map();
    for (const [letters, cost] of groups) for (const a of letters) for (const b of letters) if (a !== b) costs.set(a + b, Math.min(cost, costs.get(a + b) ?? 1));
    return costs;
  };
  const [LOWER_COSTS, UPPER_COSTS] = [pairs(LOWER), pairs(UPPER)];
  const isUpper = (char) => char !== char.toLowerCase();

  /** Lo que cuesta creer que `read` era en realidad `letter` (minúscula). */
  function swapCost(read, letter) {
    const lower = read.toLowerCase();
    if (lower === letter) return 0;
    const [a, b] = [plain(lower), plain(letter)];
    if (a === b) return isUpper(read) ? 0 : 0.12; // Las mayúsculas suelen ir sin acento
    return isUpper(read) ? UPPER_COSTS.get(read + b.toUpperCase()) ?? 1 : LOWER_COSTS.get(a + b) ?? 1;
  }

  let tree = null; // { letters, low, high }

  /** Lee el árbol de palabras del archivo de idioma. */
  function loadWords(bytes) {
    if (tree) return;
    const view = new DataView(bytes instanceof ArrayBuffer ? bytes : bytes.buffer, bytes.byteOffset || 0, bytes.byteLength);
    const starts = Array.from({ length: view.getInt32(0, true) }, (_, i) => Number(view.getBigInt64(4 + i * 8, true)));
    const [WORDS, LETTERS] = [19, 21]; // Partes del archivo: lstm-word-dawg y lstm-unicharset
    if (!(starts[WORDS] > 0 && starts[LETTERS] > 0)) return;
    const end = Math.min(view.byteLength, ...starts.filter((start) => start > starts[LETTERS]));
    const lines = new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + starts[LETTERS], end - starts[LETTERS])).split('\n');
    const letters = lines.slice(1, 1 + Number(lines[0])).map((line) => line.split(' ')[0]);
    const at = starts[WORDS];
    if (view.getInt16(at, true) !== 42 || letters.length > 127) return;
    const count = view.getInt32(at + 6, true);
    const [low, high] = [new Uint32Array(count), new Uint32Array(count)];
    for (let i = 0; i < count; i += 1) {
      low[i] = view.getUint32(at + 10 + i * 8, true);
      high[i] = view.getUint32(at + 14 + i * 8, true);
    }
    tree = { letters, low, high };
  }

  /** Recorre las letras que siguen a un nudo: `visit(letra, nudo siguiente, ¿acaba palabra?)`. */
  function eachLetter(node, visit) {
    const { letters, low, high } = tree;
    for (let i = node; i < low.length; i += 1) {
      const flags = low[i] >>> 7;
      if (!(flags & 2)) visit(letters[low[i] & 127], high[i] * 4194304 + (low[i] >>> 10), Boolean(flags & 4));
      if (flags & 1) return;
    }
  }

  /** ¿Existe la palabra? Vale también en mayúsculas o con la inicial mayúscula, y sin los acentos si va en mayúsculas. */
  function isWord(text) {
    const lower = text.toLowerCase();
    const isCapital = text.length > 1 && text === text.toUpperCase();
    if (COMMON.has(lower) || (isCapital && COMMON_PLAIN.has(plain(lower)))) return true;
    if (!tree) return false;
    const same = (a, b) => a.toLowerCase() === b || (isCapital && plain(a) === plain(b));
    const search = (node, i) => {
      let found = false;
      eachLetter(node, (letter, next, ends) => {
        if (found || !same(letter, lower[i])) return;
        // Una palabra que solo existe con mayúscula es un nombre: «Pablo» no autoriza «pablo».
        if (isUpper(letter) && !isUpper(text[i])) return;
        found = i === lower.length - 1 ? ends : next > 0 && search(next, i + 1);
      });
      return found;
    };
    return search(0, 0);
  }

  const isCommon = (text) => COMMON.has(text.toLowerCase()) || (text === text.toUpperCase() && COMMON_PLAIN.has(plain(text)));

  const DROP = 0.8; // Una letra de más o de menos
  // Una coma o un punto borrosos se leen como una letra más al final.
  const TAIL = /[ygsozr.,:;»'’]/;

  /**
   * Palabras que se parecen a lo leído: [{ text, cost, tail }], de más a menos parecida.
   * `extra` son otras que se sabe que están en el documento, con su ventaja.
   */
  function similarWords(read, limit, extra = []) {
    const found = new Map();
    const chars = [...read];
    const n = chars.length;
    const drops = chars.map((char, i) => (i === n - 1 && n > 3 && TAIL.test(char) ? 0.45 : DROP));
    // Lo que en el vocabulario va con mayúscula es un nombre propio, casi siempre de fuera.
    const keep = (text, cost) => { if (cost <= limit && cost < (found.get(text) ?? Infinity)) found.set(text, cost); };
    const first = [0];
    for (let i = 0; i < n; i += 1) first.push(first[i] + drops[i]);
    const costs = new Map(); // Letra -> lo que cuesta en cada sitio
    const nextRow = (row, letter) => {
      if (!costs.has(letter)) costs.set(letter, chars.map((char) => swapCost(char, letter)));
      const own = costs.get(letter);
      const next = [row[0] + DROP];
      for (let i = 0; i < n; i += 1) next.push(Math.min(next[i] + drops[i], row[i + 1] + DROP, row[i] + own[i]));
      return next;
    };
    const walk = (node, row, text, isProper) => {
      eachLetter(node, (letter, next, ends) => {
        const lower = letter.toLowerCase();
        const own = nextRow(row, lower);
        if (Math.min(...own) > limit) return;
        if (ends) keep(text + lower, own[n] + (isProper || (!text && isUpper(letter)) ? (isUpper(chars[0]) ? 0.15 : 0.6) : 0));
        if (next > 0 && text.length < 28) walk(next, own, text + lower, isProper || (!text && isUpper(letter)));
      });
    };
    if (tree) walk(0, first, '', false);
    for (const [word, bonus] of [...[...COMMON].map((word) => [word, 0.2]), ...(isUpper(chars[0]) ? [...NAMES].map((name) => [name, 0.2]) : []), ...extra]) {
      if (Math.abs(word.length - n) > 2) continue;
      keep(word, Math.max(0.01, [...word].reduce(nextRow, first)[n] - bonus));
    }
    return [...found].map(([text, cost]) => ({ text, cost })).sort((a, b) => a.cost - b.cost);
  }

  const isGivenName = (text) => NAMES.has(text.toLowerCase());

  // Otros nombres y apellidos que llevan tilde: solo se usan cuando en el papel se ve la marca.
  const ACCENTED_NAMES = new Map([...NAMES, ...('vásquez beltrán galván marín durán ibáñez rincón roldán calderón cerón león chacón barragán alarcón rendón solís ávila ángeles cárdenas céspedes garcés valdés nájera téllez ordóñez '
    + 'benítez yáñez mejía macías farías páez sáenz báez cázares tomás nicolás matías moisés sebastián adrián fabián germán efraín martín agustín fermín valentín crispín benjamín raúl saúl rené noé mónica verónica lucía sofía rocío '
    + 'asunción encarnación jerónimo gerónimo óscar iván darío rubén simón ramón maría joaquín josé jesús víctor andrés inés fátima bárbara débora aarón abrahán absalón anahí belén cándido cándida crisóforo délfica eleázar eufemía '
    + 'hipólito leónides melitón nazarín plácido próspero sinaí tobías zacarías elías isaías jeremías josías malaquías').split(' ')].filter((name) => name !== plain(name)).map((name) => [plain(name), name]));

  /** «JOSE» -> «JOSÉ», con las mismas mayúsculas; null si no es un nombre que lleve tilde. */
  function accentedName(text) {
    const name = ACCENTED_NAMES.get(plain(text));
    return name ? [...name].map((letter, i) => (isUpper(text[i]) ? letter.toUpperCase() : letter)).join('') : null;
  }

  /** Lo que cuesta creer que lo leído era esta palabra. */
  function wordCost(read, word) {
    const chars = [...read];
    let row = chars.reduce((all) => [...all, all.at(-1) + DROP], [0]);
    for (const letter of word) {
      const next = [row[0] + DROP];
      chars.forEach((char, i) => next.push(Math.min(next[i] + DROP, row[i + 1] + DROP, row[i] + swapCost(char, letter))));
      row = next;
    }
    return row.at(-1);
  }

  Object.assign(Caja, { isGivenName, accentedName, wordCost, loadWords, isWord, isCommon, similarWords, swapCost });
})(window.Caja);
