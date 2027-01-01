/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Repaso de lo que leyó el OCR: claves CURP y RFC, numerales y títulos con las letras
 * separadas. Solo cambia lo que tiene una forma fija; una clave corregida se marca
 * siempre para revisarla, porque un dato personal no se debe dar por bueno.
 */
(function (Caja) {
  'use strict';

  const CHANGED = 50; // Seguridad con la que se deja lo corregido: se resalta en el Word
  const VERIFIED = 99;

  // --- CURP y RFC ------------------------------------------------------------------

  const CURP_VALUES = '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
  const RFC_VALUES = '0123456789ABCDEFGHIJKLMN&OPQRSTUVWXYZ Ñ';
  const STATES = 'AS BC BS CC CL CM CS CH DF DG GT GR HG JC MC MN MS NT NL OC PL QT QR SP SL SR TC TS TL VZ YN ZS NE'.split(' ');
  // Con qué se confunde cada signo, primero lo más común.
  const AS_DIGIT = { O: '0', Q: '0', D: '0', I: '1', L: '1', S: '5386', B: '83', Z: '2', G: '6', T: '7', A: '4' };
  const AS_LETTER = { 0: 'O', 1: 'IL', 5: 'S', 8: 'B', 2: 'Z', 6: 'G' };
  const MAX_CHOICES = 600;

  function curpDigit(key) {
    const sum = [...key.slice(0, 17)].reduce((total, sign, i) => total + CURP_VALUES.indexOf(sign) * (18 - i), 0);
    return String((10 - (sum % 10)) % 10);
  }

  function rfcDigit(key) {
    const sum = [...key.padStart(13, ' ').slice(0, 12)].reduce((total, sign, i) => total + RFC_VALUES.indexOf(sign) * (13 - i), 0);
    return '0A987654321'[sum % 11];
  }

  const isDate = (digits) => {
    const [month, day] = [Number(digits.slice(2, 4)), Number(digits.slice(4, 6))];
    return month >= 1 && month <= 12 && day >= 1 && day <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  };
  const isCurp = (key) => /^[A-ZÑ]{4}\d{6}[HMX][A-Z]{2}[B-DF-HJ-NP-TV-ZÑ]{3}[A-Z\d]\d$/.test(key) && isDate(key.slice(4, 10))
    && STATES.includes(key.slice(11, 13)) && curpDigit(key) === key[17];
  const isRfc = (key) => /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{2}[A\d]$/.test(key) && isDate(key.slice(-9, -3)) && rfcDigit(key) === key.at(-1);

  /** Todas las claves que pudo ser lo leído. `kinds`: L letra, D cifra, C consonante, X cualquiera. */
  function choices(read, kinds) {
    let all = [''];
    for (let i = 0; i < read.length; i += 1) {
      const sign = read[i];
      const isDigit = /\d/.test(sign);
      let options = sign;
      if (kinds[i] === 'D' && !isDigit) options = AS_DIGIT[sign] || '';
      if ((kinds[i] === 'L' || kinds[i] === 'C') && isDigit) options = AS_LETTER[sign] || '';
      if (kinds[i] === 'C') options = options.replace('I', 'L');
      // El penúltimo signo de la CURP es 0 y no O: su dígito final no los distingue.
      if (kinds[i] === 'X' && kinds.length === 18 && /[O0]/.test(sign)) options = '0';
      else if (kinds[i] === 'X') options = sign + (AS_DIGIT[sign]?.[0] || AS_LETTER[sign]?.[0] || '');
      all = all.flatMap((start) => [...options].map((option) => start + option));
      if (!all.length || all.length > MAX_CHOICES) return [];
    }
    return all;
  }

  const KINDS = { 18: 'LLLLDDDDDDLLLCCCXD', 13: 'LLLLDDDDDDXXX', 12: 'LLLDDDDDDXXX' };

  const unaccented = (text) => text.normalize('NFD').replace(/\u0301/g, '').normalize('NFC');

  /** «ABCD0101 01HDFXXX09»: una CURP o un RFC leído en dos trozos. */
  function joinKeys(words) {
    const result = [];
    for (const word of words) {
      const last = result.at(-1);
      const text = last && !last.leader && !word.leader ? last.text + word.text : '';
      const read = text.toUpperCase().replace(/[^A-ZÑ&\d]/g, '');
      const isKey = /^[^\p{L}\p{N}]*[\p{Lu}\d]{3,15}$/u.test(last?.text || '') && /^[\p{Lu}\d]{2,15}[^\p{L}\p{N}]*$/u.test(word.text) && /\d/.test(read)
        && (read.length === 18 || read.length === 13) && choices(read, KINDS[read.length]).some(read.length === 18 ? isCurp : isRfc);
      if (!isKey) { result.push(word); continue; }
      result[result.length - 1] = {
        ...last, text, read: text, symbols: [], confidence: Math.min(last.confidence, word.confidence, CHANGED),
        bbox: { x0: last.bbox.x0, x1: word.bbox.x1, y0: Math.min(last.bbox.y0, word.bbox.y0), y1: Math.max(last.bbox.y1, word.bbox.y1) },
      };
    }
    return result;
  }

  function fixKeys(words) {
    const keys = [];
    for (const word of words) {
      const [, before, body, after] = word.text.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u);
      const read = body.toUpperCase().replace(/[^A-ZÑ&\d]/g, '');
      if (!(KINDS[read.length] || read.length === 19) || body !== body.toUpperCase() || (read.match(/[\dOSIZB]/g) || []).length < 6 || !/\d/.test(read)) continue;
      // Con 19 signos es una CURP con uno de más: se prueba a quitar cada uno.
      const possible = read.length === 19 ? [...read].flatMap((_, i) => choices(read.slice(0, i) + read.slice(i + 1), KINDS[18])) : choices(read, KINDS[read.length]);
      const options = [...new Set(possible.filter(read.length > 13 ? isCurp : isRfc))];
      if (options.length || read.length === 13) keys.push({ word, read, before, after, options });
      if (!options.length && possible.length) word.confidence = Math.min(word.confidence, CHANGED); // Parece una clave, pero algo está mal leído
    }
    for (const key of keys) {
      // La CURP y el RFC de una persona empiezan igual: uno ayuda a saber cuál es el otro.
      const agrees = (option) => keys.some((other) => other !== key && other.read.length !== key.read.length
        && other.options.some((another) => another.slice(0, 10) === option.slice(0, 10)));
      const best = key.options.length > 1 ? key.options.filter(agrees) : key.options;
      if (key.options.includes(key.read)) key.result = key.read;
      else if (best.length === 1) [key.result] = best;
    }
    const known = keys.filter(({ read, result }) => read.length > 13 && result).map(({ result }) => result.slice(0, 10));
    for (const key of keys.filter(({ read, result }) => read.length === 13 && !result)) {
      // Mismo principio que una CURP de la hoja, salvo algún signo, y el dígito final cuadra.
      const found = known.filter((start) => [...start].filter((sign, i) => sign !== key.read[i]).length <= 3)
        .flatMap((start) => choices(start + key.read.slice(10), KINDS[13])).filter(isRfc);
      if (new Set(found).size === 1) [key.result] = found;
    }
    for (const key of keys.filter(({ result }) => result)) {
      // La CURP y el RFC de la misma persona, los dos con su dígito final correcto, se confirman uno al otro.
      const changes = [...key.result].filter((sign, i) => sign !== key.read[i]).length;
      key.isConfirmed = key.read.length === key.result.length && changes <= 2
        && keys.some((other) => other.result && other.result.length !== key.result.length && other.result.slice(0, 10) === key.result.slice(0, 10));
    }
    for (const { word, read, before, after, options, result, isConfirmed } of keys) {
      if (!result) { if (options.length) word.confidence = Math.min(word.confidence, CHANGED); continue; }
      word.confidence = result === read || isConfirmed ? VERIFIED : Math.min(word.confidence, CHANGED);
      word.text = before + result + after;
    }
  }

  // --- Numerales, medidas y títulos --------------------------------------------------

  const TITLES = new Set(('PRIMERA PRIMERO SEGUNDA SEGUNDO TERCERA TERCERO CUARTA CUARTO QUINTA QUINTO SEXTA SEXTO SEPTIMA SEPTIMO OCTAVA OCTAVO '
    + 'NOVENA NOVENO DECIMA DECIMO UNICA UNICO CLAUSULAS ANTECEDENTES DECLARACIONES DECLARAN CERTIFICO CERTIFICA RESULTANDO CONSIDERANDO '
    + 'RESUELVE TRANSITORIOS CAPITULO ACUERDO CONTRATO TESTIMONIO VENDEN VENDE EXPUESTO TRANSMITIENDO').split(' '));
  const plain = (text) => text.normalize('NFD').replace(/[^\p{L}]/gu, '');

  /** «PRIMER A.-» -> «PRIMERA.-»: un título con las letras separadas se lee en trozos. */
  function joinTitle(words) {
    for (let start = 0; start < Math.min(words.length, 4); start += 1) {
      for (let count = Math.min(8, words.length - start); count > 1; count -= 1) {
        const parts = words.slice(start, start + count);
        if (parts.some(({ text }) => /[\p{Ll}\d]/u.test(text)) || !parts.slice(1, -1).every(({ text }) => /^\p{L}+$/u.test(text))) continue;
        const read = plain(parts.map(({ text }) => text).join(''));
        // «S E GUNDDA.-»: una letra de más o de menos, solo al empezar el renglón.
        const near = !TITLES.has(read) && !start && read.length >= 6 && /[.:]-?$/.test(parts.at(-1).text) ? [...TITLES].filter((title) => distance(title, read) === 1) : [];
        if (!/^\p{L}+$/u.test(parts[0].text) || !(TITLES.has(read) || near.length === 1)) continue;
        const [first, last] = [parts[0], parts.at(-1)];
        const box = {
          x0: first.bbox.x0, x1: last.bbox.x1,
          y0: Math.min(...parts.map(({ bbox }) => bbox.y0)), y1: Math.max(...parts.map(({ bbox }) => bbox.y1)),
        };
        const joined = { ...first, text: parts.map(({ text }) => text).join(''), bbox: box, symbols: [], confidence: Math.max(...parts.map(({ confidence }) => confidence)) };
        if (near.length) Object.assign(joined, { text: near[0] + last.text.match(/[^\p{L}]*$/u)[0], confidence: 80 });
        // «C E R T I F I C O IC O:»: el final del título, leído otra vez.
        const after = words.slice(start + count);
        const again = after.findIndex(({ text }) => !/^\p{Lu}{1,2}\P{L}*$/u.test(text));
        const echo = after.slice(0, again < 0 ? after.length : again);
        const tail = plain(echo.map(({ text }) => text).join(''));
        if (tail.length > 1 && plain(joined.text).endsWith(tail)) {
          joined.text = joined.text.replace(/[^\p{L}]*$/u, '') + echo.at(-1).text.match(/[^\p{L}]*$/u)[0].replace(/(.)\1+$/, '$1');
          after.splice(0, echo.length);
        }
        return [...words.slice(0, start), joined, ...after];
      }
    }
    return words;
  }

  /** «Il.-», «1V.-» o «IIL.-» al empezar un renglón son numerales romanos. */
  function fixRoman(word) {
    const [, read, end] = word.text.match(/^([IVXYTLl1|]{1,5})([.,]?-|\.)$/) || [];
    if (!read || (end === '.' && read.length < 2) || /^(1+|L|T)$/.test(read)) return;
    const roman = read[0].replace(/[TLl1|]/, 'I').replace('Y', 'V') + read.slice(1).replace(/[TLl1|]/g, 'I').replace(/Y/g, 'V');
    if (!/^X{0,3}(IX|IV|V?I{0,3})$/.test(roman)) return;
    word.text = `${roman}${end === '.' ? '.' : '.-'}`;
    word.confidence = Math.max(word.confidence, 90);
  }

  /** Letras que hay que cambiar para pasar de una palabra a otra. */
  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const next = [i];
      for (let j = 1; j <= b.length; j += 1) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
      row = next;
    }
    return row[b.length];
  }

  /**
   * «VENUEDORES», leída con dudas, es «VENDEDORES» si esa está clara en la misma hoja. Solo
   * palabras largas en mayúsculas: entre las cortas hay apellidos que cambian en una letra.
   */
  function fixCapitals(words) {
    const clear = new Set(words.filter(({ text, confidence }) => confidence >= 88 && /^\p{Lu}{10,}[.,:;]?$/u.test(text)).map(({ text }) => text.replace(/[.,:;]$/, '')));
    for (const word of words) {
      const [, body, after] = word.text.match(/^(\p{L}{5,})([^\p{L}]*)$/u) || [];
      if (!body) continue;
      // Una minúscula suelta entre mayúsculas: «TRANSMiTIENDO».
      const upper = body.toUpperCase();
      const isCapital = body !== upper && /^\p{Lu}{2}/u.test(body) && (body.match(/\p{Lu}/gu) || []).length >= body.length * 0.6;
      if (isCapital) word.text = upper + after;
      if ((body !== upper && !isCapital) || upper.length < 10 || word.confidence >= 85 || clear.has(upper)) continue;
      const near = [...clear].filter((other) => distance(upper, other) <= 2);
      if (near.length !== 1) continue;
      word.text = near[0] + after;
      word.confidence = Math.min(word.confidence, CHANGED);
    }
  }

  /** «DE+iNITIVO», leída con muchas dudas, es la única palabra clara de la hoja que se le parece. */
  function fixBroken(words) {
    const clear = new Set(words.filter(({ text, confidence }) => confidence >= 88 && /^\p{Lu}{8,}[.,:;]?$/u.test(text)).map(({ text }) => text.replace(/[.,:;]$/, '')));
    for (const word of words) {
      const [, body, after] = word.text.match(/^(.*?)([.,:;]*)$/u);
      if (word.confidence >= 65 || body.length < 8 || /\d{3}/.test(body) || clear.has(body) || (body.match(/\p{Lu}/gu) || []).length < body.length * 0.5) continue;
      const near = [...clear].filter((other) => distance(body.toUpperCase(), other) <= Math.floor(other.length * 0.3));
      if (near.length !== 1) continue;
      word.text = near[0] + after;
      word.confidence = Math.min(word.confidence, CHANGED);
    }
  }

  /** «IN TESTAMENTARIA» -> «INTESTAMENTARIA», si así está escrita en otra parte de la hoja. */
  function joinSplit(words, known) {
    const result = [];
    for (const word of words) {
      const last = result.at(-1);
      const text = last && last.text + word.text;
      if (last && /^\p{Lu}+$/u.test(last.text) && /^\p{Lu}+[.,:;]?$/u.test(word.text) && known.has(text.replace(/[.,:;]$/, ''))) {
        result[result.length - 1] = {
          ...last, text, symbols: [], confidence: Math.min(last.confidence, word.confidence),
          bbox: { x0: last.bbox.x0, x1: word.bbox.x1, y0: Math.min(last.bbox.y0, word.bbox.y0), y1: Math.max(last.bbox.y1, word.bbox.y1) },
        };
      } else {
        // «DEFI FINÍTIVO»: dos trozos que no son nada por separado y juntos casi son una palabra clara.
        const core = ({ text: own }) => own.replace(/[.,:;]$/, '');
        const isPart = (some) => some && /^\p{Lu}{3,}[.,:;]?$/u.test(some.text) && !known.has(core(some)) && some.confidence < 90;
        const near = isPart(last) && isPart(word) && text.length >= 9 ? [...known].filter((other) => distance(unaccented(core({ text })), unaccented(other)) <= 2) : [];
        if (near.length !== 1) { result.push(word); continue; }
        result[result.length - 1] = {
          ...last, text: near[0] + (text.match(/[.,:;]$/)?.[0] || ''), symbols: [], confidence: CHANGED,
          bbox: { x0: last.bbox.x0, x1: word.bbox.x1, y0: Math.min(last.bbox.y0, word.bbox.y0), y1: Math.max(last.bbox.y1, word.bbox.y1) },
        };
      }
    }
    return result;
  }

  /** «cuatro(6704)» y «MARIOANDRÉS», si «MARIO» y «ANDRÉS» se leen claras en otra parte de la hoja. */
  function addSpace(word, names) {
    word.text = word.text.replace(/^(\p{Ll}{3,})(\(\d)/u, '$1 $2');
    const [, body, after] = word.text.match(/^(\p{Lu}{8,})([.,:;]?)$/u) || [];
    if (!body || names.get(body) > 1) return;
    for (let i = 4; i <= body.length - 4; i += 1) {
      if (names.get(body.slice(0, i)) > 1 && names.get(body.slice(i)) > 1) { word.text = `${body.slice(0, i)} ${body.slice(i)}${after}`; return; }
    }
  }

  // Palabras que en español solo existen con acento: a este tamaño, la tilde se pierde al leer.
  const ACCENTED = new Map('índice fotografía teléfono artículo código cláusula según también después además último única único día número'.split(' ').map((word) => [word.normalize('NFD').replace(/\p{M}/gu, ''), word]));

  function fixAccents(words) {
    const base = (text) => text.normalize('NFD').replace(/[\u0300\u0301]/g, '').normalize('NFC');
    const coreOf = (text) => text.match(/^\p{Lu}?\p{Ll}{2,}/u)?.[0] || '';
    for (const word of words) {
      const core = coreOf(word.text);
      if (!core || core !== base(core)) continue;
      const lower = core.toLowerCase();
      let fixed = lower.replace(/(and|iend)(o)(?=(nos|se|l[aeo]s?)$)/, (_, stem) => `${stem === 'and' ? 'ánd' : 'iénd'}o`).replace(/([aeo])ido$/, '$1ído');
      if (ACCENTED.has(lower)) fixed = ACCENTED.get(lower);
      if (fixed !== lower) word.text = (core[0] === lower[0] ? fixed[0] : fixed[0].toUpperCase()) + fixed.slice(1) + word.text.slice(core.length);
    }
  }

  const lettersOf = (text) => text.replace(/[^\p{L}]/gu, '');

  /** «Novecientos» escrita como se leyó: en mayúsculas, con inicial o en minúsculas. */
  function dress(word, read) {
    const letters = lettersOf(read);
    const capitals = (letters.match(/\p{Lu}/gu) || []).length;
    if (letters.length > 1 && capitals > letters.length * 0.6) {
      const text = word.toUpperCase();
      return /[ÁÉÍÓÚ]/.test(read) ? text : text.normalize('NFD').replace(/\u0301/g, '').normalize('NFC');
    }
    return /^\p{Lu}/u.test(letters) ? word[0].toUpperCase() + word.slice(1) : word;
  }

  /** ¿Solo cambian letras que se confunden entre sí? En un nombre no se acepta otra cosa: «LUCIA» no es «LUCIO». */
  const isLookalike = (read, word) => read.length === word.length && [...read].every((char, i) => Caja.swapCost(char, word[i]) <= 0.45)
    && Caja.swapCost(read.at(-1), word.at(-1)) <= (/[aeiou]/.test(word.at(-1)) ? 0.12 : 0.45);

  /**
   * La palabra que de verdad pone donde se leyó `core`, o null si no está claro.
   * Devuelve { text, isSure, hasComma }.
   */
  function guessWord(core, confidence, extra, isWorn = true) {
    const size = core.length;
    // En una hoja que se lee bien, casi todo lo raro es así de verdad: solo se cambian letras muy parecidas.
    if (!isWorn) {
      if (size < 5 || confidence >= 90 || /^\p{Lu}/u.test(core) || Caja.isWord(core)) return null;
      const [best, second] = Caja.similarWords(core, 0.8, extra);
      if (!best || best.cost > 0.35 || (second && second.cost - best.cost < 0.3) || !isLookalike(core, best.text)) return null;
      return { text: dress(best.text, core), isSure: false, hasComma: false };
    }
    const isName = /^\p{Lu}/u.test(core);
    // Una palabra corta y rara casi siempre es otra mal leída: «ol», «doa», «tros».
    const known = size > 4 || isName ? Caja.isWord(core) : Caja.isCommon(core);
    if (known && (confidence >= 85 || size < 3 || isName)) return null;
    if (confidence >= 90 && Caja.isWord(core)) return null;
    const limit = known ? 0.2 : Math.min(2.2, isName ? size * 0.13 + 0.1 : confidence >= 88 && size > 4 ? size * 0.1 + 0.05 : size * 0.2 + 0.1);
    // Una palabra corta se parece a muchas rarísimas: solo cuentan las corrientes.
    const [best, second] = Caja.similarWords(core, limit + 0.3, extra).filter(({ text }) => size > 4 || Caja.isCommon(text));
    if (!best || best.cost > limit || best.text === core.toLowerCase()) return null;
    if ((known || size < 5) && !Caja.isCommon(best.text)) return null;
    const isExtra = extra.some(([word]) => word === best.text);
    if (isName && !isExtra && !Caja.isCommon(best.text) && !(Caja.isGivenName(best.text) && best.cost < size * 0.1) && !isLookalike(core, best.text)) return null;
    const gap = (second?.cost ?? limit + 0.3) - best.cost;
    if (gap < 0.12) return null;
    const hasComma = best.text.length < size && /[ygozrs]$/i.test(core) && best.text.at(-1) !== core.at(-1).toLowerCase() && !(/s$/i.test(core) && confidence >= 85);
    return { text: dress(best.text, core), isSure: !known && size >= 5 && best.cost <= size * 0.09 && gap >= 0.25, hasComma };
  }

  const UNITS = 'cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve'.split(' ');
  const TENS = '- - - treinta cuarenta cincuenta sesenta setenta ochenta noventa'.split(' ');
  const HUNDREDS = '- ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos'.split(' ');

  /** 1976 -> ['mil', 'novecientos', 'setenta', 'y', 'seis'] */
  function spell(number) {
    if (number >= 1000) return [...(number >= 2000 ? spell(Math.floor(number / 1000)) : []), 'mil', ...(number % 1000 ? spell(number % 1000) : [])];
    if (number === 100) return ['cien'];
    if (number > 100) return [HUNDREDS[Math.floor(number / 100)], ...(number % 100 ? spell(number % 100) : [])];
    if (number < 30) return [UNITS[number]];
    return [TENS[Math.floor(number / 10)], ...(number % 10 ? ['y', UNITS[number % 10]] : [])];
  }

  /** «(16) diectadia»: la cifra entre paréntesis dice qué palabras siguen. */
  function fixNumbers(lines) {
    lines.forEach((line, n) => {
      const isText = ({ text, leader }) => !leader && /[\p{L}\p{N}]/u.test(text);
      const next = (lines[n + 1]?.words || []).filter(isText);
      const words = line.words.filter(isText);
      words.forEach((word, i) => {
        const [, digits, glued] = word.text.match(/^[({]?(\d{1,5})\)([\p{L}]*)$/u) || [];
        if (!digits || Number(digits) > 99999) return;
        const after = [...(glued ? [word] : []), ...words.slice(i + 1), ...next];
        const wanted = spell(Number(digits));
        const cores = wanted.map((_, k) => lettersOf(k === 0 && glued ? glued : after[k]?.text || ''));
        // La última del renglón puede venir partida: «veinticin-» y «co».
        const last = words.at(-1);
        if (wanted.some((text, k) => after[k] === last && cores[k].length < text.length - 1)) return;
        const costs = wanted.map((text, k) => (cores[k] ? Caja.wordCost(cores[k], text) / Math.max(3, text.length) : 9));
        // Si casi todas cuadran, las demás también son lo que dice la cifra.
        const fits = costs.filter((cost) => cost < 0.3).length;
        const isLong = wanted.length > 2 && fits >= wanted.length - 1;
        if (!costs.every((cost) => cost < 0.36 || (isLong && cost < 0.6))) return;
        wanted.forEach((text, k) => {
          if (lettersOf(after[k].text).toLowerCase() === text) { after[k].isNumber = true; return; }
          const prefix = k === 0 && glued ? word.text.slice(0, word.text.indexOf(')') + 1) + ' ' : '';
          const tail = after[k].text.match(/[.,:;-]+$/)?.[0] || (/^[ygp]$/i.test(cores[k].at(-1)) && cores[k].length > text.length ? ',' : '');
          after[k].text = prefix + text + tail;
          after[k].isNumber = true;
          after[k].confidence = Math.max(after[k].confidence, 80);
        });
      });
    });
  }

  const NUMBER_WORDS = new Map([...UNITS.map((text, value) => [text, value]), ...TENS.slice(3).map((text, i) => [text, (i + 3) * 10]),
    ...HUNDREDS.slice(1).map((text, i) => [text, (i + 1) * 100]), ['cien', 100], ['un', 1], ['mil', 1000]].map(([text, value]) => [text.normalize('NFD').replace(/\p{M}/gu, ''), value]));

  /** ['siete', 'mil', 'veinte'] -> 7020; null si no es un número bien escrito. */
  function valueOf(texts) {
    let total = 0;
    for (const text of texts) {
      if (text === 'y') continue;
      const value = NUMBER_WORDS.get(text);
      if (value === undefined) return null;
      total = value === 1000 ? Math.max(1, total) * 1000 : total + value;
    }
    const spelled = spell(total).map((text) => text.normalize('NFD').replace(/\p{M}/gu, ''));
    return spelled.join(' ') === texts.join(' ').replace(/^un mil/, 'mil') ? total : null;
  }

  /**
   * «CUATRO MIL CIENTO DOCE (4712)»: las letras dicen qué cifra es. Si cuadran, queda
   * comprobada; si falla un solo signo leído, se corrige y se marca. Después, el número suelto del
   * membrete («FOLIO N° 4172») se compara con el que lleva su mismo nombre en el texto.
   */
  function checkNumbers(lines) {
    const words = lines.flatMap((line) => line.words).filter(({ text, leader }) => !leader && /[\p{L}\p{N}]/u.test(text));
    const simple = (text) => lettersOf(text).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    const isNear = (a, b) => a.length === b.length && [...a].filter((sign, i) => sign !== b[i]).length === 1;
    const known = [];
    words.forEach((word, n) => {
      const [, before, read, after] = word.text.match(/^(\()(\d{1,3}(?:,\d{3})+|\d{1,6})(\)[.,;:]?-?)$/) || [];
      if (!read) return;
      let start = n;
      while (start > 0 && n - start < 9 && (simple(words[start - 1].text) === 'y' || NUMBER_WORDS.has(simple(words[start - 1].text))) && !/[.,;:)]$/.test(words[start - 1].text)) start -= 1;
      while (start < n && simple(words[start].text) === 'y') start += 1;
      const value = start < n ? valueOf(words.slice(start, n).map(({ text }) => simple(text))) : null;
      if (value === null) return;
      const digits = read.replace(/,/g, '');
      if (digits === String(value)) word.confidence = VERIFIED;
      else if (isNear(digits, String(value))) {
        word.text = before + (read.includes(',') ? String(value).replace(/\B(?=(\d{3})+$)/g, ',') : value) + after;
        word.confidence = Math.min(word.confidence, CHANGED);
      } else return;
      known.push({ value: String(value), labels: words.slice(Math.max(0, start - 2), start).map(({ text }) => simple(text)) });
    });
    // «Artículo - 205 - mil doscientos cinco -»: aquí las letras van detrás.
    words.forEach((word, n) => {
      if (!/^\d{3,6}$/.test(word.text)) return;
      let end = n + 1;
      while (end < words.length && end - n < 10 && (simple(words[end].text) === 'y' || NUMBER_WORDS.has(simple(words[end].text)))) { end += 1; if (/[.,;:)]$/.test(words[end - 1].text)) break; }
      const value = end - n > 3 ? valueOf(words.slice(n + 1, end).map(({ text }) => simple(text))) : null;
      if (value === null) return;
      if (String(value) === word.text) word.confidence = VERIFIED;
      else if (isNear(word.text, String(value)) || (String(value).endsWith(word.text) && String(value).length === word.text.length + 1)) { word.text = String(value); word.confidence = Math.min(word.confidence, CHANGED); }
    });
    words.forEach((word, n) => {
      if (!/^\d{3,6}$/.test(word.text) || !/^N[°º]$/.test(words[n - 1]?.text)) return;
      const label = simple(words[n - 2]?.text || '');
      const same = [...new Set(known.filter(({ labels }) => label.length > 3 && labels.includes(label)).map(({ value }) => value))];
      const near = same.filter((value) => isNear(word.text, value));
      if (same.includes(word.text)) word.confidence = VERIFIED;
      else if (near.length === 1) { [word.text] = near; word.confidence = Math.min(word.confidence, CHANGED); }
    });
  }

  /** «I.», «III.-» seguidos, con un «I.» donde toca «II.-»: los numerales van en orden. */
  function fixSequence(lines) {
    const found = lines.map(({ words }) => words.find(({ text, leader }) => !leader && /[\p{L}\p{N}]/u.test(text)))
      .map((word) => ({ word, roman: word?.text.match(/^([IVX]+)\.-?$/)?.[1] })).filter(({ roman }) => roman);
    const ROMANS = 'I II III IV V VI VII VIII IX X XI XII XIII XIV XV XVI XVII XVIII XIX XX'.split(' ');
    const isDashed = found.filter(({ word }) => word.text.endsWith('-')).length > found.length / 2;
    found.forEach(({ word, roman }, i) => {
      const [last, next] = [found[i - 1], found[i + 1]].map((other) => (other ? ROMANS.indexOf(other.roman) : -1));
      const wanted = last >= 0 && next === last + 2 ? ROMANS[last + 1] : roman;
      if (wanted !== roman && distance(wanted, roman) > 2) return;
      word.text = wanted + (isDashed ? '.-' : word.text.slice(roman.length));
      found[i].roman = wanted;
      if (ROMANS.indexOf(wanted) === last + 1) word.confidence = Math.max(word.confidence, 90);
    });
  }

  /** Detalles de una hoja que se lee bien: tildes, comillas y letras sueltas. */
  function polish(lines) {
    const base = (text) => text.normalize('NFD').replace(/[\u0300\u0301]/g, '').normalize('NFC');
    const words = lines.flatMap((line) => line.words).filter(({ leader }) => !leader);
    const clear = new Map();
    for (const { text, confidence } of words) if (confidence >= 85 && lettersOf(text).length > 3) clear.set(lettersOf(text), (clear.get(lettersOf(text)) || 0) + 1);
    // Parejas que se leen claras: «JUICIO DEFINITIVO» confirma a otra igual que costó leer.
    const pairs = new Set(words.slice(1).filter(({ confidence }) => confidence >= 85).map((word) => `${lettersOf(words[words.indexOf(word) - 1].text)} ${lettersOf(word.text)}`));
    words.forEach((word, n) => {
      if (lettersOf(word.text).length > 7 && /^\p{L}+[.,:;]?$/u.test(word.text) && pairs.has(`${lettersOf(words[n - 1]?.text || '')} ${lettersOf(word.text)}`)) word.confidence = Math.max(word.confidence, 80);
      // «del predio El cual» y «quien de, en vida»: ni esa mayúscula ni esa coma pueden ir ahí.
      if (word.text === 'El' && /^\p{Ll}{3,}$/u.test(words[n - 1]?.text) && /^\p{Ll}{3,}/u.test(words[n + 1]?.text)) word.text = 'el';
      if (word.text === 'de,' && /^\p{L}/u.test(words[n + 1]?.text)) word.text = 'de';
      // «(80.50 M².)» y «($900.00 M.N.)»
      if (/^(M[²2]\.?|M\.N\.)\)[.,;:]*$/.test(word.text) && /\d$/.test(words[n - 1]?.text)) word.confidence = Math.max(word.confidence, 90);
      // «ANA 0 LUIS»: un cero solo entre dos palabras es la «o».
      if (word.text === '0' && /^\p{L}{3,}$/u.test(words[n - 1]?.text) && /^\p{L}{3,}/u.test(words[n + 1]?.text)) { word.text = 'o'; word.confidence = Math.max(word.confidence, 80); }
      const core = lettersOf(word.text);
      if (!core || !word.text.includes(core)) return;
      const isLower = core === core.toLowerCase();
      let wanted = core;
      const [before, after] = [words[n - 1]?.text || '', words[n + 1]?.text || ''];
      if (isLower && core !== base(core) && !Caja.isWord(core) && Caja.isCommon(base(core))) wanted = base(core); // «tódo»
      if (wanted === core && isLower && core.length > 4 && !Caja.isWord(core)) {
        // «oluca»: a un nombre de la hoja le falta la inicial.
        const [whole, ...others] = [...clear.keys()].filter((text) => clear.get(text) > 1 && /^\p{Lu}\p{Ll}+$/u.test(text) && text.slice(1) === core);
        if (whole && !others.length) wanted = whole;
        // «compradera» no existe y solo se parece, en una letra, a una palabra corriente.
        const [best, second] = wanted === core && core.length > 7 ? Caja.similarWords(core, 0.8) : [];
        if (best && best.cost <= 0.2 && Caja.isCommon(best.text) && best.text.length === core.length && distance(best.text, core) === 1 && !(second && second.cost - best.cost < 0.3)) wanted = best.text;
      }
      if (wanted !== core) word.text = word.text.replace(core, wanted);
      // «si ala letra» y «PRIMERA C SEGUNDA».
      if (word.text === 'ala' && /^letra\P{L}*$/u.test(after)) word.text = 'a la';
      if (word.text === 'C' && /^\p{Lu}{4,}$/u.test(before) && /^\p{Lu}{4,}/u.test(after)) word.text = 'O';
      // «“mil»: una mota leída como comilla que nadie cierra.
      if (/^[“"]\p{Ll}/u.test(word.text) && !words.slice(n, n + 25).some(({ text }, i) => /[”"]/.test(i ? text : text.slice(1)))) word.text = word.text.slice(1);
      word.text = word.text.replace(/^(\p{Lu}{4,}),-$/u, '$1.-');
      // Leída tal cual y además corriente o repetida en la hoja: no hace falta revisarla.
      if (word.text === word.read && word.confidence >= (core.length > 7 ? 30 : 55) && core.length > 5 && !/\d/.test(word.text) && (Caja.isCommon(core) || clear.has(core))) word.confidence = Math.max(word.confidence, 80);
    });
    // Un renglón con una o dos letras sueltas es una marca del papel.
    return lines.filter((line) => line.words.length !== 1 || line.words[0].leader || !/^\P{L}*(\p{Ll}|\p{L}\p{Ll})\P{L}*$/u.test(line.words[0].text)
      || /\d/.test(line.words[0].text) || Caja.isCommon(lettersOf(line.words[0].text)));
  }

  /**
   * Varias lecturas distintas de la misma palabra: «soptlembro», «septtembra» y «soptlombre» solo
   * pueden ser «septiembre». Devuelve lo mismo que guessWord.
   */
  function guessFromVotes(core, all, extra) {
    const reads = [...new Set(all.map(lettersOf))].filter((text) => text.length > 2);
    if (reads.length < 2) return null;
    const texts = new Set(reads.flatMap((read) => Caja.similarWords(read, Math.min(2, read.length * 0.2 + 0.1), extra).slice(0, 8).map(({ text }) => text)));
    const names = new Set(extra.map(([word]) => word));
    const isName = /^\p{Lu}/u.test(core);
    const [best, second] = [...texts].filter((text) => (text.length > 4 || Caja.isCommon(text)) && (!isName || names.has(text) || Caja.isCommon(text) || Caja.isGivenName(text)))
      .map((text) => ({ text, cost: reads.reduce((sum, read) => sum + Math.min(2.5, Caja.wordCost(read, text)), 0) / reads.length - (Caja.isCommon(text) || names.has(text) ? 0.2 : 0) }))
      .sort((a, b) => a.cost - b.cost);
    if (!best || best.cost > best.text.length * 0.16 || (second && second.cost - best.cost < 0.15)) return null;
    return { text: dress(best.text, core), isSure: best.text.length > 5 && best.cost < best.text.length * 0.08 && (!second || second.cost - best.cost > 0.4), hasComma: false };
  }

  /** «veintt» al final de un renglón y «cinco» al empezar el siguiente: una sola palabra partida. */
  function joinBroken(lines, extra) {
    const split = (text) => text.match(/^([^\p{L}]*)(\p{L}+)([^\p{L}]*)$/u) || [];
    for (let i = 0; i < lines.length - 1; i += 1) {
      const last = lines[i].words.filter(({ text, leader }) => !leader && !/^[^\p{L}\p{N}]+$/u.test(text)).at(-1);
      const first = lines[i + 1].words[0];
      if (!last || !first || last === first || first.leader) continue;
      const [, before, start, dash] = split(last.text);
      const [, lead, end, after] = split(first.text);
      if (!start || !end || start.length < 2 || end.length < 2 || lead || /[.,:;)]/.test(dash)) continue;
      const isCapital = (text) => text === text.toUpperCase();
      if (/^\p{Lu}/u.test(end) && !(isCapital(start) && isCapital(end))) continue;
      if (Caja.isCommon(start) && Caja.isCommon(end)) continue;
      const whole = start + end;
      const isWhole = Caja.isWord(whole) || extra.some(([word]) => word === whole.toLowerCase());
      if (whole.length < 4 || (whole.length < 5 && !Caja.isCommon(whole))) continue;
      if (isWhole && !dash && Caja.isWord(start) && Caja.isWord(end) && !(Caja.isCommon(whole) && end.length < 4)) continue;
      let text = whole;
      if (!isWhole) {
        // Si lo del renglón siguiente ya se entiende solo, no es la mitad de otra palabra.
        const isAlone = (text) => Caja.isWord(text) || Boolean(guessWord(text, 80, extra));
        const isLoose = !(Caja.isCommon(start) && isAlone(end)) && (!Caja.isWord(start) || !Caja.isWord(end));
        const guess = isLoose && guessWord(whole, Math.min(last.confidence, first.confidence, 80), extra);
        if (!guess) continue;
        text = guess.text;
        if (!guess.isSure) for (const word of [last, first]) word.confidence = Math.min(word.confidence, CHANGED);
      }
      const at = Math.max(1, Math.min(text.length - 1, text.toLowerCase().endsWith(end.toLowerCase()) ? text.length - end.length : start.length));
      last.text = `${before}${text.slice(0, at)}-`;
      first.text = text.slice(at) + after;
      last.isBroken = true;
      first.isBroken = true;
      // Los guiones que rellenaban ese renglón ya no hacen falta.
      lines[i].words = lines[i].words.slice(0, lines[i].words.indexOf(last) + 1);
    }
  }

  /** Corrige con el vocabulario las palabras que no existen; las que no se aclaran quedan marcadas. */
  function fixWords(lines, isCopy) {
    const allWords = () => lines.flatMap((line) => line.words).filter(({ leader }) => !leader);
    let words = allWords();
    const cores = words.map(({ text }) => lettersOf(text)).filter((text) => text.length > 3);
    // Un documento en otro idioma, o casi sin palabras, no se toca.
    const linking = words.filter(({ text }) => /^(el|la|los|las|del|en|y|con|una)$/i.test(lettersOf(text))).length;
    if (linking < words.length * 0.06) return;
    const strange = cores.filter((core) => !Caja.isWord(core) && !Caja.isGivenName(core)).length / cores.length;
    if (cores.length < 8 || strange > 0.65) return;
    const isWorn = strange > (isCopy ? 0.1 : 0.16);
    // Los nombres propios no están en el vocabulario, pero se repiten en la hoja.
    const counts = new Map();
    for (const { text, confidence } of words) {
      const core = lettersOf(text);
      if (core.length > 4 && /^\p{Lu}/u.test(core) && confidence > 80) counts.set(core.toLowerCase(), (counts.get(core.toLowerCase()) || 0) + 1);
    }
    if (isWorn) {
      // Motas y restos de sellos leídos como una o dos letras. Al principio y al final puede ser media palabra.
      for (const line of lines) {
        line.words = line.words.filter(({ text, confidence, leader }, i, { length }) => {
          const core = lettersOf(text);
          if (leader || /\d/.test(text) || core.length > 2 || confidence >= 75 || /^[-=—.,()]+$/.test(text)) return true;
          return Boolean(core) && (Caja.isCommon(core) || ((i === 0 || i === length - 1) && core.length === 2 && confidence >= 40));
        });
      }
      // Un renglón que se queda en una o dos letras sueltas era una mota, no texto.
      for (const line of lines) {
        const text = line.words.map((word) => word.text).join('');
        if (!line.words.some(({ leader, confidence }) => leader || confidence >= 90) && !/\d/.test(text) && lettersOf(text).length < 4) line.words = [];
      }
      words = allWords();
    }
    const extra = [...counts].filter(([, count]) => count > 1).map(([word]) => [word, 0.15]);
    fixNumbers(lines);
    if (isWorn) joinBroken(lines, extra);
    // Media palabra que no se pudo unir: mejor como se leyó que cambiada por otra.
    const halves = new Set(lines.flatMap((line) => {
      const texts = line.words.filter(({ text, leader }) => !leader && /\p{L}/u.test(text));
      return [texts[0], texts.at(-1)].filter((word) => word && lettersOf(word.text).length < 5);
    }));
    words.forEach((word, n) => {
      if (word.isBroken || word.isNumber || (halves.has(word) && word.text !== 'al')) return;
      // «en al punto»: después de una preposición, «al» es «el».
      if (isWorn && /^al$/.test(word.text) && /^(en|por|con|para|sobre|ante|de)$/i.test(words[n - 1]?.text)) word.text = 'el';
      // En español, después de «qu» solo van «e» o «i».
      if (/\p{L}{3}qu[tlj1]$/u.test(lettersOf(word.text)) && !Caja.isWord(lettersOf(word.text))) word.text = word.text.replace(/qu[tlj1](?=[^\p{L}]*$)/u, 'qui');
      // «doña HARTA»: después del tratamiento va un nombre.
      const title = plain(lettersOf(words[n - 1]?.text || ''));
      if (isWorn && /^(don|dona|senor|senora|senorita)$/i.test(title) && /^\p{Lu}{4,}$/u.test(lettersOf(word.text)) && !Caja.isGivenName(lettersOf(word.text))) {
        const core = lettersOf(word.text);
        const [name, other] = Caja.similarWords(core, core.length * 0.14 + 0.3, extra).filter(({ text }) => Caja.isGivenName(text));
        // «HARTA» puede ser MARTA o MARIA: un nombre no se adivina, se deja marcado.
        if (other && other.cost - name.cost < 0.45) { word.confidence = Math.min(word.confidence, CHANGED); return; }
        if (name && name.cost <= core.length * 0.14 && isLookalike(core, name.text)) { word.text = word.text.replace(core, dress(name.text, core)); word.confidence = Math.min(word.confidence, CHANGED); return; }
      }
      const parts = word.text.split(/(?<=\p{L}{2})([.,;:'’]+)(?=\p{L}{2})/u); // «hermano,don»
      let isDoubtful = false;
      let isSure = false;
      const fixed = parts.map((part, i) => {
        if (i % 2) return /[,'’]/.test(part) ? ', ' : `${part} `;
        const [, before, core, after] = part.match(/^([^\p{L}\d¢]*)(.*?)([^\p{L}\d]*)$/u);
        const letters = lettersOf(core).length;
        if (!letters || /[()\/$%@-]/.test(core) || letters < core.length * 0.6 || /^[IVXLCM]+$/.test(core) || (letters < core.length && letters < 3)) return part;
        if (core.length < 2) return part;
        const isKnown = core.length > 4 || /^\p{Lu}/u.test(core) ? Caja.isWord(core) || Caja.isGivenName(core) : Caja.isCommon(core);
        const voted = isWorn && !isKnown && parts.length === 1 && word.votes?.text === word.text && guessFromVotes(core, word.votes.all, extra);
        const guess = voted || guessWord(core.replace('¢', 'c'), word.confidence, extra, isWorn);
        if (!guess) {
          if (isWorn && core.length > 3 && /^\p{Ll}/u.test(core) && word.confidence < 90 && !Caja.isWord(core)) isDoubtful = true;
          return part;
        }
        if (guess.isSure) isSure = true; else isDoubtful = true;
        return before + guess.text + (guess.hasComma && !after ? ',' : after);
      });
      word.text = fixed.join('');
      // Una palabra larga y corriente no sale así por casualidad: no hace falta revisarla.
      if (isWorn && !isDoubtful && word.confidence >= 30 && lettersOf(word.text).length > 4 && !/\d/.test(word.text) && Caja.isCommon(lettersOf(word.text))) isSure = true;
      if (isDoubtful) word.confidence = Math.min(word.confidence, CHANGED); else if (isSure) word.confidence = Math.max(word.confidence, 80);
    });
  }

  /** Repasa los renglones leídos de una hoja. `isProse`: es un texto corrido, como una escritura. */
  function fixReading(lines, isProse, isCopy = false) {
    const all = lines.flatMap(({ words }) => words);
    for (const word of all) word.read = word.text;
    if (isProse) for (const line of lines) line.words = joinKeys(line.words);
    fixKeys(lines.flatMap(({ words }) => words));
    if (isProse) { fixCapitals(all); fixBroken(all); }
    const names = new Map();
    for (const { text } of all) { const name = text.replace(/[.,:;]$/, ''); if (/^\p{Lu}{4,}$/u.test(name)) names.set(name, (names.get(name) || 0) + 1); }
    if (isProse) { for (const word of all) addSpace(word, names); fixAccents(all); }
    const known = new Set(all.map(({ text }) => text.replace(/[.,:;]$/, '')).filter((text) => /^\p{Lu}{9,}$/u.test(text)));
    const fixed = lines.map((line) => {
      const words = isProse ? joinSplit(joinTitle(line.words), known) : line.words;
      if (isProse && words.length === 1 && !TITLES.has(plain(words[0].text)) && TITLES.has(`${plain(words[0].text)}S`) && /^\p{Lu}{7,}$/u.test(words[0].text)) {
        // «A N T E C E D E N T E S»: la última letra separada se pierde.
        words[0].text += 'S';
        words[0].bbox = { ...words[0].bbox, x1: Math.round(words[0].bbox.x1 + (words[0].bbox.x1 - words[0].bbox.x0) / (words[0].text.length - 1)) };
        words[0].confidence = 80; // Un renglón con solo ese título no puede decir otra cosa
      }
      // «Ú N I C O -»: tras el título con que empieza una cláusula va «.-».
      if (isProse && words.length > 3 && TITLES.has(plain(words[0].text))) words[0].text = words[0].text.replace(/^(\p{Lu}+)-$/u, '$1.-');
      // «III.- - PROPIEDAD»: el guion ya va con el numeral.
      if (isProse && words.length > 3 && words[1].text === '-' && /^[IVX]+\.-?$/.test(words[0].text)) { words[0].text = words[0].text.replace(/-?$/, '-'); words.splice(1, 1); }
      // Una mancha leída como comilla que nadie cierra: «“CAPITULO».
      if (isProse && /^[“"‘'«]\p{Lu}+$/u.test(words[0]?.text) && TITLES.has(plain(words[0].text))) words[0].text = words[0].text.slice(1);
      if (isProse && words.length > 1) fixRoman(words.find(({ text }) => /[\p{L}\p{N}]/u.test(text)) || words[0]);
      words.forEach((word, i) => {
        // «169.25 M?» -> «169.25 M²»
        if (/^m\?/i.test(word.text) && /\d$/.test(words[i - 1]?.text)) word.text = word.text.replace('?', '²');
        if (isProse) word.text = word.text.replace(/^([a-z]\)),-$/, '$1.-').replace(/^([a-z])[l1|]\.-$/, '$1).-');
        // «Artículo- 3467»: en mitad del renglón, ese guion va suelto.
        if (isProse && i < words.length - 1 && !words[i + 1].leader) word.text = word.text.replace(/^(\p{L}?\p{Ll}{3,})-$/u, '$1 -');
        word.text = word.text.replace(/^N[*"']$/, 'N°');
        // «PÚBLICA w 2»: el signo de número de un membrete.
        if (isProse && /^(w|W|N[?”eo]|Nn)$/.test(word.text) && /^\p{Lu}{4,}$/u.test(words[i - 1]?.text) && /^\d+$/.test(words[i + 1]?.text)) word.text = 'N°';
        if (isProse) word.text = word.text.replace(/^(cent|mil|kil)imetro(s?)(?=\P{L}|$)/u, (_, start, plural) => `${start}ímetro${plural}`).replace('kilímetro', 'kilómetro');
      });
      return { ...line, words };
    });
    if (isProse) fixWords(fixed, isCopy); // Un recibo o una tabla llevan claves y marcas que no son palabras
    const result = fixed.filter(({ words }) => words.length);
    if (!isProse) return result;
    checkNumbers(result);
    fixSequence(result);
    return isCopy ? result : polish(result);
  }

  /** ¿Es una CURP o un RFC completo, con su dígito final correcto? */
  const isValidKey = (text) => { const key = text.replace(/[^A-ZÑ&\d]/g, ''); return isCurp(key) || isRfc(key); };

  Object.assign(Caja, { fixReading, isValidKey });
})(window.Caja);
