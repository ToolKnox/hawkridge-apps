import ManifoldModule from './manifold.js';
// ---- core.mjs
// ToothRun core: settings, gear and sprocket arithmetic, checks and the dimension table. No DOM, no geometry
// kernel; tested in Node. Formulas and their worked examples: KHK Gear Technical Reference (gear maker),
// IS 2403:1991 = ISO 606:1982 (chains and sprockets). See data/toothrun/sources.json.
const TR_VERSION = '1.0.0';
const TR_APP = 'ToothRun';

// KHK Table 3.1 basic rack, in modules: addendum 1, dedendum 1.25, clearance 0.25, root fillet radius 0.38.
const BASIC_RACK = Object.freeze({ ha: 1, hf: 1.25, c: 0.25, rho: 0.38 });
const PRESSURE_ANGLES = Object.freeze([14.5, 17.5, 20]);       // KHK 3.1: usually 20, also 14.5 or 17.5
const PRINT_LINE = 0.45;                                        // Prusa KB: one perimeter of a 0.4 mm nozzle
const SLIP_FIT = 0.2;                                           // Makelab: slip fit 0.2-0.3 mm per side (FDM)
const PRESS_FIT = 0.1;                                          // Makelab: press fit 0.1-0.15 mm per side (FDM)
const FLANK_DEFAULT = SLIP_FIT / 2;                             // each flank of each gear: 0.2 mm per side between two printed gears
// IS 2403:1991 Table 1 (= ISO 606:1982): pitch p, roller diameter d1 max, width between inner plates b1 min (mm).
const CHAINS = Object.freeze([
  { id: '05B', p: 8.00, d1: 5.00, b1: 3.00 },
  { id: '06B', p: 9.525, d1: 6.35, b1: 5.72 },
  { id: '08A', p: 12.70, d1: 7.95, b1: 7.85 },
  { id: '08B', p: 12.70, d1: 8.51, b1: 7.75 },
  { id: '10A', p: 15.875, d1: 10.16, b1: 9.40 },
  { id: '10B', p: 15.875, d1: 10.16, b1: 9.65 },
  { id: '12A', p: 19.05, d1: 11.91, b1: 12.57 },
  { id: '12B', p: 19.05, d1: 12.07, b1: 11.68 },
  { id: '16A', p: 25.40, d1: 15.88, b1: 15.75 },
  { id: '16B', p: 25.40, d1: 15.88, b1: 17.02 }
].map(Object.freeze));
const chainById = id => CHAINS.find(c => c.id === id) || null;

const TYPES = Object.freeze(['spur', 'helical', 'rack', 'sprocket', 'internal']);
const TYPE_INFO = Object.freeze({
  spur: { label: 'Spur gears', parts: ['a', 'b'] },
  helical: { label: 'Helical gears', parts: ['a', 'b'] },
  rack: { label: 'Rack and pinion', parts: ['a', 'rack'] },
  sprocket: { label: 'Chain sprocket', parts: ['sprocket'] },
  internal: { label: 'Internal gear', parts: ['a', 'ring'], pro: true }
});
const PART_NAMES = Object.freeze({ a: 'Gear A', b: 'Gear B', rack: 'Rack', sprocket: 'Sprocket', ring: 'Ring gear' });

const RANGES = Object.freeze({
  m: { min: 0.5, max: 10, step: 0.05, prec: 0.001, def: 2, label: 'Module m (mm)' },
  z1: { min: 6, max: 200, step: 1, def: 15, label: 'Teeth, gear A', int: true },
  z2: { min: 6, max: 200, step: 1, def: 30, label: 'Teeth, gear B', int: true },
  x1: { min: -0.5, max: 1, step: 0.01, prec: 1e-5, def: 0, label: 'Profile shift x, A' },
  x2: { min: -0.5, max: 1, step: 0.01, prec: 1e-5, def: 0, label: 'Profile shift x, B' },
  beta: { min: 5, max: 45, step: 0.5, prec: 1e-4, def: 20, label: 'Helix angle β (°)' },
  width: { min: 1, max: 100, step: 0.5, prec: 0.01, def: 8, label: 'Face width (mm)' },
  bore1: { min: 0, max: 200, step: 0.1, def: 5, label: 'Bore, A (mm)' },
  flat1: { min: 0, max: 200, step: 0.1, def: 0, label: 'Across flat, A (0 = round)' },
  bore2: { min: 0, max: 400, step: 0.1, def: 5, label: 'Bore, B (mm)' },
  flat2: { min: 0, max: 400, step: 0.1, def: 0, label: 'Across flat, B (0 = round)' },
  flank: { min: 0, max: 0.5, step: 0.01, def: FLANK_DEFAULT, label: 'Flank clearance, each flank (mm)' },
  boreFit: { min: 0, max: 0.5, step: 0.01, def: PRESS_FIT, label: 'Bore fit, each side (mm)' },
  rackTeeth: { min: 3, max: 200, step: 1, def: 12, label: 'Rack teeth', int: true },
  rackBody: { min: 1, max: 50, step: 0.5, prec: 0.01, def: 4, label: 'Rack body under the teeth (mm)' },
  sz: { min: 9, max: 150, step: 1, def: 17, label: 'Sprocket teeth', int: true },
  tip: { min: 0, max: 1, step: 0.05, def: 0.5, label: 'Tip diameter, 0 = ISO min … 1 = ISO max' },
  ringZ: { min: 12, max: 300, step: 1, def: 40, label: 'Ring gear teeth', int: true },
  ringX: { min: -0.5, max: 1, step: 0.01, prec: 1e-5, def: 0, label: 'Profile shift x, ring' },
  rim: { min: 1, max: 50, step: 0.5, def: 4, label: 'Ring wall outside the teeth (mm)' }
});
const DEFAULTS = Object.freeze({
  type: 'spur', alpha: 20, hand: 'right', herringbone: false, chain: '06B', gap: 'max',
  ...Object.fromEntries(Object.entries(RANGES).map(([k, r]) => [k, r.def]))
});
const trRound = (v, step) => Math.round(v / step) * step;
// Clamps every number to its range, picks the allowed choice, and says what it changed.
function normalizeSettings(input = {}) {
  const s = { ...DEFAULTS }, notes = [];
  for (const [k, r] of Object.entries(RANGES)) {
    let v = Number(input[k]);
    if (input[k] === undefined || input[k] === '' || !Number.isFinite(v)) { s[k] = r.def; continue; }
    if (r.int) v = Math.round(v); else v = Number(trRound(v, r.prec ?? r.step).toFixed(6));
    if (v < r.min || v > r.max) { notes.push(`${r.label} is kept between ${r.min} and ${r.max}.`); v = Math.min(r.max, Math.max(r.min, v)); }
    s[k] = v;
  }
  if (TYPES.includes(input.type)) s.type = input.type;
  if (PRESSURE_ANGLES.includes(Number(input.alpha))) s.alpha = Number(input.alpha);
  if (input.hand === 'left' || input.hand === 'right') s.hand = input.hand;
  s.herringbone = input.herringbone === true;
  if (chainById(input.chain)) s.chain = input.chain;
  if (input.gap === 'min' || input.gap === 'max') s.gap = input.gap;
  for (const [b, f] of [['bore1', 'flat1'], ['bore2', 'flat2']]) if (s[f] > 0 && s[f] >= s[b]) { notes.push('The width across a flat must be smaller than its bore; the flat is left off.'); s[f] = 0; }
  return { settings: s, notes };
}

// ---- involute arithmetic -------------------------------------------------------------------------------------
const DEG = Math.PI / 180;
const inv = a => Math.tan(a) - a;
// Inverse of the involute function (Newton from a cube-root start); |error| < 1e-14 rad.
function invInverse(v) {
  if (!(v >= 0)) throw new Error('The involute function is not defined for a negative value.');
  if (v === 0) return 0;
  let a = Math.min(1.4, Math.cbrt(3 * v));
  for (let i = 0; i < 60; i++) {
    const t = Math.tan(a), f = t - a - v, df = t * t;
    const step = f / df;
    a -= step;
    if (a <= 0) a = 1e-6;
    if (a >= Math.PI / 2) a = Math.PI / 2 - 1e-6;
    if (Math.abs(step) < 1e-15) break;
  }
  return a;
}

// KHK K(f) / K(f, β) for the span number (Tables 5.10 and 5.11, note 1).
function spanTeeth(z, xn, alphaN, beta = 0) {
  const f = xn / z, cb = Math.cos(beta), sb = Math.sin(beta), tn = Math.tan(alphaN);
  const alphaT = Math.atan(tn / cb);
  let K;
  if (beta === 0) K = (1 / Math.PI) * ((1 / Math.cos(alphaN)) * Math.sqrt((1 + 2 * f) ** 2 - Math.cos(alphaN) ** 2) - inv(alphaN) - 2 * f * tn);
  else { const q = cb * cb + tn * tn; K = (1 / Math.PI) * ((1 + sb * sb / q) * Math.sqrt(q * (1 / cb + 2 * f) ** 2 - 1) - inv(alphaT) - 2 * f * tn); }
  const kth = z * K + 0.5;
  return { kth, k: Math.max(1, Math.min(z - 1, Math.round(kth))) };
}
// Span measurement over k teeth (KHK Tables 5.10 / 5.11), without and with the print allowance (each flank a).
function spanMeasurement(z, k, mn, xn, alphaN, beta = 0) {
  const alphaT = Math.atan(Math.tan(alphaN) / Math.cos(beta));
  return mn * Math.cos(alphaN) * (Math.PI * (k - 0.5) + z * inv(alphaT)) + 2 * xn * mn * Math.sin(alphaN);
}
// Crest width (tip thickness, transverse trArc) of an external tooth thinned by `flank` on each flank (normal).
function crestWidth(g, ra, flank) {
  const r = g.d / 2, rb = g.db / 2;
  if (ra <= rb) return Infinity;
  const psi = (Math.PI / 2 + 2 * g.xn * Math.tan(g.alphaN)) / g.z;    // half tooth angle at the reference circle
  const dTh = flank / (Math.cos(g.alphaN) * Math.cos(g.beta)) / r;   // the allowance as an angle (rack shift / r)
  const th = psi + inv(g.alphaT) - inv(Math.acos(rb / ra)) - dTh;
  return 2 * ra * th;
}
const undercutLimit = (z, alphaT, beta = 0) => 1 - (z / (2 * Math.cos(beta))) * Math.sin(alphaT) ** 2; // KHK (3.10), transverse

// The pair: spur / helical (KHK Tables 4.3, 4.9), rack (4.5), internal (4.6). Returns gear data, pair data,
// the dimension table rows and the checks. Throws nothing; problems block a build, warnings do not.
function designPair(settings) {
  const s = normalizeSettings(settings).settings;
  const problems = [], warnings = [], notes = [];
  const alphaN = s.alpha * DEG, mn = s.m;
  if (s.type === 'sprocket') return designSprocket(s);
  const beta = s.type === 'helical' ? s.beta * DEG : 0;
  const cb = Math.cos(beta), alphaT = Math.atan(Math.tan(alphaN) / cb), mt = mn / cb;
  const out = { type: s.type, settings: s, mn, mt, alphaN, alphaT, beta, problems, warnings, notes, parts: {} };
  const ext = (z, xn, ha, df) => {
    const d = z * mt, db = d * Math.cos(alphaT), da = d + 2 * ha;
    const g = { z, mn, mt, alphaN, alphaT, beta, xn, d, db, da, df: df ?? da - 2 * (2.25 * mn), dw: null };
    g.s = (Math.PI / 2 + 2 * xn * Math.tan(alphaN)) * mn;                 // normal tooth thickness at the reference circle
    g.st = g.s / cb;                                                       // transverse
    g.sPrint = g.s - 2 * s.flank / Math.cos(alphaN);                       // after the flank clearance (a normal offset of each flank)
    const span = spanTeeth(z, xn, alphaN, beta);
    g.k = span.k; g.W = spanMeasurement(z, span.k, mn, xn, alphaN, beta); g.Wprint = g.W - 2 * s.flank;
    g.crest = crestWidth(g, da / 2, s.flank);
    g.xMin = undercutLimit(z, alphaT, beta);
    return g;
  };
  if (s.type === 'spur' || s.type === 'helical') {
    const { z1, z2, x1, x2 } = s;
    const invW = 2 * Math.tan(alphaN) * (x1 + x2) / (z1 + z2) + inv(alphaT);
    const alphaW = invInverse(invW);
    const y = (z1 + z2) / (2 * cb) * (Math.cos(alphaT) / Math.cos(alphaW) - 1);
    const a = ((z1 + z2) / (2 * cb) + y) * mn;
    const ha1 = (1 + y - x2) * mn, ha2 = (1 + y - x1) * mn, h = (2.25 + y - (x1 + x2)) * mn;
    const A = ext(z1, x1, ha1), B = ext(z2, x2, ha2);
    A.df = A.da - 2 * h; B.df = B.da - 2 * h;
    A.dw = A.db / Math.cos(alphaW); B.dw = B.db / Math.cos(alphaW);
    out.parts.a = A; out.parts.b = B;
    out.pair = { a, alphaW, y, invW, ratio: z2 / z1 };
    const ea = (Math.sqrt((A.da / 2) ** 2 - (A.db / 2) ** 2) + Math.sqrt((B.da / 2) ** 2 - (B.db / 2) ** 2) - a * Math.sin(alphaW)) / (Math.PI * mt * Math.cos(alphaT));
    out.pair.contact = ea;
    const betaB = Math.atan(Math.tan(beta) * Math.cos(alphaT));
    out.pair.overlap = beta ? s.width * Math.sin(beta) / (Math.PI * mn) : 0;
    out.pair.betaB = betaB;
    // Backlash with every flank of both gears thinned by `flank` (normal): 4 × flank along the line of action.
    out.pair.jn = 4 * s.flank;
    out.pair.jt = out.pair.jn / (Math.cos(alphaW) * Math.cos(betaB));
    if (ea < 1) warnings.push(`Contact ratio ${ea.toFixed(2)} is below 1: a new tooth pair does not take over before the last one lets go. KHK: keep it at 1 or more (more teeth, smaller profile shift).`);
  } else if (s.type === 'rack') {
    const { z1, x1 } = s;
    const A = ext(z1, x1, (1 + x1) * mn, null);
    A.df = A.da - 2 * 2.25 * mn; A.dw = A.d;
    out.parts.a = A;
    const H = s.rackBody + 1.25 * mn;                                     // pitch line height above the rack's back
    const a = A.d / 2 + H + x1 * mn;                                      // KHK Table 4.5, mounting distance
    const L = s.rackTeeth * Math.PI * mt;
    out.parts.rack = { kind: 'rack', n: s.rackTeeth, p: Math.PI * mt, H, length: L, height: H + mn, mn, mt, alphaN, alphaT, beta, s: Math.PI * mn / 2, sPrint: Math.PI * mn / 2 - 2 * s.flank / Math.cos(alphaN) };
    const ea = (Math.sqrt((A.da / 2) ** 2 - (A.db / 2) ** 2) - (A.d / 2) * Math.sin(alphaT) + (mn - x1 * mn) / Math.sin(alphaT)) / (Math.PI * mt * Math.cos(alphaT));
    out.pair = { a, alphaW: alphaT, contact: ea, travel: Math.PI * A.d, jn: 4 * s.flank };
    out.pair.betaB = Math.atan(Math.tan(beta) * Math.cos(alphaT));
    out.pair.jt = out.pair.jn / (Math.cos(alphaT) * Math.cos(out.pair.betaB));
    if (ea < 1) warnings.push(`Contact ratio ${ea.toFixed(2)} is below 1. KHK: keep it at 1 or more.`);
  } else if (s.type === 'internal') {
    const z1 = s.z1, z2 = s.ringZ, x1 = s.x1, x2 = s.ringX;
    if (z2 - z1 < 6) { problems.push(`The ring needs at least 6 teeth more than the pinion (now ${z2 - z1}); with fewer the teeth cannot pass each other.`); }
    const dz = Math.max(1, z2 - z1);
    const invW = 2 * Math.tan(alphaN) * (x2 - x1) / dz + inv(alphaT);
    const alphaW = invInverse(Math.max(invW, 1e-9));
    const y = dz / 2 * (Math.cos(alphaT) / Math.cos(alphaW) - 1);
    const a = (dz / 2 + y) * mn;
    const A = ext(z1, x1, (1 + x1) * mn, null);
    A.df = A.da - 2 * 2.25 * mn; A.dw = A.db / Math.cos(alphaW);
    const d2 = z2 * mt, db2 = d2 * Math.cos(alphaT), ha2 = (1 - x2) * mn, da2 = d2 - 2 * ha2, df2 = da2 + 2 * 2.25 * mn;
    const R = { kind: 'internal', z: z2, mn, mt, alphaN, alphaT, beta, xn: x2, d: d2, db: db2, da: da2, df: df2, dw: db2 / Math.cos(alphaW), outer: df2 + 2 * s.rim };
    R.e = (Math.PI / 2 + 2 * x2 * Math.tan(alphaN)) * mn;               // space width at the reference circle
    R.ePrint = R.e + 2 * s.flank / Math.cos(alphaN);
    const span = spanTeeth(z2, -x2, alphaN, 0);
    R.k = span.k; R.W = spanMeasurement(z2, span.k, mn, x2, alphaN, 0); R.Wprint = R.W + 2 * s.flank;
    out.parts.a = A; out.parts.ring = R;
    if (da2 <= db2) problems.push(`The ring's tip circle (${da2.toFixed(2)} mm) is inside its base circle (${db2.toFixed(2)} mm), so its teeth have no involute there (KHK 4.2). Use a positive profile shift on the ring or more teeth.`);
    const ea = (Math.sqrt((A.da / 2) ** 2 - (A.db / 2) ** 2) - Math.sqrt(Math.max(0, (da2 / 2) ** 2 - (db2 / 2) ** 2)) + a * Math.sin(alphaW)) / (Math.PI * mt * Math.cos(alphaT));
    out.pair = { a, alphaW, y, invW, ratio: z2 / z1, contact: ea, jn: 4 * s.flank, betaB: 0 };
    out.pair.jt = out.pair.jn / Math.cos(alphaW);
    if (ea < 1) warnings.push(`Contact ratio ${ea.toFixed(2)} is below 1. KHK: keep it at 1 or more.`);
  }
  // Checks shared by the external gears.
  for (const key of ['a', 'b']) {
    const g = out.parts[key];
    if (!g) continue;
    if (g.crest <= 0) problems.push(`${PART_NAMES[key]}: the teeth come to a point below the tip circle. Use a smaller profile shift, more teeth or a smaller flank clearance.`);
    else if (g.crest < PRINT_LINE) warnings.push(`${PART_NAMES[key]}: the tooth tip is ${g.crest.toFixed(2)} mm wide, narrower than one printed line (${PRINT_LINE} mm). Use a larger module or a smaller profile shift.`);
    if (g.xn < g.xMin - 1e-9) notes.push(`${PART_NAMES[key]}: ${g.z} teeth at x = ${g.xn} are undercut at the root (drawn as a hob would cut them). A profile shift of at least ${g.xMin.toFixed(2)} avoids it (KHK 3.5).`);
  }
  const boreCheck = (key, bore, flat, rootR) => {
    if (bore <= 0) return;
    const hole = bore / 2 + s.boreFit;
    if (rootR - hole < 3 * PRINT_LINE) problems.push(`${PART_NAMES[key]}: the bore (${bore} mm) leaves less than ${(3 * PRINT_LINE).toFixed(2)} mm of wall under the teeth. Use a smaller bore or more teeth.`);
  };
  if (out.parts.a) boreCheck('a', s.bore1, s.flat1, out.parts.a.df / 2);
  if (out.parts.b) boreCheck('b', s.bore2, s.flat2, out.parts.b.df / 2);
  if (out.parts.ring && s.bore2 > 0) notes.push('The ring gear has no bore: its outside is the wall set below.');
  out.rows = dimensionRows(out);
  return out;
}

