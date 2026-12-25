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

// ---- cullenect.gen.mjs
// Generated by scripts/gen-cullenect-data.mjs from data/cullenect/dimensions.json. Do not edit.
// Cullenect Labels, a click-in label standard by Cullen J Webb (MIT). Each figure is read from the
// README and the dimensioned drawings at the commit below, the 1-unit cuts (v1Cut*) from its OpenSCAD
// file, read for figures only (sources figure by figure in that file).
const CL = Object.freeze({
  "unitPitch": 42,
  "labelXOffset": 6,
  "labelY": 11,
  "labelZ": 1.2,
  "textZ": 0.2,
  "cornerRadius": 0.5,
  "latchInset": 0.2,
  "latchZ": 0.6,
  "latchZPosition": 0.2,
  "socketOffset": 0.3,
  "socketZ": 1.2,
  "ribXY": 0.2,
  "ribZ": 0.4,
  "ribZPosition": 0.2,
  "v1CutUnits": 1,
  "v1CutCount": 3,
  "v1CutCentre": 5.87,
  "v1CutPitch": 12.13,
  "v1CutLowWidth": 0.95,
  "v1CutLatchWidth": 1.95
});
const CL_KIND = Object.freeze({"unitPitch":"written","labelXOffset":"written, measured","labelY":"dimensioned, measured","labelZ":"dimensioned, measured","textZ":"dimensioned, measured","cornerRadius":"dimensioned","latchInset":"dimensioned, measured","latchZ":"dimensioned, measured","latchZPosition":"written, measured","socketOffset":"dimensioned, measured","socketZ":"dimensioned, measured","ribXY":"dimensioned, measured","ribZ":"dimensioned, measured","ribZPosition":"dimensioned, measured","v1CutUnits":"given","v1CutCount":"given, measured","v1CutCentre":"given, measured","v1CutPitch":"given, measured","v1CutLowWidth":"given, measured","v1CutLatchWidth":"given, measured"});
const CL_STANDARD = Object.freeze({"name":"Cullenect Labels","author":"Cullen J Webb","version":"V2","repository":"github.com/CullenJWebb/Cullenect-Labels","commit":"d6dc0bb","commitDate":"2026-08-10","licence":"MIT"});
const CL_UNITS = Object.freeze({"min":1,"max":6});

// ---- socket.mjs
// Cullenect click-in labels and sockets with manifold-3d (`M` initialised, setup() called).
// Built from the standard's published figures (cullenect.gen.mjs); no code or mesh of the standard
// is used. Shared by TagSlot (labels, the socket test block) and DrawerGrid (label sockets on bins).
//
// Label, `units` wide (X = 42 units - 6, Y = 11, Z = 1.2, corners R0.5), lying on z = 0:
//   z 0 .. 0.2      the lip: the full outline. It is what holds the label: seated, it sits under
//                   the socket's ribs, and lifting the label pushes it against them.
//   z 0.2 .. 0.8    the latch: the outline set in by 0.2 all round, so the ribs fit into it.
//   z 0.8 .. 1.2    the full outline again (the face; text goes on top of it).
//   1 unit only     three cuts across z 0 .. 0.8 (the standard's "V1 latches", see v1Cuts).
// Socket (the hole, as a solid to subtract), floor at z = 0, mouth at z = 1.2:
//   X = label X + 0.3 (+ 2 x allowance), Y = 11 + 0.3 (+ 2 x allowance), corners R0.5;
//   z 0.2 .. 0.6    ribs 0.2 in from both long (X) sides; the short ends have none.
// Seated (label floor on the socket floor) the label has 0.15 mm all round (0.3 across); the lip
// passes the ribs with 0.05 mm a side to spare in the other direction: that is the click.

const CL_SEGMENTS = 64; // segments in a full circle for the R0.5 corners
const CL_ABOVE = 1; // a socket solid reaches this far above the mouth, so no skin is left

const labelLength = units => units * CL.unitPitch - CL.labelXOffset;
function socketSize(units, allowance = 0) {
  const offset = CL.socketOffset + 2 * allowance;
  return { x: labelLength(units) + offset, y: CL.labelY + offset, z: CL.socketZ };
}

// Rounded rectangle x 0..w, y 0..h, corner radius r, as a CrossSection.
function clRoundRect(M, w, h, r = CL.cornerRadius) {
  const inner = new M.CrossSection([[[r, r], [w - r, r], [w - r, h - r], [r, h - r]]]);
  const out = inner.offset(r, 'Round', 2, CL_SEGMENTS);
  inner.delete();
  return out;
}
const slab = (M, section, z0, z1) => { const e = section.extrude(z1 - z0); const t = e.translate([0, 0, z0]); e.delete(); return t; };

// The 1-unit cuts (the standard's "V1 latches", made only on a label exactly CL.v1CutUnits wide):
// CL.v1CutCount cuts across the label through the lip and the latch (z 0 .. 0.8; the face above stays
// whole), centred CL.v1CutCentre + i * CL.v1CutPitch from the left end, CL.v1CutLowWidth wide in the
// lip and CL.v1CutLatchWidth wide in the latch. With them the label also fits the older V1 sockets.
const hasV1Cuts = length => Math.abs(length - labelLength(CL.v1CutUnits)) < 1e-9;
function v1Cuts(M, height = CL.labelY) {
  const top = CL.latchZPosition + CL.latchZ, boxes = [];
  for (let i = 0; i < CL.v1CutCount; i++) {
    const c = CL.v1CutCentre + i * CL.v1CutPitch;
    const low = CL.v1CutLowWidth, wide = CL.v1CutLatchWidth;
    boxes.push(M.Manifold.cube([low, height + 2, top + 1]).translate([c - low / 2, -1, -1]));
    boxes.push(M.Manifold.cube([wide, height + 2, top - CL.latchZPosition]).translate([c - wide / 2, -1, CL.latchZPosition]));
  }
  const out = M.Manifold.union(boxes);
  for (const b of boxes) b.delete();
  return out;
}

// The label blank (no text): length x height, CL.labelZ thick, with the lip and the latch, and the
// 1-unit cuts when the label is 1 unit long (cuts = false leaves them out).
function labelBlank(M, length, height = CL.labelY, cuts = hasV1Cuts(length) && Math.abs(height - CL.labelY) < 1e-9) {
  const outline = clRoundRect(M, length, height);
  // The groove under the face: set in by latchInset, corners R0.5 like the standard's own label
  // (an inward offset would give R0.3; batch 5).
  const i = CL.latchInset, core0 = clRoundRect(M, length - 2 * i, height - 2 * i), core = core0.translate([i, i]);
  core0.delete();
  const z1 = CL.latchZPosition, z2 = CL.latchZPosition + CL.latchZ;
  const parts = [
    slab(M, outline, 0, z1), // the lip under the latch
    slab(M, core, 0, CL.labelZ),
    slab(M, outline, z2, CL.labelZ)
  ];
  const whole = M.Manifold.union(parts);
  for (const p of parts) p.delete();
  outline.delete(); core.delete();
  if (!cuts) return whole;
  const cut = v1Cuts(M, height), out = whole.subtract(cut);
  whole.delete(); cut.delete();
  return out;
}

