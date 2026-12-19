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
// PanelPlan core: panel settings, part placement, cutout outlines and the
// layout checks (collisions, edge distance, panel thickness). Pure functions,
// shared by the page, the geometry worker and the tests.
//
// Coordinates: millimetres, seen from the FRONT of the panel. Origin at the
// panel's bottom-left corner, x to the right, y up. The panel occupies
// z 0..t with the front face at z = t.

const PANEL_VERSION = '1.0.0';
const PANEL_RANGES = Object.freeze({
  w: { min: 20, max: 400, step: 0.5, label: 'Width' },
  h: { min: 20, max: 400, step: 0.5, label: 'Height' },
  t: { min: 1, max: 10, step: 0.1, label: 'Thickness' },
  r: { min: 0, max: 50, step: 0.5, label: 'Corner radius' },
  allowance: { min: 0, max: 0.6, step: 0.05, label: 'Hole allowance (each side)' },
  margin: { min: 0.5, max: 10, step: 0.5, label: 'Edge margin' },
  inset: { min: 3, max: 30, step: 0.5, label: 'Hole inset' },
  labelSize: { min: 2.5, max: 8, step: 0.5, label: 'Label height' }
});
const GRID_STEPS = Object.freeze([0, 0.5, 1, 2.5, 5, 10]);
// Corner mounting holes: ISO 273 medium clearance holes; keep-out = ISO 4762
// socket-head diameter.
const MOUNT_HOLES = Object.freeze({
  none: null,
  m25: { label: 'M2.5', d: 2.7, head: 4.5 },
  m3: { label: 'M3', d: 3.4, head: 5.5 },
  m4: { label: 'M4', d: 4.5, head: 7.0 }
});
const PANEL_DEFAULTS = Object.freeze({ shape: 'rounded', w: 120, h: 70, t: 3, r: 4, allowance: 0.2, margin: 2, grid: 2.5, mount: 'm3', inset: 5, labelSize: 3.5 });
const ROTATIONS = Object.freeze([0, 90, 180, 270]);
const CATEGORIES = Object.freeze({ switch: 'Switches', pot: 'Potentiometers', encoder: 'Encoders', 'dc-jack': 'DC jacks', banana: 'Banana', rf: 'RF (SMA)', fuse: 'Fuse holders', usb: 'USB-C', display: 'Displays', led: 'LED indicators', custom: 'My parts' });
const EPS = 0.01;
const LABEL_GAP = 1.5;
const LABEL_MAX = 16;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : fallback);
const round3 = v => Math.round(v * 1000) / 1000;

// ---- panel ---------------------------------------------------------------------
function normalizePanel(input = {}) {
  const notes = [];
  const p = { ...PANEL_DEFAULTS };
  for (const key of ['w', 'h', 't', 'r', 'allowance', 'margin', 'inset', 'labelSize']) {
    const r = PANEL_RANGES[key];
    const raw = num(input[key], PANEL_DEFAULTS[key]);
    const v = clamp(raw, r.min, r.max);
    if (v !== raw) notes.push(`${r.label} limited to ${v} mm.`);
    p[key] = v;
  }
  p.shape = input.shape === 'rect' ? 'rect' : 'rounded';
  p.grid = GRID_STEPS.includes(num(input.grid, -1)) ? num(input.grid) : PANEL_DEFAULTS.grid;
  p.mount = Object.hasOwn(MOUNT_HOLES, input.mount) ? input.mount : PANEL_DEFAULTS.mount;
  if (p.shape === 'rect') p.r = 0;
  const rMax = Math.min(p.w, p.h) / 2 - 0.5;
  if (p.r > rMax) { notes.push(`Corner radius limited to ${round3(rMax)} mm.`); p.r = round3(rMax); }
  if (p.mount !== 'none') {
    const insetMax = Math.min(p.w, p.h) / 2 - MOUNT_HOLES[p.mount].head / 2;
    if (p.inset > insetMax) { p.inset = round3(insetMax); notes.push(`Hole inset limited to ${p.inset} mm.`); }
  }
  return { panel: p, notes };
}