// ---- sprocket (IS 2403:1991 = ISO 606:1982, clauses 5.2 to 5.5) -----------------------------------------------
function sprocketForm(chain, z, gap = 'max') {
  const { p, d1, b1 } = chain;
  const d = p / Math.sin(Math.PI / z);
  const df = d - d1;
  const daMax = d + 1.25 * p - d1, daMin = d + p * (1 - 1.6 / z) - d1;
  const min = { re: 0.12 * d1 * (z + 2), ri: 0.505 * d1, alpha: (140 - 90 / z) * DEG };
  const max = { re: 0.008 * d1 * (z * z + 180), ri: 0.505 * d1 + 0.069 * Math.cbrt(d1), alpha: (120 - 90 / z) * DEG };
  const form = gap === 'min' ? min : max;
  const bf1 = (p <= 12.7 ? 0.93 : 0.95) * b1;
  const pins = z % 2 === 0 ? d + d1 : d * Math.cos(Math.PI / (2 * z)) + d1;
  return { p, d1, b1, z, d, df, daMax, daMin, min, max, form, gap, bf1, pins };
}
function designSprocket(s) {
  const chain = chainById(s.chain), problems = [], warnings = [], notes = [];
  const f = sprocketForm(chain, s.sz, s.gap);
  const da = f.daMin + s.tip * (f.daMax - f.daMin);
  const part = { kind: 'sprocket', chain: chain.id, ...f, da, ri: f.form.ri + s.flank, re: f.form.re - s.flank, alpha: f.form.alpha, width: f.bf1 };
  const out = { type: 'sprocket', settings: s, problems, warnings, notes, parts: { sprocket: part }, pair: null };
  if (s.bore1 > 0 && f.df / 2 - (s.bore1 / 2 + s.boreFit) < 3 * PRINT_LINE) problems.push(`Sprocket: the bore (${s.bore1} mm) leaves less than ${(3 * PRINT_LINE).toFixed(2)} mm of wall under the teeth. Use a smaller bore or more teeth.`);
  notes.push(`Tooth width ${f.bf1.toFixed(2)} mm = ${f.p <= 12.7 ? '0.93' : '0.95'} × b1 (simple chain wheel, ISO 606); the face width setting does not apply.`);
  out.rows = dimensionRows(out);
  return out;
}

// ---- dimension table ------------------------------------------------------------------------------------------
const trFmt = (v, d = 3) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const trFmtDeg = a => `${(a / DEG).toFixed(4)}°`;
// Rows: [label, symbol, value A, value B]. The same rows feed the page, the PDF report and the tests.
function dimensionRows(out) {
  const s = out.settings;
  if (out.type === 'sprocket') {
    const p = out.parts.sprocket;
    return [
      ['Chain (ISO 606)', '', p.chain, ''],
      ['Chain pitch', 'p', trFmt(p.p), ''],
      ['Roller diameter', 'd1', trFmt(p.d1, 2), ''],
      ['Width between inner plates', 'b1', trFmt(p.b1, 2), ''],
      ['Number of teeth', 'z', String(p.z), ''],
      ['Pitch circle diameter', 'd', trFmt(p.d), ''],
      ['Root diameter', 'df', trFmt(p.df), ''],
      ['Tip diameter (ISO min … max)', 'da', `${trFmt(p.da)} (${trFmt(p.daMin)} … ${trFmt(p.daMax)})`, ''],
      [`Roller seating radius (${p.gap === 'max' ? 'maximum' : 'minimum'} gap form) + clearance`, 'ri', `${trFmt(p.form.ri)} + ${trFmt(s.flank, 2)}`, ''],
      ['Roller seating angle', 'α', trFmtDeg(p.alpha), ''],
      ['Tooth flank radius − clearance', 're', `${trFmt(p.form.re)} − ${trFmt(s.flank, 2)}`, ''],
      ['Tooth width', 'bf1', trFmt(p.bf1), ''],
      ['Measurement over pins of d1', 'MR', trFmt(p.pins), '']
    ];
  }
  const A = out.parts.a, B = out.parts.b, R = out.parts.ring, rack = out.parts.rack;
  const second = B || R;
  const hel = out.beta > 0;
  const rows = [
    ['Number of teeth', 'z', String(A.z), second ? String(second.z) : rack ? `${rack.n} (rack)` : ''],
    [hel ? 'Normal module' : 'Module', hel ? 'mn' : 'm', trFmt(out.mn), ''],
    [hel ? 'Normal pressure angle' : 'Pressure angle', hel ? 'αn' : 'α', trFmtDeg(out.alphaN), '']
  ];
  if (hel) rows.push(['Helix angle', 'β', `${trFmtDeg(out.beta)} ${s.hand === 'right' ? 'right' : 'left'}${s.herringbone ? ', double' : ''}`, `${s.herringbone ? 'double' : s.hand === 'right' ? 'left' : 'right'}`],
    ['Transverse module', 'mt', trFmt(out.mt, 4), ''], ['Transverse pressure angle', 'αt', trFmtDeg(out.alphaT), '']);
  rows.push(['Profile shift coefficient', hel ? 'xn' : 'x', trFmt(A.xn, 2), second ? trFmt(second.xn, 2) : '']);
  rows.push(['Reference diameter', 'd', trFmt(A.d), second ? trFmt(second.d) : '']);
  rows.push(['Base diameter', 'db', trFmt(A.db), second ? trFmt(second.db) : '']);
  rows.push(['Tip diameter', 'da', trFmt(A.da), second ? trFmt(second.da) : '']);
  rows.push(['Root diameter', 'df', trFmt(A.df), second ? trFmt(second.df) : '']);
  if (out.pair) {
    rows.push([out.type === 'rack' ? 'Mounting distance (axis to rack back)' : 'Centre distance', 'a', trFmt(out.pair.a, 4), '']);
    rows.push([hel ? 'Transverse working pressure angle' : 'Working pressure angle', hel ? 'αwt' : 'αw', trFmtDeg(out.pair.alphaW), '']);
    rows.push(['Contact ratio', 'εα', trFmt(out.pair.contact, 3), '']);
    if (hel) rows.push(['Overlap ratio', 'εβ', trFmt(out.pair.overlap, 3), '']);
    rows.push(['Backlash on the working circle (printed)', 'jt', trFmt(out.pair.jt, 3), '']);
  }
  rows.push([hel ? 'Normal tooth thickness, reference circle' : 'Tooth thickness, reference circle', 's', `${trFmt(A.s)} → ${trFmt(A.sPrint)}`, B ? `${trFmt(B.s)} → ${trFmt(B.sPrint)}` : rack ? `${trFmt(rack.s)} → ${trFmt(rack.sPrint)}` : R ? `space ${trFmt(R.e)} → ${trFmt(R.ePrint)}` : '']);
  rows.push(['Span measurement (nominal → printed)', 'W', `k ${A.k}: ${trFmt(A.W)} → ${trFmt(A.Wprint)}`, B ? `k ${B.k}: ${trFmt(B.W)} → ${trFmt(B.Wprint)}` : R ? `k ${R.k}: ${trFmt(R.W)} → ${trFmt(R.Wprint)} (between)` : '']);
  if (rack) rows.push(['Rack: pitch, length, pitch line height', 'p, L, H', `${trFmt(rack.p)}, ${trFmt(rack.length, 2)}, ${trFmt(rack.H, 2)}`, '']);
  if (R) rows.push(['Ring outside diameter', 'D', '', trFmt(R.outer, 2)]);
  return rows;
}

// The free play the mesh check measured, against the involute figure jt. Less than 90 % of it means something other
// than the involute flanks comes close first (typically a ring gear's tooth tips near the pinion's, KHK 4.2).
function playNote(design, check) {
  if (!check || !check.free || !design.pair || !(design.pair.jt > 0)) return '';
  if (check.backlash >= 0.9 * design.pair.jt) return '';
  const ring = design.type === 'internal';
  return `The measured free play (${trFmt(check.backlash, 3)} mm) is less than the involute figure (${trFmt(design.pair.jt, 3)} mm): the teeth come close outside the involute flanks${ring ? ', near the tips of the ring\'s teeth. A positive profile shift on the ring (KHK 4.2) moves them apart' : ''}. The printed gears turn, with less play than the table says.`;
}

// ---- file names ----------------------------------------------------------------------------------------------
function safeFilePart(text, fallback = 'part') { const t = String(text ?? '').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); return t || fallback; }
function partLabel(out, key) {
  const s = out.settings;
  if (key === 'sprocket') return `sprocket-${s.chain}-z${s.sz}`;
  if (key === 'rack') return `rack-m${s.m}-${s.rackTeeth}t`;
  if (key === 'ring') return `ring-m${s.m}-z${s.ringZ}`;
  const z = key === 'a' ? s.z1 : s.z2;
  return `${s.type === 'helical' ? 'helical' : 'gear'}-m${s.m}-z${z}`;
}
const partFileName = (out, key, ext) => `toothrun-${safeFilePart(partLabel(out, key))}.${ext}`;

// ---- profile.mjs
// ToothRun profiles: the outline of each part in its own plane (across the axis), as closed loops of segments.
//   { t: 'line', a: [x, y], b: [x, y] }
//   { t: 'arc', c: [x, y], r, a0, a1 }      from angle a0 to a1 (radians; a1 > a0 turns counter-clockwise)
//   { t: 'curve', pts: [[x, y], …] }        a sampled smooth curve (involute, root fillet) through these points
// Outer loops run counter-clockwise, holes clockwise. The same loops give the STL (via manifold-3d), the DXF and
// SVG (discretised) and the STEP file (lines, circles and B-splines through the curve points).
//
// External gear teeth are generated the way a hob cuts them: the KHK basic rack (dedendum 1.25 m, tip radius
// 0.38 m, Table 3.1) rolls on the reference circle and our sweep keeps what it does not cut, so undercut and the
// root fillet come out by themselves. Above the junction with the true involute the flank is the analytic involute.
// The flank clearance widens the cutter's teeth (normal offset), which thins every flank by exactly that amount.

const TR_TAU = Math.PI * 2;
const trPol = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
const segStart = s => s.t === 'line' ? s.a : s.t === 'arc' ? [s.c[0] + s.r * Math.cos(s.a0), s.c[1] + s.r * Math.sin(s.a0)] : s.pts[0];
const segEnd = s => s.t === 'line' ? s.b : s.t === 'arc' ? [s.c[0] + s.r * Math.cos(s.a1), s.c[1] + s.r * Math.sin(s.a1)] : s.pts[s.pts.length - 1];
const ARC_TOL = 0.005; // mm, chord height of a discretised trArc

// ---- the generating rack (right half of one cutter tooth, transverse plane) -------------------------------------
// Frame at gear angle 0: Y is the distance from the gear axis, X runs along the pitch line. The cutter tooth sits
// in the gear's tooth space centred on angle 0; its tip line is the gear's root circle.
function cutterHalf({ r, rf, mn, alphaN, beta, xn, flank, top }) {
  const cb = Math.cos(beta), ta = Math.tan(alphaN), ca = Math.cos(alphaN);
  const yRef = r + xn * mn;
  const wn = Y => Math.PI * mn / 4 + (Y - yRef) * ta + flank / ca;         // half width, normal section
  let rho = BASIC_RACK.rho * mn;
  const rhoMax = wn(rf) / (1 / ca - ta);                                    // tip flat would vanish beyond this
  if (rho > rhoMax) rho = Math.max(0, rhoMax);
  const yc = rf + rho, xc = wn(yc) - rho / ca;
  const pts = [[0, rf], [xc, rf]];
  const n = 160;
  for (let i = 1; i <= n; i++) { const a = -Math.PI / 2 + (Math.PI / 2 - alphaN) * i / n; pts.push([xc + rho * Math.cos(a), yc + rho * Math.sin(a)]); }
  pts.push([wn(top), top]);
  return { pts: pts.map(([X, Y]) => [X / cb, Y]), tipHalf: xc / cb, rho };
}
// Largest gear angle of the cutter (polyline) on the circle of radius R with the gear turned by phi.
function maxAngleAt(poly, R, phi, r) {
  let best = -Infinity;
  const R2 = R * R;
  for (let i = 0; i + 1 < poly.length; i++) {
    const px = poly[i][1], py = poly[i][0] + r * phi, qx = poly[i + 1][1], qy = poly[i + 1][0] + r * phi;
    const dx = qx - px, dy = qy - py;
    const A = dx * dx + dy * dy, B = 2 * (px * dx + py * dy), C = px * px + py * py - R2;
    const disc = B * B - 4 * A * C;
    if (disc < 0 || A === 0) continue;
    const sq = Math.sqrt(disc);
    for (const t of [(-B - sq) / (2 * A), (-B + sq) / (2 * A)]) {
      if (t < -1e-12 || t > 1 + 1e-12) continue;
      const ang = Math.atan2(py + t * dy, px + t * dx) - phi;
      if (ang > best) best = ang;
    }
  }
  return best;
}
// A(R): how far (as a gear angle) the cutter reaches into the tooth at radius R over the whole roll.
function sweepReach(poly, R, r, span) {
  const N = 120;
  let bi = -1, bv = -Infinity;
  for (let i = 0; i <= N; i++) { const v = maxAngleAt(poly, R, -span + 2 * span * i / N, r); if (v > bv) { bv = v; bi = i; } }
  if (bi < 0) return -Infinity;
  let lo = -span + 2 * span * Math.max(0, bi - 1) / N, hi = -span + 2 * span * Math.min(N, bi + 1) / N;
  const g = (Math.sqrt(5) - 1) / 2;
  let x1 = hi - g * (hi - lo), x2 = lo + g * (hi - lo), f1 = maxAngleAt(poly, R, x1, r), f2 = maxAngleAt(poly, R, x2, r);
  for (let k = 0; k < 60; k++) {
    if (f1 >= f2) { hi = x2; x2 = x1; f2 = f1; x1 = hi - g * (hi - lo); f1 = maxAngleAt(poly, R, x1, r); }
    else { lo = x1; x1 = x2; f1 = f2; x2 = lo + g * (hi - lo); f2 = maxAngleAt(poly, R, x2, r); }
    if (hi - lo < 1e-13) break;
  }
  return Math.max(bv, f1, f2);
}

// Half tooth angle theta(R) of an external gear: the tooth centred on angle 0 occupies |angle| <= theta(R).
// Returns the fillet samples (sweep), the involute samples (analytic) and the root half-space angle.
function externalFlank(g, { flank = 0, ra, rf, undercut = true }) {
  const { z, mn, alphaN, alphaT, beta, xn } = g;
  const r = g.d / 2, rb = g.db / 2, pitchAng = Math.PI / z;
  const delta = flank / (Math.cos(alphaN) * Math.cos(beta)) / r;
  const psi = (Math.PI / 2 + 2 * xn * Math.tan(alphaN)) / z;
  const thInv = R => psi + inv(alphaT) - inv(Math.acos(Math.min(1, rb / R))) - delta;
  const top = ra + 0.5 * mn;
  const cut = cutterHalf({ r, rf, mn, alphaN, beta, xn, flank, top });
  const span = Math.min(Math.PI, (2 * (top - rf) / Math.tan(alphaT) + 4 * Math.PI * g.mt) / r);
  const thSweep = R => pitchAng - sweepReach(cut.pts, R, r, span);
  const root = cut.tipHalf / r;                                             // half angle of the root trArc
  // Junction: scan down from the tip until the sweep and the involute part.
  const tol = 2e-5;                                                         // mm along the circle
  const n = 64;
  const radii = Array.from({ length: n + 1 }, (_, i) => rf + (ra - rf) * (1 - Math.cos(Math.PI / 2 * i / n)));
  let junction = rf;
  if (undercut) {
    for (let i = n; i >= 1; i--) {
      const R = radii[i];
      if (R < rb) { junction = radii[Math.min(n, i + 1)]; break; }
      if (Math.abs(thSweep(R) - thInv(R)) * R > tol) { junction = radii[Math.min(n, i + 1)]; break; }
    }
  } else junction = Math.max(rf, rb);                                       // test switch: radial line below the base circle
  // Involute samples from the junction to the tip.
  const nInv = Math.max(10, Math.min(48, Math.ceil((ra - junction) / (0.12 * mn) + 8)));
  const involute = [];
  for (let i = 0; i <= nInv; i++) { const R = junction + (ra - junction) * i / nInv; involute.push([R, thInv(Math.max(R, rb))]); }
  // Fillet samples from the root circle to the junction.
  const fillet = [];
  if (junction > rf + 1e-9) {
    if (undercut) {
      const nf = Math.max(10, Math.min(40, Math.ceil((junction - rf) / (0.05 * mn) + 8)));
      fillet.push([rf, pitchAng - root]);
      for (let i = 1; i < nf; i++) { const R = rf + (junction - rf) * (1 - Math.cos(Math.PI / 2 * i / nf)); fillet.push([R, thSweep(R)]); }
      fillet.push([junction, involute[0][1]]);
    } else { fillet.push([rf, involute[0][1]], [junction, involute[0][1]]); }
  }
  return { involute, fillet, root: undercut ? root : pitchAng - involute[0][1], junction, rho: cut.rho, thInv, thSweep, crest: 2 * ra * involute[involute.length - 1][1] };
}

const trCurveOf = (samples, angleOf) => samples.map(([R, th]) => trPol(R, angleOf(th)));
function trArc(c, r, a0, a1) { return { t: 'arc', c, r, a0, a1 }; }

