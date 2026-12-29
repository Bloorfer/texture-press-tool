/* Cutting a model into parts and putting joints between them. Needs loadSolid() from solid.js for the solid geometry.
   A cut: { p: [x,y,z] a point on it, n: [x,y,z] its direction, kind: 'hinge' | 'rings' | 'pins' | 'plain', gap, size, bend, flip,
   face: 'flat' | 'dome' (rings only), path: points of a painted line, dir: the direction it was painted from }
   Threads sit in the same list, with kind 'hole' or 'post': see oneThread().
   Everything is worked out in the cut's own frame: x runs across the cut, z is up (for joints), and part B is on the low side. */
(function (root) {
'use strict';
const { abs, min, max, hypot, sqrt, PI, tan, ceil, floor } = Math, DEG = PI / 180, clamp = (x, a, b) => min(b, max(a, x));
const unit = v => { const l = hypot(...v) || 1; return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
let W = null;
const ready = async () => W || (W = await root.loadSolid());

/* ---------- memory: everything made inside scope() is freed at the end, except what it returns ---------- */
let bin = null; const kept = new Set(), k = o => { if (bin) bin.push(o); return o; };
function scope(fn) { const old = bin; bin = []; let r; try { r = fn(); } finally { const mine = bin; bin = old; for (const o of new Set(mine)) if (o !== r && !kept.has(o)) o.delete(); } if (r && r.delete && bin) bin.push(r); return r; }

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
function curveOf(c, F) { // a painted line -> how far the cut moves along x at (y, z). The line is carried straight through the model in the direction it was seen from
  if (!c.path || c.path.length < 3 || !c.dir) return null; let d = [dot(c.dir, F.y), dot(c.dir, F.z)]; const l = hypot(...d); if (l < 0.2) return null; d = d.map(v => v / l); const e = [d[1], -d[0]];
  const pts = c.path.map(F.in).map(q => [q[1] * e[0] + q[2] * e[1], q[0]]), lo = min(...pts.map(q => q[0])), hi = max(...pts.map(q => q[0])), n = 40, step = (hi - lo) / n; if (!(step > 1e-3)) return null;
  let v = Array.from({ length: n + 1 }, () => []); for (let i = 0; i + 1 < pts.length || i === 0; i++) { const a = pts[i], b = pts[min(i + 1, pts.length - 1)]; for (let j = 0; j < 8; j++) { const t = j / 8, u = a[0] + (b[0] - a[0]) * t; v[clamp(Math.round((u - lo) / step), 0, n)].push(a[1] + (b[1] - a[1]) * t); } }
  v = v.map(q => q.length ? q.reduce((a, b) => a + b, 0) / q.length : null); for (let i = 0; i <= n; i++) if (v[i] === null) { let a = i, b = i; while (a >= 0 && v[a] === null) a--; while (b <= n && v[b] === null) b++; v[i] = a < 0 ? v[b] : b > n ? v[a] : v[a] + (v[b] - v[a]) * (i - a) / (b - a); }
  for (let k = 0; k < 4; k++) v = v.map((x, i) => (v[max(0, i - 1)] + 2 * x + v[min(n, i + 1)]) / 4); // a hand is never quite steady
  const steep = 1.4 * step, mid = n >> 1; for (let i = mid + 1; i <= n; i++) v[i] = clamp(v[i], v[i - 1] - steep, v[i - 1] + steep); for (let i = mid - 1; i >= 0; i--) v[i] = clamp(v[i], v[i + 1] - steep, v[i + 1] + steep);
  if (max(...v) - min(...v) < 0.1) return null;
  const f = (y, z) => { const u = clamp((y * e[0] + z * e[1] - lo) / step, 0, n), i = min(n - 1, floor(u)); return v[i] + (v[i + 1] - v[i]) * (u - i); }; f.most = max(...v.map(abs)); f.span = max(...v) - min(...v); f.len = max(0.5, (hi - lo) / 40); return f;
}
const follow = (m, f, len) => k(k(m.refineToLength(len)).warp(v => { v[0] += f(v[1], v[2]); }));
const around = (f, far, flat) => { const f0 = f.at; return (y, z) => { const t = clamp((far(y, z) - flat) / (flat * 0.6 + 0.5), 0, 1); return f0 + (f(y, z) - f0) * t * t * (3 - 2 * t); }; }; // straight beside the joint itself, following the line farther out
const inverse = f => { const o = f.o; return [f.y[0], f.z[0], f.x[0], 0, f.y[1], f.z[1], f.x[1], 0, f.y[2], f.z[2], f.x[2], 0, -dot(o, f.y), -dot(o, f.z), -dot(o, f.x), 1]; }; // world -> (y, z, x), so a level slice is a slice across the cut
const nearSeg = (q, a, b) => { const d = [b[0] - a[0], b[1] - a[1]], l = d[0] * d[0] + d[1] * d[1], t = l ? clamp(((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / l, 0, 1) : 0; return hypot(q[0] - a[0] - t * d[0], q[1] - a[1] - t * d[1]); };
const lines = new WeakMap(), outline = S => { let l = lines.get(S); if (!l) lines.set(S, l = S.simplify(0.02).toPolygons()); return l; };
const rim = (S, q) => { let d = 1e9; for (const l of outline(S)) for (let i = 0; i < l.length; i++) d = min(d, nearSeg(q, l[i], l[(i + 1) % l.length])); return d; };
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
  const f0 = I.f ? I.f(y, (lo + top) / 2) : 0, e = g * 0.42, rc = r0 + cone; // the pin is an hourglass: every slope is 45 degrees, so it prints without support
  const pin = spin([[0, z0 - 1], [rc, z0 - 1], [rc, lo], [r0, lo + cone], [r0, top - cone], [rc, top], [rc, top + g + 0.01], [0, top + g + 0.01]], y);
  const bore = spin([[0, z0 - 1], [rc + g, z0 - 1], [rc + g, lo + e], [r0 + g, lo + cone + e], [r0 + g, top - cone - e], [rc + g, top - e], [rc + g, top + 0.005], [0, top + 0.005]], y);
  let off = k(k(W.Manifold.union([slab(low, z0, top + 0.005), slab(over, top, top + g), slab(gapFace, top + g - 0.005, z1), bore])).subtract(pin));
  if (I.f) off = follow(off, around(Object.assign((a, b) => I.f(a, b), { at: f0 }), a => abs(a - y), R + g + 1), I.f.len * 1.5);
  return { off, on: null, a: [f0, y, (lo + top) / 2], b: [f0 - (r0 + g + R) / 2, y, (lo + top) / 2], pivot: [f0, y, lo], reach: d + far * t + 1, R: R + g, dims: { ring: 2 * R, pin: 2 * r0 }, floor: lo };
});
function rings(I, c, noz, solid, F) { // two round rings, each in a plane tilted 45 degrees so that it prints without support. They are carved out of the model, so nothing can stick out of it
  const g = c.gap, polys = I.sec.toPolygons(), B = I.all.bounds(), S = I.sec.isEmpty() ? null : I.sec.bounds(); if (!S) return null;
  const w = S.max[0] - S.min[0], room = min(w, S.max[1] - S.min[1]), least = max(0.6, noz * 1.5), most = max(least, min(5, room * 0.2)), want = I.bar || least + (most - least) * c.size; // thickness of a ring
  const shape = b => { const r = b / 2, Rm = 2.8 * r + g, V = Rm / Math.SQRT2 + r; return { b, r, Rm, V, clip: b * 0.3, at: Rm - r - g / 2, X: b + g / 2 + max(g, b * 0.35) }; }; // rings start one gap apart; X: from the middle to each cut face
  const latOf = p => [B.min[0] - p, B.max[0] + p, B.min[1] - p, B.max[1] + p], lat = latOf(I.pad), wall = X => box(-X, X, ...(I.f ? latOf(I.pad + I.grow(-X - I.f.most, X + I.f.most)) : lat));
  const reachOf = (S, q) => { let d = 0; for (const l of S.toPolygons()) for (const v of l) d = max(d, hypot(v[0] - q.y, v[1] - q.z)); return d; };
  const dome = q => { // part B ends in a ball-shaped dome and part A in a cup over it, so that the rings sit inside
    const r0 = reachOf(I.all, q), t = clamp(c.bend, 5, 45) * DEG * 0.75, wide = []; for (let i = 0; i <= 14; i++) { const x = q.X - (q.X + 1.4 * r0) * i / 14, S = I.at(x); wide.push([x, S ? reachOf(S, q) : 0]); }
    if (I.f) { const m = I.f.span * 0.6, raw = wide.map(q => [...q]); wide.forEach(q => { for (const [x, w] of raw) if (abs(x - q[0]) <= m) q[1] = max(q[1], w); }); } // a painted line shifts the seam back and forth
    let Rb = max(r0 * I.dome, I.lift > 0.6 ? 0 : (B.max[1] - q.z) / 0.75), s, cx, end; // the dome has to come out through the skin before the body gets wider than the dome is
    for (;; Rb *= 1.06) { if (Rb > 3.2 * r0) return null; s = clamp(t * (Rb - q.X) / (1 - t), g + 0.3, 2 * q.X); cx = q.X - Rb - s; const e = wide.find(([x, w]) => x < q.X - s && x > cx && sqrt(Rb * Rb - (x - cx) ** 2) >= w * 1.01 + 0.05); if (e) { end = e[0]; break; } } // s: the space between dome and cup
    const ball = R => k(k(W.Manifold.sphere(R, 96)).translate([cx, q.y, q.z])), shell = k(k(ball(Rb + s).subtract(ball(Rb))).intersect(box(end, q.X, ...latOf(I.pad + I.grow(end - (I.f ? I.f.most : 0), q.X))))), Rp = q.V + g + 0.2;
    const pocket = k(k(k(W.Manifold.cylinder(2 * q.X, Rp, Rp, 48)).rotate([0, 90, 0])).translate([-q.X, q.y, q.z]));
    return { gap: k(shell.add(pocket)), flat: Rp, reach: q.X - end };
  };
  const carve = q => {
    const z = q.z, f0 = I.f ? I.f(q.y, z) : 0, ring = side => k(k(k(W.Manifold.revolve([Array.from({ length: 24 }, (_, i) => [q.Rm + q.r * Math.cos(i / 12 * PI), q.r * Math.sin(i / 12 * PI)])], 56)).rotate([side * 45, 0, 0])).translate([side * q.at + f0, q.y, z]));
    const both = k(W.Manifold.union([ring(1), ring(-1)])), seen = k(k(both.intersect(k(wall(q.X).translate([f0, 0, 0])))).trimByPlane([0, 0, 1], q.lo)), whole = k(k(seen.transform(F.M)).intersect(solid)).volume() / seen.volume(); // is all of it inside the model?
    if (whole <= 0.97) return null; const D = I.dome ? dome(q) : { gap: wall(q.X), flat: q.V + 0.2, reach: 0 };
    if (!D) return null; const gap = I.f ? follow(D.gap, around(Object.assign((a, b) => I.f(a, b), { at: f0 }), (a, b) => hypot(a - q.y, b - z), D.flat), I.f.len) : D.gap;
    return { off: I.bar ? null : k(gap.subtract(both)), both, flat: D.flat, z, f0, reach: D.reach }; };
  for (let b = want; ; b = max(least, b * 0.88)) {
    const f = shape(b), spots = []; for (let i = 0; i <= 24; i++) { const y = S.min[0] + w * i / 24; let lo = -1e9, hi = 1e9, ok = true; for (let j = -4; j <= 4 && ok; j++) { const e = column(polys, y + j / 4 * f.V * 0.85); if (!e) ok = false; else { lo = max(lo, e[0]); hi = min(hi, e[1]); } } if (ok && hi - lo >= 2 * f.V - f.clip) spots.push({ ...f, y, lo, z: I.lift > 0.6 ? (lo + hi) / 2 : lo + f.V - f.clip, m: abs(i - 12) }); /* on the bed: standing on it. Held off the bed: in the middle */ }
    spots.sort((p, q) => p.m - q.m); for (const q of spots.slice(0, 5)) { const got = carve(q); if (got) return { off: got.off, both: got.both, spot: { y: q.y, z: got.z, f0: got.f0, flat: got.flat }, on: null, a: [got.f0 - q.r - g / 2, q.y, got.z], b: [got.f0 + q.r + g / 2, q.y, got.z], pivot: [got.f0, q.y, got.z], reach: max(q.at + q.Rm + q.r, got.reach), R: q.X, dims: { bar: b, open: 2 * (q.Rm - q.r) }, floor: q.lo, bare: [q.X, q.y, q.z, q.V + 0.01, got.f0] }; }
    if (I.bar || b <= least + 1e-9) return { need: [2 * f.V, 2 * f.V - f.clip] };
  }
}
function ringsEach(I, c, noz, solid, F) { // the cut goes through several places: rings of one size in each place that has room, and an open gap through the rest
  let need = null; const fits = I.secs.filter(sec => { const J = rings({ ...I, sec, dome: 0 }, c, noz, solid, F); if (!J || J.need) { need = need || (J && J.need); return false; } sec.bar = J.dims.bar; return true; }); if (!fits.length) return need ? { need } : null;
  const bar = min(...fits.map(q => q.bar)), Js = fits.map(sec => rings({ ...I, sec, dome: 0, bar }, c, noz, solid, F)).filter(J => J && !J.need); if (!Js.length) return { need };
  const B = I.all.bounds(), p = I.pad, X = Js[0].R; let gap = box(-X, X, B.min[0] - p, B.max[0] + p, B.min[1] - p, B.max[1] + p);
  if (I.f) { const each = Js.map(({ spot: s }) => ({ far: (a, b) => hypot(a - s.y, b - s.z), fn: around(Object.assign((a, b) => I.f(a, b), { at: s.f0 }), (a, b) => hypot(a - s.y, b - s.z), s.flat) })); gap = follow(gap, (a, b) => each.reduce((m, e) => e.far(a, b) < m.far(a, b) ? e : m).fn(a, b), I.f.len); }
  const mid = i => Js.reduce((t, J) => t + J.pivot[i], 0) / Js.length;
  return { ...Js[0], off: k(gap.subtract(k(W.Manifold.union(Js.map(J => J.both))))), reach: max(...Js.map(J => J.reach)), pivot: [mid(0), mid(1), mid(2)], sets: Js.length, bare: null, bares: Js.map(J => J.bare) };
}
function plain(I, c) { const e = I.f ? 0.06 : 0.01, B = I.all; let off = k(k(k(W.Manifold.extrude(k(B.offset(I.pad * 0.5, 'Round', 2, 16)), e)).translate([0, 0, -e / 2])).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1])); if (I.f) off = follow(off, I.f, I.f.len); return { off, on: null, reach: 0.5, R: 0, dims: {} }; }
function deepest(S, n, skip = []) { // the middle of the widest part of an outline
  const b = S.bounds(), ps = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) ps.push([b.min[0] + (b.max[0] - b.min[0]) * i / n, b.min[1] + (b.max[1] - b.min[1]) * j / n]);
  const on = S.windingNumber(ps); let best = null; ps.forEach((q, i) => { if (!on[i]) return; let d = rim(S, q); const r = d; for (const s of skip) d = min(d, (hypot(q[0] - s.q[0], q[1] - s.q[1]) - s.r) * 0.6); if (!best || d > best.d) best = { q, d, r }; }); return best;
}
const pins = sturdy((I, c, noz, solid, F, small) => { let J; for (const part of [1, 0.65, 0.42, 0.27]) { J = pinsOf(I, c, noz, solid, F, small, part); if (!J.warn) break; } return J; }); // thinner pins where thick ones would break through the skin
const pinsOf = (I, c, noz, solid, F, small, part) => { // holes on both sides for loose pins, so both halves print flat on their cut faces
  const cut = plain(I, c), firm = small ? max(0.8, noz * 2) : walls(noz).firm, slim = small ? 1 : 1.5, fit = max(0.1, c.gap * 0.5), first = deepest(I.all, 22); if (!first) return cut; const out = [], holes = [], spotsAt = [];
  const r = max(slim, part * clamp(first.d * 0.28 * (0.6 + c.size * 0.8), slim, 5)); if (first.d < r + firm) return { ...cut, warn: 'thinpin', need: [2 * (slim + firm), 2 * (slim + firm)] };
  const b = I.all.bounds(), cand = [], edge = r * 1.4 + firm; for (let i = 0; i <= 22; i++) for (let j = 0; j <= 22; j++) { const q = [b.min[0] + (b.max[0] - b.min[0]) * i / 22, b.min[1] + (b.max[1] - b.min[1]) * j / 22]; if (I.all.windingNumber([q])[0] && rim(I.all, q) >= edge) cand.push(q); }
  const r1 = q => clamp(q.d * 0.28 * (0.6 + c.size * 0.8) * part, slim, r), each = I.parts.length > 1 ? I.parts.map(P => deepest(P, 22)).filter(m => m && m.d >= slim + firm).map(m => ({ q: m.q, r: min(r1(m), m.d - firm) })) : null;
  const far = p => cand.reduce((m, q) => hypot(q[0] - p[0], q[1] - p[1]) > hypot(m[0] - p[0], m[1] - p[1]) ? q : m, p), e = far(first.q), f = far(e), spots = each && each.length ? each : hypot(e[0] - f[0], e[1] - f[1]) > r * 3.5 ? [{ q: e, r }, { q: f, r }] : [{ q: first.q, r }]; // a pair set well apart keeps the halves from turning
  for (const s of [...spots, { q: first.q, r, spare: true }]) { if (s.spare && holes.length) break; const r = s.r, deep = [1, -1].map(d => { for (let l = min(r * 4, 14); l >= r; l *= 0.8) { const probe = k(k(k(k(W.Manifold.cylinder(l + firm, r + firm * 0.9, undefined, 16)).rotate([0, 90 * d, 0])).translate([I.f ? I.f(...s.q) : 0, s.q[0], s.q[1]])).transform(F.M)); if (probe.volume() - k(probe.intersect(solid)).volume() < probe.volume() * 0.01) return l; } return 0; }); if (min(...deep) <= 0) continue;
    if (!out.length || spots.length > 1) spotsAt.push(s), holes.push(k(k(k(W.Manifold.cylinder(deep[0] + deep[1], r + fit, undefined, 40)).rotate([0, 90, 0])).translate([(I.f ? I.f(...s.q) : 0) - deep[1], s.q[0], s.q[1]]))); out.push({ r, l: deep[0] + deep[1] - 0.6 }); }
  if (!holes.length) return { ...cut, warn: 'thinpin', need: [2 * (slim + firm), 2 * (slim + firm)] };
  return { ...cut, off: k(W.Manifold.union([cut.off, ...holes])), loose: out, spotsAt, dims: { pin: 2 * r, holes: holes.length } };
};

