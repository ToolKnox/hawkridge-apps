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
function buildParts(M, board, input, { want = ['base', 'lid', 'fit'], closedWindows = false } = {}) {
  const { Manifold, CrossSection } = M;
  const { params, notes } = normalizeParams(input, board);
  const L = layout(board, params);
  const bag = [];
  const k = obj => { bag.push(obj); return obj; };
  const box = (x0, y0, z0, x1, y1, z1) => k(k(Manifold.cube([x1 - x0, y1 - y0, z1 - z0])).translate([x0, y0, z0]));
  const cyl = (x, y, z0, z1, r) => k(k(Manifold.cylinder(z1 - z0, r, r, segs(r))).translate([x, y, z0]));
  const union = list => list.length === 1 ? list[0] : k(Manifold.union(list));
  const { outer: o, cavity: cav } = L;

  // Outline: rounded rectangle (outer radius = wall) plus screw columns at the corners.
  const r = L.t;
  const circle = (x, y, rad) => k(k(CrossSection.circle(rad, segs(rad))).translate([x, y]));
  const corners = [[o.x0 + r, o.y0 + r], [o.x1 - r, o.y0 + r], [o.x0 + r, o.y1 - r], [o.x1 - r, o.y1 - r]];
  let outline = k(CrossSection.hull(corners.map(([x, y]) => circle(x, y, r))));
  if (L.posts.length) outline = k(CrossSection.union([outline, ...L.posts.map(([x, y]) => circle(x, y, POST_RADIUS))]));

  const parts = {};
  let base = null;
  if (want.includes('base') || want.includes('fit')) {
    const solids = [k(outline.extrude(L.baseTop))];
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
    const solids = [k(k(outline.extrude(L.lidT)).translate([0, 0, L.baseTop]))];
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
    if (params.label) {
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
        ? k(k(c.rotate([-90, 0, 0])).translate([(p.x0 + p.x1) / 2, p.y0, p.zc]))
        : k(k(c.rotate([0, 90, 0])).translate([p.x0, (p.y0 + p.y1) / 2, p.zc]));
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
    } else throw new Error(`Unknown request: ${data.type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error?.message || error) });
  } finally { parts?.dispose(); }
};
