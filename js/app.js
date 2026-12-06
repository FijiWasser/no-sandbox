// Shared page setup: theme, language picker, info toggle.
(function () {
  const NO = window.NO;
  const THEMES = ['lab', 'light', 'dark'];
  const themeListeners = [];
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  };

  function setTheme(name) {
    if (!THEMES.includes(name)) name = 'lab';
    document.documentElement.dataset.theme = name;
    store.set('no.theme', name);
    const sel = document.getElementById('themeSelect');
    if (sel) sel.value = name;
    themeListeners.forEach(fn => fn(name));
  }

  // Apply the theme as early as possible to avoid a flash.
  document.documentElement.dataset.theme = THEMES.includes(store.get('no.theme')) ? store.get('no.theme') : 'lab';

  function setInfo(on) {
    document.documentElement.classList.toggle('info-on', on);
    store.set('no.info', on ? '1' : '0');
    const b = document.getElementById('infoToggle');
    if (b) b.setAttribute('aria-pressed', String(on));
  }

  function fillThemeSelect() {
    const sel = document.getElementById('themeSelect');
    if (!sel) return;
    const v = document.documentElement.dataset.theme;
    sel.innerHTML = '';
    THEMES.forEach(th => {
      const o = document.createElement('option');
      o.value = th;
      o.textContent = NO.i18n.t('theme.' + th);
      sel.appendChild(o);
    });
    sel.value = v;
  }

  const snapListeners = [];
  NO.app = {
    store,
    // "Autocorrect": soft alignment when placing things. On unless switched off.
    snap() { return store.get('no.snap') !== '0'; },
    onSnap(fn) { snapListeners.push(fn); },
    setTheme,
    onTheme(fn) { themeListeners.push(fn); },
    // Reads a CSS custom property (used by the canvas labs).
    css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); },
    // Share links: the whole experiment is stored in the link itself (#key=...), no server needed.
    shareLink(key, data) {
      const json = JSON.stringify(data);
      const b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const url = location.origin + location.pathname + '#' + key + '=' + b64;
      const done = ok => NO.app.toast(NO.i18n.t(ok ? 'toast.copied' : 'toast.copyFailed'));
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => done(true), () => { window.prompt(NO.i18n.t('toast.copyFailed'), url); });
      else window.prompt(NO.i18n.t('toast.copyFailed'), url);
      return url;
    },
    readShared(key) {
      const m = location.hash.match(new RegExp('[#&]' + key + '=([A-Za-z0-9_-]+)'));
      if (!m) return null;
      try {
        let b = m[1].replace(/-/g, '+').replace(/_/g, '/');
        while (b.length % 4) b += '=';
        const data = JSON.parse(decodeURIComponent(escape(atob(b))));
        history.replaceState(null, '', location.pathname); // don't load it again on reload
        NO.app.toast(NO.i18n.t('toast.loaded'));
        return data;
      } catch (e) { return null; }
    },
    toast(text) {
      let el = document.getElementById('toast');
      if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
      el.textContent = text;
      el.classList.add('show');
      clearTimeout(el._t);
      el._t = setTimeout(() => el.classList.remove('show'), 2600);
    },
    // A friendly tip card shown on top of a lab the first time.
    tip(container, key, storeKey) {
      if (store.get(storeKey) === '1' || container.querySelector('.stage-tip[data-key="' + storeKey + '"]')) return;
      const card = document.createElement('div');
      card.className = 'stage-tip';
      card.dataset.key = storeKey;
      card.innerHTML = '<span class="tip-emoji" aria-hidden="true">👆</span><span class="tip-text"></span><button class="btn small primary"></button>';
      const fill = () => {
        card.querySelector('.tip-text').textContent = NO.i18n.t(key);
        card.querySelector('button').textContent = NO.i18n.t('tip.ok');
      };
      fill();
      NO.i18n.onChange(fill);
      card.querySelector('button').addEventListener('click', () => { store.set(storeKey, '1'); card.remove(); });
      container.appendChild(card);
    }
  };

  document.addEventListener('DOMContentLoaded', () => {
    const langSel = document.getElementById('langSelect');
    if (langSel) {
      NO.i18n.list().forEach(l => {
        const o = document.createElement('option');
        o.value = l.code;
        o.textContent = l.name;
        langSel.appendChild(o);
      });
      langSel.addEventListener('change', () => NO.i18n.set(langSel.value));
    }
    NO.i18n.onChange(code => {
      if (langSel) langSel.value = code;
      fillThemeSelect();
    });

    const themeSel = document.getElementById('themeSelect');
    if (themeSel) themeSel.addEventListener('change', () => setTheme(themeSel.value));

    // settings pop-over
    const setBtn = document.getElementById('settingsBtn');
    const pop = document.getElementById('settingsPop');
    if (setBtn && pop) {
      const openPop = open => { pop.hidden = !open; setBtn.setAttribute('aria-expanded', String(open)); };
      setBtn.addEventListener('click', e => { e.stopPropagation(); openPop(pop.hidden); });
      document.addEventListener('click', e => { if (!pop.hidden && !pop.contains(e.target) && e.target !== setBtn) openPop(false); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') openPop(false); });
      const snap = document.getElementById('snapToggle');
      snap.checked = NO.app.snap();
      snap.addEventListener('change', () => { store.set('no.snap', snap.checked ? '1' : '0'); snapListeners.forEach(fn => fn(snap.checked)); });
    }

    const infoBtn = document.getElementById('infoToggle');
    if (infoBtn) {
      setInfo(store.get('no.info') !== '0');
      infoBtn.addEventListener('click', () => setInfo(!document.documentElement.classList.contains('info-on')));
    }

    NO.i18n.init();
    setTheme(document.documentElement.dataset.theme);
    document.dispatchEvent(new CustomEvent('no:ready'));
  });
})();
