// Runs the geometry engine off the main thread. One request at a time; the page keeps only its newest preview request waiting.
importScripts('patterns.js', 'core.js', 'parts.js', 'io.js');
const C = TexCore, maps = new Map(), images = new Map();
let model = null, pick = null, plan = null; // pick: which area each triangle belongs to once a face has been split
const post = (m, t = []) => self.postMessage(m, t);

// How many times wider a natural pattern can run before repeating, while still meeting itself around closed shapes.
function wideFor(z, k, q) {
  const p = Patterns.get(z.src.id); if (!p.random) return 1; if (z.wrap === 'around') return 1; if (z.wrap !== 'auto') return 3;
  const area = new Map(); let sum = 0; for (let t = 0; t < model.nt; t++) if (q.sel[t] === k) { const r = model.region[t]; area.set(r, (area.get(r) || 0) + model.A[t]); sum += model.A[t]; }
  for (const s of q.strokes) if (s.k === k && !area.has(model.region[s.t])) area.set(model.region[s.t], sum || 1);
  const loops = [...area].filter(([r, a]) => model.regions[r].period && a > sum * 0.04).map(([r]) => model.regions[r].period), c = Math.cos(z.angle * Math.PI / 180), s = Math.sin(z.angle * Math.PI / 180);
  const off = w => Math.max(0, ...loops.map(P => { const u = c * P / (z.size * p.n * w), v = s * P / (z.size * p.n * w * p.h); let i = Math.round(u), j = Math.round(v); if (!i && !j) Math.abs(u) >= Math.abs(v) ? i = 1 : j = 1; return Math.hypot(i - u, j - v) / Math.hypot(u, v); }));
  const base = Math.max(0.1, off(1)); return off(3) <= base ? 3 : off(2) <= base ? 2 : 1;
}

