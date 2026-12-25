import ManifoldModule from './manifold.js';
// ---- ttf.mjs
// NameRun TrueType reader (Hawkridge's own code, no library).
// Reads the tables a name tag needs from a static TrueType font (glyf outlines):
//   head, maxp, hhea, hmtx, cmap (formats 4 and 12), loca, glyf (simple and composite
//   glyphs), OS/2 (cap height), name (family and style), kern (format 0) and the
//   pair-kerning lookups of GPOS (PairPos formats 1 and 2, also behind Extension lookups).
// Anything else in the file (hinting, GSUB ligatures, variations, colour) is ignored.
// Left-to-right Latin text only: no shaping, no bidi, no ligatures.

class FontError extends Error {}

const tag4 = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
const f2dot14 = (v, o) => v.getInt16(o) / 16384;
const MAX_COMPOSITE_DEPTH = 8;

function parseFont(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < 12) throw new FontError('This file is too short to be a font.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sfnt = v.getUint32(0);
  if (sfnt === 0x4f54544f) throw new FontError('This font has PostScript (CFF) outlines. NameRun reads TrueType outlines only (.ttf).');
  if (sfnt === 0x74746366) throw new FontError('This is a font collection (.ttc). Open a single .ttf file.');
  if (sfnt === 0x774f4646 || sfnt === 0x774f4632) throw new FontError('This is a web font (WOFF). Open the .ttf file.');
  if (sfnt !== 0x00010000 && sfnt !== 0x74727565) throw new FontError('This is not a TrueType font file.');
  const numTables = v.getUint16(4);
  const tables = {};
  for (let i = 0; i < numTables; i++) {
    const r = 12 + i * 16;
    if (r + 16 > bytes.byteLength) throw new FontError('The font table directory is cut short.');
    const tag = tag4(v, r), offset = v.getUint32(r + 8), length = v.getUint32(r + 12);
    if (offset + length > bytes.byteLength) throw new FontError(`The font table ${tag} runs past the end of the file.`);
    tables[tag] = { offset, length };
  }
  for (const need of ['head', 'maxp', 'hhea', 'hmtx', 'cmap']) if (!tables[need]) throw new FontError(`The font has no ${need} table.`);
  if (!tables.glyf || !tables.loca) throw new FontError('This font has no TrueType outlines (glyf table). NameRun reads TrueType outlines only.');
  if (tables.fvar) throw new FontError('This is a variable font. Open a static .ttf (one weight).');

  const head = tables.head.offset;
  const unitsPerEm = v.getUint16(head + 18);
  if (unitsPerEm < 16 || unitsPerEm > 16384) throw new FontError('The font has an invalid units-per-em value.');
  const indexToLocFormat = v.getInt16(head + 50);
  const numGlyphs = v.getUint16(tables.maxp.offset + 4);
  const hhea = tables.hhea.offset;
  const ascender = v.getInt16(hhea + 4), descender = v.getInt16(hhea + 6);
  const numberOfHMetrics = v.getUint16(hhea + 34);
  if (numberOfHMetrics < 1 || numberOfHMetrics > numGlyphs) throw new FontError('The font has an invalid hhea table.');

  // ---- hmtx ----
  const hmtx = tables.hmtx.offset;
  const advance = gid => {
    if (gid < 0 || gid >= numGlyphs) return 0;
    return v.getUint16(hmtx + 4 * Math.min(gid, numberOfHMetrics - 1));
  };

  // ---- loca / glyf ----
  const loca = tables.loca.offset, glyf = tables.glyf.offset;
  const glyphRange = gid => {
    if (gid < 0 || gid >= numGlyphs) return null;
    const a = indexToLocFormat === 0 ? v.getUint16(loca + gid * 2) * 2 : v.getUint32(loca + gid * 4);
    const b = indexToLocFormat === 0 ? v.getUint16(loca + gid * 2 + 2) * 2 : v.getUint32(loca + gid * 4 + 4);
    if (b < a || glyf + b > bytes.byteLength) throw new FontError(`Glyph ${gid} has an invalid location.`);
    return [glyf + a, glyf + b];
  };

  function simpleGlyph(o, nContours) {
    const ends = [];
    for (let i = 0; i < nContours; i++) ends.push(v.getUint16(o + 10 + i * 2));
    const nPoints = nContours ? ends[nContours - 1] + 1 : 0;
    let p = o + 10 + nContours * 2;
    p += 2 + v.getUint16(p); // instructions
    const flags = new Uint8Array(nPoints);
    for (let i = 0; i < nPoints;) {
      const f = v.getUint8(p++);
      flags[i++] = f;
      if (f & 8) { let rep = v.getUint8(p++); while (rep-- > 0 && i < nPoints) flags[i++] = f; }
    }
    const xs = new Int32Array(nPoints), ys = new Int32Array(nPoints);
    let x = 0;
    for (let i = 0; i < nPoints; i++) {
      const f = flags[i];
      if (f & 2) { const d = v.getUint8(p++); x += f & 16 ? d : -d; } else if (!(f & 16)) { x += v.getInt16(p); p += 2; }
      xs[i] = x;
    }
    let y = 0;
    for (let i = 0; i < nPoints; i++) {
      const f = flags[i];
      if (f & 4) { const d = v.getUint8(p++); y += f & 32 ? d : -d; } else if (!(f & 32)) { y += v.getInt16(p); p += 2; }
      ys[i] = y;
    }
    const contours = [];
    let start = 0;
    for (const end of ends) {
      const c = [];
      for (let i = start; i <= end; i++) c.push({ x: xs[i], y: ys[i], on: (flags[i] & 1) === 1 });
      contours.push(c);
      start = end + 1;
    }
    return contours;
  }

  // Composite glyph: components placed by offset (or matched points), optionally scaled.
  function compositeGlyph(o, depth) {
    const contours = [];
    let p = o + 10, more = true;
    while (more) {
      const flags = v.getUint16(p), child = v.getUint16(p + 2);
      p += 4;
      let a1, a2;
      if (flags & 0x0001) { a1 = flags & 0x0002 ? v.getInt16(p) : v.getUint16(p); a2 = flags & 0x0002 ? v.getInt16(p + 2) : v.getUint16(p + 2); p += 4; }
      else { a1 = flags & 0x0002 ? v.getInt8(p) : v.getUint8(p); a2 = flags & 0x0002 ? v.getInt8(p + 1) : v.getUint8(p + 1); p += 2; }
      let xx = 1, xy = 0, yx = 0, yy = 1;
      if (flags & 0x0008) { xx = yy = f2dot14(v, p); p += 2; }
      else if (flags & 0x0040) { xx = f2dot14(v, p); yy = f2dot14(v, p + 2); p += 4; }
      else if (flags & 0x0080) { xx = f2dot14(v, p); yx = f2dot14(v, p + 2); xy = f2dot14(v, p + 4); yy = f2dot14(v, p + 6); p += 8; }
      const parts = outline(child, depth + 1);
      const moved = parts.map(c => c.map(q => ({ x: xx * q.x + xy * q.y, y: yx * q.x + yy * q.y, on: q.on })));
      let dx, dy;
      if (flags & 0x0002) {
        dx = a1; dy = a2;
        if (flags & 0x0800) { const sx = Math.hypot(xx, yx), sy = Math.hypot(xy, yy); dx *= sx; dy *= sy; }
      } else {
        // Point matching: point a1 of the glyph so far meets point a2 of this component.
        const so = contours.flat(), sc = moved.flat();
        if (!so[a1] || !sc[a2]) throw new FontError('A composite glyph matches a point that does not exist.');
        dx = so[a1].x - sc[a2].x; dy = so[a1].y - sc[a2].y;
      }
      for (const c of moved) contours.push(c.map(q => ({ x: q.x + dx, y: q.y + dy, on: q.on })));
      more = (flags & 0x0020) !== 0;
    }
    return contours;
  }

  const outlineCache = new Map();
  function outline(gid, depth = 0) {
    if (depth > MAX_COMPOSITE_DEPTH) throw new FontError('A composite glyph nests too deeply.');
    if (depth === 0 && outlineCache.has(gid)) return outlineCache.get(gid);
    const range = glyphRange(gid);
    let contours = [];
    if (range && range[1] > range[0]) {
      const n = v.getInt16(range[0]);
      contours = n >= 0 ? simpleGlyph(range[0], n) : compositeGlyph(range[0], depth);
    }
    if (depth === 0) outlineCache.set(gid, contours);
    return contours;
  }

  // ---- cmap ----
  const cmap = tables.cmap.offset;
  const subtables = [];
  for (let i = 0, n = v.getUint16(cmap + 2); i < n; i++) {
    const r = cmap + 4 + i * 8;
    subtables.push({ platform: v.getUint16(r), encoding: v.getUint16(r + 2), offset: cmap + v.getUint32(r + 4) });
  }
  const pick = (pf, en, fmt) => subtables.find(s => s.platform === pf && (en === null || s.encoding === en) && v.getUint16(s.offset) === fmt);
  const sub = pick(3, 10, 12) || pick(0, null, 12) || pick(3, 1, 4) || pick(0, null, 4) || pick(3, 0, 4);
  if (!sub) throw new FontError('The font has no Unicode character map.');
  let glyphIndex;
  if (v.getUint16(sub.offset) === 4) {
    const o = sub.offset, segX2 = v.getUint16(o + 6);
    const ends = o + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
    glyphIndex = cp => {
      if (cp > 0xffff) return 0;
      for (let s = 0; s < segX2; s += 2) {
        if (cp > v.getUint16(ends + s)) continue;
        const start = v.getUint16(starts + s);
        if (cp < start) return 0;
        const delta = v.getInt16(deltas + s), ro = v.getUint16(ranges + s);
        if (ro === 0) return (cp + delta) & 0xffff;
        const g = v.getUint16(ranges + s + ro + (cp - start) * 2);
        return g === 0 ? 0 : (g + delta) & 0xffff;
      }
      return 0;
    };
  } else {
    const o = sub.offset, n = v.getUint32(o + 12);
    glyphIndex = cp => {
      let lo = 0, hi = n - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, r = o + 16 + mid * 12;
        const a = v.getUint32(r), b = v.getUint32(r + 4);
        if (cp < a) hi = mid - 1; else if (cp > b) lo = mid + 1; else return v.getUint32(r + 8) + (cp - a);
      }
      return 0;
    };
  }
  const cmapCache = new Map();
  const gidOf = cp => { if (!cmapCache.has(cp)) { const g = glyphIndex(cp); cmapCache.set(cp, g < numGlyphs ? g : 0); } return cmapCache.get(cp); };

  // ---- kern (format 0, horizontal) ----
  const kernPairs = new Map();
  if (tables.kern && v.getUint16(tables.kern.offset) === 0) {
    let o = tables.kern.offset + 4;
    for (let t = 0, n = v.getUint16(tables.kern.offset + 2); t < n; t++) {
      const length = v.getUint16(o + 2), coverage = v.getUint16(o + 4);
      if ((coverage >> 8) === 0 && (coverage & 1) === 1 && (coverage & 4) === 0) {
        const nPairs = v.getUint16(o + 6);
        for (let i = 0; i < nPairs; i++) { const r = o + 14 + i * 6; const key = v.getUint16(r) * 65536 + v.getUint16(r + 2); kernPairs.set(key, (kernPairs.get(key) || 0) + v.getInt16(r + 4)); }
      }
      o += length;
    }
  }

  // ---- GPOS pair kerning ----
  const pairSubtables = [];
  if (tables.GPOS) {
    const g = tables.GPOS.offset;
    const featureList = g + v.getUint16(g + 6), lookupList = g + v.getUint16(g + 8);
    const lookups = new Set();
    for (let i = 0, n = v.getUint16(featureList); i < n; i++) {
      const r = featureList + 2 + i * 6;
      if (tag4(v, r) !== 'kern') continue;
      const f = featureList + v.getUint16(r + 4);
      for (let j = 0, m = v.getUint16(f + 2); j < m; j++) lookups.add(v.getUint16(f + 4 + j * 2));
    }
    for (const li of [...lookups].sort((a, b) => a - b)) {
      const L = lookupList + v.getUint16(lookupList + 2 + li * 2);
      const type = v.getUint16(L), count = v.getUint16(L + 4);
      const list = [];
      for (let s = 0; s < count; s++) {
        let st = L + v.getUint16(L + 6 + s * 2), t = type;
        if (t === 9) { t = v.getUint16(st + 2); st += v.getUint32(st + 4); }
        if (t === 2) list.push(st);
      }
      if (list.length) pairSubtables.push(list);
    }
  }
  const valueSize = fmt => { let n = 0; for (let b = 0; b < 8; b++) if (fmt & (1 << b)) n++; return n * 2; };
  const xAdvanceIn = (o, fmt) => { if (!(fmt & 4)) return 0; let off = 0; if (fmt & 1) off += 2; if (fmt & 2) off += 2; return v.getInt16(o + off); };
  function coverageIndex(o, gid) {
    const fmt = v.getUint16(o);
    if (fmt === 1) {
      let lo = 0, hi = v.getUint16(o + 2) - 1;
      while (lo <= hi) { const mid = (lo + hi) >> 1, g = v.getUint16(o + 4 + mid * 2); if (g < gid) lo = mid + 1; else if (g > gid) hi = mid - 1; else return mid; }
      return -1;
    }
    if (fmt === 2) {
      let lo = 0, hi = v.getUint16(o + 2) - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, r = o + 4 + mid * 6;
        if (gid < v.getUint16(r)) hi = mid - 1; else if (gid > v.getUint16(r + 2)) lo = mid + 1; else return v.getUint16(r + 4) + gid - v.getUint16(r);
      }
    }
    return -1;
  }
  function classOf(o, gid) {
    const fmt = v.getUint16(o);
    if (fmt === 1) { const start = v.getUint16(o + 2), n = v.getUint16(o + 4); return gid >= start && gid < start + n ? v.getUint16(o + 6 + (gid - start) * 2) : 0; }
    if (fmt === 2) {
      let lo = 0, hi = v.getUint16(o + 2) - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, r = o + 4 + mid * 6;
        if (gid < v.getUint16(r)) hi = mid - 1; else if (gid > v.getUint16(r + 2)) lo = mid + 1; else return v.getUint16(r + 4);
      }
    }
    return 0;
  }
  // First subtable of a lookup that covers the pair decides; lookups add up.
  function pairInSubtable(st, left, right) {
    const fmt = v.getUint16(st), cov = coverageIndex(st + v.getUint16(st + 2), left);
    if (cov < 0) return null;
    const vf1 = v.getUint16(st + 4), vf2 = v.getUint16(st + 6), s1 = valueSize(vf1), s2 = valueSize(vf2);
    if (fmt === 1) {
      const ps = st + v.getUint16(st + 10 + cov * 2), n = v.getUint16(ps), rec = 2 + s1 + s2;
      let lo = 0, hi = n - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, r = ps + 2 + mid * rec, g = v.getUint16(r);
        if (g < right) lo = mid + 1; else if (g > right) hi = mid - 1; else return xAdvanceIn(r + 2, vf1);
      }
      return null;
    }
    if (fmt === 2) {
      const c1 = classOf(st + v.getUint16(st + 8), left), c2 = classOf(st + v.getUint16(st + 10), right);
      const n1 = v.getUint16(st + 12), n2 = v.getUint16(st + 14);
      if (c1 >= n1 || c2 >= n2) return null;
      return xAdvanceIn(st + 16 + (c1 * n2 + c2) * (s1 + s2), vf1);
    }
    return null;
  }
  const kernCache = new Map();
  function kern(left, right) {
    const key = left * 65536 + right;
    if (kernCache.has(key)) return kernCache.get(key);
    let k = kernPairs.get(key) || 0;
    for (const list of pairSubtables) for (const st of list) { const x = pairInSubtable(st, left, right); if (x !== null) { k += x; break; } }
    kernCache.set(key, k);
    return k;
  }

  // ---- name, OS/2 ----
  function nameString(id) {
    if (!tables.name) return '';
    const o = tables.name.offset, n = v.getUint16(o + 2), strings = o + v.getUint16(o + 4);
    let best = '';
    for (let i = 0; i < n; i++) {
      const r = o + 6 + i * 12;
      const pf = v.getUint16(r), en = v.getUint16(r + 2), lang = v.getUint16(r + 4), nid = v.getUint16(r + 6), len = v.getUint16(r + 8), off = v.getUint16(r + 10);
      if (nid !== id) continue;
      const s = strings + off;
      if (s + len > bytes.byteLength) continue;
      if (pf === 3 && (en === 1 || en === 10) && (lang === 0x409 || !best)) {
        let t = ''; for (let j = 0; j + 1 < len; j += 2) t += String.fromCharCode(v.getUint16(s + j));
        best = t; if (lang === 0x409) return t;
      } else if (pf === 1 && en === 0 && !best) {
        let t = ''; for (let j = 0; j < len; j++) t += String.fromCharCode(v.getUint8(s + j));
        best = t;
      }
    }
    return best;
  }
  let capHeight = 0, xHeight = 0;
  if (tables['OS/2'] && v.getUint16(tables['OS/2'].offset) >= 2 && tables['OS/2'].length >= 90) {
    xHeight = v.getInt16(tables['OS/2'].offset + 86);
    capHeight = v.getInt16(tables['OS/2'].offset + 88);
  }
  const yMaxOf = cp => { const c = outline(gidOf(cp)); let m = 0; for (const k of c) for (const q of k) m = Math.max(m, q.y); return m; };
  if (!(capHeight > 0)) capHeight = yMaxOf(0x48) || Math.round(unitsPerEm * 0.7);
  if (!(xHeight > 0)) xHeight = yMaxOf(0x78) || Math.round(capHeight * 0.7);

  return Object.freeze({
    unitsPerEm, numGlyphs, ascender, descender, capHeight, xHeight,
    family: nameString(1) || nameString(16), style: nameString(2) || nameString(17),
    tables: Object.keys(tables).sort(),
    glyphIndex: gidOf,
    hasChar: cp => gidOf(cp) !== 0,
    advance,
    outline: gid => outline(gid),
    kern,
    hasPairKerning: kernPairs.size > 0 || pairSubtables.length > 0
  });
}

