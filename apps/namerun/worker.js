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

// ---- geometry.mjs
// NameRun geometry with manifold-3d. `M` is an initialised manifold-3d module (setup() called).
// A tag is built from layoutText() + tagPlan() (core.mjs):
//   base:    the bar (rounded rectangle around the letters) or the outline (the letters and a
//            spine joining them, grown by the border), plus the ring, minus the ring hole;
//            z 0 .. baseThickness.
//   raised:  letters from the base top up by letterHeight. The one-colour tag is the base plus
//            the letters reaching JOIN mm down into the base, so they are one solid with it.
//   inlaid:  letters sunk inlayDepth into the base. The two-colour 3MF has the base with the
//            letter pockets and the letters filling them; the one-colour STL is the base with
//            the letters engraved.
// Nothing here guesses: a name the typeface cannot draw, letters or gaps thinner than the set
// minimum, or an outline base that falls apart is reported in `problems`.

const JOIN = 0.2;
const CIRCLE_SEGMENTS = 96;
const EPS = 1e-3;

function roundedRect(M, { x0, y0, x1, y1, r }) {
  const { CrossSection } = M;
  const rr = Math.min(r, (x1 - x0) / 2 - EPS, (y1 - y0) / 2 - EPS);
  const inner = new CrossSection([[[x0 + rr, y0 + rr], [x1 - rr, y0 + rr], [x1 - rr, y1 - rr], [x0 + rr, y1 - rr]]]);
  const out = inner.offset(rr, 'Round', 2, CIRCLE_SEGMENTS);
  inner.delete();
  return out;
}
function circle(M, cx, cy, r) {
  const c = M.CrossSection.circle(r, CIRCLE_SEGMENTS);
  const out = c.translate([cx, cy]);
  c.delete();
  return out;
}
function parts(section) { if (section.isEmpty()) return []; return section.decompose(); }

// Builds one tag. Returns Manifolds (caller disposes with out.dispose()) and the report.
// `want`: 'all' builds everything; 'check' stops after the 2D checks (no solids).
function buildTag(M, font, name, style, { bed = null, check = true } = {}) {
  const { CrossSection, Manifold } = M;
  const bag = [];
  const k = o => { bag.push(o); return o; };
  const out = { problems: [], warnings: [], dispose: () => { for (const o of bag) o.delete(); bag.length = 0; } };
  const pre = nameProblems(font, name);
  if (pre.length) { out.problems.push(...pre); return out; }
  const layout = layoutText(font, name, style);
  const plan = tagPlan(layout, style);
  out.layout = layout; out.plan = plan;

  const letters = k(CrossSection.nonZero(layout.contours));
  if (check) {
    const { thin, narrow } = strokeCheck(M, letters, layout, style.minStroke);
    if (thin.length) out.problems.push(`Lines thinner than ${style.minStroke} mm in ${thin.map(c => `"${c}"`).join(', ')} at this size.`);
    // A narrow gap still prints (the letters run together there), so it is a warning that is
    // shown and written into the list report, not a reason to leave the name out.
    if (narrow.length) out.warnings.push(`Gaps narrower than ${style.minStroke} mm in ${narrow.map(c => `"${c}"`).join(', ')} at this size: the letters may run together there.`);
  }

  // ---- base outline (2D) ----
  let base2d;
  if (style.base === 'bar') base2d = k(roundedRect(M, plan.bar));
  else {
    const s = plan.spine;
    const spine = k(new CrossSection([[[s.x0, s.y0], [s.x1, s.y0], [s.x1, s.y1], [s.x0, s.y1]]]));
    const joined = k(letters.add(spine));
    base2d = k(joined.offset(style.margin, 'Round', 2, CIRCLE_SEGMENTS));
  }
  if (plan.ring) {
    const { cx, cy, rHole, rOuter } = plan.ring;
    base2d = k(k(base2d.add(k(circle(M, cx, cy, rOuter)))).subtract(k(circle(M, cx, cy, rHole))));
  }
  const islands = parts(base2d);
  out.islands = islands.length;
  for (const p of islands) p.delete();
  if (out.islands !== 1) out.problems.push(`The outline base falls into ${out.islands} pieces (an accent or dot would stand on its own). Choose the bar base or a wider border.`);

  // Everything moves so the tag's corner sits at x = 0, y = 0.
  const bb = base2d.bounds();
  const shift = [-bb.min[0], -bb.min[1], 0];
  out.shift = shift;
  out.size = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], style.mode === 'raised' ? style.baseThickness + style.letterHeight : style.baseThickness];
  if (bed && (out.size[0] > bed.w + 1e-9 || out.size[1] > bed.d + 1e-9)) out.problems.push(`The tag is ${out.size[0].toFixed(1)} × ${out.size[1].toFixed(1)} mm, larger than the ${bed.w} × ${bed.d} mm bed.`);

  // ---- solids ----
  const T = style.baseThickness;
  const base = k(k(base2d.extrude(T)).translate(shift));
  if (style.mode === 'raised') {
    const H = style.letterHeight;
    out.letters = k(k(k(letters.extrude(H)).translate([0, 0, T])).translate(shift));
    const anchored = k(k(k(letters.extrude(H + JOIN)).translate([0, 0, T - JOIN])).translate(shift));
    out.base = base;
    out.one = k(Manifold.union([base, anchored]));
    out.union = out.one;
  } else {
    const D = style.inlayDepth;
    const cut = k(k(k(letters.extrude(D + 1)).translate([0, 0, T - D])).translate(shift));
    out.base = k(base.subtract(cut));
    out.letters = k(k(k(letters.extrude(D)).translate([0, 0, T - D])).translate(shift));
    out.one = out.base; // one colour: the letters engraved
    out.union = base;   // base and letters together: the plain block
  }
  out.letterCount = layout.glyphs.filter(g => g.contours.length).length;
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

