import ManifoldModule from './manifold.js';
// ---- params.mjs
// BoardBox parameters, ranges and the pure layout maths (no geometry library).
// Units: millimetres. World frame: x/y origin at the board's front-left corner
// (as in data/boards), z = 0 at the underside of the base.

const VERSION = '0.1.0';

// Fixed design constants (documented in the report).
const LIP_DEPTH = 3;        // lid lip reaches this far into the base
const LIP_WIDTH = 1.2;      // lid lip wall thickness
const LID_FIT = 0.25;       // gap between the lid lip and the base inner wall
const SNAP_BEAD = 0.4;      // snap bead protrusion beyond the lip
const SNAP_GROOVE = 0.6;    // matching groove depth in the base wall
const SNAP_BAND = 1.0;      // bead height (groove is this + 0.4)
const POST_OFFSET = 2.5;    // screw column centre: this far out from the cavity corner, on both axes
const POST_RADIUS = 3.5;    // screw column radius (≤ POST_OFFSET·√2, so it never enters the cavity)
const LID_SCREW_PILOT = 2.5;    // M3 thread-forming pilot in the column
const LID_SCREW_CLEAR = 3.4;    // M3 clearance hole in the lid
const FIT_TEST_ABOVE_PCB = 3;   // fit test is cut this far above the PCB top
// Port slots: every port opening runs up to the top of the base, so a board whose
// connectors stick out past its edges can be lowered straight in. The lid has a
// tongue in each slot that closes it down to the top of the port opening.
const TONGUE_GAP = 0.2;         // gap between a tongue and each side of its slot

const RANGES = Object.freeze({
  wall: { min: 1.2, max: 4, step: 0.1, label: 'Wall and floor', unit: 'mm' },
  clearance: { min: 0.2, max: 3, step: 0.1, label: 'Clearance around board', unit: 'mm' },
  standoff: { min: 2, max: 15, step: 0.5, label: 'Standoff height', unit: 'mm' },
  headroom: { min: 4, max: 60, step: 0.5, label: 'Space above board', unit: 'mm' },
  portMargin: { min: 0.3, max: 2, step: 0.05, label: 'Port opening margin', unit: 'mm' }
});

const DEFAULTS = Object.freeze({
  board: 'rpi-4b', wall: 2, clearance: 0.5, standoff: 5, headroom: null,
  portMargin: 0.75, lid: 'screw', vents: true, label: '', ears: false
});
const LID_TYPES = Object.freeze(['screw', 'snap']);
const LABEL_MAX = 16;

const round = (v, step = 0.01) => Math.round(v / step) * step;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function maxPortTop(board) {
  return board.ports.reduce((m, p) => Math.max(m, (p.z0 || 0) + p.h), 0);
}
// The lid lip must clear the tallest connector at the wall.
function minHeadroom(board, portMargin = DEFAULTS.portMargin) {
  return Math.max(RANGES.headroom.min, Math.ceil((maxPortTop(board) + portMargin + LIP_DEPTH + 0.5) * 2) / 2);
}
function defaultHeadroom(board) {
  return Math.max(minHeadroom(board, DEFAULTS.portMargin), 8);
}

// Self-tapping pilot for a board screw: 0.8 x the board hole, 0.1 mm steps
// (2.7 -> 2.2 for M2.5, 2.1 -> 1.7 for M2, 3.2 -> 2.6 for M3, 1.8 -> 1.4).
const pilotFor = holeD => round(holeD * 0.8, 0.1);
const standoffOD = (holeD, maxOD) => round(Math.min(maxOD ?? Infinity, holeD + 2.8), 0.01);