// TrueType quadratic contours -> closed polylines. `scale` turns font units into mm, `tol`
// is the largest allowed distance (mm) between a curve and its chords.
function flattenContour(points, { scale = 1, dx = 0, dy = 0, tol = 0.01 } = {}) {
  const n = points.length;
  if (n < 2) return [];
  // Start at an on-curve point (or at the midpoint between two off-curve points).
  let startIdx = points.findIndex(p => p.on), start;
  if (startIdx < 0) { start = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 }; startIdx = 0; }
  else { start = points[startIdx]; startIdx += 1; }
  const out = [[start.x * scale + dx, start.y * scale + dy]];
  let cur = start, ctrl = null;
  const emitQuad = (p0, c, p2) => {
    const ex = (p0.x - 2 * c.x + p2.x) * scale, ey = (p0.y - 2 * c.y + p2.y) * scale;
    const segs = Math.min(64, Math.max(1, Math.ceil(Math.sqrt(Math.hypot(ex, ey) / (4 * tol)))));
    for (let s = 1; s <= segs; s++) {
      const t = s / segs, u = 1 - t;
      out.push([(u * u * p0.x + 2 * u * t * c.x + t * t * p2.x) * scale + dx, (u * u * p0.y + 2 * u * t * c.y + t * t * p2.y) * scale + dy]);
    }
  };
  for (let k = 0; k < n; k++) {
    const p = points[(startIdx + k) % n];
    if (p.on) {
      if (ctrl) { emitQuad(cur, ctrl, p); ctrl = null; } else out.push([p.x * scale + dx, p.y * scale + dy]);
      cur = p;
    } else if (ctrl) {
      const mid = { x: (ctrl.x + p.x) / 2, y: (ctrl.y + p.y) / 2 };
      emitQuad(cur, ctrl, mid);
      cur = mid; ctrl = p;
    } else ctrl = p;
  }
  if (ctrl) emitQuad(cur, ctrl, start);
  // Closed polyline: drop the repeated start point and consecutive duplicates.
  const clean = [];
  for (const q of out) { const last = clean[clean.length - 1]; if (!last || Math.abs(last[0] - q[0]) > 1e-9 || Math.abs(last[1] - q[1]) > 1e-9) clean.push(q); }
  const f = clean[0], l = clean[clean.length - 1];
  if (clean.length > 1 && Math.abs(f[0] - l[0]) < 1e-9 && Math.abs(f[1] - l[1]) < 1e-9) clean.pop();
  return clean.length >= 3 ? clean : [];
}