function snap(value, grid) {
  if (!grid) return round3(value);
  return round3(Math.round(value / grid) * grid);
}

// ---- parts ---------------------------------------------------------------------
function validatePart(p) {
  const errors = [];
  const pos = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const fin = v => typeof v === 'number' && Number.isFinite(v);
  if (!p || typeof p !== 'object') return ['Part is not an object.'];
  if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(p.id)) errors.push('Part id: lowercase letters, digits and dashes.');
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 120) errors.push('Name is required (up to 120 characters).');
  if (!Array.isArray(p.cutouts) || p.cutouts.length === 0 || p.cutouts.length > 12) errors.push('One to twelve cutouts are needed.');
  for (const [i, c] of (Array.isArray(p.cutouts) ? p.cutouts : []).entries()) {
    const tag = `Cutout ${i + 1}`;
    if (!fin(c?.x) || !fin(c?.y) || Math.abs(c.x) > 200 || Math.abs(c.y) > 200) errors.push(`${tag}: x and y must be numbers within ±200 mm.`);
    if (c?.shape === 'circle') { if (!pos(c.d) || c.d > 200) errors.push(`${tag}: diameter must be above 0 and at most 200 mm.`); }
    else if (c?.shape === 'dcircle') {
      if (!pos(c.d) || c.d > 200) errors.push(`${tag}: diameter must be above 0 and at most 200 mm.`);
      if (![1, 2].includes(c.flats)) errors.push(`${tag}: flats must be 1 or 2.`);
      const lo = c.flats === 2 ? 0 : c.d / 2;
      if (!pos(c.flat) || !(c.flat > lo) || !(c.flat < c.d)) errors.push(`${tag}: the width across the flat must be ${c.flats === 2 ? 'above 0' : 'above half the diameter'} and below the diameter.`);
      if (!fin(c.angle)) errors.push(`${tag}: flat angle must be a number.`);
    } else if (c?.shape === 'rect') {
      if (!pos(c.w) || !pos(c.h) || c.w > 300 || c.h > 300) errors.push(`${tag}: width and height must be above 0 and at most 300 mm.`);
      if (!fin(c.r) || c.r < 0 || c.r > Math.min(c.w, c.h) / 2) errors.push(`${tag}: corner radius must be between 0 and half the smaller side.`);
    } else errors.push(`${tag}: unknown shape.`);
  }
  if (!p.panel || !(p.panel.max === null || (fin(p.panel.max) && p.panel.max > 0)) || !(fin(p.panel.min ?? 0) && (p.panel.min ?? 0) >= 0)) errors.push('Panel thickness range is missing or invalid.');
  else if (p.panel.max !== null && (p.panel.min ?? 0) > p.panel.max) errors.push('Minimum panel thickness is above the maximum.');
  for (const side of ['front', 'back']) {
    const k = p.keepout?.[side];
    if (k === null || k === undefined) continue;
    if (k.shape === 'circle') { if (!pos(k.d) || k.d > 300) errors.push(`${side} keep-out: diameter must be above 0.`); }
    else if (k.shape === 'rect') { if (!pos(k.w) || !pos(k.h) || k.w > 300 || k.h > 300) errors.push(`${side} keep-out: width and height must be above 0.`); }
    else errors.push(`${side} keep-out: unknown shape.`);
    if ((k.x !== undefined && !fin(k.x)) || (k.y !== undefined && !fin(k.y))) errors.push(`${side} keep-out: offsets must be numbers.`);
  }
  return errors;
}

// Rotates an offset by a multiple of 90 degrees (counter-clockwise, front view).
function rotateOffset(x, y, rot) {
  switch (((rot % 360) + 360) % 360) {
    case 90: return [-y, x];
    case 180: return [-x, -y];
    case 270: return [y, -x];
    default: return [x, y];
  }
}