function sanitizeLabel(text) {
  return String(text ?? '').toUpperCase().replace(/[^A-Z0-9 .\-/+:#]/g, '').replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX);
}

// Clamp user parameters into range. Returns {params, notes}; notes explain any change.
function normalizeParams(input, board) {
  const p = { ...DEFAULTS, ...input };
  const notes = [];
  for (const [key, r] of Object.entries(RANGES)) {
    if (key === 'headroom') continue;
    const n = Number(p[key]);
    const v = Number.isFinite(n) ? clamp(round(n), r.min, r.max) : DEFAULTS[key];
    if (v !== n) notes.push(`${r.label} set to ${v} mm (range ${r.min}–${r.max}).`);
    p[key] = v;
  }
  const minH = minHeadroom(board, p.portMargin);
  const hn = p.headroom === null || p.headroom === '' ? NaN : Number(p.headroom);
  const h = Number.isFinite(hn) ? clamp(round(hn), minH, RANGES.headroom.max) : defaultHeadroom(board);
  if (Number.isFinite(hn) && h !== round(hn)) notes.push(`Space above board set to ${h} mm: the lid lip must clear the tallest connector (minimum ${minH} mm).`);
  p.headroom = Math.max(h, minH);
  p.lid = LID_TYPES.includes(p.lid) ? p.lid : DEFAULTS.lid;
  p.vents = p.vents !== false;
  p.ears = p.ears === true;
  p.label = sanitizeLabel(p.label);
  return { params: p, notes };
}

// All numbers the geometry uses, so tests can check geometry against layout
// and layout against the sourced data.
function layout(board, params) {
  const { w, d, thickness } = board.board;
  const t = params.wall, c = params.clearance, m = params.portMargin;
  const floorTop = t;
  const pcbBottom = floorTop + params.standoff;
  const pcbTop = pcbBottom + thickness;
  const baseTop = pcbTop + params.headroom;
  const lidT = Math.max(1.6, t);
  const cavity = { x0: -c, y0: -c, x1: w + c, y1: d + c, z0: floorTop, z1: baseTop };
  const outer = { x0: -c - t, y0: -c - t, x1: w + c + t, y1: d + c + t, z0: 0, z1: baseTop };
  const posts = params.lid === 'screw'
    ? [[cavity.x0 - POST_OFFSET, cavity.y0 - POST_OFFSET], [cavity.x1 + POST_OFFSET, cavity.y0 - POST_OFFSET], [cavity.x0 - POST_OFFSET, cavity.y1 + POST_OFFSET], [cavity.x1 + POST_OFFSET, cavity.y1 + POST_OFFSET]]
    : [];
  const standoffs = board.holes.map(h => ({ x: h.x, y: h.y, od: standoffOD(h.d, board.standoffMaxOD), pilot: pilotFor(h.d), z0: floorTop, z1: pcbBottom }));
  const ports = board.ports.map(p => portBox(p, { cavity, outer, pcbTop, floorTop, m }));
  const slots = slotGroups(ports, { cavity, outer, baseTop });
  const lip = { inset: LID_FIT, width: LIP_WIDTH, depth: LIP_DEPTH, z0: baseTop - LIP_DEPTH, z1: baseTop };
  return { t, c, m, floorTop, pcbBottom, pcbTop, baseTop, lidT, cavity, outer, posts, standoffs, ports, slots, lip, board: board.board };
}

// Openings on the same edge whose spans overlap share one slot. Each slot gets
// one lid tongue: TONGUE_GAP in from both sides of the slot, filling the wall
// from the outer face to the cavity, from the highest opening top in the slot
// up to the lid. Everything below that stays open: it is the path the
// connectors take when the board is lowered in.
function slotGroups(ports, { cavity, outer, baseTop }) {
  const groups = [];
  for (const edge of ['front', 'back', 'left', 'right']) {
    const [k0, k1] = edge === 'front' || edge === 'back' ? ['x0', 'x1'] : ['y0', 'y1'];
    const list = ports.filter(p => p.edge === edge).map(p => ({ a0: p[k0], a1: p[k1], top: p.top, ids: [p.id] })).sort((a, b) => a.a0 - b.a0);
    let g = null;
    for (const s of list) {
      if (g && s.a0 <= g.a1 + 1e-9) { g.a1 = Math.max(g.a1, s.a1); g.top = Math.max(g.top, s.top); g.ids.push(...s.ids); }
      else { g = { edge, ...s }; groups.push(g); }
    }
  }
  for (const g of groups) {
    const a0 = g.a0 + TONGUE_GAP, a1 = g.a1 - TONGUE_GAP;
    let tongue = null;
    if (a1 - a0 >= 0.4 && g.top < baseTop - 0.05) {
      const z = { z0: g.top, z1: baseTop + 0.01 };
      if (g.edge === 'front') tongue = { x0: a0, x1: a1, y0: outer.y0, y1: cavity.y0, ...z };
      else if (g.edge === 'back') tongue = { x0: a0, x1: a1, y0: cavity.y1, y1: outer.y1, ...z };
      else if (g.edge === 'left') tongue = { x0: outer.x0, x1: cavity.x0, y0: a0, y1: a1, ...z };
      else tongue = { x0: cavity.x1, x1: outer.x1, y0: a0, y1: a1, ...z };
    }
    g.tongue = tongue;
  }
  return groups;
}

function portBox(p, { cavity, outer, pcbTop, floorTop, m }) {
  const half = p.w / 2 + m;
  const zc = pcbTop + (p.z0 || 0) + p.h / 2;
  const bottom = pcbTop + (p.z0 || 0);
  // Keep a 0.6 mm sill above the floor unless that would touch the part (parts under the PCB).
  let z0 = Math.max(floorTop + 0.6, bottom - m);
  if (z0 > bottom - 0.1) z0 = Math.max(floorTop, bottom - m);
  const z1 = bottom + p.h + m;
  const out = 1, inn = 0.5;
  const along = { x0: p.pos - half, x1: p.pos + half };
  let box;
  if (p.edge === 'front') box = { x0: along.x0, x1: along.x1, y0: outer.y0 - out, y1: cavity.y0 + inn };
  else if (p.edge === 'back') box = { x0: along.x0, x1: along.x1, y0: cavity.y1 - inn, y1: outer.y1 + out };
  else if (p.edge === 'left') box = { x0: outer.x0 - out, x1: cavity.x0 + inn, y0: along.x0, y1: along.x1 };
  else if (p.edge === 'right') box = { x0: cavity.x1 - inn, x1: outer.x1 + out, y0: along.x0, y1: along.x1 };
  else throw new Error(`Unknown edge: ${p.edge}`);
  const shape = p.shape || 'rect';
  // top = top of the opening (the round cutter reaches zc + r).
  const top = shape === 'round' ? Math.max(z1, zc + half) : z1;
  return { id: p.id, label: p.label, edge: p.edge, shape, ...box, z0, z1, zc, r: half, top };
}

// Validation for custom boards (Pro editor) and the library.
function validateBoard(b) {
  const errors = [];
  const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  if (!b || typeof b !== 'object') return ['Board is missing.'];
  if (!b.board || !num(b.board.w, 5, 300) || !num(b.board.d, 5, 300)) errors.push('Board width and depth must be 5–300 mm.');
  if (!b.board || !num(b.board.thickness, 0.4, 5)) errors.push('PCB thickness must be 0.4–5 mm.');
  if (!Array.isArray(b.holes) || b.holes.length > 12) errors.push('Up to 12 mounting holes.');
  else b.holes.forEach((h, i) => {
    if (!num(h.d, 1, 6)) errors.push(`Hole ${i + 1}: diameter must be 1–6 mm.`);
    if (b.board && (!num(h.x, 0, b.board.w) || !num(h.y, 0, b.board.d))) errors.push(`Hole ${i + 1} must be on the board.`);
  });
  if (!Array.isArray(b.ports) || b.ports.length > 16) errors.push('Up to 16 ports.');
  else b.ports.forEach((p, i) => {
    const len = !b.board ? 0 : (p.edge === 'front' || p.edge === 'back') ? b.board.w : b.board.d;
    if (!['front', 'back', 'left', 'right'].includes(p.edge)) errors.push(`Port ${i + 1}: unknown edge.`);
    if (!num(p.w, 1, 60) || !num(p.h, 0.5, 40)) errors.push(`Port ${i + 1}: width 1–60 mm, height 0.5–40 mm.`);
    if (!num(p.pos, 0, len)) errors.push(`Port ${i + 1}: position must be along its edge (0–${len} mm).`);
    if (!num(p.z0 ?? 0, -5, 30)) errors.push(`Port ${i + 1}: bottom must be −5 to 30 mm from the PCB top.`);
  });
  return errors;
}

// ---- font.mjs
// 5 x 7 pixel font for lid labels (Hawkridge original; rows top to bottom,
// '#' = filled). Only the characters sanitizeLabel() lets through.
const G = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  '#': ['.#.#.', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.#.#.'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....']
};

// Pixel rectangles for `text` in glyph units (x right, y up, cell 6 x 8 with
// one column/row of spacing). Horizontal runs in a row are merged.
function labelPixels(text) {
  const rects = [];
  [...text].forEach((ch, i) => {
    const glyph = G[ch] || G[' '];
    glyph.forEach((row, r) => {
      let start = -1;
      for (let c = 0; c <= 5; c++) {
        const on = c < 5 && row[c] === '#';
        if (on && start < 0) start = c;
        if (!on && start >= 0) { rects.push({ x: i * 6 + start, y: 6 - r, w: c - start, h: 1 }); start = -1; }
      }
    });
  });
  return { rects, width: text.length * 6 - 1, height: 7 };
}
const FONT_CHARS = Object.keys(G).join('');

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

// ---- brep.mjs
// Exact STEP AP214 (ISO 10303-214) of a solid built with manifold-3d from boxes, cylinders and straight extrusions,
// written by our own code for Hawkridge apps (BoardBox and PanelPlan, batch 7 U2). It shares the number and string
// format of the extrusion writer (apps/shared/step.mjs) and the same header and product structure.
//
// How it works. Every primitive that goes into the solid is passed through `brepTracker().track(manifold, circles)`,
// which marks it as an original (manifold-3d keeps the original's ID on every output triangle) and records the
// exact circles its curved sides were faceted from. After the booleans, `brepStep()` reads the mesh with those IDs,
// gives every triangle its exact surface (an axis-aligned plane, or an axis-parallel cylinder recognised from the
// recorded circle by the facet's exact distance r*cos(pi/n) from the centre), joins neighbouring triangles on the same
// surface into faces, and takes the topology (loops, edges, vertices) from the mesh. Geometry is then recomputed
// exactly: each vertex is solved from the surfaces that meet there, each edge is the exact intersection of its two
// surfaces (LINE or CIRCLE), each face is a PLANE or CYLINDRICAL_SURFACE. Cylinders are split into quarter faces at
// 0, 90, 180 and 270 degrees, so no face needs a seam edge. Nothing faceted reaches the file: when a face, edge or
// vertex is not one of these exact cases, brepStep throws and the caller says STEP is not available for that part.

const BREP_CROSS = [[1, 2], [2, 0], [0, 1]]; // coordinates across axis k, with e_i x e_j = e_k

function brepTracker() {
  const kinds = new Map();
  return {
    kinds,
    // `manifold` is a primitive already in its final position. `circles` lists the exact circles its curved sides
    // were faceted from: { k: axis 0|1|2, c: [ci, cj] centre across the axis, r, n: segments of the full circle }.
    // Returns the tracked copy; the caller still owns (and deletes) both objects.
    track(manifold, circles = []) {
      const o = manifold.asOriginal();
      kinds.set(o.originalID(), circles.map(q => ({ ...q, cosHalf: Math.cos(Math.PI / q.n) })));
      return o;
    }
  };
}

// Canonical numbers: values that differ by less than 2e-6 mm are the same plane offset, centre or radius.
function brepCanon() {
  const m = new Map();
  return v => {
    const b = Math.round(v * 1e5);
    for (const k of [b, b - 1, b + 1]) { const u = m.get(k); if (u !== undefined && Math.abs(u - v) < 2e-6) return u; }
    m.set(b, v); return v;
  };
}

class BrepUnsupported extends Error {}

// Build the exact B-rep of `manifold` (all primitives tracked by `tracker`) and write it as STEP.
// place: { R: 3x3 matrix with entries -1|0|1 (a rotation), t: [x, y, z] } applied to the written geometry.
function brepStep(manifold, tracker, { name = 'part', app = 'Hawkridge apps', date = new Date(), place = null } = {}) {
  const model = brepModel(manifold, tracker);
  return { text: brepWrite(model, { name, app, date, place }), stats: model.stats };
}

function brepModel(manifold, tracker) {
  const mesh = manifold.getMesh64();
  const nv = mesh.numVert, nt = mesh.numTri;
  const P = i => [mesh.vertProperties[i * mesh.numProp], mesh.vertProperties[i * mesh.numProp + 1], mesh.vertProperties[i * mesh.numProp + 2]];
  const pos = Array.from({ length: nv }, (_, i) => P(i));
  // Weld vertices the mesh splits along property seams (none are expected with three properties).
  const root = Int32Array.from({ length: nv }, (_, i) => i);
  for (let i = 0; i < mesh.mergeFromVert.length; i++) root[mesh.mergeFromVert[i]] = mesh.mergeToVert[i];
  const tv = Uint32Array.from(mesh.triVerts, v => root[v]);
  const runOf = new Int32Array(nt);
  for (let r = 0; r < mesh.runOriginalID.length; r++) for (let t = mesh.runIndex[r] / 3; t < mesh.runIndex[r + 1] / 3; t++) runOf[t] = r;

  // ---- half-edges ----------------------------------------------------------------------------------------------
  const he = new Map();
  for (let h = 0; h < 3 * nt; h++) { const a = tv[h], b = tv[3 * Math.floor(h / 3) + (h % 3 + 1) % 3]; he.set(a * nv + b, h); }
  const from = h => tv[h], to = h => tv[3 * Math.floor(h / 3) + (h % 3 + 1) % 3];
  const twin = new Int32Array(3 * nt);
  for (let h = 0; h < 3 * nt; h++) { const t = he.get(to(h) * nv + from(h)); if (t === undefined) throw new BrepUnsupported('The mesh is not closed.'); twin[h] = t; }

  // ---- exact surface of every triangle ---------------------------------------------------------------------------
  const canon = brepCanon();
  const surfOf = new Array(nt);
  for (let t = 0; t < nt; t++) {
    const [A, B, C] = [0, 1, 2].map(e => pos[tv[3 * t + e]]);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n);
    if (len < 1e-12) { surfOf[t] = null; continue; }
    for (let k = 0; k < 3; k++) n[k] /= len;
    const circles = tracker.kinds.get(mesh.runOriginalID[runOf[t]]);
    if (!circles) throw new BrepUnsupported('A part of the solid was not tracked.');
    const k = [0, 1, 2].reduce((a, b) => (Math.abs(n[b]) > Math.abs(n[a]) ? b : a), 0);
    if (Math.abs(n[k]) > 1 - 1e-9) {
      const d = canon((A[k] + B[k] + C[k]) / 3);
      if ([A, B, C].some(p => Math.abs(p[k] - d) > 1e-6)) throw new BrepUnsupported('A flat face is not flat.');
      surfOf[t] = { type: 'P', k, s: Math.sign(n[k]), d };
      continue;
    }
    let hit = null;
    for (const q of circles) {
      if (Math.abs(n[q.k]) > 1e-6) continue;
      const [i, j] = BREP_CROSS[q.k];
      const nn = Math.hypot(n[i], n[j]), ni = n[i] / nn, nj = n[j] / nn;
      const off = ni * (A[i] - q.c[0]) + nj * (A[j] - q.c[1]);
      if (Math.abs(Math.abs(off) - q.r * q.cosHalf) > 1e-6 * Math.max(1, q.r)) continue;
      const gi = (A[i] + B[i] + C[i]) / 3 - q.c[0], gj = (A[j] + B[j] + C[j]) / 3 - q.c[1];
      if (Math.hypot(gi, gj) > q.r + 1e-6) continue;
      const ang = (Math.atan2(gj, gi) + 2 * Math.PI) % (2 * Math.PI);
      hit = { type: 'C', k: q.k, c: [canon(q.c[0]), canon(q.c[1])], r: canon(q.r), convex: off > 0, q: Math.min(3, Math.floor(ang / (Math.PI / 2))) };
      break;
    }
    if (!hit) throw new BrepUnsupported('A face is neither an axis-aligned plane nor a known cylinder.');
    surfOf[t] = hit;
  }
  const keyOf = s => (s.type === 'P' ? `P${s.k}${s.s}:${s.d}` : `C${s.k}:${s.c[0]},${s.c[1]},${s.r}:${s.convex}:${s.q}`);
  // A zero-area triangle takes the surface of the neighbour across its longest edge.
  for (let pass = 0; pass < 3 && surfOf.some(s => s === null); pass++) {
    for (let t = 0; t < nt; t++) {
      if (surfOf[t]) continue;
      const e = [0, 1, 2].reduce((a, b) => { const l = h => { const p = pos[from(3 * t + h)], q = pos[to(3 * t + h)]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }; return l(b) > l(a) ? b : a; }, 0);
      const s = surfOf[Math.floor(twin[3 * t + e] / 3)];
      if (s) surfOf[t] = s;
    }
  }
  if (surfOf.some(s => s === null)) throw new BrepUnsupported('A face has no area.');

  // ---- faces: connected triangles on the same surface ---------------------------------------------------------
  const parent = Int32Array.from({ length: nt }, (_, i) => i);
  const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let h = 0; h < 3 * nt; h++) {
    const a = Math.floor(h / 3), b = Math.floor(twin[h] / 3);
    if (keyOf(surfOf[a]) === keyOf(surfOf[b])) { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; }
  }
  const faceIndex = new Map(), faceOfTri = new Int32Array(nt), faces = [];
  for (let t = 0; t < nt; t++) {
    const r = find(t);
    if (!faceIndex.has(r)) { faceIndex.set(r, faces.length); faces.push({ surf: surfOf[t], loops: [] }); }
    faceOfTri[t] = faceIndex.get(r);
  }
  const faceOf = h => faceOfTri[Math.floor(h / 3)];
  const boundary = h => faceOf(h) !== faceOf(twin[h]);

  // ---- topological vertices ---------------------------------------------------------------------------------------
  const facesAt = Array.from({ length: nv }, () => new Set());
  const outBoundary = new Int32Array(nv);
  for (let h = 0; h < 3 * nt; h++) { facesAt[from(h)].add(faceOf(h)); if (boundary(h)) outBoundary[from(h)]++; }
  const isTopo = v => facesAt[v].size >= 3 || outBoundary[v] > 2;

  // ---- loops of each face --------------------------------------------------------------------------------------
  const nextBoundary = h => {
    // Turn around the end vertex inside the face until the next boundary half-edge.
    let e = 3 * Math.floor(h / 3) + (h % 3 + 1) % 3;
    for (let guard = 0; !boundary(e); guard++) { if (guard > 10000) throw new BrepUnsupported('A face boundary does not close.'); const tw = twin[e]; e = 3 * Math.floor(tw / 3) + (tw % 3 + 1) % 3; }
    return e;
  };
  const seen = new Uint8Array(3 * nt);
  for (let h0 = 0; h0 < 3 * nt; h0++) {
    if (seen[h0] || !boundary(h0)) continue;
    const loop = [];
    for (let h = h0; !seen[h]; h = nextBoundary(h)) { seen[h] = 1; loop.push(h); }
    if (loop[0] !== h0 || nextBoundary(loop.at(-1)) !== h0) throw new BrepUnsupported('A face boundary does not close.');
    faces[faceOf(h0)].loops.push(loop);
  }

  // ---- exact vertices ---------------------------------------------------------------------------------------------
  const vertexPos = new Map();
  const solveVertex = v => {
    if (vertexPos.has(v)) return vertexPos.get(v);
    const m = pos[v], fix = [null, null, null], cyls = new Map();
    const setFix = (k, d) => { if (fix[k] !== null && Math.abs(fix[k] - d) > 1e-6) throw new BrepUnsupported('Two faces meet at a point that is not on both.'); fix[k] = d; };
    for (const f of facesAt[v]) {
      const s = faces[f].surf;
      if (s.type === 'P') setFix(s.k, s.d);
      else { const key = `${s.k}:${s.c}:${s.r}`; if (!cyls.has(key)) cyls.set(key, { s, qs: new Set() }); cyls.get(key).qs.add(s.q); }
    }
    for (const { s, qs } of cyls.values()) {
      if (qs.size < 2) continue;
      // On the seam between two quarters: angle 0 or 180 fixes j, 90 or 270 fixes i.
      const [i, j] = BREP_CROSS[s.k];
      const ang = Math.atan2(m[j] - s.c[1], m[i] - s.c[0]), quarter = Math.round(ang / (Math.PI / 2));
      if (Math.abs(ang - quarter * Math.PI / 2) > 0.2) throw new BrepUnsupported('A cylinder seam is out of place.');
      if (quarter % 2 === 0) setFix(j, s.c[1]); else setFix(i, s.c[0]);
    }
    const list = [...cyls.values()].map(x => x.s);
    for (let guard = 0; guard < 6 && fix.some(x => x === null); guard++) {
      let progress = false;
      for (const s of list) {
        const [i, j] = BREP_CROSS[s.k];
        for (const [a, b, ca, cb] of [[i, j, s.c[0], s.c[1]], [j, i, s.c[1], s.c[0]]]) {
          if (fix[a] !== null && fix[b] === null) {
            const disc = s.r * s.r - (fix[a] - ca) ** 2;
            if (disc < -1e-6) throw new BrepUnsupported('A vertex is off a cylinder.');
            const w = Math.sqrt(Math.max(0, disc));
            fix[b] = Math.abs(cb + w - m[b]) <= Math.abs(cb - w - m[b]) ? cb + w : cb - w;
            progress = true;
          }
        }
      }
      if (progress) continue;
      // Two parallel cylinders and the plane across them: circle-circle intersection.
      const free = [0, 1, 2].filter(k => fix[k] === null);
      if (free.length === 2) {
        const k = [0, 1, 2].find(x => fix[x] !== null), pair = list.filter(s => s.k === k);
        if (pair.length >= 2) {
          const [i, j] = BREP_CROSS[k], [a, b] = pair;
          const dx = b.c[0] - a.c[0], dy = b.c[1] - a.c[1], d = Math.hypot(dx, dy);
          if (d > 1e-9) {
            const l = (a.r * a.r - b.r * b.r + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, a.r * a.r - l * l));
            const px = a.c[0] + l * dx / d, py = a.c[1] + l * dy / d;
            const c1 = [px - hh * dy / d, py + hh * dx / d], c2 = [px + hh * dy / d, py - hh * dx / d];
            const pick = Math.hypot(c1[0] - m[i], c1[1] - m[j]) <= Math.hypot(c2[0] - m[i], c2[1] - m[j]) ? c1 : c2;
            fix[i] = pick[0]; fix[j] = pick[1];
            continue;
          }
        }
      }
      break;
    }
    if (fix.some(x => x === null)) throw new BrepUnsupported('A corner cannot be solved exactly.');
    for (const s of list) {
      const [i, j] = BREP_CROSS[s.k];
      if (Math.abs(Math.hypot(fix[i] - s.c[0], fix[j] - s.c[1]) - s.r) > 1e-6) throw new BrepUnsupported('A corner is off a cylinder.');
    }
    if (Math.hypot(fix[0] - m[0], fix[1] - m[1], fix[2] - m[2]) > 0.5) throw new BrepUnsupported('A corner moved too far from the mesh.');
    vertexPos.set(v, fix);
    return fix;
  };

  // ---- edges ------------------------------------------------------------------------------------------------------
  const edges = [], edgeOf = new Map();
  const distLine = (p, a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), w = [p[0] - a[0], p[1] - a[1], p[2] - a[2]]; const x = [w[1] * d[2] - w[2] * d[1], w[2] * d[0] - w[0] * d[2], w[0] * d[1] - w[1] * d[0]]; return Math.hypot(...x) / l; };
  const makeEdge = (hs, fa, fb) => {
    const v1 = from(hs[0]), v2 = to(hs.at(-1));
    const a = solveVertex(v1), b = solveVertex(v2);
    const A = faces[fa].surf, B = faces[fb].surf;
    const chain = [pos[v1], ...hs.map(h => pos[to(h)])];
    let curve;
    const P = A.type === 'P' ? A : B.type === 'P' ? B : null, C = A.type === 'C' ? A : B.type === 'C' ? B : null;
    if (A.type === 'P' && B.type === 'P') curve = { type: 'line' };
    else if (P && C) curve = P.k === C.k ? { type: 'circle', k: C.k, c: C.c, r: C.r, d: P.d } : { type: 'line', along: C.k };
    else if (A.k === B.k) curve = { type: 'line', along: A.k };
    else throw new BrepUnsupported('Two crossing cylinders meet: their edge is not a line or a circle.');
    if (curve.type === 'line') {
      if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < 1e-7) throw new BrepUnsupported('An edge has no length.');
      if (curve.along !== undefined) for (const k of BREP_CROSS[curve.along]) if (Math.abs(a[k] - b[k]) > 1e-6) throw new BrepUnsupported('An edge along a cylinder is not straight.');
      for (const p of chain) if (distLine(p, a, b) > 0.1) throw new BrepUnsupported('An edge is not a straight line.');
    } else {
      const [i, j] = BREP_CROSS[curve.k];
      for (const p of chain) if (Math.abs(p[curve.k] - curve.d) > 1e-5 || Math.abs(Math.hypot(p[i] - curve.c[0], p[j] - curve.c[1]) - curve.r) > 0.1) throw new BrepUnsupported('An edge is not on its circle.');
      let turn = 0;
      for (let n = 1; n < chain.length; n++) {
        const p = chain[n - 1], q = chain[n];
        turn += Math.atan2((p[i] - curve.c[0]) * (q[j] - curve.c[1]) - (p[j] - curve.c[1]) * (q[i] - curve.c[0]), (p[i] - curve.c[0]) * (q[i] - curve.c[0]) + (p[j] - curve.c[1]) * (q[j] - curve.c[1]));
      }
      if (Math.abs(turn) > Math.PI / 2 + 0.05 || Math.abs(turn) < 1e-9) throw new BrepUnsupported('An arc is longer than a quarter circle.');
      curve.ccw = turn > 0;
    }
    const id = edges.length;
    edges.push({ v1, v2, curve });
    for (const h of hs) { edgeOf.set(h, { id, fwd: true }); edgeOf.set(twin[h], { id, fwd: false }); }
    return id;
  };

  let loopCount = 0;
  for (let f = 0; f < faces.length; f++) {
    faces[f].loops = faces[f].loops.map(loop => {
      loopCount++;
      const start = loop.findIndex(h => isTopo(from(h)));
      if (start < 0) throw new BrepUnsupported('A face boundary has no corner.');
      const ring = [...loop.slice(start), ...loop.slice(0, start)], out = [];
      let seg = [];
      ring.forEach((h, n) => {
        seg.push(h);
        const end = n === ring.length - 1 || isTopo(to(h));
        if (!end) { if (faceOf(twin[h]) !== faceOf(twin[ring[n + 1]])) throw new BrepUnsupported('A face changes neighbour without a corner.'); return; }
        const known = edgeOf.get(seg[0]);
        if (known) out.push(known);
        else { const id = makeEdge(seg, f, faceOf(twin[seg[0]])); out.push({ id, fwd: true }); }
        seg = [];
      });
      return out;
    });
  }

  // ---- checks ------------------------------------------------------------------------------------------------------
  const verts = new Set(edges.flatMap(e => [e.v1, e.v2]));
  const chiBrep = verts.size - edges.length + 2 * faces.length - loopCount;
  const meshEdges = 3 * nt / 2;
  const meshVerts = new Set(tv).size;
  const chiMesh = meshVerts - meshEdges + nt;
  if (chiBrep !== chiMesh) throw new BrepUnsupported(`Topology check failed (Euler ${chiBrep} vs ${chiMesh}).`);
  const uses = new Int32Array(edges.length);
  for (const f of faces) for (const o of f.loops.flat()) uses[o.id] += o.fwd ? 1 : 16;
  if (uses.some(u => u !== 17)) throw new BrepUnsupported('An edge is not shared by exactly two faces.');
  // One closed shell: every face reachable from the first.
  const adj = Array.from({ length: faces.length }, () => new Set());
  for (let h = 0; h < 3 * nt; h++) if (boundary(h)) adj[faceOf(h)].add(faceOf(twin[h]));
  const reach = new Set([0]), stack = [0];
  while (stack.length) for (const g of adj[stack.pop()]) if (!reach.has(g)) { reach.add(g); stack.push(g); }
  if (reach.size !== faces.length) throw new BrepUnsupported('The solid has more than one shell.');

  const stats = {
    faces: faces.length, planes: faces.filter(f => f.surf.type === 'P').length, cylinders: faces.filter(f => f.surf.type === 'C').length,
    edges: edges.length, lines: edges.filter(e => e.curve.type === 'line').length, circles: edges.filter(e => e.curve.type === 'circle').length,
    vertices: verts.size, loops: loopCount, euler: chiBrep
  };
  return { faces, edges, vertexPos, stats };
}

