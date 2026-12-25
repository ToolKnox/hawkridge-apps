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
// PanelPlan geometry: the panel (and the label inlay) built with manifold-3d.
// `M` is an initialised manifold-3d module (setup() already called). Input is
// a layout from core.mjs layoutPanel(). The panel lies on z 0..t with the
// front face up (z = t), in the front-view coordinates of core.mjs.

const INLAY_DEPTH = 0.6;
const LABEL_FUSE = 0.02;
const FIT_MARGIN = 4;

// The exact circles a shape's round sides are faceted from (same segment counts as core.mjs), for the STEP export.
const cornerCircles = (x0, y0, x1, y1, r) => (r > 1e-9 ? [[x1 - r, y0 + r], [x1 - r, y1 - r], [x0 + r, y1 - r], [x0 + r, y0 + r]].map(c => ({ k: 2, c, r, n: 4 * Math.max(2, circleSegments(r) / 4) })) : []);
function shapeCircles(s) {
  if (s.shape === 'circle' || s.shape === 'dcircle') return [{ k: 2, c: [s.x, s.y], r: s.d / 2, n: circleSegments(s.d / 2) }];
  if (s.shape === 'rect') return cornerCircles(s.x - s.w / 2, s.y - s.h / 2, s.x + s.w / 2, s.y + s.h / 2, s.r || 0);
  return [];
}

// `exact` (a tracker from apps/shared/brep.mjs) marks the panel for the exact STEP export and leaves the label
// inlay out (STEP has no labels; the STL and 3MF keep them). Without it nothing changes.
function buildPanel(M, layout, { want = ['panel'], fitUid = null, exact = null } = {}) {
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
    if (exact) {
      const r = panel.shape === 'rect' ? 0 : panel.r;
      solid = k(exact.track(solid, [...cornerCircles(0, 0, panel.w, panel.h, r), ...holeShapes.flatMap(shapeCircles)]));
    }
    const rects = exact ? [] : layout.items.flatMap(e => (e.label ? e.label.rects : []));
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

// Exact STEP (apps/shared/brep.mjs) of the panel, front face up as in the STL. Label inlays are left out of the
// STEP; `labelsLeftOut` says when that happened. Throws the brep module's "unsupported" error when a face or edge
// cannot be written exactly (for example a D-hole flat at an angle that is not a multiple of 90 degrees).
function stepPanel(M, layout, { date = new Date() } = {}) {
  const tracker = brepTracker();
  const built = buildPanel(M, layout, { want: ['panel'], exact: tracker });
  try {
    const { text, stats } = brepStep(built.panel, tracker, { name: 'panelplan-panel', app: 'PanelPlan (Hawkridge apps)', date });
    return { text, stats, volume: built.panel.volume(), labelsLeftOut: layout.items.some(e => e.label) };
  } finally { built.dispose(); }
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
//               {id, type: 'export', layout, kind: 'stl'|'fit'|'3mf'|'step', fitUid, title}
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
      } else if (data.kind === 'step') {
        // Exact STEP of the panel (apps/shared/brep.mjs); never a faceted fallback.
        let out;
        try { out = stepPanel(M, data.layout); } catch (error) {
          if (!isBrepUnsupported(error)) throw error;
          throw new Error(`STEP could not be written with exact faces for this panel (${error.message}) The STL download is complete.`);
        }
        bytes = new TextEncoder().encode(out.text);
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