/* ---------- threads: right-handed, with the standard 60 degree shape ---------- */
const COARSE = [[3, 0.5], [4, 0.7], [5, 0.8], [6, 1], [8, 1.25], [10, 1.5], [12, 1.75], [16, 2], [20, 2.5], [24, 3], [30, 3.5], [36, 4], [48, 5]];
const pitchFor = d => { let i = 0; while (i < COARSE.length - 1 && COARSE[i + 1][0] <= d + 1e-6) i++; const a = COARSE[i], b = COARSE[i + 1]; if (!b || d <= a[0]) return a[1]; return Math.round((a[1] + (b[1] - a[1]) * (d - a[0]) / (b[0] - a[0])) * 20) / 20; };
const DEEP = 0.5413, threadGap = noz => max(0.1, Math.round(noz * 0.5 * 20) / 20); // tooth depth per mm of pitch; room on each side
function threadBar(d, p, z0, z1, g = 0) { // a threaded bar along z. g moves the whole surface out (for a hole) or in, the slopes included
  const T3 = tan(30 * DEG), R = d / 2 + g, r = d / 2 - DEEP * p + g, slope = (R - r) * T3, flat = clamp(p / 16 + g * T3, p * 0.02, p / 2 - slope - p * 0.02), rows = [[-flat - slope, r], [-flat, R], [flat, R], [flat + slope, r]], B = 4;
  const N = clamp(ceil(2 * PI * R / 0.6 / 4) * 4, 32, 120), t0 = floor(z0 / p) - 1, turns = ceil(z1 / p) + 1 - t0, L = turns * B, V = [], F = [], at = (i, j) => j === N ? at(i + B, 0) : i * N + j;
  for (let i = 0; i <= L + B; i++) for (let j = 0; j < N; j++) { const [z, q] = rows[i % B], a = j / N * 2 * PI; V.push(q * Math.cos(a), q * Math.sin(a), (t0 + floor(i / B) + j / N) * p + z); }
  for (let i = 0; i < L; i++) for (let j = 0; j < N; j++) F.push(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i + 1, j));
  const cap = (i, up) => { const c = V.length / 3; V.push(0, 0, (t0 + floor(i / B) + 0.5) * p + (up ? p : 0)); const loop = []; for (let j = 0; j <= N; j++) loop.push(at(i, j)); for (let b = B - 1; b > 0; b--) loop.push(at(i + b, 0)); loop.forEach((v, n) => { const w = loop[(n + 1) % loop.length]; if (up) F.push(v, w, c); else F.push(w, v, c); }); };
  cap(0, false); cap(L, true); const used = new Map(), P = [], T = F.map(v => { let u = used.get(v); if (u === undefined) { used.set(v, u = P.length / 3); P.push(V[v * 3], V[v * 3 + 1], V[v * 3 + 2]); } return u; });
  const m = k(new W.Manifold(new W.Mesh64({ numProp: 3, vertProperties: Float64Array.from(P), triVerts: Uint32Array.from(T) }))); return k(k(m.trimByPlane([0, 0, 1], z0)).trimByPlane([0, 0, -1], -z1));
}
const tube = (r0, r1, z0, z1) => { const n = clamp(ceil(2 * PI * r1 / 0.6 / 4) * 4, 32, 120); return k(W.Manifold.revolve([r0 > 0 ? [[r0, z0], [r1, z0], [r1, z1], [r0, z1]] : [[0, z0], [r1, z0], [r1, z1], [0, z1]]], n)); };
const turned = prof => k(W.Manifold.revolve([prof], clamp(ceil(2 * PI * max(...prof.map(q => q[0])) / 0.6 / 4) * 4, 32, 120)));
const tipped = (d, p, z0, z1, g) => { const h = DEEP * p + 0.2, R = d / 2 + g + 0.01; return k(threadBar(d, p, z0, z1, g).intersect(turned([[0, z0], [R, z0], [R, z1 - h], [R - h, z1], [0, z1]]))); }; // the end is beveled, so it starts easily
const bore = (d, p, z0, z1, g) => { const h = DEEP * p + 0.2, R = d / 2 + g + 0.05; return k(threadBar(d, p, z0, z1, g).add(turned([[0, z1 - h], [R - h, z1 - h], [R, z1], [0, z1]]))); }; // the space for a threaded hole that opens at z1
const hex = (w, h) => k(W.Manifold.extrude(k(W.CrossSection.circle(w / 2 / Math.cos(PI / 6), 6)), h));
const boltFor = (d, p, l) => () => { const w = max(d * 1.55, d + 4), h = clamp(d * 0.65, 3, 14); return { r: w / 2 / Math.cos(PI / 6), m: k(hex(w, h).add(tipped(d, p, h - 0.5, h + l, 0))) }; }; // stands on its head
const nutFor = (d, p, g) => () => { const w = max(d * 1.55, d + 5), h = max(d * 0.85, p * 4), c = DEEP * p + 0.2, R = d / 2 + g + 0.05; return { r: w / 2 / Math.cos(PI / 6), m: k(k(hex(w, h).subtract(k(bore(d, p, -1, h, g).add(tube(0, R - c, h - 1, h + 1))))).subtract(turned([[0, -1], [R, -1], [R, 0], [R - c, c], [0, c]]))) }; };
const spotVol = (m, M, q, e = 0.1) => k(m.intersect(k(box(q[0] - e, q[0] + e, q[1] - e, q[1] + e, q[2] - e, q[2] + e).transform(M)))).volume() / (8 * e ** 3);
/* { kind: 'hole' | 'post', p: where it opens or stands, n: outward, aim: 'face' | 'axis', d, pitch, len, gap, mate, bore: radius of a round hole or peg that is already there } */
function oneThread(c, noz, comps, step) {
  const R = { kind: c.kind, thread: true, ok: false, dims: { d: c.d, pitch: c.pitch, len: c.len }, gap: c.gap }; let x = unit(c.n);
  if (c.aim === 'axis' && !c.bore) { const i = [0, 1, 2].reduce((a, b) => abs(x[b]) > abs(x[a]) ? b : a); x = x.map((v, j) => j === i ? Math.sign(v) : 0); }
  let o = c.p, F, M; const place = () => { F = frameOf({ kind: 'plain', n: x, p: o }); M = [...F.y, 0, ...F.z, 0, ...F.x, 0, ...o, 1]; }; place();
  const d = c.d, p = c.pitch, g = c.kind === 'hole' ? c.gap : -c.gap / 2, r = d / 2, least = r - DEEP * p; if (least < 0.5) { R.why = 'coarse'; return R; }
  let len = c.bore ? min(c.len, c.deep || c.len) : c.len;
  { // the body that was pointed at
    const probe = c.bore ? tube(max(0.01, c.bore - 0.4), c.bore + 0.4, -len, 0) : tube(0, r + 1, -min(len, 4), 0.2), w = k(probe.transform(M)); let best = 0, solid = null; for (const m of comps) { const v = k(m.intersect(w)).volume(); if (v > best) { best = v; solid = m; } } if (!solid || best < 0.01) { R.why = 'miss'; return R; } R.solid = solid; }
  const solid = R.solid; delete R.solid; const rest = comps.filter(m => m !== solid);
  if (c.bore) { // turn it around if the end that was looked at is the closed one
    const full = c.deep || c.len, near = spotVol(solid, M, [0, 0, 0.3]) > 0.5, far = spotVol(solid, M, [0, 0, -full - 0.3]) > 0.5; if (near && !far) { o = o.map((v, i) => v - x[i] * full); x = x.map(v => -v); place(); } R.mouth = o; }
  const put = m => k(m.transform(M)), count = m => m.decompose().map(k).filter(s => abs(s.volume()) > 0.3).length, before = count(solid), firm = max(0.8, noz * 2), h = DEEP * p + 0.2; let next;
  if (c.kind === 'hole') {
    let body = solid; if (c.bore && c.bore > least + g + 0.01) body = k(solid.add(put(tube(0, c.bore + 0.05, -len, 0)))); // a smaller thread than the hole: fill it first
    const past = c.bore ? 0.01 : spotVol(solid, M, [0, 0, -len - 0.3], 0.25) < 0.5 ? 0.6 : 0; // a thin rest at the bottom would only be a flap
    const lid = put(tube(0, r + g + 0.05, 0, r)), above = k(lid.intersect(solid)), low = above.isEmpty() ? [] : k(k(above.transform(inverseZ(F, o)))).decompose().map(k).filter(b => b.boundingBox().min[2] < 0.05), clear = low.length ? min(r, max(...low.map(b => b.boundingBox().max[2])) + 0.1) : 0.1;
    next = k(body.subtract(put(k(bore(d, p, -len - past, 0, g).add(tube(0, r + g + 0.05, -0.001, clear))))));
    const wall = put(tube(r + g + 0.05, r + g + firm, -len, -min(len * 0.4, max(1, h)))); R.thin = 1 - k(wall.intersect(body)).volume() / wall.volume() > 0.03; R.exits = c.bore ? spotVol(solid, M, [0, 0, -len - 0.3]) < 0.5 : past > 0;
    if (c.mate) step.loose.push({ make: boltFor(d, p, max(p * 2, R.exits ? len : len - 0.8)) });
  } else {
    if (c.bore) { const inner = max(0.2, min(c.bore, least + g) - 0.25), ring = tube(inner, max(c.bore, r) + 0.3, -len, 0); next = k(k(solid.subtract(put(tube(inner, c.bore + 0.3, -len, 0.01)))).add(put(k(tipped(d, p, -len, 0, g).intersect(ring))))); const keep = put(tube(inner - firm * 0.5, inner, -len, -h)); if (inner > firm) R.thin = 1 - k(keep.intersect(solid)).volume() / keep.volume() > 0.03; }
    else {
      const add = [put(tipped(d, p, -0.01, len, g))], under = k(k(put(tube(0, r + g, -max(r, 1), 0.005)).subtract(solid)).transform(inverseZ(F, o))); if (!under.isEmpty()) { const skirt = under.decompose().map(k).filter(b => b.boundingBox().max[2] > -0.01); for (const b of skirt) { add.push(put(b)); if (b.boundingBox().min[2] < -r * 0.98 && r > 1) R.hang = true; } } // fills the wedge between the post and a sloping surface
      next = k(W.Manifold.union([solid, ...add])); }
    if (c.mate) step.loose.push({ make: nutFor(d, p, c.gap / 2) });
  }
  if (count(next) > before) { R.scraps = count(next) - before; }
  R.ok = true; R.lying = abs(x[2]) < 0.8; R.fine = p < noz * 2.2; R.grip = DEEP * p - c.gap * (c.kind === 'hole' ? 1 : 0.5); R.pivot = o; R.axis = x; step.comps = [...rest, ...partsOf(next)]; return R;
}
const inverseZ = (F, o) => { const c = v => -dot(o, v); return [F.y[0], F.z[0], F.x[0], 0, F.y[1], F.z[1], F.x[1], 0, F.y[2], F.z[2], F.x[2], 0, c(F.y), c(F.z), c(F.x), 1]; };
function middle(S) { // the most central of the widest spots
  const b = S.bounds(), n = 30, ps = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) ps.push([b.min[0] + (b.max[0] - b.min[0]) * i / n, b.min[1] + (b.max[1] - b.min[1]) * j / n]);
  const on = S.windingNumber(ps), l = []; let sx = 0, sy = 0; ps.forEach((q, i) => { if (on[i]) { l.push({ q, d: rim(S, q) }); sx += q[0]; sy += q[1]; } }); if (!l.length) return null; const top = max(...l.map(m => m.d)), c = [sx / l.length, sy / l.length];
  return l.filter(m => m.d > top * 0.96).reduce((a, m) => hypot(m.q[0] - c[0], m.q[1] - c[1]) < hypot(a.q[0] - c[0], a.q[1] - c[1]) ? m : a);
}
function screw(I, c, noz, solid, F) { // one half gets a threaded stud, the other the hole for it. They meet exactly as they were
  const cut = plain({ ...I, f: null }, c), g = clamp(c.gap * 0.45, 0.1, 0.5), firm = walls(noz).firm, m = middle(I.all), room = m ? m.d - firm - g : 0, small = 6; if (2 * room < small) return { need: [2 * (small / 2 + firm + g), 2 * (small / 2 + firm + g)] };
  const local = k(solid.transform(inverse(F))); // z runs across the cut here; the stud points down
  for (let d = Math.round(clamp(2 * room * (0.45 + 0.5 * c.size), small, 60) * 2) / 2; d >= small; d = d > small ? max(small, Math.round(d * 0.85 * 2) / 2) : 0) {
    const p = max(pitchFor(d), Math.ceil(noz * 3 * 4) / 4), at = o => k(o.translate([m.q[0], m.q[1], 0])), fits = l => { const w = at(tube(0, d / 2 + g + firm, -l - firm, 0)); return k(w.intersect(local)).volume() > w.volume() * 0.985; };
    let l = min(d * 1.4, 40); while (l > p * 3 && !fits(l)) l *= 0.85; if (l <= p * 3) continue; const root = at(tube(0, d / 2, 0.05, 0.6)); if (k(root.intersect(local)).volume() < root.volume() * 0.98) continue;
    const across = o => k(at(o).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1])), h = DEEP * p + 0.2, R = d / 2 + g + 0.05; // both come from one spiral, so the halves line up when they are tight
    const hole = k(threadBar(d, p, -l - 0.6, 0.005, g).add(turned([[0, -h], [R - h, -h], [R, 0.005], [0, 0.005]]))), stud = k(threadBar(d, p, -l, 0.01, 0).intersect(turned([[0, -l], [d / 2 + 0.01 - h, -l], [d / 2 + 0.01, h - l], [d / 2 + 0.01, 0.01], [0, 0.01]])));
    return { ...cut, off: k(cut.off.add(across(hole))), stud: k(across(stud).add(across(tube(0, d / 2 - DEEP * p, 0, 0.5)))), dims: { d, pitch: p, len: l }, loose: [] };
  }
  return { need: [2 * (small / 2 + firm + g) * 1.1, 2 * (small / 2 + firm + g) * 1.1] };
}