// The socket as a solid to subtract: floor at z = 0, open above the mouth (CL.socketZ).
function socketCutter(M, units, allowance = 0) {
  const { x, y } = socketSize(units, allowance);
  const outline = clRoundRect(M, x, y);
  const band = new M.CrossSection([[[-1, CL.ribXY], [x + 1, CL.ribXY], [x + 1, y - CL.ribXY], [-1, y - CL.ribXY]]]);
  const between = outline.intersect(band); // the socket at rib height: narrower by the ribs on the long sides
  const r0 = CL.ribZPosition, r1 = CL.ribZPosition + CL.ribZ;
  const parts = [slab(M, outline, 0, r0), slab(M, between, r0, r1), slab(M, outline, r1, CL.socketZ + CL_ABOVE)];
  const out = M.Manifold.union(parts);
  for (const p of parts) p.delete();
  outline.delete(); band.delete(); between.delete();
  return out;
}

// A 1-unit socket in a small block, to try the click before printing bins (TagSlot's fit test).
const TEST_BLOCK_WALL = 2, TEST_BLOCK_FLOOR = 1;
function socketTestBlock(M, allowance = 0) {
  const { x, y, z } = socketSize(1, allowance), w = TEST_BLOCK_WALL;
  const outline = clRoundRect(M, x + 2 * w, y + 2 * w, CL.cornerRadius + w);
  const block = slab(M, outline, -TEST_BLOCK_FLOOR, z);
  const cut0 = socketCutter(M, 1, allowance), cut = cut0.translate([w, w, 0]);
  const holed = block.subtract(cut), out = holed.translate([0, 0, TEST_BLOCK_FLOOR]);
  for (const m of [block, cut0, cut, holed]) m.delete();
  outline.delete();
  return out;
}

// ---- core.mjs
// TagSlot core: label settings, text fitting, label lists, labels from a DrawerGrid layout file and
// the project file. Pure functions (no DOM, no manifold): the worker and the tests share them.
// Units: mm. A label lies on z = 0 with its face up; x along its length, y across.

const TS_VERSION = '1.0.0';
const TS_APP = 'TagSlot';
const MAX_LABELS = 60;
const MAX_LINE_CHARS = 40;
const LINE_SEPARATOR = '|';
const LINE_GAP = 0.25; // space between two lines of text, as a share of the text size (our choice)
const FIT_STEP = 0.01; // the fitted text size is rounded down to this (mm)
const DEFAULT_BED = 220; // plates when no DrawerGrid layout is open (mm)

const RANGES = Object.freeze({
  units: { min: CL_UNITS.min, max: CL_UNITS.max, step: 1, def: 1, label: 'Bin width (units)' },
  plateW: { min: 10, max: 250, step: 0.5, def: 60, label: 'Plate width (mm)' },
  plateH: { min: 5, max: 100, step: 0.5, def: 15, label: 'Plate height (mm)' },
  plateT: { min: 0.8, max: 5, step: 0.1, def: CL.labelZ, label: 'Plate thickness (mm)' },
  margin: { min: 0.4, max: 5, step: 0.1, def: 1, label: 'Border around the text (mm)' },
  maxSize: { min: 2, max: 40, step: 0.5, def: 8, label: 'Largest text size (capital height, mm)' },
  // Text 0.2 mm high on a solid plate carries no load: one printed line is enough (orchestrator
  // decision A, 2026-12-21). 0.45 mm is one line from a 0.4 mm nozzle; NameRun keeps 0.8 (two lines).
  minStroke: { min: 0.2, max: 2, step: 0.05, def: 0.45, label: 'Thinnest line your printer makes (mm)' },
  bedW: { min: 50, max: 1000, step: 1, def: DEFAULT_BED, down: true, label: 'Bed width (mm)' },
  bedD: { min: 50, max: 1000, step: 1, def: DEFAULT_BED, down: true, label: 'Bed depth (mm)' },
  plateGap: { min: 1, max: 20, step: 0.5, def: 3, label: 'Space between labels (mm)' },
  allowance: { min: 0, max: 0.3, step: 0.05, def: 0, label: 'Extra allowance on the socket, each side (mm)' }
});
const CHOICES = Object.freeze({ type: ['click', 'plate'], mode: ['raised', 'sunk'] });
const DEFAULT_SETTINGS = Object.freeze({
  type: 'click', mode: 'raised', typeface: 'sans',
  ...Object.fromEntries(Object.entries(RANGES).map(([k, r]) => [k, r.def])),
  labelColor: '#E8E4DA', textColor: '#2A241F'
});
const STANDARD_TEXT = `${CL_STANDARD.name} ${CL_STANDARD.version} by ${CL_STANDARD.author}`;

const isColor = c => typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c);
const onStep = (x, r) => (r.down ? Math.floor(x / r.step + 1e-9) : Math.round(x / r.step)) * r.step;

function normalizeSettings(input = {}) {
  const s = { ...DEFAULT_SETTINGS }, notes = [];
  const src = input && typeof input === 'object' ? input : {};
  for (const [k, r] of Object.entries(RANGES)) {
    if (src[k] === undefined || src[k] === null || src[k] === '') continue;
    const x = Number(src[k]);
    if (!Number.isFinite(x)) { notes.push(`${r.label}: not a number, kept ${s[k]}.`); continue; }
    const v = Number(onStep(Math.min(r.max, Math.max(r.min, x)), r).toFixed(4));
    if (Math.abs(v - x) > 1e-9) notes.push(`${r.label}: ${x} is outside ${r.min} to ${r.max} or off its ${r.step} step, used ${v}.`);
    s[k] = v;
  }
  for (const [k, list] of Object.entries(CHOICES)) if (list.includes(src[k])) s[k] = src[k];
  if (TYPEFACES.some(t => t.key === src.typeface)) s.typeface = src.typeface;
  if (isColor(src.labelColor)) s.labelColor = src.labelColor.toUpperCase();
  if (isColor(src.textColor)) s.textColor = src.textColor.toUpperCase();
  return { settings: s, notes };
}

// The label's outside size for a type: a click-in label is the standard's, a plate the user's own.
function labelSize(settings, units = settings.units) {
  if (settings.type === 'plate') return { w: settings.plateW, h: settings.plateH, t: settings.plateT };
  return { w: labelLength(units), h: CL.labelY, t: CL.labelZ };
}
// Where the text may go: the face less the border.
function textBox(settings, units = settings.units) {
  const { w, h } = labelSize(settings, units);
  return { x0: settings.margin, y0: settings.margin, x1: w - settings.margin, y1: h - settings.margin, w: w - 2 * settings.margin, h: h - 2 * settings.margin };
}

// "Screws M3 | 12 mm" -> ['Screws M3', '12 mm']. Empty parts are dropped; more than two are reported.
function splitLines(text) {
  const parts = String(text ?? '').split(LINE_SEPARATOR).map(cleanName).filter(Boolean);
  return { lines: parts.slice(0, 2), extra: Math.max(0, parts.length - 2) };
}
const joinLines = lines => lines.filter(Boolean).join(` ${LINE_SEPARATOR} `);