// ---- list.mjs
// NameRun list mode (Pro): one style for a whole list of names. Each name is either made or
// left out with its reasons; nothing is made silently wrong.
//   output 'zip':    one file per name (STL in one colour, 3MF in two colours) in one ZIP
//   output 'plates': the tags laid out on plates for the bed, one 3MF per plate, in one ZIP
// Every ZIP also holds namerun-list.txt: what was made, in which file, and what was left out.

const LIST_REPORT_FILE = 'namerun-list.txt';
const plateFileName = i => `plate-${String(i + 1).padStart(2, '0')}.3mf`;

function tagObjects(built, name, style, colours) {
  if (colours === 'one') return [{ name, mesh: meshOf(built.one) }];
  return [{ name: `${name} base`, mesh: meshOf(built.base), color: style.baseColor }, { name: `${name} letters`, mesh: meshOf(built.letters), color: style.letterColor }];
}

function listReport(made, left, style, faceName) {
  return [
    `NameRun ${NR_VERSION} · ${faceName} · ${style.size} mm capitals · ${style.mode} letters · ${style.base} base · ring ${style.ring}`,
    '',
    `Made (${made.length}):`,
    ...made.map(r => `  ${String(r.index + 1).padStart(3, '0')}  ${r.name}  ->  ${r.file}${r.warnings?.length ? `  (note: ${r.warnings.join(' ')})` : ''}`),
    '',
    `Left out (${left.length}):`,
    ...(left.length ? left.map(r => `  ${String(r.index + 1).padStart(3, '0')}  ${r.name || '(empty)'}  -  ${r.reasons.join(' ')}`) : ['  none']),
    ''
  ].join('\n');
}

function runList(M, font, names, style, { output = 'zip', colours = 'two', faceName = '', onProgress = () => {} } = {}) {
  const list = names.slice(0, MAX_LIST_NAMES);
  const two = colours !== 'one';
  const ext = output === 'zip' && !two ? 'stl' : '3mf';
  const bed = { w: style.bedW, d: style.bedD };
  const made = [], left = [], tags = [], files = [];
  for (let i = 0; i < list.length; i++) {
    const name = cleanName(list[i]);
    const b = buildTag(M, font, name, style, { bed });
    try {
      if (b.problems.length || !b.one) { left.push({ index: i, name, reasons: b.problems }); continue; }
      if (output === 'zip') {
        const file = fileNameFor(i, name, ext);
        files.push({ name: file, data: ext === 'stl' ? stlBinary(meshOf(b.one), name, APP_NAME) : threeMF(tagObjects(b, name, style, 'two'), { title: `${name} name tag`, app: APP_NAME }) });
        made.push({ index: i, name, file, warnings: b.warnings });
      } else {
        tags.push({ index: i, name, size: b.size, objects: tagObjects(b, name, style, two ? 'two' : 'one') });
        made.push({ index: i, name, file: '', warnings: b.warnings });
      }
    } finally { b.dispose(); onProgress(i + 1, list.length); }
  }
  let plates = [];
  if (output === 'plates') {
    const packed = packPlates(tags.map(t => ({ w: t.size[0], h: t.size[1] })), { bedW: style.bedW, bedD: style.bedD, gap: style.plateGap });
    plates = packed.plates.map(p => ({ file: plateFileName(p.index), names: p.items.map(ti => tags[ti].name) }));
    for (const p of packed.plates) {
      const objects = [];
      for (const ti of p.items) {
        const t = tags[ti], at = packed.placed[ti];
        for (const o of t.objects) objects.push({ ...o, offset: [at.x, at.y, 0] });
        made.find(m => m.index === t.index).file = plateFileName(p.index);
      }
      files.push({ name: plateFileName(p.index), data: threeMF(objects, { title: `NameRun plate ${p.index + 1}`, app: APP_NAME }) });
    }
  }
  files.push({ name: LIST_REPORT_FILE, data: new TextEncoder().encode(listReport(made, left, style, faceName)) });
  return { bytes: zipStore(files), made, left, plates, files: files.map(f => f.name) };
}

