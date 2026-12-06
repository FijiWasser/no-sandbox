// Ljuslabbet – a 2D ray-tracing optics sandbox.
//
// World: a 120 x 70 cm table (1 cm = 10 units). y grows downward.
// Angles are in degrees, counter-clockwise on screen, 0 = pointing right.
(function () {
  'use strict';
  const NO = window.NO;
  const t = (k, v) => NO.i18n.t(k, v);

  const CM = 10;                          // 1 cm = 10 units
  const TABLE_W = 2000, TABLE_H = 1000;   // the table is 200 cm x 100 cm
  const AXIS = 500;                       // optical axis in the middle of the table
  const W = 1200, H = 700;                // the part shown when you open the lab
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
  // Real laser / LED wavelengths in nm (yellow = the sodium line).
  const COLORS = { red: 650, green: 532, blue: 450, violet: 405, yellow: 589, white: null, warm: null, led: null };
  // the white light sources and which spectrum they have
  const WHITE_KIND = { white: 'daylight', warm: 'warm', led: 'led' };

  // White light is split into these wavelengths when it is spread out (dispersion, filters).
  const SPECTRUM = [];
  for (let l = 400; l <= 700; l += 20) SPECTRUM.push(l);
  // Its colour mix is daylight: the CIE D65 spectrum (relative power at each wavelength).
  const D65 = { 400: 82.75, 420: 93.43, 440: 104.87, 460: 117.81, 480: 115.92, 500: 109.35, 520: 104.79, 540: 104.41,
    560: 100.0, 580: 95.79, 600: 90.01, 620: 87.70, 640: 83.70, 660: 80.21, 680: 78.28, 700: 71.61 };
  const D65sum = SPECTRUM.reduce((a, l) => a + D65[l], 0);
  const SPEC_W = SPECTRUM.map(l => D65[l] / D65sum); // share of the white light's energy at each wavelength

  // Human colour vision: CIE 1931 colour matching functions, using the multi-lobe fit of
  // Wyman, Sloan & Shirley (2013), then converted to linear sRGB (D65 white).
  const lobe = (x, m, s1, s2) => { const t = (x - m) / (x < m ? s1 : s2); return Math.exp(-0.5 * t * t); };
  function cieXYZ(l) {
    return [
      1.056 * lobe(l, 599.8, 37.9, 31.0) + 0.362 * lobe(l, 442.0, 16.0, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2),
      0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1),
      1.217 * lobe(l, 437.0, 11.8, 36.0) + 0.681 * lobe(l, 459.0, 26.0, 13.8)
    ];
  }
  const xyzToLin = ([X, Y, Z]) => [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.2040 * Y + 1.0570 * Z];
  // Pure spectral colours lie outside what a screen can show; the impossible (negative) part is
  // cut away, which keeps the hue. The whole spectrum is balanced per channel below, so white stays white.
  const toGamut = c => [Math.max(0, c[0]), Math.max(0, c[1]), Math.max(0, c[2])];
  const encode = v => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); // linear -> screen

  // Linear colour per unit of energy for each spectrum sample, scaled so that the whole
  // daylight spectrum adds up to exactly white (1, 1, 1).
  const SPEC_LIN = (() => {
    const L = SPECTRUM.map((l, i) => toGamut(xyzToLin(cieXYZ(l))).map(c => c * SPEC_W[i]));
    const S = [0, 1, 2].map(k => L.reduce((a, c) => a + c[k], 0));
    return L.map((c, i) => c.map((v, k) => v / S[k] / SPEC_W[i]));
  })();
  const specIndex = {};
  SPECTRUM.forEach((l, i) => { specIndex[l] = i; });

  // Spectra of the white light sources (share of energy at each sample, sums to 1):
  //  daylight = CIE D65 (the sun through the sky)
  //  warm     = a light bulb: a glowing filament at 2700 K, Planck's law of thermal radiation
  //  led      = a white LED: a blue LED (450 nm) plus a yellow phosphor (broad, around 560 nm)
  const normW = w => { const t = w.reduce((a, b) => a + b, 0); return w.map(v => v / t); };
  const planck = (nm, T) => { const l = nm * 1e-9; return 1 / (l ** 5 * (Math.exp(1.4388e-2 / (l * T)) - 1)); };
  const SPECTRA = {
    daylight: SPEC_W,
    warm: normW(SPECTRUM.map(l => planck(l, 2700))),
    led: normW(SPECTRUM.map(l => 1.0 * Math.exp(-0.5 * ((l - 450) / 10) ** 2) + 0.6 * Math.exp(-0.5 * ((l - 565) / 48) ** 2))) // ≈ 5900 K cool white
  };
  // the colour each white source looks (daylight is exactly neutral white)
  const WHITE_LIN = {};
  Object.keys(SPECTRA).forEach(k => {
    const c = [0, 0, 0];
    SPECTRA[k].forEach((w, i) => SPEC_LIN[i].forEach((v, j) => { c[j] += w * v; }));
    const m = Math.max(...c);
    WHITE_LIN[k] = c.map(v => v / m);
  });
  const whiteRGB = kind => WHITE_LIN[kind].map(v => Math.round(255 * encode(v)));

  // Linear colour of light with energy I. Single colours (lasers) keep their full hue; a single
  // laser is shown at full brightness, dimmed a little for colours the eye sees poorly (violet).
  function linColor(wl, I, fromWhite, sp) {
    if (wl == null) return WHITE_LIN[sp || 'daylight'].map(v => v * I);
    if (fromWhite && specIndex[wl] != null) return SPEC_LIN[specIndex[wl]].map(v => v * I);
    const c = toGamut(xyzToLin(cieXYZ(wl))), m = Math.max(c[0], c[1], c[2]) || 1;
    const seen = 0.35 + 0.65 * Math.sqrt(Math.min(1, cieXYZ(wl)[1])); // brightness the eye sees
    return c.map(v => (v / m) * I * seen);
  }
  // Screen colour (0-255) of a wavelength, for drawing objects and buttons.
  function wlRGB(l) {
    if (l == null) return [255, 255, 255];
    const c = toGamut(xyzToLin(cieXYZ(l))), m = Math.max(c[0], c[1], c[2]) || 1;
    return c.map(v => Math.round(255 * encode(v / m)));
  }

  // Mirror coatings: reflectance R(λ) of real metal mirrors (fits to published curves).
  // Aluminium and silver reflect all colours about equally; gold and copper reflect mostly
  // red and yellow and absorb blue – that is why gold looks golden.
  const COATING_R = {
    aluminium: () => 0.91,
    silver: l => 0.975 - 0.08 * (1 - edge(l, 430, 15)),
    gold: l => 0.37 + 0.6 * edge(l, 530, 22),
    copper: l => 0.5 + 0.45 * edge(l, 580, 15)
  };
  const FLAT_COATING = { aluminium: 1, silver: 1 }; // white light keeps its colour: no need to split it
  const COATING_FACE = { aluminium: ['#f4f7fb', '#b9c3cf', '#eef2f6'], silver: ['#ffffff', '#d9dee6', '#f7f9fb'],
    gold: ['#fff1b8', '#d4a52c', '#ffe48a'], copper: ['#ffd2b5', '#c06a3a', '#f3b38c'] };

  // Colour filters: real filters have smooth edges, not sharp cut-offs.
  // T(λ) = fraction of light at wavelength λ that gets through.
  const edge = (l, at, w) => 1 / (1 + Math.exp(-(l - at) / w));
  const FILTER_T = {
    red: l => 0.9 * edge(l, 605, 9),                               // long-pass, like a red gel
    yellow: l => 0.92 * edge(l, 505, 9),                           // blocks blue and violet
    green: l => 0.78 * edge(l, 490, 9) * (1 - edge(l, 580, 9)),   // band-pass
    blue: l => 0.82 * (1 - edge(l, 495, 9))                        // short-pass
  };
  // the colour a filter looks: white light after the filter
  function filterRGB(name) {
    const sum = [0, 0, 0];
    SPECTRUM.forEach((l, i) => SPEC_LIN[i].forEach((v, k) => { sum[k] += v * SPEC_W[i] * FILTER_T[name](l); }));
    const m = Math.max(...sum) || 1;
    return sum.map(v => Math.round(255 * encode(v / m)));
  }

  // Refractive index per wavelength from the Sellmeier equation with published coefficients
  // (λ in µm). Checked against catalogue values: nd and Abbe number match to 4 decimals.
  //   glass  = SCHOTT N-BK7 crown glass   (nd 1.5168, Abbe 64.2)
  //   flint  = SCHOTT SF11 dense flint     (nd 1.7847, Abbe 25.7) – used in dispersing prisms
  //   quartz = fused silica                (nd 1.4585, Abbe 67.8)
  //   water  = water at 20 °C (Daimon & Masumura 2007)   diamond = Peter (1923)
  const SELL = {
    glass: [[1.03961212, 0.231792344, 1.01046945], [0.00600069867, 0.0200179144, 103.560653]],
    flint: [[1.73759695, 0.313747346, 1.89878101], [0.013188707, 0.0623068142, 155.23629]],
    quartz: [[0.6961663, 0.4079426, 0.8974794], [0.004679148, 0.01351206, 97.9340025]],
    water: [[0.5684027565, 0.1726177391, 0.02086189578, 0.1130748688], [0.005101829712, 0.01821153936, 0.02620722293, 10.69792721]],
    diamond: [[0.3306, 4.3356], [0.030625, 0.011236]]
  };
  const sellmeier = (m, nm) => { const L = (nm / 1000) ** 2, [B, C] = SELL[m]; return Math.sqrt(1 + B.reduce((a, b, i) => a + b * L / (L - C[i]), 0)); };
  // refractive index at 587.6 nm (the yellow helium line used in catalogues)
  const MATERIALS = { glass: 1.5168, flint: 1.7847, quartz: 1.4585, acrylic: 1.4905, water: 1.3334, diamond: 2.4175 };
  const ABBE = { acrylic: 57.4, custom: 60 }; // for materials without Sellmeier data

  const nBase = o => (o.n != null ? o.n : MATERIALS.glass);
  function nAt(o, wl) {
    const mat = o.material || 'glass';
    if (wl == null) return nBase(o);
    if (SELL[mat] && (o.n == null || Math.abs(o.n - MATERIALS[mat]) < 0.003)) return sellmeier(mat, wl);
    // Cauchy fit n = A + B/λ² through the material's index and Abbe number
    const n = nBase(o), V = ABBE[mat] || ABBE.custom;
    const B = (n - 1) / V / (1 / (0.48613 ** 2) - 1 / (0.65627 ** 2));
    const um = wl / 1000;
    return n + B * (1 / (um * um) - 1 / (0.58756 ** 2));
  }

  // ---------- objects ----------
  const DEFAULTS = {
    laser: { color: 'red', power: 1 },
    lamp: { color: 'white', beam: 'parallel', rays: 7, spread: 40, size: 90, power: 1 },
    mirror: { size: 160, coating: 'aluminium' },
    concave: { size: 180, focal: 150, coating: 'aluminium' },
    convex: { size: 180, focal: 150, coating: 'aluminium' },
    splitter: { size: 140 },
    block: { w: 180, h: 110, material: 'glass', n: 1.5168 },
    prism: { size: 150, material: 'flint', n: 1.7847 }, // dispersing prisms are usually flint glass
    semicircle: { size: 110, material: 'glass', n: 1.5168 },
    lens: { size: 100, focal: 150 },
    dlens: { size: 100, focal: 150 },
    filter: { size: 130, color: 'red' },
    screen: { size: 240 },
    ruler: { size: 300 },
    // shapes you draw yourself: pts are corner points relative to the centre (unrotated)
    shapeglass: { pts: [], material: 'glass', n: 1.5168 },
    shapemirror: { pts: [], closed: false, coating: 'aluminium' }
  };
  const isShape = o => o.type === 'shapeglass' || o.type === 'shapemirror';
  // local shape point -> world (matches the canvas rotation used when drawing)
  const shapeWorld = o => { const c = V(o.x, o.y), u = dirOf(o.angle), v = perp(u); return o.pts.map(p => add(c, sub(mul(u, p.x), mul(v, p.y)))); };
  const toLocal = (o, q) => { const d = sub(q, V(o.x, o.y)), u = dirOf(o.angle), v = perp(u); return V(dot(d, u), -dot(d, v)); };
  const TYPES = Object.keys(DEFAULTS);
  const GROUPS = [
    ['toolbox.sources', ['laser', 'lamp']],
    ['toolbox.mirrors', ['mirror', 'concave', 'convex', 'splitter']],
    ['toolbox.glass', ['lens', 'dlens', 'block', 'prism', 'semicircle']],
    ['toolbox.other', ['filter', 'screen', 'ruler']],
    ['toolbox.draw', ['shapeglass', 'shapemirror']]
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

  const SEG_ROLE = { mirror: 'mirror', splitter: 'splitter', filter: 'filter', screen: 'absorb' };

  // Real lenses: two spherical glass surfaces (BK7). The radius is chosen with the
  // thick-lens maker's equation so the lens really has the focal length you pick.
  const LENS_N = MATERIALS.glass, LENS_EDGE = 3, LENS_CENTER = 4;
  function lensShape(o) {
    const n = LENS_N, f = o.focal, conv = o.type === 'lens', k = (n - 1) * (n - 1) / n;
    let R = 2 * f * (n - 1), h = 0, t = 0, sag = 0;
    for (let i = 0; i < 6; i++) {
      h = Math.min(o.size / 2, 0.9 * R);
      sag = R - Math.sqrt(R * R - h * h);
      t = conv ? 2 * sag + LENS_EDGE : LENS_CENTER;
      // 1/f = (n-1)(2/R) -/+ (n-1)^2 t / (n R^2); solve for x = 1/R
      const a = k * t, b = 2 * (n - 1);
      const x = conv ? (b - Math.sqrt(b * b - 4 * a / f)) / (2 * a) : (-b + Math.sqrt(b * b + 4 * a / f)) / (2 * a);
      R = 1 / x;
    }
    h = Math.min(o.size / 2, 0.9 * R);
    sag = R - Math.sqrt(R * R - h * h);
    t = conv ? 2 * sag + LENS_EDGE : LENS_CENTER;
    return { R, h, t, sag, alpha: deg(Math.asin(h / R)) };
  }
  const arcPts = (c, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => add(c, mul(dirOf(a0 + (a1 - a0) * i / n), r)));

  // Geometry of an object: optical surfaces plus shapes for drawing / picking.
  function geom(o) {
    const c = V(o.x, o.y), u = dirOf(o.angle), v = perp(u);
    switch (o.type) {
      case 'shapeglass': {
        const W = shapeWorld(o);
        // outward normal for every edge (works for any shape, also hollow-looking ones)
        const surfs = W.map((p, i) => {
          const q = W[(i + 1) % W.length], sf = segSurf(p, q, 'glass', o);
          if (inPoly(add(mul(add(p, q), 0.5), mul(sf.n, 0.5)), W)) sf.n = mul(sf.n, -1);
          return sf;
        });
        return { surfs, body: W };
      }
      case 'shapemirror': {
        const W = shapeWorld(o), m = o.closed ? W.length : W.length - 1, surfs = [];
        for (let i = 0; i < m; i++) surfs.push(segSurf(W[i], W[(i + 1) % W.length], 'mirror', o));
        return { surfs, path: W };
      }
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
      case 'lens': case 'dlens': {
        const L = lensShape(o), A = o.angle, al = L.alpha;
        let fc, bc, front, back, body, fa, ba;
        if (o.type === 'lens') {
          fc = add(c, mul(u, L.t / 2 - L.R)); bc = sub(c, mul(u, L.t / 2 - L.R));
          front = { k: 'a', c: fc, r: L.R, a0: wrap(A - al), span: 2 * al, role: 'glass', o };
          back = { k: 'a', c: bc, r: L.R, a0: wrap(A + 180 - al), span: 2 * al, role: 'glass', o };
          fa = arcPts(fc, L.R, A - al, A + al, 24); ba = arcPts(bc, L.R, A + 180 - al, A + 180 + al, 24);
        } else {
          fc = add(c, mul(u, L.t / 2 + L.R)); bc = sub(c, mul(u, L.t / 2 + L.R));
          front = { k: 'a', c: fc, r: L.R, a0: wrap(A + 180 - al), span: 2 * al, role: 'glass', o, flip: true };
          back = { k: 'a', c: bc, r: L.R, a0: wrap(A - al), span: 2 * al, role: 'glass', o, flip: true };
          fa = arcPts(fc, L.R, A + 180 + al, A + 180 - al, 24); ba = arcPts(bc, L.R, A + al, A - al, 24);
        }
        body = fa.concat(ba); // front goes -v → +v, back goes +v → -v
        const top = segSurf(fa[fa.length - 1], ba[0], 'glass', o); top.n = v;
        const bot = segSurf(ba[ba.length - 1], fa[0], 'glass', o); bot.n = mul(v, -1);
        return { surfs: [front, back, top, bot], body };
      }
      case 'ruler': { // measuring only: light passes straight through
        const a = add(c, mul(u, o.size / 2)), b = sub(c, mul(u, o.size / 2));
        return { surfs: [], line: [a, b] };
      }
      case 'mirror': case 'splitter': case 'filter': case 'screen': {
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
      case 'shapeglass': case 'shapemirror': return Math.max(20, ...o.pts.map(p => len(p)));
      default: return o.size / 2;
    }
  }

  // ---------- ray tracing ----------
  // Light stops at the edge of the table.
  const BOUNDS = [
    [V(0, 0), V(TABLE_W, 0)], [V(TABLE_W, 0), V(TABLE_W, TABLE_H)],
    [V(TABLE_W, TABLE_H), V(0, TABLE_H)], [V(0, TABLE_H), V(0, 0)]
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
    const sp = WHITE_KIND[o.color]; // which white spectrum (if the light is white)
    const P = o.power == null ? 1 : o.power; // brightness 0..1
    const rays = [];
    if (o.type === 'laser') rays.push({ o: add(c, mul(u, 35.5)), d: u, wl, sp, I: P });
    else if (o.type === 'lamp') {
      const n = clamp(Math.round(o.rays), 1, 25);
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0 : i / (n - 1) - 0.5;
        if (o.beam === 'parallel') rays.push({ o: add(add(c, mul(u, 15.5)), mul(v, f * o.size * 0.82)), d: u, wl, sp, I: 0.85 * P });
        else { const d = dirOf(o.angle + f * o.spread); rays.push({ o: add(c, mul(d, 17)), d, wl, sp, I: 0.85 * P }); }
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
      // r.k: a white ray split into N colours keeps k = N so the drawn brightness adds back up to white
      const vis = r.I * (r.k || 1);
      segs.push({ a: r.o, b: p, wl: r.wl, sp: r.sp, I: r.I, k: r.k || 1 });
      if (best.role === 'bound' || r.depth >= MAX_DEPTH) continue;
      if (best.o) hitCount[best.o.id] = (hitCount[best.o.id] || 0) + 1;

      const go = (d, I, wl = r.wl, k = r.k || 1) => {
        if (I * k >= MIN_I) queue.push({ o: add(p, mul(norm(d), 0.02)), d: norm(d), wl, sp: r.sp, I, k, depth: r.depth + 1 });
      };
      const record = (N, dout, type, i, rr) => {
        if (hits.length < 400) hits.push({ o: best.o, p, N, din: r.d, dout: norm(dout), type, i, r: rr, I: vis });
      };
      const N0 = best.k === 's' ? best.n : best.flip ? norm(sub(best.c, p)) : norm(sub(p, best.c));
      const face = dot(r.d, N0) < 0 ? N0 : mul(N0, -1);
      const inc = deg(Math.acos(clamp(Math.abs(dot(r.d, N0)), 0, 1)));

      switch (best.role) {
        case 'mirror': {
          // Real mirrors only reflect on the front; the painted back absorbs.
          const mo = best.o;
          const front = mo.type === 'shapemirror' ? true
            : mo.type === 'mirror' ? dot(r.d, best.n) < 0
            : mo.type === 'concave' ? dot(r.d, sub(p, best.c)) > 0
            : dot(r.d, sub(p, best.c)) < 0;
          if (!front) break;
          const d2 = reflect(r.d, N0);
          const coat = mo.coating || 'aluminium', Rf = COATING_R[coat];
          if (r.wl != null) go(d2, r.I * Rf(r.wl));
          else if (FLAT_COATING[coat]) go(d2, r.I * Rf(560));
          else { // coloured metal: each colour is reflected by its own amount
            const W = SPECTRA[r.sp || 'daylight'];
            SPECTRUM.forEach((wl, i) => go(d2, r.I * W[i] * Rf(wl), wl, SPECTRUM.length));
          }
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
          if (best.o.type === 'screen') spots.push({ p, wl: r.wl, sp: r.sp, I: r.I, k: r.k || 1 });
          break;
        case 'filter': {
          // Each wavelength gets through with the filter's transmission T(λ).
          // White light is all colours, so only the matching part of it gets through.
          const T = FILTER_T[best.o.color];
          if (r.wl == null) {
            const W = SPECTRA[r.sp || 'daylight'];
            SPECTRUM.forEach((wl, i) => { const tr = T(wl); if (tr > 0.01) go(r.d, r.I * W[i] * tr, wl, SPECTRUM.length); });
          } else {
            const tr = T(r.wl);
            if (tr > 0.01) go(r.d, r.I * tr);
          }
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
      // Fresnel equations for unpolarised light (average of s and p polarisation).
      const rs = ((n1 * cosi - n2 * cost) / (n1 * cosi + n2 * cost)) ** 2;
      const rp = ((n1 * cost - n2 * cosi) / (n1 * cost + n2 * cosi)) ** 2;
      return { d: add(mul(r.d, eta), mul(N, eta * cosi - cost)), cost, R: (rs + rp) / 2 };
    };

    // a single-colour ray uses the refractive index of its own wavelength everywhere
    // (angle labels and total internal reflection too); white light uses the yellow value
    const base = snell(r.wl == null ? nBase(o) : nAt(o, r.wl));
    if (!base) { // total internal reflection: all of the light is reflected
      go(refl, r.I);
      record(N, refl, 'tir', iDeg, iDeg);
      return;
    }
    // Weak partial reflection (about 4 % for glass when the light hits straight on).
    if (state.showWeak && r.I * (r.k || 1) * base.R > 0.03) go(refl, r.I * base.R);
    record(N, base.d, 'refract', iDeg, deg(Math.acos(base.cost)));

    if (r.wl == null) {
      // Each colour has its own refractive index, so white light splits up (dispersion).
      const W = SPECTRA[r.sp || 'daylight'];
      SPECTRUM.forEach((wl, i) => {
        const each = r.I * W[i], sw = snell(nAt(o, wl));
        if (!sw) go(refl, each, wl, SPECTRUM.length);
        else go(sw.d, each * (1 - sw.R), wl, SPECTRUM.length);
      });
    } else {
      go(base.d, r.I * (1 - base.R));
    }
  }

  // ---------- state ----------
  const store = NO.app.store;
  let state = { mode: 'bench', bench: [], free: [], showAngles: true, showWeak: false };
  let selId = null;
  let lastTrace = null;

  function defaultScene(mode) {
    if (mode === 'bench') {
      return [
        make('lamp', 90, AXIS, 0, { beam: 'parallel', rays: 7, size: 90 }),
        make('lens', 450, AXIS, 0, { focal: 150 }),
        make('screen', 780, AXIS, 0)
      ];
    }
    return [
      make('laser', 100, 300, 0, { color: 'red' }),
      make('mirror', 330, 300, 225),
      make('screen', 330, 570, 90, { size: 200 }),
      // white light into a flint prism at minimum deviation (66.3°), rainbow on the screen
      make('laser', 148, 818, 33.25, { color: 'white' }),
      make('prism', 520, 620, 0),
      make('screen', 892, 816, 147, { size: 220 })
    ];
  }

  function load() {
    try {
      let s = JSON.parse(store.get('no.light.v2'));
      if (!s) {
        // older saves used a table where the axis was at y = 350: move everything down 15 cm
        s = JSON.parse(store.get('no.light.v1'));
        if (s && Array.isArray(s.bench)) [...s.bench, ...(s.free || [])].forEach(o => { o.y += 150; });
      }
      if (s && Array.isArray(s.bench) && Array.isArray(s.free)) {
        state = Object.assign(state, s);
        [...state.bench, ...state.free].forEach(o => { constrain(o); if ((o.type === 'laser' || o.type === 'lamp') && o.power == null) o.power = 1; });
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
  function save() {
    const json = JSON.stringify(state);
    if (json === lastSaved) return;
    if (lastSaved) { history.push(lastSaved); if (history.length > 60) history.shift(); }
    lastSaved = json;
    store.set('no.light.v2', json);
  }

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
    const first = !view.cw;
    // keep the same point in the middle when the window changes size
    if (!first) { view.ox += (r.width - view.cw) / 2; view.oy += (r.height - view.ch) / 2; }
    view.cw = r.width; view.ch = r.height;
    canvas.width = Math.round(r.width * view.dpr);
    canvas.height = Math.round(r.height * view.dpr);
    if (first) fitView();
    else { if (view.s < minS()) view.s = minS(); clampView(); draw(); }
  }

  // ---------- zoom & pan ----------
  // "100 %" means the whole table fits on the screen. You can't zoom out further
  // than slightly past that, and you can zoom in up to 4 units per pixel.
  const VIEW_PAD = 20;
  // top of the free area: just below the buttons at the top of the table (they wrap on phones)
  const viewTop = () => { const b = stage && stage.querySelector('.stage-bar'); return b ? Math.max(56, b.offsetTop + b.offsetHeight + 8) : 64; };
  const viewBottom = () => (bench() ? 48 : VIEW_PAD);
  const tableScale = () => Math.max(0.02, Math.min((view.cw - 2 * VIEW_PAD) / TABLE_W, (view.ch - viewTop() - viewBottom()) / TABLE_H));
  const minS = () => tableScale() * 0.9;
  const MAX_S = 4;

  function fitView() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    objs().forEach(o => {
      const e = extent(o) + 40;
      x0 = Math.min(x0, o.x - e); x1 = Math.max(x1, o.x + e);
      y0 = Math.min(y0, o.y - e); y1 = Math.max(y1, o.y + e);
    });
    if (!isFinite(x0)) { x0 = 0; y0 = AXIS - H / 2; x1 = W; y1 = AXIS + H / 2; }
    if (bench()) { y0 = Math.min(y0, AXIS - 200); y1 = Math.max(y1, AXIS + 200); }
    const top = viewTop(), bottom = viewBottom() + 8, pad = 32;
    view.s = clamp(Math.min((view.cw - 2 * pad) / (x1 - x0), (view.ch - top - bottom) / (y1 - y0)), minS(), 2);
    view.ox = view.cw / 2 - (x0 + x1) / 2 * view.s;
    view.oy = top + (view.ch - top - bottom) / 2 - (y0 + y1) / 2 * view.s;
    clampView();
    requestDraw();
  }

  function zoomAt(f, sx, sy) {
    const s2 = clamp(view.s * f, minS(), MAX_S);
    const wx = (sx - view.ox) / view.s, wy = (sy - view.oy) / view.s;
    view.s = s2;
    view.ox = sx - wx * s2;
    view.oy = sy - wy * s2;
    clampView();
    showZoomSlider();
    requestDraw();
  }

  // Zoom slider: appears while zooming and fades out ~1.5 s after the last zoom.
  let zoomSlider, zoomInput, zoomSliderText, zoomHideTimer = 0;
  const sToSlider = sc => Math.round(1000 * Math.log(sc / minS()) / Math.log(MAX_S / minS()));
  const sliderToS = v => minS() * Math.pow(MAX_S / minS(), v / 1000);
  function showZoomSlider() {
    if (!zoomSlider) return;
    zoomInput.value = sToSlider(view.s);
    zoomSliderText.textContent = Math.round(view.s / tableScale() * 100) + ' %';
    zoomSlider.classList.add('show');
    clearTimeout(zoomHideTimer);
    zoomHideTimer = setTimeout(() => {
      if (!zoomSlider.matches(':hover') && document.activeElement !== zoomInput) zoomSlider.classList.remove('show');
      else showZoomSlider();
    }, 1500);
  }
  function buildZoomSlider() {
    zoomSlider = document.createElement('div');
    zoomSlider.className = 'zoom-slider';
    zoomSlider.innerHTML = '<span class="zs-end">+</span><input type="range" min="0" max="1000" step="1"><span class="zs-end">−</span><span class="zs-text"></span>';
    zoomInput = zoomSlider.querySelector('input');
    zoomSliderText = zoomSlider.querySelector('.zs-text');
    zoomInput.dataset.i18nTitle = 'act.zoom';
    zoomInput.addEventListener('input', () => {
      const f = sliderToS(+zoomInput.value) / view.s;
      zoomAt(f, view.cw / 2, view.ch / 2);
    });
    zoomInput.addEventListener('change', () => zoomInput.blur());
    zoomSlider.addEventListener('pointerenter', showZoomSlider);
    stage.appendChild(zoomSlider);
  }

  // Keep the table on screen: centred when it all fits, otherwise no scrolling past its edges.
  function clampView() {
    const m = VIEW_PAD, top = viewTop(), bottom = viewBottom();
    const tw = TABLE_W * view.s, thh = TABLE_H * view.s;
    const aw = view.cw - 2 * m, ah = view.ch - top - bottom;
    view.ox = tw <= aw ? (view.cw - tw) / 2 : clamp(view.ox, view.cw - m - tw, m);
    view.oy = thh <= ah ? top + (ah - thh) / 2 : clamp(view.oy, view.ch - bottom - thh, top);
  }

  const visRect = () => ({
    x0: -view.ox / view.s, y0: -view.oy / view.s,
    x1: (view.cw - view.ox) / view.s, y1: (view.ch - view.oy) / view.s
  });

  const requestDraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };

  function screenPos(e) {
    const r = canvas.getBoundingClientRect();
    return V(e.clientX - r.left, e.clientY - r.top);
  }
  function toWorld(e) {
    const p = screenPos(e);
    return V((p.x - view.ox) / view.s, (p.y - view.oy) / view.s);
  }

  function rgba(rgb, a) { return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`; }

  function draw() {
    if (!ctx) return;
    const { dpr, s, ox, oy } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = th.outside;
    ctx.fillRect(0, 0, view.cw, view.ch);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);

    // the table
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 24;
    roundRect(0, 0, TABLE_W, TABLE_H, 10 / view.s);
    ctx.fillStyle = th.table;
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundRect(0, 0, TABLE_W, TABLE_H, 10 / view.s);
    ctx.clip();
    drawGrid();
    if (bench()) drawAxis();

    lastTrace = trace(objs());
    drawBeams(lastTrace.segs);
    objs().forEach(drawObject);
    drawSpots(lastTrace.spots);
    drawFocalMarks();
    if (drawing) drawShapePreview();
    const sel = selected();
    const dragging = drag && (drag.mode === 'move' || drag.mode === 'rotate') && drag.moved;
    if (sel && state.showAngles && !dragging && sel.type !== 'lens' && sel.type !== 'dlens') {
      drawAngles(lastTrace.hits.filter(h => h.o === sel && h.I > 0.2).slice(0, 6));
    }
    if (sel) drawSelection(sel);
    if (drag && drag.mode === 'move' && drag.lock != null) drawGuide(drag.lock);
    ctx.restore();
    ctx.save();
    roundRect(0, 0, TABLE_W, TABLE_H, 10 / view.s);
    ctx.strokeStyle = th.gridMajor;
    ctx.lineWidth = 1.5 / view.s;
    ctx.stroke();
    ctx.restore();
    if (bench()) drawRuler();
    updateOverlay();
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
    const r = visRect();
    let step = 50;
    while (step * view.s < 16) step *= 2;
    ctx.lineWidth = 1 / view.s;
    for (let i = Math.floor(r.x0 / step); i * step <= r.x1; i++) {
      ctx.strokeStyle = i % 2 === 0 ? th.gridMajor : th.grid;
      ctx.beginPath(); ctx.moveTo(i * step, r.y0); ctx.lineTo(i * step, r.y1); ctx.stroke();
    }
    for (let i = Math.floor(r.y0 / step); i * step <= r.y1; i++) {
      ctx.strokeStyle = i % 2 === 0 ? th.gridMajor : th.grid;
      ctx.beginPath(); ctx.moveTo(r.x0, i * step); ctx.lineTo(r.x1, i * step); ctx.stroke();
    }
  }

  function drawGuide(y) {
    const r = visRect();
    ctx.save();
    ctx.strokeStyle = th.accent;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1 / view.s;
    ctx.setLineDash([4 / view.s, 4 / view.s]);
    ctx.beginPath(); ctx.moveTo(Math.max(r.x0, 0), y); ctx.lineTo(Math.min(r.x1, TABLE_W), y); ctx.stroke();
    ctx.restore();
  }

  function drawAxis() {
    const r = visRect();
    ctx.save();
    ctx.strokeStyle = th.ink;
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([10 / view.s, 8 / view.s]);
    ctx.lineWidth = 1.2 / view.s;
    ctx.beginPath(); ctx.moveTo(Math.max(r.x0, 0), AXIS); ctx.lineTo(Math.min(r.x1, TABLE_W), AXIS); ctx.stroke();
    ctx.restore();
  }

  // The ruler is drawn in screen space so it always sits at the bottom and fits the zoom.
  function drawRuler() {
    const { dpr } = view;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const h = 40, y0 = view.ch - h;
    ctx.fillStyle = th.dark ? 'rgba(16,21,28,0.88)' : 'rgba(255,255,255,0.9)';
    ctx.fillRect(0, y0, view.cw, h);
    const pxPerCm = CM * view.s;
    const steps = [[1, 0.2], [2, 0.5], [5, 1], [10, 2], [20, 5], [50, 10], [100, 20], [200, 50], [500, 100], [1000, 200], [2000, 500]];
    const [lab, tick] = steps.find(([l]) => l * pxPerCm >= 56) || steps[steps.length - 1];
    const per = Math.round(lab / tick);
    const r = visRect();
    ctx.strokeStyle = th.ink;
    ctx.fillStyle = th.ink;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1;
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let i = Math.ceil(Math.max(0, r.x0) / CM / tick); i * tick * CM <= Math.min(r.x1, TABLE_W); i++) {
      const x = view.ox + i * tick * CM * view.s;
      const major = i % per === 0;
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 + (major ? 12 : 6)); ctx.stroke();
      if (major) ctx.fillText(String(Math.round(i * tick * 10) / 10), x, y0 + 28);
    }
    ctx.textAlign = 'start';
    ctx.fillStyle = th.dark ? 'rgba(16,21,28,1)' : '#fff';
    ctx.globalAlpha = 1;
    ctx.fillRect(0, y0 + 14, 30, 22);
    ctx.fillStyle = th.ink;
    ctx.fillText('cm', 8, y0 + 28);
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
        // For a thick lens the focal length is measured from the principal planes,
        // so the real focal points sit a little away from centre ± f.
        const L = lensShape(o), n = LENS_N;
        const f = o.type === 'lens' ? o.focal : -o.focal, R1 = o.type === 'lens' ? L.R : -L.R;
        const d = Math.abs(L.t / 2 - f * (n - 1) * L.t / (n * R1) + f);
        pts = [add(V(o.x, o.y), mul(u, d)), sub(V(o.x, o.y), mul(u, d))];
      } else if (o.type === 'concave' || o.type === 'convex') {
        const u = dirOf(o.angle);
        pts = [o.type === 'concave' ? add(V(o.x, o.y), mul(u, o.focal)) : sub(V(o.x, o.y), mul(u, o.focal))];
      }
      const k = 1 / view.s;
      pts.forEach(p => {
        ctx.strokeStyle = th.accent;
        ctx.lineWidth = 1.5 * k;
        ctx.beginPath(); ctx.moveTo(p.x - 5 * k, p.y - 5 * k); ctx.lineTo(p.x + 5 * k, p.y + 5 * k);
        ctx.moveTo(p.x + 5 * k, p.y - 5 * k); ctx.lineTo(p.x - 5 * k, p.y + 5 * k); ctx.stroke();
        ctx.font = `700 ${12 * k}px system-ui, sans-serif`;
        ctx.textBaseline = 'bottom';
        ctx.fillText('F', p.x, p.y - 8 * k);
      });
    });
    ctx.restore();
  }

  // Light is drawn the way light behaves: on a hidden layer the light of every ray is ADDED
  // in linear units (so red + green light gives yellow and all rainbow colours give white),
  // and only at the end converted to screen brightness (gamma) with an SVG filter.
  // Light theme: the same layer is darkened so it shows on the white table.
  let beamLayer = null;
  (function makeGammaFilter() {
    if (document.getElementById('no-gamma')) return;
    const svgNS = 'http://www.w3.org/2000/svg';
    const svgEl = document.createElementNS(svgNS, 'svg');
    svgEl.setAttribute('width', '0'); svgEl.setAttribute('height', '0');
    svgEl.style.position = 'absolute';
    svgEl.innerHTML = '<filter id="no-gamma" color-interpolation-filters="sRGB"><feComponentTransfer>' +
      '<feFuncR type="gamma" amplitude="1" exponent="0.4167" offset="0"/>' +
      '<feFuncG type="gamma" amplitude="1" exponent="0.4167" offset="0"/>' +
      '<feFuncB type="gamma" amplitude="1" exponent="0.4167" offset="0"/>' +
      '</feComponentTransfer></filter>' +
      // light theme: same gamma, then "ink" = 1 - a·average + b·colour (a = 1.8, b = 1.2):
      // white light -> grey (0.4), coloured light -> that colour, no light -> table colour
      '<filter id="no-ink" color-interpolation-filters="sRGB"><feComponentTransfer>' +
      '<feFuncR type="gamma" amplitude="1" exponent="0.4167" offset="0"/>' +
      '<feFuncG type="gamma" amplitude="1" exponent="0.4167" offset="0"/>' +
      '<feFuncB type="gamma" amplitude="1" exponent="0.4167" offset="0"/>' +
      '</feComponentTransfer><feColorMatrix type="matrix" values="0.6 -0.6 -0.6 0 1  -0.6 0.6 -0.6 0 1  -0.6 -0.6 0.6 0 1  0 0 0 1 0"/></filter>';
    document.body.appendChild(svgEl);
  })();
  // one stroke can't be brighter than 1 per channel; keep the hue if it would be
  const strokeCol = (c, a) => { const m = Math.max(1, c[0], c[1], c[2]); return `rgba(${Math.round(255 * c[0] / m)},${Math.round(255 * c[1] / m)},${Math.round(255 * c[2] / m)},${a})`; };
  const EXPOSURE = 1.25;

  function lightLayer() {
    if (!beamLayer) beamLayer = document.createElement('canvas');
    if (beamLayer.width !== canvas.width || beamLayer.height !== canvas.height) { beamLayer.width = canvas.width; beamLayer.height = canvas.height; }
    const g = beamLayer.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, beamLayer.width, beamLayer.height);
    g.setTransform(ctx.getTransform());
    return g;
  }

  function drawBeams(segs, spots) {
    let g = lightLayer();
    g.save();
    g.lineCap = 'round';
    g.globalCompositeOperation = 'lighter';
    for (const sg of segs) {
      const c = linColor(sg.wl, sg.I * EXPOSURE, sg.k > 1, sg.sp);
      if (Math.max(c[0], c[1], c[2]) < 0.004) continue;
      g.strokeStyle = strokeCol(c.map(v => v * 0.12), 1);   // soft glow (light scattered in air/dust)
      g.lineWidth = th.dark ? 8 : 6;
      g.beginPath(); g.moveTo(sg.a.x, sg.a.y); g.lineTo(sg.b.x, sg.b.y); g.stroke();
      g.strokeStyle = strokeCol(c, 1);
      g.lineWidth = th.dark ? 2 : 2.6;
      g.beginPath(); g.moveTo(sg.a.x, sg.a.y); g.lineTo(sg.b.x, sg.b.y); g.stroke();
    }
    g.restore();
    composite();
  }

  // light landing on screens is drawn on top of the screens; overlapping spots add up too
  function drawSpots(spots) {
    if (!spots.length) return;
    const g = lightLayer();
    g.save();
    g.globalCompositeOperation = 'lighter';
    spots.forEach(sp => {
      const c = linColor(sp.wl, sp.I * EXPOSURE * 1.6, sp.k > 1, sp.sp);
      const r = Math.max(8, 9 / view.s); // at least 9 screen pixels so the colour can be seen
      const gr = g.createRadialGradient(sp.p.x, sp.p.y, 0, sp.p.x, sp.p.y, r);
      gr.addColorStop(0, strokeCol(c, 1));
      gr.addColorStop(1, strokeCol(c, 0));
      g.fillStyle = gr;
      g.beginPath(); g.arc(sp.p.x, sp.p.y, r, 0, Math.PI * 2); g.fill();
    });
    g.restore();
    composite();
  }

  function composite() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (th.dark) {
      ctx.filter = 'url(#no-gamma)';
    } else {
      // On a white table light can't be drawn brighter than the table, so it is shown as a
      // see-through tint that keeps the exact hue (see the "no-ink" filter above).
      ctx.filter = 'url(#no-ink)';
      ctx.globalCompositeOperation = 'multiply';
    }
    ctx.drawImage(beamLayer, 0, 0);
    ctx.restore();
  }

  const GLASS = () => th.dark
    ? { fill: 'rgba(140,200,255,0.14)', stroke: 'rgba(165,212,255,0.8)' }
    : { fill: 'rgba(70,140,230,0.10)', stroke: 'rgba(50,110,200,0.75)' };
  const SILVER = () => (th.dark ? '#d5dde7' : '#6f7a88');
  const BODY = () => (th.dark ? { fill: '#3a4452', stroke: '#5b6778' } : { fill: '#4a5361', stroke: '#2f3640' });

  // Draw in the object's own rotated coordinates: +x points where it faces.
  function local(o, fn) {
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.rotate(-rad(o.angle));
    fn();
    ctx.restore();
  }
  function rrect(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }
  function glow(x, y, r, col, a) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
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
      case 'laser': {
        local(o, () => {
          const col = wlRGB(COLORS[o.color]);
          const gr = ctx.createLinearGradient(0, -9, 0, 9);
          gr.addColorStop(0, '#647084'); gr.addColorStop(0.5, '#3b4452'); gr.addColorStop(1, '#232a33');
          rrect(-35, -9, 70, 18, 4); ctx.fillStyle = gr; ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1; ctx.stroke();
          ctx.fillStyle = '#1a1f26'; rrect(26, -7, 9, 14, 2); ctx.fill();          // front cap
          ctx.strokeStyle = 'rgba(255,255,255,0.18)';
          [-26, -22, -18].forEach(x => { ctx.beginPath(); ctx.moveTo(x, -5); ctx.lineTo(x, 5); ctx.stroke(); }); // grip
          glow(35, 0, 9, col, 0.55);
          ctx.fillStyle = rgba(col, 1); ctx.beginPath(); ctx.arc(34, 0, 2.6, 0, Math.PI * 2); ctx.fill();
        });
        break;
      }
      case 'lamp': {
        local(o, () => {
          const col = COLORS[o.color] == null ? whiteRGB(WHITE_KIND[o.color] || 'daylight') : wlRGB(COLORS[o.color]);
          if (o.beam === 'parallel') {
            const h = o.size;
            const gr = ctx.createLinearGradient(-15, 0, 15, 0);
            gr.addColorStop(0, '#2a313b'); gr.addColorStop(1, '#4a5463');
            rrect(-15, -h / 2, 30, h, 6); ctx.fillStyle = gr; ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1; ctx.stroke();
            const lg = ctx.createLinearGradient(9, 0, 22, 0);
            lg.addColorStop(0, rgba(col, 0.95)); lg.addColorStop(1, rgba(col, 0));
            ctx.fillStyle = lg; ctx.fillRect(10, -h / 2 + 5, 12, h - 10);
            ctx.fillStyle = rgba(col, 1); rrect(9, -h / 2 + 5, 4, h - 10, 2); ctx.fill();
          } else {
            ctx.fillStyle = '#3b4452'; rrect(-22, -6, 10, 12, 2); ctx.fill();   // socket
            glow(0, 0, 28, col, 0.45);
            const bg = ctx.createRadialGradient(-3, -3, 1, 0, 0, 12);
            bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, rgba(col, 1));
            ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
          }
        });
        break;
      }
      case 'mirror': {
        const [a, b] = g.line;
        drawHatch([a, b], mul(u, -1)); // painted back side
        local(o, () => {
          const h = o.size;
          ctx.fillStyle = th.dark ? '#2b323c' : '#59626f'; ctx.fillRect(-4, -h / 2, 4, h);   // backing
          const sg = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
          const fc = COATING_FACE[o.coating || 'aluminium'];
          sg.addColorStop(0, fc[0]); sg.addColorStop(0.5, fc[1]); sg.addColorStop(1, fc[2]);
          ctx.fillStyle = sg; ctx.fillRect(0, -h / 2, 2.5, h);                                // silver face
        });
        break;
      }
      case 'splitter': {
        local(o, () => {
          const h = o.size;
          rrect(-2.5, -h / 2, 5, h, 1.5);
          ctx.fillStyle = th.dark ? 'rgba(150,210,255,0.22)' : 'rgba(60,130,210,0.18)'; ctx.fill();
          ctx.strokeStyle = th.dark ? 'rgba(170,220,255,0.85)' : 'rgba(40,110,190,0.85)'; ctx.lineWidth = 1; ctx.stroke();
        });
        break;
      }
      case 'filter': {
        local(o, () => {
          const h = o.size, col = filterRGB(o.color);
          rrect(-4, -h / 2, 8, h, 2);
          ctx.fillStyle = rgba(col, 0.45); ctx.fill();
          ctx.strokeStyle = rgba(col, 0.95); ctx.lineWidth = 1.2; ctx.stroke();
        });
        break;
      }
      case 'screen': {
        local(o, () => {
          const h = o.size;
          rrect(-3, -h / 2, 7, h, 2);
          ctx.fillStyle = th.dark ? '#e8ecf1' : '#cfd5dd'; ctx.fill();
          ctx.strokeStyle = th.dark ? '#9aa4b1' : '#5d6673'; ctx.lineWidth = 1; ctx.stroke();
        });
        break;
      }
      case 'lens': case 'dlens': {
        const gl = GLASS();
        polyPath(g.body);
        ctx.fillStyle = gl.fill; ctx.fill();
        ctx.strokeStyle = gl.stroke; ctx.lineWidth = 1.5; ctx.stroke();
        break;
      }
      case 'concave': case 'convex': {
        const A = g.arc;
        const pts = arcPts(A.c, A.r, A.a0, A.a0 + A.span, 30);
        // the back is away from the centre for concave, towards it for convex
        drawHatch(pts, null, o.type === 'concave' ? 1 : -1, A.c);
        ctx.strokeStyle = (o.coating && o.coating !== 'aluminium') ? COATING_FACE[o.coating][1] : SILVER(); ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(A.c.x, A.c.y, A.r, -rad(A.a0), -rad(A.a0 + A.span), true); ctx.stroke();
        break;
      }
      case 'ruler':
        drawRulerObj(ctx, o, CM, th, view, rad, (o.size / CM).toFixed(1) + ' cm');
        break;
      case 'shapeglass': {
        const gl = GLASS();
        polyPath(g.body);
        ctx.fillStyle = gl.fill; ctx.fill();
        ctx.strokeStyle = gl.stroke; ctx.lineWidth = 1.5; ctx.stroke();
        break;
      }
      case 'shapemirror': {
        const W = g.path;
        ctx.beginPath();
        W.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        if (o.closed) ctx.closePath();
        ctx.strokeStyle = th.dark ? '#2b323c' : '#59626f'; ctx.lineWidth = 5; ctx.stroke();
        ctx.strokeStyle = (o.coating && o.coating !== 'aluminium') ? COATING_FACE[o.coating][1] : SILVER(); ctx.lineWidth = 2.5; ctx.stroke();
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

  // Short slanted lines on the non-reflecting (painted) side of a mirror.
  function drawHatch(pts, side, sign, center) {
    ctx.save();
    ctx.strokeStyle = th.dark ? 'rgba(200,210,225,0.45)' : 'rgba(60,70,85,0.5)';
    ctx.lineWidth = 1.2;
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], seg = len(sub(b, a));
      const tdir = norm(sub(b, a));
      for (let d = 12 - acc; d < seg; d += 12) {
        const p = add(a, mul(tdir, d));
        const out = side || mul(norm(sub(p, center)), sign);
        const q = add(add(p, mul(out, 9)), mul(tdir, -6));
        ctx.beginPath(); ctx.moveTo(p.x + out.x * 2.5, p.y + out.y * 2.5); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
      acc = (acc + seg) % 12;
    }
    ctx.restore();
  }

  function handlePos(o) { return add(V(o.x, o.y), mul(dirOf(o.angle), extent(o) + 30 / view.s)); }

  function drawSelection(o) {
    const c = V(o.x, o.y), h = handlePos(o);
    ctx.save();
    ctx.strokeStyle = th.accent;
    ctx.fillStyle = th.accent;
    ctx.lineWidth = 1.5 / view.s;
    ctx.setLineDash([6, 5]);
    ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.arc(c.x, c.y, extent(o) + 10 / view.s, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(h.x, h.y); ctx.stroke();
    ctx.beginPath(); ctx.arc(h.x, h.y, 10 / view.s, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / view.s;
    ctx.beginPath(); ctx.arc(h.x, h.y, 4.5 / view.s, -2.4, 1.6); ctx.stroke();
    if (isShape(o)) {
      shapeWorld(o).forEach(p => {
        ctx.fillStyle = '#fff'; ctx.strokeStyle = th.accent; ctx.lineWidth = 2 / view.s;
        ctx.beginPath(); ctx.arc(p.x, p.y, 5.5 / view.s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
    }
    ctx.restore();
  }

  function drawShapePreview() {
    const pts = drawing.pts.slice();
    if (drawing.hover) pts.push(drawing.hover);
    const k = 1 / view.s;
    ctx.save();
    if (drawing.type === 'shapeglass' && pts.length >= 3) {
      polyPath(pts); ctx.fillStyle = GLASS().fill; ctx.fill();
    }
    ctx.strokeStyle = th.accent; ctx.lineWidth = 2 * k;
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    if (drawing.type === 'shapeglass' && pts.length >= 3) {
      ctx.setLineDash([5 * k, 5 * k]); ctx.globalAlpha = 0.6;
      ctx.beginPath(); ctx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y); ctx.lineTo(pts[0].x, pts[0].y); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    drawing.pts.forEach((p, i) => {
      ctx.fillStyle = i === 0 ? th.accent : '#fff'; ctx.strokeStyle = th.accent; ctx.lineWidth = 2 * k;
      ctx.beginPath(); ctx.arc(p.x, p.y, (i === 0 ? 7 : 5) * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });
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
  // Find the thing under the pointer. Distances are measured in screen pixels, so thin
  // things (mirrors, screens) and small things (lasers) are just as easy to grab at any zoom.
  // The nearest thing within GRAB_PX wins; if several are under the pointer, the top one.
  const GRAB_PX = 16;
  function pick(q) {
    let best = null, bestD = Infinity;
    objs().forEach(o => {
      const g = geom(o);
      let d = len(sub(q, V(o.x, o.y)));
      if (g.body) {
        if (inPoly(q, g.body)) d = 0;
        else g.body.forEach((p, i) => { d = Math.min(d, distSeg(q, p, g.body[(i + 1) % g.body.length])); });
      }
      if (g.line) d = Math.min(d, distSeg(q, g.line[0], g.line[1]));
      if (g.path) {
        const P = g.path, m = o.closed ? P.length : P.length - 1;
        for (let i = 0; i < m; i++) d = Math.min(d, distSeg(q, P[i], P[(i + 1) % P.length]));
      }
      if (o.type === 'concave' || o.type === 'convex') {
        const A = g.arc, pts = arcPts(A.c, A.r, A.a0, A.a0 + A.span, 24);
        pts.forEach((p, i) => { if (i) d = Math.min(d, distSeg(q, pts[i - 1], p)); });
      }
      const px = d * view.s;
      if (px <= bestD) { bestD = px; best = o; }
    });
    return bestD <= GRAB_PX ? best : null;
  }

  // ---------- interaction ----------
  let drag = null;
  let spaceDown = false;
  const pointers = new Map();
  let pinch = null;
  let saveTimer = 0;
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); };

  function select(id) {
    if (selId === id) return;
    selId = id;
    renderPanel();
    requestDraw();
  }

  // Things go exactly where you put them. Only left-right is limited to the 200 cm table.
  function constrain(o) {
    o.x = clamp(o.x, 0, TABLE_W);
    o.y = clamp(o.y, 0, TABLE_H);
  }

  // ---------- autocorrect: soft y-alignment, like smart guides in PowerPoint ----------
  // Only the y coordinate is adjusted. It locks in only when you move slowly close to a
  // line, and lets go as soon as you pull a little further than the lock distance.
  const SNAP_ENTER = 5;    // screen px: how close you must be to lock in
  const SNAP_RELEASE = 14; // screen px: how far you must pull to break free
  const SNAP_SLOW = 0.35;  // screen px per ms: only lock in when moving slower than this
  const isSource = o => o.type === 'laser' || o.type === 'lamp';
  const horizontal = o => Math.abs(Math.sin(rad(o.angle))) < 0.17; // within ~10° of left/right
  function snapTargets(o) {
    const list = [];
    if (bench()) list.push(AXIS);
    objs().forEach(src => {
      if (src === o) return;
      if (isSource(src) && horizontal(src) && dot(sub(V(o.x, o.y), V(src.x, src.y)), dirOf(src.angle)) > 0) list.push(src.y);
      // dragging a light: line it up with things in front of it
      if (isSource(o) && horizontal(o) && !isSource(src) && dot(sub(V(src.x, src.y), V(o.x, o.y)), dirOf(o.angle)) > 0) list.push(src.y);
    });
    return list;
  }
  function softSnapY(d, rawY, time) {
    const sy = rawY * view.s;
    if (d.lastT != null) {
      const v = Math.abs(sy - d.lastY) / Math.max(1, time - d.lastT);
      d.vy = d.vy == null ? v : d.vy * 0.6 + v * 0.4;
    }
    d.lastT = time; d.lastY = sy;
    if (!NO.app.snap()) { d.lock = null; return rawY; }
    if (d.lock != null) {
      if (Math.abs(rawY - d.lock) * view.s <= SNAP_RELEASE) return d.lock;
      d.lock = null; // pulled hard enough: free again
    }
    let best = null;
    snapTargets(d.o).forEach(tY => {
      const dist = Math.abs(rawY - tY) * view.s;
      if (dist < SNAP_ENTER && (!best || dist < best.dist)) best = { tY, dist };
    });
    if (best && (d.vy == null || d.vy < SNAP_SLOW)) { d.lock = best.tY; return best.tY; }
    return rawY;
  }

  // Make the selected thing bigger or smaller. Returns false if it has no size.
  function resizeObj(o, f) {
    if (o.type === 'laser') return false;
    if (isShape(o)) {
      const e = extent(o);
      if ((f > 1 && e * f > 1000) || (f < 1 && e * f < 15)) return true;
      o.pts = o.pts.map(p => mul(p, f));
      syncPanel(); requestDraw(); saveSoon();
      return true;
    }
    if (o.type === 'lamp' && o.beam === 'point') o.spread = clamp(o.spread * f, 5, 170);
    else if (o.type === 'block') { o.w = clamp(o.w * f, 30, 800); o.h = clamp(o.h * f, 30, 800); }
    else if (o.type === 'semicircle') o.size = clamp(o.size * f, 30, 400);
    else if (o.type === 'ruler') o.size = clamp(o.size * f, 10, TABLE_W);
    else o.size = clamp(o.size * f, 30, 600);
    syncPanel();
    requestDraw();
    saveSoon();
    return true;
  }

  // Wheel / pinch: changes the size of the selected thing, otherwise zooms the view.
  function applyScale(f, p) {
    const o = selected();
    if (o && resizeObj(o, f)) return;
    zoomAt(f, p.x, p.y);
  }

  function rotateObj(o, d) {
    o.angle = wrap(Math.round(o.angle + d));
    syncPanel();
    requestDraw();
    saveSoon();
  }

  function overTrash(e) {
    const r = trashEl.getBoundingClientRect();
    return e.clientX >= r.left - 10 && e.clientX <= r.right + 10 && e.clientY >= r.top - 10 && e.clientY <= r.bottom + 10;
  }

  function bindCanvas() {
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, screenPos(e));
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        if (drag && drag.mode === 'move') { drag.o.x = drag.x0; drag.o.y = drag.y0; }
        drag = null;
        trashEl.classList.remove('show');
        pinch = { d: len(sub(a, b)) };
        return;
      }
      const q = toWorld(e), sp = screenPos(e);
      const sel = selected();
      if (drawing && e.button === 0 && !spaceDown) { drawClick(q, e); return; }
      if (drawing && e.button === 2) { stopDraw(); return; }
      const vIdx = sel && isShape(sel) && e.button === 0 && !spaceDown
        ? shapeWorld(sel).findIndex(p => len(sub(p, q)) * view.s < 10) : -1;
      if (vIdx >= 0) {
        drag = { mode: 'vertex', o: sel, i: vIdx, sp, moved: false };
      } else if (e.button === 0 && !spaceDown && sel && len(sub(q, handlePos(sel))) < 18 / view.s) {
        drag = { mode: 'rotate', o: sel };
      } else {
        // Move the view only with the right or middle mouse button, Space + drag, or a finger.
        // A normal left-drag never moves the view, so you can't "miss" an object and drag the table.
        const panWanted = e.button === 1 || e.button === 2 || spaceDown || e.pointerType === 'touch';
        const o = e.button === 0 ? pick(q) : null;
        if (o && !spaceDown) {
          select(o.id);
          drag = { mode: 'move', o, dx: o.x - q.x, dy: o.y - q.y, x0: o.x, y0: o.y, sp, moved: false };
        } else if (panWanted) {
          drag = { mode: 'pan', sp, ox: view.ox, oy: view.oy, moved: false };
          canvas.style.cursor = 'grabbing';
        } else {
          drag = { mode: 'none', sp, moved: false }; // left click on empty table: just deselect
        }
      }
      requestDraw();
    });

    canvas.addEventListener('pointermove', e => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, screenPos(e));
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const d = len(sub(a, b));
        if (pinch.d > 0) applyScale(d / pinch.d, mul(add(a, b), 0.5));
        pinch.d = d;
        return;
      }
      const q = toWorld(e), sp = screenPos(e);
      if (drawing) { drawing.hover = drawSnap(q, e); requestDraw(); return; }
      if (!drag) {
        const sel = selected();
        const overHandle = sel && len(sub(q, handlePos(sel))) < 18 / view.s;
        canvas.style.cursor = overHandle ? 'alias' : spaceDown ? 'grab' : pick(q) ? 'grab' : 'default';
        return;
      }
      if (drag.sp && len(sub(sp, drag.sp)) > 4) drag.moved = true;
      if (drag.mode === 'move') {
        if (!drag.moved) return;
        const o = drag.o;
        o.x = q.x + drag.dx;
        o.y = softSnapY(drag, q.y + drag.dy, e.timeStamp);
        constrain(o);
        canvas.style.cursor = 'grabbing';
        trashEl.classList.add('show');
        trashEl.classList.toggle('hot', overTrash(e));
      } else if (drag.mode === 'none') {
        return;
      } else if (drag.mode === 'vertex') {
        const o = drag.o;
        o.pts[drag.i] = toLocal(o, V(clamp(q.x, 0, TABLE_W), clamp(q.y, 0, TABLE_H)));
        canvas.style.cursor = 'grabbing';
      } else if (drag.mode === 'pan') {
        view.ox = drag.ox + sp.x - drag.sp.x;
        view.oy = drag.oy + sp.y - drag.sp.y;
        clampView();
        canvas.style.cursor = 'grabbing';
      } else {
        const o = drag.o;
        const a = angOf(sub(q, V(o.x, o.y)));
        o.angle = wrap(e.shiftKey ? Math.round(a / 15) * 15 : Math.round(a));
      }
      syncPanel();
      requestDraw();
    });

    const end = e => {
      pointers.delete(e.pointerId);
      if (pinch) {
        if (pointers.size < 2) { pinch = null; saveSoon(); }
        return;
      }
      if (!drag) return;
      const d = drag;
      drag = null;
      canvas.style.cursor = 'default';
      const dropInTrash = d.mode === 'move' && d.moved && trashEl.classList.contains('show') && overTrash(e);
      trashEl.classList.remove('show', 'hot');
      if (dropInTrash) { removeObj(d.o.id); return; }
      if ((d.mode === 'pan' || d.mode === 'none') && !d.moved && e.button === 0) select(null);
      if (d.mode === 'move' || d.mode === 'rotate' || d.mode === 'vertex') save();
      requestDraw();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    canvas.addEventListener('contextmenu', e => e.preventDefault()); // right button is for moving the view
    canvas.addEventListener('dblclick', () => { if (drawing) finishDraw(false); });
    window.addEventListener('keydown', e => {
      if (e.code === 'Space' && !/INPUT|SELECT|TEXTAREA|BUTTON/.test(document.activeElement.tagName)) {
        e.preventDefault();
        if (!spaceDown) { spaceDown = true; canvas.style.cursor = 'grab'; }
      }
    });
    window.addEventListener('keyup', e => { if (e.code === 'Space') { spaceDown = false; canvas.style.cursor = 'default'; } });

    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      // trackpad pinch arrives as ctrl+wheel with small steps
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      applyScale(f, screenPos(e));
    }, { passive: false });

    window.addEventListener('keydown', e => {
      if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (drawing) {
        if (e.key === 'Escape') { e.preventDefault(); stopDraw(); return; }
        if (e.key === 'Enter') { e.preventDefault(); finishDraw(false); return; }
        if (e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) {
          e.preventDefault(); drawing.pts.pop(); requestDraw(); return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
      const o = selected();
      const center = V(view.cw / 2, view.ch / 2);
      if (e.key === '+' || e.key === '=') { applyScale(1.15, center); return; }
      if (e.key === '-') { applyScale(1 / 1.15, center); return; }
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
      saveSoon();
      requestDraw();
    });
  }

  function freeSpot() {
    const c = V((view.cw / 2 - view.ox) / view.s, (view.ch / 2 - view.oy) / view.s);
    if (bench()) {
      const xs = objs().map(o => o.x);
      for (let k = 0; k < 40; k++) {
        const x = c.x + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 60;
        if (xs.every(v => Math.abs(v - x) > 50)) return V(x, AXIS);
      }
      return V(c.x, AXIS);
    }
    const n = objs().length;
    return V(c.x + ((n * 37) % 120) - 60, c.y + ((n * 53) % 100) - 50);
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
  function duplicateObj(o) {
    const copy = JSON.parse(JSON.stringify(o));
    delete copy.id; delete copy.type; delete copy.x; delete copy.y; delete copy.angle;
    const off = 30 / Math.min(1, view.s);
    return addObj(o.type, o.x + off, o.y + off, o.angle, copy);
  }
  function removeObj(id) {
    state[state.mode] = objs().filter(o => o.id !== id);
    if (selId === id) selId = null;
    save();
    renderPanel();
    requestDraw();
  }
  function clearAll(ask) {
    if (!objs().length) return;
    if (ask && !window.confirm(t('confirm.clearAll'))) return;
    state[state.mode] = [];
    selId = null;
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
    if (view.cw) fitView();
  }

  // ---------- on-table controls: edit bar, zoom, trash ----------
  let editBar, trashEl, zoomLabel;
  const ICONS = {
    rotL: '<path d="M4 9a8 8 0 1 1 1.5 7.5"/><path d="M4 4v5h5"/>',
    rotR: '<path d="M20 9a8 8 0 1 0-1.5 7.5"/><path d="M20 4v5h-5"/>',
    smaller: '<path d="M5 12h14"/>',
    bigger: '<path d="M12 5v14M5 12h14"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  };
  const svg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;

  function iconBtn(key, titleKey, fn, extraCls) {
    const b = document.createElement('button');
    b.className = 'ibtn' + (extraCls ? ' ' + extraCls : '');
    b.innerHTML = svg(key);
    b.dataset.i18nTitle = titleKey;
    b.addEventListener('click', e => { e.stopPropagation(); fn(); });
    return b;
  }

  function buildOverlay() {
    editBar = document.createElement('div');
    editBar.className = 'editbar';
    const withSel = fn => () => { const o = selected(); if (o) fn(o); };
    editBar.append(
      iconBtn('rotL', 'act.rotateLeft', withSel(o => rotateObj(o, 15))),
      iconBtn('rotR', 'act.rotateRight', withSel(o => rotateObj(o, -15))),
      iconBtn('smaller', 'act.smaller', withSel(o => resizeObj(o, 1 / 1.2)), 'size-btn'),
      iconBtn('bigger', 'act.bigger', withSel(o => resizeObj(o, 1.2)), 'size-btn'),
      iconBtn('copy', 'act.duplicate', withSel(duplicateObj)),
      iconBtn('trash', 'act.delete', withSel(o => removeObj(o.id)), 'danger')
    );
    stage.appendChild(editBar);

    const tools = document.getElementById('stageTools');
    zoomLabel = document.createElement('button');
    zoomLabel.className = 'zoom-label';
    zoomLabel.dataset.i18nTitle = 'act.fit';
    zoomLabel.addEventListener('click', fitView);
    const center = () => V(view.cw / 2, view.ch / 2);
    const zoomGroup = document.createElement('div');
    zoomGroup.className = 'tool-group';
    zoomGroup.append(
      iconBtn('smaller', 'act.zoomOut', () => { const c = center(); zoomAt(1 / 1.25, c.x, c.y); }),
      zoomLabel,
      iconBtn('bigger', 'act.zoomIn', () => { const c = center(); zoomAt(1.25, c.x, c.y); }),
      iconBtn('fit', 'act.fit', fitView)
    );
    const editGroup = document.createElement('div');
    editGroup.className = 'tool-group';
    editGroup.append(iconBtn('undo', 'act.undo', undo), iconBtn('share', 'act.share', () => NO.app.shareLink('ljus', { mode: state.mode, objs: objs() })), iconBtn('trash', 'act.deleteAll', () => clearAll(true), 'danger'));
    tools.append(zoomGroup, editGroup);

    trashEl = document.createElement('div');
    trashEl.className = 'trash-zone';
    trashEl.innerHTML = svg('trash') + '<span data-i18n="hint.trash"></span>';
    stage.appendChild(trashEl);
    NO.i18n.apply(stage);
  }

  function updateOverlay() {
    if (zoomLabel) zoomLabel.textContent = Math.round(view.s / tableScale() * 100) + ' %';
    const o = selected();
    if (!editBar) return;
    if (!o || drawing || (drag && (drag.mode === 'move' || drag.mode === 'rotate' || drag.mode === 'vertex') && drag.moved) || pinch) { editBar.classList.remove('show'); return; }
    editBar.querySelectorAll('.size-btn').forEach(b => { b.disabled = o.type === 'laser'; });
    const e = extent(o) * view.s;
    const sx = view.ox + o.x * view.s, sy = view.oy + o.y * view.s;
    const bw = editBar.offsetWidth || 240, bh = editBar.offsetHeight || 44;
    let top = sy - e - bh - 16;
    if (top < 60) top = sy + e + 16;
    editBar.style.left = clamp(sx - bw / 2, 8, view.cw - bw - 8) + 'px';
    editBar.style.top = clamp(top, 56, view.ch - bh - 8) + 'px';
    editBar.classList.add('show');
  }

  // ---------- undo ----------
  const history = [];
  let lastSaved = null;
  function undo() {
    if (!history.length) return;
    const prev = history.pop();
    const keepMode = state.mode;
    state = JSON.parse(prev);
    state.mode = keepMode;
    lastSaved = JSON.stringify(state);
    store.set('no.light.v2', lastSaved);
    if (!objs().some(o => o.id === selId)) selId = null;
    renderPanel();
    requestDraw();
  }

  // ---------- draw your own glass or mirror ----------
  let drawing = null; // { type, pts: [world points], hover }
  let drawHintEl = null;
  function startDraw(type) {
    drawing = { type, pts: [], hover: null };
    selId = null;
    renderPanel();
    if (!drawHintEl) {
      drawHintEl = document.createElement('div');
      drawHintEl.className = 'draw-hint';
      stage.appendChild(drawHintEl);
    }
    drawHintEl.innerHTML = '';
    const txt = document.createElement('span');
    txt.textContent = t(type === 'shapeglass' ? 'hint.drawGlass' : 'hint.drawMirror');
    const done = document.createElement('button'); done.className = 'btn small primary'; done.textContent = t('act.done');
    done.addEventListener('click', () => finishDraw(false));
    const cancel = document.createElement('button'); cancel.className = 'btn small'; cancel.textContent = t('act.cancel');
    cancel.addEventListener('click', stopDraw);
    drawHintEl.append(txt, done, cancel);
    drawHintEl.classList.add('show');
    canvas.style.cursor = 'crosshair';
    requestDraw();
  }
  function stopDraw() {
    drawing = null;
    if (drawHintEl) drawHintEl.classList.remove('show');
    canvas.style.cursor = 'default';
    requestDraw();
  }
  // Hold Shift for 15° steps; the point also stays on the table.
  function drawSnap(q, e) {
    let p = V(clamp(q.x, 0, TABLE_W), clamp(q.y, 0, TABLE_H));
    const last = drawing.pts[drawing.pts.length - 1];
    if (e.shiftKey && last) {
      const d = sub(p, last), a = Math.round(angOf(d) / 15) * 15;
      p = add(last, mul(dirOf(a), len(d)));
    }
    return p;
  }
  function drawClick(q, e) {
    const p = drawSnap(q, e), pts = drawing.pts;
    const minPts = drawing.type === 'shapeglass' ? 3 : 2;
    if (pts.length >= minPts && len(sub(p, pts[0])) * view.s < 12) { finishDraw(true); return; } // clicked the first point: close
    if (pts.length && len(sub(p, pts[pts.length - 1])) * view.s < 4) return; // ignore double clicks
    pts.push(p);
    requestDraw();
  }
  function finishDraw(closed) {
    if (!drawing) return;
    const { type, pts } = drawing;
    const minPts = type === 'shapeglass' ? 3 : 2;
    if (pts.length < minPts) { stopDraw(); return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const local = pts.map(p => V(p.x - cx, p.y - cy)); // angle 0: local = world - centre
    stopDraw();
    addObj(type, cx, cy, 0, type === 'shapemirror' ? { pts: local, closed } : { pts: local });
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
      shapeglass: `<path d="M4 18L7 6L15 4L20 12L13 20Z" ${glass}/><circle cx="4" cy="18" r="1.6" fill="#fff"/><circle cx="7" cy="6" r="1.6" fill="#fff"/><circle cx="15" cy="4" r="1.6" fill="#fff"/><circle cx="20" cy="12" r="1.6" fill="#fff"/>`,
      shapemirror: `<path d="M3 17L9 7L15 15L21 6" ${silver}/><circle cx="3" cy="17" r="1.6" fill="#fff"/><circle cx="21" cy="6" r="1.6" fill="#fff"/>`,
      screen: `<rect x="10" y="3" width="4" height="18" rx="1" fill="#e9edf2"/>`,
      ruler: `<rect x="2" y="8" width="20" height="8" rx="1" fill="#ffd23f"/><path d="M5 8v3M8 8v2M11 8v3M14 8v2M17 8v3M20 8v2" stroke="#3c2d00" stroke-width="1"/>`
    };
    return `<svg viewBox="0 0 24 24">${ico[type]}</svg>`;
  }

  // Drag a thing from the list and drop it where you want it on the table.
  // A plain click (or a tap on a phone) puts it in the middle of the view.
  function bindToolDrag(b, type) {
    b.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' || e.button !== 0) return; // phones: tap to add, so the list can scroll
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      const start = V(e.clientX, e.clientY);
      let ghost = null;
      const move = ev => {
        if (!ghost && len(sub(V(ev.clientX, ev.clientY), start)) > 6) {
          ghost = document.createElement('div');
          ghost.className = 'drag-ghost';
          ghost.innerHTML = b.querySelector('.ico').innerHTML;
          document.body.appendChild(ghost);
        }
        if (ghost) { ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px'; }
      };
      const finish = (ev, cancelled) => {
        b.removeEventListener('pointermove', move);
        b.removeEventListener('pointerup', up);
        b.removeEventListener('pointercancel', cancel);
        if (cancelled) { if (ghost) ghost.remove(); return; }
        if (!ghost) { addObj(type); return; }
        ghost.remove();
        const r = canvas.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
          const q = toWorld(ev);
          addObj(type, q.x, q.y);
        }
      };
      const up = ev => finish(ev, false);
      const cancel = ev => finish(ev, true);
      b.addEventListener('pointermove', move);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', cancel);
    });
    // keyboard and touch
    b.addEventListener('click', e => { if (e.detail === 0 || e.pointerType === 'touch' || b._touch) addObj(type); b._touch = false; });
    b.addEventListener('pointerup', e => { if (e.pointerType === 'touch') b._touch = true; });
  }

  function renderToolbox() {
    const tb = document.getElementById('toolbox');
    tb.innerHTML = '';
    GROUPS.forEach(([key, types]) => {
      const h = document.createElement('h4');
      h.textContent = t(key);
      tb.appendChild(h);
      const grid = document.createElement('div');
      grid.className = 'tool-grid';
      tb.appendChild(grid);
      types.forEach(type => {
        const b = document.createElement('button');
        b.className = 'tool';
        b.innerHTML = `<span class="ico">${icon(type)}</span><span></span>`;
        b.lastChild.textContent = t('obj.' + type);
        if (type === 'shapeglass' || type === 'shapemirror') b.addEventListener('click', () => startDraw(type));
        else bindToolDrag(b, type);
        grid.appendChild(b);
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
    // value box: shows the number and lets you type an exact value
    const val = el('span', 'val');
    const num = el('input', 'num');
    num.type = 'text'; // plain box: just type the number (no up/down arrows)
    num.inputMode = 'decimal';
    num.autocomplete = 'off';
    num.addEventListener('focus', () => num.select());
    num.addEventListener('mouseup', e => e.preventDefault()); // keep the selection after the click
    num.setAttribute('aria-label', t(labelKey));
    val.append(num);
    if (unit && unit.trim()) val.append(el('span', 'unit', unit.trim()));
    lab.append(name, val);
    const inp = el('input');
    inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step;
    inp.dataset.key = key;
    const fmt = v => (Number.isInteger(step) ? String(Math.round(v)) : v.toFixed(step < 0.1 ? 2 : 1));
    const show = () => {
      const v = toShow(o[key]);
      inp.value = v;
      if (document.activeElement !== num) num.value = fmt(v);
    };
    const typed = commit => {
      let v = parseFloat(String(num.value).replace(',', '.'));
      if (isNaN(v)) { if (commit) show(); return; }
      v = key === 'angle' ? wrap(v) : clamp(v, min, max); // 370° -> 10°, -10° -> 350°
      o[key] = fromShow(v);
      if (key === 'n') o.material = 'custom';
      constrain(o);
      inp.value = toShow(o[key]);
      if (commit) { num.value = fmt(toShow(o[key])); save(); }
      syncPanel();
      requestDraw();
    };
    num.addEventListener('input', () => typed(false));
    num.addEventListener('change', () => typed(true));
    num.addEventListener('keydown', e => { if (e.key === 'Enter') num.blur(); });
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
      const col = o.type === 'filter' ? filterRGB(name) : COLORS[name] == null ? whiteRGB(WHITE_KIND[name] || 'daylight') : wlRGB(COLORS[name]);
      b.style.background = WHITE_KIND[name] ? `radial-gradient(circle at 35% 35%, #fff, ${rgba(col, 1)} 70%)` : rgba(col, 1);
      if (WHITE_KIND[name]) b.style.boxShadow = '0 0 0 1px var(--border), inset 0 0 0 1px rgba(0,0,0,0.15)';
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
      const chk2 = el('label', 'check');
      const cb2 = el('input'); cb2.type = 'checkbox'; cb2.checked = !!state.showWeak;
      cb2.addEventListener('change', () => { state.showWeak = cb2.checked; save(); requestDraw(); });
      chk2.append(cb2, el('span', null, t('opt.weak')));
      panel.append(chk2);
      const row = el('div', 'row');
      const clear = el('button', 'btn small danger', t('act.deleteAll'));
      clear.addEventListener('click', () => clearAll(true));
      const reset = el('button', 'btn small', t('act.reset'));
      reset.addEventListener('click', () => { state[state.mode] = defaultScene(state.mode); selId = null; save(); renderPanel(); fitView(); });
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
    basic.push(rangeField(o, 'x', 'prop.posX', 0, TABLE_W / CM, 0.5, cmShow, cmSet, ' cm'));
    basic.push(rangeField(o, 'y', 'prop.posY', 0, TABLE_H / CM, 0.5, cmShow, cmSet, ' cm'));
    basic.push(rangeField(o, 'angle', 'prop.angle', 0, 359, 1, v => v, v => v, '°'));

    switch (o.type) {
      case 'laser':
        basic.push(swatchField(o, 'prop.color', ['red', 'yellow', 'green', 'blue', 'violet', 'white']));
        basic.push(rangeField(o, 'power', 'prop.power', 5, 100, 1, v => Math.round(v * 100), v => v / 100, ' %'));
        break;
      case 'lamp':
        basic.push(swatchField(o, 'prop.color', ['white', 'warm', 'led', 'red', 'yellow', 'green', 'blue', 'violet']));
        basic.push(el('div', 'help', t('info.whites')));
        basic.push(rangeField(o, 'power', 'prop.power', 5, 100, 1, v => Math.round(v * 100), v => v / 100, ' %'));
        basic.push(selectField(o, 'beam', 'prop.beam', [['parallel', 'beam.parallel'], ['point', 'beam.point']]));
        basic.push(rangeField(o, 'rays', 'prop.rays', 1, 25, 1, v => v, v => v, ''));
        if (o.beam === 'point') basic.push(rangeField(o, 'spread', 'prop.spread', 5, 170, 1, v => v, v => v, '°'));
        else basic.push(rangeField(o, 'size', 'prop.size', 3, 60, 1, cmShow, cmSet, ' cm'));
        break;
      case 'filter':
        basic.push(swatchField(o, 'prop.color', ['red', 'yellow', 'green', 'blue']));
        basic.push(rangeField(o, 'size', 'prop.size', 3, 60, 1, cmShow, cmSet, ' cm'));
        break;
      case 'concave': case 'convex': case 'lens': case 'dlens':
        basic.push(rangeField(o, 'focal', 'prop.focal', 5, 60, 0.5, cmShow, cmSet, ' cm'));
        basic.push(rangeField(o, 'size', 'prop.size', 3, 60, 1, cmShow, cmSet, ' cm'));
        break;
      case 'block':
        basic.push(rangeField(o, 'w', 'prop.width', 3, 80, 1, cmShow, cmSet, ' cm'));
        basic.push(rangeField(o, 'h', 'prop.height', 3, 80, 1, cmShow, cmSet, ' cm'));
        break;
      case 'prism':
        basic.push(rangeField(o, 'size', 'prop.size', 3, 60, 1, cmShow, cmSet, ' cm'));
        break;
      case 'semicircle':
        basic.push(rangeField(o, 'size', 'prop.size', 3, 40, 1, cmShow, cmSet, ' cm'));
        break;
      case 'ruler':
        basic.push(rangeField(o, 'size', 'prop.length', 1, TABLE_W / CM, 0.5, cmShow, cmSet, ' cm'));
        break;
      case 'shapeglass': case 'shapemirror':
        break; // size: use the + / − buttons or the scroll wheel; shape: drag the corner dots
      default:
        basic.push(rangeField(o, 'size', 'prop.size', 3, 60, 1, cmShow, cmSet, ' cm'));
    }
    if (o.type === 'mirror' || o.type === 'concave' || o.type === 'convex' || o.type === 'shapemirror') {
      if (!o.coating) o.coating = 'aluminium';
      basic.push(selectField(o, 'coating', 'prop.coating',
        [['aluminium', 'coat.aluminium'], ['silver', 'coat.silver'], ['gold', 'coat.gold'], ['copper', 'coat.copper']]));
      basic.push(el('div', 'help', t('info.coating')));
    }
    if (isShape(o)) panel.append(el('p', null, t('hint.shapeEdit')));
    if ('n' in o) {
      basic.push(selectField(o, 'material', 'prop.material',
        [['glass', 'mat.glass'], ['flint', 'mat.flint'], ['quartz', 'mat.quartz'], ['acrylic', 'mat.acrylic'], ['water', 'mat.water'], ['diamond', 'mat.diamond'], ['custom', 'mat.custom']],
        m => { if (MATERIALS[m]) o.n = MATERIALS[m]; }));
      more.push(rangeField(o, 'n', 'prop.refIndex', 1, 2.5, 0.01, v => v, v => v, ''));
    }
    basic.forEach(f => panel.append(f));
    if (more.length) panel.append(moreBox(more));
    panel._fields = basic.concat(more);

    const row = el('div', 'row');
    const dup = el('button', 'btn small', t('act.duplicate'));
    dup.addEventListener('click', () => duplicateObj(o));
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
    Object.keys(DEFAULTS[o.type]).forEach(k => { out[k] = k === 'pts' ? o.pts.map(p => ({ x: +(p.x / CM).toFixed(1), y: +(p.y / CM).toFixed(1) })) : PROP_CM.includes(k) ? +(o[k] / CM).toFixed(1) : o[k]; });
    return out;
  }
  function applyProps(o, props) {
    if (!props) return;
    Object.keys(props).forEach(k => {
      if (!(k in DEFAULTS[o.type])) return;
      let v = props[k];
      if (k === 'pts') { if (!Array.isArray(v)) return; v = v.map(p => V(Number(p.x) * CM, Number(p.y) * CM)); }
      if (PROP_CM.includes(k)) v = clamp(Number(v), 2, 60) * CM;
      if (k === 'n') v = clamp(Number(v), 1, 3);
      if (k === 'material' && MATERIALS[v]) o.n = MATERIALS[v];
      if (k === 'color' && !(v in COLORS)) return;
      o[k] = v;
    });
  }

  NO.lab = {
    id: 'light',
    _trace: () => trace(objs()), // for testing the physics
    _view: () => Object.assign({}, view), // for testing interaction
    describe() {
      const tr = trace(objs());
      return {
        lab: 'Light lab (Ljuslabbet)',
        mode: state.mode === 'bench' ? 'straight line: an optical axis at y = 50 cm with a ruler; objects can be placed anywhere' : 'free table: objects can be anywhere',
        table: 'the table is 200 cm x 100 cm: x from 0 to 200, y from 0 to 100; light stops at the table edge',
        coordinates: 'x and y in cm from the top-left corner of the 200 x 100 cm table, y grows downward. angle in degrees, counter-clockwise, 0 = pointing right, 90 = up. For mirrors, lenses, filters and screens the angle is the direction of the surface normal (0 means the surface stands vertically).',
        object_types: {
          laser: 'one narrow beam; color: red, yellow, green, blue, violet, white; power: brightness 0.05-1',
          lamp: 'several rays; color: white (daylight), warm (light bulb, 2700 K), led (white LED), red, yellow, green, blue, violet; beam: parallel or point; rays: 1-25; power: brightness 0.05-1; spread (degrees, point beam); size (cm, parallel beam)',
          mirror: 'flat mirror; size; coating: aluminium (91 %), silver (97 %), gold or copper (reflect red/yellow, absorb blue)', concave: 'concave mirror; focal (cm); size', convex: 'convex mirror; focal; size',
          splitter: 'half-silvered mirror: half reflects, half passes', lens: 'converging lens; focal; size', dlens: 'diverging lens; focal; size',
          block: 'glass block; w, h (cm); material: glass (BK7 crown), flint (SF11), quartz, acrylic, water, diamond; n', prism: 'triangular prism; size; material; n',
          semicircle: 'half-circle glass; size = radius; material; n', filter: 'colour filter; color: red, yellow, green, blue', screen: 'screen that catches light; size', ruler: 'measuring ruler, light passes through; size = length',
          shapeglass: 'glass shape drawn by the student; pts = corner points in cm relative to x,y; material; n', shapemirror: 'mirror shape drawn by the student (silver on both sides); pts; closed'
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
            x: { type: 'number', description: 'cm from the left (0-200)' },
            y: { type: 'number', description: 'cm from the top (0-100). The optical axis on the straight-line mode is at 50.' },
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
        case 'clear_table': clearAll(false); return 'Cleared';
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
    lastSaved = JSON.stringify(state);
    const shared = NO.app.readShared('ljus');
    if (shared && Array.isArray(shared.objs)) {
      const mode = shared.mode === 'free' ? 'free' : 'bench';
      shared.objs.forEach(o => { if (DEFAULTS[o.type]) { o.id = 'o' + nextId++; constrain(o); } });
      state.mode = mode;
      state[mode] = shared.objs.filter(o => DEFAULTS[o.type]);
      save();
    }
    readTheme();
    renderToolbox();
    buildOverlay();
    buildZoomSlider();
    NO.app.tip(stage, 'tip.light', 'no.tip.light2');
    bindCanvas();
    document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
    setMode(state.mode);
    new ResizeObserver(resize).observe(stage);
    NO.app.onTheme(() => { readTheme(); requestDraw(); });
    NO.i18n.onChange(() => { renderToolbox(); renderPanel(); NO.i18n.apply(stage); requestDraw(); });
  });
})();
