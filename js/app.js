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

  NO.app = {
    store,
    setTheme,
    onTheme(fn) { themeListeners.push(fn); },
    // Reads a CSS custom property (used by the canvas labs).
    css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); },
    // A friendly tip card shown on top of a lab the first time.
    tip(container, key, storeKey) {
      if (store.get(storeKey) === '1') return;
      const card = document.createElement('div');
      card.className = 'stage-tip';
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