// Reasons a text cannot be cut before any geometry is built.
function textProblems(font, lines, extra = 0) {
  const out = [];
  if (extra) out.push(`A label holds at most two lines; ${extra} more part${extra === 1 ? '' : 's'} after a second “${LINE_SEPARATOR}”.`);
  lines.forEach((line, i) => {
    if ([...line].length > MAX_LINE_CHARS) out.push(`Line ${i + 1} is longer than ${MAX_LINE_CHARS} characters.`);
    const miss = missingChars(font, line);
    if (miss.length) out.push(`Line ${i + 1}: the typeface has no ${miss.map(c => `“${c}” (U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')})`).join(', ')}.`);
    else if (![...line].some(ch => ch !== ' ' && font.outline(font.glyphIndex(ch.codePointAt(0))).some(c => c.length >= 3))) out.push(`Line ${i + 1} has no letters to cut.`);
  });
  return out;
}

// The largest text size (capital height) at which every line fits the box, at most `maxSize`,
// rounded down to FIT_STEP. Two lines are stacked by their ink, LINE_GAP x size apart. Returns the
// size and each line's layout and offset (so its ink is centred in the box), or a reason.
function fitText(font, lines, box, settings) {
  if (!lines.length) return { size: 0, lines: [] };
  if (box.w <= 0 || box.h <= 0) return { problem: 'The border leaves no room for text.' };
  const probe = 10;
  const ref = lines.map(t => layoutText(font, t, { size: probe, spacing: 0 }));
  const iw = ref.map(l => l.ink.x1 - l.ink.x0), ih = ref.map(l => l.ink.y1 - l.ink.y0);
  const across = box.w / Math.max(...iw);
  const tall = box.h / (ih.reduce((a, b) => a + b, 0) + (lines.length - 1) * LINE_GAP * probe);
  let size = Math.min(settings.maxSize, probe * Math.min(across, tall));
  size = Math.floor(size / FIT_STEP + 1e-9) * FIT_STEP;
  for (let tries = 0; tries < 20 && size > 0; tries++) {
    const lay = lines.map(t => layoutText(font, t, { size, spacing: 0 }));
    const hs = lay.map(l => l.ink.y1 - l.ink.y0), block = hs.reduce((a, b) => a + b, 0) + (lines.length - 1) * LINE_GAP * size;
    const wide = Math.max(...lay.map(l => l.ink.x1 - l.ink.x0));
    if (wide <= box.w + 1e-9 && block <= box.h + 1e-9) {
      const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
      let top = cy + block / 2;
      const placed = lay.map((l, i) => { const dy = top - l.ink.y1; top -= hs[i] + LINE_GAP * size; return { layout: l, dx: cx - (l.ink.x0 + l.ink.x1) / 2, dy }; });
      return { size: Number(size.toFixed(2)), lines: placed, block: { w: wide, h: block } };
    }
    size = Math.floor(size * 0.99 / FIT_STEP) * FIT_STEP;
  }
  return { problem: 'The text does not fit on this label.' };
}

// ---- lists ------------------------------------------------------------------------------------
// One label per line, "first line | second line". Empty lines are skipped and counted; a list is
// cut at MAX_LABELS and the rest counted.
function parseLabelList(text) {
  const rows = String(text ?? '').replace(/^\ufeff/, '').split(/\r\n|\n|\r/);
  const labels = [];
  let empty = 0;
  rows.forEach((row, i) => {
    const { lines, extra } = splitLines(row);
    if (!lines.length) { if (i < rows.length - 1 || row.trim()) empty++; return; }
    labels.push({ lines, extra });
  });
  return { labels: labels.slice(0, MAX_LABELS), total: labels.length, over: Math.max(0, labels.length - MAX_LABELS), empty };
}

// File name for the n-th label of a run: "007-Screws-M3.stl".
function labelFileName(index, lines, ext) {
  const safe = cleanName(lines.join(' ')).replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '-').replace(/^\.+/, '').slice(0, 60) || 'label';
  return `${String(index + 1).padStart(3, '0')}-${safe}.${ext}`;
}

// ---- labels from a DrawerGrid layout file ---------------------------------------------------------
// One label for every bin that has label text, at that bin's width (its front wall, `w` units).
// A bin wider than the standard's labels is listed with the reason. The bed comes from the layout.
const DRAWERGRID_KIND = 'hawkridge-drawergrid-layout';
function labelsFromLayoutFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This is not a DrawerGrid layout file (it is not JSON).'); }
  if (!data || data.kind !== DRAWERGRID_KIND) throw new Error('This is not a DrawerGrid layout file.');
  if (data.version !== 1) throw new Error(`Layout file version ${data.version} is not known to this version of TagSlot.`);
  const bins = Array.isArray(data.bins) ? data.bins.filter(b => b && typeof b === 'object') : [];
  const labels = [], left = [];
  for (const b of bins) {
    const { lines, extra } = splitLines(typeof b.label === 'string' ? b.label : '');
    if (!lines.length) continue;
    const units = Number(b.w);
    const id = Number.isInteger(b.id) ? b.id : labels.length + left.length + 1;
    if (!Number.isInteger(units) || units < 1) { left.push({ bin: id, lines, reason: 'The bin has no valid width.' }); continue; }
    if (units > CL_UNITS.max) { left.push({ bin: id, units, lines, reason: `The bin is ${units} units wide; the standard's labels are made for 1 to ${CL_UNITS.max} units.` }); continue; }
    labels.push({ bin: id, units, lines, extra, socket: b.socket === true });
  }
  const s = data.settings && typeof data.settings === 'object' ? data.settings : {};
  const bed = normalizeSettings({ bedW: s.bedW ?? DEFAULT_BED, bedD: s.bedD ?? DEFAULT_BED }).settings;
  const name = typeof data.name === 'string' ? data.name.slice(0, 60) : '';
  return { name, labels: labels.slice(0, MAX_LABELS), over: Math.max(0, labels.length - MAX_LABELS), left, bins: bins.length, bed: { w: bed.bedW, d: bed.bedD } };
}

// ---- project file -------------------------------------------------------------------------------
const PROJECT_KIND = 'hawkridge-tagslot-project';
function exportProjectFile({ settings, single = '', list = '', drawer = null }) {
  return JSON.stringify({ kind: PROJECT_KIND, version: 1, app: `${TS_APP} ${TS_VERSION}`, settings: normalizeSettings(settings).settings, single: String(single).slice(0, 200), list: String(list).slice(0, 20000), drawer: drawer ? { name: drawer.name || '', bed: drawer.bed, labels: drawer.labels.map(l => ({ bin: l.bin, units: l.units, lines: l.lines })) } : null }, null, 2) + '\n';
}
function importProjectFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This is not a TagSlot project file (it is not JSON).'); }
  if (!data || data.kind !== PROJECT_KIND) throw new Error('This is not a TagSlot project file.');
  if (data.version !== 1) throw new Error(`Project file version ${data.version} is newer than this app.`);
  const { settings, notes } = normalizeSettings(data.settings);
  let drawer = null;
  if (data.drawer && Array.isArray(data.drawer.labels)) {
    const labels = data.drawer.labels.filter(l => l && Number.isInteger(l.units) && l.units >= CL_UNITS.min && l.units <= CL_UNITS.max && Array.isArray(l.lines))
      .slice(0, MAX_LABELS).map(l => ({ bin: l.bin, units: l.units, lines: l.lines.map(cleanName).filter(Boolean).slice(0, 2) })).filter(l => l.lines.length);
    const bed = normalizeSettings({ bedW: data.drawer.bed?.w ?? DEFAULT_BED, bedD: data.drawer.bed?.d ?? DEFAULT_BED }).settings;
    drawer = { name: typeof data.drawer.name === 'string' ? data.drawer.name.slice(0, 60) : '', bed: { w: bed.bedW, d: bed.bedD }, labels, left: [] };
  }
  return { settings, notes, single: typeof data.single === 'string' ? data.single : '', list: typeof data.list === 'string' ? data.list : '', drawer };
}

