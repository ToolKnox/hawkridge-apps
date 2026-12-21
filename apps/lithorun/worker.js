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
// NameRun core: styles, text layout from a parsed TrueType font, name lists, plates and the
// style file. Pure functions (no DOM, no manifold): the worker and the tests share them.
// Units: mm. Text runs left to right along +x with the baseline at y = 0.

const NR_VERSION = '1.0.0';
const APP_NAME = 'NameRun';

const OWN_TYPEFACE = 'own';

const RANGES = Object.freeze({
  size: { min: 5, max: 40, step: 0.5, def: 12, label: 'Text size (capital height, mm)' },
  letterHeight: { min: 0.4, max: 6, step: 0.1, def: 3, label: 'Letters stand up (mm)' },
  inlayDepth: { min: 0.4, max: 5, step: 0.1, def: 1, label: 'Inlay depth (mm)' },
  baseThickness: { min: 1, max: 6, step: 0.1, def: 2, label: 'Base thickness (mm)' },
  margin: { min: 1, max: 10, step: 0.5, def: 2.5, label: 'Border around the letters (mm)' },
  ringHole: { min: 2, max: 10, step: 0.5, def: 4, label: 'Ring hole (mm)' },
  ringWall: { min: 1.2, max: 5, step: 0.1, def: 2, label: 'Ring wall (mm)' },
  spacing: { min: -1, max: 5, step: 0.1, def: 0, label: 'Extra letter spacing (mm)' },
  minStroke: { min: 0.3, max: 2, step: 0.05, def: 0.8, label: 'Thinnest line or gap (mm)' },
  bedW: { min: 50, max: 500, step: 1, def: 220, label: 'Bed width (mm)' },
  bedD: { min: 50, max: 500, step: 1, def: 220, label: 'Bed depth (mm)' },
  plateGap: { min: 1, max: 20, step: 0.5, def: 3, label: 'Space between tags (mm)' }
});
const CHOICES = Object.freeze({
  mode: ['raised', 'inlaid'],
  base: ['bar', 'outline'],
  ring: ['left', 'right', 'none']
});
const DEFAULT_NAME = 'Hawkridge';
const MAX_NAME_CHARS = 32;
const MAX_LIST_NAMES = 200;
const INLAY_FLOOR = 0.4; // base material left under an inlay (mm)
const DEFAULT_STYLE = Object.freeze({
  typeface: 'sans', mode: 'raised', base: 'bar', ring: 'left',
  ...Object.fromEntries(Object.entries(RANGES).map(([k, r]) => [k, r.def])),
  baseColor: '#E8E4DA', letterColor: '#2A241F'
});

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round = (x, step) => Math.round(x / step) * step;
const isColor = c => typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c);

// A style from user input or a file: every field present, in range, on its step.
function normalizeStyle(input = {}) {
  const s = { ...DEFAULT_STYLE };
  const notes = [];
  const src = input && typeof input === 'object' ? input : {};
  for (const [k, r] of Object.entries(RANGES)) {
    if (src[k] === undefined || src[k] === null || src[k] === '') continue;
    const x = Number(src[k]);
    if (!Number.isFinite(x)) { notes.push(`${r.label}: not a number, kept ${s[k]}.`); continue; }
    const v = Number(round(clamp(x, r.min, r.max), r.step).toFixed(4));
    if (Math.abs(v - x) > 1e-9) notes.push(`${r.label}: ${x} is outside ${r.min} to ${r.max} or off its ${r.step} step, used ${v}.`);
    s[k] = v;
  }
  for (const [k, list] of Object.entries(CHOICES)) if (list.includes(src[k])) s[k] = src[k];
  if (typeof src.typeface === 'string' && (src.typeface === OWN_TYPEFACE || TYPEFACES.some(t => t.key === src.typeface))) s.typeface = src.typeface;
  if (isColor(src.baseColor)) s.baseColor = src.baseColor.toUpperCase();
  if (isColor(src.letterColor)) s.letterColor = src.letterColor.toUpperCase();
  const maxInlay = Number((s.baseThickness - INLAY_FLOOR).toFixed(4));
  if (s.inlayDepth > maxInlay) { notes.push(`Inlay depth ${s.inlayDepth} mm leaves less than ${INLAY_FLOOR} mm of base, used ${maxInlay} mm.`); s.inlayDepth = maxInlay; }
  return { style: s, notes };
}

// Reasons a name cannot be made before any geometry is built (empty, too long, missing glyphs).
function nameProblems(font, name) {
  const n = cleanName(name);
  if (!n) return ['The name is empty.'];
  const out = [];
  if ([...n].length > MAX_NAME_CHARS) out.push(`The name is longer than ${MAX_NAME_CHARS} characters.`);
  const miss = missingChars(font, n);
  if (miss.length) out.push(`The typeface has no ${miss.map(c => `"${c}" (U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')})`).join(', ')}.`);
  // A character with a glyph but no outline would print as a gap (a broken or blank glyph).
  const blank = [];
  for (const ch of n) if (ch !== ' ' && !miss.includes(ch) && !blank.includes(ch) && !font.outline(font.glyphIndex(ch.codePointAt(0))).some(c => c.length >= 3)) blank.push(ch);
  if (blank.length) out.push(`The typeface has no outline for ${blank.map(c => `"${c}"`).join(', ')}.`);
  if (![...n].some(ch => ch !== ' ')) out.push('The name has no letters.');
  return out;
}

// Where the base, its spine and the ring go, from the letters' ink box. Coordinates as layoutText.
function tagPlan(layout, style) {
  const { ink } = layout, m = style.margin;
  const bar = { x0: ink.x0 - m, y0: ink.y0 - m, x1: ink.x1 + m, y1: ink.y1 + m, r: m };
  // The spine joins every letter (and every word) of an outline base along one strip.
  const cy = style.base === 'bar' ? (ink.y0 + ink.y1) / 2 : style.size * 0.4;
  const spineH = style.size * 0.3;
  const spine = { x0: ink.x0, x1: ink.x1, y0: cy - spineH / 2, y1: cy + spineH / 2 };
  let ring = null;
  if (style.ring !== 'none') {
    const rHole = style.ringHole / 2, rOuter = rHole + style.ringWall;
    // The hole stays half a wall clear of the base; the ring reaches half a wall into it.
    const cx = style.ring === 'left' ? bar.x0 - style.ringWall / 2 - rHole : bar.x1 + style.ringWall / 2 + rHole;
    ring = { cx, cy, rHole, rOuter };
  }
  return { bar, spine, ring, cy };
}

// ---- name lists -------------------------------------------------------------------------------
// One name per line (.txt) or the first column of a .csv (quoted fields allowed; a first row
// reading "name" or "names" is a header). Empty lines are skipped and counted; duplicates are
// kept (two orders for the same name need two tags) and counted.
function parseNameList(text, { csv = false } = {}) {
  const lines = String(text ?? '').replace(/^\ufeff/, '').split(/\r\n|\n|\r/);
  const names = [];
  let empty = 0, header = false;
  lines.forEach((line, i) => {
    let value = line;
    if (csv) value = firstCsvField(line);
    const clean = cleanName(value);
    if (csv && i === 0 && /^names?$/i.test(clean)) { header = true; return; }
    if (!clean) { if (i < lines.length - 1 || line.trim()) empty++; return; }
    names.push(clean);
  });
  const seen = new Map();
  for (const n of names) seen.set(n, (seen.get(n) || 0) + 1);
  const duplicates = [...seen].filter(([, c]) => c > 1).map(([n, c]) => ({ name: n, count: c }));
  return { names: names.slice(0, MAX_LIST_NAMES), total: names.length, over: Math.max(0, names.length - MAX_LIST_NAMES), empty, header, duplicates };
}
function firstCsvField(line) {
  const s = line.trim();
  if (s.startsWith('"')) {
    let out = '', i = 1;
    while (i < s.length) {
      if (s[i] === '"' && s[i + 1] === '"') { out += '"'; i += 2; continue; }
      if (s[i] === '"') break;
      out += s[i++];
    }
    return out;
  }
  const cut = s.search(/[,;\t]/);
  return cut < 0 ? s : s.slice(0, cut);
}

// File name for the n-th name of a run: "007-Anne-Marie.stl". The number keeps the order of the
// list and keeps duplicates apart.
function fileNameFor(index, name, ext) {
  const safe = cleanName(name).replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '-').replace(/^\.+/, '').slice(0, 60) || 'name';
  return `${String(index + 1).padStart(3, '0')}-${safe}.${ext}`;
}

// ---- style file -------------------------------------------------------------------------------
const STYLE_FILE_KIND = 'hawkridge-namerun-style';
function exportStyleFile({ style, name = '', saved = [] }) {
  return JSON.stringify({ kind: STYLE_FILE_KIND, version: 1, app: APP_NAME, appVersion: NR_VERSION, name: cleanName(name), style: normalizeStyle(style).style, saved: saved.map(s => ({ name: s.name, savedAt: s.savedAt || '', style: normalizeStyle(s.style).style })) }, null, 2) + '\n';
}
// Opening a style file never consults the plan: every saved style in it is restored.
function importStyleFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This is not a NameRun style file (not JSON).'); }
  if (!data || data.kind !== STYLE_FILE_KIND) throw new Error('This is not a NameRun style file.');
  if (data.version !== 1) throw new Error(`Style file version ${data.version} is newer than this app.`);
  const { style, notes } = normalizeStyle(data.style);
  const saved = Array.isArray(data.saved) ? data.saved.filter(s => s && typeof s.name === 'string' && s.name.trim()).map(s => ({ name: s.name.trim().slice(0, 60), savedAt: typeof s.savedAt === 'string' ? s.savedAt : '', style: normalizeStyle(s.style).style })) : [];
  return { style, notes, name: typeof data.name === 'string' ? cleanName(data.name) : '', saved };
}

