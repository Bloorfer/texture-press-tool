// Project files: the original model, every setting and any images, in one .json file. Numbers and bytes are packed together, squeezed and written as text.
const TYPES = { u8: Uint8Array, i32: Int32Array, f32: Float32Array, f64: Float64Array, buf: ArrayBuffer }, FORMAT = 1;
const squeeze = async (bytes, by) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(by)).arrayBuffer());

export async function pack(work) { // -> Blob
  const parts = []; let at = 0;
  const text = JSON.stringify(work, (_, v) => { const t = v && typeof v === 'object' && Object.keys(TYPES).find(k => v instanceof TYPES[k]); if (!t) return v; const b = t === 'buf' ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength), o = at; parts.push(b); at += b.length; return { $bytes: [t, o, b.length] }; });
  const head = new TextEncoder().encode(text), all = new Uint8Array(4 + head.length + at); new DataView(all.buffer).setUint32(0, head.length, true); all.set(head, 4); let o = 4 + head.length; for (const p of parts) { all.set(p, o); o += p.length; }
  const z = await squeeze(all, new CompressionStream('gzip')), out = []; for (let i = 0; i < z.length; i += 24573) out.push(btoa(String.fromCharCode(...z.subarray(i, i + 24573)))); // a multiple of 3, so the pieces join up
  return new Blob([`{"app":"Texture Press","what":"A saved project. Open it with the Open model button in Texture Press.","format":${FORMAT},"data":"`, ...out, '"}'], { type: 'application/json' });
}

export async function unpack(text) {
  let f; try { f = JSON.parse(text); } catch { throw new Error('This project file is damaged or incomplete.'); }
  if (f?.app !== 'Texture Press' || typeof f.data !== 'string') throw new Error('This is not a Texture Press project.');
  if (f.format > FORMAT) throw new Error('This project was saved by a newer Texture Press. Get the latest version to open it.');
  try {
    const z = new Uint8Array(Math.floor(f.data.length / 4) * 3 - (f.data.match(/=*$/)[0].length)); let n = 0;
    for (let i = 0; i < f.data.length; i += 32768) { const s = atob(f.data.slice(i, i + 32768)); for (let j = 0; j < s.length; j++) z[n++] = s.charCodeAt(j); }
    const all = await squeeze(z, new DecompressionStream('gzip')), size = new DataView(all.buffer).getUint32(0, true), from = 4 + size;
    return JSON.parse(new TextDecoder().decode(all.subarray(4, from)), (_, v) => { if (!v || !Array.isArray(v.$bytes)) return v; const [t, o, l] = v.$bytes, T = TYPES[t], b = all.slice(from + o, from + o + l).buffer; if (!T || b.byteLength !== l) throw new Error('short'); return t === 'buf' ? b : new T(b); });
  } catch { throw new Error('This project file is damaged or incomplete.'); }
}

// Someone else may have made the file, so everything in it is checked before use. fresh(): a texture with every setting filled in; known(id): is there such a pattern?
export function check(w, { fresh, known, most }) {
  const bad = () => { throw new Error('This project holds something this version of Texture Press cannot read.'); }, num = v => typeof v === 'number' && isFinite(v), vec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(num), color = v => /^#[0-9a-f]{6}$/i.test(v) ? v : null;
  const fil = f => f && ['std', 'matte', 'silk'].includes(f.finish) && ['one', 'two', 'three', 'rainbow'].includes(f.kind) && Array.isArray(f.more) && f.more.length >= { one: 0, two: 1, three: 2, rainbow: 3 }[f.kind] && f.more.every(color) ? { finish: f.finish, kind: f.kind, more: f.more } : null;
  const { doc: d, S, images = {}, prefs = {} } = w || {}; if (!d || !S || typeof d.name !== 'string' || !(d.buf instanceof ArrayBuffer || typeof d.sample === 'string') || (d.xform && !vec(d.xform, 9)) || (d.unit && !num(d.unit))) bad();
  if (!Array.isArray(S.zones) || !S.zones.length || S.zones.length > most || !(S.sel instanceof Uint8Array) || (S.pick && !(S.pick instanceof Int32Array)) || !Array.isArray(S.strokes) || !Array.isArray(S.cuts)) bad();
  for (const k in images) { const m = images[k]; if (!m || !(m.w > 0 && m.h > 0) || !(m.l instanceof Float32Array || m.l instanceof Uint8Array) || m.l.length !== m.w * m.h || m.a?.length !== m.w * m.h) bad(); }
  const zones = S.zones.map(z => {
    const s = z?.src; if (!s || !['pattern', 'text', 'image'].includes(s.kind) || (s.kind === 'pattern' ? !known(s.id) : !images[s.key]) || (s.kind === 'text' && typeof s.text !== 'string')) bad();
    const o = fresh(); for (const k in o) if (typeof z[k] === typeof o[k] && o[k] !== null && (typeof o[k] !== 'number' || isFinite(z[k]))) o[k] = z[k];
    o.size = Math.min(1000, Math.max(0.3, o.size)); o.depth = Math.min(50, Math.max(0, o.depth));
    return { ...o, src: s, color: color(z.color), low: color(z.low), mine: !!z.mine, fil: fil(z.fil), lowFil: fil(z.lowFil), stamp: z.stamp && vec(z.stamp.p) && vec(z.stamp.n) ? z.stamp : null };
  });
  for (const v of S.sel) if ((v & 127) > zones.length) bad();
  if (!S.strokes.every(s => s && num(s.k) && s.k >= 0 && s.k <= zones.length && [s.x, s.y, s.z, s.r, s.t].every(num) && vec(s.n))) bad();
  if (!S.cuts.every(c => c && ['hinge', 'rings', 'pins', 'screw', 'plain', 'hole', 'post'].includes(c.kind) && vec(c.p) && vec(c.n) && (!c.path || (Array.isArray(c.path) && c.path.every(p => vec(p)) && vec(c.dir))))) bad();
  return { doc: { name: d.name, sample: d.sample || null, buf: d.buf || null, xform: d.xform || null, ...(d.unit ? { unit: d.unit } : {}) }, images, prefs, S: { zones, on: Math.min(zones.length - 1, Math.max(0, S.on | 0)), sel: S.sel, strokes: S.strokes, angleTol: num(S.angleTol) ? S.angleTol : 32, pick: S.pick || null, paint: !!S.paint, base: color(S.base) || '#d8d5dc', fil: fil(S.fil), fade: num(S.fade) ? S.fade : 50, cuts: S.cuts } };
}
