/* Cutting a model into parts and putting joints between them. Needs loadSolid() from solid.js for the solid geometry.
   A cut: { p: [x,y,z] a point on it, n: [x,y,z] its direction, kind: 'hinge' | 'rings' | 'pins' | 'plain', gap, size, bend, flip }
   Everything is worked out in the cut's own frame: x runs across the cut, z is up (for joints), and part B is on the low side. */
(function (root) {
'use strict';
const { abs, min, max, hypot, sqrt, PI, tan, ceil, floor } = Math, DEG = PI / 180, clamp = (x, a, b) => min(b, max(a, x));
const unit = v => { const l = hypot(...v) || 1; return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
let W = null;
const ready = async () => W || (W = await root.loadSolid());

/* ---------- memory: everything made inside scope() is freed at the end, except what it returns ---------- */
let bin = null; const k = o => { if (bin) bin.push(o); return o; };
function scope(fn) { const old = bin; bin = []; let r; try { r = fn(); } finally { const mine = bin; bin = old; for (const o of new Set(mine)) if (o !== r) o.delete(); } if (r && r.delete && bin) bin.push(r); return r; }

/* ---------- model in, model out ---------- */
function heal(P, T) { // pairs up the sides of triangles, pulls touching shells apart and caps holes, so that a messy file becomes a closed solid
  const nt = T.length / 3, side = new Map(), to = new Int32Array(nt * 3).fill(-1), nv = P.length / 3; let holes = 0;
  for (let h = 0; h < nt * 3; h++) { const t = floor(h / 3), a = T[h], b = T[t * 3 + (h + 1) % 3]; const key = min(a, b) * nv + max(a, b); const l = side.get(key); if (l) l.push(h); else side.set(key, [h]); }
  const norm = t => { const [a, b, c] = [0, 1, 2].map(i => T[t * 3 + i] * 3), u = [0, 1, 2].map(i => P[b + i] - P[a + i]), v = [0, 1, 2].map(i => P[c + i] - P[a + i]); return unit(cross(u, v)); };
  for (const l of side.values()) {
    const up = l.filter(h => { const t = floor(h / 3); return T[h] < T[t * 3 + (h + 1) % 3]; }), dn = l.filter(h => !up.includes(h));
    if (up.length === 1 && dn.length === 1) { to[up[0]] = dn[0]; to[dn[0]] = up[0]; continue; }
    if (!up.length || !dn.length) continue;
    // several sheets share this side: turn around it and join each sheet to the one it encloses material with
    const h0 = up[0], a = T[h0] * 3, b = T[floor(h0 / 3) * 3 + (h0 + 1) % 3] * 3, ax = unit([0, 1, 2].map(i => P[b + i] - P[a + i])), e1 = unit(cross(ax, abs(ax[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0])), e2 = cross(ax, e1);
    const ang = h => { const t = floor(h / 3), c = T[t * 3 + (h + 2) % 3] * 3, d = [0, 1, 2].map(i => P[c + i] - P[a + i]); return Math.atan2(dot(d, e2), dot(d, e1)); };
    const free = new Set(dn); for (const u of up) { const au = ang(u); let best = -1, bd = 1e9; for (const d of free) { let q = ang(d) - au; q = ((q % (2 * PI)) + 2 * PI) % (2 * PI); q = 2 * PI - q; if (q < bd) { bd = q; best = d; } } if (best >= 0) { free.delete(best); to[u] = best; to[best] = u; } }
  }
  // corners that are joined through paired sides become one vertex
  const par = Int32Array.from({ length: nt * 3 }, (_, i) => i), find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; }, nx = h => floor(h / 3) * 3 + (h + 1) % 3;
  for (let h = 0; h < nt * 3; h++) if (to[h] > h) { const g = to[h]; par[find(h)] = find(nx(g)); par[find(nx(h))] = find(g); }
  const id = new Map(), Q = [], U = [], src = []; const vert = c => { const r = find(c); let v = id.get(r); if (v === undefined) { id.set(r, v = Q.length / 3); const o = T[c] * 3; Q.push(P[o], P[o + 1], P[o + 2]); } return v; };
  for (let t = 0; t < nt; t++) { U.push(vert(t * 3), vert(t * 3 + 1), vert(t * 3 + 2)); src.push(t); }
  const out = new Map(); for (let h = 0; h < nt * 3; h++) if (to[h] < 0) { const a = vert(h), b = vert(nx(h)); if (a !== b) { const l = out.get(b); if (l) l.push(a); else out.set(b, [a]); } }
  for (const start of [...out.keys()]) while (out.get(start)?.length) { // walk each open rim and close it with a fan
    const loop = [start]; let v = out.get(start).pop(); while (v !== start && loop.length < 1e6) { loop.push(v); const l = out.get(v); if (!l || !l.length) break; v = l.pop(); }
    if (v !== start || loop.length < 3) { if (loop.length < 3) continue; } holes++;
    if (loop.length === 3) { U.push(loop[0], loop[1], loop[2]); src.push(-1); continue; }
    const c = [0, 0, 0]; for (const q of loop) for (let i = 0; i < 3; i++) c[i] += Q[q * 3 + i] / loop.length; const m = Q.length / 3; Q.push(...c); loop.forEach((q, i) => { U.push(q, loop[(i + 1) % loop.length], m); src.push(-1); });
  }
  return { P: Float64Array.from(Q), T: Uint32Array.from(U), src, holes };
}
function solidOf(P, T, src) { const mesh = new W.Mesh64({ numProp: 3, vertProperties: P, triVerts: T, runIndex: Uint32Array.from([0, T.length]), runOriginalID: Uint32Array.from([W.Manifold.reserveIDs(1)]), faceID: src }); const id = mesh.runOriginalID[0]; return { m: k(new W.Manifold(mesh)), id }; }
function take(P, T) { // -> { m, ids, repaired }: one clean solid; ids: mesh id -> true for the model's own surface
  const all = Uint32Array.from({ length: T.length / 3 }, (_, i) => i); let s, repaired = 0;
  try { s = solidOf(P, T, all); } catch { const h = heal(P, T); repaired = max(1, h.holes); const none = T.length / 3; try { s = solidOf(h.P, h.T, Uint32Array.from(h.src, v => v < 0 ? none : v)); } catch { throw new Error('This model is too damaged to cut. Repair it in your slicer first, then open the repaired file.'); } }
  const parts = s.m.decompose().map(k); if (parts.length < 2) return { m: s.m, ids: new Set([s.id]), repaired };
  const pos = parts.filter(q => q.volume() > 0), neg = parts.filter(q => q.volume() < 0), ids = new Set([s.id]); let m = pos.length > 1 ? k(W.Manifold.union(pos)) : pos[0];
  if (!m) throw new Error('This model is inside out or has no volume, so it cannot be cut.');
  for (const q of neg) { const g = q.getMesh64(), t = g.triVerts.slice(); for (let i = 0; i < t.length; i += 3) { const x = t[i]; t[i] = t[i + 1]; t[i + 1] = x; } const f = solidOf(g.vertProperties, t, g.faceID); ids.add(f.id); m = k(m.subtract(f.m)); } // hollow spaces stay hollow
  return { m, ids, repaired };
}

/* ---------- the frame of a cut ---------- */
function frameOf(c) {
  const joint = c.kind === 'hinge' || c.kind === 'rings'; let x = unit(c.n), steep = false;
  if (joint) { const l = hypot(x[0], x[1]); steep = l < 0.5; x = l > 1e-3 ? [x[0] / l, x[1] / l, 0] : [1, 0, 0]; } // joints stand upright so that they print
  if (c.flip) x = x.map(v => -v);
  let y = abs(x[2]) > 0.95 ? [0, 1, 0] : unit(cross([0, 0, 1], x)); const z = cross(x, y); y = cross(z, x);
  const o = joint ? [c.p[0], c.p[1], 0] : c.p, M = [...x, 0, ...y, 0, ...z, 0, ...o, 1];
  return { x, y, z, o, steep, M, out: q => [0, 1, 2].map(i => o[i] + x[i] * q[0] + y[i] * q[1] + z[i] * q[2]), in: q => { const d = [0, 1, 2].map(i => q[i] - o[i]); return [dot(d, x), dot(d, y), dot(d, z)]; } };
}
const inverse = f => { const o = f.o; return [f.y[0], f.z[0], f.x[0], 0, f.y[1], f.z[1], f.x[1], 0, f.y[2], f.z[2], f.x[2], 0, -dot(o, f.y), -dot(o, f.z), -dot(o, f.x), 1]; }; // world -> (y, z, x), so a level slice is a slice across the cut
const nearSeg = (q, a, b) => { const d = [b[0] - a[0], b[1] - a[1]], l = d[0] * d[0] + d[1] * d[1], t = l ? clamp(((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / l, 0, 1) : 0; return hypot(q[0] - a[0] - t * d[0], q[1] - a[1] - t * d[1]); };
const rim = (S, q) => { let d = 1e9; for (const l of S.toPolygons()) for (let i = 0; i < l.length; i++) d = min(d, nearSeg(q, l[i], l[(i + 1) % l.length])); return d; };
function island(side, h, q) { // the piece of the cross-section that was pointed at
  const S = k(side.slice(h)); if (S.isEmpty()) return null; let best = null, bd = 1e9;
  for (const I of S.decompose().map(k)) { if (abs(I.area()) < 0.05) continue; const d = I.windingNumber([q])[0] ? 0 : rim(I, q); if (d < bd) { bd = d; best = I; } }
  return best;
}
const column = (polys, y) => { // lowest and highest solid stretch above one spot: the longest run
  const z = []; for (const l of polys) for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length]; if ((a[0] > y) !== (b[0] > y)) z.push(a[1] + (y - a[0]) / (b[0] - a[0]) * (b[1] - a[1])); }
  z.sort((a, b) => a - b); let best = null; for (let i = 0; i + 1 < z.length; i += 2) if (!best || z[i + 1] - z[i] > best[1] - best[0]) best = [z[i], z[i + 1]]; return best;
};
const box = (x0, x1, y0, y1, z0, z1) => k(k(W.Manifold.cube([x1 - x0, y1 - y0, z1 - z0])).translate([x0, y0, z0]));
const slab = (poly, z0, z1) => k(k(W.Manifold.extrude(poly, z1 - z0)).translate([0, 0, z0]));
const disc = (r, y) => k(k(W.CrossSection.circle(r, 48)).translate([0, y]));
const poly = p => k(W.CrossSection.nonZero([p]));
const spin = (prof, y) => k(k(W.Manifold.revolve([prof], 48)).translate([0, y, 0]));

/* ---------- joints. Each returns { off, on, a, b, pivot, ... }: solids to take away and add, and a point inside each part ---------- */
// wall sizes: sturdy ones first; on a small model they shrink to what the nozzle can still print. A peg is never thinner than 2 mm.
const walls = (noz, small) => small ? { thin: max(0.5, noz * 1.25), firm: max(1, noz * 2) } : { thin: max(0.8, noz * 2), firm: max(1.2, noz * 3) };
const sturdy = make => (...a) => { const r = make(...a, false); return r && r.need ? make(...a, true) : r; };
const hinge = sturdy((I, c, noz, small) => {
  const { thin, firm } = walls(noz, small), hold = max(thin * 0.75, c.gap + 0.15), g = c.gap, polys = I.sec.toPolygons(), B = I.all.bounds(), S = I.sec.isEmpty() ? null : I.sec.bounds(); if (!S) return null;
  const w = S.max[0] - S.min[0], t = tan(clamp(c.bend, 5, 50) / 2 * DEG); let best = null;
  const fitAt = (y, R) => { // room for a ring of this size here?
    const r0 = max(firm, R * 0.32), cone = min(max(hold, R * 0.4), R - g * 1.42 - thin - r0); if (cone < hold - 1e-9) return null; let lo = -1e9, hi = 1e9;
    for (let i = -8; i <= 8; i++) { const q = column(polys, y + i / 8 * (R + g + thin)); if (!q) return null; hi = min(hi, q[1]); if (abs(i / 8 * (R + g + thin)) <= r0 + cone + 0.2) lo = max(lo, q[0]); }
    const top = min(hi - g - max(firm, R * 0.28), lo + max(2 * cone + 2, R * 1.7)); return top - lo >= 2 * cone + 0.6 ? { y, R, r0, cone, lo, top } : null;
  };
  const least = firm + hold + thin + g * 1.42 + 0.02, most = max(least, min(9, w * 0.34)), want = clamp(least + (most - least) * c.size, least, most);
  for (let R = want; !best && R >= least - 1e-9; R = R > least + 0.001 ? max(least, R * 0.9) : 0) { let score = -1; for (let i = 0; i <= 24; i++) { const y = S.min[0] + w * i / 24, f = fitAt(y, R); if (!f) continue; const mid = 1 - abs(i - 12) / 12, s = mid * 3 + (f.top - f.lo) / R; if (s > score) { score = s; best = f; } } }
  if (!best) return { need: [2 * (least + g + thin), 2 * hold + 0.6 + g + firm] };
  const { y, R, r0, cone, lo, top } = best, d = r0 + cone + g + 0.05, far = max(abs(B.min[0] - y), abs(B.max[0] - y)) + I.pad, z0 = B.min[1] - I.pad, z1 = B.max[1] + I.pad;
  const wedge = [[-d, y], [-d - far * t, y - far], [-d + g + far * t, y - far], [-d + g, y], [-d + g + far * t, y + far], [-d - far * t, y + far]], gapFace = poly(wedge);
  const inner = k(disc(R, y)), outer = k(disc(R + g, y)), behind = poly([[-d, y], [-d - far * t, y + far], [-d - far * t - 3 * R - 1, y + far], [-d - far * t - 3 * R - 1, y - far], [-d - far * t, y - far]]);
  const neck = sqrt(R * R - d * d) + g, turn = [-1, -0.5, 0.5, 1].map(q => k(k(k(W.CrossSection.square([d + 1, 2 * neck])).translate([-d - 1, -neck])).rotate(q * c.bend))), swing = k(k(W.CrossSection.union(turn)).translate([0, y])), mouth = k(swing.intersect(poly([[-d - 0.5, y - far], [R, y - far], [R, y + far], [-d - 0.5, y + far]]))); // room for the neck to swing
  const low = k(k(k(k(gapFace.add(outer)).add(mouth)).subtract(inner)).subtract(behind)), over = k(k(k(gapFace.add(outer)).add(mouth)).subtract(behind));
  const e = g * 0.42, rc = r0 + cone; // the pin is an hourglass: every slope is 45 degrees, so it prints without support
  const pin = spin([[0, z0 - 1], [rc, z0 - 1], [rc, lo], [r0, lo + cone], [r0, top - cone], [rc, top], [rc, top + g + 0.01], [0, top + g + 0.01]], y);
  const bore = spin([[0, z0 - 1], [rc + g, z0 - 1], [rc + g, lo + e], [r0 + g, lo + cone + e], [r0 + g, top - cone - e], [rc + g, top - e], [rc + g, top + 0.005], [0, top + 0.005]], y);
  const off = k(k(W.Manifold.union([slab(low, z0, top + 0.005), slab(over, top, top + g), slab(gapFace, top + g - 0.005, z1), bore])).subtract(pin));
  return { off, on: null, a: [0, y, (lo + top) / 2], b: [-(r0 + g + R) / 2, y, (lo + top) / 2], pivot: [0, y, lo], reach: d + far * t + 1, R: R + g, dims: { ring: 2 * R, pin: 2 * r0 }, floor: lo };
});
function rings(I, c, noz, solid, F) { // two round rings, each in a plane tilted 45 degrees so that it prints without support. They are carved out of the model, so nothing can stick out of it
  const g = c.gap, polys = I.sec.toPolygons(), B = I.all.bounds(), S = I.sec.isEmpty() ? null : I.sec.bounds(); if (!S) return null;
  const w = S.max[0] - S.min[0], room = min(w, S.max[1] - S.min[1]), least = max(0.6, noz * 1.5), most = max(least, min(5, room * 0.2)), want = least + (most - least) * c.size; // thickness of a ring
  const shape = b => { const r = b / 2, Rm = 2.8 * r + g, V = Rm / Math.SQRT2 + r; return { b, r, Rm, V, clip: b * 0.3, at: Rm - r - g / 2, X: b + g / 2 + max(g, b * 0.35) }; }; // rings start one gap apart; X: from the middle to each cut face
  const wall = X => box(-X, X, B.min[0] - I.pad, B.max[0] + I.pad, B.min[1] - I.pad, B.max[1] + I.pad), carve = q => {
    const z = q.z, ring = side => k(k(k(W.Manifold.revolve([Array.from({ length: 24 }, (_, i) => [q.Rm + q.r * Math.cos(i / 12 * PI), q.r * Math.sin(i / 12 * PI)])], 56)).rotate([side * 45, 0, 0])).translate([side * q.at, q.y, z]));
    const slab = wall(q.X), both = k(W.Manifold.union([ring(1), ring(-1)])), seen = k(k(both.intersect(slab)).trimByPlane([0, 0, 1], q.lo)), whole = k(k(seen.transform(F.M)).intersect(solid)).volume() / seen.volume(); // is all of it inside the model?
    return whole > 0.97 ? { off: k(slab.subtract(both)), z } : null; };
  for (let b = want; ; b = max(least, b * 0.88)) {
    const f = shape(b), spots = []; for (let i = 0; i <= 24; i++) { const y = S.min[0] + w * i / 24; let lo = -1e9, hi = 1e9, ok = true; for (let j = -4; j <= 4 && ok; j++) { const e = column(polys, y + j / 4 * f.V * 0.85); if (!e) ok = false; else { lo = max(lo, e[0]); hi = min(hi, e[1]); } } if (ok && hi - lo >= 2 * f.V - f.clip) spots.push({ ...f, y, lo, z: I.lift > 0.6 ? (lo + hi) / 2 : lo + f.V - f.clip, m: abs(i - 12) }); /* on the bed: standing on it. Held off the bed: in the middle */ }
    spots.sort((p, q) => p.m - q.m); for (const q of spots.slice(0, 5)) { const got = carve(q); if (got) return { off: got.off, on: null, a: [-(q.r + g / 2), q.y, got.z], b: [q.r + g / 2, q.y, got.z], pivot: [0, q.y, got.z], reach: q.at + q.Rm + q.r, R: q.X, dims: { bar: b, open: 2 * (q.Rm - q.r) }, floor: q.lo, bare: [q.X, q.y, q.z, q.V + 0.01] }; }
    if (b <= least + 1e-9) return { need: [2 * f.V, 2 * f.V - f.clip] };
  }
}
function plain(I, c) { const e = 0.01, B = I.all; const off = k(k(k(W.Manifold.extrude(k(B.offset(I.pad * 0.5, 'Round', 2, 16)), e)).translate([0, 0, -e / 2])).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1])); return { off, on: null, reach: 0.5, R: 0, dims: {} }; }
function deepest(S, n, skip = []) { // the middle of the widest part of an outline
  const b = S.bounds(), ps = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) ps.push([b.min[0] + (b.max[0] - b.min[0]) * i / n, b.min[1] + (b.max[1] - b.min[1]) * j / n]);
  const on = S.windingNumber(ps); let best = null; ps.forEach((q, i) => { if (!on[i]) return; let d = rim(S, q); const r = d; for (const s of skip) d = min(d, (hypot(q[0] - s.q[0], q[1] - s.q[1]) - s.r) * 0.6); if (!best || d > best.d) best = { q, d, r }; }); return best;
}
const pins = sturdy((I, c, noz, solid, F, small) => { // holes on both sides for loose pins, so both halves print flat on their cut faces
  const cut = plain(I, c), firm = small ? max(0.8, noz * 2) : walls(noz).firm, slim = small ? 1 : 1.5, fit = max(0.1, c.gap * 0.5), first = deepest(I.all, 22); if (!first) return cut; const out = [], holes = [];
  const r = clamp(first.d * 0.28 * (0.6 + c.size * 0.8), slim, 5); if (first.d < r + firm) return { ...cut, warn: 'thinpin', need: [2 * (slim + firm), 2 * (slim + firm)] };
  const b = I.all.bounds(), cand = []; for (let i = 0; i <= 22; i++) for (let j = 0; j <= 22; j++) { const q = [b.min[0] + (b.max[0] - b.min[0]) * i / 22, b.min[1] + (b.max[1] - b.min[1]) * j / 22]; if (I.all.windingNumber([q])[0] && rim(I.all, q) >= r * 1.4 + firm) cand.push(q); }
  const far = p => cand.reduce((m, q) => hypot(q[0] - p[0], q[1] - p[1]) > hypot(m[0] - p[0], m[1] - p[1]) ? q : m, p), e = far(first.q), f = far(e), spots = hypot(e[0] - f[0], e[1] - f[1]) > r * 3.5 ? [{ q: e, r }, { q: f, r }] : [{ q: first.q, r }]; // a pair set well apart keeps the halves from turning
  for (const s of [...spots, { q: first.q, r, spare: true }]) { if (s.spare && holes.length) break; const deep = [1, -1].map(d => { for (let l = min(r * 4, 14); l >= r; l *= 0.8) { const probe = k(k(k(k(W.Manifold.cylinder(l + firm, r + firm * 0.9, undefined, 16)).rotate([0, 90 * d, 0])).translate([0, s.q[0], s.q[1]])).transform(F.M)); if (probe.volume() - k(probe.intersect(solid)).volume() < probe.volume() * 0.01) return l; } return 0; }); if (min(...deep) <= 0) continue;
    if (!out.length || spots.length > 1) holes.push(k(k(k(W.Manifold.cylinder(deep[0] + deep[1], r + fit, undefined, 40)).rotate([0, 90, 0])).translate([-deep[1], s.q[0], s.q[1]]))); out.push({ r, l: deep[0] + deep[1] - 0.6 }); }
  if (!holes.length) return { ...cut, warn: 'thinpin', need: [2 * (slim + firm), 2 * (slim + firm)] };
  return { ...cut, off: k(W.Manifold.union([cut.off, ...holes])), loose: out, dims: { pin: 2 * r, holes: holes.length } };
});