function fmtMm(x, digits = 1) { return `${Number(x).toFixed(digits)} mm`; }

// ---- core.mjs
// LithoRun core: settings, the photo (sRGB decode, luminance, turn, mirror, crop, area-average
// sampling, brightness / contrast / gamma, histogram), the two thickness models, the grid the
// panel is built on, the triangle estimate and the limits. Pure functions: no DOM, no manifold;
// the worker, the page and the tests share them.
//
// Units: mm. Sources for every figure: data/lithorun/sources.json.
//   sRGB curve and luminance: W3C CSS Color 4 (CRD 2026-12-17), section 10.2.
//   Light through a wall: Beer-Lambert law, IUPAC Green Book 3rd ed. p. 36 note 17:
//     transmittance = exp(-alpha * l). LithoRun writes d = 1 / alpha (mm).

const LR_VERSION = '1.0.0';
const LR_APP = 'LithoRun';

// ---- figures from the standards (data/lithorun/sources.json "figures") ------------------------
const SRGB = Object.freeze({ break: 0.04045, slope: 12.92, offset: 0.055, scale: 1.055, exponent: 2.4 });
const LUMA = Object.freeze([0.21263900587151036, 0.715168678767756, 0.07219231536073371]);

// sRGB decode of one channel value in 0..1 (CSS Color 4, 10.2).
function srgbToLinear(c) {
  return c <= SRGB.break ? c / SRGB.slope : Math.pow((c + SRGB.offset) / SRGB.scale, SRGB.exponent);
}
// The inverse (CSS Color 4, section 19), for the brightness / contrast / gamma controls only.
function linearToSrgb(l) {
  return l <= 0.0031308 ? l * SRGB.slope : SRGB.scale * Math.pow(l, 1 / SRGB.exponent) - SRGB.offset;
}
// The 256 code values of an 8-bit channel as linear light.
const LINEAR_8BIT = (() => { const t = new Float64Array(256); for (let i = 0; i < 256; i++) t[i] = srgbToLinear(i / 255); return t; })();
// Relative luminance (linear) of one 8-bit RGBA pixel. Transparency is laid over white.
function pixelLight(r, g, b, a = 255) {
  const y = LUMA[0] * LINEAR_8BIT[r] + LUMA[1] * LINEAR_8BIT[g] + LUMA[2] * LINEAR_8BIT[b];
  if (a >= 255) return Math.min(1, y);
  const k = a / 255;
  return Math.min(1, k * y + (1 - k));
}

// ---- settings ---------------------------------------------------------------------------------
const LR_RANGES = Object.freeze({
  width: { min: 20, max: 250, step: 0.5, def: 100, label: 'Width (mm)' },
  height: { min: 20, max: 250, step: 0.5, def: 75, label: 'Height (mm)' },
  minWall: { min: 0.4, max: 3, step: 0.05, def: 0.8, label: 'Thinnest wall (mm)' },
  maxWall: { min: 1, max: 8, step: 0.05, def: 3, label: 'Thickest wall (mm)' },
  pitch: { min: 0.1, max: 1, step: 0.05, def: 0.25, label: 'Pixel pitch (mm)' },
  d: { min: 0.1, max: 5, step: 0.05, def: 0.6, label: 'd: mm of wall per factor e of light' },
  frame: { min: 0, max: 20, step: 0.5, def: 5, label: 'Frame width (mm)' },
  footDepth: { min: 10, max: 60, step: 1, def: 25, label: 'Foot depth (mm)' },
  footHeight: { min: 2, max: 10, step: 0.5, def: 3, label: 'Foot height (mm)' },
  radius: { min: 20, max: 500, step: 1, def: 80, label: 'Radius (mm)' },
  angle: { min: 20, max: 180, step: 1, def: 90, label: 'Angle (degrees)' },
  brightness: { min: -0.5, max: 0.5, step: 0.01, def: 0, label: 'Brightness' },
  contrast: { min: 0.2, max: 3, step: 0.05, def: 1, label: 'Contrast' },
  gamma: { min: 0.3, max: 3, step: 0.05, def: 1, label: 'Gamma' },
  cropZoom: { min: 1, max: 8, step: 0.05, def: 1, label: 'Crop zoom' },
  cropX: { min: 0, max: 1, step: 0.01, def: 0.5, label: 'Crop centre, across' },
  cropY: { min: 0, max: 1, step: 0.01, def: 0.5, label: 'Crop centre, down' },
  stripSteps: { min: 8, max: 12, step: 1, def: 10, label: 'Steps on the test strip' },
  textSize: { min: 2, max: 10, step: 0.5, def: 5, label: 'Order text size (capital height, mm)' },
  bedW: { min: 50, max: 500, step: 1, def: 220, label: 'Bed width (mm)' },
  bedD: { min: 50, max: 500, step: 1, def: 220, label: 'Bed depth (mm)' },
  plateGap: { min: 1, max: 20, step: 0.5, def: 4, label: 'Space between parts (mm)' }
});
const LR_CHOICES = Object.freeze({
  shape: ['flat', 'curved'],
  model: ['light', 'linear'],
  side: ['inside', 'outside'],
  curveBy: ['radius', 'angle'],
  turn: [0, 90, 180, 270],
  output: ['zip', 'lying', 'standing']
});
const LR_FLAGS = Object.freeze(['foot', 'mirror']);
const MIN_WALL_GAP = 0.4;     // thickest wall at least this much above the thinnest
const MIN_PICTURE = 5;        // the picture inside the frame is at least 5 mm each way
const MAX_TRIANGLES = 1500000; // hard limit (about 75 MB of binary STL)
const MAX_IMAGE_PIXELS = 100000000;
const DECODE_LONG_SIDE = 4096;
const TEXT_DEPTH = 0.6;
const TEXT_MIN_LINE = 0.45;
const TEXT_MARGIN = 0.75;     // room left round the order text inside the frame or on the foot
const MAX_ORDERS = 100;
const FREE_SETTINGS_LIMIT = 3;

const LR_DEFAULTS = Object.freeze({
  shape: 'flat', model: 'light', side: 'inside', curveBy: 'radius', turn: 0, output: 'zip',
  foot: false, mirror: false,
  ...Object.fromEntries(Object.entries(LR_RANGES).map(([k, r]) => [k, r.def]))
});

const lrClamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const onStep = (x, step) => Number((Math.round(x / step) * step).toFixed(6));