// World shape of one part shape at a placement. `grow` widens a cutout on
// every side (the hole allowance); keep-outs are used as given.
function placeShape(shape, item, grow = 0) {
  const rot = ROTATIONS.includes(item.rot) ? item.rot : 0;
  const [dx, dy] = rotateOffset(shape.x || 0, shape.y || 0, rot);
  const x = round3(item.x + dx), y = round3(item.y + dy);
  const quarter = rot === 90 || rot === 270;
  if (shape.shape === 'circle') return { shape: 'circle', x, y, d: round3(shape.d + 2 * grow) };
  if (shape.shape === 'dcircle') return { shape: 'dcircle', x, y, d: round3(shape.d + 2 * grow), flat: round3(shape.flat + 2 * grow), flats: shape.flats, angle: (((shape.angle || 0) + rot) % 360 + 360) % 360 };
  const w = quarter ? shape.h : shape.w, h = quarter ? shape.w : shape.h;
  return { shape: 'rect', x, y, w: round3(w + 2 * grow), h: round3(h + 2 * grow), r: round3(Math.min(((shape.r || 0) + grow), (Math.min(w, h) + 2 * grow) / 2)) };
}

// ---- outlines -------------------------------------------------------------------
// Circle segment count: a multiple of 4 so there are vertices on both axes
// (exact extents), about 0.25 mm per segment.
const circleSegments = r => 4 * Math.ceil(clamp(Math.ceil((2 * Math.PI * r) / 0.25), 32, 256) / 4);

function circlePoints(cx, cy, r) {
  const n = circleSegments(r), pts = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    // Exact values on the axes.
    const c = i * 4 % n === 0 ? [1, 0, -1, 0][(i * 4 / n) % 4] : Math.cos(a);
    const s = i * 4 % n === 0 ? [0, 1, 0, -1][(i * 4 / n) % 4] : Math.sin(a);
    pts.push([cx + r * c, cy + r * s]);
  }
  return pts;
}
// Keeps the part of a convex CCW polygon where dot(p - c, n) <= limit.
function clipHalf(points, cx, cy, nx, ny, limit) {
  const out = [];
  const val = ([x, y]) => (x - cx) * nx + (y - cy) * ny - limit;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const va = val(a), vb = val(b);
    if (va <= 1e-12) out.push(a);
    if ((va < -1e-12 && vb > 1e-12) || (va > 1e-12 && vb < -1e-12)) {
      const t = va / (va - vb);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}
const unitAt = deg => {
  const q = ((deg % 360) + 360) % 360;
  if (q === 0) return [1, 0];
  if (q === 90) return [0, 1];
  if (q === 180) return [-1, 0];
  if (q === 270) return [0, -1];
  return [Math.cos((q * Math.PI) / 180), Math.sin((q * Math.PI) / 180)];
};
function roundedRectPoints(x0, y0, x1, y1, r) {
  if (r <= 1e-9) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const n = Math.max(2, circleSegments(r) / 4);
  const pts = [];
  const corners = [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]];
  for (const [cx, cy, start] of corners) {
    for (let i = 0; i <= n; i++) {
      const [c, s] = i === 0 ? unitAt(start) : i === n ? unitAt(start + 90) : [Math.cos(((start + (90 * i) / n) * Math.PI) / 180), Math.sin(((start + (90 * i) / n) * Math.PI) / 180)];
      pts.push([cx + r * c, cy + r * s]);
    }
  }
  // Drop repeated points where straight edges have zero length.
  return pts.filter((p, i) => { const q = pts[(i + pts.length - 1) % pts.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9; });
}

// CCW outline of a world shape (circle, dcircle, rect).
function shapePolygon(s) {
  if (s.shape === 'circle') return circlePoints(s.x, s.y, s.d / 2);
  if (s.shape === 'rect') return roundedRectPoints(s.x - s.w / 2, s.y - s.h / 2, s.x + s.w / 2, s.y + s.h / 2, s.r || 0);
  if (s.shape === 'dcircle') {
    const r = s.d / 2;
    const [nx, ny] = unitAt(s.angle || 0);
    let pts = circlePoints(s.x, s.y, r);
    if (s.flats === 2) {
      pts = clipHalf(pts, s.x, s.y, nx, ny, s.flat / 2);
      pts = clipHalf(pts, s.x, s.y, -nx, -ny, s.flat / 2);
    } else pts = clipHalf(pts, s.x, s.y, nx, ny, s.flat - r);
    return pts;
  }
  throw new Error(`Unknown shape: ${s.shape}`);
}

function panelPolygon(panel) {
  return roundedRectPoints(0, 0, panel.w, panel.h, panel.shape === 'rect' ? 0 : panel.r);
}

// Axis-aligned box of a world shape (exact for the axis-aligned flats used here).
function shapeBox(s) {
  const pts = s.shape === 'rect' ? [[s.x - s.w / 2, s.y - s.h / 2], [s.x + s.w / 2, s.y + s.h / 2]] : shapePolygon(s);
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of pts) { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); }
  return b;
}