function brepWrite({ faces, edges, vertexPos }, { name = 'part', app = 'Hawkridge apps', date = new Date(), place = null } = {}) {
  const R = place?.R || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], T = place?.t || [0, 0, 0];
  const xp = p => [0, 1, 2].map(r => R[r][0] * p[0] + R[r][1] * p[1] + R[r][2] * p[2] + T[r]);
  const xd = d => [0, 1, 2].map(r => R[r][0] * d[0] + R[r][1] * d[1] + R[r][2] * d[2]);
  const ents = [];
  const add = text => { ents.push(text); return `#${ents.length}`; };
  const cp = p => { const q = xp(p); return add(`CARTESIAN_POINT('',(${q.map(stepNum).join(',')}))`); };
  const dir = d => { const q = xd(d); return add(`DIRECTION('',(${q.map(stepNum).join(',')}))`); };
  const unit = k => [0, 1, 2].map(x => (x === k ? 1 : 0));
  const axis = (o, k, sign = 1) => { const [i] = BREP_CROSS[k]; return add(`AXIS2_PLACEMENT_3D('',${cp(o)},${dir(unit(k).map(x => x * sign))},${dir(unit(i))})`); };
  const vIds = new Map();
  const vertex = v => { if (!vIds.has(v)) vIds.set(v, add(`VERTEX_POINT('',${cp(vertexPos.get(v))})`)); return vIds.get(v); };
  const edgeIds = edges.map(e => {
    const a = vertexPos.get(e.v1), b = vertexPos.get(e.v2), c = e.curve;
    let curve, sense = '.T.';
    if (c.type === 'line') {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
      curve = add(`LINE('',${cp(a)},${add(`VECTOR('',${dir(d.map(x => x / l))},${stepNum(l)})`)})`);
    } else {
      const [i, j] = BREP_CROSS[c.k], o = [0, 0, 0]; o[i] = c.c[0]; o[j] = c.c[1]; o[c.k] = c.d;
      curve = add(`CIRCLE('',${axis(o, c.k)},${stepNum(c.r)})`);
      sense = c.ccw ? '.T.' : '.F.';
    }
    return add(`EDGE_CURVE('',${vertex(e.v1)},${vertex(e.v2)},${curve},${sense})`);
  });
  const faceIds = faces.map(f => {
    const s = f.surf;
    let surface, sense = '.T.';
    if (s.type === 'P') { const o = [0, 0, 0]; o[s.k] = s.d; surface = add(`PLANE('',${axis(o, s.k, s.s)})`); }
    else { const [i, j] = BREP_CROSS[s.k], o = [0, 0, 0]; o[i] = s.c[0]; o[j] = s.c[1]; surface = add(`CYLINDRICAL_SURFACE('',${axis(o, s.k)},${stepNum(s.r)})`); sense = s.convex ? '.T.' : '.F.'; }
    // Outer bound of a plane: the loop with the largest area turning with the face normal.
    let outer = f.loops.length === 1 ? 0 : -1;
    if (s.type === 'P' && f.loops.length > 1) {
      const [i, j] = BREP_CROSS[s.k];
      let best = -Infinity;
      f.loops.forEach((loop, n) => {
        const pts = loop.map(o => vertexPos.get(o.fwd ? edges[o.id].v1 : edges[o.id].v2));
        let area = 0; pts.forEach((p, m) => { const q = pts[(m + 1) % pts.length]; area += p[i] * q[j] - q[i] * p[j]; });
        area *= s.s;
        if (area > best) { best = area; outer = n; }
      });
    }
    const bounds = f.loops.map((loop, n) => add(`${n === outer ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',${add(`EDGE_LOOP('',(${loop.map(o => add(`ORIENTED_EDGE('',*,*,${edgeIds[o.id]},${o.fwd ? '.T.' : '.F.'})`)).join(',')}))`)},.T.)`));
    return add(`ADVANCED_FACE('',(${bounds.join(',')}),${surface},${sense})`);
  });
  const shell = add(`CLOSED_SHELL('',(${faceIds.join(',')}))`);
  const brep = add(`MANIFOLD_SOLID_BREP(${stepStr(name)},${shell})`);
  const lenU = add('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))');
  const angU = add('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))');
  const solU = add('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())');
  const unc = add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-06),${lenU},'distance_accuracy_value','confusion accuracy')`);
  const ctx = add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${lenU},${angU},${solU}))REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY'))`);
  const origin = add(`AXIS2_PLACEMENT_3D('',${add("CARTESIAN_POINT('',(0.,0.,0.))")},${add("DIRECTION('',(0.,0.,1.))")},${add("DIRECTION('',(1.,0.,0.))")})`);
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
  const head = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('${String(app).replace(/'/g, '')} part, exact faces'),'2;1');\nFILE_NAME(${stepStr(`${name}.step`)},'${stamp}',(''),(''),${stepStr(app)},${stepStr(app)},'');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n`;
  return `${head}${ents.map((e, i) => `#${i + 1}=${e};`).join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

