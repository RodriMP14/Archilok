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
    for (const { word, read, before, after, options, result } of keys) {
      if (!result) { if (options.length) word.confidence = Math.min(word.confidence, CHANGED); continue; }
      word.confidence = result === read ? VERIFIED : Math.min(word.confidence, CHANGED);
      word.text = before + result + after;
    }
  }

  // --- Numerales, medidas y títulos --------------------------------------------------

  const TITLES = new Set(('PRIMERA PRIMERO SEGUNDA SEGUNDO TERCERA TERCERO CUARTA CUARTO QUINTA QUINTO SEXTA SEXTO SEPTIMA SEPTIMO OCTAVA OCTAVO '
    + 'NOVENA NOVENO DECIMA DECIMO UNICA UNICO CLAUSULAS ANTECEDENTES DECLARACIONES DECLARAN CERTIFICO CERTIFICA RESULTANDO CONSIDERANDO '
    + 'RESUELVE TRANSITORIOS CAPITULO ACUERDO CONTRATO TESTIMONIO VENDEN VENDE').split(' '));
  const plain = (text) => text.normalize('NFD').replace(/[^\p{L}]/gu, '');

  /** «PRIMER A.-» -> «PRIMERA.-»: un título con las letras separadas se lee en trozos. */
  function joinTitle(words) {
    for (let start = 0; start < Math.min(words.length, 4); start += 1) {
      for (let count = Math.min(8, words.length - start); count > 1; count -= 1) {
        const parts = words.slice(start, start + count);
        if (parts.some(({ text }) => /[\p{Ll}\d]/u.test(text)) || !parts.slice(1, -1).every(({ text }) => /^\p{L}+$/u.test(text))) continue;
        if (!/^\p{L}+$/u.test(parts[0].text) || !TITLES.has(plain(parts.map(({ text }) => text).join('')))) continue;
        const [first, last] = [parts[0], parts.at(-1)];
        const box = {
          x0: first.bbox.x0, x1: last.bbox.x1,
          y0: Math.min(...parts.map(({ bbox }) => bbox.y0)), y1: Math.max(...parts.map(({ bbox }) => bbox.y1)),
        };
        const joined = { ...first, text: parts.map(({ text }) => text).join(''), bbox: box, symbols: [], confidence: Math.max(...parts.map(({ confidence }) => confidence)) };
        return [...words.slice(0, start), joined, ...words.slice(start + count)];
      }
    }
    return words;
  }

  /** «Il.-», «1V.-» o «IIL.-» al empezar un renglón son numerales romanos. */
  function fixRoman(word) {
    const [, read] = word.text.match(/^([IVXYTLl1|]{1,5})[.,]?-$/) || [];
    if (!read || /^(1+|L|T)$/.test(read)) return;
    const roman = read[0].replace(/[TLl1|]/, 'I').replace('Y', 'V') + read.slice(1).replace(/[TLl1|]/g, 'I').replace(/Y/g, 'V');
    if (!/^X{0,3}(IX|IV|V?I{0,3})$/.test(roman)) return;
    word.text = `${roman}.-`;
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

  /** Repasa los renglones leídos de una hoja. `isProse`: es un texto corrido, como una escritura. */
  function fixReading(lines, isProse) {
    const all = lines.flatMap(({ words }) => words);
    fixKeys(all);
    if (isProse) fixCapitals(all);
    return lines.map((line) => {
      const words = isProse ? joinTitle(line.words) : line.words;
      if (isProse && words.length > 1) fixRoman(words[0]);
      words.forEach((word, i) => {
        // «169.25 M?» -> «169.25 M²»
        if (/^m\?/i.test(word.text) && /\d$/.test(words[i - 1]?.text)) word.text = word.text.replace('?', '²');
        if (isProse) word.text = word.text.replace(/^([a-z]\)),-$/, '$1.-');
        word.text = word.text.replace(/^N[*"']$/, 'N°');
      });
      return { ...line, words };
    });
  }

  Object.assign(Caja, { fixReading });
})(window.Caja);