// Settings from user input or a file: every field present, in range, on its step, and
// consistent (thickest wall above the thinnest, frame leaves a picture, arc at most a half circle).
function normalizeSettings(input = {}) {
  const s = { ...LR_DEFAULTS };
  const notes = [];
  const src = input && typeof input === 'object' ? input : {};
  for (const [k, r] of Object.entries(LR_RANGES)) {
    if (src[k] === undefined || src[k] === null || src[k] === '') continue;
    const x = Number(src[k]);
    if (!Number.isFinite(x)) { notes.push(`${r.label}: not a number, kept ${s[k]}.`); continue; }
    const v = onStep(lrClamp(x, r.min, r.max), r.step);
    if (Math.abs(v - x) > 1e-9) notes.push(`${r.label}: ${x} is outside ${r.min} to ${r.max} or off its ${r.step} step, used ${v}.`);
    s[k] = v;
  }
  for (const [k, list] of Object.entries(LR_CHOICES)) {
    const v = k === 'turn' ? Number(src[k]) : src[k];
    if (list.includes(v)) s[k] = v;
  }
  for (const k of LR_FLAGS) if (typeof src[k] === 'boolean') s[k] = src[k];
  if (s.maxWall < s.minWall + MIN_WALL_GAP - 1e-9) {
    const v = onStep(Math.min(LR_RANGES.maxWall.max, s.minWall + MIN_WALL_GAP), 0.05);
    notes.push(`The thickest wall must be at least ${MIN_WALL_GAP} mm above the thinnest: used ${v} mm.`);
    s.maxWall = v;
  }
  const bottomExtra = s.shape === 'flat' && s.foot ? s.footHeight : 0;
  const maxFrameW = (s.width - MIN_PICTURE) / 2, maxFrameH = (s.height - MIN_PICTURE - bottomExtra) / 2;
  const maxFrame = Math.max(0, Math.floor(Math.min(maxFrameW, maxFrameH) * 2) / 2);
  if (s.frame > maxFrame) { notes.push(`A ${s.frame} mm frame leaves less than ${MIN_PICTURE} mm of picture: used ${maxFrame} mm.`); s.frame = maxFrame; }
  if (s.shape === 'curved') {
    if (s.curveBy === 'radius' && s.width / s.radius > Math.PI + 1e-12) {
      const r = Math.ceil(s.width / Math.PI);
      notes.push(`A ${s.width} mm wide panel on a ${s.radius} mm radius is more than a half circle: used a ${r} mm radius.`);
      s.radius = r;
    }
    if (s.curveBy === 'angle' && s.width / (s.angle * Math.PI / 180) < LR_RANGES.radius.min - 1e-9) {
      const a = Math.floor(s.width / LR_RANGES.radius.min * 180 / Math.PI);
      notes.push(`A ${s.width} mm wide panel bent by ${s.angle} degrees has a radius under ${LR_RANGES.radius.min} mm: used ${a} degrees.`);
      s.angle = a;
    }
  }
  return { settings: s, notes };
}

// The curve of a curved panel: picture-surface radius R and arc angle theta (radians).
function curve(s) {
  if (s.curveBy === 'angle') { const theta = s.angle * Math.PI / 180; return { R: s.width / theta, theta }; }
  return { R: s.radius, theta: s.width / s.radius };
}

// ---- the panel's grid --------------------------------------------------------------------------
// The picture is sampled at nx x ny points; each point is the centre of one sample cell and is a
// vertex of the relief. Around it: the frame (at the thickest wall) and, on a flat panel with a
// foot, the foot's height under the bottom frame bar.
//   u: across the panel (mm, along the arc at the picture surface for a curved panel), 0..width
//   z: up, 0..height
function panelLayout(s) {
  const f = s.frame;
  const bottom = f + (s.shape === 'flat' && s.foot ? s.footHeight : 0);
  const picW = s.width - 2 * f, picH = s.height - f - bottom;
  const nx = Math.max(1, Math.round(picW / s.pitch)), ny = Math.max(1, Math.round(picH / s.pitch));
  const px = picW / nx, py = picH / ny;
  // u positions: frame columns at both ends of the frame (a curved frame is split so that no
  // facet is wider than the pitch), the pixel centres, and the outer edges.
  const us = [], uFrame = [];
  const span = (a, b) => { const k = s.shape === 'curved' ? Math.max(1, Math.ceil((b - a) / s.pitch - 1e-9)) : 1; for (let i = 0; i <= k; i++) { us.push(i === k ? b : a + (b - a) * i / k); uFrame.push(true); } };
  if (f > 0) span(0, f); else { us.push(0); uFrame.push(false); }
  for (let i = 0; i < nx; i++) { us.push(f + (i + 0.5) * px); uFrame.push(false); }
  if (f > 0) span(s.width - f, s.width); else { us.push(s.width); uFrame.push(false); }
  const zs = [], zFrame = [];
  if (bottom > 0) { zs.push(0, bottom); zFrame.push(true, true); } else { zs.push(0); zFrame.push(false); }
  for (let j = ny - 1; j >= 0; j--) { zs.push(bottom + (ny - 1 - j + 0.5) * py); zFrame.push(false); }
  if (f > 0) { zs.push(s.height - f, s.height); zFrame.push(true, true); } else { zs.push(s.height); zFrame.push(false); }
  return { nx, ny, px, py, picW, picH, frame: f, bottom, us, zs, uFrame, zFrame };
}
// Pixel (i, j) of the sampled picture (j = 0 is the top row) sits at column / row of the grid:
function pixelCentre(layout, i, j) {
  return { u: layout.frame + (i + 0.5) * layout.px, z: layout.bottom + (layout.ny - 1 - j + 0.5) * layout.py };
}

// Triangles of the relief mesh for a grid of n columns and m rows (see relief.mjs).
function reliefTriangles(n, m) { return 2 * (n - 1) * (m - 1) + 2 * (n - 3) + 2 * m + 4 * (m - 1) + 4 * (n - 1); }
function estimate(s) {
  const L = panelLayout(s);
  const tris = reliefTriangles(L.us.length, L.zs.length) + (s.shape === 'flat' && s.foot ? 12 : 0);
  return { tris, bytes: 84 + 50 * tris, nx: L.nx, ny: L.ny, over: tris > MAX_TRIANGLES };
}
// What to lower when the panel is over the hard limit.
function limitAdvice(s) {
  const e = estimate(s);
  if (!e.over) return '';
  const scale = Math.sqrt(e.tris / MAX_TRIANGLES);
  const pitch = Math.min(LR_RANGES.pitch.max, Math.ceil(s.pitch * scale * 20) / 20);
  return `This panel needs ${e.tris.toLocaleString('en')} triangles; the limit is ${MAX_TRIANGLES.toLocaleString('en')}. Raise the pixel pitch to ${pitch} mm or more, or make the panel smaller.`;
}

// ---- the photo ---------------------------------------------------------------------------------
// img: {width, height, data: RGBA bytes}. Linear relative luminance per pixel.
function lightImage(img) {
  const { width: w, height: h, data } = img;
  const out = new Float32Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) out[i] = pixelLight(data[p], data[p + 1], data[p + 2], data[p + 3]);
  return { width: w, height: h, light: out };
}
// Turn (clockwise, degrees) and mirror (left-right, after turning).
function orient(li, turn = 0, mirror = false) {
  const { width: w, height: h, light } = li;
  const swap = turn === 90 || turn === 270;
  const W = swap ? h : w, H = swap ? w : h;
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = mirror ? W - 1 - x : x;
    let sx, sy;
    if (turn === 90) { sx = y; sy = h - 1 - X; }
    else if (turn === 180) { sx = w - 1 - X; sy = h - 1 - y; }
    else if (turn === 270) { sx = w - 1 - y; sy = X; }
    else { sx = X; sy = y; }
    out[y * W + x] = light[sy * w + sx];
  }
  return { width: W, height: H, light: out };
}
// The crop rectangle (in pixels of the oriented image) with the picture's aspect ratio.
function cropRect(W, H, aspect, zoom = 1, cx = 0.5, cy = 0.5) {
  let cw, ch;
  if (W / H > aspect) { ch = H; cw = H * aspect; } else { cw = W; ch = W / aspect; }
  cw /= zoom; ch /= zoom;
  const x0 = lrClamp(cx * W - cw / 2, 0, W - cw), y0 = lrClamp(cy * H - ch / 2, 0, H - ch);
  return { x0, y0, w: cw, h: ch };
}
// Area averaging: the cell of output sample (i, j) covers [x0 + i*w/nx, x0 + (i+1)*w/nx] and the
// same down; each source pixel counts by the area it shares with the cell (in linear light).
function axisWeights(start, length, n, size) {
  const out = [];
  const step = length / n;
  for (let i = 0; i < n; i++) {
    const a = start + i * step, b = a + step, list = [];
    for (let p = Math.floor(a); p < Math.min(size, Math.ceil(b)); p++) {
      const wgt = Math.min(b, p + 1) - Math.max(a, p);
      if (wgt > 1e-12) list.push([p, wgt / step]);
    }
    out.push(list);
  }
  return out;
}
function sampleArea(li, rect, nx, ny) {
  const { width: W, height: H, light } = li;
  const wx = axisWeights(rect.x0, rect.w, nx, W), wy = axisWeights(rect.y0, rect.h, ny, H);
  const rows = new Float64Array(H * nx);
  for (let y = 0; y < H; y++) for (let i = 0; i < nx; i++) { let s = 0; for (const [p, w] of wx[i]) s += light[y * W + p] * w; rows[y * nx + i] = s; }
  const out = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let s = 0; for (const [p, w] of wy[j]) s += rows[p * nx + i] * w; out[j * nx + i] = Math.min(1, Math.max(0, s)); }
  return out;
}
// Brightness, contrast and gamma act on the displayed (sRGB-encoded) value, as a photo editor's do.
function adjustLight(L, s) {
  if (s.brightness === 0 && s.contrast === 1 && s.gamma === 1) return L;
  const out = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) {
    let e = linearToSrgb(L[i]);
    e = lrClamp((e - 0.5) * s.contrast + 0.5 + s.brightness, 0, 1);
    e = Math.pow(e, 1 / s.gamma);
    out[i] = e >= 1 ? 1 : e <= 0 ? 0 : srgbToLinear(e);
  }
  return out;
}
// Histogram of the displayed value (sRGB-encoded) in `bins` bins.
function histogram(L, bins = 64) {
  const h = new Uint32Array(bins);
  for (const l of L) h[Math.min(bins - 1, Math.floor(linearToSrgb(l) * bins))]++;
  return Array.from(h);
}
// Photo -> the picture's relative light at each sample, top row first.
function samplePhoto(img, s) {
  const L = panelLayout(s);
  const o = orient(lightImage(img), s.turn, s.mirror);
  const rect = cropRect(o.width, o.height, L.picW / L.picH, s.cropZoom, s.cropX, s.cropY);
  const light = adjustLight(sampleArea(o, rect, L.nx, L.ny), s);
  return { nx: L.nx, ny: L.ny, light, rect, source: { width: o.width, height: o.height }, perSample: rect.w / L.nx };
}