function fmtMm(x, digits = 1) { return `${Number(x).toFixed(digits).replace(/\.0+$/, '')} mm`; }

// ---- figures.gen.mjs
// Generated by scripts/gen-loopflag-data.mjs from data/loopflag/figures.json. Do not edit.
const LF_SOURCES = Object.freeze([
 {
  "key": "prusa-modeling",
  "title": "Prusa Knowledge Base, Modeling with 3D printing in mind",
  "url": "https://help.prusa3d.com/article/modeling-with-3d-printing-in-mind_164135"
 },
 {
  "key": "makelab",
  "title": "Makelab, Design Guidelines, clearance table (a print service's guidance)",
  "url": "https://www.makelab.com/design-guidelines"
 },
 {
  "key": "panduit-ss5540-1",
  "title": "Panduit, Premium Cable Ties PLT Series, customer drawing SS-5540 sheet 1",
  "url": "https://www.panduit.com/PanProductResource/en/PLT1M-C/PartDrawings2.pdf"
 },
 {
  "key": "panduit-ss5540-2",
  "title": "Panduit, Premium Cable Ties PLT Series, customer drawing SS-5540 sheet 2",
  "url": "https://www.panduit.com/PanProductResource/en/PLT2S-C/PartDrawings.pdf"
 }
]);
const LF_PRINT = Object.freeze({"perimeter":0.45,"slipFit":0.2,"movingFit":0.3});
const LF_PRINT_NOTES = Object.freeze([
 {
  "key": "perimeter",
  "value": 0.45,
  "use": "One perimeter of a 0.4 mm nozzle. The wall round the cable and the tie slots is at least two perimeters (0.9 mm); the default is three (1.35 mm). Also the default thinnest text line.",
  "quote": "The most common size and stock nozzle size on MK3S is 0.4 mm, which in PrusaSlicer has an extrusion width of 0.45 mm. ... Walls thinner than one nozzle perimeter are not printable.",
  "source": "prusa-modeling",
  "section": "Thin walls and minimum feature size"
 },
 {
  "key": "slipFit",
  "value": 0.2,
  "use": "Clip bore: the hole for the cable is the cable diameter plus this much on each side (default 0.2 mm, the low end of the slip-fit range, which the table gives for snap-fits).",
  "quote": "Slip fit Goes together by hand and stays put: glued joints, snap-fits, alignment pins 0.2–0.3 mm",
  "source": "makelab",
  "section": "Clearance table, FDM column (per side)"
 },
 {
  "key": "movingFit",
  "value": 0.3,
  "use": "Tie slots: each slot is the tie's width and thickness plus this much on each side, so the tie slides through (default 0.3 mm).",
  "quote": "Consider if two parts should move, like a hinge, or lock/snap together with a friction fit. An initial good measurement for movable parts is at least 0.3 mm.",
  "source": "prusa-modeling",
  "section": "Tolerances"
 }
]);
const LF_TIES = Object.freeze([
 {
  "key": "plt1m",
  "name": "Panduit PLT1M (miniature)",
  "width": 2.5,
  "thickness": 1.1,
  "source": "panduit-ss5540-1",
  "row": "PLT1M: A .043 (1.1), B .098 (2.5)"
 },
 {
  "key": "plt2i",
  "name": "Panduit PLT2I (intermediate)",
  "width": 3.6,
  "thickness": 1.1,
  "source": "panduit-ss5540-1",
  "row": "PLT2I: A .045 (1.1), B .142 (3.6)"
 },
 {
  "key": "plt2s",
  "name": "Panduit PLT2S (standard)",
  "width": 4.8,
  "thickness": 1.3,
  "source": "panduit-ss5540-2",
  "row": "PLT2S: A .052 (1.3), B .190 (4.8)"
 }
]);
const LF_TIE_NOTE = "In drawing SS-5540, A is the body thickness and B the body width, each ±.01 in (0.25 mm); the product pages give the same figures as Body Thickness and Body Width. Other makers' ties of the same class are close but not the same: measure yours.";

// ---- core.mjs
// LoopFlag core: settings, the plan of a tag (where the clip ring, the bore, the opening and the tie
// slots go, all as plain numbers), the text box, cable lists and the project file. Pure functions
// (no DOM, no manifold): the worker, the page and the tests share them. Units: mm.
//
// A tag lies on the bed, face up, z = 0 .. tagT. x runs along the tag, y across it.
//   clip: a ring stands at the tag's left end (x < 0), z = 0 .. ringH, its axis along z: the cable
//         passes through the ring at right angles to the tag, so the tag stands off the cable like a
//         flag. The ring's opening (on the far side, -x) is narrower than the cable: the clip snaps
//         on and holds. The bore's right edge touches x = 0.
//   tie:  two slots through a tab at the left end (or at both ends) take a cable tie round the
//         cable; the tag lies along the cable. A slot is the tie's width along x and its thickness
//         along y, each plus the allowance on both sides.
// Text reuses TagSlot's fitting (largest size that fits the box, one or two lines) and the shared
// text outline; nothing here guesses: a tag that cannot be made as set returns the reason.

const LF_VERSION = '1.0.0';
const LF_APP = 'LoopFlag';
const LF_MAX_TAGS = 60;
const LF_DIAMETER_SEPARATOR = ';';
const LF_DEFAULT_BED = 220;
const LF_MIN_WALL = 2 * LF_PRINT.perimeter; // two perimeters of a 0.4 mm nozzle
const LF_MIN_SKIN = 0.4; // sunk text leaves at least this much tag under it (two 0.2 mm layers; our choice)
// Opening of the clip as a share of the cable diameter: our design choice, not a sourced figure. Any
// share below 1 holds the cable (it cannot leave without bending the ring open); 0.75 is a middle
// value. The fit test prints five rings to try with your own cable and filament.
const LF_MOUTH_DEFAULT = 0.75;