function mapFor(z, wide) { // height map for one texture, with softness / invert baked in
  const s = z.src, key = JSON.stringify([s, z.soft, z.invert, z.repeat, z.seed, wide]);
  let m = maps.get(key);
  if (m) return m;
  if (s.kind === 'pattern') {
    m = Patterns.tile(s.id, wide > 1 ? 1024 : 512, z.seed || 0, wide); const p = Patterns.get(s.id);
    if (z.invert) m = { ...m, data: m.data.map(v => 1 - v) };
    m = Patterns.blur(m, z.soft * 0.35 * m.w / p.n / wide);
  } else {
    const q = images.get(s.key); if (!q) return null;
    const d = new Float32Array(q.w * q.h); for (let i = 0; i < d.length; i++) d[i] = q.a[i] * (z.invert ? 1 - q.l[i] : q.l[i]);
    m = Patterns.blur({ w: q.w, h: q.h, data: d, aspect: q.h / q.w }, z.soft * q.w * 0.03, z.repeat === 'tile');
    if (z.repeat === 'mirror') { const w = q.w * 2, h = q.h * 2, e = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) e[y * w + x] = m.data[(y < q.h ? y : h - 1 - y) * q.w + (x < q.w ? x : w - 1 - x)]; m = { w, h, data: e, aspect: m.aspect }; }
  }
  if (maps.size > 24) maps.delete(maps.keys().next().value);
  maps.set(key, m);
  return m;
}
function job(q) {
  const zones = q.zones.map((z, i) => {
    const flat = z.src.id === 'plain', p = z.src.kind === 'pattern' ? Patterns.get(z.src.id) : null, wide = p && !flat ? wideFor(z, i + 1, q) : 1, map = (!flat && mapFor(z, wide)) || { w: 4, h: 4, data: new Float32Array(16), aspect: 1 };
    return { flat, two: z.two || !p, level: p ? z.level ?? 0.5 : 0.5, map, once: !p && z.repeat === 'once', size: p ? z.size * p.n * wide : z.repeat === 'mirror' ? z.size * 2 : z.size, depth: z.depth, mode: z.mode, angle: z.angle, dx: z.dx, dy: z.dy, wrap: z.wrap, axis: z.axis,
      border: z.border, join: z.blend === false || flat || (!p && z.repeat === 'once') ? 0 : Math.max(z.border, z.size * 0.45), edges: z.edges, undersides: z.undersides, crisp: !!p && p.crisp && z.soft < 0.15, feat: p ? p.feat * z.size : z.size / 30, stamp: z.stamp };
  });
  return { zones, sel: q.sel, strokes: q.strokes, paint: q.paint };
}
function sendModel(extra) {
  const m = model, pos = new Float32Array(m.nt * 9);
  for (let i = 0; i < m.nt * 3; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = m.P[m.T[i] * 3 + k];
  post({ type: 'model', ...extra, pos, region: m.region.slice(), normal: m.N.slice(), area: Float32Array.from(m.A), regions: m.regions.map(r => ({ kind: r.kind, area: r.area, n: r.n, c: r.c, closed: !!r.closed })), box: m.box, volume: m.volume, open: m.open, tangled: m.tangled, notes: m.notes, nt: m.nt });
}
const make = (P, T, a) => { pick = plan = null; model = C.segment(C.makeModel(P, T), a); };

const handlers = {
  async load(q) {
    const soup = q.sample ? C.samples[q.sample]() : await MeshIO.read(q.buf, q.name);
    if (soup.length / 9 > 3e6) throw new Error('This model has ' + (soup.length / 9e6).toFixed(1) + ' million triangles. Simplify it to under 3 million first.');
    const w = C.weld(soup), M = q.xform;
    if (!w.T.length) throw new Error('This file has no usable triangles.');
    if (M) for (let i = 0; i < w.P.length; i += 3) { const x = w.P[i], y = w.P[i + 1], z = w.P[i + 2]; for (let k = 0; k < 3; k++) w.P[i + k] = M[k * 3] * x + M[k * 3 + 1] * y + M[k * 3 + 2] * z; }
    make(w.P, w.T, q.angle); sendModel({ reason: q.reason, token: q.token });
  },
  xform(q) { const P = model.P, M = q.m; for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2]; for (let k = 0; k < 3; k++) P[i + k] = M[k * 3] * x + M[k * 3 + 1] * y + M[k * 3 + 2] * z; } make(P, model.T, q.angle); sendModel({ reason: 'xform', token: q.token }); },
  segment(q) { pick = plan = null; C.segment(model, q.angle); sendModel({ reason: 'segment', token: q.token }); },
  image(q) { images.set(q.key, { w: q.w, h: q.h, l: q.l, a: q.a }); },
  pick(q) { pick = q.pick; },
  split(q) { // q.tris: the area to divide. The plan is kept, so the slider only has to read off another count.
    if (!plan || plan.key !== q.key || plan.how !== q.how) plan = { key: q.key, how: q.how, ...TexParts.plan(model, q.tris, q.how) };
    post({ type: 'split', token: q.token, key: q.key, how: q.how, ...TexParts.cut(model, plan, q.want), most: plan.most });
  },
  build(q) {
    const t0 = performance.now(), b = C.build(model, job(q), { target: q.target, cap: q.cap }), g = C.display(model, b, q.palette, pick), box = C.bounds(b.P);
    post({ type: 'preview', id: q.id, token: q.token, ...g, stats: { nt: b.nt, touched: b.touched, folded: b.folded, capped: b.capped, box, volume: C.volume(b.P, b.T), target: q.target, ms: performance.now() - t0 } }, [g.pos.buffer, g.nor.buffer, g.col.buffer, g.idx.buffer, g.reg.buffer]);
  },
  thin(q) { post({ type: 'thin', id: q.id, token: q.token, values: q.zones.map(i => C.thinnest(model, q.sel, i)) }); },
  async export(q) {
    post({ type: 'progress', text: 'Building the texture' });
    const b = C.build(model, job(q), { target: q.target, cap: q.cap }, n => post({ type: 'progress', text: 'Building the texture: ' + n.toLocaleString() + ' triangles' }));
    post({ type: 'progress', text: 'Checking the mesh' });
    const c = C.check(b.T, b.nv), m = { P: b.P, T: b.T };
    let used = []; // only colors that really appear, each once, in order: bare model, then the textures
    if (b.ink) { const seen = new Uint8Array(q.inks.length); for (const k of b.ink) seen[k] = 1; const list = [], to = q.inks.map((c, i) => { if (!seen[i]) return 0; let j = list.indexOf(c); if (j < 0) j = list.push(c) - 1; return j; }); used = [list, b.ink.map(k => to[k])]; }
    post({ type: 'progress', text: 'Writing the file' });
    const blob = q.format === 'stl' ? MeshIO.writeSTL(m) : q.format === '3mf' ? await MeshIO.write3MF(m, ...used) : await MeshIO.writeOBJ(m, q.name);
    post({ type: 'exported', blob, nt: b.nt, open: c.open, tangled: c.tangled, capped: b.capped, box: C.bounds(b.P), colors: used[0] });
  },
};
let queue = Promise.resolve();
self.onmessage = e => { queue = queue.then(() => handlers[e.data.type](e.data)).catch(err => post({ type: 'error', during: e.data.type, id: e.data.id, message: /memory|allocation|Invalid (typed )?array length/i.test(err.message) ? 'Ran out of memory. Pick a coarser detail level and try again.' : err.message })); };