// ---- text.mjs
// Shared text code for the apps that cut text into parts (NameRun, TagSlot): the typefaces served
// with the site, name cleaning, text layout from a parsed TrueType font, the thinnest stroke and gap
// check, and shelf packing of parts onto plates. Moved here from NameRun unchanged (batch 4), so
// NameRun's output is the same byte for byte. Units: mm. Text runs left to right along +x with the
// baseline at y = 0. The stroke check takes an initialised manifold-3d module; everything else is
// plain functions.

// The typefaces shipped with the site (vendor/fonts/, unmodified, SIL Open Font License 1.1).
const TYPEFACES = Object.freeze([
  { key: 'sans', role: 'Sans', name: 'Open Sans Bold', file: 'OpenSans-Bold.ttf', licenceFile: 'OFL-OpenSans.txt', source: 'github.com/googlefonts/opensans', copyright: 'Copyright 2020 The Open Sans Project Authors', rfn: '' },
  { key: 'rounded', role: 'Rounded', name: 'Quicksand Bold', file: 'Quicksand-Bold.ttf', licenceFile: 'OFL-Quicksand.txt', source: 'github.com/andrew-paglinawan/QuicksandFamily', copyright: 'Copyright 2011 The Quicksand Project Authors', rfn: 'Quicksand' },
  { key: 'serif', role: 'Serif', name: 'Merriweather Bold', file: 'Merriweather-Bold.ttf', licenceFile: 'OFL-Merriweather.txt', source: 'github.com/SorkinType/Merriweather', copyright: 'Copyright 2016 The Merriweather Project Authors', rfn: 'Merriweather' },
  { key: 'script', role: 'Script', name: 'Pacifico', file: 'Pacifico-Regular.ttf', licenceFile: 'OFL-Pacifico.txt', source: 'github.com/googlefonts/Pacifico', copyright: 'Copyright 2018 The Pacifico Project Authors', rfn: '' }
]);
const LICENCE_NAME = 'SIL Open Font License 1.1';
// The four typeface files and their licence texts, served from each app folder that uses them.
const TYPEFACE_ASSETS = Object.freeze(TYPEFACES.flatMap(t => [t.file, t.licenceFile]));

// One name as typed: Unicode NFC, no control characters, single spaces, trimmed.
function cleanName(raw) {
  return String(raw ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}

// Characters of `name` the font has no glyph for (spaces need none).
function missingChars(font, name) {
  const out = [];
  for (const ch of name) if (ch !== ' ' && !font.hasChar(ch.codePointAt(0)) && !out.includes(ch)) out.push(ch);
  return out;
}

// Lays a name out: glyph positions (kerning from the font plus the extra spacing) and each
// glyph's outline as closed polylines in mm. Throws if a character is missing.
// `style`: {size (capital height, mm), spacing (extra mm between letters)}.
function layoutText(font, name, style, { tol = 0.01 } = {}) {
  const n = cleanName(name);
  const scale = style.size / font.capHeight;
  const glyphs = [];
  let pen = 0, prev = -1;
  const ink = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const ch of n) {
    const cp = ch.codePointAt(0);
    const gid = font.glyphIndex(cp);
    if (gid === 0 && ch !== ' ') throw new Error(`The typeface has no "${ch}".`);
    if (prev >= 0) pen += font.kern(prev, gid) * scale + style.spacing;
    const contours = ch === ' ' ? [] : font.outline(gid).map(c => flattenContour(c, { scale, dx: pen, dy: 0, tol })).filter(c => c.length >= 3);
    for (const c of contours) for (const [x, y] of c) { if (x < ink.x0) ink.x0 = x; if (x > ink.x1) ink.x1 = x; if (y < ink.y0) ink.y0 = y; if (y > ink.y1) ink.y1 = y; }
    glyphs.push({ ch, gid, x: pen, advance: font.advance(gid) * scale, contours });
    pen += font.advance(gid) * scale;
    prev = gid;
  }
  if (!Number.isFinite(ink.x0)) throw new Error('The name has no visible letters.');
  return { name: n, scale, glyphs, ink, contours: glyphs.flatMap(g => g.contours), capHeight: style.size, width: pen };
}

// Shelf packing in list order: parts left to right, rows front to back, a new plate when the bed
// is full. `items`: [{w, h}] in mm. A part larger than the bed (either way) is not placed.
function packPlates(items, { bedW, bedD, gap }) {
  const plates = [];
  const placed = new Array(items.length).fill(null);
  let plate = null, x = 0, y = 0, rowH = 0;
  const newPlate = () => { plate = { index: plates.length, items: [] }; plates.push(plate); x = 0; y = 0; rowH = 0; };
  items.forEach((it, i) => {
    if (it.w > bedW + 1e-9 || it.h > bedD + 1e-9) return;
    if (!plate) newPlate();
    if (x > 0 && x + it.w > bedW + 1e-9) { x = 0; y += rowH + gap; rowH = 0; }
    if (y + it.h > bedD + 1e-9) newPlate();
    const at = { plate: plate.index, x, y };
    plate.items.push(i);
    placed[i] = at;
    x += it.w + gap;
    rowH = Math.max(rowH, it.h);
  });
  return { plates, placed };
}

// ---- thinnest stroke and gap (manifold-3d CrossSection) ---------------------------------------
const TEXT_EPS = 1e-3;
const ringArea = poly => { let a = 0; for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length]; a += x0 * y1 - x1 * y0; } return a / 2; };
function holeCount(section) { return section.toPolygons().filter(p => ringArea(p) < 0).length; }
function sectionParts(section) { if (section.isEmpty()) return []; return section.decompose(); }

// Which letters a 2D piece belongs to (by the glyph boxes it overlaps), for messages.
function charsAt(layout, b) {
  const out = [];
  for (const g of layout.glyphs) {
    if (!g.contours.length) continue;
    let gx0 = Infinity, gx1 = -Infinity;
    for (const c of g.contours) for (const [x] of c) { gx0 = Math.min(gx0, x); gx1 = Math.max(gx1, x); }
    if (gx1 >= b.min[0] - TEXT_EPS && gx0 <= b.max[0] + TEXT_EPS && !out.includes(g.ch)) out.push(g.ch);
  }
  return out;
}

// Thinnest stroke and gap check. A stroke thinner than `min` breaks its letter apart (or makes
// a piece vanish, or opens a closed counter) when the letters shrink by half of `min`; a gap
// narrower than `min` closes (two pieces merge or a counter fills) when they grow by half of it.
// A stroke or gap of exactly `min` passes.
function strokeCheck(M, letters, layout, min) {
  const r = min / 2 - TEXT_EPS;
  const thin = [], narrow = [];
  const comps = sectionParts(letters);
  for (const c of comps) {
    const e = c.offset(-r, 'Round', 2, 32);
    const pieces = sectionParts(e);
    if (pieces.length !== 1 || holeCount(e) !== holeCount(c)) for (const ch of charsAt(layout, c.bounds())) if (!thin.includes(ch)) thin.push(ch);
    for (const p of pieces) p.delete();
    e.delete();
  }
  const grown = letters.offset(r, 'Round', 2, 32);
  const g = sectionParts(grown);
  if (g.length < comps.length || holeCount(grown) < holeCount(letters)) {
    for (const gp of g) {
      const inside = comps.filter(c => { const b = c.bounds(), q = gp.bounds(); return b.min[0] >= q.min[0] - TEXT_EPS && b.max[0] <= q.max[0] + TEXT_EPS && b.min[1] >= q.min[1] - TEXT_EPS && b.max[1] <= q.max[1] + TEXT_EPS; });
      const holesIn = inside.reduce((s, c) => s + holeCount(c), 0);
      if (inside.length > 1 || holeCount(gp) < holesIn) {
        const chars = [...new Set(inside.flatMap(c => charsAt(layout, c.bounds())))];
        narrow.push(chars.join(''));
      }
    }
  }
  for (const gp of g) gp.delete();
  grown.delete();
  for (const c of comps) c.delete();
  return { thin, narrow };
}

