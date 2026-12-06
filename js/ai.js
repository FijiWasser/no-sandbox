// AI lab assistant: chat drawer + a bridge that lets the AI read and change the lab.
//
// Each lab page sets NO.lab = { id, describe(), tools: [...], run(name, input) }.
// The chat talks to NO.config.ai.endpoint, a small proxy that forwards the request
// to the Claude Messages API (see README.md). Until an endpoint is set, the panel
// shows a "not connected yet" message.
(function () {
  const NO = window.NO;
  const t = (k, v) => NO.i18n.t(k, v);
  const MAX_ROUNDS = 8;

  let history = [];
  let busy = false;
  let els = {};

  const connected = () => Boolean(NO.config && NO.config.ai && NO.config.ai.endpoint);
  const allowEdit = () => NO.app.store.get('no.ai.edit') === '1';

  const ICON_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function build() {
    const d = document.createElement('aside');
    d.className = 'ai-drawer';
    d.setAttribute('aria-label', 'AI');
    d.innerHTML = `
      <div class="ai-head">
        <h3 data-i18n="ai.title"></h3>
        <button class="icon-btn" data-act="close" data-i18n-title="ai.close">${ICON_CLOSE}</button>
      </div>
      <div class="ai-msgs" aria-live="polite"></div>
      <div class="ai-foot">
        <label class="check"><input type="checkbox" data-act="edit"> <span data-i18n="ai.allowEdit"></span></label>
        <form class="ai-form">
          <input type="text" data-i18n-placeholder="ai.placeholder" autocomplete="off">
          <button class="btn primary" type="submit" data-i18n="ai.send"></button>
        </form>
      </div>`;
    document.body.appendChild(d);
    els = {
      drawer: d,
      msgs: d.querySelector('.ai-msgs'),
      input: d.querySelector('.ai-form input'),
      send: d.querySelector('.ai-form button'),
      edit: d.querySelector('[data-act="edit"]')
    };
    NO.i18n.apply(d);
    els.edit.checked = allowEdit();
    els.edit.addEventListener('change', () => NO.app.store.set('no.ai.edit', els.edit.checked ? '1' : '0'));
    d.querySelector('[data-act="close"]').addEventListener('click', () => toggle(false));
    d.querySelector('.ai-form').addEventListener('submit', e => {
      e.preventDefault();
      const text = els.input.value.trim();
      if (text && !busy) { els.input.value = ''; send(text); }
    });
    resetIntro();
    NO.i18n.onChange(() => { if (!history.length) resetIntro(); });
  }

  function resetIntro() {
    els.msgs.innerHTML = '';
    addMsg('bot', t('ai.welcome'));
    if (!connected()) addMsg('note', t('ai.notConnected'));
    els.input.disabled = !connected();
    els.send.disabled = !connected();
  }

  function addMsg(kind, text) {
    const m = document.createElement('div');
    m.className = 'msg ' + kind;
    m.textContent = text; // never innerHTML: model output is plain text
    els.msgs.appendChild(m);
    els.msgs.scrollTop = els.msgs.scrollHeight;
    return m;
  }

  function toggle(force) {
    const open = force !== undefined ? force : !els.drawer.classList.contains('open');
    els.drawer.classList.toggle('open', open);
    const b = document.getElementById('aiToggle');
    if (b) b.setAttribute('aria-pressed', String(open));
    if (open && !els.input.disabled) els.input.focus();
  }

  function systemPrompt() {
    const lab = NO.lab ? NO.lab.id : 'unknown';
    return [
      'You are a friendly lab assistant inside "NO-sandbox", a virtual science lab website for school students (about 10-16 years old).',
      `Always answer in ${NO.i18n.langName} (language code "${NO.i18n.lang}"), whatever language the lab data is in.`,
      `The student is in the "${lab}" lab. Use get_lab_state to see exactly what is on their screen before explaining it.`,
      'Keep answers short (a few sentences), concrete and encouraging. Explain the physics simply and correctly, and suggest small experiments to try.',
      allowEdit()
        ? 'The student allows you to change the lab with the tools. Make changes when asked or when it clearly helps, then say briefly what you changed.'
        : 'The student has NOT allowed you to change the lab. Only read the state, and explain step by step how the student can do it themselves.'
    ].join('\n');
  }

  function toolList() {
    const read = {
      name: 'get_lab_state',
      description: 'Returns the current state of the lab the student is looking at, as JSON.',
      input_schema: { type: 'object', properties: {}, additionalProperties: false }
    };
    return allowEdit() && NO.lab ? [read, ...NO.lab.tools] : [read];
  }

  function runTool(use) {
    if (use.name === 'get_lab_state') return { text: JSON.stringify(NO.lab ? NO.lab.describe() : {}), changed: false };
    if (!allowEdit()) throw new Error('The student has not allowed changes to the lab.');
    if (!NO.lab) throw new Error('No lab on this page.');
    return { text: String(NO.lab.run(use.name, use.input || {})), changed: true };
  }

  async function send(text) {
    busy = true;
    els.send.disabled = true;
    addMsg('user', text);
    const start = history.length;
    history.push({ role: 'user', content: text });
    const thinking = addMsg('note', t('ai.thinking'));
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const res = await fetch(NO.config.ai.endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ system: systemPrompt(), messages: history, tools: toolList() })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error((data.error && data.error.message) || 'HTTP ' + res.status);

        history.push({ role: 'assistant', content: data.content });
        data.content.filter(b => b.type === 'text' && b.text.trim()).forEach(b => addMsg('bot', b.text));

        const uses = data.content.filter(b => b.type === 'tool_use');
        if (data.stop_reason !== 'tool_use' || !uses.length) break;

        let changed = false;
        const results = uses.map(u => {
          try {
            const r = runTool(u);
            changed = changed || r.changed;
            return { type: 'tool_result', tool_use_id: u.id, content: r.text };
          } catch (e) {
            return { type: 'tool_result', tool_use_id: u.id, content: e.message, is_error: true };
          }
        });
        if (changed) addMsg('note', t('ai.changed'));
        history.push({ role: 'user', content: results });
      }
    } catch (e) {
      addMsg('note', t('ai.error', { msg: e.message }));
      // Roll back this whole turn so the conversation stays valid.
      history.length = start;
    } finally {
      thinking.remove();
      busy = false;
      els.send.disabled = !connected();
    }
  }

  document.addEventListener('no:ready', () => {
    const btn = document.getElementById('aiToggle');
    if (!btn) return;
    build();
    btn.addEventListener('click', () => toggle());
  });
})();