// ---- worker.mjs
// NameRun geometry worker. The build prepends the manifold-3d import, so this file only uses
// the bundled modules and `ManifoldModule`. Typefaces are fetched from this site (same folder as
// the worker) or handed over as bytes (the user's own file, never sent anywhere).
// Messages in:  {id, type: 'font', key, bytes?}             load a typeface (bytes for your own)
//               {id, type: 'build', font, name, style}       preview meshes and the report
//               {id, type: 'export', font, name, style, kind: 'stl'|'3mf'}
//               {id, type: 'list', font, faceName, names, style, output: 'zip'|'plates', colours: 'one'|'two'}
// Messages out: {type: 'ready'} once, then {id, ok, ...} per request ({id, progress} during a list).
const nrManifold = ManifoldModule().then(m => { m.setup(); return m; });
nrManifold.then(() => self.postMessage({ type: 'ready' }), error => self.postMessage({ type: 'fatal', error: String(error?.message || error) }));

const fonts = new Map();
async function loadFont(key, bytes) {
  if (bytes) { const f = parseFont(bytes); fonts.set(key, f); return f; }
  if (fonts.has(key)) return fonts.get(key);
  const face = TYPEFACES.find(t => t.key === key);
  if (!face) throw new Error(key === OWN_TYPEFACE ? 'Open your typeface file again.' : `Unknown typeface: ${key}`);
  const res = await fetch(new URL(face.file, self.location.href));
  if (!res.ok) throw new Error(`The typeface ${face.name} could not be loaded (${res.status}).`);
  const f = parseFont(new Uint8Array(await res.arrayBuffer()));
  fonts.set(key, f);
  return f;
}
function fontInfo(f) {
  const range = (a, b) => { const miss = []; for (let cp = a; cp <= b; cp++) if (!f.hasChar(cp) && cp !== 0xad) miss.push(String.fromCodePoint(cp)); return miss; };
  return { family: f.family, style: f.style, glyphs: f.numGlyphs, kerning: f.hasPairKerning, missingBasic: range(0x21, 0x7e), missingLatin1: range(0xa1, 0xff), missingExtA: range(0x100, 0x17f) };
}

self.onmessage = async ({ data }) => {
  const { id } = data;
  let built = null;
  try {
    const M = await nrManifold;
    const t0 = performance.now();
    if (data.type === 'font') {
      const f = await loadFont(data.key, data.bytes || null);
      self.postMessage({ id, ok: true, info: fontInfo(f) });
      return;
    }
    const font = await loadFont(data.font);
    const style = normalizeStyle(data.style).style;
    const bed = { w: style.bedW, d: style.bedD };
    if (data.type === 'build') {
      built = buildTag(M, font, data.name, style, { bed });
      if (!built.one) { self.postMessage({ id, ok: true, problems: built.problems, meshes: null }); return; }
      const meshes = { base: meshOf(built.base), letters: meshOf(built.letters) };
      const transfer = Object.values(meshes).flatMap(m => [m.positions.buffer, m.indices.buffer]);
      const ink = built.layout.ink;
      self.postMessage({ id, ok: true, meshes, problems: built.problems, warnings: built.warnings, size: built.size, islands: built.islands, letters: built.letterCount, ink: [ink.x1 - ink.x0, ink.y1 - ink.y0], status: built.one.status(), tris: built.base.numTri() + built.letters.numTri(), ms: Math.round(performance.now() - t0) }, transfer);
    } else if (data.type === 'export') {
      built = buildTag(M, font, data.name, style, { bed });
      if (!built.one || built.islands !== 1) throw new Error(built.problems.join(' '));
      let bytes;
      if (data.kind === 'stl') bytes = stlBinary(meshOf(built.one), built.layout.name, APP_NAME);
      else if (data.kind === '3mf') bytes = threeMF(tagObjects(built, built.layout.name, style, 'two'), { title: `${built.layout.name} name tag`, app: APP_NAME });
      else throw new Error(`Unknown export: ${data.kind}`);
      self.postMessage({ id, ok: true, bytes, problems: built.problems, warnings: built.warnings }, [bytes.buffer]);
    } else if (data.type === 'list') {
      const result = runList(M, font, data.names, style, { output: data.output, colours: data.colours, faceName: data.faceName || `${font.family} ${font.style}`.trim(), onProgress: (done, total) => self.postMessage({ id, progress: done, total }) });
      self.postMessage({ id, ok: true, bytes: result.bytes, made: result.made, left: result.left, plates: result.plates, files: result.files, ms: Math.round(performance.now() - t0) }, [result.bytes.buffer]);
    } else throw new Error(`Unknown request: ${data.type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error?.message || error) });
  } finally { built?.dispose(); }
};