/* ---------- trying a joint out ---------- */
function tryOut(solid, J, F, I, c) { // the two halves near the joint: can they come apart, and how far do they bend?
  return scope(() => {
    const B = I.all.bounds(), m = I.pad, X = J.reach + J.R + 4 + (I.f ? I.f.most : 0), local = k(k(solid.transform(inverse(F))).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1]));
    let part = k(k(local.intersect(box(-X, X, B.min[0] - m, B.max[0] + m, B.min[1] - m, B.max[1] + m))).subtract(J.off)); if (J.on) part = k(W.Manifold.union([part, ...J.on]));
    const bits = part.decompose().map(k).filter(q => q.volume() > 0.5), holds = (q, p) => k(q.intersect(box(p[0] - 0.05, p[0] + 0.05, p[1] - 0.05, p[1] + 0.05, p[2] - 0.05, p[2] + 0.05))).volume() > 1e-5;
    let A = bits.find(q => holds(q, J.a)), Bp = bits.find(q => holds(q, J.b)); if (!A || !Bp) return { broken: true }; if (A === Bp) return { fused: true };
    if (I.parts.length > 1) { const mid = q => { const b = q.boundingBox(); return b.min[0] + b.max[0]; }, hi = bits.filter(q => q === A || (q !== Bp && mid(q) > 0)), lo = bits.filter(q => !hi.includes(q)); if (hi.length > 1) A = k(W.Manifold.union(hi)); if (lo.length > 1) Bp = k(W.Manifold.union(lo)); } // every place the cut goes through moves together
    const hit = q => k(A.intersect(q)).volume() > 0.01, step = max(c.gap, 0.3), loose = [];
    for (const [name, v] of [['along', [-1, 0, 0]], ['sideways', [0, 1, 0]], ['sideways', [0, -1, 0]], ['up', [0, 0, 1]], ['down', [0, 0, -1]]]) { let held = false; for (let i = 1; i <= 8 && !held; i++) held = hit(k(Bp.translate(v.map(x => x * step * i * 1.2)))); if (!held && !loose.includes(name)) loose.push(name); }
    const swing = (s, tip) => { let ok = 0; for (let a = 4; a <= 60; a += 4) { if (hit(k(k(k(Bp.translate(J.pivot.map(x => -x))).rotate(tip ? [0, s * a, 0] : [0, 0, s * a])).translate(J.pivot)))) break; ok = a; } return ok; };
    let bend = min(swing(1), swing(-1)), turn = F.z; if (J.sets > 1) { const b = min(swing(1, true), swing(-1, true)); if (b > bend) { bend = b; turn = F.y; } } // rings side by side nod instead of turning
    return { loose, turn, bend, real: +A.minGap(Bp, c.gap * 3 + 0.2).toFixed(3) };
  });
}