function isBrepUnsupported(error) { return error instanceof BrepUnsupported; }

// ---- geometry.mjs
// BoardBox geometry: base, lid and fit-test slice built with manifold-3d.
// `M` is an initialised manifold-3d module (wasm.setup() already called).
// All parts are returned in the world frame described in params.mjs.

// Growth (mm) of each engraved label pixel square on every side.
const LABEL_FUSE = 0.02;

// Multiple of 4, so every circle has vertices on both axes (exact outer extents).
const segs = r => 4 * Math.ceil(Math.min(72, Math.max(20, Math.ceil((2 * Math.PI * r) / 0.5))) / 4);

// `closedWindows` rebuilds the old closed port windows without slots or lid
// tongues; it exists only for the insertion test's mutation check.
// `exact` (a tracker from apps/shared/brep.mjs) marks every primitive for the exact STEP export and leaves the
// engraved label out (STEP has no label; the STL keeps it). Without it nothing changes.
function buildParts(M, board, input, { want = ['base', 'lid', 'fit'], closedWindows = false, exact = null } = {}) {
  const { Manifold, CrossSection } = M;
  const { params, notes } = normalizeParams(input, board);
  const L = layout(board, params);
  const bag = [];
  const k = obj => { bag.push(obj); return obj; };
  const tr = (obj, circles = []) => (exact ? k(exact.track(obj, circles)) : obj);
  const box = (x0, y0, z0, x1, y1, z1) => tr(k(k(Manifold.cube([x1 - x0, y1 - y0, z1 - z0])).translate([x0, y0, z0])));
  const cyl = (x, y, z0, z1, r) => tr(k(k(Manifold.cylinder(z1 - z0, r, r, segs(r))).translate([x, y, z0])), [{ k: 2, c: [x, y], r, n: segs(r) }]);
  const union = list => list.length === 1 ? list[0] : k(Manifold.union(list));
  const { outer: o, cavity: cav } = L;

  // Outline: rounded rectangle (outer radius = wall) plus screw columns at the corners.
  const r = L.t;
  const circle = (x, y, rad) => k(k(CrossSection.circle(rad, segs(rad))).translate([x, y]));
  const corners = [[o.x0 + r, o.y0 + r], [o.x1 - r, o.y0 + r], [o.x0 + r, o.y1 - r], [o.x1 - r, o.y1 - r]];
  let outline = k(CrossSection.hull(corners.map(([x, y]) => circle(x, y, r))));
  if (L.posts.length) outline = k(CrossSection.union([outline, ...L.posts.map(([x, y]) => circle(x, y, POST_RADIUS))]));
  const outlineCircles = [...corners.map(([x, y]) => ({ k: 2, c: [x, y], r, n: segs(r) })), ...L.posts.map(([x, y]) => ({ k: 2, c: [x, y], r: POST_RADIUS, n: segs(POST_RADIUS) }))];

  const parts = {};
  let base = null;
  if (want.includes('base') || want.includes('fit')) {
    const solids = [tr(k(outline.extrude(L.baseTop)), outlineCircles)];
    if (params.ears) {
      const ear = Math.max(3, L.t + 1), yc = (o.y0 + o.y1) / 2;
      solids.push(box(o.x0 - 12, yc - 8, 0, o.x0 + 0.5, yc + 8, ear), box(o.x1 - 0.5, yc - 8, 0, o.x1 + 12, yc + 8, ear));
    }
    base = union(solids);
    base = k(base.subtract(box(cav.x0, cav.y0, L.floorTop, cav.x1, cav.y1, L.baseTop + 1)));
    // Standoffs go in after the cavity cut (overlapping the floor), then the pilots are drilled.
    base = union([base, ...L.standoffs.map(s => cyl(s.x, s.y, L.floorTop - 0.5, s.z1, s.od / 2))]);
    const holes = L.standoffs.map(s => cyl(s.x, s.y, L.floorTop, s.z1 + 1, s.pilot / 2));
    for (const [x, y] of L.posts) holes.push(cyl(x, y, Math.max(L.floorTop, L.baseTop - 12), L.baseTop + 1, LID_SCREW_PILOT / 2));
    if (params.ears) {
      const yc = (o.y0 + o.y1) / 2;
      holes.push(cyl(o.x0 - 6, yc, -1, 10, 2.25), cyl(o.x1 + 6, yc, -1, 10, 2.25));
    }
    if (params.lid === 'snap') {
      const zc = L.baseTop - LIP_DEPTH / 2, hz = (SNAP_BAND + 0.4) / 2;
      holes.push(box(cav.x0 + 2, cav.y0 - SNAP_GROOVE, zc - hz, cav.x1 - 2, cav.y0 + 0.01, zc + hz));
      holes.push(box(cav.x0 + 2, cav.y1 - 0.01, zc - hz, cav.x1 - 2, cav.y1 + SNAP_GROOVE, zc + hz));
    }
    for (const p of L.ports) holes.push(portCutter(p));
    base = k(base.subtract(union(holes)));
    if (want.includes('base')) parts.base = base;
  }

  if (want.includes('fit')) {
    const cut = L.pcbTop + FIT_TEST_ABOVE_PCB;
    parts.fit = k(base.intersect(box(o.x0 - 20, o.y0 - 20, -1, o.x1 + 20, o.y1 + 20, Math.min(cut, L.baseTop))));
  }

  let label = null;
  if (want.includes('lid')) {
    const top = L.baseTop + L.lidT;
    const solids = [tr(k(k(outline.extrude(L.lidT)).translate([0, 0, L.baseTop])), outlineCircles)];
    const a = LID_FIT, b = LID_FIT + LIP_WIDTH;
    const ring = k(box(cav.x0 + a, cav.y0 + a, L.baseTop - LIP_DEPTH, cav.x1 - a, cav.y1 - a, L.baseTop + 0.01)
      .subtract(box(cav.x0 + b, cav.y0 + b, L.baseTop - LIP_DEPTH - 1, cav.x1 - b, cav.y1 - b, L.baseTop + 0.5)));
    solids.push(ring);
    if (!closedWindows) for (const g of L.slots) if (g.tongue) { const q = g.tongue; solids.push(box(q.x0, q.y0, q.z0, q.x1, q.y1, q.z1)); }
    if (params.lid === 'snap') {
      const zc = L.baseTop - LIP_DEPTH / 2, hz = SNAP_BAND / 2;
      solids.push(box(cav.x0 + 3, cav.y0 + a - SNAP_BEAD, zc - hz, cav.x1 - 3, cav.y0 + a + 0.01, zc + hz));
      solids.push(box(cav.x0 + 3, cav.y1 - a - 0.01, zc - hz, cav.x1 - 3, cav.y1 - a + SNAP_BEAD, zc + hz));
    }
    let lid = union(solids);
    const holes = L.posts.map(([x, y]) => cyl(x, y, L.baseTop - 1, top + 1, LID_SCREW_CLEAR / 2));
    // Usable top area: inside the lip, with a margin.
    const ix0 = cav.x0 + b + 1.5, ix1 = cav.x1 - b - 1.5;
    let iy0 = cav.y0 + b + 1.5;
    const iy1 = cav.y1 - b - 1.5;
    if (params.label && !exact) {
      label = placeLabel(params.label, ix0, ix1, iy0, iy1, L.lidT);
      if (label) {
        // Pixel squares grown by LABEL_FUSE on every side so diagonal
        // neighbours overlap instead of touching at a corner (a zero-thickness
        // wall that makes the welded STL non-manifold).
        const g = LABEL_FUSE;
        const text = k(new CrossSection(label.rects.map(q => [[q.x - g, q.y - g], [q.x + q.w + g, q.y - g], [q.x + q.w + g, q.y + q.h + g], [q.x - g, q.y + q.h + g]])));
        holes.push(k(k(text.extrude(label.depth + 1)).translate([0, 0, top - label.depth])));
        iy0 = label.y1 + 2;
        if (label.truncated) notes.push(`The label was shortened to “${label.text}” to fit this lid.`);
      } else notes.push('The lid is too small for a label.');
    }
    if (params.vents) {
      const slot = 2, pitch = 4, maxLen = 30, gap = 3;
      const usableW = ix1 - ix0, rows = Math.floor((iy1 - iy0 - slot) / pitch) + 1;
      if (usableW >= 8 && rows >= 1) {
        const n = Math.ceil((usableW + gap) / (maxLen + gap));
        const len = (usableW - gap * (n - 1)) / n;
        const yStart = iy0 + ((iy1 - iy0) - ((rows - 1) * pitch + slot)) / 2;
        for (let rI = 0; rI < rows; rI++) for (let i = 0; i < n; i++) {
          const x0 = ix0 + i * (len + gap), y0 = yStart + rI * pitch;
          holes.push(box(x0, y0, L.baseTop - 1, x0 + len, y0 + slot, top + 1));
        }
      } else notes.push('The lid is too small for vent slots.');
    }
    if (holes.length) lid = k(lid.subtract(union(holes)));
    parts.lid = lid;
  }

  for (const key of Object.keys(parts)) {
    const status = parts[key].status();
    if (status !== 'NoError') throw new Error(`Geometry error in ${key}: ${status}`);
  }
  return {
    params, notes, layout: L, label, ...parts,
    dispose() { for (const obj of bag) { try { obj.delete(); } catch { /* already freed */ } } bag.length = 0; }
  };

  // Opening for one port: the window, plus (unless closedWindows) a slot from
  // the window up through the top of the base.
  function portCutter(p) {
    const top = L.baseTop + 1;
    if (p.shape === 'round') {
      const len = (p.edge === 'front' || p.edge === 'back') ? p.y1 - p.y0 : p.x1 - p.x0;
      const c = k(Manifold.cylinder(len, p.r, p.r, segs(p.r)));
      const disc = (p.edge === 'front' || p.edge === 'back')
        ? tr(k(k(c.rotate([-90, 0, 0])).translate([(p.x0 + p.x1) / 2, p.y0, p.zc])), [{ k: 1, c: [p.zc, (p.x0 + p.x1) / 2], r: p.r, n: segs(p.r) }])
        : tr(k(k(c.rotate([0, 90, 0])).translate([p.x0, (p.y0 + p.y1) / 2, p.zc])), [{ k: 0, c: [(p.y0 + p.y1) / 2, p.zc], r: p.r, n: segs(p.r) }]);
      if (closedWindows) return disc;
      return union([disc, box(p.x0, p.y0, p.zc, p.x1, p.y1, top)]);
    }
    return box(p.x0, p.y0, p.z0, p.x1, p.y1, closedWindows ? p.z1 : top);
  }
}