// ---- the two thickness models ------------------------------------------------------------------
// Even light steps (Beer-Lambert): the light through the wall relative to the thinnest wall is
// exp(-(t - tmin) / d); the wall that lets through relative light L is tmin + d ln(1/L), cut off at
// the thickest wall. Even thickness steps: t falls in a straight line with the pixel's value v, the
// sRGB-encoded light (linearToSrgb(L); a grey pixel gives v = pixel / 255), from black (thickest) to
// white (thinnest). Sampling and averaging stay in linear light; only this model encodes L again.
function thickness(L, s) {
  const lo = s.minWall, hi = s.maxWall;
  if (!(L > 0)) return hi;
  if (L >= 1) return lo;
  if (s.model === 'linear') return hi - (hi - lo) * linearToSrgb(L);
  return Math.min(hi, lo + s.d * Math.log(1 / L));
}
// The light that passes a wall of thickness t, relative to the thinnest wall (the law above).
function lightThrough(t, s) { return Math.exp(-(t - s.minWall) / s.d); }
function thicknessGrid(light, s) {
  const out = new Float32Array(light.length);
  for (let i = 0; i < light.length; i++) out[i] = thickness(light[i], s);
  return out;
}

// Wall at every grid vertex (row-major, row 0 = bottom z): the frame at the thickest wall, the
// picture from the samples, a picture edge without frame copies its nearest sample.
function gridThickness(layout, T, s) {
  const n = layout.us.length, m = layout.zs.length, out = new Float32Array(n * m);
  const colPix = layout.us.map((u, c) => (layout.uFrame[c] ? -1 : Math.min(layout.nx - 1, Math.max(0, Math.floor((u - layout.frame) / layout.px)))));
  const rowPix = layout.zs.map((z, r) => (layout.zFrame[r] ? -1 : Math.min(layout.ny - 1, Math.max(0, layout.ny - 1 - Math.floor((z - layout.bottom) / layout.py)))));
  for (let r = 0; r < m; r++) for (let c = 0; c < n; c++) {
    out[r * n + c] = colPix[c] < 0 || rowPix[r] < 0 ? s.maxWall : T[rowPix[r] * layout.nx + colPix[c]];
  }
  return out;
}

// ---- image files -------------------------------------------------------------------------------
// What a file is, from its first bytes (never from its name): JPEG, PNG or WebP with its size,
// or a refusal. An SVG, a GIF, a text file are refused.
function sniffImage(bytes) {
  const b = bytes, n = b.length;
  const u16 = i => (b[i] << 8) | b[i + 1], u32 = i => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const le16 = i => b[i] | (b[i + 1] << 8), le24 = i => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  if (n >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: 'png', width: u32(16), height: u32(20) };
  if (n >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < n) {
      if (b[i] !== 0xff) return { error: 'The JPEG file is damaged.' };
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = u16(i + 2);
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'jpeg', width: u16(i + 7), height: u16(i + 5) };
      if (m === 0xda || m === 0xd9) break;
      i += 2 + len;
    }
    return { error: 'The JPEG file has no image size in its first part; it may be damaged or cut short.' };
  }
  if (n >= 30 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === 'VP8 ') return { type: 'webp', width: le16(26) & 0x3fff, height: le16(28) & 0x3fff };
    if (kind === 'VP8L') { const v = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0; return { type: 'webp', width: (v & 0x3fff) + 1, height: ((v >>> 14) & 0x3fff) + 1 }; }
    if (kind === 'VP8X') return { type: 'webp', width: le24(24) + 1, height: le24(27) + 1 };
    return { error: 'The WebP file is of a kind this page does not read.' };
  }
  const head = new TextDecoder().decode(b.subarray(0, Math.min(n, 512))).trimStart().toLowerCase();
  if (head.startsWith('<svg') || head.startsWith('<?xml') || head.includes('<svg')) return { error: 'SVG drawings are not read: open a JPG, PNG or WebP photo.' };
  return { error: 'This is not a JPG, PNG or WebP image.' };
}
function checkImageSize(info) {
  if (info.error) return info.error;
  if (!(info.width > 0 && info.height > 0)) return 'The image has no size.';
  if (info.width * info.height > MAX_IMAGE_PIXELS) return `The image is ${(info.width * info.height / 1e6).toFixed(0)} megapixels; the limit is ${MAX_IMAGE_PIXELS / 1e6}. Scale it down first.`;
  return '';
}
// The browser's decoded size when a photo is first scaled down to DECODE_LONG_SIDE on its long side.
function decodeSize(w, h) {
  const k = Math.min(1, DECODE_LONG_SIDE / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)), scaled: k < 1 };
}