/* ---------- trying a joint out ---------- */
function tryOut(solid, J, F, I, c) { // the two halves near the joint: can they come apart, and how far do they bend?
  return scope(() => {
    const B = I.all.bounds(), m = I.pad, X = J.reach + J.R + 4, local = k(k(solid.transform(inverse(F))).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1]));
    let part = k(k(local.intersect(box(-X, X, B.min[0] - m, B.max[0] + m, B.min[1] - m, B.max[1] + m))).subtract(J.off)); if (J.on) part = k(W.Manifold.union([part, ...J.on]));
    const bits = part.decompose().map(k).filter(q => q.volume() > 0.5), holds = (q, p) => k(q.intersect(box(p[0] - 0.05, p[0] + 0.05, p[1] - 0.05, p[1] + 0.05, p[2] - 0.05, p[2] + 0.05))).volume() > 1e-5;
    const A = bits.find(q => holds(q, J.a)), Bp = bits.find(q => holds(q, J.b)); if (!A || !Bp) return { broken: true }; if (A === Bp) return { fused: true };
    const hit = q => k(A.intersect(q)).volume() > 0.01, step = max(c.gap, 0.3), loose = [];
    for (const [name, v] of [['along', [-1, 0, 0]], ['sideways', [0, 1, 0]], ['sideways', [0, -1, 0]], ['up', [0, 0, 1]], ['down', [0, 0, -1]]]) { let held = false; for (let i = 1; i <= 8 && !held; i++) held = hit(k(Bp.translate(v.map(x => x * step * i * 1.2)))); if (!held && !loose.includes(name)) loose.push(name); }
    const swing = s => { let ok = 0; for (let a = 4; a <= 60; a += 4) { if (hit(k(k(k(Bp.translate(J.pivot.map(x => -x))).rotate([0, 0, s * a])).translate(J.pivot)))) break; ok = a; } return ok; };
    return { loose, bend: min(swing(1), swing(-1)), real: +A.minGap(Bp, c.gap * 3 + 0.2).toFixed(3) };
  });
}