// Fits the label into the lid area; pixel size 0.5–1.2 mm, centred on x,
// at the front of the usable area. Long labels are shortened, never squashed.
function placeLabel(text, x0, x1, y0, y1, lidT) {
  let t = text;
  while (t.length) {
    const g = labelPixels(t);
    const px = Math.min(1.2, (x1 - x0) / g.width, (y1 - y0) / (g.height + 2));
    if (px >= 0.5) {
      const w = g.width * px, h = g.height * px;
      const ox = (x0 + x1) / 2 - w / 2, oy = y0;
      return {
        text: t, truncated: t !== text, px, depth: Math.min(0.6, lidT - 0.8), x0: ox, y0: oy, x1: ox + w, y1: oy + h,
        rects: g.rects.map(q => ({ x: ox + q.x * px, y: oy + q.y * px, w: q.w * px, h: q.h * px }))
      };
    }
    t = t.slice(0, -1).trimEnd();
  }
  return null;
}

// Plain indexed mesh {positions: Float32Array, indices: Uint32Array}.
function toMesh(manifold) {
  const mesh = manifold.getMesh();
  const n = mesh.vertProperties.length / mesh.numProp;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) positions[i * 3 + j] = mesh.vertProperties[i * mesh.numProp + j];
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}

// Print orientation: base as built; lid turned over (rotation, not a mirror)
// so the plate lies on the bed. Both moved to z = 0.
function printMesh(manifold, part) {
  const turned = part === 'lid' ? manifold.rotate([180, 0, 0]) : manifold;
  const bb = turned.boundingBox();
  const placed = turned.translate([0, 0, -bb.min[2]]);
  const mesh = toMesh(placed);
  placed.delete();
  if (turned !== manifold) turned.delete();
  return mesh;
}

