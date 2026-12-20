import ManifoldModule from './manifold.js';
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

// ---- core.mjs
// FitGauge core: settings, the list of clearances and the plate layout (pure
// JS, no geometry engine). Every hole is the nominal size plus twice its
// clearance; the clearance is per side and is what the label next to the hole
// says. Units: mm. The plate lies on z 0..t, top face up, seen from above
// (x right, y up).

const VERSION = '1.0';
const MODES = Object.freeze(['round', 'square', 'pip']);
const MODE_INFO = Object.freeze({
  round: { name: 'Round peg', tag: 'D', size: 'Peg diameter', what: 'hole' },
  square: { name: 'Square peg', tag: 'S', size: 'Peg width', what: 'hole' },
  pip: { name: 'Print-in-place pins', tag: 'P', size: 'Pin diameter', what: 'pin' }
});

const RANGES = Object.freeze({
  nominal: { min: 3, max: 25, step: 0.1, label: 'Nominal size' },
  start: { min: -0.2, max: 0.8, step: 0.01, label: 'First clearance' },
  end: { min: -0.2, max: 1, step: 0.01, label: 'Last clearance' },
  step: { min: 0.01, max: 0.2, step: 0.01, label: 'Step' },
  thickness: { min: 2, max: 8, step: 0.1, label: 'Plate thickness' },
  capGap: { min: 0.2, max: 0.6, step: 0.01, label: 'Gap under the cap' }
});
// Print-in-place pins need a real gap (a pin at zero clearance is just a solid
// plate) and stay small enough that the caps fit a plate.
const PIP_LIMITS = Object.freeze({ startMin: 0.05, nominalMax: 12 });
const MIN_HOLES = 2;
const MAX_HOLES = 16;
const MAX_EXTRA_SIZES = 4;

const MODE_DEFAULTS = Object.freeze({
  round: Object.freeze({ nominal: 10, start: 0, end: 0.5, step: 0.05 }),
  square: Object.freeze({ nominal: 10, start: 0, end: 0.5, step: 0.05 }),
  pip: Object.freeze({ nominal: 6, start: 0.1, end: 0.5, step: 0.1 })
});
const DEFAULTS = Object.freeze({ mode: 'round', ...MODE_DEFAULTS.round, thickness: 3, capGap: 0.3, extra: [] });

// Layout constants (mm).
const WEB = 2.5; // plastic between neighbouring holes or caps
const MARGIN = 4; // plate edge to the nearest feature
const PIXEL = 0.5; // label pixel (5 x 7 font: a 0.20 label is 11.5 x 3.5 mm)
const LABEL_GAP = 1.2; // hole edge to its label
const LABEL_SPACE = 3; // at least this much between neighbouring labels
const ENGRAVE = 0.6; // label depth (never more than a third of the plate)
const PEG_EXTRA = 10; // the peg is this much longer than the plate is thick
const PEG_GAP = 6; // plate edge to the pegs
const CHAMFER = 0.4; // 45 degree chamfer at the foot of pegs and pins (first-layer flare)
const CAP_H = 1.6; // print-in-place cap height
const CAP_LIP = 1.2; // cap overhang past the hole, per side
const MAX_ROW = 170; // widest plate row
const CORNER = 2; // plate corner radius

const round2 = v => Math.round(v * 100) / 100;
const round1 = v => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : fallback);

// "0.15", "-0.05", "0.00": what the label on the plate says, in mm per side.
function formatClearance(c) {
  const s = round2(c).toFixed(2);
  return s === '-0.00' ? '0.00' : s;
}
const formatSize = v => (Number.isInteger(round1(v)) ? String(round1(v)) : round1(v).toFixed(1));