// ---- orders ------------------------------------------------------------------------------------
// The order text from a photo's file name: the name without its extension, cleaned as NameRun
// cleans a name (control characters out, single spaces), at most 32 characters.
function orderTextFromFile(name) {
  return cleanName(String(name ?? '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[_]+/g, ' ')).slice(0, 32);
}
// Order texts pasted one per line (NameRun's list reader), given to the photos in list order.
function orderTextsFromList(text) { return parseNameList(text).names.map(n => n.slice(0, 32)); }
function orderFileName(index, text, ext = 'stl') { return fileNameFor(index, text || 'order', ext); }

// ---- project file ------------------------------------------------------------------------------
const PROJECT_KIND = 'hawkridge-lithorun-project';
// photo: optional {name, type, base64}; saved only when the user ticks it.
function exportProject({ settings, saved = [], photo = null }) {
  const data = { kind: PROJECT_KIND, version: 1, app: LR_APP, appVersion: LR_VERSION, settings: normalizeSettings(settings).settings, saved: saved.map(x => ({ name: x.name, savedAt: x.savedAt || '', settings: normalizeSettings(x.settings).settings })) };
  if (photo) data.photo = { name: String(photo.name).slice(0, 200), type: photo.type, base64: photo.base64 };
  return JSON.stringify(data, null, 2) + '\n';
}
function importProject(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This is not a LithoRun project file (not JSON).'); }
  if (!data || data.kind !== PROJECT_KIND) throw new Error('This is not a LithoRun project file.');
  if (data.version !== 1) throw new Error(`Project file version ${data.version} is newer than this app.`);
  const { settings, notes } = normalizeSettings(data.settings);
  const saved = Array.isArray(data.saved) ? data.saved.filter(x => x && typeof x.name === 'string' && x.name.trim()).map(x => ({ name: x.name.trim().slice(0, 60), savedAt: typeof x.savedAt === 'string' ? x.savedAt : '', settings: normalizeSettings(x.settings).settings })) : [];
  let photo = null;
  if (data.photo && typeof data.photo.base64 === 'string' && ['image/jpeg', 'image/png', 'image/webp'].includes(data.photo.type)) photo = { name: String(data.photo.name || 'photo'), type: data.photo.type, base64: data.photo.base64 };
  return { settings, notes, saved, photo };
}
// Size of the project file with the photo inside (base64: 4 bytes for every 3).
function projectPhotoBytes(photoBytes) { return Math.ceil(photoBytes / 3) * 4; }

function lrMm(x, digits = 2) { return `${Number(x).toFixed(digits)} mm`; }

// ---- sample.mjs
// The sample picture on the page and in the screenshots, drawn by our own code (no photo from
// anywhere, no person): a window at dusk with a hill, a lit house, a moon and a tree. Light and
// dark areas, soft gradients and hard edges, so both thickness models show their difference.
function sampleScene(w = 800, h = 600) {
  const data = new Uint8ClampedArray(w * h * 4);
  const moon = [0.72 * w, 0.26 * h, 0.09 * h];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    let g = 40 + 150 * (1 - v);                                                  // sky, brighter at the top
    const dm = Math.hypot(x - moon[0], y - moon[1]);
    if (dm < moon[2]) g = 250; else g += 60 * Math.exp(-(((dm - moon[2]) / (0.08 * h)) ** 2)); // moon and its glow
    const hill = 0.62 + 0.08 * Math.sin(u * 5.5 + 0.6) + 0.03 * Math.sin(u * 17);
    if (v > hill) g = 25 + 35 * (v - hill) / (1 - hill);                         // dark hill
    if (u > 0.18 && u < 0.38 && v > 0.48 && v < 0.66) g = 70;                    // house
    if (v > 0.36 && v <= 0.48 && Math.abs(u - 0.28) < (v - 0.36) * 0.9) g = 55;   // roof
    if ((u > 0.22 && u < 0.26 || u > 0.30 && u < 0.34) && v > 0.52 && v < 0.58) g = 235; // lit windows
    const tx = 0.12, trunk = Math.abs(u - tx) < 0.008 && v > 0.5;                // tree
    const crown = Math.hypot((u - tx) * 1.4, v - 0.46) < 0.08;
    if (trunk || crown) g = 18;
    const o = (y * w + x) * 4;
    data[o] = data[o + 1] = data[o + 2] = Math.max(0, Math.min(255, Math.round(g))); data[o + 3] = 255;
  }
  return { width: w, height: h, data };
}

// ---- relief.mjs
// LithoRun relief mesh: our own code, no library. A panel is the solid between the picture
// surface (w = 0) and the relief (w = wall thickness), over the grid of panelLayout():
//   u across (mm along the picture surface), z up, w the wall, towards the light.
// Flat:            x = u, y = w, z = z. The viewer is at -y and looks towards +y: their right is
//                  +x and their up is +z, so the picture reads as drawn. The light is at +y.
// Curved, inside:  the picture surface is a cylinder of radius R about the z axis; the viewer is
//                  inside (at the axis) and looks out through the panel towards +y; the relief
//                  grows outwards (r = R + w) to the light outside. phi = (u - W/2) / R, so the
//                  viewer's right (+x) is increasing u.
// Curved, outside: the viewer is outside at +y and looks in towards the axis; the relief grows
//                  inwards (r = R - w) to a light inside. phi = -(u - W/2) / R (the viewer's right
//                  is -x).
// The part stands upright as it is printed (z up), moved so its bounding box starts at 0, 0, 0.
//
// Faces (every quad is two triangles; no vertex is used twice at one position, so the mesh is
// closed and one piece by construction, and the tests check that on the exported file):
//   relief:   the full grid, one vertex at every pixel centre and frame column;
//   picture:  the same columns, but only the bottom and top rows plus the full left and right
//             edges (a flat or cylindrical face needs no inner vertices); its first and last
//             column are fans, the others one quad each;
//   sides:    left, right, bottom and top walls joining the two.

function mapper(s) {
  if (s.shape !== 'curved') return (u, z, w) => [u, w, z];
  const { R } = curve(s), half = s.width / 2;
  if (s.side === 'outside') return (u, z, w) => { const phi = -(u - half) / R, r = R - w; return [r * Math.sin(phi), r * Math.cos(phi), z]; };
  return (u, z, w) => { const phi = (u - half) / R, r = R + w; return [r * Math.sin(phi), r * Math.cos(phi), z]; };
}

// Builds the mesh from the grid (layout) and the wall at every grid vertex (gridT, row 0 = bottom).
function buildRelief(s, layout, gridT) {
  const { us, zs } = layout;
  const n = us.length, m = zs.length;
  if (n < 3 || m < 2) throw new Error('The grid is too small.');
  const map = mapper(s);
  const nv = n * m + 2 * n + 2 * (m - 2);
  const pos = new Float64Array(nv * 3);
  let v = 0;
  const add = (u, z, w) => { const p = map(u, z, w); pos[v * 3] = p[0]; pos[v * 3 + 1] = p[1]; pos[v * 3 + 2] = p[2]; return v++; };
  // relief vertices
  const R = (r, c) => r * n + c;
  for (let r = 0; r < m; r++) for (let c = 0; c < n; c++) add(us[c], zs[r], gridT[r * n + c]);
  // picture-surface vertices: bottom row, top row, inner left and right edges
  const Sb = us.map(u => add(u, zs[0], 0)), St = us.map(u => add(u, zs[m - 1], 0));
  const L = [Sb[0]], Rt = [Sb[n - 1]];
  for (let r = 1; r < m - 1; r++) L.push(add(us[0], zs[r], 0));
  for (let r = 1; r < m - 1; r++) Rt.push(add(us[n - 1], zs[r], 0));
  L.push(St[0]); Rt.push(St[n - 1]);

  const tris = [];
  const tri = (a, b, c) => tris.push(a, b, c);
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  // Orientation is written for the (u, z, w) frame, outward normals; flipped below if the map
  // turns it over (it does for all three shapes).
  for (let r = 0; r < m - 1; r++) for (let c = 0; c < n - 1; c++) quad(R(r, c), R(r, c + 1), R(r + 1, c + 1), R(r + 1, c));          // relief, +w
  for (let c = 1; c < n - 2; c++) quad(Sb[c], St[c], St[c + 1], Sb[c + 1]);                                                         // picture, -w
  for (let r = 0; r < m - 1; r++) tri(Sb[1], L[r], L[r + 1]);                                                                        // first column fan
  tri(Sb[1], L[m - 1], St[1]);
  for (let r = m - 1; r > 0; r--) tri(St[n - 2], Rt[r], Rt[r - 1]);                                                                  // last column fan
  tri(St[n - 2], Rt[0], Sb[n - 2]);
  for (let r = 0; r < m - 1; r++) quad(L[r], R(r, 0), R(r + 1, 0), L[r + 1]);                                                       // left wall, -u
  for (let r = 0; r < m - 1; r++) quad(Rt[r], Rt[r + 1], R(r + 1, n - 1), R(r, n - 1));                                              // right wall, +u
  for (let c = 0; c < n - 1; c++) quad(Sb[c], Sb[c + 1], R(0, c + 1), R(0, c));                                                      // bottom, -z
  for (let c = 0; c < n - 1; c++) quad(St[c], R(m - 1, c), R(m - 1, c + 1), St[c + 1]);                                              // top, +z
  const indices = new Uint32Array(tris);
  if (signedVolume(pos, indices) < 0) for (let t = 0; t < indices.length; t += 3) { const x = indices[t + 1]; indices[t + 1] = indices[t + 2]; indices[t + 2] = x; }
  // Stand it on the bed at the origin.
  const min = [Infinity, Infinity, Infinity];
  for (let i = 0; i < nv; i++) for (let j = 0; j < 3; j++) if (pos[i * 3 + j] < min[j]) min[j] = pos[i * 3 + j];
  const positions = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) for (let j = 0; j < 3; j++) positions[i * 3 + j] = pos[i * 3 + j] - min[j];
  return { positions, indices, shift: min.map(x => -x) };
}

function signedVolume(p, I) {
  let vol = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    vol += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return vol / 6;
}

// One panel from the sampled picture's walls (T: ny x nx, top row first).
function panelMesh(s, T) {
  const layout = panelLayout(s);
  const gridT = gridThickness(layout, T, s);
  return { ...buildRelief(s, layout, gridT), layout, gridT };
}