// ---- core.mjs
// CutterRun core: settings, the built-in shapes, the design model and the small helpers shared by the page,
// the worker and the tests (plain functions, no geometry engine). Units: mm, y up.
//
// A design is what the user draws with: {kind, name, items: [{contours, rule}], spine?} where each contour is a
// closed polyline [[x, y], ...] in any unit and rule is 'nonzero' or 'evenodd'. Text designs are laid out in the
// worker from the typeface; SVG files are read by svg.mjs, pictures traced by trace.mjs. The design is scaled so
// the cookie (the cutter's inner outline) has the set size on its longest side.
//
// Print figures (data/cutterrun/allowances.json, each with its page):
//   one perimeter of a 0.4 mm nozzle = 0.45 mm (Prusa KB, thin walls): the thinnest edge, bridge and stamp line;
//   movable parts start at 0.3 mm (Prusa KB, tolerances): the stamp clearance in the cutter, each side;
//   press fit 0.1-0.15 mm per side on FDM (Makelab design guidelines): the handle peg in its socket.
const CR_VERSION = '1.0.0';
const CR_APP = 'CutterRun';

const PERIMETER = 0.45;        // Prusa KB: one perimeter of a 0.4 mm nozzle
const MOVING_FIT = 0.3;        // Prusa KB: movable parts, at least 0.3 mm
const PRESS_FIT = 0.1;         // Makelab: press fit 0.1-0.15 mm per side (FDM)
const PEG = 8;                 // handle peg, square side (mm)
const STAMP_FLOOR = 1;         // plate left above the handle socket (mm)
const HANDLE_DISC = Object.freeze({ d: 24, h: 4 });
const HANDLE_POST = 14;        // post diameter (mm)
const PEG_SHORT = 0.3;         // the peg is this much shorter than its socket, so the post seats on the plate
const MIN_NECK = 4;            // a cookie narrower than this somewhere is flagged (our choice)
const PART_GAP = 6;            // between parts laid out on one plate
const MAX_TEXT = 24;
const MAX_POINTS = 60000;      // points in one design
const MAX_ISLANDS = 300;       // stencil islands joined by bridges

const PRODUCTS = Object.freeze(['cutter', 'stamp', 'pair', 'stencil']);
const PRODUCT_INFO = Object.freeze({
  cutter: { label: 'Cutter', parts: ['cutter'] },
  stamp: { label: 'Stamp', parts: ['stamp', 'handle'] },
  pair: { label: 'Cutter + stamp', parts: ['cutter', 'stamp', 'handle'] },
  stencil: { label: 'Stencil sheet', parts: ['stencil'] }
});
const SOURCES = Object.freeze(['text', 'shape', 'svg', 'image']);

const RANGES = Object.freeze({
  size: { min: 20, max: 250, step: 1, label: 'Cookie size, longest side' },
  margin: { min: 0, max: 15, step: 0.5, label: 'Outline margin' },
  join: { min: 0, max: 12, step: 0.5, label: 'Close gaps under' },
  height: { min: 8, max: 40, step: 0.5, label: 'Cutter height' },
  wall: { min: 0.9, max: 4, step: 0.05, label: 'Wall thickness' },
  edge: { min: PERIMETER, max: 2, step: 0.05, label: 'Cutting edge' },
  bladeH: { min: 1, max: 20, step: 0.5, label: 'Edge height' },
  flangeW: { min: 0, max: 12, step: 0.5, label: 'Flange width' },
  flangeT: { min: 0.6, max: 4, step: 0.1, label: 'Flange thickness' },
  plateT: { min: 1.5, max: 8, step: 0.1, label: 'Stamp plate' },
  depth: { min: 0.4, max: 5, step: 0.1, label: 'Stamp relief' },
  clearance: { min: 0.1, max: 2, step: 0.05, label: 'Stamp clearance' },
  minLine: { min: PERIMETER, max: 3, step: 0.05, label: 'Thinnest stamp line' },
  handleH: { min: 10, max: 60, step: 1, label: 'Handle height' },
  pegFit: { min: 0, max: 0.4, step: 0.01, label: 'Peg fit' },
  sheetT: { min: 0.6, max: 3, step: 0.1, label: 'Stencil thickness' },
  border: { min: 3, max: 30, step: 0.5, label: 'Stencil border' },
  bridge: { min: 2 * PERIMETER, max: 5, step: 0.05, label: 'Bridge width' },
  threshold: { min: 1, max: 254, step: 1, label: 'Trace threshold' }
});
const DEFAULTS = Object.freeze({
  product: 'pair', size: 80, margin: 3, join: 2,
  height: 15, wall: 1.8, edge: 0.9, bladeH: 4, flangeW: 4, flangeT: 1.6,
  plateT: 3, depth: 1.5, clearance: MOVING_FIT, minLine: 0.9, handle: 'knob', handleH: 20, pegFit: PRESS_FIT,
  sheetT: 1.2, border: 10, bridge: 1.5, threshold: 128, invert: false
});
const HANDLES = Object.freeze(['knob', 'none']);

const clampTo = (v, r) => Math.min(r.max, Math.max(r.min, v));
const roundStep = (v, step) => { const d = Math.max(0, -Math.floor(Math.log10(step)) + 1); return Number((Math.round(v / step) * step).toFixed(d)); };

// Settings from anything (a form, a file, a saved entry): numbers clamped to their range and step, choices checked,
// and the settings that depend on each other made consistent. Returns {settings, notes}.
function normalizeSettings(input = {}) {
  const s = { ...DEFAULTS };
  const notes = [];
  for (const [key, r] of Object.entries(RANGES)) {
    const v = Number(input[key]);
    if (input[key] === undefined || input[key] === '' || !Number.isFinite(v)) continue;
    const c = roundStep(clampTo(v, r), r.step);
    s[key] = c;
  }
  if (PRODUCTS.includes(input.product)) s.product = input.product;
  if (HANDLES.includes(input.handle)) s.handle = input.handle;
  if (typeof input.invert === 'boolean') s.invert = input.invert;
  if (s.edge > s.wall) { s.edge = s.wall; notes.push(`The cutting edge cannot be thicker than the wall: it is ${s.wall} mm.`); }
  const maxBlade = Number((s.height - s.flangeT - 1).toFixed(2));
  if (s.bladeH > maxBlade) { s.bladeH = Math.max(RANGES.bladeH.min, maxBlade); notes.push(`The edge height leaves at least 1 mm of wall above the flange: it is ${s.bladeH} mm.`); }
  const maxMargin = Math.floor((s.size - 10) / 2 * 2) / 2;
  if (s.margin > maxMargin) { s.margin = Math.max(0, maxMargin); notes.push(`The outline margin is at most ${s.margin} mm at this size.`); }
  return { settings: s, notes };
}

// ---- built-in shapes (drawn here, y up, about 100 units across) ------------------------------------------------
const circlePts = (r, n = 128, cx = 0, cy = 0) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(2 * Math.PI * i / n), cy + r * Math.sin(2 * Math.PI * i / n)]);
const SHAPES = Object.freeze({
  circle: { label: 'Circle', make: () => [circlePts(50, 192)] },
  heart: {
    label: 'Heart',
    // The classic parametric heart (x = 16 sin^3 t, y = 13 cos t - 5 cos 2t - 2 cos 3t - cos 4t).
    make: () => [Array.from({ length: 240 }, (_, i) => { const t = 2 * Math.PI * i / 240; return [16 * Math.sin(t) ** 3 * 3.2, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 3.2]; }).reverse()]
  },
  star: { label: 'Star', make: () => [Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 2 + Math.PI * i / 5, r = i % 2 ? 21 : 52; return [r * Math.cos(a), r * Math.sin(a)]; })] },
  scallop: { label: 'Scalloped round', make: () => [Array.from({ length: 360 }, (_, i) => { const a = 2 * Math.PI * i / 360, r = 46 + 4 * Math.abs(Math.cos(6 * a)); return [r * Math.cos(a), r * Math.sin(a)]; })] },
  plaque: {
    label: 'Plaque',
    make: () => { const w = 50, h = 32, r = 10, pts = []; for (const [cx, cy, a0] of [[w - r, h - r, 0], [-w + r, h - r, 90], [-w + r, -h + r, 180], [w - r, -h + r, 270]]) for (let k = 0; k <= 24; k++) { const a = (a0 + 90 * k / 24) * Math.PI / 180; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return [pts]; }
  }
});
function shapeDesign(key) {
  const shape = SHAPES[key];
  if (!shape) throw new Error(`Unknown shape: ${key}`);
  return { kind: 'shape', name: shape.label, shape: key, items: [{ contours: shape.make(), rule: 'nonzero' }] };
}