// Exact STEP (apps/shared/brep.mjs) of the base or the lid, in the same print orientation as the STL (lid turned
// over, both on z = 0). The engraved label is left out of the STEP; `labelLeftOut` says when that happened.
// Throws the brep module's "unsupported" error when a face or edge cannot be written exactly.
function stepPart(M, board, input, part, { date = new Date() } = {}) {
  if (part !== 'base' && part !== 'lid') throw new Error(`STEP is made for the base and the lid, not: ${part}`);
  const tracker = brepTracker();
  const parts = buildParts(M, board, input, { want: [part], exact: tracker });
  try {
    const solid = parts[part];
    const bb = solid.boundingBox();
    const place = part === 'lid' ? { R: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], t: [0, 0, bb.max[2]] } : { t: [0, 0, -bb.min[2]] };
    const { text, stats } = brepStep(solid, tracker, { name: `boardbox-${part}`, app: 'BoardBox (Hawkridge apps)', date, place });
    return { text, stats, volume: solid.volume(), labelLeftOut: part === 'lid' && !!parts.params.label };
  } finally { parts.dispose(); }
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

// ---- worker.mjs
// BoardBox geometry worker. The build prepends the manifold-3d import, so
// this file only uses the bundled modules and `ManifoldModule`.
// Messages in:  {id, type: 'build', board, params}
//               {id, type: 'export', board, params, kind: 'base'|'lid'|'fit'|'3mf', title}
//               {id, type: 'step', board, params, part: 'base'|'lid'}
// Messages out: {type: 'ready'} once, then {id, ok, ...} per request.
const manifoldReady = ManifoldModule().then(m => { m.setup(); return m; });
manifoldReady.then(() => self.postMessage({ type: 'ready' }), error => self.postMessage({ type: 'fatal', error: String(error?.message || error) }));