// ---- parts.mjs
// LithoRun parts with manifold-3d (`M`, initialised): the foot of a flat panel, the order text
// engraved on the light side, and the thickness test strip. The relief itself is our own mesh
// (relief.mjs); manifold-3d only joins the foot and cuts text. Text comes from NameRun's shared
// text code (apps/shared/text.mjs): layout from the TrueType outlines and the thinnest-line check.
//
// Where the order text goes (the side the light comes from, so it does not cross the picture):
//   flat with a foot:     the top of the foot behind the panel, read from behind, looking down;
//   flat without a foot:  the light side of the frame's lower edge, read from behind;
//   curved:               the light side of the frame's lower edge, along the arc, read from the
//                         light side.
// A text that cannot be made readable (lines under 0.45 mm, or no room) is reported, never shrunk.

const STRIP = Object.freeze({ stepWidth: 14, stepHeight: 20, barHeight: 8, textSize: 4.5 });

function toManifold(M, mesh) {
  return new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices }));
}
// Plain indexed mesh {positions: Float32Array, indices: Uint32Array}.
function lrMeshOf(manifold) {
  const mesh = manifold.getMesh();
  const n = mesh.vertProperties.length / mesh.numProp;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) positions[i * 3 + j] = mesh.vertProperties[i * mesh.numProp + j];
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}
function moveToOrigin(manifold) {
  const b = manifold.boundingBox();
  return manifold.translate([-b.min[0], -b.min[1], -b.min[2]]);
}

// The order text as a 2D cross-section, checked: ink box, problems.
function orderText2d(M, font, text, size) {
  const out = { problems: [], section: null, layout: null };
  if (!text) return out;
  let layout;
  try { layout = layoutText(font, text, { size, spacing: 0 }); } catch (e) { out.problems.push(`Order text "${text}": ${e.message}`); return out; }
  const section = M.CrossSection.nonZero(layout.contours);
  const { thin } = strokeCheck(M, section, layout, TEXT_MIN_LINE);
  if (thin.length) { out.problems.push(`Order text "${text}": lines thinner than ${TEXT_MIN_LINE} mm in ${thin.map(c => `"${c}"`).join(', ')} at ${size} mm. Raise the text size or the frame.`); section.delete(); return out; }
  out.section = section; out.layout = layout;
  return out;
}

// Where the text fits: {room: [along, across] in mm, place(u, v, w) -> [x, y, z] in the relief's
// coordinates (before the final move), depth}. `w` runs 0..depth + 1 from inside the wall out.
function textPlace(s, layout) {
  const depth = Math.min(TEXT_DEPTH, s.maxWall - s.minWall);
  const tmax = s.maxWall;
  if (s.shape === 'flat' && s.foot) {
    const yc = tmax / 2, back = yc + s.footDepth / 2;
    const room = [s.width - 2 * TEXT_MARGIN, back - tmax - 2 * TEXT_MARGIN];
    const cx = s.width / 2, cy = (tmax + back) / 2, z0 = s.footHeight - depth;
    return { depth, where: 'the top of the foot, behind the panel', room, place: (u, v, w) => [cx - u, cy - v, z0 + w] };
  }
  const bar = layout.bottom;
  if (s.shape === 'flat') {
    const room = [s.width - 2 * TEXT_MARGIN, bar - 2 * TEXT_MARGIN];
    const cx = s.width / 2, cz = bar / 2, y0 = tmax - depth;
    return { depth, where: 'the light side of the frame’s lower edge', room, place: (u, v, w) => [cx - u, y0 + w, cz + v] };
  }
  const { R } = curve(s), cz = bar / 2;
  if (s.side === 'outside') {
    const Rl = R - tmax;
    const room = [s.width * Rl / R - 2 * TEXT_MARGIN, bar - 2 * TEXT_MARGIN];
    return { depth, where: 'the light side (inside) of the frame’s lower edge', room, place: (u, v, w) => { const phi = u / Rl, r = Rl + depth - w; return [r * Math.sin(phi), r * Math.cos(phi), cz + v]; } };
  }
  const Rl = R + tmax;
  const room = [s.width * Rl / R - 2 * TEXT_MARGIN, bar - 2 * TEXT_MARGIN];
  return { depth, where: 'the light side (outside) of the frame’s lower edge', room, place: (u, v, w) => { const phi = -u / Rl, r = Rl - depth + w; return [r * Math.sin(phi), r * Math.cos(phi), cz + v]; } };
}

// A whole lithophane part. T: the sampled walls (ny x nx, top row first).
// Returns {mesh, problems, text: {where, depth, area} | null}. Without a foot and a text it is
// our relief mesh as built; otherwise manifold-3d joins the foot and cuts the text.
function buildPart(M, s, T, { text = '', font = null } = {}) {
  const layout = panelLayout(s);
  const relief = buildRelief(s, layout, gridThickness(layout, T, s));
  const out = { problems: [], text: null, layout };
  const wantText = !!text;
  if (!(s.shape === 'flat' && s.foot) && !wantText) { out.mesh = { positions: relief.positions, indices: relief.indices }; return out; }
  const bag = [];
  const k = o => { bag.push(o); return o; };
  try {
    // relief positions were moved so the box starts at 0; work in those coordinates
    let part = k(toManifold(M, relief));
    if (part.status() !== 'NoError') throw new Error(`The relief mesh was refused: ${part.status()}`);
    if (s.shape === 'flat' && s.foot) {
      const yc = s.maxWall / 2; // the flat picture surface is at y = 0, the foot centred under the wall
      const foot = k(k(M.Manifold.cube([s.width, s.footDepth, s.footHeight])).translate([0, yc - s.footDepth / 2, 0]));
      part = k(M.Manifold.union([part, foot]));
    }
    if (wantText) {
      if (!font) throw new Error('No typeface for the order text.');
      const t2 = orderText2d(M, font, text, s.textSize);
      if (t2.section) bag.push(t2.section);
      out.problems.push(...t2.problems);
      if (!t2.problems.length) {
        const place = textPlace(s, layout);
        const ink = t2.layout.ink, iw = ink.x1 - ink.x0, ih = ink.y1 - ink.y0;
        if (iw > place.room[0] + 1e-9 || ih > place.room[1] + 1e-9) {
          out.problems.push(`Order text "${text}" is ${lrMm(iw, 1)} long and ${lrMm(ih, 1)} high; ${place.where} has room for ${lrMm(Math.max(0, place.room[0]), 1)} by ${lrMm(Math.max(0, place.room[1]), 1)}. Shorten the text, lower the text size, or widen the ${s.shape === 'flat' && s.foot ? 'foot' : 'frame'}.`);
        } else {
          const cu = (ink.x0 + ink.x1) / 2, cv = (ink.y0 + ink.y1) / 2;
          const centred = k(t2.section.translate([-cu, -cv]));
          let cutter = k(centred.extrude(place.depth + 1));
          if (s.shape === 'curved') cutter = k(cutter.refineToLength(0.5));
          const [ox, oy] = s.shape === 'curved' ? [relief.shift[0], relief.shift[1]] : [0, 0];
          cutter = k(cutter.warp(v => { const p = place.place(v[0], v[1], v[2]); v[0] = p[0] + ox; v[1] = p[1] + oy; v[2] = p[2]; }));
          if (cutter.volume() <= 0) throw new Error('The text cutter turned inside out.');
          const before = part.volume();
          part = k(part.subtract(cutter));
          out.text = { where: place.where, depth: place.depth, area: centred.area(), cut: before - part.volume() };
        }
      }
    }
    if (out.problems.length) return out;
    part = k(moveToOrigin(part));
    if (part.status() !== 'NoError') throw new Error(`The part could not be made: ${part.status()}`);
    out.mesh = lrMeshOf(part);
    return out;
  } finally { for (const o of bag) o.delete(); }
}