const LF_RANGES = Object.freeze({
  cableD: { min: 2, max: 20, step: 0.1, def: 6, label: 'Cable diameter (mm)' },
  fit: { min: 0, max: 0.5, step: 0.05, def: LF_PRINT.slipFit, label: 'Allowance round the cable, each side (mm)' },
  mouth: { min: 0.5, max: 0.9, step: 0.05, def: LF_MOUTH_DEFAULT, label: 'Clip opening, share of the cable diameter' },
  ringH: { min: 2, max: 15, step: 0.5, def: 5, label: 'Clip length along the cable (mm)' },
  wall: { min: LF_MIN_WALL, max: 3, step: 0.05, def: Number((3 * LF_PRINT.perimeter).toFixed(2)), label: 'Wall round the cable and the tie slots (mm)' },
  tieW: { min: 1.5, max: 9, step: 0.1, def: 3.6, label: 'Tie width (mm)' },
  tieT: { min: 0.6, max: 2.5, step: 0.1, def: 1.1, label: 'Tie thickness (mm)' },
  tieFit: { min: 0, max: 0.6, step: 0.05, def: LF_PRINT.movingFit, label: 'Allowance in the tie slots, each side (mm)' },
  tagL: { min: 15, max: 120, step: 0.5, def: 50, label: 'Tag length (mm)' },
  tagH: { min: 6, max: 40, step: 0.5, def: 12, label: 'Tag height (mm)' },
  tagT: { min: 0.8, max: 4, step: 0.1, def: 1.6, label: 'Tag thickness (mm)' },
  textZ: { min: 0.2, max: 2, step: 0.1, def: 0.6, label: 'Text height or depth (mm)' },
  margin: { min: 0.4, max: 5, step: 0.1, def: 1, label: 'Border around the text (mm)' },
  maxSize: { min: 2, max: 30, step: 0.5, def: 7, label: 'Largest text size (capital height, mm)' },
  minStroke: { min: 0.2, max: 2, step: 0.05, def: LF_PRINT.perimeter, label: 'Thinnest line your printer makes (mm)' },
  bedW: { min: 50, max: 1000, step: 1, def: LF_DEFAULT_BED, down: true, label: 'Bed width (mm)' },
  bedD: { min: 50, max: 1000, step: 1, def: LF_DEFAULT_BED, down: true, label: 'Bed depth (mm)' },
  plateGap: { min: 1, max: 20, step: 0.5, def: 4, label: 'Space between tags (mm)' }
});
const LF_CHOICES = Object.freeze({ type: ['clip', 'tie'], mode: ['raised', 'sunk'], tieEnds: ['one', 'both'], tie: [...LF_TIES.map(t => t.key), 'own'] });
const LF_DEFAULTS = Object.freeze({
  type: 'clip', mode: 'raised', tieEnds: 'one', tie: 'plt2i', typeface: 'sans',
  ...Object.fromEntries(Object.entries(LF_RANGES).map(([k, r]) => [k, r.def])),
  tagColor: '#E8E4DA', textColor: '#2A241F'
});

const lfIsColor = c => typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c);
const lfOnStep = (x, r) => (r.down ? Math.floor(x / r.step + 1e-9) : Math.round(x / r.step)) * r.step;
const lfRound = x => Number(Number(x).toFixed(4));

// Settings as typed -> settings in range and on their step, with a note for each change. A tie
// preset sets the tie's width and thickness from the maker's drawing; 'own' keeps the typed ones.
function lfNormalize(input = {}) {
  const s = { ...LF_DEFAULTS }, notes = [];
  const src = input && typeof input === 'object' ? input : {};
  for (const [k, list] of Object.entries(LF_CHOICES)) if (list.includes(src[k])) s[k] = src[k];
  for (const [k, r] of Object.entries(LF_RANGES)) {
    if (src[k] === undefined || src[k] === null || src[k] === '') continue;
    const x = Number(src[k]);
    if (!Number.isFinite(x)) { notes.push(`${r.label}: not a number, kept ${s[k]}.`); continue; }
    const v = lfRound(lfOnStep(Math.min(r.max, Math.max(r.min, x)), r));
    if (Math.abs(v - x) > 1e-9) notes.push(`${r.label}: ${x} is outside ${r.min} to ${r.max} or off its ${r.step} step, used ${v}.`);
    s[k] = v;
  }
  const preset = LF_TIES.find(t => t.key === s.tie);
  if (preset) { s.tieW = preset.width; s.tieT = preset.thickness; }
  if (s.ringH < s.tagT) { notes.push(`The clip is at least as long as the tag is thick: ${s.tagT} mm used.`); s.ringH = s.tagT; }
  if (TYPEFACES.some(t => t.key === src.typeface)) s.typeface = src.typeface;
  if (lfIsColor(src.tagColor)) s.tagColor = src.tagColor.toUpperCase();
  if (lfIsColor(src.textColor)) s.textColor = src.textColor.toUpperCase();
  return { settings: s, notes };
}

// ---- plans -----------------------------------------------------------------------------------
// Clip: bore radius ri = cable / 2 + allowance, ring outside ro = ri + wall, centre (-ri, tagH / 2),
// opening of width mouth x cable on the -x side (a slot from the centre outwards: the gap at the
// bore is exactly that wide). The ring's wall reaches x = wall into the tag.
function lfClipPlan(s, cableD = s.cableD) {
  const ri = cableD / 2 + s.fit, ro = ri + s.wall;
  const cx = -ri, cy = s.tagH / 2;
  const mouthW = s.mouth * cableD;
  return { cableD, ri, ro, cx, cy, mouthW, ringH: Math.max(s.ringH, s.tagT), textX0: s.wall, textX1: s.tagL };
}
// Tie: slots sx (along x) by sy (along y); a tab of sx + 2 walls at one end or both; two slots per
// tab, one wall in from each long edge.
function lfTiePlan(s) {
  const sx = s.tieW + 2 * s.tieFit, sy = s.tieT + 2 * s.tieFit;
  const tab = sx + 2 * s.wall;
  const ends = s.tieEnds === 'both' ? [tab / 2, s.tagL - tab / 2] : [tab / 2];
  const ys = [s.wall + sy / 2, s.tagH - s.wall - sy / 2];
  const slots = ends.flatMap(x => ys.map(y => ({ x, y, w: sx, h: sy })));
  return { sx, sy, tab, slots, textX0: tab, textX1: s.tieEnds === 'both' ? s.tagL - tab : s.tagL };
}
// Where the text may go on the face (tag coordinates), less the border.
function lfTextBox(s, plan) {
  const x0 = plan.textX0 + s.margin, x1 = plan.textX1 - s.margin, y0 = s.margin, y1 = s.tagH - s.margin;
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}
// Reasons the tag cannot be made as set, before any geometry. `cableD` may come from a list row.
function lfPlanProblems(s, cableD = s.cableD) {
  const out = [];
  if (s.type === 'clip') {
    const r = LF_RANGES.cableD;
    if (!(cableD >= r.min - 1e-9 && cableD <= r.max + 1e-9)) out.push(`Cable diameter ${cableD} mm is outside ${r.min} to ${r.max} mm.`);
  } else {
    const p = lfTiePlan(s);
    const need = 2 * p.sy + 3 * s.wall;
    if (s.tagH < need - 1e-9) out.push(`Two tie slots (${fmtMm(p.sy, 2)} each) and their walls need a tag ${fmtMm(need, 2)} high; it is ${fmtMm(s.tagH)}.`);
    if (p.textX1 - p.textX0 < 2 * s.margin + 1) out.push(`The tie tab${s.tieEnds === 'both' ? 's take' : ' takes'} ${fmtMm(p.tab * (s.tieEnds === 'both' ? 2 : 1), 2)} of the ${fmtMm(s.tagL)} tag: no room is left for text. Make the tag longer.`);
  }
  if (s.mode === 'sunk' && s.textZ > s.tagT - LF_MIN_SKIN + 1e-9) out.push(`Sunk text ${fmtMm(s.textZ)} deep leaves less than ${fmtMm(LF_MIN_SKIN)} of a ${fmtMm(s.tagT)} tag under it. Make the text shallower or the tag thicker.`);
  return out;
}