// Clamps and rounds settings; returns {params, notes}. Never throws.
function normalizeParams(input = {}) {
  const notes = [];
  const mode = MODES.includes(input.mode) ? input.mode : DEFAULTS.mode;
  const d = MODE_DEFAULTS[mode];
  const pip = mode === 'pip';
  const p = { mode };
  const nomMax = pip ? PIP_LIMITS.nominalMax : RANGES.nominal.max;
  p.nominal = round1(clamp(num(input.nominal, d.nominal), RANGES.nominal.min, nomMax));
  const startMin = pip ? PIP_LIMITS.startMin : RANGES.start.min;
  let start = round2(clamp(num(input.start, d.start), startMin, RANGES.start.max));
  let end = round2(clamp(num(input.end, d.end), pip ? PIP_LIMITS.startMin : RANGES.end.min, RANGES.end.max));
  if (end < start) { [start, end] = [end, start]; notes.push('The first clearance was larger than the last; they were swapped.'); }
  p.start = start; p.end = end;
  p.step = round2(clamp(num(input.step, d.step), RANGES.step.min, RANGES.step.max));
  p.thickness = round1(clamp(num(input.thickness, DEFAULTS.thickness), RANGES.thickness.min, RANGES.thickness.max));
  p.capGap = round2(clamp(num(input.capGap, DEFAULTS.capGap), RANGES.capGap.min, RANGES.capGap.max));
  const extra = Array.isArray(input.extra) ? input.extra : [];
  p.extra = [...new Set(extra.map(Number).filter(Number.isFinite).map(v => round1(clamp(v, RANGES.nominal.min, nomMax))))]
    .filter(v => v !== p.nominal).slice(0, MAX_EXTRA_SIZES);
  return { params: p, notes };
}

// Clearances on the plate: start, start + step, ... up to end (2 to 16 values).
function clearances(p) {
  const n = Math.floor((p.end - p.start) / p.step + 1e-6) + 1;
  const count = clamp(n, MIN_HOLES, MAX_HOLES);
  const list = Array.from({ length: count }, (_, i) => round2(p.start + i * p.step));
  const notes = [];
  if (n > MAX_HOLES) notes.push(`Only ${MAX_HOLES} steps fit on one plate: it goes from ${formatClearance(list[0])} to ${formatClearance(list.at(-1))} mm.`);
  else if (n < MIN_HOLES) notes.push(`A plate needs at least two steps: it goes from ${formatClearance(list[0])} to ${formatClearance(list.at(-1))} mm.`);
  else if (Math.abs(list.at(-1) - p.end) > 1e-6) notes.push(`${formatClearance(p.end)} is not a whole number of steps from ${formatClearance(p.start)}; the last ${MODE_INFO[p.mode].what} is ${formatClearance(list.at(-1))} mm.`);
  return { list, notes };
}

// Polygon segment count: enough that a circle's polygon is within 0.004 mm of
// the true circle, a multiple of 4 so the bounding box is exact.
function segments(r) { return clamp(4 * Math.ceil((Math.PI * Math.sqrt(Math.max(r, 0.1) / 0.004)) / 4), 64, 256); }