// ---- overlap tests (circle / rect; a D-hole counts as its full circle) ----------
const asSimple = s => (s.shape === 'dcircle' ? { shape: 'circle', x: s.x, y: s.y, d: s.d } : s);
function shapesOverlap(a0, b0, eps = EPS) {
  const a = asSimple(a0), b = asSimple(b0);
  if (a.shape === 'circle' && b.shape === 'circle') return Math.hypot(a.x - b.x, a.y - b.y) < a.d / 2 + b.d / 2 - eps;
  if (a.shape === 'rect' && b.shape === 'rect') return Math.abs(a.x - b.x) < (a.w + b.w) / 2 - eps && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - eps;
  const c = a.shape === 'circle' ? a : b, r = a.shape === 'circle' ? b : a;
  const qx = clamp(c.x, r.x - r.w / 2, r.x + r.w / 2), qy = clamp(c.y, r.y - r.h / 2, r.y + r.h / 2);
  return Math.hypot(c.x - qx, c.y - qy) < c.d / 2 - eps;
}

// Signed distance to the panel outline (negative inside).
function panelDistance(panel, x, y) {
  const r = panel.shape === 'rect' ? 0 : panel.r;
  const qx = Math.abs(x - panel.w / 2) - (panel.w / 2 - r), qy = Math.abs(y - panel.h / 2) - (panel.h / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
const outlinePoints = s => (s.shape === 'rect' && !(s.r > 0) ? [[s.x - s.w / 2, s.y - s.h / 2], [s.x + s.w / 2, s.y - s.h / 2], [s.x + s.w / 2, s.y + s.h / 2], [s.x - s.w / 2, s.y + s.h / 2]] : shapePolygon(s));
const maxPanelDistance = (panel, s) => Math.max(...outlinePoints(s).map(([x, y]) => panelDistance(panel, x, y)));

// ---- labels ---------------------------------------------------------------------
function sanitizeLabel(text) {
  return String(text ?? '').toUpperCase().split('').filter(ch => FONT_CHARS.includes(ch)).join('').replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX);
}
// Pixel rectangles of a label centred on x with its top at yTop.
function labelRects(text, x, yTop, size) {
  const t = sanitizeLabel(text);
  if (!t) return null;
  const g = labelPixels(t), px = size / g.height;
  const w = g.width * px, x0 = x - w / 2, y0 = yTop - size;
  return { text: t, px, box: { x0: round3(x0), y0: round3(y0), x1: round3(x0 + w), y1: round3(yTop) }, rects: g.rects.map(q => ({ x: x0 + q.x * px, y: y0 + q.y * px, w: q.w * px, h: q.h * px })) };
}

// ---- layout ---------------------------------------------------------------------
function mountHoles(panel) {
  const m = MOUNT_HOLES[panel.mount];
  if (!m) return [];
  const i = panel.inset;
  return [[i, i], [panel.w - i, i], [i, panel.h - i], [panel.w - i, panel.h - i]].map(([x, y], n) => ({
    uid: `mount-${n + 1}`, name: `${m.label} mounting hole`, mount: true,
    cutouts: [{ shape: 'circle', x, y, d: round3(m.d) }],
    front: { shape: 'circle', x, y, d: m.head }, back: { shape: 'circle', x, y, d: m.head }
  }));
}

function resolveItem(panel, item, part) {
  const placed = { x: num(item.x, panel.w / 2), y: num(item.y, panel.h / 2), rot: ROTATIONS.includes(item.rot) ? item.rot : 0 };
  const ko = side => (part.keepout?.[side] ? placeShape(part.keepout[side], placed, 0) : null);
  return {
    uid: item.uid, part: part.id, name: part.name, x: placed.x, y: placed.y, rot: placed.rot,
    cutouts: part.cutouts.map(c => placeShape(c, placed, panel.allowance)),
    nominal: part.cutouts.map(c => placeShape(c, placed, 0)),
    front: ko('front'), back: ko('back'), panelRange: part.panel, label: null
  };
}

// Resolves the placed items against the part library and checks the layout.
// items: [{uid, part, x, y, rot, label}]; parts: Map or object id -> part.
// Labels (Pro) sit centred below the part's front footprint.
function layoutPanel(panelInput, items, parts, { labels = false } = {}) {
  const { panel, notes } = normalizePanel(panelInput);
  const lookup = id => (parts instanceof Map ? parts.get(id) : parts[id]);
  const resolved = [];
  let missing = 0;
  for (const item of items) {
    const part = lookup(item.part);
    if (!part) { missing++; continue; }
    const entry = resolveItem(panel, item, part);
    if (labels && item.label) {
      const bottom = Math.min(...frontOf(entry).map(s => shapeBox(s).y0));
      entry.label = labelRects(item.label, entry.x, bottom - LABEL_GAP, panel.labelSize);
    }
    resolved.push(entry);
  }
  const mounts = mountHoles(panel);
  const warnings = checkLayout(panel, resolved, mounts);
  if (missing) notes.push(`${missing} placed part${missing > 1 ? 's are' : ' is'} not in the library and ${missing > 1 ? 'were' : 'was'} left out.`);
  return { panel, items: resolved, mounts, warnings, notes };
}

const frontOf = e => [...e.cutouts, ...(e.front ? [e.front] : [])];
const backOf = e => [...e.cutouts, ...(e.back ? [e.back] : [])];
const anyHit = (as, bs) => as.some(a => bs.some(b => shapesOverlap(a, b)));

function pairWarning(a, b) {
  if (a.mount && b.mount) return null;
  const front = anyHit(frontOf(a), frontOf(b)), back = anyHit(backOf(a), backOf(b));
  if (!front && !back) return null;
  return { kind: 'collision', uids: [a.uid, b.uid], text: `${a.name} and ${b.name} overlap ${front && back ? 'in front of and behind' : front ? 'in front of' : 'behind'} the panel.` };
}

function itemWarnings(panel, e, all = []) {
  const warnings = [];
  const close = Math.max(...e.cutouts.map(s => maxPanelDistance(panel, s)));
  if (close > -panel.margin + EPS) warnings.push({ kind: 'edge', uids: [e.uid], text: close > EPS ? `${e.name}: the cutout runs past the panel edge.` : `${e.name}: the cutout is ${round3(Math.max(0, -close))} mm from the edge (edge margin ${panel.margin} mm).` });
  else {
    if (e.front && maxPanelDistance(panel, e.front) > EPS) warnings.push({ kind: 'edge', uids: [e.uid], text: `${e.name}: the nut or bezel in front runs past the panel edge.` });
    if (e.back && maxPanelDistance(panel, e.back) > EPS) warnings.push({ kind: 'edge', uids: [e.uid], text: `${e.name}: the body behind the panel runs past the panel edge.` });
  }
  const range = e.panelRange || {};
  if (range.max !== null && range.max !== undefined && panel.t > range.max + 1e-9) warnings.push({ kind: 'thickness', uids: [e.uid], text: `${e.name}: panel ${panel.t} mm is thicker than its maximum of ${range.max} mm.` });
  if (range.min && panel.t < range.min - 1e-9) warnings.push({ kind: 'thickness', uids: [e.uid], text: `${e.name}: panel ${panel.t} mm is thinner than its minimum of ${range.min} mm.` });
  if (e.label) {
    const b = e.label.box;
    const box = { shape: 'rect', x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: b.x1 - b.x0, h: b.y1 - b.y0, r: 0 };
    if (maxPanelDistance(panel, box) > -0.5 + EPS) warnings.push({ kind: 'label', uids: [e.uid], text: `${e.name}: the label does not fit on the panel here.` });
    for (const other of all) if (other !== e && frontOf(other).some(s => shapesOverlap(s, box))) warnings.push({ kind: 'label', uids: [e.uid, other.uid], text: `${e.name}: the label runs into ${other.name}.` });
  }
  return warnings;
}

function checkLayout(panel, items, mounts = []) {
  const warnings = [];
  const all = [...items, ...mounts];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const w = pairWarning(all[i], all[j]);
    if (w) warnings.push(w);
  }
  for (const e of items) warnings.push(...itemWarnings(panel, e, all));
  return warnings;
}