// ---- lists -----------------------------------------------------------------------------------
// One tag a line: "text", "first line | second line", and for clips an optional cable diameter
// after a ";" ("NAS LAN ; 6.2", "Desk lamp ; 4,5 mm"). Empty lines are skipped and counted; a
// list is cut at LF_MAX_TAGS and the rest counted. A row whose diameter cannot be read keeps its
// text and gets a problem, so it is listed as left out with the reason.
function lfParseDiameter(raw) {
  const t = String(raw ?? '').trim().replace(/\s*mm$/i, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}
function lfParseList(text) {
  const rows = String(text ?? '').replace(/^\ufeff/, '').split(/\r\n|\n|\r/);
  const tags = [];
  let empty = 0;
  rows.forEach((row, i) => {
    const cut = row.lastIndexOf(LF_DIAMETER_SEPARATOR);
    const body = cut >= 0 ? row.slice(0, cut) : row;
    const { lines, extra } = splitLines(body);
    const tail = cut >= 0 ? row.slice(cut + 1).trim() : '';
    if (!lines.length && !tail) { if (i < rows.length - 1 || row.trim()) empty++; return; }
    const tag = { lines, extra, cableD: null, problems: [] };
    if (!lines.length) tag.problems.push('The line has no text before the “;”.');
    if (cut >= 0) {
      const d = lfParseDiameter(tail);
      if (d === null) tag.problems.push(`“${tail.slice(0, 20)}” after the “;” is not a diameter in mm.`);
      else tag.cableD = d;
    }
    tags.push(tag);
  });
  return { tags: tags.slice(0, LF_MAX_TAGS), total: tags.length, over: Math.max(0, tags.length - LF_MAX_TAGS), empty };
}
const lfRowText = tag => `${joinLines(tag.lines)}${tag.cableD !== null && tag.cableD !== undefined ? ` ${LF_DIAMETER_SEPARATOR} ${tag.cableD}` : ''}`;

// The five cable diameters of the fit test: the set one and 0.5 and 1 mm either side, in range.
function lfFitDiameters(cableD) {
  const r = LF_RANGES.cableD;
  return [-1, -0.5, 0, 0.5, 1].map(d => lfRound(cableD + d)).filter(d => d >= r.min - 1e-9 && d <= r.max + 1e-9);
}
const lfFitLabel = d => String(lfRound(d));

// ---- project file ----------------------------------------------------------------------------
const LF_PROJECT_KIND = 'hawkridge-loopflag-project';
function lfExportProject({ settings, single = '', list = '' }) {
  return JSON.stringify({ kind: LF_PROJECT_KIND, version: 1, app: `${LF_APP} ${LF_VERSION}`, settings: lfNormalize(settings).settings, single: String(single).slice(0, 200), list: String(list).slice(0, 20000) }, null, 2) + '\n';
}
function lfImportProject(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This is not a LoopFlag project file (it is not JSON).'); }
  if (!data || data.kind !== LF_PROJECT_KIND) throw new Error('This is not a LoopFlag project file.');
  if (data.version !== 1) throw new Error(`Project file version ${data.version} is newer than this app.`);
  const { settings, notes } = lfNormalize(data.settings);
  return { settings, notes, single: typeof data.single === 'string' ? data.single.slice(0, 200) : '', list: typeof data.list === 'string' ? data.list.slice(0, 20000) : '' };
}

// ---- geometry.mjs
// LoopFlag geometry with manifold-3d (`M` initialised, setup() called). One tag = the plate (a
// rounded rectangle, z 0 .. tagT) plus either the clip ring or the tie slots (core.mjs plans), plus
// its text:
//   raised: the text stands textZ on the face. The one-colour part is the body and the text reaching
//           LF_TEXT_JOIN into it, one solid.
//   sunk:   the text is cut textZ into the face. The one-colour part is the body with the text
//           engraved; the two-colour 3MF has the body with pockets and the text filling them.
// Text fitting and the thinnest-line check are TagSlot's and NameRun's (tagslot/core.mjs,
// shared/text.mjs). Nothing is shrunk silently: a line thinner than the set minimum at the size that
// fits is refused with the reason. Everything is moved so the part's corner sits at x = 0, y = 0;
// `out.shift` says by how much (the plan's coordinates plus the shift are the part's).

const LF_TEXT_JOIN = 0.2; // raised text reaches this far into the face, so it is one solid with it
const LF_SEGMENTS = 128; // segments in a full circle (bore, ring, corners)
const LF_EPS = 1e-3;

function lfRoundRect(M, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2 - LF_EPS, h / 2 - LF_EPS));
  const inner = new M.CrossSection([[[rr, rr], [w - rr, rr], [w - rr, h - rr], [rr, h - rr]]]);
  const out = inner.offset(rr, 'Round', 2, LF_SEGMENTS);
  inner.delete();
  return out;
}
const lfRect = (M, x0, y0, x1, y1) => new M.CrossSection([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]);
const lfCornerRadius = s => Math.min(2, s.tagH / 4);

// Builds one tag. `lines`: up to two cleaned lines (may be empty: a tag with no text).
// Returns Manifolds (caller disposes with out.dispose()) and the report.
function lfBuildTag(M, font, lines, s, { cableD = s.cableD, extra = 0 } = {}) {
  const { CrossSection, Manifold } = M;
  const bag = [];
  const k = o => { bag.push(o); return o; };
  const out = { problems: [], warnings: [], dispose: () => { for (const o of bag) o.delete(); bag.length = 0; } };
  out.problems.push(...lfPlanProblems(s, cableD));
  const plan = s.type === 'clip' ? lfClipPlan(s, cableD) : lfTiePlan(s);
  out.plan = plan;
  if (lines.length) out.problems.push(...textProblems(font, lines, extra));
  if (out.problems.length) return out;
  const box = lfTextBox(s, plan);

  // ---- text (2D, tag coordinates) ----
  let letters = null;
  if (lines.length) {
    const fit = fitText(font, lines, box, s);
    if (fit.problem) { out.problems.push(fit.problem); return out; }
    out.textSize = fit.size;
    const sections = [];
    fit.lines.forEach((p, i) => {
      const moved = { ...p.layout, glyphs: p.layout.glyphs.map(g => ({ ...g, contours: g.contours.map(c => c.map(([x, y]) => [x + p.dx, y + p.dy])) })) };
      const sec = k(CrossSection.nonZero(moved.glyphs.flatMap(g => g.contours)));
      const { thin, narrow } = strokeCheck(M, sec, moved, s.minStroke);
      if (thin.length) out.problems.push(`Line ${i + 1} (“${lines[i]}”): lines thinner than ${s.minStroke} mm in ${thin.map(c => `“${c}”`).join(', ')} at ${fit.size} mm, the largest text that fits${lines.length > 1 ? ' two lines' : ''} on this tag. Ways out: fewer characters${lines.length > 1 ? ', one line instead of two' : ''}, a longer or taller tag, or a lower “thinnest line” setting if your printer makes finer lines.`);
      if (narrow.length) out.warnings.push(`Line ${i + 1}: gaps narrower than ${s.minStroke} mm in ${narrow.map(c => `“${c}”`).join(', ')} at ${fit.size} mm: the letters may run together there.`);
      sections.push(sec);
    });
    if (out.problems.length) return out;
    letters = sections.length === 1 ? sections[0] : k(CrossSection.union(sections));
  }

  // ---- body ----
  const T = s.tagT;
  const plate2d = k(lfRoundRect(M, s.tagL, s.tagH, lfCornerRadius(s)));
  let body;
  if (s.type === 'clip') {
    const p = plan;
    const ringOuter = k(k(CrossSection.circle(p.ro, LF_SEGMENTS)).translate([p.cx, p.cy]));
    // The bore polygon lies outside its circle (flats at ri), so the narrowest width is the bore itself.
    const bore = k(k(CrossSection.circle(p.ri / Math.cos(Math.PI / LF_SEGMENTS), LF_SEGMENTS)).translate([p.cx, p.cy]));
    const mouth = k(lfRect(M, p.cx - p.ro - 1, p.cy - p.mouthW / 2, p.cx, p.cy + p.mouthW / 2));
    const cut = k(k(k(bore.add(mouth)).extrude(p.ringH + 2)).translate([0, 0, -1]));
    const solid = k(Manifold.union([k(plate2d.extrude(T)), k(ringOuter.extrude(p.ringH))]));
    body = k(solid.subtract(cut));
  } else {
    const holes = plan.slots.map(sl => k(lfRect(M, sl.x - sl.w / 2, sl.y - sl.h / 2, sl.x + sl.w / 2, sl.y + sl.h / 2)));
    const cut = k(k(k(CrossSection.union(holes)).extrude(T + 2)).translate([0, 0, -1]));
    body = k(k(plate2d.extrude(T)).subtract(cut));
  }
  const bb = body.boundingBox();
  const shift = [-bb.min[0], -bb.min[1], 0];
  out.shift = shift;
  const height = Math.max(bb.max[2], letters && s.mode === 'raised' ? T + s.textZ : 0);
  out.size = [lfRound(bb.max[0] - bb.min[0]), lfRound(bb.max[1] - bb.min[1]), lfRound(height)];
  const moved = o => k(o.translate(shift));
  if (!letters) { out.body = moved(body); out.text = null; out.one = out.body; return out; }
  if (s.mode === 'raised') {
    out.body = moved(body);
    out.text = moved(k(k(letters.extrude(s.textZ)).translate([0, 0, T])));
    const anchored = k(k(letters.extrude(s.textZ + LF_TEXT_JOIN)).translate([0, 0, T - LF_TEXT_JOIN]));
    out.one = moved(k(Manifold.union([body, anchored])));
  } else {
    const pocket = k(k(letters.extrude(s.textZ + 1)).translate([0, 0, T - s.textZ]));
    out.body = moved(k(body.subtract(pocket)));
    out.text = moved(k(k(letters.extrude(s.textZ)).translate([0, 0, T - s.textZ])));
    out.one = out.body;
  }
  return out;
}

