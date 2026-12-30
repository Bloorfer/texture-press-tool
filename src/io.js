// Reading and writing mesh files. Plain script: runs in the worker, and in Node for tests.
// A "soup" is a Float64Array of 9 numbers per triangle.
(function (root) {
'use strict';

/* ---------- zip ---------- */
async function pipe(bytes, stream) {
  const w = stream.writable.getWriter();
  const wrote = w.write(bytes).then(() => w.close());
  const out = new Uint8Array(await new Response(stream.readable).arrayBuffer());
  await wrote;
  return out;
}
const inflate = b => pipe(b, new DecompressionStream('deflate-raw'));

function zipEntries(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let e = u8.length - 22;
  const stop = Math.max(0, u8.length - 66000);
  while (e >= stop && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < stop) throw new Error('This 3MF file is damaged: its zip directory is missing.');
  const n = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const out = new Map(), td = new TextDecoder();
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('This 3MF file is damaged: bad zip entry.');
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nl));
    out.set(name.replace(/^\//, '').toLowerCase(), async () => {
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      const raw = u8.subarray(start, start + size);
      if (method === 0) return raw;
      if (method === 8) return inflate(raw);
      throw new Error('This 3MF file uses a zip compression method that is not supported.');
    });
    p += 46 + nl + xl + cl;
  }
  return out;
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; }
  return t;
})();
function crcStep(c, b) { for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return c; }

// files: [{name, chunks: iterable of strings}] -> Blob
async function zip(files) {
  const te = new TextEncoder(), parts = [], dir = [];
  let off = 0;
  for (const f of files) {
    const cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter();
    const reading = new Response(cs.readable).blob();
    let crc = 0xffffffff, size = 0;
    for (const s of f.chunks) { const b = typeof s === 'string' ? te.encode(s) : s; crc = crcStep(crc, b); size += b.length; await w.ready; w.write(b); }
    await w.close();
    const body = await reading, name = te.encode(f.name);
    crc = (crc ^ 0xffffffff) >>> 0;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 8, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, body.size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true);
    parts.push(h.buffer, name, body);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(10, 8, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true); c.setUint32(20, body.size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    dir.push(c.buffer, name);
    off += 30 + name.length + body.size;
  }
  const dirSize = dir.reduce((a, b) => a + b.byteLength, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, dirSize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...dir, e.buffer]);
}

/* ---------- readers ---------- */
function readSTL(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length >= 84) {
    const n = dv.getUint32(80, true), need = 84 + n * 50;
    const saysSolid = String.fromCharCode(...u8.subarray(0, 5)).toLowerCase() === 'solid';
    if (need === u8.length || (!saysSolid && n > 0)) {
      if (need > u8.length) throw new Error('This STL file is cut short: it promises ' + n.toLocaleString() + ' triangles but ends early.');
      const out = new Float64Array(n * 9);
      for (let i = 0, p = 96, o = 0; i < n; i++, p += 14) for (let k = 0; k < 9; k++, p += 4) out[o++] = dv.getFloat32(p, true);
      return out;
    }
  }
  const text = new TextDecoder().decode(u8), re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi, out = [];
  for (let m; (m = re.exec(text));) out.push(+m[1], +m[2], +m[3]);
  if (!out.length) throw new Error('No triangles found. Is this really an STL file?');
  out.length -= out.length % 9;
  return Float64Array.from(out);
}

function readOBJ(u8) {
  const text = new TextDecoder().decode(u8), v = [], out = [];
  let a = 0;
  while (a < text.length) {
    let b = text.indexOf('\n', a); if (b < 0) b = text.length;
    let line = text.slice(a, b).trim(); a = b + 1;
    while (line.endsWith('\\') && a < text.length) { b = text.indexOf('\n', a); if (b < 0) b = text.length; line = line.slice(0, -1) + ' ' + text.slice(a, b).trim(); a = b + 1; }
    if (line[0] === 'v' && (line[1] === ' ' || line[1] === '\t')) { const s = line.split(/\s+/); v.push(+s[1], +s[2], +s[3]); }
    else if (line[0] === 'f' && (line[1] === ' ' || line[1] === '\t')) {
      const s = line.split(/\s+/), id = [];
      for (let i = 1; i < s.length; i++) { const k = parseInt(s[i], 10); if (k) id.push(k < 0 ? v.length / 3 + k : k - 1); }
      for (let i = 2; i < id.length; i++) for (const q of [id[0], id[i - 1], id[i]]) out.push(v[q * 3], v[q * 3 + 1], v[q * 3 + 2]);
    }
  }
  if (!out.length) throw new Error('No faces found in this OBJ file.');
  return Float64Array.from(out);
}