// The thickness test strip: `steps` tiles from the thinnest to the thickest wall (to 0.01 mm),
// standing on a bar at the thickest wall with each tile's thickness engraved under it on the
// viewing side. Stands upright like the panel, viewing side at y = 0.
function stripSteps(s) {
  const n = s.stripSteps;
  return Array.from({ length: n }, (_, i) => Math.round((s.minWall + (s.maxWall - s.minWall) * i / (n - 1)) * 100) / 100);
}
function buildStrip(M, s, font) {
  const steps = stripSteps(s), W = STRIP.stepWidth, H = STRIP.stepHeight, B = STRIP.barHeight;
  const depth = Math.min(TEXT_DEPTH, s.maxWall - s.minWall);
  const bag = [];
  const k = o => { bag.push(o); return o; };
  try {
    const boxes = [k(M.Manifold.cube([W * steps.length, s.maxWall, B]))];
    steps.forEach((t, i) => boxes.push(k(k(M.Manifold.cube([W, t, H])).translate([i * W, 0, B]))));
    let part = k(M.Manifold.union(boxes));
    const problems = [];
    steps.forEach((t, i) => {
      const label = t.toFixed(2);
      const t2 = orderText2d(M, font, label, STRIP.textSize);
      if (t2.section) bag.push(t2.section);
      if (t2.problems.length) { problems.push(...t2.problems); return; }
      const ink = t2.layout.ink;
      if (ink.x1 - ink.x0 > W - 2 * TEXT_MARGIN || ink.y1 - ink.y0 > B - 2 * TEXT_MARGIN) { problems.push(`The label ${label} does not fit its step.`); return; }
      const cu = (ink.x0 + ink.x1) / 2, cv = (ink.y0 + ink.y1) / 2, cx = (i + 0.5) * W, cz = B / 2;
      let cutter = k(k(t2.section.translate([-cu, -cv])).extrude(depth + 1));
      cutter = k(cutter.warp(v => { const u = v[0], vv = v[1], w = v[2]; v[0] = cx + u; v[1] = depth - w; v[2] = cz + vv; }));
      part = k(part.subtract(cutter));
    });
    if (problems.length) return { problems, steps };
    return { mesh: lrMeshOf(part), steps, problems: [], size: [W * steps.length, s.maxWall, B + H], depth };
  } finally { for (const o of bag) o.delete(); }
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

// ---- run.mjs
// LithoRun run for orders (Pro): many photos, one setting, each part with its order text. Each
// order is made or left out with its reasons; nothing is made silently wrong. One ZIP holds:
//   output 'zip':      orders/NNN-<order text>.stl, one part per order, standing as printed
//   output 'lying':    plates/plate-NN.stl, flat parts lying on their smooth face, laid out for the bed
//   output 'standing': plates/plate-NN.stl, parts standing as printed, in rows on the bed
//   lithorun-orders.txt  the contents list: order text, photo file name, size, file; left out and why
// Plates are binary STL with one body per part (a slicer splits them into objects).
// Reuses NameRun's list code (order file names), shared plate layout and BoardBox's STL and ZIP
// writers. The worker decodes the photos one at a time and calls makeOrder for each.

const RUN_LIST_FILE = 'lithorun-orders.txt';
const MAX_RUN_BYTES = 300 * 1024 * 1024; // our choice: the ZIP is built in the browser's memory
const runPlateFile = i => `plates/plate-${String(i + 1).padStart(2, '0')}.stl`;

// Can this run be made at all with these settings and this output (before any photo is read)?
function runProblems(s, output, count, bed) {
  const out = [];
  if (count < 1) out.push('Add at least one photo.');
  if (count > MAX_ORDERS) out.push(`At most ${MAX_ORDERS} orders in one run.`);
  if (output === 'lying' && (s.shape !== 'flat' || s.foot)) out.push('Only flat panels without a foot can lie on the bed; choose "standing in rows" or one file per order.');
  const e = estimate(s);
  if (e.over) out.push('Each part is over the triangle limit; raise the pixel pitch.');
  if (e.bytes * Math.min(count, MAX_ORDERS) > MAX_RUN_BYTES) out.push(`${Math.min(count, MAX_ORDERS)} parts of about ${(e.bytes / 1e6).toFixed(1)} MB each make more than ${MAX_RUN_BYTES / 1024 / 1024} MB; raise the pixel pitch or split the run.`);
  if (output !== 'zip' && bed) {
    const fp = footprint(s, output);
    if (fp[0] > bed.w + 1e-9 || fp[1] > bed.d + 1e-9) out.push(`A part takes ${lrMm(fp[0], 1)} by ${lrMm(fp[1], 1)} on the bed, more than the ${bed.w} x ${bed.d} mm bed.`);
  }
  return out;
}
// The part's footprint on the bed (x, y) for an output.
function footprint(s, output, size = null) {
  if (output === 'lying') return [s.width, s.height];
  if (size) return [size[0], size[1]];
  return [s.width, s.maxWall];
}

// Lays a part on its smooth face: a turn of 90 degrees about x (y up becomes z up), so the
// picture surface (y = 0) is on the bed and the relief faces up. A turn, not a mirror.
function layFlat(mesh, height) {
  const p = mesh.positions, q = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) { q[i] = p[i]; q[i + 1] = height - p[i + 2]; q[i + 2] = p[i + 1]; }
  return { positions: q, indices: mesh.indices };
}
function sizeOf(mesh) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3) for (let j = 0; j < 3; j++) { if (p[i + j] < min[j]) min[j] = p[i + j]; if (p[i + j] > max[j]) max[j] = p[i + j]; }
  return max.map((x, j) => x - min[j]);
}

// One order: {file, text, image | null, error}. Returns {mesh, size, text info} or {reasons}.
function makeOrder(M, font, entry, s) {
  if (!entry.image) return { reasons: [entry.error || 'The photo could not be read.'] };
  const sp = samplePhoto(entry.image, s);
  const part = buildPart(M, s, thicknessGrid(sp.light, s), { text: entry.text, font });
  if (part.problems.length || !part.mesh) return { reasons: part.problems.length ? part.problems : ['The part could not be made.'] };
  return { mesh: part.mesh, size: sizeOf(part.mesh), text: part.text };
}

// Collects the orders as they are made. add() takes the result of makeOrder for entry i.
function createRun(s, { output = 'zip', bed = { w: 220, d: 220 }, gap = 4 } = {}) {
  const made = [], left = [], parts = [], files = [];
  const names = new Map();
  return {
    add(i, entry, result) {
      const dup = names.get(entry.file);
      if (!dup) names.set(entry.file, i);
      const base = { index: i, file: entry.file, text: entry.text, duplicateOf: dup ?? null };
      if (result.reasons) { left.push({ ...base, reasons: result.reasons }); return; }
      if (output === 'zip') {
        const name = `orders/${orderFileName(i, entry.text || entry.file.replace(/\.[^.]*$/, ''))}`;
        files.push({ name, data: stlBinary(result.mesh, entry.text || entry.file, LR_APP) });
        made.push({ ...base, size: result.size, out: name });
      } else {
        const mesh = output === 'lying' ? layFlat(result.mesh, result.size[2]) : result.mesh;
        const size = output === 'lying' ? [result.size[0], result.size[2], result.size[1]] : result.size;
        if (size[0] > bed.w + 1e-9 || size[1] > bed.d + 1e-9) { left.push({ ...base, reasons: [`The part takes ${lrMm(size[0], 1)} by ${lrMm(size[1], 1)}, more than the ${bed.w} x ${bed.d} mm bed.`] }); return; }
        parts.push({ index: i, mesh, size });
        made.push({ ...base, size: result.size, out: '' });
      }
    },
    finish() {
      let plates = [];
      if (output !== 'zip') {
        const packed = packPlates(parts.map(p => ({ w: p.size[0], h: p.size[1] })), { bedW: bed.w, bedD: bed.d, gap });
        plates = packed.plates.map(pl => {
          const meshes = pl.items.map(pi => { const p = parts[pi], at = packed.placed[pi]; return { mesh: p.mesh, at: [at.x, at.y, 0] }; });
          const nv = meshes.reduce((a, m) => a + m.mesh.positions.length, 0), ni = meshes.reduce((a, m) => a + m.mesh.indices.length, 0);
          const positions = new Float32Array(nv), indices = new Uint32Array(ni);
          let pv = 0, pi2 = 0;
          for (const { mesh, at } of meshes) {
            for (let j = 0; j < mesh.positions.length; j++) positions[pv + j] = mesh.positions[j] + at[j % 3];
            for (let j = 0; j < mesh.indices.length; j++) indices[pi2 + j] = mesh.indices[j] + pv / 3;
            pv += mesh.positions.length; pi2 += mesh.indices.length;
          }
          const file = runPlateFile(pl.index);
          files.push({ name: file, data: stlBinary({ positions, indices }, `plate ${pl.index + 1}`, LR_APP) });
          for (const pi of pl.items) made.find(m => m.index === parts[pi].index).out = file;
          return { file, orders: pl.items.map(pi => parts[pi].index) };
        });
      }
      files.push({ name: RUN_LIST_FILE, data: new TextEncoder().encode(runList(made, left, s, output, bed)) });
      return { bytes: zipStore(files), made, left, plates, files: files.map(f => f.name) };
    }
  };
}

