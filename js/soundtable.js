// Ljudbordet – a 2D sound table: place speakers, walls, foam, a sound mirror and microphones.
//
// Physics: the 2D wave equation for air pressure on a grid of 1.25 cm cells covering a
// 4 m x 2 m table, with the real speed of sound (343 m/s) and real frequencies in Hz.
// Hard walls reflect like real rigid surfaces (the pressure is mirrored, no sign flip),
// foam damps the wave, and the table edge is either open (waves leave) or a closed room.
// Everything is shown in slow motion; distances and wavelengths are true to scale.
(function () {
  'use strict';
  const NO = window.NO;
  const t = (k, v) => NO.i18n.t(k, v);

  // ---------- units ----------
  const TW = 400, TH = 200;            // table in cm
  const DX = 1.25;                     // cm per grid cell
  const PAD = 48;                      // hidden absorbing zone around the table (60 cm)
  const TX = TW / DX, TY = TH / DX;    // 320 x 160 cells on the table
  const NX = TX + 2 * PAD, NY = TY + 2 * PAD;
  const cellOf = (x, y) => (clamp(Math.floor(y / DX), -PAD, TY + PAD - 1) + PAD) * NX + clamp(Math.floor(x / DX), -PAD, TX + PAD - 1) + PAD;
  const C_REF = 343;                   // m/s at 20 °C
  const DT = 0.5 * (DX / 100) / C_REF; // seconds of real time per step (≈ 18 µs)
  // speed of sound in air depends on the temperature; the time step stays the same
  const cAir = () => 331.3 * Math.sqrt(1 + (state.temp == null ? 20 : state.temp) / 273.15);
  const STEPS = 4;                     // steps per animation frame
  const SLOWMO = Math.round((1 / 60) / (STEPS * DT));

  // ---------- small vector helpers ----------
  const rad = d => d * Math.PI / 180;
  const deg = r => r * 180 / Math.PI;
  const V = (x, y) => ({ x, y });
  const add = (a, b) => V(a.x + b.x, a.y + b.y);
  const sub = (a, b) => V(a.x - b.x, a.y - b.y);
  const mul = (a, s) => V(a.x * s, a.y * s);
  const dot = (a, b) => a.x * b.x + a.y * b.y;
  const len = a => Math.hypot(a.x, a.y);
  const dirOf = a => V(Math.cos(rad(a)), -Math.sin(rad(a)));
  const perp = a => V(a.y, -a.x);
  const angOf = v => (deg(Math.atan2(-v.y, v.x)) + 360) % 360;
  const wrap = a => ((a % 360) + 360) % 360;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function distSeg(p, a, b) {
    const ab = sub(b, a);
    const tt = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1), 0, 1);
    return len(sub(p, add(a, mul(ab, tt))));
  }

  // ---------- objects ----------
  const DEFAULTS = {
    speaker: { freq: 500, amp: 1, phase: 0, on: true, speed: 0 }, // speed in m/s along its angle
    linespeaker: { size: 80, freq: 500, amp: 1, phase: 0, on: true },
    wall: { w: 6, h: 100 },         // w = thickness, h = length
    absorber: { w: 30, h: 80 },
    dish: { size: 90, focal: 30 },  // parabolic sound mirror
    mic: {},
    ruler: { size: 100 },
    shapewall: { pts: [], closed: false }
  };
  const TYPES = Object.keys(DEFAULTS);
  const GROUPS = [
    ['stb.sources', ['speaker', 'linespeaker']],
    ['stb.walls', ['wall', 'dish', 'absorber']],
    ['stb.measure', ['mic', 'ruler']],
    ['toolbox.draw', ['shapewall']]
  ];
  const ROTATES = { speaker: 1, linespeaker: 1, wall: 1, absorber: 1, dish: 1, shapewall: 1, ruler: 1 };
  const isSource = o => o.type === 'speaker' || o.type === 'linespeaker';

  let nextId = 1;
  function make(type, x, y, angle, props) {
    return Object.assign({ id: 's' + nextId++, type, x, y, angle: wrap(angle || 0) },
      JSON.parse(JSON.stringify(DEFAULTS[type])), props || {});
  }
  const toLocal = (o, q) => { const d = sub(q, V(o.x, o.y)), u = dirOf(o.angle), v = perp(u); return V(dot(d, u), -dot(d, v)); };
  const toWorldPt = (o, p) => { const u = dirOf(o.angle), v = perp(u); return add(V(o.x, o.y), sub(mul(u, p.x), mul(v, p.y))); };
  const shapeWorld = o => o.pts.map(p => toWorldPt(o, p));

  function extent(o) {
    switch (o.type) {
      case 'speaker': return 12;
      case 'mic': return 8;
      case 'linespeaker': case 'ruler': return o.size / 2;
      case 'wall': case 'absorber': return Math.hypot(o.w, o.h) / 2;
      case 'dish': return Math.max(o.size / 2, o.focal) + 4;
      case 'shapewall': return Math.max(10, ...o.pts.map(p => len(p)));
    }
    return 10;
  }

  // distance (cm) from point q to the object's outline, 0 inside
  function distTo(o, q) {
    const l = toLocal(o, q);
    switch (o.type) {
      case 'speaker': return Math.max(0, len(l) - 9);
      case 'mic': return Math.max(0, len(l) - 5);
      case 'linespeaker': return Math.max(0, Math.hypot(l.x, Math.max(0, Math.abs(l.y) - o.size / 2)) - 3);
      case 'ruler': return Math.max(0, Math.hypot(Math.max(0, Math.abs(l.x) - o.size / 2), l.y) - 1.5);
      case 'wall': case 'absorber':
        return Math.hypot(Math.max(0, Math.abs(l.x) - o.w / 2), Math.max(0, Math.abs(l.y) - o.h / 2));
      case 'dish': {
        const yy = clamp(l.y, -o.size / 2, o.size / 2);
        const e = l.x - yy * yy / (4 * o.focal);
        return Math.hypot(Math.abs(l.y) > o.size / 2 ? Math.abs(l.y) - o.size / 2 : 0, Math.max(0, Math.abs(e) / Math.sqrt(1 + (yy / (2 * o.focal)) ** 2) - 2));
      }
      case 'shapewall': {
        const W = shapeWorld(o), m = o.closed ? W.length : W.length - 1;
        let d = Infinity;
        for (let i = 0; i < m; i++) d = Math.min(d, distSeg(q, W[i], W[(i + 1) % W.length]));
        return Math.max(0, d - 2);
      }
    }
    return len(l);
  }

  // ---------- state ----------
  const store = NO.app.store;
  let state = { objs: [], open: true, temp: 20 };
  let selId = null;
  const objs = () => state.objs;
  const selected = () => objs().find(o => o.id === selId) || null;

  const PRESETS = {
    two: () => [make('speaker', 100, 60, 0, { freq: 1000 }), make('speaker', 100, 140, 0, { freq: 1000 })],
    wall: () => [make('speaker', 120, 100), make('wall', 300, 100, 0, { h: 160 })],
    slit: () => [make('linespeaker', 40, 100, 0, { size: 190, freq: 1000 }),
      make('wall', 180, 42, 0, { h: 84 }), make('wall', 180, 158, 0, { h: 84 })],
    double: () => [make('linespeaker', 40, 100, 0, { size: 190, freq: 1500 }),
      make('wall', 180, 34, 0, { h: 68 }), make('wall', 180, 100, 0, { h: 34 }), make('wall', 180, 166, 0, { h: 68 })],
    dish: () => [make('linespeaker', 40, 100, 0, { size: 150, freq: 1500 }),
      make('dish', 330, 100, 180, { size: 120, focal: 30 }), make('mic', 300, 100)],
    cancel: () => [make('speaker', 120, 70), make('speaker', 120, 130, 0, { phase: 180 }), make('mic', 260, 100)],
    doppler: () => [make('speaker', 60, 100, 0, { freq: 800, speed: 150 }), make('mic', 340, 100), make('mic', 20, 160)],
    boom: () => [make('speaker', 40, 100, 0, { freq: 800, speed: 450 })]
  };

  function load() {
    try {
      const s = JSON.parse(store.get('no.soundtable.v1'));
      if (s && Array.isArray(s.objs)) {
        state = Object.assign(state, s);
        state.objs.forEach(o => { const n = parseInt(String(o.id).slice(1), 10); if (n >= nextId) nextId = n + 1; });
        return;
      }
    } catch (e) { /* ignore */ }
    state.objs = PRESETS.two();
  }
  const history = [];
  let lastSaved = null;
  function save() {
    const json = JSON.stringify(state);
    if (json === lastSaved) return;
    if (lastSaved) { history.push(lastSaved); if (history.length > 60) history.shift(); }
    lastSaved = json;
    store.set('no.soundtable.v1', json);
  }
  let saveTimer = 0;
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); };
  function undo() {
    if (!history.length) return;
    state = JSON.parse(history.pop());
    lastSaved = JSON.stringify(state);
    store.set('no.soundtable.v1', lastSaved);
    if (!selected()) selId = null;
    renderPanel();
  }

  // ---------- simulation ----------
  let u0 = new Float32Array(NX * NY), u1 = new Float32Array(NX * NY), u2 = new Float32Array(NX * NY);
  const wall = new Uint8Array(NX * NY);
  const damp = new Float32Array(NX * NY);
  let sources = [];   // { o, cells: [idx], w: [weight] }
  let mics = [];      // { o, idx }
  const micData = {}; // id -> { buf: Float32Array, pos }
  let simT = 0, paused = false, rasterKey = '';
  let startT = {};
  let peak = 1e-4;

  function clearWaves() { startT = {}; u0.fill(0); u1.fill(0); u2.fill(0); simT = 0; Object.values(micData).forEach(m => m.buf.fill(0)); }

  function cellsNear(o, fn) {
    // i, j are grid indices (including the hidden border); p is the cell centre in table cm
    const e = extent(o) + 3;
    const i0 = clamp(Math.floor((o.x - e) / DX) + PAD, 1, NX - 2), i1 = clamp(Math.ceil((o.x + e) / DX) + PAD, 1, NX - 2);
    const j0 = clamp(Math.floor((o.y - e) / DX) + PAD, 1, NY - 2), j1 = clamp(Math.ceil((o.y + e) / DX) + PAD, 1, NY - 2);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(i, j, V((i - PAD + 0.5) * DX, (j - PAD + 0.5) * DX));
  }

  // Turn the objects into wall / damping / source cells. Only redone when something changed.
  function raster() {
    const key = JSON.stringify([state.objs.map(o => (o.speed > 0 ? Object.assign({}, o, { x: 0, y: 0 }) : o)), state.open]);
    if (key === rasterKey) return;
    rasterKey = key;
    wall.fill(0);
    // Open: outside the table the wave fades away gradually, so almost nothing reflects back.
    // Room: hard walls right at the table edge (and a tiny loss so it doesn't ring forever).
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const out = Math.max(PAD - i, i - (PAD + TX - 1), PAD - j, j - (PAD + TY - 1), 0);
      damp[j * NX + i] = state.open ? 1 - 0.3 * (out / PAD) ** 2 : 0.9997;
    }
    if (!state.open) {
      for (let i = PAD - 1; i <= PAD + TX; i++) { wall[(PAD - 1) * NX + i] = 1; wall[(PAD + TY) * NX + i] = 1; }
      for (let j = PAD - 1; j <= PAD + TY; j++) { wall[j * NX + PAD - 1] = 1; wall[j * NX + PAD + TX] = 1; }
    }
    sources = []; mics = [];
    objs().forEach(o => {
      if (o.type === 'wall' || o.type === 'dish' || o.type === 'shapewall') {
        cellsNear(o, (i, j, p) => {
          const d = distTo(o, p);
          if (o.type === 'wall' ? d <= DX * 0.5 : d <= 0.01) wall[j * NX + i] = 1;
        });
      } else if (o.type === 'absorber') {
        // foam: the wave loses some energy in every cell it passes (soft edge so it doesn't reflect)
        cellsNear(o, (i, j, p) => {
          const l = toLocal(o, p), ex = Math.abs(l.x) - o.w / 2, ey = Math.abs(l.y) - o.h / 2;
          const inside = -Math.max(ex, ey);
          if (inside > 0) damp[j * NX + i] *= 1 - 0.07 * Math.min(1, inside / 8);
        });
      } else if (o.type === 'speaker') {
        const cells = [], w = [];
        cellsNear(o, (i, j, p) => {
          const r = len(sub(p, V(o.x, o.y)));
          if (r <= 2.6) { cells.push(j * NX + i); w.push(r <= 1.3 ? 1 : 0.5); }
        });
        sources.push({ o, cells, w, k: 0.12 });
      } else if (o.type === 'linespeaker') {
        const cells = [], w = [];
        cellsNear(o, (i, j, p) => {
          const l = toLocal(o, p);
          if (Math.abs(l.x) <= DX * 0.6 && Math.abs(l.y) <= o.size / 2) { cells.push(j * NX + i); w.push(1); }
        });
        sources.push({ o, cells, w, k: 0.035 });
      } else if (o.type === 'mic') {
        mics.push({ o, idx: cellOf(o.x, o.y) });
        if (!micData[o.id]) micData[o.id] = { buf: new Float32Array(720), pos: 0 };
      }
    });
  }

  function step() {
    const cour = cAir() * DT / (DX / 100); // Courant number c·dt/dx (stable below 0.707)
    const C2 = cour * cour;
    for (let j = 1; j < NY - 1; j++) {
      let idx = j * NX + 1;
      for (let i = 1; i < NX - 1; i++, idx++) {
        if (wall[idx]) { u2[idx] = 0; continue; }
        const c = u1[idx];
        // rigid wall next to this cell: mirror the pressure (no sign flip), like a real hard surface
        const l = wall[idx - 1] ? c : u1[idx - 1], r = wall[idx + 1] ? c : u1[idx + 1];
        const up = wall[idx - NX] ? c : u1[idx - NX], dn = wall[idx + NX] ? c : u1[idx + NX];
        // damp[] slows the air's movement (not the pressure itself) so absorbers don't act like walls
        u2[idx] = c + (c - u0[idx]) * damp[idx] + C2 * (l + r + up + dn - 4 * c);
      }
    }
    simT += DT;
    sources.forEach(s => {
      const o = s.o;
      if (o.type === 'speaker' && o.speed > 0) {
        // moving speaker: move it a tiny bit every step and bounce at the table edge
        const d = dirOf(o.angle), stepCm = o.speed * 100 * DT;
        o.x += d.x * stepCm; o.y += d.y * stepCm;
        if (o.x < 5 || o.x > TW - 5) { o.angle = wrap(180 - o.angle); o.x = clamp(o.x, 5, TW - 5); }
        if (o.y < 5 || o.y > TH - 5) { o.angle = wrap(-o.angle); o.y = clamp(o.y, 5, TH - 5); }
        const c = cellOf(o.x, o.y);
        s.cells = [c, c - 1, c + 1, c - NX, c + NX]; s.w = [1, 0.5, 0.5, 0.5, 0.5];
      }
      if (!o.on) { delete startT[o.id]; return; }
      // the speaker cone sets the air pressure right in front of it (a driven boundary)
      // fade in over 3 vibrations, like a real speaker cone that can't jump to full movement
      const key = o.id + ':' + o.freq + ':' + o.phase;
      if (startT[o.id] == null || startT[o.id].key !== key) startT[o.id] = { key, t: simT };
      const ramp = Math.min(1, (simT - startT[o.id].t) * o.freq / 3);
      const env = ramp * ramp * (3 - 2 * ramp);
      const f = env * o.amp * Math.sin(2 * Math.PI * o.freq * simT + rad(o.phase)); // shared clock keeps speakers in step
      for (let n = 0; n < s.cells.length; n++) {
        const c = s.cells[n], w = s.w[n];
        if (!wall[c]) u2[c] = u2[c] * (1 - w) + f * w;
      }
    });
    const tmp = u0; u0 = u1; u1 = u2; u2 = tmp;
    mics.forEach(m => { const d = micData[m.o.id]; d.buf[d.pos] = u1[m.idx]; d.pos = (d.pos + 1) % d.buf.length; });
  }

  // ---------- listen to a microphone ----------
  // For each speaker frequency, measure how strong that tone is at the microphone (from the
  // recorded pressure) and play it at that strength, so you hear what the microphone "hears".
  let listenId = null, ac = null, master = null;
  const tones = {}; // freq -> { osc, g }
  function toneAmp(id, f) {
    const d = micData[id];
    if (!d) return 0;
    const N = d.buf.length;
    let I = 0, Q = 0;
    for (let k = 0; k < N; k++) {
      const v = d.buf[(d.pos + k) % N], tt = simT - (N - 1 - k) * DT;
      I += v * Math.cos(2 * Math.PI * f * tt); Q += v * Math.sin(2 * Math.PI * f * tt);
    }
    return 2 * Math.hypot(I, Q) / N;
  }
  function setListen(id) {
    listenId = id;
    if (id && !ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = 0.2; master.connect(ac.destination);
    }
    if (ac && ac.state === 'suspended') ac.resume();
    if (!id) Object.keys(tones).forEach(f => { tones[f].g.gain.setTargetAtTime(0, ac.currentTime, 0.05); });
  }
  // Pitch heard at the microphone. A moving speaker gives the Doppler shift
  // f' = f / (1 - v·û / c), where û points from the speaker towards the microphone.
  function heardFreq(src, mic) {
    if (!(src.speed > 0)) return src.freq;
    const to = sub(V(mic.x, mic.y), V(src.x, src.y)), d = len(to) || 1;
    const vToward = src.speed * dot(dirOf(src.angle), mul(to, 1 / d));
    return src.freq / (1 - clamp(vToward / cAir(), -0.9, 0.9));
  }
  function updateListen() {
    if (!listenId || !ac) return;
    const mic = objs().find(o => o.id === listenId);
    if (!mic) { setListen(null); return; }
    // one tone per pitch heard (speakers with the same pitch already add up in the air);
    // a small pool of oscillators glides to the right pitches
    const pitches = {};
    objs().forEach(o => { if (isSource(o) && o.on) pitches[Math.round(heardFreq(o, mic))] = 1; });
    const list = Object.keys(pitches).map(Number).sort((x, y) => x - y).slice(0, 8);
    list.forEach((f, i) => {
      if (!tones[i]) {
        const osc = ac.createOscillator(), g = ac.createGain();
        osc.frequency.value = f; g.gain.value = 0; osc.connect(g); g.connect(master); osc.start();
        tones[i] = { osc, g };
      }
      tones[i].osc.frequency.setTargetAtTime(f, ac.currentTime, 0.04);
      const a = paused ? 0 : Math.min(1, toneAmp(listenId, f) * 1.2);
      tones[i].g.gain.setTargetAtTime(a, ac.currentTime, 0.06);
    });
    Object.keys(tones).forEach(i => { if (+i >= list.length) tones[i].g.gain.setTargetAtTime(0, ac.currentTime, 0.05); });
  }

  function micLevel(id) {
    const d = micData[id];
    if (!d) return 0;
    let s = 0;
    for (let n = 0; n < d.buf.length; n++) s += d.buf[n] * d.buf[n];
    return Math.sqrt(s / d.buf.length) * Math.SQRT2;
  }

  // ---------- view ----------
  let canvas, ctx, stage, panel, th = {};
  const view = { s: 1, ox: 0, oy: 0, dpr: 1, cw: 0, ch: 0 };
  const VIEW_PAD = 20, VIEW_BOTTOM = 48;
  // top of the free area: just below the buttons at the top of the table (they wrap on phones)
  const viewTop = () => { const b = stage && stage.querySelector('.stage-bar'); return b ? Math.max(56, b.offsetTop + b.offsetHeight + 8) : 64; };
  const tableScale = () => Math.max(0.2, Math.min((view.cw - 2 * VIEW_PAD) / TW, (view.ch - viewTop() - VIEW_BOTTOM) / TH));
  const minS = () => tableScale() * 0.9;
  const maxS = () => tableScale() * 8;
  let active = false;

  function readTheme() {
    const css = NO.app.css;
    th = {
      table: css('--table'), outside: css('--table-outside'), grid: css('--table-grid'), gridMajor: css('--table-grid-major'),
      ink: css('--table-ink'), accent: css('--accent'), dark: css('--table-kind') !== 'light'
    };
  }
  function resize() {
    const r = stage.getBoundingClientRect();
    if (!r.width) return;
    view.dpr = window.devicePixelRatio || 1;
    const first = !view.cw;
    view.cw = r.width; view.ch = r.height;
    if (first) fitView();
    else { view.s = clamp(view.s, minS(), maxS()); clampView(); }
  }
  function fitView() {
    view.s = tableScale();
    clampView();
  }
  function clampView() {
    const tw = TW * view.s, thh = TH * view.s, aw = view.cw - 2 * VIEW_PAD, ah = view.ch - viewTop() - VIEW_BOTTOM;
    view.ox = tw <= aw ? (view.cw - tw) / 2 : clamp(view.ox, view.cw - VIEW_PAD - tw, VIEW_PAD);
    view.oy = thh <= ah ? viewTop() + (ah - thh) / 2 : clamp(view.oy, view.ch - VIEW_BOTTOM - thh, viewTop());
  }
  function zoomAt(f, sx, sy) {
    const s2 = clamp(view.s * f, minS(), maxS());
    const wx = (sx - view.ox) / view.s, wy = (sy - view.oy) / view.s;
    view.s = s2; view.ox = sx - wx * s2; view.oy = sy - wy * s2;
    clampView();
    showZoomSlider();
  }
  function screenPos(e) { const r = canvas.getBoundingClientRect(); return V(e.clientX - r.left, e.clientY - r.top); }
  function toWorld(e) { const p = screenPos(e); return V((p.x - view.ox) / view.s, (p.y - view.oy) / view.s); }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  // ---------- drawing ----------
  let img = null, off = null, offCtx = null;
  function drawField() {
    if (!img) {
      off = document.createElement('canvas'); off.width = NX; off.height = NY;
      offCtx = off.getContext('2d'); img = offCtx.createImageData(NX, NY);
    }
    let m = 0;
    for (let j = PAD; j < PAD + TY; j++) for (let k = j * NX + PAD, e = k + TX; k < e; k++) { const a = Math.abs(u1[k]); if (a > m) m = a; }
    peak = Math.max(m, peak * 0.985, 1e-4);
    const base = th.dark ? [16, 21, 28] : [250, 251, 253];
    const crest = th.dark ? [120, 205, 255] : [37, 99, 235];
    const trough = th.dark ? [255, 128, 96] : [234, 120, 50];
    const d = img.data, g = 1 / peak;
    for (let k = 0; k < u1.length; k++) {
      const v = u1[k] * g, a = Math.min(1, Math.sqrt(Math.abs(v)));
      const c = v > 0 ? crest : trough;
      d[k * 4] = base[0] + (c[0] - base[0]) * a;
      d[k * 4 + 1] = base[1] + (c[1] - base[1]) * a;
      d[k * 4 + 2] = base[2] + (c[2] - base[2]) * a;
      d[k * 4 + 3] = 255;
    }
    offCtx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, PAD, PAD, TX, TY, 0, 0, TW, TH);
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }
  // Measuring ruler: drawn along its own x axis, length o.size (U = units per cm).
  function drawRulerObj(ctx, o, U, th, view, rad, label) {
    const L = o.size, Wd = 2.6 * U;
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.rotate(-rad(o.angle));
    ctx.fillStyle = th.dark ? 'rgba(255, 210, 63, 0.88)' : 'rgba(255, 196, 0, 0.92)';
    ctx.fillRect(-L / 2, -Wd / 2, L, Wd);
    ctx.strokeStyle = 'rgba(60, 45, 0, 0.9)';
    ctx.lineWidth = 1 / view.s;
    ctx.strokeRect(-L / 2, -Wd / 2, L, Wd);
    const cmPx = U * view.s;
    const step = cmPx >= 5 ? 1 : cmPx >= 1 ? 5 : 10;
    for (let c = 0; c <= L / U + 1e-6; c += step) {
      const x = -L / 2 + c * U, big = Math.round(c) % 10 === 0, mid = Math.round(c) % 5 === 0;
      const h = (big ? 0.55 : mid ? 0.38 : 0.22) * Wd;
      ctx.beginPath(); ctx.moveTo(x, -Wd / 2); ctx.lineTo(x, -Wd / 2 + h); ctx.stroke();
    }
    // length label, always upright and readable
    const fs = 13 / view.s;
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const flip = Math.cos(rad(o.angle)) < 0;
    ctx.translate(0, Wd * 0.15);
    if (flip) ctx.rotate(Math.PI);
    ctx.fillStyle = '#2a2000';
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }

  function local(o, fn) { ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(-rad(o.angle)); fn(); ctx.restore(); }

  function draw() {
    const { dpr, s, ox, oy } = view;
    const W = Math.round(view.cw * dpr), H = Math.round(view.ch * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = th.outside; ctx.fillRect(0, 0, view.cw, view.ch);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
    ctx.save();
    roundRect(0, 0, TW, TH, 8 / s); ctx.clip();
    drawField();
    // faint 10 cm grid on top
    ctx.lineWidth = 1 / s;
    for (let x = 0; x <= TW; x += 10) { ctx.strokeStyle = x % 50 ? th.grid : th.gridMajor; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, TH); ctx.stroke(); }
    for (let y = 0; y <= TH; y += 10) { ctx.strokeStyle = y % 50 ? th.grid : th.gridMajor; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(TW, y); ctx.stroke(); }
    objs().forEach(drawObject);
    const sel = selected();
    if (sel) drawSelection(sel);
    if (drawing) drawShapePreview();
    ctx.restore();
    roundRect(0, 0, TW, TH, 8 / s);
    ctx.strokeStyle = state.open ? th.gridMajor : (th.dark ? '#c9d2dd' : '#3a424d');
    ctx.lineWidth = (state.open ? 1.5 : 4) / s; ctx.stroke();
    mics.forEach(m => drawScope(m.o));
    drawRuler();
    updateOverlay();
  }

  function drawObject(o) {
    const wallFill = th.dark ? '#cfd6df' : '#4a5361';
    switch (o.type) {
      case 'speaker': local(o, () => {
        if (o.speed > 0) {
          const L = 14 + Math.min(30, o.speed / 10);
          ctx.strokeStyle = th.accent; ctx.fillStyle = th.accent; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(9 + L, 0); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(13 + L, 0); ctx.lineTo(7 + L, -3.5); ctx.lineTo(7 + L, 3.5); ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = '#2a313b'; roundRect(-10, -8, 9, 16, 2); ctx.fill();
        ctx.fillStyle = o.on ? '#4a5463' : '#3a414b';
        ctx.beginPath(); ctx.moveTo(-1, -4); ctx.lineTo(7, -9); ctx.lineTo(7, 9); ctx.lineTo(-1, 4); ctx.closePath(); ctx.fill();
        ctx.fillStyle = o.on ? th.accent : '#777';
        ctx.beginPath(); ctx.arc(-5.5, 0, 2, 0, Math.PI * 2); ctx.fill();
      }); break;
      case 'linespeaker': local(o, () => {
        ctx.fillStyle = '#2a313b'; roundRect(-3, -o.size / 2, 6, o.size, 2); ctx.fill();
        ctx.fillStyle = o.on ? th.accent : '#777';
        for (let y = -o.size / 2 + 5; y <= o.size / 2 - 4; y += 10) { ctx.beginPath(); ctx.arc(0, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
      }); break;
      case 'wall': local(o, () => { ctx.fillStyle = wallFill; ctx.fillRect(-o.w / 2, -o.h / 2, o.w, o.h); }); break;
      case 'absorber': local(o, () => {
        ctx.fillStyle = th.dark ? 'rgba(214,170,110,0.38)' : 'rgba(200,140,70,0.35)';
        ctx.fillRect(-o.w / 2, -o.h / 2, o.w, o.h);
        ctx.strokeStyle = th.dark ? 'rgba(235,195,140,0.7)' : 'rgba(170,110,40,0.7)'; ctx.lineWidth = 0.8;
        for (let x = -o.w / 2 + 4; x < o.w / 2; x += 6) {
          ctx.beginPath();
          for (let y = -o.h / 2; y <= o.h / 2; y += 3) ctx.lineTo(x + ((y / 3) % 2 ? 1.5 : -1.5), y);
          ctx.stroke();
        }
        ctx.strokeRect(-o.w / 2, -o.h / 2, o.w, o.h);
      }); break;
      case 'dish': local(o, () => {
        ctx.strokeStyle = wallFill; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let y = -o.size / 2; y <= o.size / 2 + 0.01; y += 2) { const x = y * y / (4 * o.focal); y === -o.size / 2 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
        ctx.stroke();
        ctx.strokeStyle = th.accent; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(o.focal - 3, -3); ctx.lineTo(o.focal + 3, 3); ctx.moveTo(o.focal + 3, -3); ctx.lineTo(o.focal - 3, 3); ctx.stroke();
      }); break;
      case 'mic': local(o, () => {
        ctx.strokeStyle = '#8d97a3'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(0, 3); ctx.lineTo(0, 8); ctx.stroke();
        ctx.fillStyle = '#e8ecf1'; ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = th.accent; ctx.lineWidth = 1; ctx.stroke();
      }); break;
      case 'ruler': drawRulerObj(ctx, o, 1, th, view, rad, Math.round(o.size) + ' cm'); break;
      case 'shapewall': {
        const W = shapeWorld(o);
        ctx.beginPath(); W.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        if (o.closed) ctx.closePath();
        ctx.strokeStyle = wallFill; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
        break;
      }
    }
  }

  const handlePos = o => add(V(o.x, o.y), mul(dirOf(o.angle), extent(o) + 26 / view.s));
  function drawSelection(o) {
    const k = 1 / view.s, c = V(o.x, o.y);
    ctx.save();
    ctx.strokeStyle = th.accent; ctx.fillStyle = th.accent; ctx.lineWidth = 1.5 * k;
    ctx.setLineDash([6 * k, 5 * k]); ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.arc(c.x, c.y, extent(o) + 8 * k, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    if (ROTATES[o.type]) {
      const h = handlePos(o);
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(h.x, h.y); ctx.stroke();
      ctx.beginPath(); ctx.arc(h.x, h.y, 9 * k, 0, Math.PI * 2); ctx.fill();
    }
    if (o.type === 'shapewall') shapeWorld(o).forEach(p => {
      ctx.fillStyle = '#fff'; ctx.lineWidth = 2 * k;
      ctx.beginPath(); ctx.arc(p.x, p.y, 5 * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });
    ctx.restore();
  }

  // a small live graph of the pressure at each microphone (screen space)
  function drawScope(o) {
    const d = micData[o.id];
    if (!d) return;
    const { dpr } = view, W = 96, H = 38;
    const sx = view.ox + o.x * view.s, sy = view.oy + o.y * view.s;
    let x0 = sx - W / 2, y0 = sy - 14 - H;
    if (y0 < viewTop()) y0 = sy + 16;
    x0 = clamp(x0, 4, view.cw - W - 4);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = th.dark ? 'rgba(16,21,28,0.88)' : 'rgba(255,255,255,0.92)';
    roundRect(x0, y0, W, H, 6); ctx.fill();
    ctx.strokeStyle = th.gridMajor; ctx.lineWidth = 1; ctx.stroke();
    ctx.strokeStyle = th.accent; ctx.lineWidth = 1.4;
    ctx.beginPath();
    const N = d.buf.length;
    for (let n = 0; n < W - 8; n++) {
      const v = d.buf[(d.pos + Math.floor(n * N / (W - 8))) % N] / peak;
      const y = y0 + H / 2 - clamp(v, -1, 1) * (H / 2 - 5);
      n ? ctx.lineTo(x0 + 4 + n, y) : ctx.moveTo(x0 + 4, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawRuler() {
    const { dpr } = view;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const h = 40, y0 = view.ch - h;
    ctx.fillStyle = th.dark ? 'rgba(16,21,28,0.88)' : 'rgba(255,255,255,0.9)';
    ctx.fillRect(0, y0, view.cw, h);
    const steps = [[5, 1], [10, 2], [20, 5], [50, 10], [100, 20]];
    const [lab, tick] = steps.find(([l]) => l * view.s >= 56) || steps[steps.length - 1];
    const per = Math.round(lab / tick);
    const x0w = Math.max(0, -view.ox / view.s), x1w = Math.min(TW, (view.cw - view.ox) / view.s);
    ctx.strokeStyle = th.ink; ctx.fillStyle = th.ink; ctx.globalAlpha = 0.75; ctx.lineWidth = 1;
    ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center';
    for (let i = Math.ceil(x0w / tick); i * tick <= x1w; i++) {
      const x = view.ox + i * tick * view.s, major = i % per === 0;
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 + (major ? 12 : 6)); ctx.stroke();
      if (major) ctx.fillText(String(i * tick), x, y0 + 28);
    }
    ctx.globalAlpha = 1; ctx.textAlign = 'start';
    ctx.fillStyle = th.dark ? 'rgba(16,21,28,1)' : '#fff'; ctx.fillRect(0, y0 + 14, 30, 22);
    ctx.fillStyle = th.ink; ctx.fillText('cm', 8, y0 + 28);
    // slow-motion note in a small pill above the ruler
    const txt = t('label.slowmo', { n: SLOWMO });
    ctx.font = '600 11px system-ui, sans-serif';
    const tw = ctx.measureText(txt).width + 14;
    ctx.fillStyle = th.dark ? 'rgba(16,21,28,0.8)' : 'rgba(255,255,255,0.85)';
    roundRect(view.cw - tw - 10, y0 - 28, tw, 20, 10); ctx.fill();
    ctx.fillStyle = th.ink; ctx.globalAlpha = 0.8;
    ctx.fillText(txt, view.cw - tw - 3, y0 - 14);
    ctx.restore();
  }

  // ---------- picking & editing ----------
  const GRAB_PX = 14;
  function pick(q) {
    let best = null, bd = Infinity;
    objs().forEach(o => { const d = distTo(o, q) * view.s; if (d <= bd) { bd = d; best = o; } });
    return bd <= GRAB_PX ? best : null;
  }
  function constrain(o) { o.x = clamp(o.x, 0, TW); o.y = clamp(o.y, 0, TH); }
  function select(id) { if (selId !== id) { selId = id; renderPanel(); } }
  function addObj(type, x, y, angle, props) {
    const c = V((view.cw / 2 - view.ox) / view.s, (view.ch / 2 - view.oy) / view.s);
    const o = make(type, x != null ? x : c.x + (objs().length % 5) * 8, y != null ? y : c.y, angle, props);
    constrain(o);
    objs().push(o);
    selId = o.id;
    save(); renderPanel();
    return o;
  }
  function removeObj(id) {
    state.objs = objs().filter(o => o.id !== id);
    if (selId === id) selId = null;
    save(); renderPanel();
  }
  function clearAll(ask) {
    if (!objs().length) return;
    if (ask && !window.confirm(t('confirm.clearAll'))) return;
    state.objs = []; selId = null; clearWaves(); save(); renderPanel();
  }
  function duplicateObj(o) {
    const copy = JSON.parse(JSON.stringify(o));
    ['id', 'type', 'x', 'y', 'angle'].forEach(k => delete copy[k]);
    return addObj(o.type, o.x + 12, o.y + 12, o.angle, copy);
  }
  function loadPreset(name) {
    if (!PRESETS[name]) return;
    state.objs = PRESETS[name]();
    selId = null; clearWaves(); save(); renderPanel();
  }
  function resizeObj(o, f) {
    switch (o.type) {
      case 'linespeaker': o.size = clamp(o.size * f, 10, 200); break;
      case 'ruler': o.size = clamp(o.size * f, 5, TW); break;
      case 'wall': o.h = clamp(o.h * f, 5, 200); break;
      case 'absorber': o.w = clamp(o.w * f, 5, 200); o.h = clamp(o.h * f, 5, 200); break;
      case 'dish': o.size = clamp(o.size * f, 20, 200); o.focal = clamp(o.focal * f, 8, 100); break;
      case 'shapewall': {
        const e = extent(o);
        if ((f > 1 && e * f > 300) || (f < 1 && e * f < 6)) return true;
        o.pts = o.pts.map(p => mul(p, f)); break;
      }
      default: return false;
    }
    syncPanel(); saveSoon();
    return true;
  }
  function rotateObj(o, d) { o.angle = wrap(Math.round(o.angle + d)); syncPanel(); saveSoon(); }

  // ---------- pointer ----------
  let drag = null, spaceDown = false;
  const pointers = new Map();
  let pinch = null;
  function overTrash(e) {
    const r = trashEl.getBoundingClientRect();
    return e.clientX >= r.left - 10 && e.clientX <= r.right + 10 && e.clientY >= r.top - 10 && e.clientY <= r.bottom + 10;
  }
  function bindCanvas() {
    canvas.addEventListener('pointerdown', e => {
      if (!active) return;
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, screenPos(e));
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        drag = null; trashEl.classList.remove('show');
        pinch = { d: len(sub(a, b)) };
        return;
      }
      const q = toWorld(e), sp = screenPos(e), sel = selected();
      if (drawing && e.button === 0 && !spaceDown) { drawClick(q, e); return; }
      if (drawing && e.button === 2) { stopDraw(); return; }
      const vIdx = sel && sel.type === 'shapewall' && e.button === 0 && !spaceDown
        ? shapeWorld(sel).findIndex(p => len(sub(p, q)) * view.s < 10) : -1;
      if (vIdx >= 0) drag = { mode: 'vertex', o: sel, i: vIdx, sp, moved: false };
      else if (e.button === 0 && !spaceDown && sel && ROTATES[sel.type] && len(sub(q, handlePos(sel))) * view.s < 16) drag = { mode: 'rotate', o: sel };
      else {
        const panWanted = e.button === 1 || e.button === 2 || spaceDown || e.pointerType === 'touch';
        const o = e.button === 0 ? pick(q) : null;
        if (o && !spaceDown) { select(o.id); drag = { mode: 'move', o, dx: o.x - q.x, dy: o.y - q.y, sp, moved: false }; }
        else if (panWanted) { drag = { mode: 'pan', sp, ox: view.ox, oy: view.oy, moved: false }; canvas.style.cursor = 'grabbing'; }
        else drag = { mode: 'none', sp, moved: false };
      }
    });
    canvas.addEventListener('pointermove', e => {
      if (!active) return;
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, screenPos(e));
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()], d = len(sub(a, b));
        if (pinch.d > 0) applyScale(d / pinch.d, mul(add(a, b), 0.5));
        pinch.d = d; return;
      }
      const q = toWorld(e), sp = screenPos(e);
      if (drawing) { drawing.hover = drawSnap(q, e); return; }
      if (!drag) {
        const sel = selected();
        const overHandle = sel && ROTATES[sel.type] && len(sub(q, handlePos(sel))) * view.s < 16;
        canvas.style.cursor = overHandle ? 'alias' : (spaceDown || pick(q)) ? 'grab' : 'default';
        return;
      }
      if (drag.sp && len(sub(sp, drag.sp)) > 4) drag.moved = true;
      if (drag.mode === 'move') {
        if (!drag.moved) return;
        drag.o.x = q.x + drag.dx; drag.o.y = q.y + drag.dy; constrain(drag.o);
        canvas.style.cursor = 'grabbing';
        trashEl.classList.add('show'); trashEl.classList.toggle('hot', overTrash(e));
      } else if (drag.mode === 'pan') {
        view.ox = drag.ox + sp.x - drag.sp.x; view.oy = drag.oy + sp.y - drag.sp.y; clampView();
      } else if (drag.mode === 'vertex') {
        drag.o.pts[drag.i] = toLocal(drag.o, V(clamp(q.x, 0, TW), clamp(q.y, 0, TH)));
      } else if (drag.mode === 'rotate') {
        const a = angOf(sub(q, V(drag.o.x, drag.o.y)));
        drag.o.angle = wrap(e.shiftKey ? Math.round(a / 15) * 15 : Math.round(a));
      } else return;
      syncPanel();
    });
    const end = e => {
      if (!active) return;
      pointers.delete(e.pointerId);
      if (pinch) { if (pointers.size < 2) { pinch = null; saveSoon(); } return; }
      if (!drag) return;
      const d = drag; drag = null;
      canvas.style.cursor = 'default';
      const inTrash = d.mode === 'move' && d.moved && trashEl.classList.contains('show') && overTrash(e);
      trashEl.classList.remove('show', 'hot');
      if (inTrash) { removeObj(d.o.id); return; }
      if ((d.mode === 'pan' || d.mode === 'none') && !d.moved && e.button === 0) select(null);
      if (d.mode === 'move' || d.mode === 'rotate' || d.mode === 'vertex') save();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', e => { if (active) e.preventDefault(); });
    canvas.addEventListener('dblclick', () => { if (active && drawing) finishDraw(false); });
    canvas.addEventListener('wheel', e => {
      if (!active) return;
      e.preventDefault();
      applyScale(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), screenPos(e));
    }, { passive: false });
    window.addEventListener('keydown', e => {
      if (!active || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (e.code === 'Space' && document.activeElement.tagName !== 'BUTTON') { e.preventDefault(); spaceDown = true; return; }
      if (drawing) {
        if (e.key === 'Escape') { stopDraw(); return; }
        if (e.key === 'Enter') { finishDraw(false); return; }
        if (e.key === 'Backspace') { e.preventDefault(); drawing.pts.pop(); return; }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
      const o = selected();
      if (!o) return;
      const st = e.shiftKey ? 10 : 1;
      let used = true;
      switch (e.key) {
        case 'Delete': case 'Backspace': removeObj(o.id); break;
        case 'ArrowLeft': o.x -= st; break;
        case 'ArrowRight': o.x += st; break;
        case 'ArrowUp': o.y -= st; break;
        case 'ArrowDown': o.y += st; break;
        case 'Escape': select(null); break;
        default: used = false;
      }
      if (!used) return;
      e.preventDefault();
      if (selected()) { constrain(o); syncPanel(); }
      saveSoon();
    });
    window.addEventListener('keyup', e => { if (e.code === 'Space') spaceDown = false; });
  }
  function applyScale(f, p) {
    const o = selected();
    if (o && resizeObj(o, f)) return;
    zoomAt(f, p.x, p.y);
  }

  // ---------- draw your own wall ----------
  let drawing = null, drawHintEl = null;
  function startDraw() {
    drawing = { pts: [], hover: null };
    selId = null; renderPanel();
    if (!drawHintEl) { drawHintEl = document.createElement('div'); drawHintEl.className = 'draw-hint'; stage.appendChild(drawHintEl); }
    drawHintEl.innerHTML = '';
    const txt = document.createElement('span'); txt.textContent = t('hint.drawWall');
    const done = document.createElement('button'); done.className = 'btn small primary'; done.textContent = t('act.done');
    done.addEventListener('click', () => finishDraw(false));
    const cancel = document.createElement('button'); cancel.className = 'btn small'; cancel.textContent = t('act.cancel');
    cancel.addEventListener('click', stopDraw);
    drawHintEl.append(txt, done, cancel);
    drawHintEl.classList.add('show');
    canvas.style.cursor = 'crosshair';
  }
  function stopDraw() { drawing = null; if (drawHintEl) drawHintEl.classList.remove('show'); canvas.style.cursor = 'default'; }
  function drawSnap(q, e) {
    let p = V(clamp(q.x, 0, TW), clamp(q.y, 0, TH));
    const last = drawing.pts[drawing.pts.length - 1];
    if (e.shiftKey && last) { const d = sub(p, last), a = Math.round(angOf(d) / 15) * 15; p = add(last, mul(dirOf(a), len(d))); }
    return p;
  }
  function drawClick(q, e) {
    const p = drawSnap(q, e), pts = drawing.pts;
    if (pts.length >= 2 && len(sub(p, pts[0])) * view.s < 12) { finishDraw(true); return; }
    if (pts.length && len(sub(p, pts[pts.length - 1])) * view.s < 4) return;
    pts.push(p);
  }
  function finishDraw(closed) {
    if (!drawing) return;
    const pts = drawing.pts;
    if (pts.length < 2) { stopDraw(); return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    stopDraw();
    addObj('shapewall', cx, cy, 0, { pts: pts.map(p => V(p.x - cx, p.y - cy)), closed });
  }
  function drawShapePreview() {
    const pts = drawing.pts.slice();
    if (drawing.hover) pts.push(drawing.hover);
    const k = 1 / view.s;
    ctx.save();
    ctx.strokeStyle = th.accent; ctx.lineWidth = 2 * k;
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    drawing.pts.forEach((p, i) => {
      ctx.fillStyle = i === 0 ? th.accent : '#fff';
      ctx.beginPath(); ctx.arc(p.x, p.y, (i === 0 ? 6 : 4.5) * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });
    ctx.restore();
  }

  // ---------- on-table controls ----------
  let editBar, trashEl, zoomLabel, zoomSlider, zoomInput, zoomText, zoomHide = 0, toolsEl;
  const ICONS = {
    rotL: '<path d="M4 9a8 8 0 1 1 1.5 7.5"/><path d="M4 4v5h5"/>',
    rotR: '<path d="M20 9a8 8 0 1 0-1.5 7.5"/><path d="M20 4v5h-5"/>',
    smaller: '<path d="M5 12h14"/>', bigger: '<path d="M12 5v14M5 12h14"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  };
  const svg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
  function iconBtn(key, titleKey, fn, cls) {
    const b = document.createElement('button');
    b.className = 'ibtn' + (cls ? ' ' + cls : '');
    b.innerHTML = svg(key); b.dataset.i18nTitle = titleKey;
    b.addEventListener('click', e => { e.stopPropagation(); fn(); });
    return b;
  }
  function buildOverlay() {
    editBar = document.createElement('div'); editBar.className = 'editbar';
    const ws = fn => () => { const o = selected(); if (o) fn(o); };
    editBar.append(
      iconBtn('rotL', 'act.rotateLeft', ws(o => rotateObj(o, 15)), 'rot-btn'),
      iconBtn('rotR', 'act.rotateRight', ws(o => rotateObj(o, -15)), 'rot-btn'),
      iconBtn('smaller', 'act.smaller', ws(o => resizeObj(o, 1 / 1.2)), 'size-btn'),
      iconBtn('bigger', 'act.bigger', ws(o => resizeObj(o, 1.2)), 'size-btn'),
      iconBtn('copy', 'act.duplicate', ws(duplicateObj)),
      iconBtn('trash', 'act.delete', ws(o => removeObj(o.id)), 'danger'));
    stage.appendChild(editBar);

    toolsEl = document.getElementById('stageTools');
    zoomLabel = document.createElement('button'); zoomLabel.className = 'zoom-label'; zoomLabel.dataset.i18nTitle = 'act.fit';
    zoomLabel.addEventListener('click', fitView);
    const ctr = () => V(view.cw / 2, view.ch / 2);
    const zg = document.createElement('div'); zg.className = 'tool-group';
    zg.append(iconBtn('smaller', 'act.zoomOut', () => { const c = ctr(); zoomAt(1 / 1.25, c.x, c.y); }), zoomLabel,
      iconBtn('bigger', 'act.zoomIn', () => { const c = ctr(); zoomAt(1.25, c.x, c.y); }), iconBtn('fit', 'act.fit', fitView));
    const eg = document.createElement('div'); eg.className = 'tool-group';
    eg.append(iconBtn('undo', 'act.undo', undo), iconBtn('share', 'act.share', () => NO.app.shareLink('ljud', { objs: objs(), open: state.open })), iconBtn('trash', 'act.deleteAll', () => clearAll(true), 'danger'));
    toolsEl.append(zg, eg);

    trashEl = document.createElement('div'); trashEl.className = 'trash-zone';
    trashEl.innerHTML = svg('trash') + '<span data-i18n="hint.trash"></span>';
    stage.appendChild(trashEl);

    zoomSlider = document.createElement('div'); zoomSlider.className = 'zoom-slider';
    zoomSlider.innerHTML = '<span class="zs-end">+</span><input type="range" min="0" max="1000" step="1"><span class="zs-end">−</span><span class="zs-text"></span>';
    zoomInput = zoomSlider.querySelector('input'); zoomText = zoomSlider.querySelector('.zs-text');
    zoomInput.addEventListener('input', () => {
      const s2 = minS() * Math.pow(maxS() / minS(), zoomInput.value / 1000);
      zoomAt(s2 / view.s, view.cw / 2, view.ch / 2);
    });
    zoomSlider.addEventListener('pointerenter', showZoomSlider);
    stage.appendChild(zoomSlider);
    NO.i18n.apply(stage);
  }
  function showZoomSlider() {
    if (!zoomSlider) return;
    zoomInput.value = Math.round(1000 * Math.log(view.s / minS()) / Math.log(maxS() / minS()));
    zoomText.textContent = Math.round(view.s / tableScale() * 100) + ' %';
    zoomSlider.classList.add('show');
    clearTimeout(zoomHide);
    zoomHide = setTimeout(() => {
      if (!zoomSlider.matches(':hover') && document.activeElement !== zoomInput) zoomSlider.classList.remove('show');
      else showZoomSlider();
    }, 1500);
  }
  function updateOverlay() {
    zoomLabel.textContent = Math.round(view.s / tableScale() * 100) + ' %';
    const o = selected();
    if (!o || drawing || pinch || (drag && drag.moved && drag.mode !== 'pan' && drag.mode !== 'none')) { editBar.classList.remove('show'); return; }
    editBar.querySelectorAll('.size-btn').forEach(b => { b.disabled = o.type === 'speaker' || o.type === 'mic'; });
    editBar.querySelectorAll('.rot-btn').forEach(b => { b.disabled = !ROTATES[o.type]; });
    const e = extent(o) * view.s, sx = view.ox + o.x * view.s, sy = view.oy + o.y * view.s;
    const bw = editBar.offsetWidth || 240, bh = editBar.offsetHeight || 44;
    let top = sy - e - bh - 16;
    if (top < 60) top = sy + e + 16;
    editBar.style.left = clamp(sx - bw / 2, 8, view.cw - bw - 8) + 'px';
    editBar.style.top = clamp(top, 56, view.ch - bh - 8) + 'px';
    editBar.classList.add('show');
  }
  function setActive(on) {
    active = on;
    if (toolsEl) toolsEl.style.display = on ? '' : 'none';
    if (!on) { [editBar, trashEl, zoomSlider, drawHintEl].forEach(x => x && x.classList.remove('show')); stopDraw(); if (listenId) setListen(null); }
    else { view.cw = 0; resize(); NO.app.tip(stage, 'tip.stb', 'no.tip.stb'); }
  }

  // ---------- toolbox ----------
  function icon(type) {
    const ico = {
      speaker: '<rect x="3" y="8" width="6" height="8" rx="1" fill="#5b6778"/><path d="M9 9l6-4v14l-6-4z" fill="#8a96a8"/><path d="M17.5 8.5a5 5 0 0 1 0 7M20 6a8.5 8.5 0 0 1 0 12" stroke="#6b8dff" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
      linespeaker: '<rect x="5" y="3" width="4" height="18" rx="1" fill="#5b6778"/><path d="M13 5v14M17 5v14M21 5v14" stroke="#6b8dff" stroke-width="1.6" stroke-linecap="round"/>',
      wall: '<rect x="10" y="3" width="4" height="18" fill="#cfd6df"/>',
      absorber: '<rect x="6" y="4" width="12" height="16" fill="rgba(214,170,110,.45)" stroke="#ebc38c"/><path d="M9 5v14M12 5v14M15 5v14" stroke="#ebc38c" stroke-width="0.8" stroke-dasharray="2 1.5"/>',
      dish: '<path d="M16 3c-10 4-10 14 0 18" stroke="#cfd6df" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M10 10.5l3 3M13 10.5l-3 3" stroke="#6b8dff" stroke-width="1.4"/>',
      ruler: '<rect x="2" y="8" width="20" height="8" rx="1" fill="#ffd23f"/><path d="M5 8v3M8 8v2M11 8v3M14 8v2M17 8v3M20 8v2" stroke="#3c2d00" stroke-width="1"/>',
      mic: '<circle cx="12" cy="9" r="4.5" fill="#e8ecf1" stroke="#6b8dff"/><path d="M12 13.5V20M8.5 20h7" stroke="#8d97a3" stroke-width="1.6" stroke-linecap="round"/>',
      shapewall: '<path d="M3 17L9 7L15 15L21 6" stroke="#cfd6df" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="3" cy="17" r="1.6" fill="#fff"/><circle cx="21" cy="6" r="1.6" fill="#fff"/>'
    };
    return `<svg viewBox="0 0 24 24">${ico[type]}</svg>`;
  }
  function renderToolbox() {
    const tb = document.getElementById('toolbox');
    tb.innerHTML = '';
    GROUPS.forEach(([key, types]) => {
      const h = document.createElement('h4'); h.textContent = t(key); tb.appendChild(h);
      const grid = document.createElement('div'); grid.className = 'tool-grid'; tb.appendChild(grid);
      types.forEach(type => {
        const b = document.createElement('button');
        b.className = 'tool';
        b.innerHTML = `<span class="ico">${icon(type)}</span><span></span>`;
        b.lastChild.textContent = t('sobj.' + type);
        if (type === 'shapewall') b.addEventListener('click', startDraw);
        else bindToolDrag(b, type);
        grid.appendChild(b);
      });
    });
  }
  function bindToolDrag(b, type) {
    b.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      const start = V(e.clientX, e.clientY);
      let ghost = null;
      const move = ev => {
        if (!ghost && len(sub(V(ev.clientX, ev.clientY), start)) > 6) {
          ghost = document.createElement('div'); ghost.className = 'drag-ghost';
          ghost.innerHTML = b.querySelector('.ico').innerHTML; document.body.appendChild(ghost);
        }
        if (ghost) { ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px'; }
      };
      const up = ev => {
        b.removeEventListener('pointermove', move); b.removeEventListener('pointerup', up);
        if (!ghost) { addObj(type); return; }
        ghost.remove();
        const r = canvas.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) { const q = toWorld(ev); addObj(type, q.x, q.y); }
      };
      b.addEventListener('pointermove', move); b.addEventListener('pointerup', up);
    });
    b.addEventListener('click', e => { if (e.detail === 0 || b._touch) addObj(type); b._touch = false; });
    b.addEventListener('pointerup', e => { if (e.pointerType === 'touch') b._touch = true; });
  }

  // ---------- panel ----------
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  let fields = [], micBars = [];
  // slider + typeable box. get/set work in "shown" units.
  function rangeField(labelKey, min, max, step, get, set, unit, log) {
    const f = el('div', 'field'), lab = el('label'), val = el('span', 'val');
    const num = el('input', 'num'); num.type = 'text'; num.inputMode = 'decimal'; num.autocomplete = 'off';
    num.addEventListener('focus', () => num.select());
    num.addEventListener('mouseup', e => e.preventDefault());
    val.append(num);
    if (unit) val.append(el('span', 'unit', unit));
    lab.append(el('span', null, t(labelKey)), val);
    const inp = el('input'); inp.type = 'range';
    const toS = v => (log ? 1000 * Math.log(v / min) / Math.log(max / min) : v);
    const fromS = s => (log ? min * Math.pow(max / min, s / 1000) : s);
    if (log) { inp.min = 0; inp.max = 1000; inp.step = 1; } else { inp.min = min; inp.max = max; inp.step = step; }
    const fmt = v => (step >= 1 ? String(Math.round(v)) : v.toFixed(1));
    const show = () => { const v = get(); inp.value = toS(v); if (document.activeElement !== num) num.value = fmt(v); };
    inp.addEventListener('input', () => { let v = fromS(+inp.value); if (step >= 1) v = Math.round(v); set(v); show(); syncPanel(); });
    inp.addEventListener('change', save);
    num.addEventListener('change', () => {
      const v = parseFloat(String(num.value).replace(',', '.'));
      if (!isNaN(v)) { set(labelKey === 'prop.angle' ? wrap(v) : clamp(v, min, max)); save(); }
      num.value = fmt(get()); show(); syncPanel();
    });
    num.addEventListener('keydown', e => { if (e.key === 'Enter') num.blur(); });
    f.append(lab, inp);
    f._sync = show; show();
    fields.push(f);
    return f;
  }
  function help(key) { return el('div', 'help', t(key)); }
  function infoBox(key) { const b = el('div', 'info-box'); b.append(el('strong', null, t('info.title')), document.createTextNode(t(key))); return b; }
  function syncPanel() { fields.forEach(f => f._sync && f._sync()); }

  function renderPanel() {
    if (!panel || !active) return;
    panel.innerHTML = '';
    fields = []; micBars = [];
    const o = selected();
    if (!o) {
      panel.append(el('h3', null, t('tab.ripple')));
      panel.append(infoBox('info.ripple'));
      const pre = el('div', 'field');
      pre.append(el('div', 'label', t('ripple.presets')));
      const row = el('div', 'row');
      Object.keys(PRESETS).forEach(k => { const b = el('button', 'btn small', t('preset.' + k)); b.addEventListener('click', () => loadPreset(k)); row.append(b); });
      pre.append(row);
      panel.append(pre);
      const edge = el('div', 'field');
      edge.append(el('div', 'label', t('stb.edges')));
      const seg = el('div', 'segmented');
      [['open', true], ['room', false]].forEach(([k, v]) => {
        const b = el('button', null, t('stb.edge.' + k));
        b.setAttribute('aria-pressed', String(state.open === v));
        b.addEventListener('click', () => { state.open = v; clearWaves(); save(); renderPanel(); });
        seg.append(b);
      });
      edge.append(seg);
      panel.append(edge, help('info.edges'));
      panel.append(rangeField('prop.temp', -20, 40, 1, () => (state.temp == null ? 20 : state.temp), v => { state.temp = v; }, '°C'));
      const sp = el('div', 'stats'); const st = el('div', 'stat'); st.append(el('div', 'k', t('label.speed')), el('div', 'v')); sp.append(st);
      const showC = () => { st.lastChild.textContent = Math.round(cAir()) + ' m/s'; };
      showC(); fields.push({ _sync: showC });
      panel.append(sp, help('info.temp'));
      const row2 = el('div', 'row');
      const pause = el('button', 'btn small', t(paused ? 'act.resume' : 'act.pause'));
      pause.addEventListener('click', () => { paused = !paused; renderPanel(); });
      const cw = el('button', 'btn small', t('act.clearWaves'));
      cw.addEventListener('click', clearWaves);
      row2.append(pause, cw);
      panel.append(row2);
      const tb = el('div', 'try-box'); tb.append(el('strong', null, t('try.title')));
      const ul = el('ul'); ['try.stb.1', 'try.stb.2', 'try.stb.3'].forEach(k => ul.append(el('li', null, t(k)))); tb.append(ul);
      panel.append(tb);
      panel.append(el('p', null, t('hint.stb')));
      return;
    }
    panel.append(el('h3', null, t('sobj.' + o.type)));
    panel.append(infoBox('sinfo.' + o.type));
    panel.append(rangeField('prop.posX', 0, TW, 1, () => o.x, v => { o.x = v; }, 'cm'));
    panel.append(rangeField('prop.posY', 0, TH, 1, () => o.y, v => { o.y = v; }, 'cm'));
    if (ROTATES[o.type]) panel.append(rangeField('prop.angle', 0, 359, 1, () => o.angle, v => { o.angle = wrap(v); }, '°'));
    if (isSource(o)) {
      panel.append(rangeField('prop.frequency', 100, 2500, 1, () => o.freq, v => { o.freq = v; }, 'Hz', true));
      panel.append(help('sinfo.freq'));
      const lam = el('div', 'stats');
      const st = el('div', 'stat'); st.append(el('div', 'k', t('label.wavelength')), el('div', 'v'));
      lam.append(st); panel.append(lam);
      const showLam = () => { st.lastChild.textContent = (cAir() / o.freq * 100).toFixed(1) + ' cm'; };
      showLam(); fields.push({ _sync: showLam });
      panel.append(rangeField('prop.amplitude', 0, 100, 1, () => Math.round(o.amp * 100), v => { o.amp = v / 100; }, '%'));
      const ph = el('div', 'field'); ph.append(el('div', 'label', t('prop.phase')));
      const seg = el('div', 'segmented');
      [[0, 'phase.same'], [180, 'phase.opposite']].forEach(([v, k]) => {
        const b = el('button', null, t(k)); b.setAttribute('aria-pressed', String(o.phase === v));
        b.addEventListener('click', () => { o.phase = v; save(); renderPanel(); }); seg.append(b);
      });
      ph.append(seg); panel.append(ph, help('sinfo.phase'));
      if (o.type === 'speaker') {
        panel.append(rangeField('prop.speed', 0, 500, 1, () => o.speed || 0, v => { o.speed = v; }, 'm/s'));
        panel.append(help('sinfo.speed'));
      }
      const chk = el('label', 'check'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = o.on;
      cb.addEventListener('change', () => { o.on = cb.checked; save(); });
      chk.append(cb, el('span', null, t('prop.on'))); panel.append(chk);
    }
    if (o.type === 'linespeaker') panel.append(rangeField('prop.length', 10, 200, 1, () => o.size, v => { o.size = v; }, 'cm'));
    if (o.type === 'ruler') panel.append(rangeField('prop.length', 5, TW, 1, () => o.size, v => { o.size = v; }, 'cm'));
    if (o.type === 'wall') {
      panel.append(rangeField('prop.length', 5, 200, 1, () => o.h, v => { o.h = v; }, 'cm'));
      panel.append(rangeField('prop.thickness', 3, 40, 1, () => o.w, v => { o.w = v; }, 'cm'));
    }
    if (o.type === 'absorber') {
      panel.append(rangeField('prop.width', 5, 200, 1, () => o.w, v => { o.w = v; }, 'cm'));
      panel.append(rangeField('prop.height', 5, 200, 1, () => o.h, v => { o.h = v; }, 'cm'));
    }
    if (o.type === 'dish') {
      panel.append(rangeField('prop.size', 20, 200, 1, () => o.size, v => { o.size = v; }, 'cm'));
      panel.append(rangeField('prop.focal', 8, 100, 1, () => o.focal, v => { o.focal = v; }, 'cm'));
    }
    if (o.type === 'mic') {
      const f = el('div', 'field'); f.append(el('div', 'label', t('label.level')));
      const bar = el('div', 'level-bar'); const fill = el('div', 'level-fill'); bar.append(fill);
      const txt = el('div', 'help', ''); txt.style.display = 'block';
      f.append(bar); panel.append(f, help('sinfo.level'));
      micBars.push({ o, fill });
      const lb = el('button', 'btn ' + (listenId === o.id ? 'primary' : ''), t(listenId === o.id ? 'act.stopListen' : 'act.listen'));
      lb.addEventListener('click', () => { setListen(listenId === o.id ? null : o.id); renderPanel(); });
      const lrow = el('div', 'row'); lrow.append(lb); panel.append(lrow, help('sinfo.listen'));
    }
    if (o.type === 'shapewall') panel.append(el('p', null, t('hint.shapeEdit')));
    const row = el('div', 'row');
    const dup = el('button', 'btn small', t('act.duplicate')); dup.addEventListener('click', () => duplicateObj(o));
    const del = el('button', 'btn small danger', t('act.delete')); del.addEventListener('click', () => removeObj(o.id));
    row.append(dup, del); panel.append(row);
    panel.append(el('p', null, t('hint.controls')));
  }

  // ---------- loop ----------
  function frame() {
    if (!active || !view.cw) return;
    raster();
    if (!paused) for (let k = 0; k < STEPS; k++) step();
    if (!paused && objs().some(o => o.speed > 0)) { syncPanel(); saveSoon(); }
    draw();
    updateListen();
    micBars.forEach(m => {
      // level compared with the loudest place on the table right now
      m.fill.style.width = Math.round(clamp(micLevel(m.o.id) / peak, 0, 1) * 100) + '%';
    });
  }

  // ---------- AI ----------
  const pub = o => {
    const out = { id: o.id, type: o.type, x: Math.round(o.x), y: Math.round(o.y), angle: Math.round(o.angle) };
    Object.keys(DEFAULTS[o.type]).forEach(k => { out[k] = o[k]; });
    if (o.type === 'mic') out.level_relative = +(micLevel(o.id) / peak).toFixed(2);
    return out;
  };
  const api = {
    describe() {
      return {
        table: '2D sound table, 400 x 200 cm, x right, y down, coordinates in cm',
        physics: `2D wave equation, speed of sound ${cAir().toFixed(1)} m/s at ${state.temp == null ? 20 : state.temp} °C, shown ${SLOWMO} times slower`,
        edges: state.open ? 'open (waves leave the table)' : 'closed room (edges reflect)',
        object_types: {
          speaker: 'point sound source; freq Hz 100-2500, amp 0-1, phase 0 or 180, on, speed m/s 0-500 (moves along its angle, bounces at edges: Doppler effect, faster than 343 m/s gives a Mach cone)',
          linespeaker: 'line of sound sources making straight (plane) waves; size cm, freq, amp, phase, on',
          wall: 'hard wall that reflects sound; w = thickness cm, h = length cm',
          absorber: 'soft foam that absorbs sound; w, h cm',
          dish: 'parabolic sound mirror that focuses sound at its focus; size cm, focal cm; opens towards its angle',
          mic: 'microphone that measures the sound level',
          ruler: 'measuring ruler; size = length in cm (does not affect sound)',
          shapewall: 'wall the student drew; pts relative to x,y'
        },
        objects: objs().map(pub), selected: selId, presets: Object.keys(PRESETS)
      };
    },
    tools: [
      { name: 'table_add', description: 'Add an object to the 2D sound table.', input_schema: { type: 'object', properties: { type: { type: 'string', enum: TYPES.filter(x => x !== 'shapewall') }, x: { type: 'number' }, y: { type: 'number' }, angle: { type: 'number' }, props: { type: 'object' } }, required: ['type', 'x', 'y'] } },
      { name: 'table_update', description: 'Change an object on the sound table.', input_schema: { type: 'object', properties: { id: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, angle: { type: 'number' }, props: { type: 'object' } }, required: ['id'] } },
      { name: 'table_remove', description: 'Remove an object from the sound table.', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
      { name: 'table_clear', description: 'Remove everything from the sound table.', input_schema: { type: 'object', properties: {} } },
      { name: 'table_preset', description: 'Load a ready-made experiment.', input_schema: { type: 'object', properties: { preset: { type: 'string', enum: Object.keys(PRESETS) } }, required: ['preset'] } },
      { name: 'table_edges', description: 'Open edges (waves leave) or a closed room (edges reflect).', input_schema: { type: 'object', properties: { open: { type: 'boolean' } }, required: ['open'] } }
    ],
    run(name, a) {
      const applyProps = (o, p) => Object.keys(p || {}).forEach(k => {
        if (!(k in DEFAULTS[o.type])) return;
        let v = p[k];
        if (k === 'freq') v = clamp(Number(v), 100, 2500);
        if (k === 'amp') v = clamp(Number(v), 0, 1);
        if (k === 'phase') v = Number(v) >= 90 ? 180 : 0;
        if (k === 'speed') v = clamp(Number(v), 0, 500);
        o[k] = v;
      });
      switch (name) {
        case 'table_add': {
          if (!DEFAULTS[a.type]) throw new Error('Unknown type');
          const o = addObj(a.type, Number(a.x), Number(a.y), a.angle || 0);
          applyProps(o, a.props); save(); renderPanel(); return 'Added ' + o.id;
        }
        case 'table_update': {
          const o = objs().find(x => x.id === a.id);
          if (!o) throw new Error('No object ' + a.id);
          if (a.x != null) o.x = Number(a.x);
          if (a.y != null) o.y = Number(a.y);
          if (a.angle != null) o.angle = wrap(Number(a.angle));
          applyProps(o, a.props); constrain(o); save(); renderPanel(); return 'Updated';
        }
        case 'table_remove': removeObj(a.id); return 'Removed';
        case 'table_clear': clearAll(false); return 'Cleared';
        case 'table_preset': loadPreset(a.preset); return 'Loaded ' + a.preset;
        case 'table_edges': state.open = !!a.open; clearWaves(); save(); renderPanel(); return 'Edges ' + (state.open ? 'open' : 'closed');
      }
      throw new Error('Unknown tool ' + name);
    }
  };

  NO.soundTable = {
    init(c, cx, st, pn) {
      canvas = c; ctx = cx; stage = st; panel = pn;
      load(); lastSaved = JSON.stringify(state);
      const shared = NO.app.readShared('ljud');
      if (shared && Array.isArray(shared.objs)) {
        state.objs = shared.objs.filter(o => DEFAULTS[o.type]).map(o => Object.assign(o, { id: 's' + nextId++ }));
        state.open = shared.open !== false;
        save();
        this._openShared = true;
      }
      readTheme(); buildOverlay(); renderToolbox(); bindCanvas();
      new ResizeObserver(() => { if (active) resize(); }).observe(stage);
      NO.app.onTheme(readTheme);
      NO.i18n.onChange(() => { renderToolbox(); NO.i18n.apply(stage); renderPanel(); });
    },
    setActive, frame, renderPanel, api,
    _sim: () => ({ peak, simT, micLevel, toneAmp, objs: objs(), u: (x, y) => u1[cellOf(x, y)], damp: (x, y) => damp[cellOf(x, y)], wall: (x, y) => wall[cellOf(x, y)], open: state.open }) // for tests
  };
})();
