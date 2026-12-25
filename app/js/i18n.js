/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Ajustes guardados y traducción. Se carga antes que nada, porque los textos se
 * eligen al arrancar: cambiar de idioma vuelve a cargar la página.
 */
window.Caja = {};

(function (Caja) {
  'use strict';

  const STORAGE_KEY = 'ajustes'; // index.html lo lee también, para no arrancar con otro color
  const DEFAULTS = { language: 'es', theme: 'system', textSize: 'normal', startTool: 'inicio', saveTo: 'ask', dateFormat: 'dmy', updateNotice: 'on', drafts: 'on' };
  const ALLOWED = {
    language: ['es', 'en'], theme: ['system', 'light', 'dark'], textSize: ['normal', 'large', 'larger'],
    saveTo: ['ask', 'downloads'], dateFormat: ['dmy', 'mdy', 'ymd'], updateNotice: ['on', 'off'], drafts: ['on', 'off'],
  };
  const TEXT_SIZES = { normal: '', large: '112.5%', larger: '125%' };
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;

  const values = { ...DEFAULTS };
  let isStorageBroken = false;
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    const oldTheme = localStorage.getItem('tema'); // Versiones anteriores a la 2.2
    if (oldTheme && !stored.theme) stored.theme = oldTheme;
    for (const key of Object.keys(DEFAULTS)) {
      if (typeof stored[key] === 'string' && (!ALLOWED[key] || ALLOWED[key].includes(stored[key]))) values[key] = stored[key];
    }
  } catch { /* Bloqueado o dañado: valores de fábrica. */ }

  function apply() {
    const isDark = values.theme === 'dark' || (values.theme === 'system' && systemDark.matches);
    root.dataset.theme = isDark ? 'dark' : 'light';
    root.style.fontSize = TEXT_SIZES[values.textSize];
    window.dispatchEvent(new Event('caja:ajustes'));
  }

  function set(changes) {
    Object.assign(values, changes);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
      localStorage.removeItem('tema');
    } catch { isStorageBroken = true; }
    apply();
  }

  systemDark.addEventListener('change', apply);
  // Otra ventana cambió el aspecto. El idioma espera a la próxima vez que se abra.
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try { Object.assign(values, JSON.parse(event.newValue)); } catch { return; }
    apply();
  });

  const language = values.language; // El de esta carga, aunque después se elija otro
  root.lang = language;
  apply();

  /**
   * Traduce un texto fijo: tx('Guardar') o tx`Página ${n}`. Si falta la traducción
   * se queda en español. Nunca debe recibir texto escrito por la persona.
   */
  function tx(text, ...data) {
    if (typeof text === 'string') return (language === 'en' && Caja.dictionary[text]) || text;
    const key = text.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
    const translated = (language === 'en' && Caja.dictionary[key]) || key;
    return translated.replace(/\{(\d)\}/g, (_, i) => data[i]);
  }

  /** La fecha en el formato elegido. */
  function formatDate(date) {
    const two = (number) => String(number).padStart(2, '0');
    const [day, month, year] = [two(date.getDate()), two(date.getMonth() + 1), date.getFullYear()];
    return { dmy: `${day}/${month}/${year}`, mdy: `${month}/${day}/${year}`, ymd: `${year}-${month}-${day}` }[values.dateFormat];
  }

  Object.assign(Caja, {
    version: '2.16.1', dictionary: {}, language, tx, formatDate,
    settings: {
      get: (key) => values[key],
      set,
      reset: () => set({ ...DEFAULTS, language: values.language }),
      isStorageBroken: () => isStorageBroken,
    },
  });
})(window.Caja);