// A hole polygon whose sides touch a circle of radius r from outside (the hole
// is never smaller than the circle); flats face +-x and +-y, so it measures
// exactly 2r across.
function holeCircle(cx, cy, r, n = segments(r)) {
  const R = r / Math.cos(Math.PI / n);
  return Array.from({ length: n }, (_, k) => { const a = ((k + 0.5) * 2 * Math.PI) / n; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; });
}
// A peg polygon inside a circle of radius r (the peg is never larger than the
// circle); corners at 0, 90, 180, 270 degrees, so it also measures 2r across.
function pegCircle(cx, cy, r, n = segments(r)) {
  return Array.from({ length: n }, (_, k) => { const a = (k * 2 * Math.PI) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
}
function square(cx, cy, s) {
  const h = s / 2;
  return [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]];
}
function roundedRect(x0, y0, x1, y1, r = CORNER, n = 8) {
  const pts = [];
  const corners = [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]];
  for (const [cx, cy, a0] of corners) for (let i = 0; i <= n; i++) { const a = ((a0 + (90 * i) / n) * Math.PI) / 180; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return pts;
}

// Label pixels in plate mm, centred on cx with the top at yTop.
function placeLabel(text, cx, yTop) {
  const { rects, width, height } = labelPixels(text);
  const x0 = cx - (width * PIXEL) / 2, y0 = yTop - height * PIXEL;
  return {
    text, x: x0, y: y0, w: width * PIXEL, h: height * PIXEL,
    rects: rects.map(r => ({ x: x0 + r.x * PIXEL, y: y0 + r.y * PIXEL, w: r.w * PIXEL, h: r.h * PIXEL }))
  };
}

// The size across the hole (diameter or width) for a clearance per side.
const holeSize = (nominal, c) => round2(nominal + 2 * c);

// Full plate layout. `sizes` = nominal plus any extra sizes (Pro). Returns
// {params, plate:{x0,y0,x1,y1,t,outline}, blocks:[...], holes:[...], pegs:[...], pins:[...], labels:[...], notes}.
function layoutPlate(input, { sizes = null, list = null } = {}) {
  const { params: p, notes } = normalizeParams(input);
  const cl = list ? { list: list.map(round2), notes: [] } : clearances(p);
  notes.push(...cl.notes);
  const all = sizes || [p.nominal, ...p.extra];
  const pip = p.mode === 'pip';
  const engrave = Math.min(ENGRAVE, p.thickness / 3);
  const labelH = 7 * PIXEL;
  const blocks = [];
  // First pass in "down" coordinates (v grows downwards from the top edge).
  let v = MARGIN, width = 0;
  for (const nominal of all) {
    const outer = c => (pip ? holeSize(nominal, c) + 2 * CAP_LIP : holeSize(nominal, c));
    const featMax = Math.max(...cl.list.map(outer));
    const labelW = Math.max(...cl.list.map(c => (formatClearance(c).length * 6 - 1) * PIXEL));
    const pitch = Math.max(featMax + WEB, labelW + LABEL_SPACE);
    const cols = clamp(Math.floor((MAX_ROW - 2 * MARGIN) / pitch), 1, cl.list.length);
    const rows = Math.ceil(cl.list.length / cols);
    const rowH = featMax + LABEL_GAP + labelH + WEB;
    const header = { text: `${MODE_INFO[p.mode].tag}${formatSize(nominal)}`, v };
    v += labelH + 2;
    const items = cl.list.map((c, i) => {
      const row = Math.floor(i / cols), col = i % cols;
      const vc = v + row * rowH + featMax / 2;
      return { nominal, c, col, row, u: MARGIN + pitch / 2 + col * pitch, vc, outer: outer(c) };
    });
    v += rows * rowH;
    width = Math.max(width, 2 * MARGIN + cols * pitch);
    blocks.push({ nominal, header, items, pitch, cols, rows });
  }
  const H = v - WEB + MARGIN, W = width;
  const y = vv => H - vv; // flip to y up
  const holes = [], labels = [], pins = [];
  for (const b of blocks) {
    labels.push({ ...placeLabel(b.header.text, MARGIN + (labelPixels(b.header.text).width * PIXEL) / 2, y(b.header.v)), kind: 'header', nominal: b.nominal });
    for (const it of b.items) {
      const cx = it.u, cy = y(it.vc), size = holeSize(it.nominal, it.c);
      const shape = p.mode === 'square' ? square(cx, cy, size) : holeCircle(cx, cy, size / 2);
      const index = holes.length;
      holes.push({ index, nominal: it.nominal, c: it.c, x: cx, y: cy, size, shape, outer: it.outer });
      labels.push({ ...placeLabel(formatClearance(it.c), cx, cy - it.outer / 2 - LABEL_GAP), kind: 'clearance', hole: index });
      if (pip) {
        const r = it.nominal / 2, top = p.thickness + p.capGap + CAP_H;
        pins.push({ hole: index, x: cx, y: cy, r, capR: r + it.c + CAP_LIP, z0: 0, z1: top, capZ0: p.thickness + p.capGap, shape: pegCircle(cx, cy, r), cap: pegCircle(cx, cy, r + it.c + CAP_LIP) });
      }
    }
  }
  // Pegs (round and square modes): one per size, below the plate, standing up.
  const pegs = [];
  if (!pip) {
    let x = MARGIN;
    for (const nominal of all) {
      const cx = x + nominal / 2, cy = -PEG_GAP - nominal / 2;
      pegs.push({ nominal, x: cx, y: cy, z0: 0, z1: p.thickness + PEG_EXTRA, shape: p.mode === 'square' ? square(0, 0, nominal) : pegCircle(0, 0, nominal / 2) });
      x += nominal + PEG_GAP;
    }
  }
  return {
    params: p, notes, engrave,
    plate: { x0: 0, y0: 0, x1: W, y1: H, t: p.thickness, outline: roundedRect(0, 0, W, H) },
    holes, labels, pegs, pins
  };
}

// Quick strip: three holes around a centre clearance (default 0.20 mm, or the
// saved "your clearance"), 0.10 mm apart, same mode and size.
function stripList(p, centre = 0.2) {
  const lo = p.mode === 'pip' ? PIP_LIMITS.startMin : RANGES.start.min;
  const c = round2(clamp(centre, lo + 0.1, RANGES.end.max - 0.1));
  return [round2(c - 0.1), c, round2(c + 0.1)];
}

// ---- geometry.mjs
// FitGauge geometry with manifold-3d. `M` is an initialised manifold-3d module
// (setup() already called); `layout` comes from core.mjs layoutPlate().
// Plate: z 0..t, labels engraved into the top face. Pegs stand upright next to
// the plate (printed the same way up as the holes). Print-in-place pins stand
// in their holes with a cap above the plate.

const LABEL_FUSE = 0.02;

// A prism of `shape` (centred on 0,0) from z0 to z1 with a 45 degree chamfer
// of CHAMFER at the foot, moved to (x, y).
function chamferedPrism(M, bag, shape, z0, z1, x, y) {
  const k = o => { bag.push(o); return o; };
  const { CrossSection } = M;
  const r = Math.max(...shape.map(([a, b]) => Math.hypot(a, b)));
  const ch = Math.min(CHAMFER, r / 4);
  // The foot is the shape scaled about its centre so its corners sit `ch` in.
  const s = (r - ch) / r;
  const foot = k(k(new CrossSection([shape.map(([a, b]) => [a * s, b * s])])).extrude(ch, 0, 0, [1 / s, 1 / s]));
  const body = k(k(k(new CrossSection([shape])).extrude(z1 - z0 - ch)).translate([0, 0, ch]));
  const joined = k(foot.add(body));
  return k(joined.translate([x, y, z0]));
}

function buildFit(M, layout, { want = ['plate', 'inlay', 'pegs', 'pins'] } = {}) {
  const { CrossSection, Manifold } = M;
  const bag = [];
  const k = obj => { bag.push(obj); return obj; };
  const out = { dispose: () => { for (const o of bag) o.delete(); bag.length = 0; } };
  const { plate } = layout;

  let section = k(new CrossSection([plate.outline]));
  section = k(section.subtract(k(new CrossSection(layout.holes.map(h => h.shape)))));
  if (want.includes('plate') || want.includes('inlay')) {
    let solid = k(section.extrude(plate.t));
    const rects = layout.labels.flatMap(l => l.rects);
    if (rects.length) {
      // Pixel squares grown by 0.02 mm so diagonal neighbours overlap instead
      // of touching at a corner, clipped to the plate face so a label never
      // reaches into a hole.
      const g = LABEL_FUSE;
      let text = k(new CrossSection(rects.map(r => [[r.x - g, r.y - g], [r.x + r.w + g, r.y - g], [r.x + r.w + g, r.y + r.h + g], [r.x - g, r.y + r.h + g]])));
      text = k(text.intersect(section));
      if (!text.isEmpty()) {
        const inlay = k(k(text.extrude(layout.engrave)).translate([0, 0, plate.t - layout.engrave]));
        solid = k(solid.subtract(inlay));
        out.inlay = inlay;
      }
    }
    out.plate = solid;
  }
  if (want.includes('pegs') && layout.pegs.length) {
    out.pegs = k(Manifold.union(layout.pegs.map(p => chamferedPrism(M, bag, p.shape, p.z0, p.z1, p.x, p.y))));
  }
  if (want.includes('pins') && layout.pins.length) {
    out.pins = k(Manifold.union(layout.pins.map(p => pinBody(M, p, bag))));
  }
  return out;
}

// One body per pin (the assembly test moves them one at a time).
function pinBody(M, pin, bag) {
  const { CrossSection } = M;
  const k = o => { bag.push(o); return o; };
  const local = pin.shape.map(([a, b]) => [a - pin.x, b - pin.y]);
  const stem = chamferedPrism(M, bag, local, pin.z0, pin.capZ0 + 0.01, pin.x, pin.y);
  // Cap with a 45 degree underside: from the hole's edge (no flat overhang beyond the
  // hole) out to the full cap over CAP_LIP of height, then straight up to the top.
  const capLocal = pin.cap.map(([a, b]) => [a - pin.x, b - pin.y]);
  const s = (pin.capR - CAP_LIP) / pin.capR;
  const coneH = Math.min(CAP_LIP, pin.z1 - pin.capZ0);
  const cone = k(k(k(new CrossSection([capLocal.map(([a, b]) => [a * s, b * s])])).extrude(coneH, 0, 0, [1 / s, 1 / s])).translate([pin.x, pin.y, pin.capZ0]));
  const top = k(k(k(new CrossSection([pin.cap])).extrude(pin.z1 - pin.capZ0 - coneH + 0.01)).translate([0, 0, pin.capZ0 + coneH - 0.01]));
  return k(k(stem.add(cone)).add(top));
}
// One peg at a given position (x, y, z of its foot).
function pegBody(M, peg, bag, at = [peg.x, peg.y, peg.z0]) {
  return chamferedPrism(M, bag, peg.shape, at[2], at[2] + peg.z1 - peg.z0, at[0], at[1]);
}

// Plain indexed mesh {positions: Float32Array, indices: Uint32Array}.
function meshOf(manifold) {
  const mesh = manifold.getMesh();
  const n = mesh.vertProperties.length / mesh.numProp;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) positions[i * 3 + j] = mesh.vertProperties[i * mesh.numProp + j];
  return { positions, indices: new Uint32Array(mesh.triVerts) };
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
// FitGauge geometry worker. The build prepends the manifold-3d import, so this
// file only uses the bundled modules and `ManifoldModule`.
// Messages in:  {id, type: 'build', layout}
//               {id, type: 'export', layout, kind: 'stl'|'strip'|'3mf', title}
// Messages out: {type: 'ready'} once, then {id, ok, ...} per request.
const fitManifold = ManifoldModule().then(m => { m.setup(); return m; });
fitManifold.then(() => self.postMessage({ type: 'ready' }), error => self.postMessage({ type: 'fatal', error: String(error?.message || error) }));

// Everything that prints, as one body: the plate plus pegs or pins (separate shells).
function printable(M, built) {
  const parts = [built.plate, built.pegs, built.pins].filter(Boolean);
  return parts.length === 1 ? parts[0] : M.Manifold.union(parts);
}

self.onmessage = async ({ data }) => {
  const { id } = data;
  let built = null;
  const extra = [];
  try {
    const M = await fitManifold;
    const t0 = performance.now();
    if (data.type === 'build') {
      built = buildFit(M, data.layout);
      const meshes = { plate: meshOf(built.plate) };
      if (built.inlay) meshes.inlay = meshOf(built.inlay);
      if (built.pegs) meshes.pegs = meshOf(built.pegs);
      if (built.pins) meshes.pins = meshOf(built.pins);
      const b = built.plate.boundingBox();
      const tris = built.plate.numTri() + (built.pegs?.numTri() || 0) + (built.pins?.numTri() || 0);
      const transfer = Object.values(meshes).flatMap(m => [m.positions.buffer, m.indices.buffer]);
      self.postMessage({ id, ok: true, meshes, tris, status: built.plate.status(), size: [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]], ms: Math.round(performance.now() - t0) }, transfer);
    } else if (data.type === 'export') {
      let bytes;
      built = buildFit(M, data.layout);
      if (data.kind === 'stl' || data.kind === 'strip') {
        const all = printable(M, built);
        if (all !== built.plate) extra.push(all);
        bytes = stlBinary(meshOf(all), data.kind === 'strip' ? 'quick strip' : 'plate and peg', 'FitGauge');
      } else if (data.kind === '3mf') {
        if (!built.inlay) throw new Error('This plate has no labels.');
        const objects = [{ name: 'plate', mesh: meshOf(built.plate), color: '#E8E4DA' }, { name: 'labels', mesh: meshOf(built.inlay), color: '#2A241F' }];
        if (built.pegs) objects.push({ name: 'pegs', mesh: meshOf(built.pegs), color: '#E8E4DA' });
        if (built.pins) objects.push({ name: 'pins', mesh: meshOf(built.pins), color: '#E8E4DA' });
        bytes = threeMF(objects, { title: data.title || 'FitGauge', app: 'FitGauge' });
      } else throw new Error(`Unknown export: ${data.kind}`);
      self.postMessage({ id, ok: true, bytes }, [bytes.buffer]);
    } else throw new Error(`Unknown request: ${data.type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error?.message || error) });
  } finally { for (const o of extra) o.delete(); built?.dispose(); }
};