// The fit test: one clip for each of lfFitDiameters(cableD), each marked with its cable diameter,
// set out in a column `gap` apart, as one part list. Returns {pieces: [{d, built, at}], size, problems}.
const LF_FIT_TAG_LENGTH = 22;
function lfFitTest(M, font, s, { gap = 3 } = {}) {
  const fs = { ...s, type: 'clip', mode: 'raised', tagL: LF_FIT_TAG_LENGTH };
  const pieces = [], problems = [];
  let y = 0, w = 0;
  for (const d of lfFitDiameters(s.cableD)) {
    const built = lfBuildTag(M, font, [lfFitLabel(d)], fs, { cableD: d });
    if (built.problems.length || !built.one) { problems.push(`${lfFitLabel(d)} mm: ${built.problems.join(' ')}`); built.dispose(); continue; }
    pieces.push({ d, built, at: [0, y, 0] });
    y += built.size[1] + gap;
    w = Math.max(w, built.size[0]);
  }
  return { pieces, problems, size: [w, Math.max(0, y - gap), Math.max(0, ...pieces.map(p => p.built.size[2]))], dispose: () => { for (const p of pieces) p.built.dispose(); } };
}

// Plain indexed mesh {positions: Float32Array, indices: Uint32Array}, moved by `offset`.
function lfMesh(manifold, offset = [0, 0, 0]) {
  const mesh = manifold.getMesh();
  const n = mesh.vertProperties.length / mesh.numProp;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) positions[i * 3 + j] = mesh.vertProperties[i * mesh.numProp + j] + offset[j];
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}
// Several meshes as one (separate bodies in one STL).
function lfJoinMeshes(meshes) {
  const nv = meshes.reduce((a, m) => a + m.positions.length, 0), ni = meshes.reduce((a, m) => a + m.indices.length, 0);
  const positions = new Float32Array(nv), indices = new Uint32Array(ni);
  let pv = 0, pi = 0;
  for (const m of meshes) {
    positions.set(m.positions, pv);
    for (let i = 0; i < m.indices.length; i++) indices[pi + i] = m.indices[i] + pv / 3;
    pv += m.positions.length; pi += m.indices.length;
  }
  return { positions, indices };
}
// The objects of one tag in a 3MF: body and text in their colours (one object when there is no text).
function lfObjects(built, name, s) {
  if (!built.text) return [{ name, mesh: lfMesh(built.one), color: s.tagColor }];
  return [{ name: `${name} tag`, mesh: lfMesh(built.body), color: s.tagColor }, { name: `${name} text`, mesh: lfMesh(built.text), color: s.textColor }];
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
// LoopFlag runs: a list of cables at once. Each tag is made or left out with its reasons; nothing
// is made silently wrong. One ZIP holds:
//   tags/NNN-<text>.stl     every tag in one colour, one file each
//   plates/plate-NN.3mf     the tags laid out on plates for the bed, in two colours
//   loopflag-tags.txt       what was made, for which cable, on which plate, and what was left out
// The fit test is one STL: five clips for the set cable diameter and 0.5 and 1 mm either side.

const LF_RUN_REPORT = 'loopflag-tags.txt';
const lfPlateName = i => `plates/plate-${String(i + 1).padStart(2, '0')}.3mf`;
const lfFitFileName = s => `loopflag-fit-test-${lfFitLabel(s.cableD)}mm.stl`;

function lfWhat(s, cableD) {
  if (s.type === 'clip') return `clip for a ${fmtMm(cableD)} cable`;
  return `tie tag, ${s.tieEnds === 'both' ? 'slots at both ends' : 'slots at one end'} for a ${fmtMm(s.tieW)} x ${fmtMm(s.tieT)} tie`;
}

function lfRunReport(made, left, s, faceName, bed) {
  return [
    `${LF_APP} ${LF_VERSION} · ${faceName} · ${s.mode} text · ${s.type === 'clip' ? 'clip-on tags' : 'tie-on tags'} · tag ${s.tagL} x ${s.tagH} x ${s.tagT} mm · bed ${bed.w} x ${bed.d} mm`,
    '',
    `Made (${made.length}):`,
    ...made.map(r => `  ${String(r.index + 1).padStart(3, '0')}  ${joinLines(r.lines) || '(no text)'}  ·  ${r.what}  ·  text ${fmtMm(r.textSize ?? 0, 2)}  ->  ${r.file}, ${r.plate}${r.warnings?.length ? `  (note: ${r.warnings.join(' ')})` : ''}`),
    '',
    `Left out (${left.length}):`,
    ...(left.length ? left.map(r => `  ${String(r.index + 1).padStart(3, '0')}  ${joinLines(r.lines || []) || '(no text)'}  -  ${r.reasons.join(' ')}`) : ['  none']),
    ''
  ].join('\n');
}

// entries: [{lines, extra?, cableD?, problems?}]; bed {w, d}.
function lfRun(M, font, entries, s, { bed, faceName = '', onProgress = () => {} } = {}) {
  const list = entries.slice(0, LF_MAX_TAGS);
  const made = [], left = [], parts = [], files = [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.problems?.length) { left.push({ index: i, lines: e.lines, reasons: e.problems }); onProgress(i + 1, list.length); continue; }
    const cableD = e.cableD ?? s.cableD;
    const b = lfBuildTag(M, font, e.lines, s, { cableD, extra: e.extra || 0 });
    try {
      if (b.problems.length || !b.one) { left.push({ index: i, lines: e.lines, reasons: b.problems }); continue; }
      if (b.size[0] > bed.w + 1e-9 || b.size[1] > bed.d + 1e-9) { left.push({ index: i, lines: e.lines, reasons: [`The tag (${b.size[0]} x ${b.size[1]} mm) does not fit the ${bed.w} x ${bed.d} mm bed.`] }); continue; }
      const name = joinLines(e.lines) || 'tag';
      const file = `tags/${labelFileName(i, e.lines, 'stl')}`;
      files.push({ name: file, data: stlBinary(lfMesh(b.one), name, LF_APP) });
      parts.push({ index: i, size: b.size, objects: lfObjects(b, name, s) });
      made.push({ index: i, lines: e.lines, cableD: s.type === 'clip' ? cableD : null, what: lfWhat(s, cableD), textSize: b.textSize, file, plate: '', warnings: b.warnings });
    } finally { b.dispose(); onProgress(i + 1, list.length); }
  }
  const packed = packPlates(parts.map(p => ({ w: p.size[0], h: p.size[1] })), { bedW: bed.w, bedD: bed.d, gap: s.plateGap });
  const plates = packed.plates.map(p => ({ file: lfPlateName(p.index), tags: p.items.length }));
  for (const p of packed.plates) {
    const objects = [];
    for (const pi of p.items) {
      const part = parts[pi], at = packed.placed[pi];
      for (const o of part.objects) objects.push({ ...o, offset: [at.x, at.y, 0] });
      made.find(m => m.index === part.index).plate = lfPlateName(p.index);
    }
    files.push({ name: lfPlateName(p.index), data: threeMF(objects, { title: `LoopFlag plate ${p.index + 1}`, app: LF_APP }) });
  }
  files.push({ name: LF_RUN_REPORT, data: new TextEncoder().encode(lfRunReport(made, left, s, faceName, bed)) });
  return { bytes: zipStore(files), made, left, plates, files: files.map(f => f.name) };
}

