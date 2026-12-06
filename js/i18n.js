// Tiny translation system. Each file in js/lang/ calls NO.i18n.add(code, {...}).
// Elements get their text from data-i18n="key" (also data-i18n-title, data-i18n-placeholder).
(function () {
  const NO = (window.NO = window.NO || {});
  const langs = {};
  const order = ['sv', 'en', 'ar', 'so', 'uk', 'fa', 'ti', 'es', 'pl', 'tr'];
  const listeners = [];
  let current = 'sv';

  NO.i18n = {
    add(code, def) { langs[code] = def; },
    list() { return order.filter(c => langs[c]).map(c => ({ code: c, name: langs[c].name })); },
    get lang() { return current; },
    get langName() { return langs[current] ? langs[current].name : current; },
    t(key, vars) {
      const pick = c => langs[c] && langs[c].strings[key];
      // Missing translations fall back to English, then Swedish.
      let s = pick(current) ?? pick('en') ?? pick('sv') ?? key;
      if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
      return s;
    },
    set(code) {
      if (!langs[code]) code = 'sv';
      current = code;
      try { localStorage.setItem('no.lang', code); } catch (e) { /* private mode */ }
      document.documentElement.lang = code;
      document.documentElement.dir = langs[code].dir || 'ltr';
      this.apply();
      listeners.forEach(fn => fn(code));
    },
    apply(root = document) {
      root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = this.t(el.dataset.i18n); });
      root.querySelectorAll('[data-i18n-title]').forEach(el => {
        const s = this.t(el.dataset.i18nTitle);
        el.title = s;
        el.setAttribute('aria-label', s);
      });
      root.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = this.t(el.dataset.i18nPlaceholder); });
    },
    onChange(fn) { listeners.push(fn); },
    init() {
      let saved = null;
      try { saved = localStorage.getItem('no.lang'); } catch (e) { /* ignore */ }
      this.set(saved || 'sv');
    }
  };
})();
