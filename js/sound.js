// Ljudlabbet – a sound wave on a line (with real audio) and 2D waves in a ripple tank.
(function () {
  'use strict';
  const NO = window.NO;
  const t = (k, v) => NO.i18n.t(k, v);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const TAU = Math.PI * 2;

  // Speed of sound: air depends on temperature, water at 20 °C, steel = longitudinal waves.
  const SPEEDS = { air: 343, water: 1482, steel: 5960 };
  const speed = () => (S.medium === 'air' ? 331.3 * Math.sqrt(1 + S.temp / 273.15) : SPEEDS[S.medium]);
  const VIEW_M = 3; // metres shown across the tube

  const S = {
    tab: 'line',
    f: 440, A: 0.6, wave: 'sine', medium: 'air', temp: 20,
    second: false, f2: 446,
    particles: true, graph: true,
    paused: false,
    rFreq: 0.5, rAmp: 0.7, tool: 'source', rPaused: false
  };
  let playing = false;

  const store = NO.app.store;
  function load() {
    try { Object.assign(S, JSON.parse(store.get('no.sound.v1')) || {}); } catch (e) { /* ignore */ }
  }
  function save() {
    const { tab, f, A, wave, medium, temp, second, f2, particles, graph, rFreq, rAmp, tool } = S;
    store.set('no.sound.v1', JSON.stringify({ tab, f, A, wave, medium, temp, second, f2, particles, graph, rFreq, rAmp, tool }));
  }

  // ---------- waveforms ----------
  const WAVES = {
    sine: ph => Math.sin(ph),
    square: ph => Math.tanh(5 * Math.sin(ph)) / Math.tanh(5),
    sawtooth: ph => { const x = ph / TAU; return 2 * (x - Math.floor(x + 0.5)); },
    triangle: ph => (2 / Math.PI) * Math.asin(Math.sin(ph))
  };

  // The animation is in slow motion; higher pitch still moves visibly faster.
  // Everything is shown SLOW times slower than reality. The same factor is used for
  // every pitch, so all sounds move at the same speed on screen, as they do in real air.
  const SLOW = 700;
  const visF = f => f / SLOW;

  // ---------- audio ----------
  let ac = null, gain = null, osc1 = null, osc2 = null;
  const volume = () => 0.16 * S.A * (S.wave === 'square' || S.wave === 'sawtooth' ? 0.5 : 1) / (S.second ? 1.7 : 1);

  function makeOsc(freq) {
    const o = ac.createOscillator();
    o.type = S.wave;
    o.frequency.value = freq;
    o.connect(gain);
    o.start();
    return o;
  }
  function startAudio() {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    gain = ac.createGain();
    gain.gain.value = 0;
    gain.connect(ac.destination);
    osc1 = makeOsc(S.f);
    if (S.second) osc2 = makeOsc(S.f2);
    gain.gain.setTargetAtTime(volume(), ac.currentTime, 0.03);
    playing = true;
  }
  function stopAudio() {
    if (!playing) return;
    const g = gain, o1 = osc1, o2 = osc2;
    g.gain.setTargetAtTime(0, ac.currentTime, 0.03);
    setTimeout(() => { o1.stop(); if (o2) o2.stop(); g.disconnect(); }, 200);
    osc1 = osc2 = gain = null;
    playing = false;
  }
  function syncAudio() {
    if (!playing) return;
    const now = ac.currentTime;
    osc1.type = S.wave;
    osc1.frequency.setTargetAtTime(S.f, now, 0.02);
    if (S.second && !osc2) osc2 = makeOsc(S.f2);
    if (!S.second && osc2) { osc2.stop(); osc2 = null; }
    if (osc2) { osc2.type = S.wave; osc2.frequency.setTargetAtTime(S.f2, now, 0.02); }
    gain.gain.setTargetAtTime(volume(), now, 0.03);
  }
  function setPlaying(on) {
    if (on && !playing) startAudio();
    if (!on) stopAudio();
    renderPanel();
  }

  // ---------- canvas ----------
  let canvas, ctx, stage, panel;
  const view = { dpr: 1, w: 0, h: 0 };
  let th = {};

  function readTheme() {
    const css = NO.app.css;
    th = {
      table: css('--table'), outside: css('--table-outside'), ink: css('--table-ink'), accent: css('--accent'),
      grid: css('--table-grid-major'), dark: css('--table-kind') !== 'light'
    };
  }

  function resize() {
    const r = stage.getBoundingClientRect();
    view.dpr = window.devicePixelRatio || 1;
    view.w = r.width; view.h = r.height;
    canvas.width = Math.round(r.width * view.dpr);
    canvas.height = Math.round(r.height * view.dpr);
  }

  // ---------- tab 1: wave on a line ----------
  const ROWS = 9;
  let jitter = null;
  function makeJitter(n) {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    jitter = Array.from({ length: n * ROWS }, () => [rnd() - 0.5, rnd() - 0.5]);
  }

  let simTime = 0;

  function pressure(xm, time) {
    const v = speed();
    const fv = visF(S.f);
    let p = WAVES[S.wave](TAU * (xm / (v / S.f) - fv * time));
    if (S.second) {
      // Same wave speed, so the visual frequency scales with the real one.
      p = (p + WAVES[S.wave](TAU * (xm / (v / S.f2) - fv * (S.f2 / S.f) * time))) / 2;
    }
    return p * S.A;
  }

  function drawLine() {
    const { dpr, w, h } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = th.table;
    ctx.fillRect(0, 0, w, h);

    const x0 = 120, x1 = w - 30;
    const tubeW = x1 - x0;
    const pxPerM = tubeW / VIEW_M;
    const lambda = speed() / S.f;
    const lambdaPx = lambda * pxPerM;
    const showBoth = S.particles && S.graph;
    const top = 92;
    const tubeTop = top, tubeBot = showBoth ? top + (h - top) * 0.42 : (S.particles ? h - 40 : top);
    const graphTop = showBoth ? tubeBot + 64 : top + 10;
    const graphBot = h - 36;

    // Sample pressure along the tube, then integrate to get particle displacement.
    const N = 480;
    const ps = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) ps[i] = pressure((i / N) * VIEW_M, simTime);

    // Particle displacement s = -∫p dx. To get the constant right it is integrated over a
    // whole number of wavelengths (which can be longer than the 3 m we show).
    const periods = Math.max(1, Math.ceil(VIEW_M / lambda));
    const Lext = periods * lambda;                     // metres, ≥ VIEW_M
    const NE = Math.max(N, Math.ceil(N * Lext / VIEW_M));
    const cum = new Float32Array(NE + 1);
    let prev = pressure(0, simTime);
    for (let i = 1; i <= NE; i++) {
      const pnow = pressure((i / NE) * Lext, simTime);
      cum[i] = cum[i - 1] + (prev + pnow) * 0.5 * (Lext / NE);
      prev = pnow;
    }
    let mean = 0;
    for (let i = 0; i < NE; i++) mean += cum[i];
    mean /= NE;
    const D = Math.min(40, lambdaPx * 0.11);           // biggest drawn displacement in px (enlarged)
    const sAt = xm => {                                // displacement in "units", xm in metres
      const f = clamp(xm / Lext, 0, 1) * NE, i = Math.min(NE - 1, Math.floor(f));
      return -((cum[i] + (cum[i + 1] - cum[i]) * (f - i)) - mean);
    };
    const sMax = Math.max(1e-6, S.A * lambda / TAU * (S.wave === 'square' ? 1.6 : 1));

    // speaker: the cone moves with the air right in front of it
    const cy = S.particles ? (tubeTop + tubeBot) / 2 : (graphTop + graphBot) / 2;
    drawSpeaker(64, cy, clamp(sAt(0) / sMax, -1.5, 1.5));

    if (S.particles) {
      const disp = xi => sAt(clamp((xi - x0) / tubeW, 0, 1) * VIEW_M) / sMax * D;

      // tube
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x0 - 8, tubeTop - 10, tubeW + 16, tubeBot - tubeTop + 20, 12);
      else ctx.rect(x0 - 8, tubeTop - 10, tubeW + 16, tubeBot - tubeTop + 20);
      ctx.fillStyle = th.dark ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.025)';
      ctx.fill();
      ctx.strokeStyle = th.grid;
      ctx.lineWidth = 1;
      ctx.stroke();

      const spacing = 9;
      const cols = Math.floor(tubeW / spacing);
      if (!jitter || jitter.length !== cols * ROWS) makeJitter(cols);
      const rowH = (tubeBot - tubeTop) / ROWS;
      const dot = th.dark ? 'rgba(170,200,235,0.85)' : 'rgba(40,60,90,0.75)';
      const mid = Math.floor(cols / 3), midRow = Math.floor(ROWS / 2);
      let marker = null;
      for (let c = 0; c < cols; c++) {
        const rest = x0 + (c + 0.5) * spacing;
        const d = disp(rest);
        for (let r = 0; r < ROWS; r++) {
          const j = jitter[c * ROWS + r];
          const x = rest + d + j[0] * 2;
          const y = tubeTop + (r + 0.5) * rowH + j[1] * rowH * 0.5;
          if (c === mid && r === midRow) { marker = { x, y, rest }; continue; }
          ctx.fillStyle = dot;
          ctx.beginPath(); ctx.arc(x, y, 2.1, 0, TAU); ctx.fill();
        }
      }
      if (marker) {
        // Rest position guide: the red particle only swings around it.
        ctx.strokeStyle = 'rgba(255,77,94,0.45)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(marker.rest, tubeTop - 4); ctx.lineTo(marker.rest, tubeBot + 4); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ff4d5e';
        ctx.beginPath(); ctx.arc(marker.x, marker.y, 4.5, 0, TAU); ctx.fill();
      }

      // compression / rarefaction labels at the first max / min
      if (lambdaPx < tubeW * 0.9 && S.A > 0.05) {
        let iMax = 0, iMin = 0;
        const lim = Math.min(N, Math.floor((lambdaPx * 1.05 / tubeW) * N) + 1);
        for (let i = 0; i <= lim; i++) { if (ps[i] > ps[iMax]) iMax = i; if (ps[i] < ps[iMin]) iMin = i; }
        ctx.font = '600 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = th.ink;
        ctx.fillText(t('label.compression'), x0 + (iMax / N) * tubeW, tubeBot + 24);
        ctx.globalAlpha = 0.7;
        ctx.fillText(t('label.rarefaction'), x0 + (iMin / N) * tubeW, tubeBot + 24);
        ctx.globalAlpha = 1;
      }
    }

    if (S.graph) {
      const gy = (graphTop + graphBot) / 2;
      const amp = (graphBot - graphTop) / 2 - 8;
      // axis with + / − for high / low air pressure
      ctx.strokeStyle = th.grid;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x0, gy); ctx.lineTo(x1, gy); ctx.stroke();
      ctx.save();
      ctx.fillStyle = th.ink;
      ctx.globalAlpha = 0.6;
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.textAlign = 'end';
      ctx.fillText('+', x0 - 12, gy - amp + 4);
      ctx.fillText('0', x0 - 12, gy + 4);
      ctx.fillText('−', x0 - 12, gy + amp + 4);
      ctx.save();
      ctx.translate(x0 - 34, gy);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText(t('label.pressure'), 0, 0);
      ctx.restore();
      ctx.restore();
      // each tone faintly when there are two
      if (S.second) {
        const v = speed(), fv = visF(S.f);
        [[S.f, 1], [S.f2, S.f2 / S.f]].forEach(([f, k], idx) => {
          ctx.strokeStyle = idx ? 'rgba(255,170,60,0.55)' : 'rgba(120,180,255,0.55)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (let i = 0; i <= N; i++) {
            const y = gy - WAVES[S.wave](TAU * ((i / N) * VIEW_M / (v / f) - fv * k * simTime)) * S.A * amp * 0.5;
            const x = x0 + (i / N) * tubeW;
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.stroke();
        });
      }
      ctx.strokeStyle = th.accent;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const x = x0 + (i / N) * tubeW, y = gy - ps[i] * amp;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();

      // wavelength bracket between two neighbouring crests
      if (!S.second && lambdaPx < tubeW * 0.95 && lambdaPx > 30) {
        const v = speed();
        const phase0 = (-visF(S.f) * simTime) % 1;
        // crest of sin where x/λ - fv t = 1/4 + k
        let xc = ((0.25 - phase0) % 1 + 1) % 1 * lambda;
        if (S.wave === 'sawtooth') xc = ((0.5 - phase0) % 1 + 1) % 1 * lambda;
        const xa = x0 + xc * pxPerM, xb = xa + lambdaPx;
        if (xb < x1) {
          const yb = graphTop - 2;
          ctx.strokeStyle = th.ink;
          ctx.fillStyle = th.ink;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(xa, yb + 6); ctx.lineTo(xa, yb); ctx.lineTo(xb, yb); ctx.lineTo(xb, yb + 6);
          ctx.stroke();
          ctx.font = '600 12px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('λ = ' + fmtLen(v / S.f), (xa + xb) / 2, yb - 6);
        }
      }
      if (S.second) {
        ctx.font = '600 12px system-ui, sans-serif';
        ctx.textAlign = 'end';
        ctx.fillStyle = th.accent;
        ctx.fillText(t('label.sum'), x1, graphTop + 4);
      }
    }

    // scale
    ctx.fillStyle = th.ink;
    ctx.globalAlpha = 0.55;
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'end';
    ctx.fillText(`${VIEW_M} m`, x1, h - 12);
    ctx.textAlign = 'start';
    ctx.fillText(t('label.slowmo', { n: SLOW }) + ' · ' + t('label.enlarged'), x0, h - 12);
    ctx.globalAlpha = 1;
  }

  function drawSpeaker(x, y, p) {
    ctx.save();
    ctx.fillStyle = th.dark ? '#3a4452' : '#4a5361';
    ctx.strokeStyle = th.dark ? '#5b6778' : '#2f3640';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x - 44, y - 34, 26, 68, 5) : ctx.rect(x - 44, y - 34, 26, 68);
    ctx.fill(); ctx.stroke();
    const m = p * 5;
    ctx.beginPath();
    ctx.moveTo(x - 18, y - 14); ctx.lineTo(x + 6 + m, y - 40); ctx.lineTo(x + 6 + m, y + 40); ctx.lineTo(x - 18, y + 14);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    if (playing) {
      ctx.strokeStyle = th.accent;
      ctx.lineWidth = 2;
      for (let i = 1; i <= 2; i++) {
        ctx.globalAlpha = 0.7 / i;
        ctx.beginPath(); ctx.arc(x + 6, y, 12 + i * 10, -0.6, 0.6); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function fmtLen(m) {
    if (m >= 10) return m.toFixed(0) + ' m';
    if (m >= 1) return m.toFixed(2) + ' m';
    return (m * 100).toFixed(m < 0.1 ? 1 : 0) + ' cm';
  }

  // ---------- loop ----------
  let lastT = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000 || 0);
    lastT = now;
    if (S.tab === 'line') {
      if (!S.paused) simTime += dt;
      drawLine();
    } else {
      NO.soundTable.frame();
    }
    requestAnimationFrame(frame);
  }

  // ---------- panel ----------
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  // small grey explanation under a control (visible when Explanations is on)
  function help(key) { return el('div', 'help', t(key)); }
  function infoBox(key) {
    const b = el('div', 'info-box');
    b.append(el('strong', null, t('info.title')), document.createTextNode(t(key)));
    return b;
  }
  function range(labelKey, min, max, step, get, set, fmt, onChange, scale) {
    const f = el('div', 'field');
    const lab = el('label');
    const val = el('span', 'val');
    lab.append(el('span', null, t(labelKey)), val);
    const inp = el('input');
    inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = get();
    const show = () => { val.textContent = fmt(); };
    inp.addEventListener('input', () => { set(parseFloat(inp.value)); show(); if (onChange) onChange(); });
    inp.addEventListener('change', save);
    f.append(lab, inp);
    if (scale) {
      const sc = el('div', 'scale');
      sc.append(el('span', null, t(scale[0])), el('span', null, t(scale[1])));
      f.append(sc);
    }
    show();
    return f;
  }
  function moreBox(items) {
    const d = el('details', 'more');
    d.append(el('summary', null, t('act.more')));
    items.forEach(f => d.append(f));
    return d;
  }
  function tryList(keys) {
    const box = el('div', 'try-box');
    box.append(el('strong', null, t('try.title')));
    const ul = el('ul');
    keys.forEach(k => ul.append(el('li', null, t(k))));
    box.append(ul);
    return box;
  }
  function select(labelKey, value, options, set) {
    const f = el('div', 'field');
    const lab = el('label');
    lab.append(el('span', null, t(labelKey)));
    const s = el('select');
    options.forEach(([v, k]) => { const o = el('option', null, t(k)); o.value = v; s.appendChild(o); });
    s.value = value;
    s.addEventListener('change', () => { set(s.value); save(); });
    f.append(lab, s);
    return f;
  }
  function check(labelKey, value, set) {
    const l = el('label', 'check');
    const c = el('input');
    c.type = 'checkbox'; c.checked = value;
    c.addEventListener('change', () => { set(c.checked); save(); });
    l.append(c, el('span', null, t(labelKey)));
    return l;
  }
  function stat(k, v) {
    const s = el('div', 'stat');
    s.append(el('div', 'k', k), el('div', 'v', v));
    return s;
  }

  // log scale for frequency sliders: 0..1000 → 20..2000 Hz
  const fToS = f => Math.round(1000 * Math.log(f / 20) / Math.log(100));
  const sToF = s => Math.round(20 * Math.pow(100, s / 1000));

  let statsEl = null;
  function renderStats() {
    if (!statsEl) return;
    const v = speed();
    statsEl.innerHTML = '';
    statsEl.append(
      stat(t('label.wavelength'), fmtLen(v / S.f)),
      stat(t('label.speed'), Math.round(v) + ' m/s')
    );
  }

  function renderPanel() {
    panel.innerHTML = '';
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === S.tab)));
    if (S.tab === 'line') renderLinePanel();
    else NO.soundTable.renderPanel();
  }

  function renderLinePanel() {
    panel.append(el('h3', null, t('tab.line')));
    panel.append(infoBox('info.line'));

    const row = el('div', 'row');
    const play = el('button', 'btn primary', t(playing ? 'act.stop' : 'act.play'));
    play.addEventListener('click', () => setPlaying(!playing));
    const pause = el('button', 'btn', t(S.paused ? 'act.resume' : 'act.pause'));
    pause.addEventListener('click', () => { S.paused = !S.paused; renderPanel(); });
    row.append(play, pause);
    panel.append(row);

    panel.append(range('prop.frequency', 0, 1000, 1, () => fToS(S.f), v => { S.f = sToF(v); }, () => S.f + ' Hz',
      () => { syncAudio(); renderStats(); }, ['label.lowTone', 'label.highTone']));
    panel.append(help('info.frequency'));
    panel.append(range('prop.amplitude', 0, 1, 0.01, () => S.A, v => { S.A = v; }, () => Math.round(S.A * 100) + ' %',
      syncAudio, ['label.quiet', 'label.loud']));
    panel.append(help('info.amplitude'));

    statsEl = el('div', 'stats');
    panel.append(statsEl);
    renderStats();

    panel.append(tryList(['try.line.1', 'try.line.2', 'try.line.3']));

    const more = [
      select('prop.waveform', S.wave,
        [['sine', 'wave.sine'], ['square', 'wave.square'], ['sawtooth', 'wave.sawtooth'], ['triangle', 'wave.triangle']],
        v => { S.wave = v; syncAudio(); }),
      help('info.waveform'),
      select('prop.medium', S.medium,
        [['air', 'medium.air'], ['water', 'medium.water'], ['steel', 'medium.steel']],
        v => { S.medium = v; renderStats(); renderPanel(); }),
      help('info.medium'),
      ...(S.medium === 'air' ? [
        range('prop.temp', -20, 40, 1, () => S.temp, v => { S.temp = v; }, () => S.temp + ' °C', renderStats),
        help('info.temp')
      ] : []),
      check('opt.particles', S.particles, v => { S.particles = v || !S.graph; renderPanel(); }),
      check('opt.graph', S.graph, v => { S.graph = v || !S.particles; renderPanel(); }),
      check('opt.secondTone', S.second, v => { S.second = v; syncAudio(); renderPanel(); })
    ];
    if (S.second) {
      more.push(range('prop.frequency2', 0, 1000, 1, () => fToS(S.f2), v => { S.f2 = sToF(v); }, () => S.f2 + ' Hz', syncAudio));
      more.push(help('info.secondTone'));
    }
    const box = moreBox(more);
    if (S.moreOpen) box.open = true;
    box.addEventListener('toggle', () => { S.moreOpen = box.open; });
    panel.append(box);
    panel.append(el('p', null, t('hint.volume')));
  }

  function setTab(tab) {
    S.tab = tab === 'ripple' ? 'ripple' : 'line';
    // the 2D tab is a table with a toolbox, like the light lab
    document.getElementById('soundLab').classList.toggle('two-col', S.tab === 'line');
    NO.soundTable.setActive(S.tab === 'ripple');
    // each tab's first-visit tip only shows on that tab
    const tipKey = S.tab === 'line' ? 'no.tip.sound' : 'no.tip.stb';
    document.querySelectorAll('.stage-tip').forEach(el => { el.style.display = el.dataset.key === tipKey ? '' : 'none'; });
    if (S.tab === 'line') resize();
    save();
    renderPanel();
  }

  // ---------- AI bridge ----------
  NO.lab = {
    id: 'sound',
    describe() {
      const v = speed();
      return {
        lab: 'Sound lab (Ljudlabbet)',
        current_tab: S.tab === 'line' ? 'line: a sound wave travelling along a tube, with real audio' : 'ripple: 2D sound table where speakers, walls, foam, a sound mirror and microphones can be placed',
        line: {
          frequency_hz: S.f, amplitude_0_to_1: S.A, waveform: S.wave, medium: S.medium, air_temperature_c: S.temp, speed_m_per_s: +v.toFixed(1),
          note: `animation is ${SLOW} times slower than reality and particle motion is enlarged so it can be seen`,
          wavelength_m: +(v / S.f).toFixed(3), period_ms: +(1000 / S.f).toFixed(3),
          second_tone: S.second ? { frequency_hz: S.f2, beat_frequency_hz: Math.abs(S.f2 - S.f) } : null,
          sound_playing: playing, animation_paused: S.paused
        },
        table: NO.soundTable.api.describe()
      };
    },
    tools: [
      {
        name: 'set_tab',
        description: 'Show the "line" tab (sound wave in a tube) or the "ripple" tab (2D sound table).',
        input_schema: { type: 'object', properties: { tab: { type: 'string', enum: ['line', 'ripple'] } }, required: ['tab'] }
      },
      {
        name: 'set_tone',
        description: 'Change the sound on the line tab. All fields optional.',
        input_schema: {
          type: 'object',
          properties: {
            frequency: { type: 'number', description: 'Hz, 20-2000' },
            amplitude: { type: 'number', description: '0-1' },
            waveform: { type: 'string', enum: ['sine', 'square', 'sawtooth', 'triangle'] },
            medium: { type: 'string', enum: ['air', 'water', 'steel'] },
            air_temperature: { type: 'number', description: '°C, -20 to 40' },
            second_tone: { type: 'boolean' },
            frequency2: { type: 'number', description: 'Hz, 20-2000' }
          }
        }
      },
      ...NO.soundTable.api.tools
    ],
    run(name, a) {
      switch (name) {
        case 'set_tab': setTab(a.tab); return 'Tab is ' + S.tab;
        case 'set_tone':
          if (a.frequency != null) S.f = clamp(Math.round(a.frequency), 20, 2000);
          if (a.amplitude != null) S.A = clamp(Number(a.amplitude), 0, 1);
          if (WAVES[a.waveform]) S.wave = a.waveform;
          if (SPEEDS[a.medium]) S.medium = a.medium;
          if (a.air_temperature != null) S.temp = clamp(Math.round(a.air_temperature), -20, 40);
          if (a.second_tone != null) S.second = Boolean(a.second_tone);
          if (a.frequency2 != null) S.f2 = clamp(Math.round(a.frequency2), 20, 2000);
          syncAudio(); save(); renderPanel();
          return 'Tone updated';
        default:
          if (name.startsWith('table_')) { setTab('ripple'); return NO.soundTable.api.run(name, a); }
      }
      throw new Error('Unknown tool ' + name);
    }
  };

  // ---------- start ----------
  document.addEventListener('no:ready', () => {
    canvas = document.getElementById('canvas');
    ctx = canvas.getContext('2d');
    stage = document.getElementById('stage');
    panel = document.getElementById('panel');
    load();
    readTheme();
    NO.soundTable.init(canvas, ctx, stage, panel);
    document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
    NO.app.tip(stage, 'tip.sound', 'no.tip.sound');
    setTab(NO.soundTable._openShared ? 'ripple' : S.tab);
    resize();
    new ResizeObserver(resize).observe(stage);
    NO.app.onTheme(readTheme);
    NO.i18n.onChange(renderPanel);
    requestAnimationFrame(frame);
  });
})();