function runList(made, left, s, output, bed) {
  const n = i => String(i + 1).padStart(3, '0');
  const how = output === 'zip' ? 'one STL per order' : output === 'lying' ? `parts lying on plates for a ${bed.w} x ${bed.d} mm bed` : `parts standing in rows on plates for a ${bed.w} x ${bed.d} mm bed`;
  return [
    `${LR_APP} ${LR_VERSION} · ${s.shape === 'curved' ? `curved panel, picture ${s.side}` : 'flat panel'}${s.foot && s.shape === 'flat' ? ' with foot' : ''} · ${s.width} x ${s.height} mm · walls ${s.minWall} to ${s.maxWall} mm · ${s.model === 'light' ? `even light steps, d = ${s.d} mm` : 'even thickness steps'} · ${how}`,
    '',
    `Made (${made.length}):`,
    ...made.map(r => `  ${n(r.index)}  ${r.text || '(no order text)'}  ·  photo ${r.file}  ·  ${r.size.map(x => x.toFixed(1)).join(' x ')} mm  ->  ${r.out}${r.duplicateOf !== null ? `  (same photo name as ${n(r.duplicateOf)})` : ''}`),
    '',
    `Left out (${left.length}):`,
    ...(left.length ? left.map(r => `  ${n(r.index)}  ${r.text || '(no order text)'}  ·  photo ${r.file}  -  ${r.reasons.join(' ')}`) : ['  none']),
    ''
  ].join('\n');
}

// A run in one call (Node tests; the worker uses createRun so it can decode one photo at a time).
function runOrders(M, font, entries, s, opts = {}) {
  const run = createRun(s, opts);
  entries.slice(0, MAX_ORDERS).forEach((e, i) => { run.add(i, e, makeOrder(M, font, e, s)); opts.onProgress?.(i + 1, entries.length); });
  return run.finish();
}

// ---- worker.mjs
// LithoRun worker. The build prepends the manifold-3d import, so this file only uses the bundled
// modules and `ManifoldModule`. Photos are decoded here (createImageBitmap, which turns a JPEG by
// its EXIF orientation), sampled, built and written; the page stays usable while it works.
// Messages in:  {id, type: 'photo', bytes, name}            read a photo: size check, decode, keep it
//               {id, type: 'sample'}                        the built-in sample picture (drawn by our code)
//               {id, type: 'build', settings}               preview: mesh, walls, histogram, counts
//               {id, type: 'export', settings}              the STL
//               {id, type: 'strip', settings}               the test strip STL
//               {id, type: 'run', settings, orders: [{name, bytes, text}], output, bed}   Pro: the ZIP
// Messages out: {type: 'ready'} once, then {id, ok, ...} per request ({id, progress} during a run).
const lrManifold = ManifoldModule().then(m => { m.setup(); return m; });
lrManifold.then(() => self.postMessage({ type: 'ready' }), error => self.postMessage({ type: 'fatal', error: String(error?.message || error) }));
let lrFontP = null;
const lrFont = () => (lrFontP ??= fetch(new URL('OpenSans-Bold.ttf', self.location.href)).then(r => { if (!r.ok) throw new Error(`The typeface could not be loaded (${r.status}).`); return r.arrayBuffer(); }).then(b => parseFont(new Uint8Array(b))));
let photo = null; // {width, height, data, name, source: {width, height}, scaled}

async function decodePhoto(bytes) {
  const info = sniffImage(bytes);
  const problem = checkImageSize(info);
  if (problem) throw new Error(problem);
  let bmp;
  try { bmp = await createImageBitmap(new Blob([bytes], { type: `image/${info.type}` }), { imageOrientation: 'from-image' }); } catch { throw new Error('The photo could not be read: the file is damaged or not a picture this browser can open.'); }
  const size = decodeSize(bmp.width, bmp.height);
  if (size.scaled) { const small = await createImageBitmap(bmp, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' }); bmp.close(); bmp = small; }
  const canvas = new OffscreenCanvas(bmp.width, bmp.height), ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, bmp.width, bmp.height); ctx.drawImage(bmp, 0, 0);
  const data = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
  bmp.close();
  return { width: canvas.width, height: canvas.height, data, source: { width: info.width, height: info.height, type: info.type }, scaled: size.scaled };
}
function preview(s) {
  const sp = samplePhoto(photo, s);
  const T = thicknessGrid(sp.light, s);
  const layout = panelLayout(s);
  const gridT = gridThickness(layout, T, s);
  const mesh = buildRelief(s, layout, gridT);
  const e = estimate(s);
  return { sp, T, mesh, gridT, layout, e };
}
// The foot as the part has it (parts.mjs buildPart: a box under the flat wall, centred on it),
// for the 3D view only; the download joins it with manifold-3d.
function footBox(s) {
  if (!(s.shape === 'flat' && s.foot)) return null;
  const x0 = 0, x1 = s.width, y0 = s.maxWall / 2 - s.footDepth / 2, y1 = y0 + s.footDepth, z0 = 0, z1 = s.footHeight;
  const positions = new Float32Array([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]);
  const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return { positions, indices };
}

self.onmessage = async ({ data }) => {
  const { id } = data;
  try {
    const M = await lrManifold;
    const t0 = performance.now();
    if (data.type === 'photo') {
      const p = await decodePhoto(data.bytes);
      photo = { ...p, name: data.name };
      self.postMessage({ id, ok: true, width: p.width, height: p.height, source: p.source, scaled: p.scaled });
    } else if (data.type === 'sample') {
      photo = { ...sampleScene(800, 600), name: 'sample scene', source: { width: 800, height: 600, type: 'drawn' }, scaled: false };
      self.postMessage({ id, ok: true, width: 800, height: 600, source: photo.source, scaled: false });
    } else if (data.type === 'build') {
      if (!photo) throw new Error('No photo yet.');
      const s = normalizeSettings(data.settings).settings;
      const e = estimate(s);
      if (e.over) { self.postMessage({ id, ok: true, over: limitAdvice(s), estimate: e }); return; }
      const { sp, mesh, gridT, layout } = preview(s);
      // the light through each grid vertex, as the chosen walls let it through (for the lit view)
      const light = new Float32Array(gridT.length);
      for (let i = 0; i < gridT.length; i++) light[i] = lightThrough(gridT[i], s);
      const foot = footBox(s);
      self.postMessage({ id, ok: true, mesh, foot, light, us: Float64Array.from(layout.us), zs: Float64Array.from(layout.zs), nx: sp.nx, ny: sp.ny, perSample: sp.perSample, source: sp.source, histogram: histogram(sp.light, 64), estimate: e, ms: Math.round(performance.now() - t0) }, [mesh.positions.buffer, mesh.indices.buffer, light.buffer]);
    } else if (data.type === 'export') {
      if (!photo) throw new Error('No photo yet.');
      const s = normalizeSettings(data.settings).settings;
      if (estimate(s).over) throw new Error(limitAdvice(s));
      const sp = samplePhoto(photo, s);
      const part = buildPart(M, s, thicknessGrid(sp.light, s));
      if (part.problems.length) throw new Error(part.problems.join(' '));
      const bytes = stlBinary(part.mesh, photo.name, LR_APP);
      self.postMessage({ id, ok: true, bytes }, [bytes.buffer]);
    } else if (data.type === 'strip') {
      const s = normalizeSettings(data.settings).settings;
      const strip = buildStrip(M, s, await lrFont());
      if (strip.problems.length) throw new Error(strip.problems.join(' '));
      const bytes = stlBinary(strip.mesh, 'thickness test strip', LR_APP);
      self.postMessage({ id, ok: true, bytes, steps: strip.steps }, [bytes.buffer]);
    } else if (data.type === 'run') {
      const s = normalizeSettings(data.settings).settings;
      const problems = runProblems(s, data.output, data.orders.length, data.bed);
      if (problems.length) throw new Error(problems.join(' '));
      const font = await lrFont();
      const run = createRun(s, { output: data.output, bed: data.bed, gap: s.plateGap });
      for (let i = 0; i < data.orders.length; i++) {
        const o = data.orders[i];
        let entry;
        try { entry = { file: o.name, text: o.text, image: await decodePhoto(o.bytes), error: null }; } catch (error) { entry = { file: o.name, text: o.text, image: null, error: error.message }; }
        run.add(i, entry, makeOrder(M, font, entry, s));
        self.postMessage({ id, progress: i + 1, total: data.orders.length });
      }
      const r = run.finish();
      self.postMessage({ id, ok: true, bytes: r.bytes, made: r.made, left: r.left, plates: r.plates, files: r.files, ms: Math.round(performance.now() - t0) }, [r.bytes.buffer]);
    } else throw new Error(`Unknown request: ${data.type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error?.message || error) });
  }
};