// The fit test as one binary STL (five separate bodies). Returns {bytes, diameters, problems, size}.
function lfFitTestStl(M, font, s) {
  const t = lfFitTest(M, font, s);
  try {
    if (!t.pieces.length) throw new Error(t.problems.join(' ') || 'No fit-test clip could be made.');
    const mesh = lfJoinMeshes(t.pieces.map(p => lfMesh(p.built.one, p.at)));
    return { bytes: stlBinary(mesh, `fit test ${t.pieces.map(p => lfFitLabel(p.d)).join(' ')} mm`, LF_APP), diameters: t.pieces.map(p => p.d), problems: t.problems, size: t.size };
  } finally { t.dispose(); }
}

// ---- worker.mjs
// LoopFlag geometry worker. The build prepends the manifold-3d import, so this file only uses the
// bundled modules and `ManifoldModule`. Typefaces are fetched from this site (same folder).
// Messages in:  {id, type: 'build', settings, text}                 preview meshes and the report
//               {id, type: 'export', settings, text, kind: 'stl'|'3mf'}
//               {id, type: 'run', settings, entries, bed, faceName}  a list of cables (ZIP)
//               {id, type: 'fit-test', settings}                      five clips around the set diameter (STL)
// Messages out: {type: 'ready'} once, then {id, ok, ...} per request ({id, progress} during a run).
const lfManifold = ManifoldModule().then(m => { m.setup(); return m; });
lfManifold.then(() => self.postMessage({ type: 'ready' }), error => self.postMessage({ type: 'fatal', error: String(error?.message || error) }));

const lfFonts = new Map();
async function lfFont(key) {
  if (lfFonts.has(key)) return lfFonts.get(key);
  const face = TYPEFACES.find(t => t.key === key);
  if (!face) throw new Error(`Unknown typeface: ${key}`);
  const res = await fetch(new URL(face.file, self.location.href));
  if (!res.ok) throw new Error(`The typeface ${face.name} could not be loaded (${res.status}).`);
  const f = parseFont(new Uint8Array(await res.arrayBuffer()));
  lfFonts.set(key, f);
  return f;
}

self.onmessage = async ({ data }) => {
  const { id } = data;
  let built = null;
  try {
    const M = await lfManifold;
    const t0 = performance.now();
    const s = lfNormalize(data.settings).settings;
    const font = await lfFont(s.typeface);
    if (data.type === 'fit-test') {
      const r = lfFitTestStl(M, font, s);
      self.postMessage({ id, ok: true, bytes: r.bytes, diameters: r.diameters, problems: r.problems }, [r.bytes.buffer]);
    } else if (data.type === 'build' || data.type === 'export') {
      const { lines, extra } = splitLines(data.text);
      built = lfBuildTag(M, font, lines, s, { extra });
      if (data.type === 'build') {
        if (!built.one) { self.postMessage({ id, ok: true, problems: built.problems, warnings: built.warnings, meshes: null }); return; }
        const meshes = { body: lfMesh(built.body), text: built.text ? lfMesh(built.text) : null };
        const transfer = [meshes.body, meshes.text].filter(Boolean).flatMap(m => [m.positions.buffer, m.indices.buffer]);
        const p = built.plan;
        const info = s.type === 'clip'
          ? { bore: lfRound(2 * p.ri), mouth: lfRound(p.mouthW), ring: lfRound(2 * p.ro), ringH: p.ringH }
          : { slot: [lfRound(p.sx), lfRound(p.sy)], slots: p.slots.length, tab: lfRound(p.tab) };
        self.postMessage({ id, ok: true, meshes, problems: built.problems, warnings: built.warnings, size: built.size, textSize: built.textSize ?? 0, info, status: built.one.status(), tris: built.one.numTri(), ms: Math.round(performance.now() - t0) }, transfer);
        return;
      }
      if (!built.one || built.problems.length) throw new Error(built.problems.join(' '));
      const name = joinLines(lines) || 'tag';
      let bytes;
      if (data.kind === 'stl') bytes = stlBinary(lfMesh(built.one), name, LF_APP);
      else if (data.kind === '3mf') bytes = threeMF(lfObjects(built, name, s), { title: `${name} cable tag`, app: LF_APP });
      else throw new Error(`Unknown export: ${data.kind}`);
      self.postMessage({ id, ok: true, bytes, warnings: built.warnings }, [bytes.buffer]);
    } else if (data.type === 'run') {
      const r = lfRun(M, font, data.entries, s, { bed: data.bed, faceName: data.faceName || '', onProgress: (done, total) => self.postMessage({ id, progress: done, total }) });
      self.postMessage({ id, ok: true, bytes: r.bytes, made: r.made, left: r.left, plates: r.plates, files: r.files, ms: Math.round(performance.now() - t0) }, [r.bytes.buffer]);
    } else throw new Error(`Unknown request: ${data.type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error?.message || error) });
  } finally { built?.dispose(); }
};