// External gear outline (counter-clockwise), tooth 0 centred on angle `rot`.
function externalLoop(g, opts) {
  const f = externalFlank(g, opts);
  const { z } = g, ra = opts.ra, rf = opts.rf, rot = opts.rot ?? 0, step = TR_TAU / z;
  const loop = [];
  const thTip = f.involute[f.involute.length - 1][1];
  for (let k = 0; k < z; k++) {
    const c = rot + k * step;
    const lower = [];
    if (f.fillet.length) lower.push({ t: 'curve', pts: trCurveOf(f.fillet, th => c - th) });
    lower.push({ t: 'curve', pts: trCurveOf(f.involute, th => c - th) });
    loop.push(...lower);
    if (thTip > 1e-9) loop.push(trArc([0, 0], ra, c - thTip, c + thTip));
    const upInv = { t: 'curve', pts: trCurveOf([...f.involute].reverse(), th => c + th) };
    loop.push(upInv);
    if (f.fillet.length) loop.push({ t: 'curve', pts: trCurveOf([...f.fillet].reverse(), th => c + th) });
    const th0 = (f.fillet.length ? f.fillet[0][1] : f.involute[0][1]);
    if (step / 2 - th0 > 1e-9) loop.push(trArc([0, 0], rf, c + th0, c + step - th0));
  }
  return { loop, flank: f };
}

// Internal (ring) gear: the tooth space is an external tooth's shape (KHK 4.2); no root fillet. Returns the teeth
// as a clockwise hole loop; tooth 0 centred on angle `rot`.
function internalLoop(R, { flank = 0, rot = 0 }) {
  const { z, alphaN, alphaT, xn } = R;
  const r = R.d / 2, rb = R.db / 2, ra = R.da / 2, rf = R.df / 2, step = TR_TAU / z;
  const delta = flank / Math.cos(alphaN) / r;
  const psi = (Math.PI / 2 + 2 * xn * Math.tan(alphaN)) / z;
  const space = Rr => psi + inv(alphaT) - inv(Math.acos(Math.min(1, rb / Rr))) + delta;   // half space angle
  const tooth = Rr => Math.PI / z - space(Rr);
  const n = Math.max(10, Math.min(48, Math.ceil((rf - ra) / (0.12 * R.mn) + 8)));
  const samples = Array.from({ length: n + 1 }, (_, i) => ra + (rf - ra) * i / n).map(Rr => [Rr, tooth(Math.max(Rr, rb))]);
  const ccw = [];
  for (let k = 0; k < z; k++) {
    const c = rot + k * step, tTip = samples[0][1], tRoot = samples[n][1];
    if (tTip > 1e-9) ccw.push(trArc([0, 0], ra, c - tTip, c + tTip));
    ccw.push({ t: 'curve', pts: trCurveOf(samples, th => c + th) });
    if (step - 2 * tRoot > 1e-9) ccw.push(trArc([0, 0], rf, c + tRoot, c + step - tRoot));
    ccw.push({ t: 'curve', pts: trCurveOf([...samples].reverse(), th => c + step - th) });
  }
  return { loop: reverseLoop(ccw), samples };
}
function reverseLoop(loop) {
  return loop.slice().reverse().map(s => s.t === 'line' ? { t: 'line', a: s.b, b: s.a } : s.t === 'arc' ? { ...s, a0: s.a1, a1: s.a0 } : { t: 'curve', pts: s.pts.slice().reverse() });
}
const circleLoop = (c, r, ccw = true) => ccw ? [trArc(c, r, 0, Math.PI), trArc(c, r, Math.PI, TR_TAU)] : [trArc(c, r, 0, -Math.PI), trArc(c, r, -Math.PI, -TR_TAU)];

// A bore (clockwise hole): round, or with one flat at `flat` across (the flat on the +y side).
function boreLoop(bore, flat, fit, c = [0, 0]) {
  if (!(bore > 0)) return null;
  const R = bore / 2 + fit;
  if (!(flat > 0)) return circleLoop(c, R, false);
  const yf = flat - bore / 2 + fit;                                         // flat face, measured from the centre
  if (yf >= R - 1e-6 || yf <= -R + 1e-6) return circleLoop(c, R, false);
  const t0 = Math.asin(yf / R), xr = R * Math.cos(t0);
  return [trArc(c, R, t0, -Math.PI - t0), { t: 'line', a: [c[0] - xr, c[1] + yf], b: [c[0] + xr, c[1] + yf] }];
}

// Rack (counter-clockwise), back on y = 0, teeth upwards, tooth i centred at x = (i + 0.5) p.
function rackLoop(rack, flank) {
  const { n, p, H, mn, alphaN, alphaT, beta } = rack;
  const dX = flank / (Math.cos(alphaN) * Math.cos(beta));
  const yr = H - BASIC_RACK.hf * mn, yt = H + BASIC_RACK.ha * mn, ta = Math.tan(alphaT);
  const w = y => p / 4 - (y - H) * ta - dX;
  const L = n * p, loop = [];
  const pts = [[0, 0], [L, 0], [L, yr]];
  for (let i = n - 1; i >= 0; i--) {
    const c = (i + 0.5) * p;
    pts.push([c + w(yr), yr], [c + w(yt), yt], [c - w(yt), yt], [c - w(yr), yr]);
  }
  pts.push([0, yr]);
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-9) loop.push({ t: 'line', a, b }); }
  return { loop, yr, yt, length: L };
}

// Roller-chain sprocket (ISO 606 tooth gap): per gap a roller seat trArc (ri, angle alpha) centred on the pitch
// circle, two flank arcs (re) tangent to it, cut by the tip circle. Gap k centred on angle (k + 0.5) 2π / z + rot.
function sprocketLoop(sp, { rot = 0 } = {}) {
  const { z, d } = sp, ri = sp.ri, re = sp.re, al = sp.alpha, step = TR_TAU / z;
  let ra = sp.da / 2;
  // Local frame of gap 0 (gap centre on +x): seat centre, upper flank centre.
  const Rc = [d / 2, 0];
  const t2 = Math.PI - al / 2;                                              // upper end of the seat, around Rc
  const u2 = [Math.cos(t2), Math.sin(t2)];
  const F2 = [Rc[0] - (re - ri) * u2[0], Rc[1] - (re - ri) * u2[1]];
  // Where the upper flank (clockwise around F2 from t2) meets the tip circle, or the tooth centre line.
  const at = t => [F2[0] + re * Math.cos(t), F2[1] + re * Math.sin(t)];
  const half = Math.PI / z;
  // The flank is shorter than one chain pitch, so search only that far along it: with the maximum gap form at many
  // teeth re is metres long, and a half turn around F2 would leave the sprocket.
  const reach = Math.min(Math.PI, 2 * sp.p / re);
  let lo = t2 - reach, hi = t2, tTip, pointed = false;
  const radiusAt = t => Math.hypot(...at(t)), angleAt = t => Math.atan2(at(t)[1], at(t)[0]);
  // The flank leaves the seat at radius < ra and rises as t decreases; find the first t with radius ra.
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (radiusAt(m) >= ra || angleAt(m) >= half) lo = m; else hi = m; }
  tTip = lo;
  if (angleAt(tTip) >= half - 1e-9) {
    pointed = true;
    lo = t2 - reach; hi = t2;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (angleAt(m) >= half) lo = m; else hi = m; }
    tTip = lo; ra = radiusAt(tTip);
  }
  const tipHalf = half - angleAt(tTip);                                     // half the tip land angle, from the tooth centre
  const loop = [];
  for (let k = 0; k < z; k++) {
    const g = rot + (k + 0.5) * step, cg = Math.cos(g), sg = Math.sin(g);
    const R = p => [p[0] * cg - p[1] * sg, p[0] * sg + p[1] * cg];
    const rc = R(Rc), f2 = R(F2), f1 = R([F2[0], -F2[1]]);
    // lower flank (mirror of the upper one), from the tip down to the seat: clockwise around F1
    loop.push(trArc(f1, re, g - tTip, g - t2));
    loop.push(trArc(rc, ri, g + Math.PI + al / 2, g + Math.PI - al / 2));
    loop.push(trArc(f2, re, g + t2, g + tTip));
    if (tipHalf > 1e-9) loop.push(trArc([0, 0], ra, g + half - tipHalf, g + half + tipHalf));
  }
  return { loop, ra, pointed, tipHalf };
}

// ---- discretisation and helpers --------------------------------------------------------------------------------
function arcPoints(s, tol = ARC_TOL) {
  const span = s.a1 - s.a0;
  const maxStep = 2 * Math.acos(Math.max(-1, 1 - tol / s.r));
  const n = Math.max(1, Math.min(720, Math.ceil(Math.abs(span) / maxStep)));
  return Array.from({ length: n + 1 }, (_, i) => [s.c[0] + s.r * Math.cos(s.a0 + span * i / n), s.c[1] + s.r * Math.sin(s.a0 + span * i / n)]);
}
function segPoints(s, tol) { return s.t === 'line' ? [s.a, s.b] : s.t === 'arc' ? arcPoints(s, tol) : s.pts; }
// Loop -> polygon (no repeated closing point, no zero-length steps).
function loopPolygon(loop, tol = ARC_TOL) {
  const out = [];
  for (const s of loop) for (const p of segPoints(s, tol)) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9) out.push(p); }
  if (out.length > 1 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) <= 1e-9) out.pop();
  return out;
}
function polygonArea(poly) { let a = 0; for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length]; a += x0 * y1 - x1 * y0; } return a / 2; }
// Largest gap between one segment's end and the next one's start (a closed loop has ~0).
function loopGap(loop) { let g = 0; for (let i = 0; i < loop.length; i++) { const e = segEnd(loop[i]), s = segStart(loop[(i + 1) % loop.length]); g = Math.max(g, Math.hypot(e[0] - s[0], e[1] - s[1])); } return g; }
// Rigid placement: turn by `angle` about the origin, then move by [dx, dy].
function placeLoop(loop, angle = 0, [dx, dy] = [0, 0]) {
  const c = Math.cos(angle), s = Math.sin(angle), f = p => [p[0] * c - p[1] * s + dx, p[0] * s + p[1] * c + dy];
  return loop.map(g => g.t === 'line' ? { t: 'line', a: f(g.a), b: f(g.b) } : g.t === 'curve' ? { t: 'curve', pts: g.pts.map(f) } : { t: 'arc', c: f(g.c), r: g.r, a0: g.a0 + angle, a1: g.a1 + angle });
}

// ---- parts.mjs
// ToothRun parts: each part as loops in its own frame, its height and twist, and where it sits in the pair.
// Pure (no geometry kernel): the worker meshes these with manifold-3d, and the STEP, DXF, SVG and PDF writers
// read the same loops.

// One part: { key, name, outer: loop, holes: [loop], height, twist (degrees over the height, + = counter-clockwise
// going up), herringbone, shear (mm of x per mm of z, racks), straight (no twist or shear: STEP possible),
// rest: { angle, at: [x, y] } its place in the assembled pair, ref: { r (rolling radius), ratio } }.
function partSpecs(design, { undercut = true } = {}) {
  const s = design.settings, out = [];
  const H = s.width;
  if (design.type === 'sprocket') {
    const sp = design.parts.sprocket;
    const prof = sprocketLoop(sp);
    const bore = boreLoop(s.bore1, s.flat1, s.boreFit);
    out.push({ key: 'sprocket', name: PART_NAMES.sprocket, outer: prof.loop, holes: bore ? [bore] : [], height: sp.bf1, twist: 0, herringbone: false, shear: 0, straight: true, rest: { angle: 0, at: [0, 0] }, tip: prof.ra, pointed: prof.pointed });
    return out;
  }
  const A = design.parts.a, hel = design.type === 'helical';
  const handSign = s.hand === 'right' ? 1 : -1;
  const twistOf = g => hel ? handSign * (H * Math.tan(design.beta) / (g.d / 2)) / DEG : 0;
  const ext = (key, g, bore, flat, sign) => {
    const prof = externalLoop(g, { ra: g.da / 2, rf: g.df / 2, flank: s.flank, undercut });
    const b = boreLoop(bore, flat, s.boreFit);
    return { key, name: PART_NAMES[key], outer: prof.loop, holes: b ? [b] : [], height: H, twist: sign * twistOf(g), herringbone: hel && s.herringbone, shear: 0, straight: !hel, flank: prof.flank, g };
  };
  const a = ext('a', A, s.bore1, s.flat1, 1);
  if (design.type === 'spur' || design.type === 'helical') {
    const B = design.parts.b;
    const b = ext('b', B, s.bore2, s.flat2, -1);
    a.rest = { angle: 0, at: [0, 0] };
    b.rest = { angle: Math.PI + Math.PI / B.z, at: [design.pair.a, 0] };
    a.ref = { r: A.d / 2 }; b.ref = { r: B.d / 2, ratio: -A.z / B.z };
    out.push(a, b);
  } else if (design.type === 'rack') {
    const rk = design.parts.rack;
    const prof = rackLoop(rk, s.flank);
    const mid = Math.floor(rk.n / 2);
    a.rest = { angle: -Math.PI / 2 + Math.PI / A.z, at: [0, 0] };
    a.ref = { r: A.d / 2 };
    const rack = { key: 'rack', name: PART_NAMES.rack, outer: prof.loop, holes: [], height: H, twist: 0, herringbone: hel && s.herringbone, shear: hel ? handSign * Math.tan(design.beta) : 0, straight: !hel,
      rest: { angle: 0, at: [-(mid + 0.5) * rk.p, -design.pair.a] }, ref: { travel: A.d / 2 }, rackProfile: prof };
    out.push(a, rack);
  } else if (design.type === 'internal') {
    const R = design.parts.ring;
    const teeth = internalLoop(R, { flank: s.flank, rot: 0 });
    a.rest = { angle: 0, at: [design.pair.a, 0] };
    a.ref = { r: A.d / 2 };
    const ring = { key: 'ring', name: PART_NAMES.ring, outer: circleLoop([0, 0], R.outer / 2, true), holes: [teeth.loop], height: H, twist: 0, herringbone: false, shear: 0, straight: true,
      rest: { angle: Math.PI / R.z, at: [0, 0] }, ref: { r: R.d / 2, ratio: A.z / R.z } };
    out.push(a, ring);
  }
  return out;
}
const partKeys = type => TYPE_INFO[type].parts;
// Polygons (outer first, then holes) of a part, optionally placed.
function partPolygons(spec, { placed = false, phase = 0, tol } = {}) {
  const loops = [spec.outer, ...spec.holes];
  const place = placed ? placement(spec, phase) : null;
  return loops.map(l => loopPolygon(place ? placeLoop(l, place.angle, place.at) : l, tol));
}
// Where a part is when gear A has turned by `phase` (radians, counter-clockwise) from the assembled position.
function placement(spec, phase = 0) {
  const rest = spec.rest || { angle: 0, at: [0, 0] };
  if (spec.key === 'rack') return { angle: rest.angle, at: [rest.at[0] + phase * spec.ref.travel, rest.at[1]] };
  const ratio = spec.key === 'a' || spec.key === 'sprocket' ? 1 : spec.ref?.ratio ?? 1;
  return { angle: rest.angle + phase * ratio, at: rest.at };
}
function partArea(spec) { return partPolygons(spec).reduce((s, p) => s + polygonArea(p), 0); }

// ---- geometry.mjs
// ToothRun solids and the mesh check, with manifold-3d (vendored, unmodified). Used in the worker and the tests.

const TWIST_STEP = 1.5;   // degrees of twist per layer of a helical gear
// A part's cross-section (even-odd: outer minus holes).
function sectionOf(M, spec, opts = {}) { return new M.CrossSection(partPolygons(spec, opts), 'EvenOdd'); }
// The solid, standing on z = 0, in the part's own frame.
function solidOf(M, spec) {
  const cs = sectionOf(M, spec);
  const h = spec.height;
  const prism = (section, height, twist) => section.extrude(height, Math.max(1, Math.ceil(Math.abs(twist) / TWIST_STEP)), twist);
  let solid;
  if (spec.shear) {
    const sh = spec.shear;
    const half = spec.herringbone ? h / 2 : h;
    const one = cs.extrude(half).warp(v => { v[0] += v[2] * sh; });
    if (spec.herringbone) {
      const two = cs.extrude(half).warp(v => { v[0] += (half - v[2]) * sh; }).translate([0, 0, half]);
      solid = one.add(two); one.delete(); two.delete();
    } else solid = one;
  } else if (spec.herringbone) {
    const t = spec.twist / 2;
    const one = prism(cs, h / 2, t);
    const turned = cs.rotate(t);
    const two = prism(turned, h / 2, -t).translate([0, 0, h / 2]);
    solid = one.add(two); one.delete(); two.delete(); turned.delete();
  } else solid = prism(cs, h, spec.twist);
  cs.delete();
  return solid;
}
function meshOf(solid) {
  const mesh = solid.getMesh();
  const n = mesh.numProp;
  const positions = new Float32Array(mesh.vertProperties.length / n * 3);
  for (let i = 0, j = 0; i < mesh.vertProperties.length; i += n, j += 3) { positions[j] = mesh.vertProperties[i]; positions[j + 1] = mesh.vertProperties[i + 1]; positions[j + 2] = mesh.vertProperties[i + 2]; }
  return { positions, indices: Uint32Array.from(mesh.triVerts) };
}