// ---- design checks -------------------------------------------------------------------------------------------
function crRingArea(poly) { let a = 0; for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length]; a += x0 * y1 - x1 * y0; } return a / 2; }
function designPoints(design) { return (design?.items || []).reduce((n, it) => n + it.contours.reduce((m, c) => m + c.length, 0), 0); }
function designBounds(design) {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const it of design.items) for (const c of it.contours) for (const [x, y] of c) { if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; }
  return b;
}
// A design read from a file or storage: numbers only, closed contours of 3+ points, known rule, bounded size.
function cleanDesign(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('The design is missing.');
  const kind = SOURCES.includes(raw.kind) ? raw.kind : null;
  if (!kind) throw new Error('Unknown design kind.');
  const name = String(raw.name ?? '').slice(0, 80);
  if (kind === 'text') return { kind, name, text: cleanText(raw.text), typeface: typeof raw.typeface === 'string' ? raw.typeface.slice(0, 20) : 'rounded' };
  if (kind === 'shape' && SHAPES[raw.shape]) return shapeDesign(raw.shape);
  if (!Array.isArray(raw.items)) throw new Error('The design has no outline.');
  let points = 0;
  const items = raw.items.map(it => {
    const rule = it?.rule === 'evenodd' ? 'evenodd' : 'nonzero';
    const contours = (Array.isArray(it?.contours) ? it.contours : []).map(c => (Array.isArray(c) ? c : []).map(p => [Number(p?.[0]), Number(p?.[1])]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).filter(c => c.length >= 3);
    points += contours.reduce((n, c) => n + c.length, 0);
    return { contours, rule };
  }).filter(it => it.contours.length);
  if (!items.length) throw new Error('The design has no closed outline.');
  if (points > MAX_POINTS) throw new Error(`The design has ${points} points; at most ${MAX_POINTS}.`);
  const out = { kind, name, items };
  if (kind === 'image' && Number.isFinite(Number(raw.threshold))) { out.threshold = clampTo(Math.round(Number(raw.threshold)), RANGES.threshold); out.invert = raw.invert === true; }
  return out;
}
function cleanText(raw) {
  return String(raw ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
}

// ---- lists for Pro runs ----------------------------------------------------------------------------------------
const MAX_NAMES = 100;
const MAX_SIZES = 12;
function parseNames(text) {
  const names = [], seen = new Set();
  let empty = 0, repeated = 0, over = 0;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const n = cleanText(line.split(',')[0]);
    if (!n) { if (line.trim()) empty++; continue; }
    if (seen.has(n.toLowerCase())) repeated++;
    seen.add(n.toLowerCase());
    if (names.length >= MAX_NAMES) { over++; continue; }
    names.push(n);
  }
  return { names, empty, repeated, over };
}
function parseSizes(text) {
  const sizes = [], bad = [];
  for (const tok of String(text ?? '').split(/[\s,;]+/).filter(Boolean)) {
    const v = Number(tok.replace(/mm$/i, ''));
    if (!Number.isFinite(v) || v < RANGES.size.min || v > RANGES.size.max) { bad.push(tok); continue; }
    const r = roundStep(v, RANGES.size.step);
    if (!sizes.includes(r)) sizes.push(r);
  }
  sizes.sort((a, b) => a - b);
  return { sizes: sizes.slice(0, MAX_SIZES), bad, over: Math.max(0, sizes.length - MAX_SIZES) };
}
function safeFilePart(text, fallback = 'design') {
  return cleanText(text).replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '-').slice(0, 48) || fallback;
}
function partFileName(product, label, size, ext) { return `cutterrun-${product}-${safeFilePart(label)}-${size}mm.${ext}`; }
const fmtMm = (x, d = 1) => `${Number(x).toFixed(d)} mm`;

// ---- design.mjs
// CutterRun text designs: a line of text laid out with the shared text code (apps/shared/text.mjs) in one of
// the site's typefaces, at a nominal capital height of 10 units (the design is scaled to the cookie size later).
// The spine is a bar through the letters at 30 to 50 % of the capital height, so the cutter outline of a name
// is one piece even where the margin does not join the letters.

const TEXT_CAP = 10;
function textDesign(font, raw, typeface = '') {
  const text = cleanText(raw);
  if (!text) throw new Error('Type some text.');
  const missing = missingChars(font, text);
  if (missing.length) throw new Error(`The typeface has no ${missing.map(c => `"${c}"`).join(', ')}.`);
  const layout = layoutText(font, text, { size: TEXT_CAP, spacing: 0 });
  const { x0, x1 } = layout.ink;
  const inset = Math.min(1, (x1 - x0) / 4);
  const spine = [[x0 + inset, 0.3 * TEXT_CAP], [x1 - inset, 0.3 * TEXT_CAP], [x1 - inset, 0.5 * TEXT_CAP], [x0 + inset, 0.5 * TEXT_CAP]];
  return { kind: 'text', name: text, text, typeface, items: [{ contours: layout.contours, rule: 'nonzero' }], spine, letters: layout.glyphs.filter(g => g.contours.length).length };
}

// ---- trace.mjs
// CutterRun picture trace (our own code): a picture becomes a design by a brightness threshold and marching
// squares. Pixels darker than the threshold are ink (or lighter, with invert); a transparent pixel is never ink.
// Each 2 x 2 block of pixel centres gives up to two boundary segments between edge midpoints; a block with ink on
// one diagonal only is taken as joined (the ink runs through it). The segments chain into closed loops, which are
// simplified (Douglas-Peucker, TRACE_TOL pixels) and filled even-odd. Loops smaller than TRACE_SPECK square pixels
// are dropped as specks. Units: pixels, y up (the top row of the picture is at y = height).
const TRACE_MAX_SIDE = 800;   // the worker scales a larger picture down to this before tracing
const TRACE_TOL = 0.6;        // simplification, pixels
const TRACE_SPECK = 3;        // loops under this area (square pixels) are dropped

function luminance(r, g, b) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
function inkMask({ width, height, data }, threshold = 128, invert = false) {
  const mask = new Uint8Array(width * height);
  for (let i = 0, o = 0; i < mask.length; i++, o += 4) {
    if (data[o + 3] < 128) continue;
    const l = luminance(data[o], data[o + 1], data[o + 2]);
    mask[i] = (invert ? l > threshold : l < threshold) ? 1 : 0;
  }
  return mask;
}

// Segments per case (bits: top-left 8, top-right 4, bottom-right 2, bottom-left 1), edges T R B L.
const TR_CASES = [[], [['L', 'B']], [['B', 'R']], [['L', 'R']], [['T', 'R']], [['L', 'T'], ['R', 'B']], [['T', 'B']], [['L', 'T']],
  [['L', 'T']], [['T', 'B']], [['T', 'R'], ['B', 'L']], [['T', 'R']], [['L', 'R']], [['R', 'B']], [['L', 'B']], []];
// Edge midpoints in doubled coordinates of the block whose top-left pixel centre is (x, y).
const trPoint = (e, x, y) => (e === 'T' ? [2 * x + 1, 2 * y] : e === 'R' ? [2 * x + 2, 2 * y + 1] : e === 'B' ? [2 * x + 1, 2 * y + 2] : [2 * x, 2 * y + 1]);

function traceMask(mask, width, height) {
  const at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : mask[y * width + x]);
  const W2 = 2 * width + 4;
  const key = (X, Y) => (Y + 2) * W2 + (X + 2);
  const adj = new Map(); // point key -> [segment ids]
  const segs = [];
  for (let y = -1; y < height; y++) for (let x = -1; x < width; x++) {
    const c = (at(x, y) << 3) | (at(x + 1, y) << 2) | (at(x + 1, y + 1) << 1) | at(x, y + 1);
    for (const [e0, e1] of TR_CASES[c]) {
      const p = trPoint(e0, x, y), q = trPoint(e1, x, y);
      const id = segs.length;
      segs.push([key(...p), key(...q), p, q]);
      for (const k of [segs[id][0], segs[id][1]]) { const l = adj.get(k); if (l) l.push(id); else adj.set(k, [id]); }
    }
  }
  const used = new Uint8Array(segs.length);
  const loops = [];
  for (let s = 0; s < segs.length; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const loop = [segs[s][2]];
    const first = segs[s][0];
    let k = segs[s][1], pt = segs[s][3];
    while (k !== first) {
      loop.push(pt);
      const next = adj.get(k).find(id => !used[id]);
      if (next === undefined) break;
      used[next] = 1;
      const g = segs[next];
      if (g[0] === k) { k = g[1]; pt = g[3]; } else { k = g[0]; pt = g[2]; }
    }
    // Pixel-centre coordinates: doubled midpoint / 2, then y up.
    loops.push(loop.map(([X, Y]) => [X / 2 + 0.5, height - (Y / 2 + 0.5)]));
  }
  return loops;
}

function trSegDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function trDp(pts, tol) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    let best = -1, d = tol;
    for (let k = i + 1; k < j; k++) { const e = trSegDist(pts[k], pts[i], pts[j]); if (e > d) { d = e; best = k; } }
    if (best >= 0) { keep[best] = 1; stack.push([i, best], [best, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}
// Closed-loop simplification: split at the point farthest from the first, simplify both halves.
function simplifyLoop(loop, tol = TRACE_TOL) {
  if (loop.length < 8) return loop;
  let far = 0, d = -1;
  for (let k = 1; k < loop.length; k++) { const e = Math.hypot(loop[k][0] - loop[0][0], loop[k][1] - loop[0][1]); if (e > d) { d = e; far = k; } }
  const a = trDp(loop.slice(0, far + 1), tol), b = trDp([...loop.slice(far), loop[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}
const trArea = poly => { let a = 0; for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length]; a += x0 * y1 - x1 * y0; } return a / 2; };

// The whole trace: {items: [{contours, rule: 'evenodd'}], loops, specks, inkPixels} (items empty when no ink).
function traceImage(img, { threshold = 128, invert = false } = {}) {
  const mask = inkMask(img, threshold, invert);
  let inkPixels = 0;
  for (const v of mask) inkPixels += v;
  const loops = traceMask(mask, img.width, img.height);
  const contours = [];
  let specks = 0;
  for (const l of loops) {
    if (Math.abs(trArea(l)) < TRACE_SPECK) { specks++; continue; }
    const s = simplifyLoop(l);
    if (s.length >= 3 && Math.abs(trArea(s)) >= TRACE_SPECK / 2) contours.push(s); else specks++;
  }
  return { items: contours.length ? [{ contours, rule: 'evenodd' }] : [], loops: contours.length, specks, inkPixels, width: img.width, height: img.height };
}
// A picture larger than TRACE_MAX_SIDE on its long side is scaled down to it.
function traceSize(w, h) {
  const s = Math.min(1, TRACE_MAX_SIDE / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)), scaled: s < 1 };
}

// ---- geometry.mjs
// CutterRun geometry with manifold-3d (`M` is an initialised module, setup() called). Units: mm, z up, the
// print bed at z = 0. Every part is built in the orientation it prints in.
//
//   outline O:  the cookie. The design with its holes filled (text: plus a spine through the letters), grown by
//               the margin, gaps under `join` closed (grow, then shrink by join / 2), holes filled again; scaled so
//               O's longest side is `size`, centred on the origin. It must be one piece.
//   cutter:     inner face = O, straight up. Wall `wall` thick from the bed to height - bladeH, then the cutting
//               edge `edge` thick for the top bladeH; a flange `flangeW` wider than the wall, `flangeT` thick, at
//               the bed. Printed flange down, edge up; used edge down.
//   stamp:      plate = O mirrored, shrunk by `clearance` (so it slides inside the cutter), `plateT` thick; the
//               design mirrored and clipped to the plate stands `depth` above it, so the imprint reads the right
//               way round. With a handle: a square socket in the back (bed side), PEG + 2 x pegFit wide, leaving
//               STAMP_FLOOR under the relief.
//   handle:     disc on the bed, a round post up to handleH, a square PEG peg on top, PEG_SHORT shorter than the
//               socket so the post seats on the plate.
//   stencil:    a sheet over O's box plus `border`, the design cut through it; every island the cut leaves (the
//               middle of an "o") is joined to the sheet by a straight bridge `bridge` wide at the closest points.

const CR_SEGMENTS = 64;
const CR_JOIN = 0.2;  // overlap between stacked solids so they weld into one
const CR_EPS = 1e-3;

function crParts(section) { return section.isEmpty() ? [] : section.decompose(); }
function crCount(section) { const p = crParts(section); const n = p.length; for (const q of p) q.delete(); return n; }
function crHoles(section) { return section.toPolygons().filter(p => crRingArea(p) < 0).length; }
// Only the outer rings: the same region with every hole filled.
function fillHoles(M, section) { const outer = section.toPolygons().filter(p => crRingArea(p) > 0); return M.CrossSection.nonZero(outer); }
function sectionOf(M, items) {
  const parts = items.map(it => (it.rule === 'evenodd' ? M.CrossSection.evenOdd(it.contours) : M.CrossSection.nonZero(it.contours)));
  if (parts.length === 1) return parts[0];
  const u = M.CrossSection.union(parts);
  for (const p of parts) p.delete();
  return u;
}
const crBox = s => { const b = s.bounds(); return { x0: b.min[0], y0: b.min[1], x1: b.max[0], y1: b.max[1], w: b.max[0] - b.min[0], h: b.max[1] - b.min[1] }; };
function crSquare(M, cx, cy, side) { const h = side / 2; return new M.CrossSection([[[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]]]); }
function crCircle(M, r) { return M.CrossSection.circle(r, CR_SEGMENTS * 2); }
function crRoundRect(M, x0, y0, x1, y1, r) {
  const inner = new M.CrossSection([[[x0 + r, y0 + r], [x1 - r, y0 + r], [x1 - r, y1 - r], [x0 + r, y1 - r]]]);
  const out = inner.offset(r, 'Round', 2, CR_SEGMENTS); inner.delete(); return out;
}
// Point in a set of rings (even-odd, the rings of one CrossSection).
function crInside(polys, x, y) {
  let c = false;
  for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// Lines thinner than `min` break or vanish when the region shrinks by half of it (the same test NameRun uses).
function thinLines(region, min) {
  const r = min / 2 - CR_EPS;
  const before = crCount(region), holes = crHoles(region);
  let thin = false;
  for (const piece of crParts(region)) {
    const e = piece.offset(-r, 'Round', 2, 32);
    if (crCount(e) !== 1 || crHoles(e) !== crHoles(piece)) thin = true;
    e.delete(); piece.delete();
  }
  return { thin, pieces: before, holes };
}

// ---- the design at its size --------------------------------------------------------------------------------
// Returns {O, D, k, centre, problems, warnings, info} (sections are the caller's to delete via bag).
function prepare(M, design, s, bag) {
  const k_ = o => { bag.push(o); return o; };
  const out = { problems: [], warnings: [], info: {} };
  const D0 = k_(sectionOf(M, design.items));
  if (D0.isEmpty() || D0.area() <= 0) { out.problems.push('The design has no filled area to cut.'); return out; }
  let B0 = k_(fillHoles(M, D0));
  if (design.spine) B0 = k_(fillHoles(M, k_(B0.add(k_(new M.CrossSection([design.spine]))))));
  const b0 = crBox(B0);
  const w0 = Math.max(b0.w, b0.h);
  const m = s.margin, r = s.join / 2;
  const make = k => {
    const Bk = k_(B0.scale([k, k]));
    let O = m > 0 ? k_(Bk.offset(m, 'Round', 2, CR_SEGMENTS)) : Bk;
    if (r > 0) O = k_(k_(O.offset(r, 'Round', 2, CR_SEGMENTS)).offset(-r, 'Round', 2, CR_SEGMENTS));
    return k_(fillHoles(M, O));
  };
  let k = (s.size - 2 * m) / w0;
  let O = make(k);
  // Round offsets are polygons, so the box can miss the set size by a hair: one correction step.
  for (let i = 0; i < 2; i++) {
    const b = crBox(O), L = Math.max(b.w, b.h);
    if (Math.abs(L - s.size) <= 1e-4) break;
    k *= (s.size - 2 * m) / (L - 2 * m);
    O = make(k);
  }
  const bo = crBox(O);
  const centre = [(bo.x0 + bo.x1) / 2, (bo.y0 + bo.y1) / 2];
  O = k_(O.translate([-centre[0], -centre[1]]));
  const D = k_(k_(D0.scale([k, k])).translate([-centre[0], -centre[1]]));
  const pieces = crCount(O);
  if (pieces !== 1) out.problems.push(`The outline falls into ${pieces} pieces. Raise "Close gaps under" or the outline margin so the pieces join.`);
  const neck = k_(O.offset(-MIN_NECK / 2 + CR_EPS, 'Round', 2, 32));
  if (pieces === 1 && crCount(neck) !== 1) out.warnings.push(`The cookie is narrower than ${MIN_NECK} mm in places; the dough may tear there.`);
  Object.assign(out, { O, D, k });
  out.info = { size: [bo.w, bo.h], scale: k, designSize: [crBox(D).w, crBox(D).h] };
  return out;
}

// ---- parts -------------------------------------------------------------------------------------------------
function buildCutter(M, O, s, bag) {
  const k_ = o => { bag.push(o); return o; };
  // The grown outline has no holes; filling them drops the zero-area slivers a round offset can leave at a
  // sharp inner corner (the top of a heart), which would otherwise become pinholes in the wall.
  const ring = t => k_(k_(fillHoles(M, k_(O.offset(t, 'Round', 2, CR_SEGMENTS)))).subtract(O));
  const zBody = s.height - s.bladeH;
  const body = k_(ring(s.wall).extrude(zBody));
  const blade = k_(k_(ring(s.edge).extrude(s.bladeH + CR_JOIN)).translate([0, 0, zBody - CR_JOIN]));
  const parts = [body, blade];
  if (s.flangeW > 0) parts.push(k_(ring(s.wall + s.flangeW).extrude(s.flangeT)));
  return k_(M.Manifold.union(parts));
}

function socketPlace(M, P, side, bag) {
  const k_ = o => { bag.push(o); return o; };
  const E = k_(P.offset(-(side / 2 * Math.SQRT2 + 1), 'Round', 2, 32));
  if (E.isEmpty()) return null;
  const polys = E.toPolygons();
  const b = crBox(P);
  const c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  if (crInside(polys, c[0], c[1])) return c;
  let best = null, d = Infinity;
  for (const p of polys) for (const v of p) { const e = Math.hypot(v[0] - c[0], v[1] - c[1]); if (e < d) { d = e; best = v; } }
  return best && [best[0], best[1]];
}

function buildStamp(M, O, D, s, bag) {
  const k_ = o => { bag.push(o); return o; };
  const out = { problems: [], warnings: [], notes: [] };
  const P = k_(k_(O.mirror([1, 0])).offset(-s.clearance, 'Round', 2, CR_SEGMENTS));
  if (P.isEmpty() || crCount(P) !== 1) { out.problems.push('The stamp plate falls apart at this clearance; lower the clearance or raise the size.'); return out; }
  const R = k_(k_(D.mirror([1, 0])).intersect(P));
  if (!R.isEmpty() && thinLines(R, s.minLine).thin) out.warnings.push(`The stamp has lines or gaps thinner than ${s.minLine} mm; they may not print or show in the dough.`);
  const flat = R.isEmpty() || R.area() >= 0.97 * P.area();
  if (flat) out.notes.push('The design is a plain silhouette, so the stamp face is flat: stamps suit designs with lines, holes or text.');
  let stamp = k_(P.extrude(s.plateT));
  if (!R.isEmpty()) stamp = k_(M.Manifold.union([stamp, k_(k_(R.extrude(s.depth + CR_JOIN)).translate([0, 0, s.plateT - CR_JOIN]))]));
  out.plate = P;
  out.relief = R;
  if (s.handle === 'knob') {
    const sd = s.plateT - STAMP_FLOOR, side = PEG + 2 * s.pegFit;
    const at = sd >= 1 ? socketPlace(M, P, side, bag) : null;
    if (sd < 1) out.notes.push(`No handle: the socket needs a plate of at least ${STAMP_FLOOR + 1} mm.`);
    else if (!at) out.notes.push('No handle: the plate is too narrow for the handle socket.');
    else {
      const sock = k_(k_(k_(crSquare(M, at[0], at[1], side)).extrude(sd + 1)).translate([0, 0, -1]));
      stamp = k_(stamp.subtract(sock));
      out.socket = { x: at[0], y: at[1], side, depth: sd };
    }
  }
  out.stamp = stamp;
  return out;
}

function buildHandle(M, s, socket, bag) {
  const k_ = o => { bag.push(o); return o; };
  const disc = k_(k_(crCircle(M, HANDLE_DISC.d / 2)).extrude(HANDLE_DISC.h));
  const post = k_(k_(crCircle(M, HANDLE_POST / 2)).extrude(s.handleH));
  const pegL = socket.depth - PEG_SHORT;
  const peg = k_(k_(k_(crSquare(M, 0, 0, PEG)).extrude(pegL + CR_JOIN)).translate([0, 0, s.handleH - CR_JOIN]));
  return { handle: k_(M.Manifold.union([disc, post, peg])), pegL };
}

// Closest points between two sets of rings: vertices of each against segments of the other.
function crSegPoint(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
}
function closestPoints(A, B) {
  let best = { d: Infinity, p: null, q: null };
  const scan = (P, Q, swap) => {
    for (const ring of P) for (const v of ring) for (const r of Q) for (let i = 0; i < r.length; i++) {
      const w = crSegPoint(v, r[i], r[(i + 1) % r.length]);
      const d = Math.hypot(v[0] - w[0], v[1] - w[1]);
      if (d < best.d) best = swap ? { d, p: w, q: v } : { d, p: v, q: w };
    }
  };
  scan(A, B, false); scan(B, A, true);
  return best;
}
const crRingBox = rings => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const r of rings) for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { x0, y0, x1, y1 }; };
const crBoxGap = (a, b) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));

