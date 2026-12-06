// Ljuslabbet – a 2D ray-tracing optics sandbox.
//
// World: a 120 x 70 cm table (1 cm = 10 units). y grows downward.
// Angles are in degrees, counter-clockwise on screen, 0 = pointing right.
(function () {
  'use strict';
  const NO = window.NO;
  const t = (k, v) => NO.i18n.t(k, v);

  const W = 1200, H = 700, AXIS = 350, CM = 10;
  const MAX_DEPTH = 60, MIN_I = 0.015, MAX_RAYS = 5000;

  // ---------- vector helpers ----------
  const rad = d => d * Math.PI / 180;
  const deg = r => r * 180 / Math.PI;
  const V = (x, y) => ({ x, y });
  const add = (a, b) => V(a.x + b.x, a.y + b.y);
  const sub = (a, b) => V(a.x - b.x, a.y - b.y);
  const mul = (a, s) => V(a.x * s, a.y * s);
  const dot = (a, b) => a.x * b.x + a.y * b.y;
  const cross = (a, b) => a.x * b.y - a.y * b.x;
  const len = a => Math.hypot(a.x, a.y);
  const norm = a => { const l = len(a) || 1; return V(a.x / l, a.y / l); };
  const dirOf = a => V(Math.cos(rad(a)), -Math.sin(rad(a)));
  const perp = a => V(a.y, -a.x); // rotate +90° on screen
  const angOf = v => (deg(Math.atan2(-v.y, v.x)) + 360) % 360;
  const wrap = a => ((a % 360) + 360) % 360;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const reflect = (d, n) => sub(d, mul(n, 2 * dot(d, n)));

  // ---------- light & materials ----------
  const COLORS = { red: 650, green: 532, blue: 450, violet: 405, yellow: 580, white: null };
  const FILTER_BAND = { red: [590, 760], green: [490, 575], blue: [400, 495], yellow: [500, 760] };
  const FILTER_OUT = { red: 640, green: 532, blue: 455, yellow: 580 };
  const SPECTRUM = [410, 440, 470, 500, 530, 560, 590, 620, 650, 690];
  const MATERIALS = { glass: 1.5, acrylic: 1.49, water: 1.33, diamond: 2.42 };

  function wlRGB(l) {
    if (l == null) return [255, 255, 255];
    let r = 0, g = 0, b = 0;
    if (l < 440) { r = (440 - l) / 60; b = 1; }
    else if (l < 490) { g = (l - 440) / 50; b = 1; }
    else if (l < 510) { g = 1; b = (510 - l) / 20; }
    else if (l < 580) { r = (l - 510) / 70; g = 1; }
    else if (l < 645) { r = 1; g = (645 - l) / 65; }
    else r = 1;
    const f = l < 420 ? 0.3 + 0.7 * (l - 380) / 40 : l > 700 ? 0.3 + 0.7 * (780 - l) / 80 : 1;
    return [r, g, b].map(c => Math.round(255 * Math.pow(c * f, 0.8)));
  }

  // Refractive index with (slightly exaggerated) dispersion, Cauchy style.
  function nAt(o, wl) {
    if (wl == null) return o.n;
    const um = wl / 1000;
    return o.n + 0.012 * (1 / (um * um) - 1 / (0.589 * 0.589));
  }

  // ---------- objects ----------
  const DEFAULTS = {
    laser: { color: 'red' },
    lamp: { color: 'white', beam: 'parallel', rays: 7, spread: 40, size: 120 },
    mirror: { size: 160 },
    concave: { size: 180, focal: 150 },
    convex: { size: 180, focal: 150 },
    splitter: { size: 140 },
    block: { w: 180, h: 110, material: 'glass', n: 1.5 },
    prism: { size: 150, material: 'glass', n: 1.5 },
    semicircle: { size: 110, material: 'glass', n: 1.5 },
    lens: { size: 180, focal: 150 },
    dlens: { size: 180, focal: 150 },
    filter: { size: 130, color: 'red' },
    screen: { size: 240 }
  };
  const TYPES = Object.keys(DEFAULTS);
  const GROUPS = [
    ['toolbox.sources', ['laser', 'lamp']],
    ['toolbox.mirrors', ['mirror', 'concave', 'convex', 'splitter']],
    ['toolbox.glass', ['lens', 'dlens', 'block', 'prism', 'semicircle']],
    ['toolbox.other', ['filter', 'screen']]
  ];

  let nextId = 1;
  function make(type, x, y, angle, props) {
    const o = Object.assign(
      { id: 'o' + nextId++, type, x, y, angle: angle != null ? wrap(angle) : (type === 'concave' || type === 'convex' ? 180 : 0) },
      JSON.parse(JSON.stringify(DEFAULTS[type])),
      props || {}
    );
    return o;
  }

  function rectPts(c, u, v, lu, lv) {
    const a = mul(u, lu / 2), b = mul(v, lv / 2);
    return [add(add(c, a), b), add(sub(c, a), b), sub(sub(c, a), b), sub(add(c, a), b)];
  }
  function centroid(pts) {
    return mul(pts.reduce((s, p) => add(s, p), V(0, 0)), 1 / pts.length);
  }
  function segSurf(a, b, role, o) {
    return { k: 's', a, b, n: norm(perp(sub(b, a))), role, o };
  }
  function polySurfs(pts, role, o) {
    const c = centroid(pts);
    return pts.map((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const s = segSurf(p, q, role, o);
      if (dot(s.n, sub(mul(add(p, q), 0.5), c)) < 0) s.n = mul(s.n, -1); // outward
      return s;
    });
  }

  const SEG_ROLE = { mirror: 'mirror', splitter: 'splitter', filter: 'filter', screen: 'absorb', lens: 'lens', dlens: 'lens' };

  // Geometry of an object: optical surfaces plus shapes for drawing / picking.
  function geom(o) {
    const c = V(o.x, o.y), u = dirOf(o.angle), v = perp(u);
    switch (o.type) {
      case 'laser': {
        const body = rectPts(c, u, v, 70, 18);
        return { surfs: polySurfs(body, 'absorb', o), body };
      }
      case 'lamp': {
        let body;
        if (o.beam === 'parallel') body = rectPts(c, u, v, 30, o.size);
        else body = Array.from({ length: 8 }, (_, i) => add(c, mul(dirOf(o.angle + 22.5 + i * 45), 16)));
        return { surfs: polySurfs(body, 'absorb', o), body };
      }
      case 'mirror': case 'splitter': case 'filter': case 'screen': case 'lens': case 'dlens': {
        const a = add(c, mul(v, o.size / 2)), b = sub(c, mul(v, o.size / 2));
        return { surfs: [segSurf(a, b, SEG_ROLE[o.type], o)], line: [a, b] };
      }
      case 'concave': case 'convex': {
        const R = 2 * o.focal;
        const half = deg(Math.asin(Math.min(0.9, o.size / 2 / R)));
        const concave = o.type === 'concave';
        const cc = concave ? add(c, mul(u, R)) : sub(c, mul(u, R));
        const a0 = wrap(concave ? o.angle + 180 - half : o.angle - half);
        const arc = { k: 'a', c: cc, r: R, a0, span: 2 * half, role: 'mirror', o };
        return { surfs: [arc], arc };
      }
      case 'block': {
        const body = rectPts(c, u, v, o.w, o.h);
        return { surfs: polySurfs(body, 'glass', o), body };
      }
      case 'prism': {
        const R = o.size / Math.sqrt(3);
        const body = [90, 210, 330].map(a => add(c, mul(dirOf(o.angle + a), R)));
        return { surfs: polySurfs(body, 'glass', o), body };
      }
      case 'semicircle': {
        const r = o.size;
        const flat = segSurf(add(c, mul(u, r)), sub(c, mul(u, r)), 'glass', o);
        flat.n = mul(v, -1); // the arc bulges toward +v
        const arc = { k: 'a', c, r, a0: wrap(o.angle), span: 180, role: 'glass', o };
        const body = Array.from({ length: 33 }, (_, i) => add(c, mul(dirOf(o.angle + i * 180 / 32), r)));
        return { surfs: [flat, arc], body, arc };
      }
    }
    return { surfs: [] };
  }

  function extent(o) {
    switch (o.type) {
      case 'laser': return 38;
      case 'lamp': return o.beam === 'parallel' ? Math.max(20, o.size / 2) : 20;
      case 'block': return Math.hypot(o.w, o.h) / 2;
      case 'prism': return o.size / Math.sqrt(3);
      case 'semicircle': return o.size;
      default: return o.size / 2;
    }
  }

  // ---------- ray tracing ----------
  const BOUNDS = [
    [V(-5, -5), V(W + 5, -5)], [V(W + 5, -5), V(W + 5, H + 5)],
    [V(W + 5, H + 5), V(-5, H + 5)], [V(-5, H + 5), V(-5, -5)]
  ].map(([a, b]) => segSurf(a, b, 'bound', null));

  function hitSeg(o, d, s) {
    const e = sub(s.b, s.a);
    const den = cross(d, e);
    if (Math.abs(den) < 1e-12) return Infinity;
    const ao = sub(s.a, o);
    const tt = cross(ao, e) / den;
    const uu = cross(ao, d) / den;
    return tt > 1e-6 && uu >= 0 && uu <= 1 ? tt : Infinity;
  }
  function onArc(s, p) {
    return wrap(angOf(sub(p, s.c)) - s.a0) <= s.span + 1e-9;
  }
  function hitArc(o, d, s) {
    const f = sub(o, s.c);
    const b = dot(f, d);
    const disc = b * b - (dot(f, f) - s.r * s.r);
    if (disc < 0) return Infinity;
    const sq = Math.sqrt(disc);
    for (const tt of [-b - sq, -b + sq]) {
      if (tt > 1e-6 && onArc(s, add(o, mul(d, tt)))) return tt;
    }
    return Infinity;
  }

  function emit(o) {
    const u = dirOf(o.angle), v = perp(u), c = V(o.x, o.y), wl = COLORS[o.color];
    const rays = [];
    if (o.type === 'laser') rays.push({ o: add(c, mul(u, 35.5)), d: u, wl, I: 1 });
    else if (o.type === 'lamp') {
      const n = clamp(Math.round(o.rays), 1, 25);
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0 : i / (n - 1) - 0.5;
        if (o.beam === 'parallel') rays.push({ o: add(add(c, mul(u, 15.5)), mul(v, f * o.size * 0.82)), d: u, wl, I: 0.85 });
        else { const d = dirOf(o.angle + f * o.spread); rays.push({ o: add(c, mul(d, 17)), d, wl, I: 0.85 }); }
      }
    }
    return rays;
  }

  function trace(objs) {
    const surfs = [];
    objs.forEach(o => surfs.push(...geom(o).surfs));
    surfs.push(...BOUNDS);

    const queue = [];
    objs.forEach(o => { if (o.type === 'laser' || o.type === 'lamp') emit(o).forEach(r => queue.push(Object.assign(r, { depth: 0 }))); });

    const segs = [], hits = [], spots = [], hitCount = {};
    let head = 0;
    while (head < queue.length && head < MAX_RAYS) {
      const r = queue[head++];
      let best = null, bt = Infinity;
      for (const s of surfs) {
        const tt = s.k === 's' ? hitSeg(r.o, r.d, s) : hitArc(r.o, r.d, s);
        if (tt < bt) { bt = tt; best = s; }
      }
      if (!best) continue;
      const p = add(r.o, mul(r.d, bt));
      segs.push({ a: r.o, b: p, wl: r.wl, I: r.I });
      if (best.role === 'bound' || r.depth >= MAX_DEPTH) continue;
      if (best.o) hitCount[best.o.id] = (hitCount[best.o.id] || 0) + 1;

      const go = (d, I, wl = r.wl) => {
        if (I >= MIN_I) queue.push({ o: add(p, mul(norm(d), 0.02)), d: norm(d), wl, I, depth: r.depth + 1 });
      };
      const record = (N, dout, type, i, rr) => {
        if (hits.length < 400) hits.push({ o: best.o, p, N, din: r.d, dout: norm(dout), type, i, r: rr, I: r.I });
      };
      const N0 = best.k === 's' ? best.n : norm(sub(p, best.c));
      const face = dot(r.d, N0) < 0 ? N0 : mul(N0, -1);
      const inc = deg(Math.acos(clamp(Math.abs(dot(r.d, N0)), 0, 1)));

      switch (best.role) {
        case 'mirror': {
          const d2 = reflect(r.d, N0);
          go(d2, r.I * 0.95);
          record(face, d2, 'reflect', inc, inc);
          break;
        }
        case 'splitter': {
          const d2 = reflect(r.d, N0);
          go(d2, r.I * 0.5);
          go(r.d, r.I * 0.5);
          record(face, d2, 'reflect', inc, inc);
          break;
        }
        case 'absorb':
          if (best.o.type === 'screen') spots.push({ p, wl: r.wl, I: r.I });
          break;
        case 'filter': {
          const col = best.o.color;
          if (r.wl == null) go(r.d, r.I * 0.8, FILTER_OUT[col]);
          else if (r.wl >= FILTER_BAND[col][0] && r.wl <= FILTER_BAND[col][1]) go(r.d, r.I * 0.85);
          break;
        }
        case 'lens': {
          // Ideal thin lens: rays parallel to each other meet in the focal plane.
          const o = best.o;
          const f = o.type === 'lens' ? o.focal : -o.focal;
          let ax = N0;
          if (dot(ax, r.d) < 0) ax = mul(ax, -1);
          const P = add(V(o.x, o.y), mul(r.d, f / dot(r.d, ax)));
          let d2 = f > 0 ? sub(P, p) : sub(p, P);
          if (len(d2) < 1e-6) d2 = r.d;
          go(d2, r.I * 0.97);
          break;
        }
        case 'glass':
          refract(r, p, best.o, N0, go, record);
          break;
      }
    }
    return { segs, hits, spots, hitCount };
  }

  function refract(r, p, o, N0, go, record) {
    const entering = dot(r.d, N0) < 0;
    const N = entering ? N0 : mul(N0, -1);
    const cosi = clamp(-dot(r.d, N), 0, 1);
    const iDeg = deg(Math.acos(cosi));
    const refl = reflect(r.d, N);
    const snell = n => {
      const n1 = entering ? 1 : n, n2 = entering ? n : 1, eta = n1 / n2;
      const k = 1 - eta * eta * (1 - cosi * cosi);
      if (k < 0) return null;
      const cost = Math.sqrt(k);
      const r0 = ((n1 - n2) / (n1 + n2)) ** 2;
      const c = n1 <= n2 ? cosi : cost;
      return { d: add(mul(r.d, eta), mul(N, eta * cosi - cost)), cost, R: r0 + (1 - r0) * Math.pow(1 - c, 5) };
    };

    const base = snell(o.n);
    if (!base) { // total internal reflection
      go(refl, r.I * 0.98);
      record(N, refl, 'tir', iDeg, iDeg);
      return;
    }
    if (r.I * base.R > 0.03) go(refl, r.I * base.R);

    // White light splits into its colours (dispersion).
    const wls = r.wl == null ? SPECTRUM : [r.wl];
    const each = r.wl == null ? r.I * 0.28 : r.I;
    wls.forEach((wl, idx) => {
      const s = wl == null ? base : snell(nAt(o, wl));
      if (!s) { go(refl, each * (1 - base.R), wl); return; }
      go(s.d, each * (1 - base.R), wl);
      if (idx === 0) record(N, s.d, 'refract', iDeg, deg(Math.acos(s.cost)));
    });
  }

  // ---------- state ----------
  const store = NO.app.store;
  let state = { mode: 'bench', bench: [], free: [], showAngles: true };
  let selId = null;
  let lastTrace = null;

  function defaultScene(mode) {
    if (mode === 'bench') {
      return [
        make('lamp', 90, AXIS, 0, { beam: 'parallel', rays: 7, size: 120 }),
        make('lens', 450, AXIS, 0, { focal: 150 }),
        make('screen', 780, AXIS, 0)
      ];
    }
    return [
      make('laser', 100, 150, 0, { color: 'red' }),
      make('mirror', 330, 150, 225),
      make('screen', 330, 420, 90, { size: 200 }),
      make('laser', 100, 590, 18, { color: 'white' }),
      make('prism', 520, 470, 0),
      make('screen', 960, 610, 160, { size: 220 })
    ];
  }

  function load() {
    try {
      const s = JSON.parse(store.get('no.light.v1'));
      if (s && Array.isArray(s.bench) && Array.isArray(s.free)) {
        state = Object.assign(state, s);
        [...state.bench, ...state.free].forEach(o => {
          const n = parseInt(String(o.id).slice(1), 10);
          if (n >= nextId) nextId = n + 1;
        });
        return;
      }
    } catch (e) { /* fall through */ }
    state.bench = defaultScene('bench');
    state.free = defaultScene('free');
  }
  function save() { store.set('no.light.v1', JSON.stringify(state)); }

  const objs = () => state[state.mode];
  const bench = () => state.mode === 'bench';
  const selected = () => objs().find(o => o.id === selId) || null;

  // ---------- canvas ----------
  let canvas, ctx, stage, panel;
  const view = { s: 1, ox: 0, oy: 0, dpr: 1, cw: 0, ch: 0 };
  let th = {};
  let raf = 0;

  function readTheme() {
    const css = NO.app.css;
    th = {
      table: css('--table'), outside: css('--table-outside'), grid: css('--table-grid'), gridMajor: css('--table-grid-major'),
      ink: css('--table-ink'), accent: css('--accent'), dark: css('--table-kind') !== 'light'
    };
  }

  function resize() {
    const r = stage.getBoundingClientRect();
    view.dpr = window.devicePixelRatio || 1;
    view.cw = r.width; view.ch = r.height;
    canvas.width = Math.round(r.width * view.dpr);
    canvas.height = Math.round(r.height * view.dpr);
    const pad = 16, top = 56;
    view.s = Math.min((r.width - 2 * pad) / W, (r.height - top - pad) / H);
    view.ox = (r.width - W * view.s) / 2;
    view.oy = top + (r.height - top - pad - H * view.s) / 2;
    draw();
  }

  const requestDraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };

  function toWorld(e) {
    const r = canvas.getBoundingClientRect();
    return V((e.clientX - r.left - view.ox) / view.s, (e.clientY - r.top - view.oy) / view.s);
  }

  function rgba(rgb, a) { return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`; }

  function beamRGB(wl) {
    if (th.dark) return wlRGB(wl);
    if (wl == null) return [95, 100, 112];
    const c = wlRGB(wl);
    return wl > 540 && wl < 600 ? c.map(x => Math.round(x * 0.78)) : c; // keep yellow readable on white
  }

  function draw() {
    if (!ctx) return;
    const { dpr, s, ox, oy } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = th.outside;
    ctx.fillRect(0, 0, view.cw, view.ch);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);

    // table
    ctx.save();
    roundRect(0, 0, W, H, 14);
    ctx.fillStyle = th.table;
    ctx.fill();
    ctx.clip();
    drawGrid();
    if (bench()) drawBench();

    lastTrace = trace(objs());
    drawBeams(lastTrace.segs);
    drawSpots(lastTrace.spots);
    objs().forEach(drawObject);
    if (bench()) drawFocalMarks();
    const sel = selected();
    if (sel && state.showAngles) drawAngles(lastTrace.hits.filter(h => h.o === sel && h.I > 0.2).slice(0, 6));
    if (sel) drawSelection(sel);
    ctx.restore();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawGrid() {
    ctx.lineWidth = 1 / view.s;
    for (let x = 0; x <= W; x += 50) {
      ctx.strokeStyle = x % 100 === 0 ? th.gridMajor : th.grid;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y <= H; y += 50) {
      ctx.strokeStyle = y % 100 === 0 ? th.gridMajor : th.grid;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
  }

  function drawBench() {
    // optical axis
    ctx.save();
    ctx.strokeStyle = th.ink;
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, AXIS); ctx.lineTo(W, AXIS); ctx.stroke();
    ctx.restore();
    // ruler
    const y0 = H - 46;
    ctx.save();
    ctx.fillStyle = th.dark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.035)';
    ctx.fillRect(0, y0, W, 46);
    ctx.strokeStyle = th.ink;
    ctx.fillStyle = th.ink;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1;
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let cm = 0; cm <= W / CM; cm++) {
      const x = cm * CM;
      const h = cm % 10 === 0 ? 14 : cm % 5 === 0 ? 9 : 5;
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 + h); ctx.stroke();
      if (cm % 10 === 0 && cm > 0 && cm < W / CM) ctx.fillText(String(cm), x, y0 + 32);
    }
    ctx.textAlign = 'start';
    ctx.fillText('cm', 8, y0 + 32);
    ctx.restore();
  }

  function drawFocalMarks() {
    ctx.save();
    ctx.fillStyle = th.accent;
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    objs().forEach(o => {
      let pts = [];
      if (o.type === 'lens' || o.type === 'dlens') {
        const u = dirOf(o.angle);
        pts = [add(V(o.x, o.y), mul(u, o.focal)), sub(V(o.x, o.y), mul(u, o.focal))];
      } else if (o.type === 'concave' || o.type === 'convex') {
        const u = dirOf(o.angle);
        pts = [o.type === 'concave' ? add(V(o.x, o.y), mul(u, o.focal)) : sub(V(o.x, o.y), mul(u, o.focal))];
      }
      pts.forEach(p => {
        ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillText('F', p.x, p.y - 10);
      });
    });
    ctx.restore();
  }

  function drawBeams(segs) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = th.dark ? 'lighter' : 'source-over';
    for (const sg of segs) {
      const a = Math.min(1, Math.sqrt(sg.I));
      const c = beamRGB(sg.wl);
      if (th.dark) {
        ctx.strokeStyle = rgba(c, 0.13 * a);
        ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(sg.a.x, sg.a.y); ctx.lineTo(sg.b.x, sg.b.y); ctx.stroke();
        ctx.strokeStyle = rgba(c, 0.95 * a);
        ctx.lineWidth = 1.8;
      } else {
        ctx.strokeStyle = rgba(c, 0.9 * a);
        ctx.lineWidth = 2.2;
      }
      ctx.beginPath(); ctx.moveTo(sg.a.x, sg.a.y); ctx.lineTo(sg.b.x, sg.b.y); ctx.stroke();
    }
    ctx.restore();
  }

  function drawSpots(spots) {
    ctx.save();
    ctx.globalCompositeOperation = th.dark ? 'lighter' : 'source-over';
    spots.forEach(sp => {
      const c = beamRGB(sp.wl);
      const g = ctx.createRadialGradient(sp.p.x, sp.p.y, 0, sp.p.x, sp.p.y, 12);
      g.addColorStop(0, rgba(c, 0.8 * Math.min(1, sp.I + 0.2)));
      g.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sp.p.x, sp.p.y, 12, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
  }

  const GLASS = () => th.dark
    ? { fill: 'rgba(140,200,255,0.14)', stroke: 'rgba(165,212,255,0.8)' }
    : { fill: 'rgba(70,140,230,0.10)', stroke: 'rgba(50,110,200,0.75)' };
  const SILVER = () => (th.dark ? '#d5dde7' : '#6f7a88');
  const BODY = () => (th.dark ? { fill: '#3a4452', stroke: '#5b6778' } : { fill: '#4a5361', stroke: '#2f3640' });

  function polyPath(pts) {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }

  function drawObject(o) {
    const g = geom(o);
    const c = V(o.x, o.y), u = dirOf(o.angle), v = perp(u);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    switch (o.type) {
      case 'laser': case 'lamp': {
        const b = BODY();
        polyPath(g.body);
        ctx.fillStyle = b.fill; ctx.fill();
        ctx.strokeStyle = b.stroke; ctx.lineWidth = 1.5; ctx.stroke();
        const col = rgba(wlRGB(COLORS[o.color]), 1);
        if (o.type === 'laser') {
          const tip = add(c, mul(u, 30));
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.arc(tip.x, tip.y, 4, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.25)';
          ctx.beginPath(); ctx.moveTo(sub(c, mul(u, 28)).x, sub(c, mul(u, 28)).y); ctx.lineTo(add(c, mul(u, 18)).x, add(c, mul(u, 18)).y); ctx.stroke();
        } else if (o.beam === 'parallel') {
          const a = add(add(c, mul(u, 14)), mul(v, o.size / 2 - 4)), bb = sub(add(c, mul(u, 14)), mul(v, o.size / 2 - 4));
          ctx.strokeStyle = col; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(bb.x, bb.y); ctx.stroke();
        } else {
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.arc(c.x, c.y, 7, 0, Math.PI * 2); ctx.fill();
        }
        break;
      }
      case 'mirror': {
        const [a, b] = g.line;
        ctx.strokeStyle = SILVER(); ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        break;
      }
      case 'splitter': {
        const [a, b] = g.line;
        ctx.strokeStyle = th.dark ? 'rgba(150,210,255,0.9)' : 'rgba(40,120,200,0.9)';
        ctx.lineWidth = 3; ctx.setLineDash([8, 5]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        break;
      }
      case 'filter': {
        const [a, b] = g.line;
        ctx.strokeStyle = rgba(wlRGB(FILTER_OUT[o.color]), 0.6); ctx.lineWidth = 9; ctx.lineCap = 'butt';
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        break;
      }
      case 'screen': {
        const [a, b] = g.line;
        ctx.strokeStyle = th.dark ? '#e9edf2' : '#8d97a3'; ctx.lineWidth = 8; ctx.lineCap = 'butt';
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        break;
      }
      case 'lens': case 'dlens': {
        const [a, b] = g.line, gl = GLASS();
        ctx.beginPath();
        if (o.type === 'lens') {
          const bulge = 22;
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(c.x + u.x * bulge, c.y + u.y * bulge, b.x, b.y);
          ctx.quadraticCurveTo(c.x - u.x * bulge, c.y - u.y * bulge, a.x, a.y);
        } else {
          const e = 12, m = 1;
          const a1 = add(a, mul(u, e)), b1 = add(b, mul(u, e)), a2 = sub(a, mul(u, e)), b2 = sub(b, mul(u, e));
          ctx.moveTo(a1.x, a1.y);
          ctx.quadraticCurveTo(c.x + u.x * m - u.x * 10, c.y + u.y * m - u.y * 10, b1.x, b1.y);
          ctx.lineTo(b2.x, b2.y);
          ctx.quadraticCurveTo(c.x - u.x * m + u.x * 10, c.y - u.y * m + u.y * 10, a2.x, a2.y);
          ctx.closePath();
        }
        ctx.fillStyle = gl.fill; ctx.fill();
        ctx.strokeStyle = gl.stroke; ctx.lineWidth = 1.5; ctx.stroke();
        break;
      }
      case 'concave': case 'convex': {
        const A = g.arc;
        ctx.strokeStyle = SILVER(); ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(A.c.x, A.c.y, A.r, -rad(A.a0), -rad(A.a0 + A.span), true); ctx.stroke();
        break;
      }
      case 'block': case 'prism': case 'semicircle': {
        const gl = GLASS();
        polyPath(g.body);
        ctx.fillStyle = gl.fill; ctx.fill();
        ctx.strokeStyle = gl.stroke; ctx.lineWidth = 1.5; ctx.stroke();
        break;
      }
    }
    ctx.restore();
  }

  function handlePos(o) { return add(V(o.x, o.y), mul(dirOf(o.angle), extent(o) + 30)); }

  function drawSelection(o) {
    const c = V(o.x, o.y), h = handlePos(o);
    ctx.save();
    ctx.strokeStyle = th.accent;
    ctx.fillStyle = th.accent;
    ctx.lineWidth = 1.5 / view.s;
    ctx.setLineDash([6, 5]);
    ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.arc(c.x, c.y, extent(o) + 10, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(h.x, h.y); ctx.stroke();
    ctx.beginPath(); ctx.arc(h.x, h.y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(h.x, h.y, 4, -2.4, 1.6); ctx.stroke();
    ctx.restore();
  }

  function arcBetween(p, v1, v2, r) {
    const a1 = Math.atan2(v1.y, v1.x);
    let d = Math.atan2(v2.y, v2.x) - a1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, a1, a1 + d, d < 0); ctx.stroke();
  }

  function label(text, p) {
    const fs = Math.max(14, 12 / view.s); // at least 12 screen pixels
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    const w = ctx.measureText(text).width + fs * 0.7;
    ctx.fillStyle = th.dark ? 'rgba(16,21,28,0.85)' : 'rgba(255,255,255,0.9)';
    roundRect(p.x - w / 2, p.y - fs * 0.75, w, fs * 1.5, fs * 0.4);
    ctx.fill();
    ctx.fillStyle = th.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, p.x, p.y + 1);
  }

  function drawAngles(hits) {
    ctx.save();
    hits.forEach(h => {
      const N = h.N, back = mul(h.din, -1);
      ctx.strokeStyle = th.ink;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([6, 5]);
      const n1 = add(h.p, mul(N, 70)), n2 = sub(h.p, mul(N, 70));
      ctx.beginPath(); ctx.moveTo(n1.x, n1.y); ctx.lineTo(n2.x, n2.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = th.accent;
      arcBetween(h.p, N, back, 30);
      const outN = h.type === 'refract' ? mul(N, -1) : N;
      arcBetween(h.p, outN, h.dout, 38);
      const k = Math.max(1, 0.45 / view.s);
      label(`${t('sym.inc')} = ${Math.round(h.i)}°`, add(h.p, mul(norm(add(N, back)), 62 * k)));
      const sym = h.type === 'refract' ? t('sym.refr') : t('sym.refl');
      label(`${sym} = ${Math.round(h.r)}°`, add(h.p, mul(norm(add(outN, h.dout)), 72 * k)));
      if (h.type === 'tir') label(t('label.tir'), add(h.p, mul(outN, -40 * k)));
    });
    ctx.restore();
  }

  // ---------- picking ----------
  function distSeg(p, a, b) {
    const ab = sub(b, a);
    const tt = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1), 0, 1);
    return len(sub(p, add(a, mul(ab, tt))));
  }
  function inPoly(p, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }
  function pick(q) {
    const tol = 12 / view.s + 4;
    const list = objs();
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i], g = geom(o);
      if (g.body && inPoly(q, g.body)) return o;
      if (g.line && distSeg(q, g.line[0], g.line[1]) < tol) return o;
      if (o.type === 'concave' || o.type === 'convex') {
        const A = g.arc;
        if (Math.abs(len(sub(q, A.c)) - A.r) < tol && onArc(A, q)) return o;
      }
      if (len(sub(q, V(o.x, o.y))) < tol) return o;
    }
    return null;
  }

  // ---------- interaction ----------
  let drag = null;

  function select(id) {
    if (selId === id) return;
    selId = id;
    renderPanel();
  }

  function constrain(o) {
    o.x = clamp(o.x, 0, W);
    o.y = bench() ? AXIS : clamp(o.y, 0, H);
  }

  function bindCanvas() {
    canvas.addEventListener('pointerdown', e => {
      const q = toWorld(e);
      const sel = selected();
      if (sel && len(sub(q, handlePos(sel))) < 16 / view.s + 6) {
        drag = { mode: 'rotate', o: sel };
      } else {
        const o = pick(q);
        select(o ? o.id : null);
        drag = o ? { mode: 'move', o, dx: o.x - q.x, dy: o.y - q.y } : null;
      }
      if (drag) canvas.setPointerCapture(e.pointerId);
      requestDraw();
    });
    canvas.addEventListener('pointermove', e => {
      const q = toWorld(e);
      if (!drag) {
        const sel = selected();
        const overHandle = sel && len(sub(q, handlePos(sel))) < 16 / view.s + 6;
        canvas.style.cursor = overHandle ? 'alias' : pick(q) ? 'grab' : 'default';
        return;
      }
      const o = drag.o;
      if (drag.mode === 'move') {
        o.x = q.x + drag.dx;
        o.y = q.y + drag.dy;
        constrain(o);
        canvas.style.cursor = 'grabbing';
      } else {
        let a = angOf(sub(q, V(o.x, o.y)));
        o.angle = wrap(e.shiftKey ? Math.round(a / 15) * 15 : Math.round(a));
      }
      syncPanel();
      requestDraw();
    });
    const end = () => { if (drag) { drag = null; save(); } };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', e => {
      const o = selected();
      if (!o) return;
      e.preventDefault();
      o.angle = wrap(o.angle + (e.deltaY > 0 ? -1 : 1) * (e.shiftKey ? 1 : 5));
      syncPanel();
      requestDraw();
      clearTimeout(bindCanvas.saveT);
      bindCanvas.saveT = setTimeout(save, 300);
    }, { passive: false });

    window.addEventListener('keydown', e => {
      if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
      const o = selected();
      if (!o) return;
      const step = e.shiftKey ? 10 : 1;
      let used = true;
      switch (e.key) {
        case 'Delete': case 'Backspace': removeObj(o.id); break;
        case 'ArrowLeft': o.x -= step; break;
        case 'ArrowRight': o.x += step; break;
        case 'ArrowUp': o.y -= step; break;
        case 'ArrowDown': o.y += step; break;
        case 'q': case 'Q': o.angle = wrap(o.angle + step); break;
        case 'e': case 'E': o.angle = wrap(o.angle - step); break;
        case 'Escape': select(null); break;
        default: used = false;
      }
      if (!used) return;
      e.preventDefault();
      if (selected()) { constrain(o); syncPanel(); }
      save();
      requestDraw();
    });
  }

  function freeSpot() {
    if (bench()) {
      const xs = objs().map(o => o.x);
      for (let x = 300; x < W - 50; x += 60) if (xs.every(v => Math.abs(v - x) > 50)) return V(x, AXIS);
      return V(W / 2, AXIS);
    }
    const n = objs().length;
    return V(W / 2 + ((n * 37) % 160) - 80, H / 2 + ((n * 53) % 140) - 70);
  }

  function addObj(type, x, y, angle, props) {
    const p = x == null ? freeSpot() : V(x, y);
    const o = make(type, p.x, p.y, angle, props);
    constrain(o);
    objs().push(o);
    selId = o.id;
    save();
    renderPanel();
    requestDraw();
    return o;
  }
  function removeObj(id) {
    state[state.mode] = objs().filter(o => o.id !== id);
    if (selId === id) selId = null;
    save();
    renderPanel();
    requestDraw();
  }
  function setMode(mode) {
    state.mode = mode === 'free' ? 'free' : 'bench';
    selId = null;
    document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
    save();
    renderPanel();
    requestDraw();
  }

  // ---------- toolbox ----------
  function icon(type) {
    const s = 'stroke-linecap="round" stroke-linejoin="round" fill="none"';
    const glass = 'fill="rgba(140,200,255,.18)" stroke="#a5d4ff" stroke-width="1.4"';
    const silver = `stroke="#d5dde7" stroke-width="2.6" ${s}`;
    const ico = {
      laser: `<rect x="3" y="9" width="11" height="6" rx="1.5" fill="#5b6778"/><path d="M14 12h7" stroke="#ff4d5e" stroke-width="2" ${s}/>`,
      lamp: `<circle cx="7" cy="12" r="3.5" fill="#ffd23f"/><path d="M12 12h9M11.5 8l9-3M11.5 16l9 3" stroke="#ffe58a" stroke-width="1.4" ${s}/>`,
      mirror: `<path d="M6 19L18 5" ${silver}/>`,
      concave: `<path d="M9 4c5 4 5 12 0 16" ${silver}/>`,
      convex: `<path d="M15 4c-5 4-5 12 0 16" ${silver}/>`,
      splitter: `<path d="M6 19L18 5" stroke="#96d2ff" stroke-width="2" stroke-dasharray="3 2.5" ${s}/>`,
      lens: `<path d="M12 3c4 4 4 14 0 18c-4-4-4-14 0-18z" ${glass}/>`,
      dlens: `<path d="M8 3h8c-3 5-3 13 0 18H8c3-5 3-13 0-18z" ${glass}/>`,
      block: `<rect x="4" y="7" width="16" height="10" rx="1" ${glass}/>`,
      prism: `<path d="M12 4l8 15H4z" ${glass}/>`,
      semicircle: `<path d="M3 15h18a9 9 0 0 1-18 0z" transform="rotate(180 12 15) translate(0 -3)" ${glass}/>`,
      filter: `<rect x="10" y="3" width="4" height="18" rx="1" fill="rgba(255,77,94,.7)"/>`,
      screen: `<rect x="10" y="3" width="4" height="18" rx="1" fill="#e9edf2"/>`
    };
    return `<svg viewBox="0 0 24 24">${ico[type]}</svg>`;
  }

  function renderToolbox() {
    const tb = document.getElementById('toolbox');
    tb.innerHTML = '';
    GROUPS.forEach(([key, types]) => {
      const h = document.createElement('h4');
      h.textContent = t(key);
      tb.appendChild(h);
      types.forEach(type => {
        const b = document.createElement('button');
        b.className = 'tool';
        b.innerHTML = `<span class="ico">${icon(type)}</span><span></span>`;
        b.lastChild.textContent = t('obj.' + type);
        b.addEventListener('click', () => addObj(type));
        tb.appendChild(b);
      });
    });
  }

  // ---------- properties panel ----------
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function rangeField(o, key, labelKey, min, max, step, toShow, fromShow, unit) {
    const f = el('div', 'field');
    const lab = el('label');
    const name = el('span', null, t(labelKey));
    const val = el('span', 'val');
    lab.append(name, val);
    const inp = el('input');
    inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step;
    inp.dataset.key = key;
    const show = () => {
      const v = toShow(o[key]);
      inp.value = v;
      val.textContent = (Number.isInteger(step) ? Math.round(v) : v.toFixed(2)) + (unit || '');
    };
    inp.addEventListener('input', () => {
      o[key] = fromShow(parseFloat(inp.value));
      if (key === 'n') o.material = 'custom';
      constrain(o);
      show();
      syncPanel();
      requestDraw();
    });
    inp.addEventListener('change', save);
    f.append(lab, inp);
    f._sync = show;
    show();
    return f;
  }

  function selectField(o, key, labelKey, options, after) {
    const f = el('div', 'field');
    const lab = el('label', null);
    lab.append(el('span', null, t(labelKey)));
    const sel = el('select');
    options.forEach(([v, k]) => { const op = el('option', null, t(k)); op.value = v; sel.appendChild(op); });
    sel.value = o[key];
    sel.addEventListener('change', () => {
      o[key] = sel.value;
      if (after) after(sel.value);
      save();
      renderPanel();
      requestDraw();
    });
    f.append(lab, sel);
    f._sync = () => { sel.value = o[key]; };
    return f;
  }

  function swatchField(o, labelKey, colors) {
    const f = el('div', 'field');
    f.append(el('div', 'label', t(labelKey)));
    const row = el('div', 'swatches');
    colors.forEach(name => {
      const b = el('button', 'swatch');
      const wl = name === 'white' ? null : (o.type === 'filter' ? FILTER_OUT[name] : COLORS[name]);
      b.style.background = name === 'white' ? 'linear-gradient(135deg,#ff4d5e,#ffd23f,#3ddc84,#4ea8ff,#9b6cff)' : rgba(wlRGB(wl), 1);
      b.title = t('color.' + name);
      b.setAttribute('aria-label', b.title);
      b.setAttribute('aria-pressed', String(o.color === name));
      b.addEventListener('click', () => { o.color = name; save(); renderPanel(); requestDraw(); });
      row.appendChild(b);
    });
    f.append(row);
    return f;
  }

  const cmShow = v => v / CM, cmSet = v => v * CM;

  // Details box that hides the less important settings.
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

  function renderPanel() {
    panel.innerHTML = '';
    panel._fields = [];
    const o = selected();
    if (!o) {
      panel.append(el('h3', null, t(bench() ? 'mode.bench' : 'mode.free')));
      const info = el('div', 'info-box');
      info.append(el('strong', null, t('info.title')), document.createTextNode(t(bench() ? 'info.scene.bench' : 'info.scene.free')));
      panel.append(info);
      panel.append(tryList(bench() ? ['try.bench.1', 'try.bench.2', 'try.bench.3'] : ['try.free.1', 'try.free.2', 'try.free.3']));
      panel.append(el('p', null, t('hint.select')));
      const chk = el('label', 'check');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = state.showAngles;
      cb.addEventListener('change', () => { state.showAngles = cb.checked; save(); requestDraw(); });
      chk.append(cb, el('span', null, t('opt.angles')));
      panel.append(chk);
      const row = el('div', 'row');
      const clear = el('button', 'btn small', t('act.clear'));
      clear.addEventListener('click', () => { state[state.mode] = []; selId = null; save(); renderPanel(); requestDraw(); });
      const reset = el('button', 'btn small', t('act.reset'));
      reset.addEventListener('click', () => { state[state.mode] = defaultScene(state.mode); selId = null; save(); renderPanel(); requestDraw(); });
      row.append(clear, reset);
      panel.append(row);
      return;
    }

    panel.append(el('h3', null, t('obj.' + o.type)));
    const info = el('div', 'info-box');
    info.append(el('strong', null, t('info.title')), document.createTextNode(t('info.' + o.type)));
    if (state.showAngles && /mirror|concave|convex|splitter|block|prism|semicircle/.test(o.type)) {
      info.append(el('br'), el('small', null, t('legend.angles')));
    }
    panel.append(info);

    // The few settings everyone needs come first; the rest hide under "More settings".
    const basic = [], more = [];
    if (bench()) basic.push(rangeField(o, 'x', 'prop.position', 0, W / CM, 0.5, cmShow, cmSet, ' cm'));
    basic.push(rangeField(o, 'angle', 'prop.angle', 0, 359, 1, v => v, v => v, '°'));

    switch (o.type) {
      case 'laser':
        basic.push(swatchField(o, 'prop.color', ['red', 'yellow', 'green', 'blue', 'violet', 'white']));
        break;
      case 'lamp':
        basic.push(swatchField(o, 'prop.color', ['white', 'red', 'yellow', 'green', 'blue', 'violet']));
        basic.push(selectField(o, 'beam', 'prop.beam', [['parallel', 'beam.parallel'], ['point', 'beam.point']]));
        more.push(rangeField(o, 'rays', 'prop.rays', 1, 15, 1, v => v, v => v, ''));
        if (o.beam === 'point') more.push(rangeField(o, 'spread', 'prop.spread', 5, 120, 1, v => v, v => v, '°'));
        else more.push(rangeField(o, 'size', 'prop.size', 4, 30, 1, cmShow, cmSet, ' cm'));
        break;
      case 'filter':
        basic.push(swatchField(o, 'prop.color', ['red', 'yellow', 'green', 'blue']));
        more.push(rangeField(o, 'size', 'prop.size', 4, 30, 1, cmShow, cmSet, ' cm'));
        break;
      case 'concave': case 'convex': case 'lens': case 'dlens':
        basic.push(rangeField(o, 'focal', 'prop.focal', 5, 40, 0.5, cmShow, cmSet, ' cm'));
        more.push(rangeField(o, 'size', 'prop.size', 4, 30, 1, cmShow, cmSet, ' cm'));
        break;
      case 'block':
        more.push(rangeField(o, 'w', 'prop.width', 4, 40, 1, cmShow, cmSet, ' cm'));
        more.push(rangeField(o, 'h', 'prop.height', 4, 40, 1, cmShow, cmSet, ' cm'));
        break;
      case 'prism':
        more.push(rangeField(o, 'size', 'prop.size', 6, 30, 1, cmShow, cmSet, ' cm'));
        break;
      case 'semicircle':
        more.push(rangeField(o, 'size', 'prop.size', 4, 20, 1, cmShow, cmSet, ' cm'));
        break;
      default:
        more.push(rangeField(o, 'size', 'prop.size', 4, 30, 1, cmShow, cmSet, ' cm'));
    }
    if ('n' in o) {
      basic.push(selectField(o, 'material', 'prop.material',
        [['glass', 'mat.glass'], ['acrylic', 'mat.acrylic'], ['water', 'mat.water'], ['diamond', 'mat.diamond'], ['custom', 'mat.custom']],
        m => { if (MATERIALS[m]) o.n = MATERIALS[m]; }));
      more.push(rangeField(o, 'n', 'prop.refIndex', 1, 2.5, 0.01, v => v, v => v, ''));
    }
    basic.forEach(f => panel.append(f));
    if (more.length) panel.append(moreBox(more));
    panel._fields = basic.concat(more);

    const row = el('div', 'row');
    const dup = el('button', 'btn small', t('act.duplicate'));
    dup.addEventListener('click', () => {
      const copy = JSON.parse(JSON.stringify(o));
      delete copy.id; delete copy.type; delete copy.x; delete copy.y; delete copy.angle;
      addObj(o.type, o.x + (bench() ? 60 : 30), o.y + (bench() ? 0 : 30), o.angle, copy);
    });
    const del = el('button', 'btn small danger', t('act.delete'));
    del.addEventListener('click', () => removeObj(o.id));
    row.append(dup, del);
    panel.append(row);
    panel.append(el('p', null, t('hint.controls')));
  }

  function syncPanel() {
    (panel._fields || []).forEach(f => f._sync && f._sync());
  }

  // ---------- AI bridge ----------
  const PROP_CM = ['size', 'w', 'h', 'focal'];
  function toPublic(o) {
    const out = { id: o.id, type: o.type, x: +(o.x / CM).toFixed(1), y: +(o.y / CM).toFixed(1), angle: Math.round(o.angle) };
    Object.keys(DEFAULTS[o.type]).forEach(k => { out[k] = PROP_CM.includes(k) ? +(o[k] / CM).toFixed(1) : o[k]; });
    return out;
  }
  function applyProps(o, props) {
    if (!props) return;
    Object.keys(props).forEach(k => {
      if (!(k in DEFAULTS[o.type])) return;
      let v = props[k];
      if (PROP_CM.includes(k)) v = clamp(Number(v), 2, 60) * CM;
      if (k === 'n') v = clamp(Number(v), 1, 3);
      if (k === 'material' && MATERIALS[v]) o.n = MATERIALS[v];
      if (k === 'color' && !(v in COLORS)) return;
      o[k] = v;
    });
  }

  NO.lab = {
    id: 'light',
    describe() {
      const tr = trace(objs());
      return {
        lab: 'Light lab (Ljuslabbet)',
        mode: state.mode === 'bench' ? 'optical bench: everything sits on the optical axis at y = 35 cm and can only move along x' : 'free table: objects can be anywhere',
        coordinates: 'x and y in cm from the top-left corner of a 120 x 70 cm table, y grows downward. angle in degrees, counter-clockwise, 0 = pointing right, 90 = up. For mirrors, lenses, filters and screens the angle is the direction of the surface normal (0 means the surface stands vertically).',
        object_types: {
          laser: 'one narrow beam; color: red, yellow, green, blue, violet, white',
          lamp: 'several rays; beam: parallel or point; rays: 1-15; spread (degrees, point beam); size (cm, parallel beam)',
          mirror: 'flat mirror; size', concave: 'concave mirror; focal (cm); size', convex: 'convex mirror; focal; size',
          splitter: 'half-silvered mirror: half reflects, half passes', lens: 'converging lens; focal; size', dlens: 'diverging lens; focal; size',
          block: 'glass block; w, h (cm); material: glass, acrylic, water, diamond; n', prism: 'triangular prism; size; material; n',
          semicircle: 'half-circle glass; size = radius; material; n', filter: 'colour filter; color: red, yellow, green, blue', screen: 'screen that catches light; size'
        },
        objects: objs().map(toPublic),
        selected: selId,
        ray_hits_per_object: tr.hitCount,
        light_on_screens: tr.spots.length
      };
    },
    tools: [
      {
        name: 'add_object',
        description: 'Add an object to the lab table. Returns the new object id.',
        input_schema: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: TYPES },
            x: { type: 'number', description: 'cm from the left (0-120)' },
            y: { type: 'number', description: 'cm from the top (0-70). Ignored on the optical bench.' },
            angle: { type: 'number', description: 'degrees' },
            props: { type: 'object', description: 'Optional type-specific properties, e.g. {"color":"green"} or {"focal":10}' }
          },
          required: ['type', 'x', 'y']
        }
      },
      {
        name: 'update_object',
        description: 'Move, rotate or change properties of an existing object.',
        input_schema: {
          type: 'object',
          properties: { id: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, angle: { type: 'number' }, props: { type: 'object' } },
          required: ['id']
        }
      },
      {
        name: 'remove_object',
        description: 'Remove an object from the table.',
        input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
      },
      {
        name: 'clear_table',
        description: 'Remove every object in the current mode.',
        input_schema: { type: 'object', properties: {} }
      },
      {
        name: 'set_mode',
        description: 'Switch between the optical bench and the free table. Each mode has its own objects.',
        input_schema: { type: 'object', properties: { mode: { type: 'string', enum: ['bench', 'free'] } }, required: ['mode'] }
      }
    ],
    run(name, a) {
      switch (name) {
        case 'add_object': {
          if (!DEFAULTS[a.type]) throw new Error('Unknown type ' + a.type);
          const o = addObj(a.type, Number(a.x) * CM, Number(a.y) * CM, a.angle);
          applyProps(o, a.props);
          save(); renderPanel(); requestDraw();
          return 'Added ' + o.id;
        }
        case 'update_object': {
          const o = objs().find(x => x.id === a.id);
          if (!o) throw new Error('No object with id ' + a.id);
          if (a.x != null) o.x = Number(a.x) * CM;
          if (a.y != null) o.y = Number(a.y) * CM;
          if (a.angle != null) o.angle = wrap(Number(a.angle));
          applyProps(o, a.props);
          constrain(o);
          save(); renderPanel(); requestDraw();
          return 'Updated ' + o.id;
        }
        case 'remove_object': removeObj(a.id); return 'Removed ' + a.id;
        case 'clear_table': state[state.mode] = []; selId = null; save(); renderPanel(); requestDraw(); return 'Cleared';
        case 'set_mode': setMode(a.mode); return 'Mode is now ' + state.mode;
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
    renderToolbox();
    NO.app.tip(stage, 'tip.light', 'no.tip.light');
    bindCanvas();
    document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
    setMode(state.mode);
    new ResizeObserver(resize).observe(stage);
    NO.app.onTheme(() => { readTheme(); requestDraw(); });
    NO.i18n.onChange(() => { renderToolbox(); renderPanel(); requestDraw(); });
  });
})();