// ---- mesh check ---------------------------------------------------------------------------------------------
// Turns gear A through one tooth pitch (and the mate with it) and measures the overlap of the two outlines in the
// plane across the axis; then finds the free play by turning A each way from the assembled position until the
// outlines touch. Overlap below AREA_EPS (mm²) counts as touching, not as overlap.
const AREA_EPS = 1e-5;
const trToDeg = r => r * 180 / Math.PI;
function trPlacedSection(M, base, spec, phase) {
  const p = placement(spec, phase);
  const turned = base.rotate(trToDeg(p.angle));
  const moved = turned.translate(p.at);
  turned.delete();
  return moved;
}
// `phase` turns gear A; the mate follows it by `follow` (1 = in mesh, 0 = held still).
function overlapAt(M, bases, specs, phase, follow = 1) {
  const [a, b] = specs.map((s, i) => trPlacedSection(M, bases[i], s, i === 0 ? phase : phase * follow));
  const x = a.intersect(b);
  const area = x.area();
  a.delete(); b.delete(); x.delete();
  return area;
}
function meshCheck(M, specs, { steps = 48 } = {}) {
  if (specs.length < 2) return null;
  const A = specs[0], B = specs[1];
  // Outer outline only for gear A (its bore never meets the mate); the whole section for a ring.
  const baseA = new M.CrossSection([loopPolygon(A.outer)], 'Positive');
  const baseB = B.key === 'ring' ? sectionOf(M, B) : new M.CrossSection([loopPolygon(B.outer)], 'Positive');
  const bases = [baseA, baseB];
  const z = A.g.z, pitch = 2 * Math.PI / z;
  let worst = 0, worstAt = 0;
  for (let i = 0; i < steps; i++) {
    const ph = pitch * i / steps;
    const area = overlapAt(M, bases, [A, B], ph);
    if (area > worst) { worst = area; worstAt = ph; }
  }
  // Free play each way from the assembled position, the mate held still (bisection to 1e-12 rad).
  const side = sign => {
    let lo = 0, hi = pitch / 2;
    if (overlapAt(M, bases, [A, B], sign * hi, 0) <= AREA_EPS) return hi;
    for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (overlapAt(M, bases, [A, B], sign * mid, 0) > AREA_EPS) hi = mid; else lo = mid; }
    return lo;
  };
  const restOverlap = overlapAt(M, bases, [A, B], 0);
  const plus = restOverlap > AREA_EPS ? 0 : side(1), minus = restOverlap > AREA_EPS ? 0 : side(-1);
  baseA.delete(); baseB.delete();
  const rw = A.g.dw ? A.g.dw / 2 : A.g.d / 2;
  return { steps, worst, worstAt, free: worst <= AREA_EPS, play: plus + minus, plus, minus, backlash: (plus + minus) * rw };
}

// ---- files.mjs
// ToothRun 2D files: DXF (R12, closed POLYLINEs in mm) and SVG (one path, even-odd, mm), written by our own
// code, and small readers used to read them back in the tests. Each part is drawn in its own frame, centred.

const trNum = v => { const s = (Math.round(v * 1e6) / 1e6).toFixed(6).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
function partOutlines(spec, tol) { return [spec.outer, ...spec.holes].map(l => loopPolygon(l, tol)); }
function trBounds(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}
// DXF R12 (AC1009): HEADER with the extents, one closed POLYLINE per loop on layer OUTLINE (outside) or HOLES.
function dxfText(polys, { title = 'part' } = {}) {
  const b = trBounds(polys), out = [];
  const g = (code, value) => out.push(String(code), String(value));
  g(999, `${TR_APP} ${TR_VERSION} - ${title} - units mm`);
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$INSUNITS'); g(70, 4);
  g(9, '$EXTMIN'); g(10, trNum(b.x0)); g(20, trNum(b.y0)); g(30, 0);
  g(9, '$EXTMAX'); g(10, trNum(b.x1)); g(20, trNum(b.y1)); g(30, 0);
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  polys.forEach((p, i) => {
    const layer = i === 0 ? 'OUTLINE' : 'HOLES';
    g(0, 'POLYLINE'); g(8, layer); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, 1);
    for (const [x, y] of p) { g(0, 'VERTEX'); g(8, layer); g(10, trNum(x)); g(20, trNum(y)); g(30, 0); }
    g(0, 'SEQEND'); g(8, layer);
  });
  g(0, 'ENDSEC'); g(0, 'EOF');
  return out.join('\n') + '\n';
}
// Reads the POLYLINEs back: [{ layer, closed, pts: [[x, y], …] }].
function readDxf(text) {
  const lines = String(text).split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i].trim()), lines[i + 1].trim()]);
  const polys = [];
  let cur = null, vtx = null;
  for (const [code, value] of pairs) {
    if (code === 0) {
      if (vtx && cur) cur.pts.push([vtx.x, vtx.y]);
      vtx = null;
      if (value === 'POLYLINE') { cur = { layer: '', closed: false, pts: [] }; polys.push(cur); }
      else if (value === 'VERTEX' && cur) vtx = { x: NaN, y: NaN };
      else if (value === 'SEQEND') cur = null;
      continue;
    }
    if (vtx) { if (code === 10) vtx.x = Number(value); if (code === 20) vtx.y = Number(value); }
    else if (cur) { if (code === 8) cur.layer = value; if (code === 70) cur.closed = (Number(value) & 1) === 1; }
  }
  return polys;
}
// SVG at 1 user unit = 1 mm, y up turned to SVG's y down; one path with every loop, even-odd fill, thin stroke.
function svgText(polys, { title = 'part' } = {}) {
  const b = trBounds(polys), m = 1;
  const w = b.x1 - b.x0 + 2 * m, h = b.y1 - b.y0 + 2 * m;
  const X = x => trNum(x - b.x0 + m), Y = y => trNum(b.y1 + m - y);
  const d = polys.map(p => `M${p.map(([x, y]) => `${X(x)} ${Y(y)}`).join(' L')} Z`).join(' ');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${trNum(w)}mm" height="${trNum(h)}mm" viewBox="0 0 ${trNum(w)} ${trNum(h)}">\n<title>${esc(title)} (${TR_APP} ${TR_VERSION}, mm)</title>\n<path fill="none" fill-rule="evenodd" stroke="#000" stroke-width="0.1" d="${d}"/>\n</svg>\n`;
}
// Reads the path back to polygons in the part's frame (needs the y offset: the SVG keeps none, so the reader
// returns SVG coordinates with y turned up again, relative to the drawing's lower-left margin corner).
function readSvg(text) {
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(text);
  const d = /\sd="([^"]+)"/.exec(text);
  if (!vb || !d) throw new Error('Not a ToothRun SVG.');
  const H = Number(vb[2]);
  const polys = [];
  for (const part of d[1].split('Z')) {
    const nums = part.replace(/[ML]/g, ' ').trim().split(/\s+/).filter(Boolean).map(Number);
    if (!nums.length) continue;
    const p = [];
    for (let i = 0; i + 1 < nums.length; i += 2) p.push([nums[i], H - nums[i + 1]]);
    polys.push(p);
  }
  return { width: Number(vb[1]), height: H, polys };
}

// ---- step.mjs
// STEP AP214 (ISO 10303-214, AUTOMOTIVE_DESIGN) writer for straight extrusions of closed 2D loops, written by our
// own code for Hawkridge apps (ToothRun first; BoardBox / PanelPlan later). Exact faces only:
//   line segment  -> PLANE side face
//   arc           -> CYLINDRICAL_SURFACE side face (CIRCLE edges)
//   curve         -> SURFACE_OF_LINEAR_EXTRUSION of a cubic B_SPLINE_CURVE_WITH_KNOTS interpolated through the
//                    curve's points (global interpolation, chord-length parameters, averaged knots)
// plus a bottom (z = 0) and a top (z = height) PLANE face bounded by the same loops. One MANIFOLD_SOLID_BREP.
// Loops: outer counter-clockwise, holes clockwise, as { t: 'line', a, b } | { t: 'arc', c, r, a0, a1 } |
// { t: 'curve', pts }. Units mm.

// ---- B-spline interpolation (Piegl & Tiller, The NURBS Book, A9.1 with eq. 9.5 and 9.8) -------------------------
function stepBasis(span, u, p, U) {
  const N = [1], left = [], right = [];
  for (let j = 1; j <= p; j++) {
    left[j] = u - U[span + 1 - j]; right[j] = U[span + j] - u;
    let saved = 0;
    for (let r = 0; r < j; r++) { const tmp = N[r] / (right[r + 1] + left[j - r]); N[r] = saved + right[r + 1] * tmp; saved = left[j - r] * tmp; }
    N[j] = saved;
  }
  return N;
}
function stepSpan(n, p, u, U) {
  if (u >= U[n + 1]) return n;
  let lo = p, hi = n + 1, mid = (lo + hi) >> 1;
  while (u < U[mid] || u >= U[mid + 1]) { if (u < U[mid]) hi = mid; else lo = mid; mid = (lo + hi) >> 1; }
  return mid;
}
function interpolateBSpline(pts, degree = 3) {
  const n = pts.length - 1, p = Math.min(degree, n);
  const d = []; let total = 0;
  for (let i = 1; i <= n; i++) { d.push(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); total += d.at(-1); }
  const ub = [0]; for (let i = 1; i < n; i++) ub.push(ub[i - 1] + d[i - 1] / total); ub.push(1);
  const U = [...Array(p + 1).fill(0)];
  for (let j = 1; j <= n - p; j++) { let s = 0; for (let i = j; i <= j + p - 1; i++) s += ub[i]; U.push(s / p); }
  U.push(...Array(p + 1).fill(1));
  // Solve A P = Q (dense Gaussian elimination with partial pivoting; n is at most a few dozen).
  const A = Array.from({ length: n + 1 }, () => new Float64Array(n + 1));
  for (let i = 0; i <= n; i++) { const span = stepSpan(n, p, ub[i], U); const N = stepBasis(span, ub[i], p, U); for (let k = 0; k <= p; k++) A[i][span - p + k] = N[k]; }
  const X = pts.map(q => q[0]), Y = pts.map(q => q[1]);
  for (let c = 0; c <= n; c++) {
    let piv = c; for (let r = c + 1; r <= n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]]; [X[c], X[piv]] = [X[piv], X[c]]; [Y[c], Y[piv]] = [Y[piv], Y[c]];
    for (let r = c + 1; r <= n; r++) { const f = A[r][c] / A[c][c]; if (!f) continue; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; X[r] -= f * X[c]; Y[r] -= f * Y[c]; }
  }
  const P = Array(n + 1);
  for (let r = n; r >= 0; r--) { let x = X[r], y = Y[r]; for (let k = r + 1; k <= n; k++) { x -= A[r][k] * P[k][0]; y -= A[r][k] * P[k][1]; } P[r] = [x / A[r][r], y / A[r][r]]; }
  P[0] = pts[0].slice(); P[n] = pts[n].slice();
  return { degree: p, control: P, knots: U };
}
function evalBSpline({ degree: p, control: P, knots: U }, u) {
  const n = P.length - 1, span = stepSpan(n, p, u, U), N = stepBasis(span, u, p, U);
  let x = 0, y = 0; for (let k = 0; k <= p; k++) { x += N[k] * P[span - p + k][0]; y += N[k] * P[span - p + k][1]; }
  return [x, y];
}

// ---- writer --------------------------------------------------------------------------------------------------
const stepNum = v => { if (!Number.isFinite(v)) throw new Error('STEP: a number is not finite.'); let s = (Math.abs(v) < 1e-12 ? 0 : v).toPrecision(15); if (!/[.eE]/.test(s)) s += '.'; s = s.replace(/(\.\d*?)0+($|e)/, '$1$2').replace(/\.e/, '.0e'); return s.replace('e', 'E'); };
const stepStr = s => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[^\x20-\x7e]/g, '?')}'`;
function stepExtrusion(loops, height, { name = 'part', app = 'Hawkridge apps', date = new Date() } = {}) {
  const ents = [];
  const add = text => { ents.push(text); return `#${ents.length}`; };
  const pts = new Map();
  const cp = (x, y, z) => add(`CARTESIAN_POINT('',(${stepNum(x)},${stepNum(y)},${stepNum(z)}))`);
  const dir = (x, y, z) => add(`DIRECTION('',(${stepNum(x)},${stepNum(y)},${stepNum(z)}))`);
  const dz = dir(0, 0, 1), dx = dir(1, 0, 0);
  const axis = (o, ax = dz, ref = dx) => add(`AXIS2_PLACEMENT_3D('',${o},${ax},${ref})`);
  const vertexAt = (x, y, z) => { const k = `${x.toFixed(9)},${y.toFixed(9)},${z}`; if (!pts.has(k)) pts.set(k, add(`VERTEX_POINT('',${cp(x, y, z)})`)); return pts.get(k); };
  const segEndPts = s => s.t === 'line' ? [s.a, s.b] : s.t === 'arc' ? [[s.c[0] + s.r * Math.cos(s.a0), s.c[1] + s.r * Math.sin(s.a0)], [s.c[0] + s.r * Math.cos(s.a1), s.c[1] + s.r * Math.sin(s.a1)]] : [s.pts[0], s.pts.at(-1)];
  // Snap each segment's start to the previous segment's end so shared vertices are one entity.
  const clean = loops.map(loop => {
    const segs = loop.filter(s => { const [p0, p1] = segEndPts(s); return Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 1e-9 || (s.t === 'arc' && Math.abs(s.a1 - s.a0) > 1e-9); });
    return segs.map((s, i) => ({ s, p0: segEndPts(segs[(i - 1 + segs.length) % segs.length])[1], p1: segEndPts(s)[1] }));
  });
  const curve2d = (s, z) => {
    if (s.t === 'line') { const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); return add(`LINE('',${cp(s.a[0], s.a[1], z)},${add(`VECTOR('',${dir((s.b[0] - s.a[0]) / len, (s.b[1] - s.a[1]) / len, 0)},${stepNum(len)})`)})`); }
    if (s.t === 'arc') return add(`CIRCLE('',${axis(cp(s.c[0], s.c[1], z))},${stepNum(s.r)})`);
    const bs = s.bs;
    const n = bs.control.length - 1, p = bs.degree;
    const ks = [], ms = []; for (const k of bs.knots) { if (ks.length && Math.abs(ks.at(-1) - k) < 1e-15) ms[ms.length - 1]++; else { ks.push(k); ms.push(1); } }
    return add(`B_SPLINE_CURVE_WITH_KNOTS('',${p},(${bs.control.map(q => cp(q[0], q[1], z)).join(',')}),.UNSPECIFIED.,.F.,.F.,(${ms.join(',')}),(${ks.map(stepNum).join(',')}),.UNSPECIFIED.)`);
  };
  const faces = [];
  const sameSense = s => s.t !== 'arc' || s.a1 > s.a0;
  const bottomEdges = [], topEdges = [];
  for (const loop of clean) {
    const vb = loop.map(e => vertexAt(e.p0[0], e.p0[1], 0)), vt = loop.map(e => vertexAt(e.p0[0], e.p0[1], height));
    const verticals = loop.map((e, i) => add(`EDGE_CURVE('',${vb[i]},${vt[i]},${add(`LINE('',${cp(e.p0[0], e.p0[1], 0)},${add(`VECTOR('',${dz},${stepNum(height)})`)})`)},.T.)`));
    const be = [], te = [];
    loop.forEach((e, i) => {
      const j = (i + 1) % loop.length;
      if (e.s.t === 'curve') e.s.bs = interpolateBSpline(e.s.pts);
      be.push(add(`EDGE_CURVE('',${vb[i]},${vb[j]},${curve2d(e.s, 0)},${sameSense(e.s) ? '.T.' : '.F.'})`));
      te.push(add(`EDGE_CURVE('',${vt[i]},${vt[j]},${curve2d(e.s, height)},${sameSense(e.s) ? '.T.' : '.F.'})`));
    });
    bottomEdges.push(be); topEdges.push(te);
    loop.forEach((e, i) => {
      const j = (i + 1) % loop.length, s = e.s;
      const oe = (edge, sense) => add(`ORIENTED_EDGE('',*,*,${edge},${sense ? '.T.' : '.F.'})`);
      const bound = add(`FACE_OUTER_BOUND('',${add(`EDGE_LOOP('',(${[oe(be[i], true), oe(verticals[j], true), oe(te[i], false), oe(verticals[i], false)].join(',')}))`)},.T.)`);
      let surf, sense = '.T.';
      if (s.t === 'line') {
        const tx = s.b[0] - s.a[0], ty = s.b[1] - s.a[1], len = Math.hypot(tx, ty);
        surf = add(`PLANE('',${axis(cp(s.a[0], s.a[1], 0), dir(ty / len, -tx / len, 0), dir(tx / len, ty / len, 0))})`);
      } else if (s.t === 'arc') { surf = add(`CYLINDRICAL_SURFACE('',${axis(cp(s.c[0], s.c[1], 0))},${stepNum(s.r)})`); sense = sameSense(s) ? '.T.' : '.F.'; }
      else surf = add(`SURFACE_OF_LINEAR_EXTRUSION('',${curve2d(s, 0)},${add(`VECTOR('',${dz},${stepNum(height)})`)})`);
      faces.push(add(`ADVANCED_FACE('',(${bound}),${surf},${sense})`));
    });
  }
  const capFace = (edgesPerLoop, z, up) => {
    const bounds = edgesPerLoop.map((edges, li) => {
      const list = up ? edges.map(e => add(`ORIENTED_EDGE('',*,*,${e},.T.)`)) : edges.slice().reverse().map(e => add(`ORIENTED_EDGE('',*,*,${e},.F.)`));
      return add(`${li === 0 ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',${add(`EDGE_LOOP('',(${list.join(',')}))`)},.T.)`);
    });
    const plane = add(`PLANE('',${axis(cp(0, 0, z), up ? dz : dir(0, 0, -1), dx)})`);
    return add(`ADVANCED_FACE('',(${bounds.join(',')}),${plane},.T.)`);
  };
  faces.push(capFace(bottomEdges, 0, false), capFace(topEdges, height, true));
  const shell = add(`CLOSED_SHELL('',(${faces.join(',')}))`);
  const brep = add(`MANIFOLD_SOLID_BREP(${stepStr(name)},${shell})`);
  // Context, units, product.
  const lenU = add('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))');
  const angU = add('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))');
  const solU = add('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())');
  const unc = add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-06),${lenU},'distance_accuracy_value','confusion accuracy')`);
  const ctx = add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${lenU},${angU},${solU}))REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY'))`);
  const origin = axis(cp(0, 0, 0));
  const rep = add(`ADVANCED_BREP_SHAPE_REPRESENTATION(${stepStr(name)},(${origin},${brep}),${ctx})`);
  const appCtx = add("APPLICATION_CONTEXT('automotive design')");
  add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${appCtx})`);
  const prodCtx = add(`PRODUCT_CONTEXT('',${appCtx},'mechanical')`);
  const product = add(`PRODUCT(${stepStr(name)},${stepStr(name)},'',(${prodCtx}))`);
  const form = add(`PRODUCT_DEFINITION_FORMATION('','',${product})`);
  const defCtx = add(`PRODUCT_DEFINITION_CONTEXT('part definition',${appCtx},'design')`);
  const def = add(`PRODUCT_DEFINITION('design','',${form},${defCtx})`);
  const shape = add(`PRODUCT_DEFINITION_SHAPE('','',${def})`);
  add(`SHAPE_DEFINITION_REPRESENTATION(${shape},${rep})`);
  add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${product}))`);
  const stamp = date.toISOString().slice(0, 19);
  const head = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('${String(app).replace(/'/g, '')} extruded part'),'2;1');\nFILE_NAME(${stepStr(`${name}.step`)},'${stamp}',(''),(''),${stepStr(app)},${stepStr(app)},'');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n`;
  return `${head}${ents.map((e, i) => `#${i + 1}=${e};`).join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