// Free spot for a new part: scans from the top-left for a position where the
// new part has no collision or edge warning; falls back to the panel centre.
function findFreeSpot(panelInput, items, parts, partId, rot = 0) {
  const { panel } = normalizePanel(panelInput);
  const lookup = id => (parts instanceof Map ? parts.get(id) : parts[id]);
  const part = lookup(partId);
  const others = [...items.filter(i => lookup(i.part)).map(i => resolveItem(panel, i, lookup(i.part))), ...mountHoles(panel)];
  const step = Math.max(panel.grid || 0, 2.5);
  if (part) for (let y = panel.h - step; y > 0; y -= step) for (let x = step; x < panel.w; x += step) {
    const e = resolveItem(panel, { uid: '__probe', part: partId, x: snap(x, panel.grid), y: snap(y, panel.grid), rot }, part);
    if (itemWarnings(panel, e).some(w => w.kind === 'edge')) continue;
    if (others.some(o => pairWarning(e, o))) continue;
    return { x: e.x, y: e.y };
  }
  return { x: snap(panel.w / 2, panel.grid), y: snap(panel.h / 2, panel.grid) };
}


// ---- geometry.mjs
// PanelPlan geometry: the panel (and the label inlay) built with manifold-3d.
// `M` is an initialised manifold-3d module (setup() already called). Input is
// a layout from core.mjs layoutPanel(). The panel lies on z 0..t with the
// front face up (z = t), in the front-view coordinates of core.mjs.