// Bridges for a sheet: joins every piece to the largest one (Prim's tree on the closest distances).
// Returns the bars as [[a, b], ...] (centre line, already extended into both pieces) and the sheet with them.
function bridgeSheet(M, sheet, width, bag) {
  const k_ = o => { bag.push(o); return o; };
  const pieces = crParts(sheet).map(p => { bag.push(p); return { rings: p.toPolygons(), area: p.area() }; });
  if (pieces.length <= 1) return { sheet, bars: [], islands: 0 };
  if (pieces.length - 1 > MAX_ISLANDS) return { sheet, bars: [], islands: pieces.length - 1, tooMany: true };
  pieces.sort((a, b) => b.area - a.area);
  for (const p of pieces) p.box = crRingBox(p.rings);
  const n = pieces.length, inTree = new Uint8Array(n), link = new Array(n).fill(null);
  inTree[0] = 1;
  const relax = j => { for (let i = 0; i < n; i++) if (!inTree[i] && (!link[i] || crBoxGap(pieces[i].box, pieces[j].box) < link[i].d)) { const c = closestPoints(pieces[i].rings, pieces[j].rings); if (!link[i] || c.d < link[i].d) link[i] = c; } };
  relax(0);
  const bars = [];
  for (let step = 1; step < n; step++) {
    let pick = -1;
    for (let i = 0; i < n; i++) if (!inTree[i] && (pick < 0 || link[i].d < link[pick].d)) pick = i;
    const { p, q } = link[pick];
    let ux = q[0] - p[0], uy = q[1] - p[1];
    const L = Math.hypot(ux, uy);
    if (L > 1e-9) { ux /= L; uy /= L; } else { ux = 1; uy = 0; }
    const e = width / 2;
    bars.push([[p[0] - ux * e, p[1] - uy * e], [q[0] + ux * e, q[1] + uy * e]]);
    inTree[pick] = 1;
    relax(pick);
  }
  const rects = bars.map(([a, b]) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), nx = -dy / L * width / 2, ny = dx / L * width / 2; return [[a[0] + nx, a[1] + ny], [a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny]]; });
  const joined = k_(sheet.add(k_(M.CrossSection.nonZero(rects.map(r => (crRingArea(r) < 0 ? r.reverse() : r))))));
  return { sheet: joined, bars, islands: n - 1 };
}

function buildStencil(M, O, D, s, bag) {
  const k_ = o => { bag.push(o); return o; };
  const out = { problems: [], warnings: [], notes: [] };
  const b = crBox(O), B = s.border;
  const frame = k_(crRoundRect(M, b.x0 - B, b.y0 - B, b.x1 + B, b.y1 + B, Math.min(3, B)));
  const cut = k_(frame.subtract(D));
  const br = bridgeSheet(M, cut, s.bridge, bag);
  if (br.tooMany) { out.problems.push(`The stencil leaves ${br.islands} islands; at most ${MAX_ISLANDS} can be bridged.`); return out; }
  const pieces = crCount(br.sheet);
  if (pieces !== 1) out.problems.push(`The stencil is still in ${pieces} pieces after bridging.`);
  if (br.islands) out.notes.push(`${br.islands} island${br.islands === 1 ? '' : 's'} joined to the sheet by ${br.bars.length} bridge${br.bars.length === 1 ? '' : 's'} ${s.bridge} mm wide.`);
  const thin = thinLines(br.sheet, 2 * 0.45);
  if (thin.thin) out.warnings.push('Parts of the stencil sheet are thinner than two perimeters (0.9 mm) between cut-outs; they may break.');
  out.stencil = k_(br.sheet.extrude(s.sheetT));
  out.islands = br.islands; out.bars = br.bars;
  return out;
}

// ---- one product ---------------------------------------------------------------------------------------------
// Returns {parts: [{key, name, solid}], problems, warnings, notes, info, dispose}. Parts sit side by side on the bed.
function buildProduct(M, design, s, product = s.product, { label = '' } = {}) {
  const bag = [];
  const out = { parts: [], problems: [], warnings: [], notes: [], info: {}, dispose: () => { for (const o of bag) { try { o.delete(); } catch { /* already gone */ } } bag.length = 0; } };
  const pre = prepare(M, design, s, bag);
  out.problems.push(...pre.problems); out.warnings.push(...pre.warnings); out.info = pre.info;
  if (out.problems.length) return out;
  const want = PRODUCT_INFO[product].parts;
  const name = label || design.name || 'design';
  if (want.includes('cutter')) out.parts.push({ key: 'cutter', name: `${name} cutter`, solid: buildCutter(M, pre.O, s, bag) });
  if (want.includes('stamp')) {
    const st = buildStamp(M, pre.O, pre.D, s, bag);
    out.problems.push(...st.problems); out.warnings.push(...st.warnings); out.notes.push(...st.notes);
    if (st.stamp) {
      out.parts.push({ key: 'stamp', name: `${name} stamp`, solid: st.stamp });
      out.info.plate = [crBox(st.plate).w, crBox(st.plate).h];
      out.info.socket = st.socket || null;
      if (st.socket && want.includes('handle')) {
        const h = buildHandle(M, s, st.socket, bag);
        out.parts.push({ key: 'handle', name: `${name} handle`, solid: h.handle });
        out.info.pegLength = h.pegL;
      }
    }
  }
  if (want.includes('stencil')) {
    const sc = buildStencil(M, pre.O, pre.D, s, bag);
    out.problems.push(...sc.problems); out.warnings.push(...sc.warnings); out.notes.push(...sc.notes);
    if (sc.stencil) { out.parts.push({ key: 'stencil', name: `${name} stencil`, solid: sc.stencil }); out.info.islands = sc.islands; out.info.bridges = sc.bars.length; }
  }
  // Lay the parts out left to right, each with its corner on the bed at y = 0.
  let x = 0;
  for (const p of out.parts) {
    const bb = p.solid.boundingBox();
    p.solid = p.solid.translate([x - bb.min[0], -bb.min[1], -bb.min[2]]);
    bag.push(p.solid);
    const nb = p.solid.boundingBox();
    p.size = [nb.max[0] - nb.min[0], nb.max[1] - nb.min[1], nb.max[2] - nb.min[2]];
    x += p.size[0] + PART_GAP;
  }
  return out;
}

// The free fit test: a round cutter 30 mm across, 10 mm tall at most, its stamp (no relief) and a short handle,
// with the clearance, wall, edge and peg fit as set.
const FIT_TEST_SIZE = 30;
function fitTestSettings(s) {
  const height = Math.min(s.height, 10);
  return { ...s, size: FIT_TEST_SIZE, margin: 0, join: 0, height, bladeH: Math.min(s.bladeH, height - s.flangeT - 1), handle: 'knob', handleH: 12, plateT: Math.max(s.plateT, 2), depth: 0.4 };
}
function fitTestDesign() { return { kind: 'shape', name: 'Fit test', items: [{ contours: [Array.from({ length: 192 }, (_, i) => [50 * Math.cos(2 * Math.PI * i / 192), 50 * Math.sin(2 * Math.PI * i / 192)])], rule: 'nonzero' }] }; }