/* ---------- all cuts together ---------- */
const autoGap = noz => max(0.3, Math.round(noz * 1.1 * 20) / 20); // a little over one line width suits most printers
const isThread = c => c.kind === 'hole' || c.kind === 'post';
const NAMES = { hinge: 'hinge', rings: 'linked rings', pins: 'pins', plain: 'cut' };
let memo = null; const keep = l => { for (const o of l) kept.add(o); return l; };
function tidy() { const use = new Set(memo ? [...memo.start, ...memo.steps.flatMap(s => s.comps)] : []); for (const o of [...kept]) if (!use.has(o)) { kept.delete(o); if (!bin || !bin.includes(o)) o.delete(); } }
function forget() { memo = null; tidy(); }
const partsOf = m => { const l = m.decompose().map(k); return l.length < 2 || l.some(q => q.volume() < 0) ? [m] : l; }; // separate bodies, each cut on its own. With closed hollows inside, all stay together
function places(side, q) { // which pieces of the cross-section have to be cut so that the body really parts: a hollow or ring-shaped body needs more than the one pointed at
  const isles = k(side.slice(0)).decompose().map(k).filter(I => abs(I.area()) >= 0.05), first = island(side, 0, q); if (!first) return []; const near = I => I.windingNumber([q])[0] ? 0 : rim(I, q);
  isles.sort((a, b) => near(a) - near(b)); if (isles.length < 2) return isles;
  const half = d => k(side.trimByPlane([0, 0, d], 0)).decompose().map(k).map(m => k(m.slice(d * 0.02))), hi = half(1), lo = half(-1), link = isles.map(I => { const m = deepest(I, 16), at = l => m ? l.findIndex(S => S.windingNumber([m.q])[0]) : -1; return { I, a: at(hi), b: at(lo) }; });
  const cut = new Set([link[0]]); for (;;) { // follow the material around from one side of the cut to the other, and cut the nearest place on the way, until there is no way left
    const from = 'a' + link[0].a, goal = 'b' + link[0].b, seen = new Map([[from, null]]), todo = [from]; while (todo.length && !seen.has(goal)) { const v = todo.shift(); for (const l of link) { if (cut.has(l) || l.a < 0 || l.b < 0) continue; const A = 'a' + l.a, B = 'b' + l.b, w = v === A ? B : v === B ? A : null; if (w && !seen.has(w)) { seen.set(w, [v, l]); todo.push(w); } } }
    if (!seen.has(goal)) break; const way = []; for (let v = goal; seen.get(v); v = seen.get(v)[0]) way.push(seen.get(v)[1]); cut.add(link.find(l => way.includes(l))); }
  return [...cut].map(l => l.I);
}
function oneCut(c, noz, comps, box0, step) {
  const F = frameOf(c), R = { kind: c.kind, ok: false }; if (F.steep) { R.why = 'upright'; return R; }
  const at = F.in(c.p), q = [at[1], at[2]], M = inverse(F); let solid = null, side = null, bd = 1e9;
  for (const m of comps) { const t = k(m.transform(M)), I = island(t, 0, q); if (!I) continue; const d = I.windingNumber([q])[0] ? 0 : rim(I, q); if (d < bd) { bd = d; solid = m; side = t; } } // the body that was pointed at
  if (!solid) { R.why = 'miss'; return R; } const rest = comps.filter(m => m !== solid), parts = places(side, q), all = parts.length > 1 ? k(W.CrossSection.union(parts)) : parts[0], joint = c.kind === 'hinge' || c.kind === 'rings';
  const before = solid.decompose().map(k).filter(s => abs(s.volume()) > 0.5).length;
  const secOf = (P, q) => { if (!joint) return P; const b = P.bounds(), span = min(b.max[0] - b.min[0], b.max[1] - b.min[1]) * 0.2, d = min(c.kind === 'hinge' ? 2.5 : 4, span); for (const x of [-d, d]) { const near = island(side, x, q); if (near) P = k(P.intersect(near)); } return P; }; // only count on what is solid on both sides
  if (c.kind === 'screw' && parts.length > 1) { R.why = 'loops'; return R; }
  const secs = parts.map((P, i) => secOf(P, i ? deepest(P, 16)?.q || q : q)).filter(P => !P.isEmpty()); if (!secs.length) secs.push(all);
      const S = all.bounds(), size = hypot(S.max[0] - S.min[0], S.max[1] - S.min[1]), f = c.kind === 'screw' ? null : curveOf(c, F), pieces = m => m.decompose().map(k).filter(s => abs(s.volume()) > 0.5).length;
      const attempt = dome => { let J = null, next = null, count = before; for (const pad of [0.6, size * 0.06 + 1, size * 0.15 + 2, size * 0.35 + 4]) { // a bulge just past the cut may need a wider one
        const grow = (a, b) => { let d = 0; for (let i = 0; i <= 6; i++) { const Q = island(side, a + (b - a) * i / 6, q); if (!Q) continue; const s = Q.bounds(), e = max(S.min[0] - s.min[0], s.max[0] - S.max[0], S.min[1] - s.min[1], s.max[1] - S.max[1]); if (e < size * 0.3) d = max(d, e); } return parts.length > 1 ? size * 0.1 : d; }; // how much wider the body gets near the cut; a limb does not count
        const I = { all, sec: secs[0], secs, parts, grow, pad: pad + (f && c.kind !== 'rings' ? grow(-f.most - 2, f.most + 2) : 0), dome, f, at: x => island(side, x, q), lift: S.min[1] - box0.min[2] }; if (c.kind === 'hinge') for (const sec of secs) { I.sec = sec; J = hinge(I, c, noz); if (J && !J.need) break; } else J = c.kind === 'rings' ? (parts.length > 1 ? ringsEach : rings)(I, c, noz, solid, F) : c.kind === 'pins' ? pins(I, c, noz, solid, F) : c.kind === 'screw' ? screw(I, c, noz, solid, F) : plain(I, c);
        if (!J || (J.need && !J.warn)) break; J.I = I;
        next = k(solid.subtract(k(J.off.transform(F.M)))); count = pieces(next); if (count > before && joint) { const l = next.decompose().map(k), at = p => l.findIndex(m => { const o = F.out(p), z = 0.05; return k(m.intersect(box(o[0] - z, o[0] + z, o[1] - z, o[1] + z, o[2] - z, o[2] + z))).volume() > 1e-5; }), a = at(J.a); if (a >= 0 && a === at(J.b)) count = before; } // something came off, but the two sides are still one piece
        if (count > before) break; }
        return { J, next, count, tried: joint && count > before ? tryOut(solid, J, F, J.I, c) : null }; };
      let got = null; for (const dome of c.kind === 'rings' && c.face === 'dome' && parts.length < 2 ? f ? [1.35, 1.7, 2.3, 0] : [1.04, 1.3, 2, 0] : [0]) { got = attempt(dome); if (!dome) { R.flat = c.face === 'dome' && c.kind === 'rings'; break; } if (!got.J || (got.J.need && !got.J.warn)) break; const t = got.tried; if (t && got.count === before + 1 && !t.broken && !t.fused && !t.loose.length && t.bend >= 12) break; } // the roundest dome that works, else flat. A painted line needs a shallower one: a dome that meets the skin edge-on would stretch every wiggle into a spike
      const { J, next, count, tried } = got;
      if (!J || (J.need && !J.warn)) { R.why = 'small'; R.need = J && J.need; R.have = [S.max[0] - S.min[0], S.max[1] - S.min[1]]; return R; }
      if (count <= before) { R.why = 'joined'; return R; }
      if (joint) { Object.assign(R, tried); if (R.broken || R.fused) { R.why = 'broken'; return R; } }
      R.ok = true; R.warn = J.warn; R.dims = J.dims; if (joint) { R.pivot = F.out(J.pivot); R.a = F.out(J.a); R.b = F.out(J.b); R.reach = J.reach; R.lift = S.min[1] - box0.min[2]; } else if (f) { const m = deepest(all, 18, J.spotsAt || []), x = f(...m.q); R.pivot = F.out([x, ...m.q]); R.a = F.out([x + 0.1, ...m.q]); R.b = F.out([x - 0.1, ...m.q]); } else { const m = deepest(all, 14); const e = 0.03; R.pivot = F.out([0, ...m.q]); R.a = F.out([e, ...m.q]); R.b = F.out([-e, ...m.q]); if (J.loose) { R.a = R.b = null; const spot = solidSpot(next, F, all); if (spot) { R.a = spot[0]; R.b = spot[1]; } } }
      let made = next; if (J.stud) { made = k(next.add(k(J.stud.transform(F.M)))); const wide = 1e4, flat = k(made.transform(inverse(F))), all2 = flat.decompose().map(k), holds = q => all2.find(m => k(m.intersect(box(q[0] - 0.02, q[0] + 0.02, q[1] - 0.02, q[1] + 0.02, q[2] - 0.02, q[2] + 0.02))).volume() > 1e-6), inv = p => { const l = F.in(p); return [l[1], l[2], l[0]]; }, A = R.a && holds(inv(R.a)), Bp = R.b && holds(inv(R.b)); // turn it out a full turn: does anything else get in the way?
        const m = middle(all).q; if (A && Bp && A !== Bp) for (let i = 1; i <= 8 && !R.bump; i++) { const t = k(k(k(A.translate([-m[0], -m[1], 0])).rotate([0, 0, 45 * i])).translate([m[0], m[1], J.dims.pitch * i / 8])); if (k(t.intersect(Bp)).volume() > 1) R.bump = true; } }
      for (const b of J.bares || (J.bare ? [J.bare] : [])) step.bare.push([F, ...b]); R.through = parts.length; if (joint && count > before + 1) R.scraps = count - before - 1; R.axis = F.x; R.gap = c.gap; R.asked = c.bend; if (J.loose) step.loose.push(...J.loose); step.comps = [...rest, ...partsOf(made)]; return R;
}
async function apply(P, T, cuts, noz0) {
  await ready();
  const res = { report: [], joint: null }; let done;
  if (!memo || memo.P !== P || memo.T !== T) forget(); // finished cuts are remembered, so adding one does not repeat the others
  scope(() => {
    if (!memo) { const got = take(P, T); memo = { P, T, ids: got.ids, repaired: got.repaired, box: got.m.boundingBox(), start: keep(partsOf(got.m)), steps: [] }; }
    const { ids, box: box0 } = memo, loose = [], bare = []; res.repaired = memo.repaired; let comps = memo.start;
    cuts.forEach((c, n) => {
      const noz = c.noz || noz0 || 0.4, key = JSON.stringify([c, noz]), old = memo.steps[n]; if (!old || old.key !== key) { memo.steps.length = n; const step = { key, loose: [], bare: [], comps }; step.R = isThread(c) ? oneThread({ ...c, gap: c.gap || threadGap(noz) }, noz, comps, step) : oneCut({ ...c, gap: c.gap || autoGap(noz) }, noz, comps, box0, step); keep(step.comps); memo.steps.push(step); }
      const step = memo.steps[n]; res.report.push({ ...step.R }); loose.push(...step.loose); bare.push(...step.bare); comps = step.comps;
    });
    memo.steps.length = cuts.length; tidy();
    for (let i = 0; i < res.report.length; i++) for (let j = 0; j < i; j++) { const a = res.report[i], b = res.report[j]; if (a.ok && b.ok && a.reach && b.reach && hypot(a.pivot[0] - b.pivot[0], a.pivot[1] - b.pivot[1]) < (a.reach + b.reach) * 0.55) a.close = b.close = true; }
    const all = comps.length === 1 ? comps[0].decompose().map(k) : comps, neg = all.filter(b => b.volume() < 0), bodies = all.filter(b => b.volume() > 0.3); // crumbs are swept away
    let pins = 0, x = box0.max[0] + 6; for (const l of loose) { if (l.make) { const q = l.make(); bodies.push(k(q.m.translate([x + q.r, (box0.min[1] + box0.max[1]) / 2, box0.min[2]]))); pins++; x += q.r * 2 + 3; continue; } bodies.push(k(k(W.Manifold.revolve([[[0, 0], [l.r - 0.3, 0], [l.r, 0.3], [l.r, l.l - 0.3], [l.r - 0.3, l.l], [0, l.l]]], 40)).translate([x + l.r, (box0.min[1] + box0.max[1]) / 2, box0.min[2]]))); pins++; x += l.r * 2 + 3; }
    done = collect(bodies, neg, ids, T.length / 3); done.pins = pins;
    for (let t = 0; t < done.src.length; t++) if (done.src[t] >= 0) { const m = [0, 1, 2].map(i => (done.P[done.T[t * 3] * 3 + i] + done.P[done.T[t * 3 + 1] * 3 + i] + done.P[done.T[t * 3 + 2] * 3 + i]) / 3); for (const [F, X, y, z, V, x0] of bare) { const q = F.in(m); if (abs(q[0] - x0) < X && abs(q[1] - y) < V && abs(q[2] - z) < V) { done.src[t] = -1; break; } } } // a flat spot where a ring meets the skin of the model is not skin: no texture there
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
  return { P, T, body, src, bodies: bodies.length };
}
function where(P, T, body) { // which body holds a point: count the surfaces straight above it
  return q => { const n = new Map(), x = q[0] + 1.37e-5, y = q[1] + 2.11e-5; for (let t = 0; t < T.length; t += 3) { const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3, ax = P[a] - x, ay = P[a + 1] - y, bx = P[b] - x, by = P[b + 1] - y, cx = P[c] - x, cy = P[c + 1] - y, u = bx * cy - by * cx, v = cx * ay - cy * ax, w = ax * by - ay * bx; if (!((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue; const s = u + v + w; if (!s) continue; if ((u * P[a + 2] + v * P[b + 2] + w * P[c + 2]) / s > q[2]) n.set(body[t / 3], (n.get(body[t / 3]) || 0) + (s > 0 ? 1 : -1)); }
    for (const [b, c] of n) if (c > 0) return b; return -1; };
}
root.Joints = { ready, apply, forget, heal, autoGap, threadGap, pitchFor, NAMES, lib: () => W, parts: { bolt: (d, p, l) => scope(() => boltFor(d, p, l)().m), nut: (d, p, g) => scope(() => nutFor(d, p, g)().m) } };
})(typeof self !== 'undefined' ? self : globalThis);