self.onmessage = async ({ data }) => {
  const { id } = data;
  let parts = null;
  try {
    const M = await manifoldReady;
    const t0 = performance.now();
    if (data.type === 'build') {
      parts = buildParts(M, data.board, data.params);
      const meshes = { base: toMesh(parts.base), lid: toMesh(parts.lid), fit: toMesh(parts.fit) };
      const tris = { base: parts.base.numTri(), lid: parts.lid.numTri(), fit: parts.fit.numTri() };
      const msg = { id, ok: true, meshes, tris, layout: parts.layout, params: parts.params, notes: parts.notes, label: parts.label ? { text: parts.label.text, px: parts.label.px } : null, ms: Math.round(performance.now() - t0) };
      self.postMessage(msg, Object.values(meshes).flatMap(m => [m.positions.buffer, m.indices.buffer]));
    } else if (data.type === 'export') {
      const want = data.kind === '3mf' ? ['base', 'lid'] : [data.kind];
      parts = buildParts(M, data.board, data.params, { want });
      let bytes;
      if (data.kind === '3mf') {
        const base = printMesh(parts.base, 'base'), lid = printMesh(parts.lid, 'lid');
        const b = meshBounds(base);
        bytes = threeMF([{ name: 'base', mesh: base }, { name: 'lid', mesh: lid, offset: [b.max[0] - b.min[0] + 8, 0, 0] }], { title: data.title || 'BoardBox' });
      } else {
        bytes = stlBinary(printMesh(parts[data.kind], data.kind), data.kind);
      }
      self.postMessage({ id, ok: true, bytes, triangles: data.kind === '3mf' ? null : (bytes.length - 84) / 50 }, [bytes.buffer]);
    } else if (data.type === 'step') {
      // Exact STEP of the base or the lid (apps/shared/brep.mjs); never a faceted fallback.
      try {
        const out = stepPart(M, data.board, data.params, data.part);
        const bytes = new TextEncoder().encode(out.text);
        self.postMessage({ id, ok: true, bytes, stats: out.stats, labelLeftOut: out.labelLeftOut }, [bytes.buffer]);
      } catch (error) {
        if (!isBrepUnsupported(error)) throw error;
        self.postMessage({ id, ok: false, error: `STEP could not be written with exact faces for this ${data.part} (${error.message}) The STL download is complete.` });
      }
    } else throw new Error(`Unknown request: ${data.type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error?.message || error) });
  } finally { parts?.dispose(); }
};