// ---- export.mjs
// Exports: binary STL, 3MF (zip, stored), and the readers the tests and the
// app use to check what they wrote. No dependencies.

function meshBounds({ positions }) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) for (let j = 0; j < 3; j++) {
    const v = positions[i + j];
    if (v < min[j]) min[j] = v;
    if (v > max[j]) max[j] = v;
  }
  return { min, max };
}

function stlBinary({ positions, indices }, name = 'boardbox', app = 'BoardBox') {
  const count = indices.length / 3;
  const buf = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buf);
  const header = `Hawkridge ${app} ${name}`.slice(0, 79);
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i) & 0x7f);
  view.setUint32(80, count, true);
  let o = 84;
  for (let t = 0; t < count; t++) {
    const a = indices[t * 3] * 3, b = indices[t * 3 + 1] * 3, c = indices[t * 3 + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (const v of [nx, ny, nz]) { view.setFloat32(o, v, true); o += 4; }
    for (const idx of [a, b, c]) for (let j = 0; j < 3; j++) { view.setFloat32(o, positions[idx + j], true); o += 4; }
    view.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}

function parseStlBinary(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 84) throw new Error('STL too short.');
  const count = view.getUint32(80, true);
  if (bytes.byteLength !== 84 + count * 50) throw new Error(`STL size ${bytes.byteLength} does not match ${count} triangles.`);
  const positions = new Float32Array(count * 9);
  for (let t = 0; t < count; t++) for (let j = 0; j < 9; j++) positions[t * 9 + j] = view.getFloat32(84 + t * 50 + 12 + j * 4, true);
  const indices = Uint32Array.from({ length: count * 3 }, (_, i) => i);
  return { count, positions, indices, bounds: meshBounds({ positions }) };
}

// ---- zip (method 0, stored) -------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  return table;
})();
function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const utf8 = s => new TextEncoder().encode(s);

function zipStore(files) {
  const chunks = [], central = [];
  let offset = 0;
  const DOS_TIME = 0, DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1; // fixed date: reproducible output
  for (const { name, data } of files) {
    const nameBytes = utf8(name), crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint16(10, DOS_TIME, true); local.setUint16(12, DOS_DATE, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true); local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true); cd.setUint16(12, DOS_TIME, true); cd.setUint16(14, DOS_DATE, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

// Reads a zip through its central directory (stored entries only).
function unzipStore(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a zip: no end of central directory.');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('Bad central directory entry.');
    const method = view.getUint16(p + 10, true), crc = view.getUint32(p + 16, true), size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true), extra = view.getUint16(p + 30, true), comment = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (method !== 0) throw new Error(`Entry ${name} is compressed (method ${method}).`);
    if (view.getUint32(local, true) !== 0x04034b50) throw new Error(`Bad local header for ${name}.`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (crc32(data) !== crc) throw new Error(`CRC mismatch in ${name}.`);
    files[name] = data;
    p += 46 + nameLen + extra + comment;
  }
  return files;
}

// ---- 3MF --------------------------------------------------------------------
const fmt = v => {
  const s = (Math.round(v * 1e5) / 1e5).toString();
  return s === '-0' ? '0' : s;
};
const xmlEsc = s => String(s).replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[ch]);