const UNIT = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
const attr = (tag, n) => { const m = new RegExp('(?:^|[\\s:])' + n + '\\s*=\\s*["\']([^"\']*)["\']').exec(tag); return m ? m[1] : null; };
const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const parseM = s => { if (!s) return IDENT; const m = s.trim().split(/\s+/).map(Number); return m.length === 12 && m.every(isFinite) ? m : IDENT; };
function mulM(a, b) { // apply a, then b (row vectors)
  const r = new Array(12);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j] + (i === 3 ? b[9 + j] : 0);
  return r;
}

async function read3MF(u8) {
  const z = zipEntries(u8), td = new TextDecoder(), docs = new Map();
  const norm = p => p.replace(/^\//, '').toLowerCase();
  let main = '3d/3dmodel.model';
  if (z.has('_rels/.rels')) {
    const rel = td.decode(await z.get('_rels/.rels')());
    for (const m of rel.matchAll(/<Relationship\b[^>]*>/g)) if (/3dmodel$/.test(attr(m[0], 'Type') || '')) main = norm(attr(m[0], 'Target') || main);
  }
  async function doc(path) {
    if (docs.has(path)) return docs.get(path);
    if (!z.has(path)) throw new Error('This 3MF file is missing its model part.');
    const x = td.decode(await z.get(path)()), objs = new Map();
    const unit = UNIT[attr((/<(?:\w+:)?model\b[^>]*>/.exec(x) || [''])[0], 'unit') || 'millimeter'] || 1;
    for (const m of x.matchAll(/<(?:\w+:)?object\b([^>]*[^\/])>([\s\S]*?)<\/(?:\w+:)?object>/g)) {
      const body = m[2], o = { type: attr(m[1], 'type'), v: [], t: [], comps: [] };
      for (const q of body.matchAll(/<(?:\w+:)?vertex\b([^>]*)>/g)) o.v.push(+attr(q[1], 'x'), +attr(q[1], 'y'), +attr(q[1], 'z'));
      for (const q of body.matchAll(/<(?:\w+:)?triangle\b([^>]*)>/g)) o.t.push(+attr(q[1], 'v1'), +attr(q[1], 'v2'), +attr(q[1], 'v3'));
      for (const q of body.matchAll(/<(?:\w+:)?component\b([^>]*)>/g)) o.comps.push({ id: attr(q[1], 'objectid'), m: parseM(attr(q[1], 'transform')), path: attr(q[1], 'path') });
      objs.set(attr(m[1], 'id'), o);
    }
    const items = [...x.matchAll(/<(?:\w+:)?item\b([^>]*)>/g)].map(q => ({ id: attr(q[1], 'objectid'), m: parseM(attr(q[1], 'transform')), path: attr(q[1], 'path'), printable: attr(q[1], 'printable') !== '0' }));
    const d = { objs, items, unit };
    docs.set(path, d);
    return d;
  }
  const out = []; let parts = 0;
  async function emit(path, id, m, depth) {
    if (depth > 12) return;
    const o = (await doc(path)).objs.get(id);
    if (!o || o.type === 'support' || o.type === 'other') return;
    if (o.t.length) {
      parts++;
      for (const i of o.t) { const x = o.v[i * 3], y = o.v[i * 3 + 1], w = o.v[i * 3 + 2]; out.push(x * m[0] + y * m[3] + w * m[6] + m[9], x * m[1] + y * m[4] + w * m[7] + m[10], x * m[2] + y * m[5] + w * m[8] + m[11]); }
    }
    for (const c of o.comps) await emit(c.path ? norm(c.path) : path, c.id, mulM(c.m, m), depth + 1);
  }
  const d = await doc(main);
  for (const it of d.items) await emit(it.path ? norm(it.path) : main, it.id, it.m, 0);
  if (!out.length) for (const id of d.objs.keys()) await emit(main, id, IDENT, 0);
  if (!out.length) throw new Error('No printable parts found in this 3MF file.');
  const s = Float64Array.from(out);
  if (d.unit !== 1) for (let i = 0; i < s.length; i++) s[i] *= d.unit;
  return s;
}

async function read(buf, name) {
  const u8 = new Uint8Array(buf);
  if (!u8.length) throw new Error('This file is empty.');
  const ext = (name.split('.').pop() || '').toLowerCase();
  const s = u8[0] === 0x50 && u8[1] === 0x4b ? await read3MF(u8) : ext === 'obj' ? readOBJ(u8) : ext === 'stl' ? readSTL(u8) : null;
  if (!s) throw new Error('Open an STL, OBJ or 3MF file. For STEP or F3D, export an STL or 3MF from Fusion first.');
  for (let i = 0; i < s.length; i++) if (!isFinite(s[i])) throw new Error('This file has broken coordinates (not numbers), so it cannot be read safely.');
  if (s.length < 36) throw new Error('This file has too few triangles to be a solid model.');
  return s;
}

/* ---------- writers: m = {P, T} ---------- */
async function writeSTLs(list, name) { return zip(await Promise.all(list.map(async (m, i) => ({ name: `${name}-part-${i + 1}.stl`, chunks: [new Uint8Array(await writeSTL(m).arrayBuffer())] })))); }
function writeSTL(m) {
  const { P, T } = m, n = T.length / 3, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  new Uint8Array(buf).set(new TextEncoder().encode('Texture Press binary STL, millimetres'));
  dv.setUint32(80, n, true);
  for (let i = 0, p = 84; i < n; i++, p += 2) {
    const a = T[i * 3] * 3, b = T[i * 3 + 1] * 3, c = T[i * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z) || 1;
    dv.setFloat32(p, x / l, true); dv.setFloat32(p + 4, y / l, true); dv.setFloat32(p + 8, z / l, true); p += 12;
    for (const q of [a, b, c]) { dv.setFloat32(p, P[q], true); dv.setFloat32(p + 4, P[q + 1], true); dv.setFloat32(p + 8, P[q + 2], true); p += 12; }
  }
  return new Blob([buf]);
}
const f = x => String(Math.round(x * 1e5) / 1e5);
function* lines(count, each, head, tail) {
  let s = head;
  for (let i = 0; i < count; i++) { s += each(i); if (s.length > 262144) { yield s; s = ''; } }
  yield s + tail;
}
function* join(...its) { for (const it of its) yield* it; }
// colors: ['#rrggbb', ...], ink: the color number of each triangle. Slicers disagree on how a painted model is stored, so it is written
// three ways: the standard color group (Bambu Studio), paint_color (OrcaSlicer) and slic3rpe:mmu_segmentation (PrusaSlicer, which stops at filament 15).
const PAINT = ['4', '8', '0C', '1C', '2C', '3C', '4C', '5C', '6C', '7C', '8C', '9C', 'AC', 'BC', 'CC', 'DC', 'EC', '0FC', '1FC', '2FC', '3FC', '4FC', '5FC', '6FC', '7FC', '8FC', '9FC', 'AFC', 'BFC', 'CFC', 'DFC', 'EFC']; // filament 1 to 32, the same table as in OrcaSlicer's Model.cpp
function write3MF(list, colors) { // list: [{P, T, ink}], one object in the slicer each
  const on = colors && colors.length > 1, any = colors && colors.length > 0;
  const tail = any ? colors.map((_, i) => i ? ` pid="2" p1="${i}"${PAINT[i] ? ` paint_color="${PAINT[i]}"` : ''}${i < 15 ? ` slic3rpe:mmu_segmentation="${PAINT[i]}"` : ''}` : ' pid="2" p1="0"') : null;
  const ns = any ? ' xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06"' : '';
  const group = any ? '<m:colorgroup id="2">' + colors.map(c => `<m:color color="${c.toUpperCase()}FF"/>`).join('') + '</m:colorgroup>' : '';
  return zip([
    { name: '[Content_Types].xml', chunks: ['<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'] },
    { name: '_rels/.rels', chunks: ['<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'] },
    { name: '3D/3dmodel.model', chunks: join([`<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"${ns}><metadata name="Application">Texture Press</metadata><resources>${group}`], ...list.map(({ P, T, ink }, n) => join(
      lines(P.length / 3, i => `<vertex x="${f(P[i * 3])}" y="${f(P[i * 3 + 1])}" z="${f(P[i * 3 + 2])}"/>`, `<object id="${n ? n + 2 : 1}" type="model"${any ? ' pid="2" pindex="0"' : ''}><mesh><vertices>`, '</vertices>'),
      lines(T.length / 3, i => `<triangle v1="${T[i * 3]}" v2="${T[i * 3 + 1]}" v3="${T[i * 3 + 2]}"${any ? tail[on ? ink[i] : 0] : ''}/>`, '<triangles>', '</triangles></mesh></object>'))), [`</resources><build>${list.map((_, n) => `<item objectid="${n ? n + 2 : 1}"/>`).join('')}</build></model>`]) },
  ]);
}
function writeOBJ(list, name) {
  let at = 1;
  return zip([{ name: name + '.obj', chunks: join(['# Texture Press, millimetres\n'], ...list.map(({ P, T }, n) => { const o = at; at += P.length / 3; return join(
    lines(P.length / 3, i => `v ${f(P[i * 3])} ${f(P[i * 3 + 1])} ${f(P[i * 3 + 2])}\n`, list.length > 1 ? `o part-${n + 1}\n` : '', ''),
    lines(T.length / 3, i => `f ${T[i * 3] + o} ${T[i * 3 + 1] + o} ${T[i * 3 + 2] + o}\n`, '', '')); })) }]);
}

root.MeshIO = { read, writeSTL, writeSTLs, write3MF, writeOBJ };
})(typeof self !== 'undefined' ? self : globalThis);