const INLAY_DEPTH = 0.6;
const LABEL_FUSE = 0.02;
const FIT_MARGIN = 4;

function buildPanel(M, layout, { want = ['panel'], fitUid = null } = {}) {
  const { CrossSection } = M;
  const bag = [];
  const k = obj => { bag.push(obj); return obj; };
  const { panel } = layout;
  const holeShapes = [...layout.items.flatMap(e => e.cutouts), ...layout.mounts.flatMap(m => m.cutouts)];
  const holes = holeShapes.length ? k(new CrossSection(holeShapes.map(shapePolygon))) : null;
  const out = { dispose: () => { for (const o of bag) o.delete(); bag.length = 0; } };

  if (want.includes('panel') || want.includes('label')) {
    let section = k(new CrossSection([panelPolygon(panel)]));
    if (holes) section = k(section.subtract(holes));
    let solid = k(section.extrude(panel.t));
    const rects = layout.items.flatMap(e => (e.label ? e.label.rects : []));
    if (rects.length) {
      const depth = Math.min(INLAY_DEPTH, panel.t / 2);
      // Pixel squares grown by 0.02 mm so diagonal neighbours overlap instead
      // of touching at one corner (which welds into a non-manifold edge in an
      // STL), merged by the union and clipped to the panel face so the inlay
      // never fills a hole.
      const g = LABEL_FUSE;
      let text = k(new CrossSection(rects.map(r => [[r.x - g, r.y - g], [r.x + r.w + g, r.y - g], [r.x + r.w + g, r.y + r.h + g], [r.x - g, r.y + r.h + g]])));
      text = k(text.intersect(section));
      if (!text.isEmpty()) {
        const inlay = k(k(text.extrude(depth)).translate([0, 0, panel.t - depth]));
        solid = k(solid.subtract(inlay));
        out.label = inlay;
      }
    }
    out.panel = solid;
  }
  if (want.includes('fit')) {
    const entry = layout.items.find(e => e.uid === fitUid) || layout.items[0];
    if (!entry) throw new Error('Place a part first: the fit test is cut around one part.');
    const boxes = [...entry.cutouts, ...(entry.front ? [entry.front] : [])].map(shapeBox);
    const x0 = Math.min(...boxes.map(b => b.x0)) - FIT_MARGIN, y0 = Math.min(...boxes.map(b => b.y0)) - FIT_MARGIN;
    const x1 = Math.max(...boxes.map(b => b.x1)) + FIT_MARGIN, y1 = Math.max(...boxes.map(b => b.y1)) + FIT_MARGIN;
    let section = k(new CrossSection([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]));
    section = k(section.subtract(k(new CrossSection(entry.cutouts.map(shapePolygon)))));
    out.fit = k(section.extrude(layout.panel.t));
    out.fitName = entry.name;
  }
  return out;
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
// PanelPlan geometry worker. The build prepends the manifold-3d import, so
// this file only uses the bundled modules and `ManifoldModule`.
// Messages in:  {id, type: 'build', layout}
//               {id, type: 'export', layout, kind: 'stl'|'fit'|'3mf', fitUid, title}
// Messages out: {type: 'ready'} once, then {id, ok, ...} per request.
const panelManifold = ManifoldModule().then(m => { m.setup(); return m; });
panelManifold.then(() => self.postMessage({ type: 'ready' }), error => self.postMessage({ type: 'fatal', error: String(error?.message || error) }));

self.onmessage = async ({ data }) => {
  const { id } = data;
  let built = null;
  try {
    const M = await panelManifold;
    const t0 = performance.now();
    if (data.type === 'build') {
      built = buildPanel(M, data.layout, { want: ['panel'] });
      const b = built.panel.boundingBox();
      self.postMessage({ id, ok: true, tris: built.panel.numTri(), genus: built.panel.genus(), status: built.panel.status(), size: [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]], ms: Math.round(performance.now() - t0) });
    } else if (data.type === 'export') {
      let bytes;
      if (data.kind === 'fit') {
        built = buildPanel(M, data.layout, { want: ['fit'], fitUid: data.fitUid });
        bytes = stlBinary(meshOf(built.fit), 'fit test', 'PanelPlan');
      } else if (data.kind === '3mf') {
        built = buildPanel(M, data.layout, { want: ['panel', 'label'] });
        if (!built.label) throw new Error('Add a label to at least one part first.');
        bytes = threeMF([{ name: 'panel', mesh: meshOf(built.panel), color: '#E8E4DA' }, { name: 'labels', mesh: meshOf(built.label), color: '#2A241F' }], { title: data.title || 'PanelPlan', app: 'PanelPlan' });
      } else if (data.kind === 'stl') {
        built = buildPanel(M, data.layout, { want: ['panel'] });
        bytes = stlBinary(meshOf(built.panel), 'panel', 'PanelPlan');
      } else throw new Error(`Unknown export: ${data.kind}`);
      self.postMessage({ id, ok: true, bytes }, [bytes.buffer]);
    } else throw new Error(`Unknown request: ${data.type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error?.message || error) });
  } finally { built?.dispose(); }
};