// objects: [{name, mesh, offset:[x,y,z], color?:'#RRGGBB'}] -> one 3MF with one
// object per entry. When any object has a colour, a core-spec <basematerials>
// group is written and every object references its own material.
function threeMF(objects, { title = 'BoardBox', app = 'BoardBox' } = {}) {
  const parts = [];
  const colored = objects.some(o => o.color);
  const matId = objects.length + 1;
  objects.forEach(({ name, mesh }, i) => {
    const v = [], t = [];
    for (let j = 0; j < mesh.positions.length; j += 3) v.push(`<vertex x="${fmt(mesh.positions[j])}" y="${fmt(mesh.positions[j + 1])}" z="${fmt(mesh.positions[j + 2])}"/>`);
    for (let j = 0; j < mesh.indices.length; j += 3) t.push(`<triangle v1="${mesh.indices[j]}" v2="${mesh.indices[j + 1]}" v3="${mesh.indices[j + 2]}"/>`);
    const mat = colored ? ` pid="${matId}" pindex="${i}"` : '';
    parts.push(`<object id="${i + 1}" type="model" name="${xmlEsc(name)}"${mat}><mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh></object>`);
  });
  if (colored) parts.unshift(`<basematerials id="${matId}">${objects.map(o => `<base name="${xmlEsc(o.name)}" displaycolor="${/^#[0-9A-Fa-f]{6}$/.test(o.color || '') ? o.color.toUpperCase() : '#808080'}"/>`).join('')}</basematerials>`);
  const items = objects.map((o, i) => {
    const [x, y, z] = o.offset || [0, 0, 0];
    return `<item objectid="${i + 1}" transform="1 0 0 0 1 0 0 0 1 ${fmt(x)} ${fmt(y)} ${fmt(z)}"/>`;
  }).join('');
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${xmlEsc(title)}</metadata><metadata name="Application">Hawkridge ${xmlEsc(app)}</metadata><resources>${parts.join('')}</resources><build>${items}</build></model>\n`;
  const types = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>\n';
  const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n';
  return zipStore([
    { name: '[Content_Types].xml', data: utf8(types) },
    { name: '_rels/.rels', data: utf8(rels) },
    { name: '3D/3dmodel.model', data: utf8(model) }
  ]);
}

// ---- fits.gen.mjs
// Generated by scripts/gen-fit-data.mjs from data/fits. Do not edit.
// ISO 286 deviations in µm as [over, upTo, upper, lower]; a size d belongs to the row over < d <= upTo.
const FIT_SOURCES = Object.freeze([{"id":"misumi","maker":"MISUMI","title":"MISUMI Technical Data: Basis of Fitting Selection / Dimensional Tolerances and Fitting (Drawing Manual in JIS series; excerpted and edited from JIS B 0401-2 (1998), the Japanese adoption of ISO 286-2)","url":"https://uk.misumi-ec.com/files/images/techblog/1_general-tolerances/tolerance-tables-according-to-ji.pdf","sha256":"0a207b330c4dc69f5b3723b5d0906b36782e51fca607366a32f0f19a1ac24c08","tables":[{"side":"shaft","page":2,"printedPages":"2","table":"Dimension Tolerance for Generally Used Hole Fits (Class of Tolerance Range for Shafts)"},{"side":"hole","page":2,"printedPages":"2","table":"Dimension Tolerance for Generally Used Shaft Fits (Class of Tolerance Range for Holes)"}]},{"id":"nsk","maker":"NSK","title":"NSK Fits and Clearances Pocket Guide (© NSK 2006; distributor-hosted copy of the NSK document)","url":"https://www.bearing.co.il/FITS06.pdf","sha256":"5f9106aaf61de0c27a113c69b5dbec8bc2f08c448f8c7225988f87fdc9d1435d","tables":[{"side":"shaft","page":6,"printedPages":"6-7","table":"Tolerances for Shaft Diameters"},{"side":"hole","page":7,"printedPages":"8-9","table":"Tolerances for Housing Bore Diameters"}]},{"id":"schaeffler","maker":"Schaeffler","title":"Schaeffler Technical Pocket Guide STT, 4th edition (STT 2025-03), chapter Tolerances and fits: ISO tolerances for shafts and ISO tolerances for holes (selection from ISO 286-2)","url":"https://www.schaeffler.com/remotemedien/media/_shared_media/08_media_library/01_publications/schaeffler_2/catalogue_1/downloads_6/stt_de_en.pdf","sha256":"ccf045993bce92f95a72ec7e8001d1e23663ed5dd48280d918dd2fbcaa01243f","tables":[{"side":"shaft","page":456,"printedPages":"438-441","table":"ISO tolerances for shafts"},{"side":"hole","page":460,"printedPages":"442-445","table":"ISO tolerances for holes"}]}]);
const HOLE_DEVIATIONS = Object.freeze({"F6":[[3,6,18,10],[6,10,22,13],[10,14,27,16],[14,18,27,16],[18,24,33,20],[24,30,33,20],[30,40,41,25],[40,50,41,25],[50,65,49,30],[65,80,49,30],[80,100,58,36],[100,120,58,36],[120,140,68,43],[140,160,68,43],[160,180,68,43],[180,200,79,50],[200,225,79,50],[225,250,79,50],[250,280,88,56],[280,315,88,56],[315,355,98,62],[355,400,98,62],[400,450,108,68],[450,500,108,68]],"F7":[[3,6,22,10],[6,10,28,13],[10,14,34,16],[14,18,34,16],[18,24,41,20],[24,30,41,20],[30,40,50,25],[40,50,50,25],[50,65,60,30],[65,80,60,30],[80,100,71,36],[100,120,71,36],[120,140,83,43],[140,160,83,43],[160,180,83,43],[180,200,96,50],[200,225,96,50],[225,250,96,50],[250,280,108,56],[280,315,108,56],[315,355,119,62],[355,400,119,62],[400,450,131,68],[450,500,131,68]],"G6":[[3,6,12,4],[6,10,14,5],[10,14,17,6],[14,18,17,6],[18,24,20,7],[24,30,20,7],[30,40,25,9],[40,50,25,9],[50,65,29,10],[65,80,29,10],[80,100,34,12],[100,120,34,12],[120,140,39,14],[140,160,39,14],[160,180,39,14],[180,200,44,15],[200,225,44,15],[225,250,44,15],[250,280,49,17],[280,315,49,17],[315,355,54,18],[355,400,54,18],[400,450,60,20],[450,500,60,20]],"G7":[[3,6,16,4],[6,10,20,5],[10,14,24,6],[14,18,24,6],[18,24,28,7],[24,30,28,7],[30,40,34,9],[40,50,34,9],[50,65,40,10],[65,80,40,10],[80,100,47,12],[100,120,47,12],[120,140,54,14],[140,160,54,14],[160,180,54,14],[180,200,61,15],[200,225,61,15],[225,250,61,15],[250,280,69,17],[280,315,69,17],[315,355,75,18],[355,400,75,18],[400,450,83,20],[450,500,83,20]],"H6":[[3,6,8,0],[6,10,9,0],[10,14,11,0],[14,18,11,0],[18,24,13,0],[24,30,13,0],[30,40,16,0],[40,50,16,0],[50,65,19,0],[65,80,19,0],[80,100,22,0],[100,120,22,0],[120,140,25,0],[140,160,25,0],[160,180,25,0],[180,200,29,0],[200,225,29,0],[225,250,29,0],[250,280,32,0],[280,315,32,0],[315,355,36,0],[355,400,36,0],[400,450,40,0],[450,500,40,0]],"H7":[[3,6,12,0],[6,10,15,0],[10,14,18,0],[14,18,18,0],[18,24,21,0],[24,30,21,0],[30,40,25,0],[40,50,25,0],[50,65,30,0],[65,80,30,0],[80,100,35,0],[100,120,35,0],[120,140,40,0],[140,160,40,0],[160,180,40,0],[180,200,46,0],[200,225,46,0],[225,250,46,0],[250,280,52,0],[280,315,52,0],[315,355,57,0],[355,400,57,0],[400,450,63,0],[450,500,63,0]],"H8":[[3,6,18,0],[6,10,22,0],[10,14,27,0],[14,18,27,0],[18,24,33,0],[24,30,33,0],[30,40,39,0],[40,50,39,0],[50,65,46,0],[65,80,46,0],[80,100,54,0],[100,120,54,0],[120,140,63,0],[140,160,63,0],[160,180,63,0],[180,200,72,0],[200,225,72,0],[225,250,72,0],[250,280,81,0],[280,315,81,0],[315,355,89,0],[355,400,89,0],[400,450,97,0],[450,500,97,0]],"JS6":[[3,6,4,-4],[6,10,4.5,-4.5],[10,14,5.5,-5.5],[14,18,5.5,-5.5],[18,24,6.5,-6.5],[24,30,6.5,-6.5],[30,40,8,-8],[40,50,8,-8],[50,65,9.5,-9.5],[65,80,9.5,-9.5],[80,100,11,-11],[100,120,11,-11],[120,140,12.5,-12.5],[140,160,12.5,-12.5],[160,180,12.5,-12.5],[180,200,14.5,-14.5],[200,225,14.5,-14.5],[225,250,14.5,-14.5],[250,280,16,-16],[280,315,16,-16],[315,355,18,-18],[355,400,18,-18],[400,450,20,-20],[450,500,20,-20]],"JS7":[[3,6,6,-6],[6,10,7.5,-7.5],[10,14,9,-9],[14,18,9,-9],[18,24,10.5,-10.5],[24,30,10.5,-10.5],[30,40,12.5,-12.5],[40,50,12.5,-12.5],[50,65,15,-15],[65,80,15,-15],[80,100,17.5,-17.5],[100,120,17.5,-17.5],[120,140,20,-20],[140,160,20,-20],[160,180,20,-20],[180,200,23,-23],[200,225,23,-23],[225,250,23,-23],[250,280,26,-26],[280,315,26,-26],[315,355,28.5,-28.5],[355,400,28.5,-28.5],[400,450,31.5,-31.5],[450,500,31.5,-31.5]],"K6":[[3,6,2,-6],[6,10,2,-7],[10,14,2,-9],[14,18,2,-9],[18,24,2,-11],[24,30,2,-11],[30,40,3,-13],[40,50,3,-13],[50,65,4,-15],[65,80,4,-15],[80,100,4,-18],[100,120,4,-18],[120,140,4,-21],[140,160,4,-21],[160,180,4,-21],[180,200,5,-24],[200,225,5,-24],[225,250,5,-24],[250,280,5,-27],[280,315,5,-27],[315,355,7,-29],[355,400,7,-29],[400,450,8,-32],[450,500,8,-32]],"K7":[[3,6,3,-9],[6,10,5,-10],[10,14,6,-12],[14,18,6,-12],[18,24,6,-15],[24,30,6,-15],[30,40,7,-18],[40,50,7,-18],[50,65,9,-21],[65,80,9,-21],[80,100,10,-25],[100,120,10,-25],[120,140,12,-28],[140,160,12,-28],[160,180,12,-28],[180,200,13,-33],[200,225,13,-33],[225,250,13,-33],[250,280,16,-36],[280,315,16,-36],[315,355,17,-40],[355,400,17,-40],[400,450,18,-45],[450,500,18,-45]],"M6":[[3,6,-1,-9],[6,10,-3,-12],[10,14,-4,-15],[14,18,-4,-15],[18,24,-4,-17],[24,30,-4,-17],[30,40,-4,-20],[40,50,-4,-20],[50,65,-5,-24],[65,80,-5,-24],[80,100,-6,-28],[100,120,-6,-28],[120,140,-8,-33],[140,160,-8,-33],[160,180,-8,-33],[180,200,-8,-37],[200,225,-8,-37],[225,250,-8,-37],[250,280,-9,-41],[280,315,-9,-41],[315,355,-10,-46],[355,400,-10,-46],[400,450,-10,-50],[450,500,-10,-50]],"M7":[[3,6,0,-12],[6,10,0,-15],[10,14,0,-18],[14,18,0,-18],[18,24,0,-21],[24,30,0,-21],[30,40,0,-25],[40,50,0,-25],[50,65,0,-30],[65,80,0,-30],[80,100,0,-35],[100,120,0,-35],[120,140,0,-40],[140,160,0,-40],[160,180,0,-40],[180,200,0,-46],[200,225,0,-46],[225,250,0,-46],[250,280,0,-52],[280,315,0,-52],[315,355,0,-57],[355,400,0,-57],[400,450,0,-63],[450,500,0,-63]],"N6":[[3,6,-5,-13],[6,10,-7,-16],[10,14,-9,-20],[14,18,-9,-20],[18,24,-11,-24],[24,30,-11,-24],[30,40,-12,-28],[40,50,-12,-28],[50,65,-14,-33],[65,80,-14,-33],[80,100,-16,-38],[100,120,-16,-38],[120,140,-20,-45],[140,160,-20,-45],[160,180,-20,-45],[180,200,-22,-51],[200,225,-22,-51],[225,250,-22,-51],[250,280,-25,-57],[280,315,-25,-57],[315,355,-26,-62],[355,400,-26,-62],[400,450,-27,-67],[450,500,-27,-67]],"N7":[[3,6,-4,-16],[6,10,-4,-19],[10,14,-5,-23],[14,18,-5,-23],[18,24,-7,-28],[24,30,-7,-28],[30,40,-8,-33],[40,50,-8,-33],[50,65,-9,-39],[65,80,-9,-39],[80,100,-10,-45],[100,120,-10,-45],[120,140,-12,-52],[140,160,-12,-52],[160,180,-12,-52],[180,200,-14,-60],[200,225,-14,-60],[225,250,-14,-60],[250,280,-14,-66],[280,315,-14,-66],[315,355,-16,-73],[355,400,-16,-73],[400,450,-17,-80],[450,500,-17,-80]],"P6":[[3,6,-9,-17],[6,10,-12,-21],[10,14,-15,-26],[14,18,-15,-26],[18,24,-18,-31],[24,30,-18,-31],[30,40,-21,-37],[40,50,-21,-37],[50,65,-26,-45],[65,80,-26,-45],[80,100,-30,-52],[100,120,-30,-52],[120,140,-36,-61],[140,160,-36,-61],[160,180,-36,-61],[180,200,-41,-70],[200,225,-41,-70],[225,250,-41,-70],[250,280,-47,-79],[280,315,-47,-79],[315,355,-51,-87],[355,400,-51,-87],[400,450,-55,-95],[450,500,-55,-95]],"P7":[[3,6,-8,-20],[6,10,-9,-24],[10,14,-11,-29],[14,18,-11,-29],[18,24,-14,-35],[24,30,-14,-35],[30,40,-17,-42],[40,50,-17,-42],[50,65,-21,-51],[65,80,-21,-51],[80,100,-24,-59],[100,120,-24,-59],[120,140,-28,-68],[140,160,-28,-68],[160,180,-28,-68],[180,200,-33,-79],[200,225,-33,-79],[225,250,-33,-79],[250,280,-36,-88],[280,315,-36,-88],[315,355,-41,-98],[355,400,-41,-98],[400,450,-45,-108],[450,500,-45,-108]]});
const SHAFT_DEVIATIONS = Object.freeze({"f6":[[1,3,-6,-12],[3,6,-10,-18],[6,10,-13,-22],[10,14,-16,-27],[14,18,-16,-27],[18,24,-20,-33],[24,30,-20,-33],[30,40,-25,-41],[40,50,-25,-41],[50,65,-30,-49],[65,80,-30,-49],[80,100,-36,-58],[100,120,-36,-58],[120,140,-43,-68],[140,160,-43,-68],[160,180,-43,-68],[180,200,-50,-79],[200,225,-50,-79],[225,250,-50,-79],[250,280,-56,-88],[280,315,-56,-88],[315,355,-62,-98],[355,400,-62,-98],[400,450,-68,-108],[450,500,-68,-108]],"g5":[[1,3,-2,-6],[3,6,-4,-9],[6,10,-5,-11],[10,14,-6,-14],[14,18,-6,-14],[18,24,-7,-16],[24,30,-7,-16],[30,40,-9,-20],[40,50,-9,-20],[50,65,-10,-23],[65,80,-10,-23],[80,100,-12,-27],[100,120,-12,-27],[120,140,-14,-32],[140,160,-14,-32],[160,180,-14,-32],[180,200,-15,-35],[200,225,-15,-35],[225,250,-15,-35],[250,280,-17,-40],[280,315,-17,-40],[315,355,-18,-43],[355,400,-18,-43],[400,450,-20,-47],[450,500,-20,-47]],"g6":[[1,3,-2,-8],[3,6,-4,-12],[6,10,-5,-14],[10,14,-6,-17],[14,18,-6,-17],[18,24,-7,-20],[24,30,-7,-20],[30,40,-9,-25],[40,50,-9,-25],[50,65,-10,-29],[65,80,-10,-29],[80,100,-12,-34],[100,120,-12,-34],[120,140,-14,-39],[140,160,-14,-39],[160,180,-14,-39],[180,200,-15,-44],[200,225,-15,-44],[225,250,-15,-44],[250,280,-17,-49],[280,315,-17,-49],[315,355,-18,-54],[355,400,-18,-54],[400,450,-20,-60],[450,500,-20,-60]],"h5":[[1,3,0,-4],[3,6,0,-5],[6,10,0,-6],[10,14,0,-8],[14,18,0,-8],[18,24,0,-9],[24,30,0,-9],[30,40,0,-11],[40,50,0,-11],[50,65,0,-13],[65,80,0,-13],[80,100,0,-15],[100,120,0,-15],[120,140,0,-18],[140,160,0,-18],[160,180,0,-18],[180,200,0,-20],[200,225,0,-20],[225,250,0,-20],[250,280,0,-23],[280,315,0,-23],[315,355,0,-25],[355,400,0,-25],[400,450,0,-27],[450,500,0,-27]],"h6":[[1,3,0,-6],[3,6,0,-8],[6,10,0,-9],[10,14,0,-11],[14,18,0,-11],[18,24,0,-13],[24,30,0,-13],[30,40,0,-16],[40,50,0,-16],[50,65,0,-19],[65,80,0,-19],[80,100,0,-22],[100,120,0,-22],[120,140,0,-25],[140,160,0,-25],[160,180,0,-25],[180,200,0,-29],[200,225,0,-29],[225,250,0,-29],[250,280,0,-32],[280,315,0,-32],[315,355,0,-36],[355,400,0,-36],[400,450,0,-40],[450,500,0,-40]],"h7":[[1,3,0,-10],[3,6,0,-12],[6,10,0,-15],[10,14,0,-18],[14,18,0,-18],[18,24,0,-21],[24,30,0,-21],[30,40,0,-25],[40,50,0,-25],[50,65,0,-30],[65,80,0,-30],[80,100,0,-35],[100,120,0,-35],[120,140,0,-40],[140,160,0,-40],[160,180,0,-40],[180,200,0,-46],[200,225,0,-46],[225,250,0,-46],[250,280,0,-52],[280,315,0,-52],[315,355,0,-57],[355,400,0,-57],[400,450,0,-63],[450,500,0,-63]],"h8":[[1,3,0,-14],[3,6,0,-18],[6,10,0,-22],[10,14,0,-27],[14,18,0,-27],[18,24,0,-33],[24,30,0,-33],[30,40,0,-39],[40,50,0,-39],[50,65,0,-46],[65,80,0,-46],[80,100,0,-54],[100,120,0,-54],[120,140,0,-63],[140,160,0,-63],[160,180,0,-63],[180,200,0,-72],[200,225,0,-72],[225,250,0,-72],[250,280,0,-81],[280,315,0,-81],[315,355,0,-89],[355,400,0,-89],[400,450,0,-97],[450,500,0,-97]],"h9":[[1,3,0,-25],[3,6,0,-30],[6,10,0,-36],[10,14,0,-43],[14,18,0,-43],[18,24,0,-52],[24,30,0,-52],[30,40,0,-62],[40,50,0,-62],[50,65,0,-74],[65,80,0,-74],[80,100,0,-87],[100,120,0,-87],[120,140,0,-100],[140,160,0,-100],[160,180,0,-100],[180,200,0,-115],[200,225,0,-115],[225,250,0,-115],[250,280,0,-130],[280,315,0,-130],[315,355,0,-140],[355,400,0,-140],[400,450,0,-155],[450,500,0,-155]],"js5":[[1,3,2,-2],[3,6,2.5,-2.5],[6,10,3,-3],[10,14,4,-4],[14,18,4,-4],[18,24,4.5,-4.5],[24,30,4.5,-4.5],[30,40,5.5,-5.5],[40,50,5.5,-5.5],[50,65,6.5,-6.5],[65,80,6.5,-6.5],[80,100,7.5,-7.5],[100,120,7.5,-7.5],[120,140,9,-9],[140,160,9,-9],[160,180,9,-9],[180,200,10,-10],[200,225,10,-10],[225,250,10,-10],[250,280,11.5,-11.5],[280,315,11.5,-11.5],[315,355,12.5,-12.5],[355,400,12.5,-12.5],[400,450,13.5,-13.5],[450,500,13.5,-13.5]],"js6":[[1,3,3,-3],[3,6,4,-4],[6,10,4.5,-4.5],[10,14,5.5,-5.5],[14,18,5.5,-5.5],[18,24,6.5,-6.5],[24,30,6.5,-6.5],[30,40,8,-8],[40,50,8,-8],[50,65,9.5,-9.5],[65,80,9.5,-9.5],[80,100,11,-11],[100,120,11,-11],[120,140,12.5,-12.5],[140,160,12.5,-12.5],[160,180,12.5,-12.5],[180,200,14.5,-14.5],[200,225,14.5,-14.5],[225,250,14.5,-14.5],[250,280,16,-16],[280,315,16,-16],[315,355,18,-18],[355,400,18,-18],[400,450,20,-20],[450,500,20,-20]],"k5":[[1,3,4,0],[3,6,6,1],[6,10,7,1],[10,14,9,1],[14,18,9,1],[18,24,11,2],[24,30,11,2],[30,40,13,2],[40,50,13,2],[50,65,15,2],[65,80,15,2],[80,100,18,3],[100,120,18,3],[120,140,21,3],[140,160,21,3],[160,180,21,3],[180,200,24,4],[200,225,24,4],[225,250,24,4],[250,280,27,4],[280,315,27,4],[315,355,29,4],[355,400,29,4],[400,450,32,5],[450,500,32,5]],"k6":[[1,3,6,0],[3,6,9,1],[6,10,10,1],[10,14,12,1],[14,18,12,1],[18,24,15,2],[24,30,15,2],[30,40,18,2],[40,50,18,2],[50,65,21,2],[65,80,21,2],[80,100,25,3],[100,120,25,3],[120,140,28,3],[140,160,28,3],[160,180,28,3],[180,200,33,4],[200,225,33,4],[225,250,33,4],[250,280,36,4],[280,315,36,4],[315,355,40,4],[355,400,40,4],[400,450,45,5],[450,500,45,5]],"m5":[[1,3,6,2],[3,6,9,4],[6,10,12,6],[10,14,15,7],[14,18,15,7],[18,24,17,8],[24,30,17,8],[30,40,20,9],[40,50,20,9],[50,65,24,11],[65,80,24,11],[80,100,28,13],[100,120,28,13],[120,140,33,15],[140,160,33,15],[160,180,33,15],[180,200,37,17],[200,225,37,17],[225,250,37,17],[250,280,43,20],[280,315,43,20],[315,355,46,21],[355,400,46,21],[400,450,50,23],[450,500,50,23]],"m6":[[1,3,8,2],[3,6,12,4],[6,10,15,6],[10,14,18,7],[14,18,18,7],[18,24,21,8],[24,30,21,8],[30,40,25,9],[40,50,25,9],[50,65,30,11],[65,80,30,11],[80,100,35,13],[100,120,35,13],[120,140,40,15],[140,160,40,15],[160,180,40,15],[180,200,46,17],[200,225,46,17],[225,250,46,17],[250,280,52,20],[280,315,52,20],[315,355,57,21],[355,400,57,21],[400,450,63,23],[450,500,63,23]],"n6":[[1,3,10,4],[3,6,16,8],[6,10,19,10],[10,14,23,12],[14,18,23,12],[18,24,28,15],[24,30,28,15],[30,40,33,17],[40,50,33,17],[50,65,39,20],[65,80,39,20],[80,100,45,23],[100,120,45,23],[120,140,52,27],[140,160,52,27],[160,180,52,27],[180,200,60,31],[200,225,60,31],[225,250,60,31],[250,280,66,34],[280,315,66,34],[315,355,73,37],[355,400,73,37],[400,450,80,40],[450,500,80,40]],"p6":[[1,3,12,6],[3,6,20,12],[6,10,24,15],[10,14,29,18],[14,18,29,18],[18,24,35,22],[24,30,35,22],[30,40,42,26],[40,50,42,26],[50,65,51,32],[65,80,51,32],[80,100,59,37],[100,120,59,37],[120,140,68,43],[140,160,68,43],[160,180,68,43],[180,200,79,50],[200,225,79,50],[225,250,79,50],[250,280,88,56],[280,315,88,56],[315,355,98,62],[355,400,98,62],[400,450,108,68],[450,500,108,68]],"r6":[[3,6,23,15],[6,10,28,19],[10,14,34,23],[14,18,34,23],[18,24,41,28],[24,30,41,28],[30,40,50,34],[40,50,50,34],[50,65,60,41],[65,80,62,43],[80,100,73,51],[100,120,76,54],[120,140,88,63],[140,160,90,65],[160,180,93,68],[180,200,106,77],[200,225,109,80],[225,250,113,84],[250,280,126,94],[280,315,130,98],[315,355,144,108],[355,400,150,114],[400,450,166,126],[450,500,172,132]]});
const FIT_MISMATCHES = 0;

// ---- core.mjs
// TolSheet core: pure calculation module, no DOM.
//   Stack-up: worst case and statistical (root sum square) for a closing gap.
//   ISO fits: hole and shaft limits from the shipped ISO 286 tables (fits.gen.mjs).
//   Monte Carlo with a fixed, shown seed.
// Inputs are the fields as typed (strings). A blank field is never read as zero, and no
// result is ever NaN or Infinity: an impossible input returns a plain message instead.
// All lengths are millimetres; table deviations are micrometres.

const TOL_VERSION = '1.0.0';
const TOL_DP = 3; // decimals shown for lengths
const MAX_DIMS = 60;
const MC_DEFAULT_SAMPLES = 100000;
const MC_MAX_SAMPLES = 1000000;
const MC_DEFAULT_SEED = 20261220;

// ---- numbers in and out -----------------------------------------------------------------
// Reads one number. Blank is "missing", never zero. A comma is read as a decimal point,
// and a typographic minus as a minus.
function readNumber(raw, label, { min = -1e6, max = 1e6, integer = false, blank = 'missing' } = {}) {
  const text = raw === null || raw === undefined ? '' : String(raw).trim().replace(/^[\u2212\u2013]/, '-');
  if (text === '') return blank === 'missing' ? { ok: false, error: `Enter the ${label}.` } : { ok: true, value: null };
  const normal = /^[+-]?\d*,\d+$/.test(text) ? text.replace(',', '.') : text;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(normal)) return { ok: false, error: `The ${label} must be a number.` };
  const value = Number(normal);
  if (!Number.isFinite(value)) return { ok: false, error: `The ${label} must be a number.` };
  if (integer && !Number.isInteger(value)) return { ok: false, error: `The ${label} must be a whole number.` };
  if (value < min || value > max) return { ok: false, error: `The ${label} must be between ${min} and ${max}.` };
  return { ok: true, value: Object.is(value, -0) ? 0 : value };
}
// Fixed decimals, never "-0.000", never NaN.
function fmtMm(value, dp = TOL_DP) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const s = value.toFixed(dp);
  return /^-0\.?0*$/.test(s) ? s.slice(1) : s;
}
const fmtSigned = (value, dp = TOL_DP) => { const s = fmtMm(value, dp); return s && !s.startsWith('-') ? `+${s}` : s; };
const fmtPct = (value, dp = 1) => fmtMm(value * 100, dp);
const fmtUm = value => (value > 0 ? `+${value}` : String(value));

// ---- the stack ------------------------------------------------------------------------------
// A dimension: { name, nominal, plus, minus, dir }. Its largest size is nominal + plus and its
// smallest nominal - minus (either tolerance may be negative, but the largest may not be below
// the smallest). dir '+' adds to the gap, '-' takes it away.
const DIRECTIONS = Object.freeze(['+', '-']);
function blankDimension(n = 1) { return { name: `Dimension ${n}`, nominal: '', plus: '', minus: '', dir: '+' }; }
function defaultStack() {
  return {
    title: 'Shaft end play',
    partNumber: '',
    revision: '',
    author: '',
    date: '',
    reqMin: '0.05',
    reqMax: '0.5',
    dims: [
      { name: 'Housing bore depth', nominal: '40', plus: '0.1', minus: '0', dir: '+' },
      { name: 'Bearing width', nominal: '12', plus: '0', minus: '0.12', dir: '-' },
      { name: 'Spacer', nominal: '15.8', plus: '0.05', minus: '0.05', dir: '-' },
      { name: 'Bearing width', nominal: '12', plus: '0', minus: '0.12', dir: '-' }
    ]
  };
}

function readDim(d, i) {
  const label = d.name && String(d.name).trim() ? `"${String(d.name).trim()}"` : `dimension ${i + 1}`;
  const errors = [];
  const nominal = readNumber(d.nominal, `nominal of ${label}`, { min: -100000, max: 100000 });
  const plus = readNumber(d.plus, `plus tolerance of ${label}`, { min: -10000, max: 10000 });
  const minus = readNumber(d.minus, `minus tolerance of ${label}`, { min: -10000, max: 10000 });
  for (const r of [nominal, plus, minus]) if (!r.ok) errors.push(r.error);
  if (!DIRECTIONS.includes(d.dir)) errors.push(`Choose whether ${label} adds to or takes from the gap.`);
  if (errors.length) return { errors };
  if (plus.value + minus.value < 0) return { errors: [`The plus and minus tolerances of ${label} leave its largest size below its smallest.`] };
  const name = String(d.name ?? '').trim() || `Dimension ${i + 1}`;
  const s = d.dir === '+' ? 1 : -1;
  const max = nominal.value + plus.value;
  const min = nominal.value - minus.value;
  const mean = (max + min) / 2; // the asymmetric tolerance re-centred on its mean
  const half = (max - min) / 2;
  return { name, dir: d.dir, sign: s, nominal: nominal.value, plus: plus.value, minus: minus.value, max, min, mean, half };
}

// The closing gap. Returns { ok, nominal, worst: {min, max}, stat: {mean, sigma, half, min, max},
// shares: [...], check: {...} } or { ok: false, errors }.
function calcStack(stack) {
  const dims = Array.isArray(stack?.dims) ? stack.dims : [];
  if (!dims.length) return { ok: false, errors: ['Add at least one dimension.'] };
  if (dims.length > MAX_DIMS) return { ok: false, errors: [`At most ${MAX_DIMS} dimensions in one stack.`] };
  const errors = [];
  const read = dims.map((d, i) => { const r = readDim(d, i); if (r.errors) errors.push(...r.errors); return r; });
  const reqMin = readNumber(stack.reqMin, 'required minimum gap', { min: -100000, max: 100000, blank: 'none' });
  const reqMax = readNumber(stack.reqMax, 'required maximum gap', { min: -100000, max: 100000, blank: 'none' });
  for (const r of [reqMin, reqMax]) if (!r.ok) errors.push(r.error);
  if (!errors.length && reqMin.value !== null && reqMax.value !== null && reqMin.value > reqMax.value) errors.push('The required minimum gap is larger than the required maximum.');
  if (errors.length) return { ok: false, errors };
  let nominal = 0, worstMin = 0, worstMax = 0, mean = 0, sumHalf = 0, sumSq = 0;
  for (const d of read) {
    nominal += d.sign * d.nominal;
    worstMax += d.sign > 0 ? d.max : -d.min;
    worstMin += d.sign > 0 ? d.min : -d.max;
    mean += d.sign * d.mean;
    sumHalf += d.half;
    sumSq += d.half * d.half;
  }
  const rss = Math.sqrt(sumSq);
  const shares = read.map(d => ({
    name: d.name, dir: d.dir, nominal: d.nominal, plus: d.plus, minus: d.minus, min: d.min, max: d.max, mean: d.mean, half: d.half,
    contribution: d.sign * d.nominal,
    worstShare: sumHalf > 0 ? d.half / sumHalf : 0,
    statShare: sumSq > 0 ? d.half * d.half / sumSq : 0
  }));
  const stat = { mean, half: rss, sigma: rss / 3, min: mean - rss, max: mean + rss };
  const limits = { min: reqMin.value, max: reqMax.value };
  const judge = (lo, hi) => {
    if (limits.min === null && limits.max === null) return null;
    const okMin = limits.min === null || lo >= limits.min - 1e-9;
    const okMax = limits.max === null || hi <= limits.max + 1e-9;
    return { pass: okMin && okMax, okMin, okMax };
  };
  const outside = stat.sigma > 0 ? normalOutside(stat.mean, stat.sigma, limits.min, limits.max) : (judge(stat.mean, stat.mean)?.pass === false ? 1 : 0);
  return {
    ok: true,
    count: read.length,
    nominal,
    worst: { min: worstMin, max: worstMax, half: sumHalf },
    stat,
    shares,
    limits,
    check: { worst: judge(worstMin, worstMax), stat: judge(stat.min, stat.max), statOutside: limits.min === null && limits.max === null ? null : outside }
  };
}

// ---- normal distribution ------------------------------------------------------------------------
// erf by the Abramowitz and Stegun 7.1.26 rational approximation (|error| < 1.5e-7).
function erf(x) {
  const s = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
const normalCdf = (x, mean, sigma) => 0.5 * (1 + erf((x - mean) / (sigma * Math.SQRT2)));
// Fraction of a normal distribution outside [lo, hi] (either may be null).
function normalOutside(mean, sigma, lo, hi) {
  let p = 0;
  if (lo !== null) p += normalCdf(lo, mean, sigma);
  if (hi !== null) p += 1 - normalCdf(hi, mean, sigma);
  return Math.min(1, Math.max(0, p));
}

// ---- Monte Carlo ------------------------------------------------------------------------------------
// xorshift32 (Marsaglia, 2003) on a 32-bit state; the seed is shown and can be typed in.
function tolRandom(seed) {
  let x = (Number(seed) >>> 0) || 0x9e3779b9;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}
// Normal samples by the Box-Muller transform.
function normalSampler(rand) {
  let spare = null;
  return () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    let u = 0;
    while (u === 0) u = rand();
    const v = rand();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
}
// Each dimension is drawn normal about its mean with sigma = half range / 3 (the stated
// assumption of the statistical result); the gap of each draw is added up.
function monteCarlo(stack, { samples = MC_DEFAULT_SAMPLES, seed = MC_DEFAULT_SEED } = {}) {
  const base = calcStack(stack);
  if (!base.ok) return base;
  const n = readNumber(samples, 'number of samples', { min: 1000, max: MC_MAX_SAMPLES, integer: true });
  const s = readNumber(seed, 'seed', { min: 0, max: 4294967295, integer: true });
  const errors = [n, s].filter(r => !r.ok).map(r => r.error);
  if (errors.length) return { ok: false, errors };
  const normal = normalSampler(tolRandom(s.value));
  const dims = base.shares.map(d => ({ sign: d.dir === '+' ? 1 : -1, mean: d.mean, sigma: d.half / 3 }));
  const values = new Float64Array(n.value);
  let sum = 0;
  for (let i = 0; i < n.value; i++) {
    let g = 0;
    for (const d of dims) g += d.sign * (d.mean + d.sigma * normal());
    values[i] = g;
    sum += g;
  }
  const mean = sum / n.value;
  let sq = 0, below = 0, above = 0;
  for (const g of values) {
    sq += (g - mean) * (g - mean);
    if (base.limits.min !== null && g < base.limits.min) below++;
    if (base.limits.max !== null && g > base.limits.max) above++;
  }
  const sd = n.value > 1 ? Math.sqrt(sq / (n.value - 1)) : 0;
  values.sort();
  const pick = q => values[Math.min(n.value - 1, Math.max(0, Math.round(q * (n.value - 1))))];
  // Sampling error (one standard error) of the mean and of mean ± 3 sd, for normal draws.
  const seMean = sd / Math.sqrt(n.value);
  const seSd = sd / Math.sqrt(2 * (n.value - 1));
  const seLimit = Math.sqrt(seMean * seMean + 9 * seSd * seSd);
  return {
    ok: true,
    samples: n.value,
    seed: s.value,
    mean, sd,
    min3: mean - 3 * sd, max3: mean + 3 * sd,
    low: values[0], high: values[n.value - 1],
    p00135: pick(0.00135), p99865: pick(0.99865),
    outside: base.limits.min === null && base.limits.max === null ? null : (below + above) / n.value,
    below, above,
    se: { mean: seMean, sd: seSd, limit: seLimit },
    // The stated sampling error: three standard errors.
    error3: { mean: 3 * seMean, limit: 3 * seLimit }
  };
}

// ---- ISO fits ----------------------------------------------------------------------------------------
const HOLE_CLASSES = Object.freeze(Object.keys(HOLE_DEVIATIONS));
const SHAFT_CLASSES = Object.freeze(Object.keys(SHAFT_DEVIATIONS));
const classSort = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const HOLE_CLASS_LIST = Object.freeze([...HOLE_CLASSES].sort(classSort));
const SHAFT_CLASS_LIST = Object.freeze([...SHAFT_CLASSES].sort(classSort));
// Which sizes each class is shipped for, grouped: "Holes over 3 up to 500 mm: F6, F7, ...".
function coverageText() {
  const part = (label, table, list) => {
    const groups = new Map();
    for (const cls of list) { const r = table[cls], key = `over ${r[0][0]} up to ${r[r.length - 1][1]} mm`; groups.set(key, [...(groups.get(key) || []), cls]); }
    return [...groups].map(([k, cs]) => `${label} ${k}: ${cs.join(', ')}.`).join(' ');
  };
  const holeFrom = Math.min(...HOLE_CLASS_LIST.map(c => HOLE_DEVIATIONS[c][0][0])), shaftFrom = Math.min(...SHAFT_CLASS_LIST.map(c => SHAFT_DEVIATIONS[c][0][0]));
  return `${part('Holes', HOLE_DEVIATIONS, HOLE_CLASS_LIST)} ${part('Shafts', SHAFT_DEVIATIONS, SHAFT_CLASS_LIST)} Holes up to ${holeFrom} mm, shafts up to ${shaftFrom} mm and other classes are refused rather than guessed.`;
}
// Size range rule of the tables: a size d belongs to the row "over a, up to and including b".
function deviation(side, cls, size) {
  const table = side === 'hole' ? HOLE_DEVIATIONS : SHAFT_DEVIATIONS;
  const rows = table[cls];
  if (!rows) return { ok: false, error: `${cls} is not in the shipped ${side} tables.` };
  const row = rows.find(([over, upTo]) => size > over && size <= upTo);
  if (!row) {
    const from = rows[0][0], to = rows[rows.length - 1][1];
    return { ok: false, error: `${cls} is shipped for sizes over ${from} mm up to ${to} mm; ${fmtMm(size)} mm is outside (see "Where the tables come from").` };
  }
  const [over, upTo, upper, lower] = row;
  return { ok: true, cls, over, upTo, upper, lower };
}
function fitName(hole, shaft) { return `${hole}/${shaft}`; }
// A fit of a hole class and a shaft class at one nominal size.
function calcFit({ size, hole, shaft } = {}) {
  const d = readNumber(size, 'nominal size', { min: 0.001, max: 500 });
  if (!d.ok) return { ok: false, errors: [d.error] };
  const h = deviation('hole', hole, d.value);
  const s = deviation('shaft', shaft, d.value);
  const errors = [h, s].filter(r => !r.ok).map(r => r.error);
  if (errors.length) return { ok: false, errors };
  const um = v => v / 1000;
  const holeMax = d.value + um(h.upper), holeMin = d.value + um(h.lower);
  const shaftMax = d.value + um(s.upper), shaftMin = d.value + um(s.lower);
  // Clearance in micrometres first, so that the kind is decided exactly.
  const maxClearUm = h.upper - s.lower;
  const minClearUm = h.lower - s.upper;
  const kind = minClearUm >= 0 ? 'clearance' : maxClearUm <= 0 ? 'interference' : 'transition';
  return {
    ok: true,
    size: d.value, name: fitName(hole, shaft), kind,
    hole: { cls: hole, upper: h.upper, lower: h.lower, max: holeMax, min: holeMin, over: h.over, upTo: h.upTo },
    shaft: { cls: shaft, upper: s.upper, lower: s.lower, max: shaftMax, min: shaftMin, over: s.over, upTo: s.upTo },
    maxClearance: um(maxClearUm), minClearance: um(minClearUm),
    maxInterference: um(-minClearUm), minInterference: um(-maxClearUm)
  };
}
// A fit as a stack dimension. what: 'hole' | 'shaft' | 'clearance' (diametral) | 'radial' (half).
const FIT_TAKES = Object.freeze(['hole', 'shaft', 'clearance', 'radial']);
function fitDimension(fit, what, dir = '+') {
  if (!fit?.ok) throw new Error('No valid fit.');
  const n = trim(fit.size);
  const mk = (name, max, min, nominal) => ({ name, nominal: trim(nominal), plus: trim(max - nominal), minus: trim(nominal - min), dir });
  if (what === 'hole') return mk(`Ø${n} ${fit.hole.cls} hole`, fit.hole.max, fit.hole.min, fit.size);
  if (what === 'shaft') return mk(`Ø${n} ${fit.shaft.cls} shaft`, fit.shaft.max, fit.shaft.min, fit.size);
  // Clearance and play: the nominal is the smallest value, so the minus tolerance is 0.
  if (what === 'clearance') return mk(`Ø${n} ${fit.name} clearance`, fit.maxClearance, fit.minClearance, fit.minClearance);
  if (what === 'radial') return mk(`Ø${n} ${fit.name} radial play`, fit.maxClearance / 2, fit.minClearance / 2, fit.minClearance / 2);
  throw new Error(`Unknown fit dimension: ${what}`);
}
// Shortest decimal text for a length (micrometre tables give at most 4 decimals in mm).
function trim(v) { const s = String(Number(v.toFixed(6))); return s === '-0' ? '0' : s; }

// ---- project file -------------------------------------------------------------------------------------
const PROJECT_FORMAT = 'hawkridge-tolsheet-project';
const TEXT_KEYS = ['title', 'partNumber', 'revision', 'author', 'date', 'reqMin', 'reqMax'];
const cleanText = (v, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').slice(0, max);
// Keeps the fields as typed (text), drops unknown keys and anything that is not text.
function normalizeStack(stack) {
  const s = stack && typeof stack === 'object' ? stack : {};
  const out = {};
  for (const k of TEXT_KEYS) out[k] = cleanText(s[k], k === 'title' ? 120 : 60);
  out.dims = (Array.isArray(s.dims) ? s.dims : []).slice(0, MAX_DIMS).map((d, i) => ({
    name: cleanText(d?.name, 80) || `Dimension ${i + 1}`,
    nominal: cleanText(d?.nominal, 30), plus: cleanText(d?.plus, 30), minus: cleanText(d?.minus, 30),
    dir: DIRECTIONS.includes(d?.dir) ? d.dir : '+'
  }));
  return out;
}
function normalizeFitInputs(f) {
  const v = f && typeof f === 'object' ? f : {};
  return { size: cleanText(v.size, 30) || '20', hole: HOLE_CLASSES.includes(v.hole) ? v.hole : 'H7', shaft: SHAFT_CLASSES.includes(v.shaft) ? v.shaft : 'g6' };
}
// One file holds the sheet on screen, the fit panel and every stack saved in this browser.
function exportProject({ current, fit, saved = [], mc = null }, now = new Date()) {
  return JSON.stringify({
    format: PROJECT_FORMAT, version: 1, app: 'TolSheet', appVersion: TOL_VERSION, savedAt: now.toISOString(),
    current: normalizeStack(current), fit: normalizeFitInputs(fit),
    monteCarlo: mc ? { samples: cleanText(mc.samples, 12), seed: cleanText(mc.seed, 12) } : undefined,
    saved: saved.map(s => ({ name: cleanText(s.name, 60), savedAt: cleanText(s.savedAt, 40), stack: normalizeStack(s.stack) }))
  }, null, 2);
}
function importProject(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This is not a TolSheet project file (it is not JSON).'); }
  if (!data || data.format !== PROJECT_FORMAT) throw new Error('This is not a TolSheet project file.');
  if (data.version !== 1) throw new Error(`This project file is version ${data.version}; this TolSheet reads version 1.`);
  return {
    current: normalizeStack(data.current),
    fit: normalizeFitInputs(data.fit),
    monteCarlo: data.monteCarlo && typeof data.monteCarlo === 'object' ? { samples: cleanText(data.monteCarlo.samples, 12) || String(MC_DEFAULT_SAMPLES), seed: cleanText(data.monteCarlo.seed, 12) || String(MC_DEFAULT_SEED) } : null,
    saved: (Array.isArray(data.saved) ? data.saved : []).filter(s => s && typeof s.name === 'string' && s.name.trim()).map(s => ({ name: s.name.trim().slice(0, 60), savedAt: cleanText(s.savedAt, 40), stack: normalizeStack(s.stack) }))
  };
}

// ---- CSV ----------------------------------------------------------------------------------------------------
const csvCell = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) || /^[=+\-@]/.test(s) && !/^[+-]?\d/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function stackCsv(stack, result = calcStack(stack)) {
  const rows = [['#', 'Dimension', 'Direction', 'Nominal (mm)', 'Plus (mm)', 'Minus (mm)', 'Smallest (mm)', 'Largest (mm)', 'Mean (mm)', 'Share worst case (%)', 'Share statistical (%)']];
  if (result.ok) {
    result.shares.forEach((d, i) => rows.push([i + 1, d.name, d.dir === '+' ? 'adds' : 'subtracts', fmtMm(d.nominal), fmtMm(d.plus), fmtMm(d.minus), fmtMm(d.min), fmtMm(d.max), fmtMm(d.mean, 4), fmtPct(d.worstShare), fmtPct(d.statShare)]));
    rows.push([]);
    for (const [k, v] of summaryRows(stack, result)) rows.push([k, v]);
  } else for (const e of result.errors) rows.push(['', e]);
  return rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ---- the figures shown for a stack (page, print view, PDF and CSV use the same text) ------------------------
function verdict(check) { return check === null ? 'no limit set' : check.pass ? 'PASS' : 'FAIL'; }
function summaryRows(stack, r) {
  const rows = [
    ['Nominal gap', `${fmtMm(r.nominal)} mm`],
    ['Worst case minimum', `${fmtMm(r.worst.min)} mm`],
    ['Worst case maximum', `${fmtMm(r.worst.max)} mm`],
    ['Statistical mean', `${fmtMm(r.stat.mean)} mm`],
    ['Statistical minimum (RSS)', `${fmtMm(r.stat.min)} mm`],
    ['Statistical maximum (RSS)', `${fmtMm(r.stat.max)} mm`],
    ['Gap standard deviation', `${fmtMm(r.stat.sigma, 4)} mm`],
    ['Required minimum', r.limits.min === null ? 'none' : `${fmtMm(r.limits.min)} mm`],
    ['Required maximum', r.limits.max === null ? 'none' : `${fmtMm(r.limits.max)} mm`],
    ['Worst case', verdict(r.check.worst)],
    ['Statistical', verdict(r.check.stat)]
  ];
  if (r.check.statOutside !== null) rows.push(['Expected outside the limits (statistical)', `${fmtPpm(r.check.statOutside)}`]);
  return rows;
}
function fmtPpm(p) { return p >= 0.001 ? `${fmtPct(p, 2)} %` : `${fmtMm(p * 1e6, 1)} ppm`; }
function mcRows(mc) {
  const rows = [
    ['Samples', String(mc.samples)],
    ['Seed', String(mc.seed)],
    ['Mean', `${fmtMm(mc.mean)} mm`],
    ['Standard deviation', `${fmtMm(mc.sd, 4)} mm`],
    ['Mean - 3 sd', `${fmtMm(mc.min3)} mm`],
    ['Mean + 3 sd', `${fmtMm(mc.max3)} mm`],
    ['Smallest drawn', `${fmtMm(mc.low)} mm`],
    ['Largest drawn', `${fmtMm(mc.high)} mm`],
    ['Sampling error (3 standard errors) of mean ± 3 sd', `${fmtMm(mc.error3.limit, 4)} mm`]
  ];
  if (mc.outside !== null) rows.push(['Drawn outside the limits', `${mc.below + mc.above} of ${mc.samples} (${fmtPpm(mc.outside)})`]);
  return rows;
}
const ASSUMPTIONS = Object.freeze([
  'Worst case: every dimension at the limit that makes the gap smallest, then largest.',
  'Statistical (root sum square): each tolerance is plus or minus 3 standard deviations of a normal distribution, the dimensions are independent, and an asymmetric tolerance is first re-centred on its mean. The statistical result holds only under this assumption.',
  'Monte Carlo: each dimension is drawn from the same normal distribution as the statistical result, with the seed shown, so the run can be repeated exactly.',
  'This sheet is an aid for a design review, not a substitute for it.'
]);
const TABLE_SOURCES_TEXT = FIT_SOURCES.map(s => `${s.maker}: ${s.title}, ${s.tables.map(t => `${t.side} table "${t.table}" (PDF page ${t.page})`).join('; ')}`);

// ---- pdf.mjs
// TolSheet PDF report, written by our own code (no library).
// A small PDF 1.4 writer: A4 pages, the standard Courier and Courier-Bold fonts (PDF base
// fonts, nothing embedded; every glyph is 600/1000 em wide, so text can be measured without
// font tables), WinAnsiEncoding, plain-text content streams and a byte-exact xref table.

const A4 = Object.freeze({ width: 595.28, height: 841.89 });
const MARGIN = 48;
const CHAR_EM = 0.6; // Courier advance width

// Unicode to WinAnsiEncoding (PDF 32000-1, Annex D.2). Latin-1 above 0xA0 keeps its code.
const WIN_ANSI_EXTRA = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
function winAnsiBytes(text) {
  const out = [];
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    if (c === 0x2212) out.push(0x2d); // minus sign: hyphen-minus
    else if (c >= 0x20 && c < 0x7f) out.push(c);
    else if (c >= 0xa0 && c <= 0xff) out.push(c);
    else if (WIN_ANSI_EXTRA[c]) out.push(WIN_ANSI_EXTRA[c]);
    else if (c === 0x09) out.push(0x20);
    else out.push(0x3f); // "?" for anything the font cannot show
  }
  return out;
}
// A PDF literal string: ( ) and \ escaped, bytes above 126 as octal escapes, so the file stays ASCII.
function pdfString(text) {
  let s = '(';
  for (const b of winAnsiBytes(text)) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) s += `\\${String.fromCharCode(b)}`;
    else if (b < 0x20 || b > 0x7e) s += `\\${b.toString(8).padStart(3, '0')}`;
    else s += String.fromCharCode(b);
  }
  return `${s})`;
}
const num = v => { const s = (Math.round(v * 100) / 100).toFixed(2).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
const textWidth = (text, size) => [...String(text)].length * CHAR_EM * size;

// Pages are lists of drawing operations: { t: 'text', x, y, size, bold, text } | { t: 'line', x1, y1, x2, y2, w } | { t: 'rect', x, y, w, h, gray }.
function pageStream(ops) {
  const out = [];
  for (const op of ops) {
    if (op.t === 'text') out.push(`BT /${op.bold ? 'F2' : 'F1'} ${num(op.size)} Tf ${num(op.x)} ${num(op.y)} Td ${pdfString(op.text)} Tj ET`);
    else if (op.t === 'line') out.push(`${num(op.w ?? 0.5)} w ${num(op.x1)} ${num(op.y1)} m ${num(op.x2)} ${num(op.y2)} l S`);
    else if (op.t === 'rect') out.push(`${num(op.gray)} g ${num(op.x)} ${num(op.y)} ${num(op.w)} ${num(op.h)} re f 0 g`);
  }
  return out.join('\n');
}
const pdfDate = d => {
  const p = n => String(n).padStart(2, '0');
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
};
// Assembles the file. Returns a Uint8Array (ASCII only).
function writePdf(pages, { title = '', author = '', subject = '', created = new Date() } = {}) {
  const objects = []; // index i holds object i + 1
  const add = body => { objects.push(body); return objects.length; };
  const catalog = add(null);
  const pagesObj = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  for (const ops of pages) {
    const stream = pageStream(ops);
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${num(A4.width)} ${num(A4.height)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title ${pdfString(title)} /Author ${pdfString(author)} /Subject ${pdfString(subject)} /Creator ${pdfString(`TolSheet ${TOL_VERSION} (Hawkridge apps)`)} /Producer ${pdfString('TolSheet PDF writer')} /CreationDate ${pdfString(pdfDate(created))} >>`);
  let body = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((obj, i) => { offsets.push(body.length); body += `${i + 1} 0 obj\n${obj}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(body.length);
  for (let i = 0; i < body.length; i++) {
    const c = body.charCodeAt(i);
    if (c > 0x7e && c !== 0x0a) throw new Error('PDF body must be ASCII.');
    bytes[i] = c;
  }
  return bytes;
}

// ---- simple flowing layout ------------------------------------------------------------------------
// Wraps text to at most `cols` characters per line, at spaces where it can.
function wrapText(text, cols) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (w.length > cols) { if (line) { out.push(line); line = ''; } out.push(w.slice(0, cols)); w = w.slice(cols); }
      if (!w) continue;
      if (!line) line = w;
      else if (line.length + 1 + w.length <= cols) line += ` ${w}`;
      else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}
function layout(footer) {
  const pages = [];
  let ops = null, y = 0;
  const top = A4.height - MARGIN, bottom = MARGIN + 24;
  const newPage = () => { ops = []; pages.push(ops); y = top; };
  newPage();
  const need = h => { if (y - h < bottom) newPage(); };
  const api = {
    get y() { return y; },
    gap(h) { y -= h; },
    text(str, { size = 9, bold = false, x = MARGIN } = {}) { need(size * 1.4); y -= size * 1.35; ops.push({ t: 'text', x, y, size, bold, text: str }); },
    para(str, { size = 9, bold = false, indent = 0 } = {}) {
      const cols = Math.floor((A4.width - 2 * MARGIN - indent) / (CHAR_EM * size));
      for (const line of wrapText(str, cols)) api.text(line, { size, bold, x: MARGIN + indent });
    },
    rule(w = 0.6) { need(8); y -= 4; ops.push({ t: 'line', x1: MARGIN, y1: y, x2: A4.width - MARGIN, y2: y, w }); y -= 4; },
    // Table rows: cells already padded to their column widths; a row may hold several lines.
    row(lines, { size = 8, bold = false, shade = false } = {}) {
      const h = lines.length * size * 1.3 + 2;
      need(h);
      if (shade) ops.push({ t: 'rect', x: MARGIN - 2, y: y - h + 1, w: A4.width - 2 * MARGIN + 4, h, gray: 0.92 });
      for (const l of lines) { y -= size * 1.3; ops.push({ t: 'text', x: MARGIN, y, size, bold, text: l }); }
      y -= 2;
    }
  };
  const finish = () => {
    pages.forEach((p, i) => {
      p.push({ t: 'line', x1: MARGIN, y1: MARGIN + 12, x2: A4.width - MARGIN, y2: MARGIN + 12, w: 0.4 });
      p.push({ t: 'text', x: MARGIN, y: MARGIN, size: 7, bold: false, text: `${footer} | page ${i + 1} of ${pages.length}` });
    });
    return pages;
  };
  return { api, finish };
}
const label = (k, w) => (k.length >= w ? `${k}  ` : k.padEnd(w));
// A label and its value as rows that keep their spaces, so every value starts in the same column
// (para() wraps by words and would drop the padding). A long value wraps under itself.
// One value column for a block: wide enough for its longest label plus two spaces.
const colWidth = rows => Math.max(44, ...rows.map(([k]) => k.length + 2));
function kv(api, k, v, { w = 44, size = 9, bold = false } = {}) {
  const cols = Math.floor((A4.width - 2 * MARGIN) / (CHAR_EM * size)) - w;
  const head = label(k, w), indent = ' '.repeat(head.length);
  const lines = wrapText(String(v), Math.max(10, cols)).map((l, i) => (i ? indent : head) + l);
  api.row(lines, { size, bold });
}
const pad = (s, w, right = false) => { s = String(s); return s.length >= w ? s.slice(0, w) : right ? s.padStart(w) : s.padEnd(w); };

// The stack table: columns sized for Courier 7.5 pt across the page.
const REPORT_COLUMNS = Object.freeze([
  { key: 'no', title: '#', w: 3, right: true },
  { key: 'name', title: 'Dimension', w: 24 },
  { key: 'dir', title: 'Dir', w: 4 },
  { key: 'nominal', title: 'Nominal', w: 10, right: true },
  { key: 'plus', title: '+Tol', w: 8, right: true },
  { key: 'minus', title: '-Tol', w: 8, right: true },
  { key: 'min', title: 'Smallest', w: 10, right: true },
  { key: 'max', title: 'Largest', w: 10, right: true },
  { key: 'wc', title: 'WC %', w: 6, right: true },
  { key: 'st', title: 'RSS %', w: 6, right: true }
]);
function stackTableRows(result) {
  return result.shares.map((d, i) => ({ no: String(i + 1), name: d.name, dir: d.dir === '+' ? '+' : '-', nominal: fmtMm(d.nominal), plus: fmtMm(d.plus), minus: fmtMm(d.minus), min: fmtMm(d.min), max: fmtMm(d.max), wc: fmtPct(d.worstShare), st: fmtPct(d.statShare) }));
}
function tableLines(row) {
  const nameLines = wrapText(row.name, REPORT_COLUMNS[1].w);
  return nameLines.map((nl, li) => REPORT_COLUMNS.map(c => pad(c.key === 'name' ? nl : li === 0 ? row[c.key] : '', c.w, c.right)).join(' '));
}

// The report. meta: { title, partNumber, revision, author, date }; mc: a Monte Carlo result or null.
function buildReport({ stack, result, mc = null, created = new Date() }) {
  if (!result?.ok) throw new Error('The stack has errors; fix them before making the report.');
  const { api, finish } = layout(`TolSheet ${TOL_VERSION} report | Hawkridge apps`);
  const meta = k => String(stack[k] ?? '').trim() || '-';
  api.text('TolSheet tolerance stack-up report', { size: 15, bold: true });
  api.gap(4);
  api.text(meta('title'), { size: 11, bold: true });
  api.gap(2);
  for (const [k, name] of [['partNumber', 'Part number'], ['revision', 'Revision'], ['author', 'Author'], ['date', 'Date']]) kv(api, name, meta(k), { w: 13 });
  api.rule();
  api.text('Stack: closing gap = sum of the dimensions (+ adds to the gap, - takes from it). Lengths in mm.', { size: 8.5, bold: true });
  api.gap(2);
  api.row([REPORT_COLUMNS.map(c => pad(c.title, c.w, c.right)).join(' ')], { size: 7.5, bold: true, shade: true });
  for (const row of stackTableRows(result)) api.row(tableLines(row), { size: 7.5 });
  api.rule(0.4);
  api.text('Results', { size: 10, bold: true });
  { const rows = summaryRows(stack, result), w = colWidth(rows); for (const [k, v] of rows) kv(api, k, v, { w, bold: /^(Worst case|Statistical)$/.test(k) }); }
  if (mc?.ok) {
    api.rule(0.4);
    api.text('Monte Carlo', { size: 10, bold: true });
    { const rows = mcRows(mc), w = colWidth(rows); for (const [k, v] of rows) kv(api, k, v, { w }); }
  }
  api.rule(0.4);
  api.text('Assumptions', { size: 10, bold: true });
  for (const a of ASSUMPTIONS) api.para(`- ${a}`, { size: 8.5 });
  api.rule(0.4);
  api.text('Sources', { size: 10, bold: true });
  api.para('Stack-up method: worst case and root sum square of the closing gap, as written out under Assumptions. ISO fits (where a dimension comes from a fit): ISO 286 deviations shipped only where MISUMI and at least one of these other manufacturer tables give the same value and none differs:', { size: 8.5 });
  for (const s of TABLE_SOURCES_TEXT) api.para(`- ${s}`, { size: 8, indent: 8 });
  api.gap(6);
  api.para(`Made with TolSheet ${TOL_VERSION} on ${created.toISOString().slice(0, 10)}. An aid for a design review, not a substitute for it.`, { size: 8 });
  return writePdf(finish(), { title: `${meta('title')} - TolSheet report`, author: String(stack.author ?? ''), subject: 'Tolerance stack-up', created });
}
// File name from the title and part number, safe on every system.
function reportFileName(stack, ext = 'pdf') {
  const base = [stack.partNumber, stack.title].map(s => String(s ?? '').trim()).filter(Boolean).join('-') || 'tolsheet-stack';
  return `${base.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'tolsheet-stack'}.${ext}`;
}

// ---- report.mjs
// ToothRun Pro: the PDF dimension report, written with TolSheet's own PDF writer (no library). One A4 page per
// report: the settings, the dimension table (the same rows as the page), the mesh check, the print allowances,
// an outline drawing of each part at a stated scale, and the sources.

const TR_MARGIN = 42;
const REPORT_SOURCES = Object.freeze([
  'KHK, Gear Technical Reference: Table 3.1 basic rack; 4.1-4.3 dimensions; 5.1-5.2 tooth thickness, span',
  'IS 2403:1991 (identical with ISO 606:1982): chain Table 1; sprocket clauses 5.2 to 5.5',
  'Makelab Design Guidelines: slip fit 0.2-0.3 mm, press fit 0.1-0.15 mm per side (FDM)',
  'Prusa Knowledge Base: one perimeter of a 0.4 mm nozzle is 0.45 mm'
]);
// lines: the report as text lines (also what the tests compare with pdftotext).
function reportLines(design, check, { title = '' } = {}) {
  const s = design.settings, L = [];
  L.push(`${TR_APP} ${TR_VERSION} - ${TYPE_INFO[design.type].label}${title ? ` - ${title}` : ''}`);
  for (const [label, sym, a, b] of design.rows) L.push({ row: [label, sym, a, b] });
  if (check) L.push(`Mesh check: ${check.free ? 'turns through one tooth pitch in ' + check.steps + ' steps without touching' : 'the teeth overlap (largest overlap ' + trFmt(check.worst, 4) + ' mm2)'}; free play measured ${trFmt(check.backlash, 3)} mm on the working circle.`);
  const play = playNote(design, check);
  if (play) L.push(play);
  L.push(`Print allowance: flank clearance ${trFmt(s.flank, 2)} mm on each flank; bore fit ${trFmt(s.boreFit, 2)} mm on each side.`);
  for (const t of [...design.problems, ...design.warnings, ...design.notes]) L.push(t);
  return L;
}
function trWrap(text, cols) { const out = []; let line = ''; for (const w of String(text).split(/\s+/)) { if ((line + ' ' + w).trim().length > cols) { out.push(line); line = w; } else line = (line + ' ' + w).trim(); } if (line) out.push(line); return out; }
function trBuildReport(design, specs, check, { title = '', created = new Date() } = {}) {
  const ops = [];
  let y = A4.height - TR_MARGIN;
  const GREEK = { 'α': 'alpha', 'β': 'beta', 'ε': 'eps' };
  const text = (x, t, size = 9, bold = false) => ops.push({ t: 'text', x, y, size, bold, text: String(t).replace(/[αβε]/g, c => GREEK[c]) });
  const lines = reportLines(design, check, { title });
  text(TR_MARGIN, lines[0], 13, true); y -= 14;
  text(TR_MARGIN, `Created ${created.toISOString().slice(0, 10)} · all sizes in mm · nothing here was measured on a printed part`, 8); y -= 16;
  const cols = [TR_MARGIN, TR_MARGIN + 250, TR_MARGIN + 300, TR_MARGIN + 410];
  text(cols[0], 'Item', 8, true); text(cols[1], 'Symbol', 8, true); text(cols[2], 'Part 1', 8, true); text(cols[3], 'Part 2', 8, true); y -= 4;
  ops.push({ t: 'line', x1: TR_MARGIN, y1: y, x2: A4.width - TR_MARGIN, y2: y, w: 0.5 }); y -= 10;
  for (const l of lines.slice(1)) {
    if (l.row) {
      const [label, sym, a, b] = l.row;
      const la = trWrap(label, 46);
      la.forEach((t, i) => { text(cols[0], t, 8); if (i === 0) { text(cols[1], sym, 8); text(cols[2], a, 8); text(cols[3], b, 8); } y -= 10; });
    } else { y -= 4; for (const t of trWrap(l, 100)) { text(TR_MARGIN, t, 8); y -= 10; } }
  }
  // Outline drawing: every part side by side, one scale for all, with a 10 mm bar.
  y -= 10;
  const polys = specs.map(sp => [sp.outer, ...sp.holes].map(lp => loopPolygon(lp, 0.02)));
  const boxes = polys.map(ps => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of ps) for (const [x, yy] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, yy); x1 = Math.max(x1, x); y1 = Math.max(y1, yy); } return { x0, y0, x1, y1 }; });
  const totalW = boxes.reduce((s, b) => s + b.x1 - b.x0, 0) + 10 * (boxes.length - 1), maxH = Math.max(...boxes.map(b => b.y1 - b.y0));
  const room = Math.max(60, y - TR_MARGIN - 40);
  const pt = 72 / 25.4;
  let scale = Math.min((A4.width - 2 * TR_MARGIN) / (totalW * pt), room / (maxH * pt));
  const nice = [4, 2, 1.5, 1, 0.75, 0.5, 0.4, 0.25, 0.2, 0.1, 0.05, 0.02, 0.01];
  scale = nice.find(v => v <= scale) ?? scale;
  text(TR_MARGIN, `Outline${specs.length > 1 ? 's' : ''} at scale ${scale >= 1 ? `${scale}:1` : `1:${trFmt(1 / scale, 0)}`} (${specs.map(sp => sp.name).join(', ')}); bar = 10 mm`, 8, true); y -= 12;
  let x = TR_MARGIN;
  const top = y;
  polys.forEach((ps, i) => {
    const b = boxes[i];
    const X = v => x + (v - b.x0) * scale * pt, Y = v => top - (b.y1 - v) * scale * pt;
    for (const p of ps) for (let k = 0; k < p.length; k++) { const q = p[k], r = p[(k + 1) % p.length]; ops.push({ t: 'line', x1: X(q[0]), y1: Y(q[1]), x2: X(r[0]), y2: Y(r[1]), w: 0.3 }); }
    x += (b.x1 - b.x0 + 10) * scale * pt;
  });
  const barY = top - maxH * scale * pt - 12;
  ops.push({ t: 'line', x1: TR_MARGIN, y1: barY, x2: TR_MARGIN + 10 * scale * pt, y2: barY, w: 1.2 });
  y = barY - 18;
  text(TR_MARGIN, 'Sources', 8, true); y -= 10;
  for (const src of REPORT_SOURCES) { text(TR_MARGIN, src, 7); y -= 9; }
  return writePdf([ops], { title: `${TR_APP} report`, author: '', subject: TYPE_INFO[design.type].label, created });
}
const reportWidthOk = t => textWidth(t, 8) < A4.width - 2 * TR_MARGIN;

// ---- worker.mjs
// ToothRun worker. The build prepends the manifold-3d import, so this file only uses the bundled modules and
// `ManifoldModule`. Nothing leaves the browser.
// Messages in:  {id, type: 'build', settings}                  meshes of every part (placed as assembled), the check
//               {id, type: 'export', settings, key, kind}       'stl' | 'dxf' | 'svg' | 'step' of one part
//               {id, type: 'report', settings, title}           the PDF report
// Messages out: {type: 'ready'} once, then {id, ok, ...} per request.
const trManifold = ManifoldModule().then(m => { m.setup(); return m; });
trManifold.then(() => self.postMessage({ type: 'ready' }), error => self.postMessage({ type: 'fatal', error: String(error?.message || error) }));

function designOf(settings) {
  const d = designPair(settings);
  if (d.problems.length) throw new Error(d.problems.join(' '));
  return d;
}
self.onmessage = async ({ data }) => {
  const { id } = data;
  try {
    const M = await trManifold;
    const t0 = performance.now();
    if (data.type === 'build') {
      const d = designPair(data.settings);
      if (d.problems.length) { self.postMessage({ id, ok: true, problems: d.problems, meshes: [] }); return; }
      const specs = partSpecs(d);
      const meshes = [];
      for (const sp of specs) {
        const solid = solidOf(M, sp);
        const p = placement(sp, 0);
        const placed = solid.rotate([0, 0, p.angle * 180 / Math.PI]).translate([p.at[0], p.at[1], 0]);
        meshes.push({ key: sp.key, ...meshOf(placed), tris: solid.numTri(), status: solid.status() });
        solid.delete(); placed.delete();
      }
      const check = meshCheck(M, specs, { steps: 36 });
      const transfer = meshes.flatMap(m => [m.positions.buffer, m.indices.buffer]);
      self.postMessage({ id, ok: true, problems: [], meshes, check, ms: Math.round(performance.now() - t0) }, transfer);
    } else if (data.type === 'export') {
      const d = designOf(data.settings);
      const sp = partSpecs(d).find(s => s.key === data.key);
      if (!sp) throw new Error('No such part.');
      let bytes;
      const title = partLabel(d, sp.key);
      if (data.kind === 'stl') { const solid = solidOf(M, sp); bytes = stlBinary(meshOf(solid), title, TR_APP); solid.delete(); }
      else if (data.kind === 'dxf') bytes = new TextEncoder().encode(dxfText(partOutlines(sp), { title }));
      else if (data.kind === 'svg') bytes = new TextEncoder().encode(svgText(partOutlines(sp), { title }));
      else if (data.kind === 'step') { if (!sp.straight) throw new Error('STEP is made for straight parts only; a helical part has a twisted surface this writer does not make.'); bytes = new TextEncoder().encode(stepExtrusion([sp.outer, ...sp.holes], sp.height, { name: title, app: `${TR_APP} ${TR_VERSION}` })); }
      else throw new Error(`Unknown file type: ${data.kind}`);
      self.postMessage({ id, ok: true, bytes }, [bytes.buffer]);
    } else if (data.type === 'report') {
      const d = designOf(data.settings);
      const specs = partSpecs(d);
      const check = meshCheck(M, specs, { steps: 36 });
      const bytes = trBuildReport(d, specs, check, { title: String(data.title || '').slice(0, 60) });
      self.postMessage({ id, ok: true, bytes }, [bytes.buffer]);
    } else throw new Error(`Unknown request: ${data.type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error?.message || error) });
  }
};
