/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Contraseñas de PDF: abre los protegidos y protege los que no lo están.
 *
 * pdf-lib no sabe cifrar ni descifrar. Aquí se sigue la norma (ISO 32000, 7.6): se
 * leen los objetos, se descifra cada uno y se escribe un PDF normal, que ya sirve
 * en todas las herramientas. AES y SHA los pone el navegador.
 */
(function (Caja) {
  'use strict';

  const { tx, h, icon, UserError } = Caja;
  const {
    PDFName, PDFDict, PDFArray, PDFNumber, PDFBool, PDFString, PDFHexString, PDFRawStream, PDFStream, PDFRef,
    PDFParser, PDFObjectStreamParser, PDFWriter, PDFHeader,
  } = PDFLib;
  const name = (text) => PDFName.of(text);
  const subtle = window.crypto?.subtle;

  // --- Piezas básicas ------------------------------------------------------------

  function join(...parts) {
    const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) { all.set(part, offset); offset += part.length; }
    return all;
  }
  const isEqual = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
  const littleEndian = (value, size) => Uint8Array.from({ length: size }, (_, i) => (value >>> (i * 8)) & 255);

  const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const MD5_TABLE = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));

  /** El navegador no lo ofrece porque ya no es seguro, pero los PDF antiguos lo usan. */
  function md5(bytes) {
    const padded = new Uint8Array((((bytes.length + 8) >> 6) + 1) * 64);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, bytes.length * 8, true);
    let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
    for (let block = 0; block < padded.length; block += 64) {
      let [a, b, c, d] = [a0, b0, c0, d0];
      for (let i = 0; i < 64; i += 1) {
        const round = i >> 4;
        let f;
        let g;
        if (round === 0) { f = (b & c) | (~b & d); g = i; }
        else if (round === 1) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
        else if (round === 2) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
        else { f = c ^ (b | ~d); g = (7 * i) % 16; }
        const sum = (a + f + MD5_TABLE[i] + view.getInt32(block + g * 4, true)) | 0;
        const shift = MD5_SHIFTS[round * 4 + i % 4];
        [a, d, c, b] = [d, c, b, (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0];
      }
      a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
    }
    return join(...[a0, b0, c0, d0].map((value) => littleEndian(value, 4)));
  }

  /** RC4: cifrar y descifrar es lo mismo. */
  function rc4(key, data) {
    const state = Uint8Array.from({ length: 256 }, (_, i) => i);
    for (let i = 0, j = 0; i < 256; i += 1) {
      j = (j + state[i] + key[i % key.length]) & 255;
      [state[i], state[j]] = [state[j], state[i]];
    }
    const result = new Uint8Array(data.length);
    for (let n = 0, i = 0, j = 0; n < data.length; n += 1) {
      i = (i + 1) & 255;
      const x = state[i];
      j = (j + x) & 255;
      const y = state[j];
      state[i] = y;
      state[j] = x;
      result[n] = data[n] ^ state[(x + y) & 255];
    }
    return result;
  }

  const sha = async (bits, bytes) => new Uint8Array(await subtle.digest(`SHA-${bits}`, bytes));
  const aesKey = (bytes) => subtle.importKey('raw', bytes, 'AES-CBC', false, ['encrypt', 'decrypt']);
  const ZERO_IV = new Uint8Array(16);

  const aesEncrypt = async (key, iv, data) => new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv }, key, data));
  /** El navegador siempre añade un bloque de relleno: aquí sobra. */
  const aesEncryptBare = async (key, iv, data) => (await aesEncrypt(key, iv, data)).slice(0, -16);
  /** Y al descifrar lo exige: se fabrica uno que encaje detrás del último bloque. */
  async function aesDecryptBare(key, iv, data) {
    const padding = await aesEncrypt(key, data.length ? data.slice(-16) : iv, new Uint8Array());
    return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, key, join(data, padding)));
  }

  /** Datos cifrados de un PDF: 16 bytes de arranque y luego el contenido con relleno. */
  async function aesDecrypt(key, bytes) {
    const data = bytes.slice(16, bytes.length - (bytes.length % 16));
    if (!data.length) return new Uint8Array();
    const iv = bytes.slice(0, 16);
    try {
      return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, key, data));
    } catch {
      return aesDecryptBare(key, iv, data); // Hay programas que ponen mal el relleno.
    }
  }

  // --- Lectura de un PDF cifrado -------------------------------------------------------

  // Los objetos comprimidos juntos («ObjStm») también van cifrados: hay que intervenir
  // justo cuando pdf-lib los va a leer, y solo en los documentos que se están abriendo aquí.
  const pending = new WeakMap(); // contexto -> (flujo, seguir) => promesa
  const readObjectStream = PDFObjectStreamParser.forStream;
  PDFObjectStreamParser.forStream = function forStream(stream, ...rest) {
    const handle = pending.get(stream.dict.context);
    if (!handle) return readObjectStream.call(this, stream, ...rest);
    return { parseIntoContext: () => handle(stream, (clear) => readObjectStream.call(this, clear, ...rest).parseIntoContext()) };
  };

  const ENDSTREAM = [...'endstream'].map((char) => char.charCodeAt(0));

  /** `lengths`: largo real de los flujos que lo guardan aparte, por referencia. */
  async function parse(bytes, handleObjectStream, lengths = null) {
    const parser = PDFParser.forBytesWithOptions(bytes, 500);
    const { context } = parser;
    let current = null;
    const readHeader = parser.parseIndirectObjectHeader;
    parser.parseIndirectObjectHeader = function parseIndirectObjectHeader() {
      current = readHeader.call(this);
      return current;
    };
    const findEnd = parser.findEndOfStreamFallback;
    parser.findEndOfStreamFallback = function findEndOfStreamFallback(start) {
      const from = this.bytes.offset();
      const end = from + (lengths?.get(current) ?? NaN);
      if (end < bytes.length) {
        this.bytes.moveTo(end);
        this.skipWhitespaceAndComments();
        if (this.matchKeyword(ENDSTREAM)) return end;
        this.bytes.moveTo(from);
      }
      return findEnd.call(this, start);
    };
    pending.set(context, (stream, next) => handleObjectStream(stream, next, current, context));
    try {
      await parser.parseDocument();
    } finally {
      pending.delete(context);
    }
    return context;
  }

  const numberIn = (dict, key, fallback) => {
    const value = dict.lookup(name(key));
    return value instanceof PDFNumber ? value.asNumber() : fallback;
  };
  const bytesIn = (dict, key) => dict.lookup(name(key))?.asBytes?.() ?? new Uint8Array();

  const PADDING = Uint8Array.from([
    0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
    0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
  ]);
  const padPassword = (bytes) => join(bytes, PADDING).slice(0, 32);
  const xorKey = (key, value) => key.map((byte) => byte ^ value);
  /** Antes de AES-256 las contraseñas no iban en UTF-8. */
  const oldPassword = (text) => Uint8Array.from(text, (char) => (char.charCodeAt(0) < 256 ? char.charCodeAt(0) : 63));
  const newPassword = (text) => new TextEncoder().encode(text.normalize('NFKC')).slice(0, 127);

  /** Resumen de contraseña de AES-256 (algoritmo 2.B). */
  async function strongHash(revision, password, salt, userKey = new Uint8Array()) {
    let key = await sha(256, join(password, salt, userKey));
    if (revision < 6) return key;
    for (let i = 0, last = 0; i < 64 || last > i - 32; i += 1) {
      const block = join(password, key, userKey);
      const repeated = new Uint8Array(block.length * 64);
      for (let n = 0; n < 64; n += 1) repeated.set(block, n * block.length);
      const mixed = await aesEncryptBare(await aesKey(key.slice(0, 16)), key.slice(16, 32), repeated);
      const rest = mixed.slice(0, 16).reduce((sum, value) => sum + value, 0) % 3;
      key = await sha([256, 384, 512][rest], mixed);
      last = mixed[mixed.length - 1];
    }
    return key.slice(0, 32);
  }

  /** Datos del cifrado y la forma de comprobar una contraseña. */
  function readSecurity(context) {
    const dict = context.lookup(context.trailerInfo.Encrypt);
    if (!(dict instanceof PDFDict)) return null;
    const version = numberIn(dict, 'V', 0);
    const revision = numberIn(dict, 'R', 0);
    if (dict.lookup(name('Filter')) !== name('Standard') || ![1, 2, 4, 5].includes(version) || revision < 2 || revision > 6 || !subtle) {
      throw new UserError(tx('Este PDF usa una protección que Archilok no puede abrir.'));
    }
    const [owner, user] = [bytesIn(dict, 'O'), bytesIn(dict, 'U')];
    const permissions = numberIn(dict, 'P', -1) | 0;
    const metadata = dict.lookup(name('EncryptMetadata'));
    const encryptsMetadata = !(metadata instanceof PDFBool && !metadata.asBoolean());
    const ids = context.lookup(context.trailerInfo.ID);
    const id = ids instanceof PDFArray ? ids.lookup(0)?.asBytes?.() ?? new Uint8Array() : new Uint8Array();
    const size = version === 1 ? 5 : version === 4 ? 16 : Math.min(16, Math.max(5, numberIn(dict, 'Length', 40) / 8));

    /** «none», «rc4», «aes» o «aes256». */
    function methodOf(key) {
      if (version < 4) return 'rc4';
      const filter = dict.lookup(name(key));
      if (!filter || filter === name('Identity')) return 'none';
      const filters = dict.lookup(name('CF'));
      const settings = filters instanceof PDFDict && filters.lookup(filter);
      const method = settings instanceof PDFDict && settings.lookup(name('CFM'));
      return { '/V2': 'rc4', '/AESV2': 'aes', '/AESV3': 'aes256' }[String(method)] || 'none';
    }

    function legacyKey(password) {
      const parts = [padPassword(password), owner.slice(0, 32), littleEndian(permissions, 4), id];
      if (revision >= 4 && !encryptsMetadata) parts.push(new Uint8Array(4).fill(255));
      let key = md5(join(...parts));
      if (revision >= 3) for (let i = 0; i < 50; i += 1) key = md5(key.slice(0, size));
      key = key.slice(0, size);
      if (revision === 2) return isEqual(rc4(key, PADDING), user.slice(0, 32)) ? key : null;
      let check = md5(join(PADDING, id));
      for (let i = 0; i < 20; i += 1) check = rc4(xorKey(key, i), check);
      return isEqual(check, user.slice(0, 16)) ? key : null;
    }

    function legacyUserPassword(password) {
      let key = md5(padPassword(password));
      if (revision >= 3) for (let i = 0; i < 50; i += 1) key = md5(key);
      key = key.slice(0, size);
      let result = owner.slice(0, 32);
      for (let i = revision === 2 ? 0 : 19; i >= 0; i -= 1) result = rc4(xorKey(key, i), result);
      return result;
    }

    /** Devuelve { key, isOwner }, o null si no es la contraseña. */
    async function tryPassword(text) {
      if (version < 5) {
        const bytes = oldPassword(text);
        const asOwner = legacyKey(legacyUserPassword(bytes));
        if (asOwner) return { key: asOwner, isOwner: true };
        const key = legacyKey(bytes);
        return key && { key, isOwner: false };
      }
      const bytes = newPassword(text);
      const userKey = user.slice(0, 48);
      for (const [data, source, extra, isOwner] of [[owner, 'OE', userKey, true], [user, 'UE', undefined, false]]) {
        if (!isEqual(await strongHash(revision, bytes, data.slice(32, 40), extra), data.slice(0, 32))) continue;
        const middle = await aesKey(await strongHash(revision, bytes, data.slice(40, 48), extra));
        return { key: await aesDecryptBare(middle, ZERO_IV, bytesIn(dict, source).slice(0, 32)), isOwner };
      }
      return null;
    }

    return {
      tryPassword, encryptsMetadata,
      streams: methodOf('StmF'), strings: methodOf('StrF'),
    };
  }

  /** Función que descifra los datos de un objeto concreto. */
  function createDecipher(key) {
    let shared = null; // AES-256 usa la misma clave en todo el documento
    return async function decipher(method, bytes, ref) {
      if (method === 'none' || !bytes.length) return bytes;
      if (method === 'aes256') return aesDecrypt(await (shared ??= aesKey(key)), bytes);
      const salt = method === 'aes' ? [0x73, 0x41, 0x6c, 0x54] : [];
      const own = md5(join(key, littleEndian(ref.objectNumber, 3), littleEndian(ref.generationNumber, 2), salt)).slice(0, Math.min(16, key.length + 5));
      return method === 'aes' ? aesDecrypt(await aesKey(own), bytes) : rc4(own, bytes);
    };
  }

  /** Textos que cuelgan de un objeto: [{ bytes, put(bytes) }]. No sigue las referencias. */
  function collectStrings(object, put, found) {
    if (object instanceof PDFString || object instanceof PDFHexString) found.push({ bytes: object.asBytes(), put });
    else if (object instanceof PDFStream) collectStrings(object.dict, null, found);
    else if (object instanceof PDFArray) object.asArray().forEach((value, i) => collectStrings(value, (next) => object.set(i, next), found));
    else if (object instanceof PDFDict) {
      const isSignature = object.has(name('ByteRange'));
      for (const [key, value] of object.entries()) {
        if (isSignature && key === name('Contents')) continue; // La norma la deja sin cifrar.
        collectStrings(value, (next) => object.set(key, next), found);
      }
    }
    return found;
  }

  const toHex = (bytes) => { let text = ''; for (const byte of bytes) text += byte.toString(16).padStart(2, '0'); return PDFHexString.of(text); };

  /** Aplica `work` a una lista larga por tandas, sin bloquear la ventana. */
  async function inBatches(list, work, size = 250) {
    for (let i = 0; i < list.length; i += size) {
      await Promise.all(list.slice(i, i + size).map(work));
      await Caja.yieldToUi();
    }
  }

  const isMetadata = (dict) => dict.get(name('Type')) === name('Metadata');
  /** Algunos flujos dicen ellos mismos que van sin cifrar. */
  function hasOwnFilter(dict) {
    const filter = dict.lookup(name('Filter'));
    return filter === name('Crypt') || (filter instanceof PDFArray && filter.asArray().includes(name('Crypt')));
  }

  /** Sigue aplazando los objetos comprimidos: en la primera lectura solo hace falta el cifrado. */
  const skipObjectStream = async () => {};

  async function readLocked(bytes) {
    const context = await parse(bytes, skipObjectStream);
    if (!context.trailerInfo.Encrypt) return null;
    const lengths = new Map();
    for (const [ref, object] of context.enumerateIndirectObjects()) {
      if (!(object instanceof PDFStream)) continue;
      const length = object.dict.get(name('Length'));
      const value = length instanceof PDFRef && context.lookup(length);
      if (value instanceof PDFNumber) lengths.set(ref, value.asNumber());
    }
    return { security: readSecurity(context), lengths };
  }

  /** PDF sin cifrar, con la clave ya comprobada. */
  async function decrypt(bytes, { security, lengths }, key) {
    const decipher = createDecipher(key);
    const packed = new Set(); // Vienen de un flujo ya descifrado entero
    const context = await parse(bytes, async (stream, next, ref, own) => {
      const clear = PDFRawStream.of(stream.dict, await decipher(security.streams, stream.contents, ref));
      const { assign } = Object.getPrototypeOf(own);
      let isUnpacking = true;
      // Si una versión posterior del objeto viene suelta, esa sí va cifrada.
      own.assign = function assignPacked(target, object) {
        if (isUnpacking) packed.add(target); else packed.delete(target);
        assign.call(this, target, object);
      };
      await next(clear);
      isUnpacking = false;
    }, lengths);
    const encryption = context.trailerInfo.Encrypt;
    const objects = context.enumerateIndirectObjects().filter(([ref]) => ref !== encryption && !packed.has(ref));
    const jobs = [];
    for (const [ref, object] of objects) {
      for (const { bytes: data, put } of collectStrings(object, (next) => context.assign(ref, next), [])) {
        jobs.push(async () => put(toHex(await decipher(security.strings, data, ref))));
      }
      if (!(object instanceof PDFRawStream) || hasOwnFilter(object.dict) || (isMetadata(object.dict) && !security.encryptsMetadata)) continue;
      jobs.push(async () => context.assign(ref, PDFRawStream.of(object.dict, await decipher(security.streams, object.contents, ref))));
    }
    await inBatches(jobs, (job) => job());
    if (encryption instanceof PDFRef) context.delete(encryption);
    delete context.trailerInfo.Encrypt;
    return PDFWriter.forContext(context, 200).serializeToBuffer();
  }

  // --- Cifrado ------------------------------------------------------------------------

  /** Copia del PDF que solo se abre con esa contraseña (AES de 256 bits). */
  async function encryptPdf(file, password) {
    if (!subtle) throw new UserError(tx('Este navegador no puede proteger archivos. Actualízalo o usa Chrome o Edge.'));
    const doc = await Caja.openPdf(file);
    const { context } = doc;
    const random = (size) => crypto.getRandomValues(new Uint8Array(size));
    const fileKey = random(32);
    const key = await aesKey(fileKey);
    const cipher = async (bytes) => { const iv = random(16); return join(iv, await aesEncrypt(key, iv, bytes)); };

    const jobs = [];
    for (const [ref, object] of context.enumerateIndirectObjects()) {
      for (const { bytes, put } of collectStrings(object, (next) => context.assign(ref, next), [])) {
        jobs.push(async () => put(toHex(await cipher(bytes))));
      }
      if (object instanceof PDFStream) jobs.push(async () => context.assign(ref, PDFRawStream.of(object.dict, await cipher(object.getContents()))));
    }
    await inBatches(jobs, (job) => job());

    const secret = newPassword(password);
    const lock = async (extra) => {
      const [check, wrap] = [random(8), random(8)];
      const text = join(await strongHash(6, secret, check, extra), check, wrap);
      return [text, await aesEncryptBare(await aesKey(await strongHash(6, secret, wrap, extra)), ZERO_IV, fileKey)];
    };
    const [user, userKey] = await lock();
    const [owner, ownerKey] = await lock(user);
    const permissions = -4; // Todo permitido a quien la conozca
    const summary = join(littleEndian(permissions, 4), new Uint8Array(4).fill(255), [0x54, 0x61, 0x64, 0x62], random(4));
    context.trailerInfo.Encrypt = context.register(context.obj({
      Filter: 'Standard', V: 5, R: 6, Length: 256, P: permissions, EncryptMetadata: true,
      CF: { StdCF: { CFM: 'AESV3', AuthEvent: 'DocOpen', Length: 32 } }, StmF: 'StdCF', StrF: 'StdCF',
      U: toHex(user), UE: toHex(userKey), O: toHex(owner), OE: toHex(ownerKey), Perms: toHex(await aesEncryptBare(key, ZERO_IV, summary)),
    }));
    const id = toHex(random(16));
    context.trailerInfo.ID = context.obj([id, id]);
    context.header = PDFHeader.forVersion(1, 7);
    return new Blob([await PDFWriter.forContext(context, 200).serializeToBuffer()], { type: 'application/pdf' });
  }

  // --- Preguntar la contraseña ------------------------------------------------------------

  /** Campo de contraseña con el botón para verla. */
  function passwordField({ label, onInput, onEnter, value = '' }) {
    const input = h('input', {
      type: 'password', value, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off',
      class: 'min-w-0 flex-1 bg-transparent px-3 py-2 text-base outline-none sm:text-sm',
      oninput: () => onInput?.(input.value),
      onkeydown: (event) => { if (event.key === 'Enter' && onEnter) { event.preventDefault(); onEnter(); } },
    });
    const show = h('button', {
      type: 'button', class: `${Caja.styles.ICON_BUTTON} aria-pressed:text-accent`, 'aria-label': tx('Ver la contraseña'), title: tx('Ver la contraseña'), 'aria-pressed': 'false',
      onclick: () => {
        const isHidden = input.type === 'password';
        input.type = isHidden ? 'text' : 'password';
        show.setAttribute('aria-pressed', String(isHidden));
      },
    }, icon('eye'));
    return {
      input,
      element: h('div', { class: 'min-w-0' },
        h('label', { class: 'block' }, h('span', { class: 'mb-2 block text-sm font-medium' }, label),
          h('span', { class: 'flex items-center rounded-lg border border-line bg-page pr-1 focus-within:outline-2 focus-within:outline-accent' }, input, show))),
    };
  }

  /** Devuelve lo que valga `test(contraseña)`, o null si se cancela. */
  function askPassword(fileName, hint, test) {
    return new Promise((resolve) => {
      let result = null;
      let isTesting = false;
      const problem = h('p', { class: 'text-sm text-danger', role: 'alert' });
      async function submit() {
        if (isTesting || !field.input.value) return;
        isTesting = true;
        problem.textContent = '';
        const found = await test(field.input.value).catch((error) => { console.error(error); return null; });
        isTesting = false;
        if (found) {
          result = found;
          dialog.close();
          return;
        }
        problem.textContent = tx('Esa no es la contraseña. Revisa mayúsculas y números.');
        field.input.select();
        field.input.focus();
      }
      const field = passwordField({ label: tx('Contraseña'), onEnter: submit });
      const dialog = h('dialog', {
        class: 'm-auto w-[min(28rem,94vw)] max-w-none rounded-2xl bg-surface p-5 text-ink backdrop:bg-black/60',
        'aria-labelledby': 'titulo-clave',
        onclose: () => { dialog.remove(); resolve(result); },
      }, h('div', { class: 'space-y-4' },
        h('div', { class: 'flex items-start gap-3' },
          h('span', { class: 'grid size-11 shrink-0 place-items-center rounded-xl bg-pdf-soft text-pdf' }, icon('lock', 'size-6')),
          h('div', { class: 'min-w-0' },
            h('h2', { id: 'titulo-clave', class: 'font-title text-lg font-semibold' }, tx('Este PDF tiene contraseña')),
            h('p', { class: 'text-sm text-muted wrap-anywhere' }, fileName))),
        h('p', { class: 'text-sm text-muted text-pretty' }, hint),
        field.element, problem,
        h('div', { class: 'flex flex-wrap justify-end gap-2' },
          h('button', { type: 'button', class: Caja.styles.SECONDARY, onclick: () => dialog.close() }, tx('Cancelar')),
          h('button', { type: 'button', class: Caja.styles.PRIMARY, onclick: submit }, tx('Abrir')))));
      document.body.append(dialog);
      dialog.showModal();
      field.input.focus();
    });
  }

  /** Busca la marca de cifrado por trozos, sin convertir en texto un archivo entero. */
  function looksLocked(bytes) {
    const decoder = new TextDecoder('latin1');
    const size = 4 * 1024 * 1024;
    // Suele estar al final: se empieza por ahí.
    for (let end = bytes.length; end > 0; end -= size) {
      if (/\/Encrypt(?![A-Za-z])/.test(decoder.decode(bytes.subarray(Math.max(0, end - size - 16), end)))) return true;
    }
    return false;
  }

  const opened = new WeakSet(); // Archivos que venían con contraseña o candado
  const unlocked = new WeakMap(); // copia -> 'password' | 'lock': qué se le quitó
  const known = new Set(); // Las ya escritas, solo hasta cerrar Archilok: varios archivos suelen compartirla

  /**
   * Devuelve el mismo archivo, o una copia abierta si tenía contraseña o candado.
   * Todas las herramientas pasan por aquí antes de usar un PDF.
   *
   * Si el PDF se abre sin contraseña, su clave vacía ya descifra todo: se le quita
   * el candado de editar o imprimir sin preguntar nada. Solo se pide una contraseña
   * cuando de verdad hace falta para poder abrirlo.
   */
  async function openProtected(file) {
    if (opened.has(file)) return file;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!looksLocked(bytes)) return file;
    let locked;
    try {
      locked = await readLocked(bytes);
    } catch (error) {
      if (error instanceof UserError) throw error;
      console.error(error);
      throw new UserError(tx('No se pudo leer este PDF: el archivo está dañado.'));
    }
    if (!locked) return file;
    const { security } = locked;
    const plain = await security.tryPassword('');
    const needsPassword = !plain; // Sin esto no se puede ni abrir; con candado sí se abre
    let found = plain;
    for (const password of known) {
      if (found) break;
      const guess = await security.tryPassword(password);
      if (guess) found = guess;
    }
    found ??= await askPassword(file.name,
      tx('Escríbela para trabajar con él. No se guarda ni sale de tu equipo.'), async (password) => {
      const guess = await security.tryPassword(password);
      if (!guess) return null;
      known.add(password);
      return guess;
    });
    if (!found) throw new UserError(tx`«${file.name}» tiene contraseña y no se abrió.`);
    try {
      const copy = new File([await decrypt(bytes, locked, found.key)], file.name, { type: 'application/pdf', lastModified: file.lastModified });
      opened.add(copy);
      unlocked.set(copy, needsPassword ? 'password' : 'lock');
      return copy;
    } catch (error) {
      console.error(error);
      throw new UserError(tx('La contraseña es correcta, pero este PDF está dañado y no se pudo abrir.'));
    }
  }

  Object.assign(Caja, {
    openProtected, encryptPdf, passwordField,
    hadPassword: (file) => opened.has(file),
    unlockedKind: (file) => unlocked.get(file) || null,
  });
})(window.Caja);