function crMeshOf(manifold) {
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

// ---- files.mjs
// CutterRun files: one product as STL (every part of it on one plate) or 3MF (one object per part), the free
// fit test, and the Pro runs (a name set, or one design at several sizes) as one ZIP with a list of what was made.
// Uses BoardBox's STL / 3MF / ZIP writers unchanged.

function mergeMeshes(meshes) {
  let nv = 0, ni = 0;
  for (const m of meshes) { nv += m.positions.length; ni += m.indices.length; }
  const positions = new Float32Array(nv), indices = new Uint32Array(ni);
  let pv = 0, pi = 0;
  for (const m of meshes) {
    positions.set(m.positions, pv);
    const base = pv / 3;
    for (let i = 0; i < m.indices.length; i++) indices[pi + i] = m.indices[i] + base;
    pv += m.positions.length; pi += m.indices.length;
  }
  return { positions, indices };
}
function productBytes(built, kind, title) {
  if (kind === 'stl') return stlBinary(mergeMeshes(built.parts.map(p => crMeshOf(p.solid))), title, CR_APP);
  if (kind === '3mf') return threeMF(built.parts.map(p => ({ name: p.name, mesh: crMeshOf(p.solid) })), { title, app: CR_APP });
  throw new Error(`Unknown export: ${kind}`);
}
function fitTestBytes(M, s) {
  const built = buildProduct(M, fitTestDesign(), fitTestSettings(s), 'pair', { label: 'Fit test' });
  try {
    if (built.problems.length) throw new Error(built.problems.join(' '));
    return { bytes: productBytes(built, 'stl', 'CutterRun fit test'), parts: built.parts.map(p => ({ key: p.key, size: p.size })) };
  } finally { built.dispose(); }
}

const RUN_LIST_FILE = 'cutterrun-list.txt';
function runReport(title, made, left, s, product) {
  const lines = [`CutterRun ${title}`, `Product: ${PRODUCT_INFO[product].label}. Wall ${s.wall} mm, edge ${s.edge} mm, height ${s.height} mm, stamp clearance ${s.clearance} mm.`, ''];
  for (const m of made) lines.push(`${m.label}: ${m.file}${m.warnings.length ? ` (${m.warnings.join(' ')})` : ''}`);
  if (left.length) { lines.push('', 'Left out:'); for (const l of left) lines.push(`${l.label}: ${l.reasons.join(' ')}`); }
  return new TextEncoder().encode(`${lines.join('\n')}\n`);
}
function runOne(M, design, s, product, label, kind) {
  const built = buildProduct(M, design, { ...s, product }, product, { label });
  try {
    if (built.problems.length || !built.parts.length) return { ok: false, reasons: built.problems.length ? built.problems : ['Nothing to make.'] };
    return { ok: true, bytes: productBytes(built, kind, `${label} ${PRODUCT_INFO[product].label.toLowerCase()}`), warnings: built.warnings };
  } finally { built.dispose(); }
}
// Pro: one file per name, text in the chosen typeface, every other setting as on the page.
function runNames(M, font, names, s, { product = s.product, typeface = '', kind = 'stl', onProgress = () => {} } = {}) {
  const files = [], made = [], left = [];
  names.forEach((name, i) => {
    const label = `${String(i + 1).padStart(3, '0')} ${name}`;
    let design;
    try { design = textDesign(font, name, typeface); } catch (e) { left.push({ label, reasons: [e.message] }); onProgress(i + 1, names.length); return; }
    const r = runOne(M, design, s, product, name, kind);
    if (r.ok) { const file = `${String(i + 1).padStart(3, '0')}-${partFileName(product, name, s.size, kind)}`; files.push({ name: file, data: r.bytes }); made.push({ label, file, warnings: r.warnings }); } else left.push({ label, reasons: r.reasons });
    onProgress(i + 1, names.length);
  });
  files.push({ name: RUN_LIST_FILE, data: runReport(`name set, ${names.length} names`, made, left, s, product) });
  return { bytes: zipStore(files), made, left };
}
// Pro: one design at several cookie sizes.
function runSizes(M, design, sizes, s, { product = s.product, kind = 'stl', onProgress = () => {} } = {}) {
  const files = [], made = [], left = [];
  const base = safeFilePart(design.name || design.text || 'design');
  sizes.forEach((size, i) => {
    const label = `${size} mm`;
    const r = runOne(M, design, { ...s, size }, product, design.name || base, kind);
    if (r.ok) { const file = partFileName(product, base, size, kind); files.push({ name: file, data: r.bytes }); made.push({ label, file, warnings: r.warnings }); } else left.push({ label, reasons: r.reasons });
    onProgress(i + 1, sizes.length);
  });
  files.push({ name: RUN_LIST_FILE, data: runReport(`sizes ${sizes.join(', ')} mm`, made, left, s, product) });
  return { bytes: zipStore(files), made, left };
}

// ---- worker.mjs
// CutterRun worker. The build prepends the manifold-3d import, so this file only uses the bundled modules and
// `ManifoldModule`. Typefaces are fetched from this site (the app folder); pictures are decoded here
// (createImageBitmap) and never leave the browser.
// Messages in:  {id, type: 'image', bytes, name}                 decode a picture and keep it for tracing
//               {id, type: 'trace', threshold, invert}            trace the kept picture into a design
//               {id, type: 'build', design, settings}             preview meshes and the report
//               {id, type: 'export', design, settings, kind}      'stl' | '3mf' of the current product
//               {id, type: 'fittest', settings}                   the fit test STL
//               {id, type: 'names', names, typeface, settings}    Pro: a name set ZIP
//               {id, type: 'sizes', design, sizes, settings}      Pro: one design at several sizes, ZIP
// Messages out: {type: 'ready'} once, then {id, ok, ...} per request ({id, progress, total} during a run).
const crManifold = ManifoldModule().then(m => { m.setup(); return m; });
crManifold.then(() => self.postMessage({ type: 'ready' }), error => self.postMessage({ type: 'fatal', error: String(error?.message || error) }));

const crFonts = new Map();
async function crFont(key) {
  if (crFonts.has(key)) return crFonts.get(key);
  const face = TYPEFACES.find(t => t.key === key);
  if (!face) throw new Error(`Unknown typeface: ${key}`);
  const res = await fetch(new URL(face.file, self.location.href));
  if (!res.ok) throw new Error(`The typeface ${face.name} could not be loaded (${res.status}).`);
  const f = parseFont(new Uint8Array(await res.arrayBuffer()));
  crFonts.set(key, f);
  return f;
}
// Text designs are laid out here; every other design arrives with its contours.
async function resolve(design) {
  const d = cleanDesign(design);
  if (d.kind !== 'text') return d;
  return textDesign(await crFont(d.typeface), d.text, d.typeface);
}

let picture = null; // {width, height, data, name, source: {width, height}, scaled}
async function decodePicture(bytes, name) {
  let bmp;
  try { bmp = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' }); } catch { throw new Error('The picture could not be read: the file is damaged or not a picture this browser can open (PNG, JPEG, GIF, WebP).'); }
  const size = traceSize(bmp.width, bmp.height);
  const canvas = new OffscreenCanvas(size.width, size.height), ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(bmp, 0, 0, size.width, size.height);
  const data = ctx.getImageData(0, 0, size.width, size.height).data;
  const out = { width: size.width, height: size.height, data, name, source: { width: bmp.width, height: bmp.height }, scaled: size.scaled };
  bmp.close();
  return out;
}

self.onmessage = async ({ data }) => {
  const { id } = data;
  let built = null;
  try {
    const M = await crManifold;
    const t0 = performance.now();
    if (data.type === 'image') {
      picture = await decodePicture(data.bytes, String(data.name || 'picture'));
      self.postMessage({ id, ok: true, width: picture.width, height: picture.height, source: picture.source, scaled: picture.scaled });
    } else if (data.type === 'trace') {
      if (!picture) throw new Error('Open a picture first.');
      const r = traceImage(picture, { threshold: data.threshold, invert: data.invert === true });
      if (!r.items.length) throw new Error('Nothing in the picture is darker than the threshold. Move the threshold or turn on "Light design on dark".');
      const name = picture.name.replace(/\.[a-z0-9]+$/i, '');
      self.postMessage({ id, ok: true, design: { kind: 'image', name, items: r.items, threshold: data.threshold, invert: data.invert === true }, loops: r.loops, specks: r.specks, width: r.width, height: r.height, scaled: picture.scaled });
    } else if (data.type === 'build') {
      const s = normalizeSettings(data.settings).settings;
      const design = await resolve(data.design);
      built = buildProduct(M, design, s, s.product);
      const meshes = built.problems.length ? [] : built.parts.map(p => ({ key: p.key, ...crMeshOf(p.solid) }));
      const transfer = meshes.flatMap(m => [m.positions.buffer, m.indices.buffer]);
      self.postMessage({ id, ok: true, meshes, parts: built.parts.map(p => ({ key: p.key, name: p.name, size: p.size, tris: p.solid.numTri(), status: p.solid.status() })), problems: built.problems, warnings: built.warnings, notes: built.notes, info: built.info, name: design.name, letters: design.letters ?? null, ms: Math.round(performance.now() - t0) }, transfer);
    } else if (data.type === 'export') {
      const s = normalizeSettings(data.settings).settings;
      const design = await resolve(data.design);
      built = buildProduct(M, design, s, s.product);
      if (built.problems.length || !built.parts.length) throw new Error(built.problems.join(' ') || 'Nothing to make.');
      const bytes = productBytes(built, data.kind, `${design.name} ${PRODUCT_INFO[s.product].label.toLowerCase()}`);
      self.postMessage({ id, ok: true, bytes, name: design.name }, [bytes.buffer]);
    } else if (data.type === 'fittest') {
      const r = fitTestBytes(M, normalizeSettings(data.settings).settings);
      self.postMessage({ id, ok: true, bytes: r.bytes, parts: r.parts }, [r.bytes.buffer]);
    } else if (data.type === 'names') {
      const s = normalizeSettings(data.settings).settings;
      const font = await crFont(data.typeface);
      const r = runNames(M, font, data.names, s, { typeface: data.typeface, onProgress: (done, total) => self.postMessage({ id, progress: done, total }) });
      self.postMessage({ id, ok: true, bytes: r.bytes, made: r.made, left: r.left, ms: Math.round(performance.now() - t0) }, [r.bytes.buffer]);
    } else if (data.type === 'sizes') {
      const s = normalizeSettings(data.settings).settings;
      const design = await resolve(data.design);
      const r = runSizes(M, design, data.sizes, s, { onProgress: (done, total) => self.postMessage({ id, progress: done, total }) });
      self.postMessage({ id, ok: true, bytes: r.bytes, made: r.made, left: r.left, ms: Math.round(performance.now() - t0) }, [r.bytes.buffer]);
    } else throw new Error(`Unknown request: ${data.type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error?.message || error) });
  } finally { built?.dispose(); }
};