/* ---------- all cuts together ---------- */
const autoGap = noz => max(0.3, Math.round(noz * 1.1 * 20) / 20); // a little over one line width suits most printers
const NAMES = { hinge: 'hinge', rings: 'linked rings', pins: 'pins', plain: 'cut' };
async function apply(P, T, cuts, noz0) {
  await ready();
  const res = { report: [], joint: null }; let done;
  scope(() => {
    const got = take(P, T), ids = got.ids; let solid = got.m; const box0 = solid.boundingBox(), loose = [], bare = []; res.repaired = got.repaired;
    const cap = hypot(...[0, 1, 2].map(i => box0.max[i] - box0.min[i]));
    cuts.forEach((c, n) => {
      const noz = c.noz || noz0 || 0.4; c = { ...c, gap: c.gap || autoGap(noz) };
      const F = frameOf(c), R = { kind: c.kind, ok: false }; res.report.push(R);
      if (F.steep) { R.why = 'upright'; return; }
      const side = k(solid.transform(inverse(F))), at = F.in(c.p), q = [at[1], at[2]], all = island(side, 0, q); if (!all) { R.why = 'miss'; return; }
      const before = solid.decompose().map(k).filter(s => abs(s.volume()) > 0.5).length;
      const joint = c.kind === 'hinge' || c.kind === 'rings'; let sec = all;
      const b0 = all.bounds(), span = min(b0.max[0] - b0.min[0], b0.max[1] - b0.min[1]) * 0.2; if (joint) for (const x of c.kind === 'hinge' ? [-min(2.5, span), min(2.5, span)] : [-min(4, span), min(4, span)]) { const near = island(side, x, q); if (near) sec = k(sec.intersect(near)); } // only count on what is solid on both sides
      let J = null, next = null; const S = all.bounds(), size = hypot(S.max[0] - S.min[0], S.max[1] - S.min[1]);
      for (const pad of [0.6, size * 0.06 + 1, size * 0.15 + 2, size * 0.35 + 4]) { // a bulge just past the cut may need a wider one
        const I = { all, sec, pad, lift: S.min[1] - box0.min[2] }; J = c.kind === 'hinge' ? hinge(I, c, noz) : c.kind === 'rings' ? rings(I, c, noz, solid, F) : c.kind === 'pins' ? pins(I, c, noz, solid, F) : plain(I, c);
        if (!J || (J.need && !J.warn)) break;
        next = k(solid.subtract(k(J.off.transform(F.M)))); if (J.on) next = k(W.Manifold.union([next, ...J.on.map(o => k(o.transform(F.M)))]));
        const count = next.decompose().map(k).filter(s => abs(s.volume()) > 0.5).length; J.I = I; if (count > before) break; J.stuck = true; next = J.on || c.kind === 'hinge' ? next : null;
        if (pad > size * 0.3) break; J.stuck = pad;
      }
      if (!J || (J.need && !J.warn)) { R.why = 'small'; R.need = J && J.need; R.have = [S.max[0] - S.min[0], S.max[1] - S.min[1]]; return; }
      const parts = next ? next.decompose().map(k).filter(s => abs(s.volume()) > 0.5).length : before; if (parts <= before) { R.why = 'joined'; return; }
      if (joint) { Object.assign(R, tryOut(solid, J, F, J.I, c)); if (R.broken || R.fused) { R.why = 'broken'; return; } }
      R.ok = true; R.warn = J.warn; R.dims = J.dims; if (joint) { R.pivot = F.out(J.pivot); R.a = F.out(J.a); R.b = F.out(J.b); R.reach = J.reach; R.lift = S.min[1] - box0.min[2]; } else { const m = deepest(all, 14); const e = 0.03; R.pivot = F.out([0, ...m.q]); R.a = F.out([e, ...m.q]); R.b = F.out([-e, ...m.q]); if (J.loose) { R.a = R.b = null; const spot = solidSpot(next, F, all); if (spot) { R.a = spot[0]; R.b = spot[1]; } } }
      if (J.bare) bare.push([F, ...J.bare]); R.axis = F.x; R.gap = c.gap; R.asked = c.bend; if (J.loose) for (const l of J.loose) loose.push(l); solid = next;
    });
    for (let i = 0; i < res.report.length; i++) for (let j = 0; j < i; j++) { const a = res.report[i], b = res.report[j]; if (a.ok && b.ok && a.reach && b.reach && hypot(a.pivot[0] - b.pivot[0], a.pivot[1] - b.pivot[1]) < (a.reach + b.reach) * 0.55) a.close = b.close = true; }
    let bodies = solid.decompose().map(k), neg = bodies.filter(b => b.volume() < 0); bodies = bodies.filter(b => b.volume() > 0.3); // crumbs are swept away
    let x = box0.max[0] + 6; for (const l of loose) { bodies.push(k(k(W.Manifold.revolve([[[0, 0], [l.r - 0.3, 0], [l.r, 0.3], [l.r, l.l - 0.3], [l.r - 0.3, l.l], [0, l.l]]], 40)).translate([x + l.r, (box0.min[1] + box0.max[1]) / 2, box0.min[2]]))); bodies[bodies.length - 1].isPin = true; x += l.r * 2 + 3; }
    done = collect(bodies, neg, ids, T.length / 3);
    for (let t = 0; t < done.src.length; t++) if (done.src[t] >= 0) { const m = [0, 1, 2].map(i => (done.P[done.T[t * 3] * 3 + i] + done.P[done.T[t * 3 + 1] * 3 + i] + done.P[done.T[t * 3 + 2] * 3 + i]) / 3); for (const [F, X, y, z, V] of bare) { const q = F.in(m); if (abs(q[0]) < X && abs(q[1] - y) < V && abs(q[2] - z) < V) { done.src[t] = -1; break; } } } // a flat spot where a ring meets the skin of the model is not skin: no texture there
  });
  Object.assign(res, done);
  const inside = where(res.P, res.T, res.body); for (const R of res.report) if (R.ok && R.a && R.b) { R.A = inside(R.a); R.B = inside(R.b); }
  return res;
}
function solidSpot(solid, F, all) { // a spot on the cut that is solid on both sides, clear of the pin holes
  const side = k(solid.transform(inverse(F))), e = 0.03, up = k(side.slice(e)), dn = k(side.slice(-e)), both = k(k(up.intersect(dn)).intersect(all)); if (both.isEmpty()) return null; const m = deepest(both, 18); return m ? [F.out([e, ...m.q]), F.out([-e, ...m.q])] : null;
}
function collect(bodies, neg, ids, nt) { // -> one mesh: P, T, body per triangle, src: the triangle of the original each came from (-1 = made by a cut)
  const all = [...bodies.map((m, i) => [m, i]), ...neg.map(m => { const b = m.boundingBox(), i = bodies.findIndex(q => { const c = q.boundingBox(); return [0, 1, 2].every(j => c.min[j] <= b.min[j] + 1e-6 && c.max[j] >= b.max[j] - 1e-6); }); return [m, max(0, i)]; })]; let nv = 0, n = 0; const g = all.map(([m]) => { const q = m.getMesh64(); nv += q.numVert; n += q.numTri; return q; });
  const P = new Float64Array(nv * 3), T = new Uint32Array(n * 3), body = new Uint16Array(n), src = new Int32Array(n); let v = 0, t = 0;
  g.forEach((q, i) => { const to = Uint32Array.from({ length: q.numVert }, (_, j) => j); for (let j = 0; j < q.mergeFromVert.length; j++) to[q.mergeFromVert[j]] = q.mergeToVert[j];
    for (let j = 0; j < q.numVert; j++) for (let c = 0; c < 3; c++) P[(v + j) * 3 + c] = q.vertProperties[j * q.numProp + c];
    for (let r = 0; r < q.runOriginalID.length; r++) { const own = ids.has(q.runOriginalID[r]); for (let h = q.runIndex[r]; h < q.runIndex[r + 1]; h += 3) { const o = t + h / 3; for (let c = 0; c < 3; c++) T[o * 3 + c] = v + to[q.triVerts[h + c]]; body[o] = all[i][1]; src[o] = own && q.faceID[h / 3] < nt ? q.faceID[h / 3] : -1; } }
    v += q.numVert; t += q.numTri; });
  return { P, T, body, src, bodies: bodies.length, pins: bodies.filter(b => b.isPin).length };
}
function where(P, T, body) { // which body holds a point: count the surfaces straight above it
  return q => { const n = new Map(), x = q[0] + 1.37e-5, y = q[1] + 2.11e-5; for (let t = 0; t < T.length; t += 3) { const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3, ax = P[a] - x, ay = P[a + 1] - y, bx = P[b] - x, by = P[b + 1] - y, cx = P[c] - x, cy = P[c + 1] - y, u = bx * cy - by * cx, v = cx * ay - cy * ax, w = ax * by - ay * bx; if (!((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue; const s = u + v + w; if (!s) continue; if ((u * P[a + 2] + v * P[b + 2] + w * P[c + 2]) / s > q[2]) n.set(body[t / 3], (n.get(body[t / 3]) || 0) + (s > 0 ? 1 : -1)); }
    for (const [b, c] of n) if (c > 0) return b; return -1; };
}
root.Joints = { ready, apply, heal, autoGap, NAMES };
})(typeof self !== 'undefined' ? self : globalThis);
