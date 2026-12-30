// Geometry engine: turns a mesh plus texture settings into a new, still-watertight mesh.
// Plain script: runs in the worker, and in Node for tests. Units are millimetres, Z is up.
(function (root) {
'use strict';
const { sqrt, abs, min, max, floor, ceil, hypot, cos, sin, atan2, PI, round } = Math;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const DEG = PI / 180;

/* ---------- welding ---------- */
function hashVerts(S) { // exact match on 32-bit coordinates
  const n = S.length / 3; let cap = 1024; while (cap < n) cap *= 2;
  const tab = new Int32Array(cap).fill(-1), F = new Float32Array(3), U = new Uint32Array(F.buffer);
  let P = new Float64Array(max(1024, n)), nv = 0; const idx = new Uint32Array(n);
  const key = new Uint32Array(n * 3);
  for (let i = 0; i < n; i++) {
    F[0] = S[i * 3] + 0; F[1] = S[i * 3 + 1] + 0; F[2] = S[i * 3 + 2] + 0;
    if (F[0] === 0) F[0] = 0; if (F[1] === 0) F[1] = 0; if (F[2] === 0) F[2] = 0; // -0 and 0 match
    let h = (Math.imul(U[0], 73856093) ^ Math.imul(U[1], 19349663) ^ Math.imul(U[2], 83492791)) >>> 0;
    h = (h ^ (h >>> 15)) & (cap - 1);
    for (;;) {
      const v = tab[h];
      if (v < 0) {
        if (nv * 3 + 3 > P.length) { const q = new Float64Array(P.length * 2); q.set(P); P = q; }
        tab[h] = nv; key[nv * 3] = U[0]; key[nv * 3 + 1] = U[1]; key[nv * 3 + 2] = U[2];
        P[nv * 3] = S[i * 3]; P[nv * 3 + 1] = S[i * 3 + 1]; P[nv * 3 + 2] = S[i * 3 + 2]; idx[i] = nv++; break;
      }
      if (key[v * 3] === U[0] && key[v * 3 + 1] === U[1] && key[v * 3 + 2] === U[2]) { idx[i] = v; break; }
      h = (h + 1) & (cap - 1);
    }
  }
  return { P: P.slice(0, nv * 3), idx };
}
const dropFlat = T => { let o = 0; for (let i = 0; i < T.length; i += 3) { const a = T[i], b = T[i + 1], c = T[i + 2]; if (a !== b && b !== c && a !== c) { T[o++] = a; T[o++] = b; T[o++] = c; } } return T.slice(0, o); };

function compact(P, T) {
  const map = new Int32Array(P.length / 3).fill(-1), Q = []; let n = 0; const R = new Uint32Array(T.length);
  for (let i = 0; i < T.length; i++) { const v = T[i]; if (map[v] < 0) { map[v] = n++; Q.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); } R[i] = map[v]; }
  return { P: Float64Array.from(Q), T: R };
}

function weld(soup) {
  let { P, idx } = hashVerts(soup), T = dropFlat(idx);
  let E = edges(T, P.length / 3), open = 0;
  for (let e = 0; e < E.n; e++) if (E.count[e] === 1) open++;
  if (open) { // snap nearly touching loose corners together
    const box = bounds(P), tol = max(1e-5, box.diag * 2e-6), loose = new Uint8Array(P.length / 3), grid = new Map(), to = new Int32Array(P.length / 3);
    for (let i = 0; i < to.length; i++) to[i] = i;
    for (let e = 0; e < E.n; e++) if (E.count[e] === 1) loose[E.a[e]] = loose[E.b[e]] = 1;
    const c = tol * 2;
    for (let v = 0; v < loose.length; v++) if (loose[v]) {
      const x = floor(P[v * 3] / c), y = floor(P[v * 3 + 1] / c), z = floor(P[v * 3 + 2] / c); let hit = -1;
      for (let i = -1; i < 2 && hit < 0; i++) for (let j = -1; j < 2 && hit < 0; j++) for (let k = -1; k < 2 && hit < 0; k++)
        for (const w of grid.get((x + i) + ',' + (y + j) + ',' + (z + k)) || []) if (hypot(P[v * 3] - P[w * 3], P[v * 3 + 1] - P[w * 3 + 1], P[v * 3 + 2] - P[w * 3 + 2]) <= tol) { hit = w; break; }
      if (hit >= 0) to[v] = hit; else { const key = x + ',' + y + ',' + z; grid.has(key) ? grid.get(key).push(v) : grid.set(key, [v]); }
    }
    for (let i = 0; i < T.length; i++) T[i] = to[T[i]];
    T = dropFlat(T);
  }
  return compact(P, T);
}

function bounds(P) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { const x = P[i + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  const size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  return { lo, hi, size, diag: hypot(...size) };
}
function volume(P, T) {
  let v = 0;
  for (let i = 0; i < T.length; i += 3) { const a = T[i] * 3, b = T[i + 1] * 3, c = T[i + 2] * 3;
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]); }
  return v / 6;
}

/* ---------- edge table ----------
   te[3t+k] is the edge from corner k to corner k+1 of triangle t. */
let hashBuf = new Int32Array(0);
function edges(T, nv, nt = T.length / 3) {
  let cap = 1024; while (cap < nt * 2.4) cap *= 2;
  if (hashBuf.length !== cap) hashBuf = new Int32Array(cap);
  const tab = hashBuf.fill(-1), M = nt * 3, te = new Int32Array(M);
  const guess = floor(nt * 1.6) + 16;
  let a = new Uint32Array(guess), b = new Uint32Array(guess), t0 = new Int32Array(guess), t1 = new Int32Array(guess).fill(-1), count = new Uint8Array(guess), n = 0;
  for (let i = 0; i < M; i++) {
    const t = (i / 3) | 0, k = i - t * 3; let u = T[i], v = T[k === 2 ? i - 2 : i + 1]; if (u > v) { const s = u; u = v; v = s; }
    let h = Math.imul(u, 0x9e3779b1) ^ Math.imul(v, 0x85ebca6b); h = (h ^ (h >>> 16)) & (cap - 1);
    for (;;) {
      const e = tab[h];
      if (e < 0) {
        if (n === a.length) { const g = (x, f) => { const y = new x.constructor(M); if (f) y.fill(-1); y.set(x); return y; }; a = g(a); b = g(b); t0 = g(t0); t1 = g(t1, 1); count = g(count); }
        tab[h] = n; a[n] = u; b[n] = v; t0[n] = t; count[n] = 1; te[i] = n++; break;
      }
      if (a[e] === u && b[e] === v) { if (count[e] === 1) t1[e] = t; if (count[e] < 255) count[e]++; te[i] = e; break; }
      h = (h + 1) & (cap - 1);
    }
  }
  return { te, a, b, t0, t1, count, n };
}

/* ---------- small symmetric eigen solver ---------- */
function eigen3(xx, xy, xz, yy, yz, zz) { // -> [[value, vector], ...] smallest first
  const A = [[xx, xy, xz], [xy, yy, yz], [xz, yz, zz]], V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 24; it++) {
    let p = 0, q = 1; if (abs(A[0][2]) > abs(A[p][q])) { p = 0; q = 2; } if (abs(A[1][2]) > abs(A[p][q])) { p = 1; q = 2; }
    if (abs(A[p][q]) < 1e-14) break;
    const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = (th >= 0 ? 1 : -1) / (abs(th) + sqrt(th * th + 1)), c = 1 / sqrt(t * t + 1), s = t * c;
    for (let k = 0; k < 3; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = A[p][k], y = A[q][k]; A[p][k] = c * x - s * y; A[q][k] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
  }
  return [0, 1, 2].map(i => [A[i][i], [V[0][i], V[1][i], V[2][i]]]).sort((x, y) => x[0] - y[0]);
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = a => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const upright = a => { const k = abs(a[2]) > 1e-3 ? 2 : abs(a[1]) > abs(a[0]) ? 1 : 0; return a[k] < 0 ? [-a[0], -a[1], -a[2]] : a; };
const frame = n => { // u to the right, v up, seen from outside
  let v = abs(n[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1]; v = unit([v[0] - n[0] * dot(v, n), v[1] - n[1] * dot(v, n), v[2] - n[2] * dot(v, n)]);
  return { u: cross(v, n), v };
};

/* ---------- model: adjacency, face normals, smooth faces ---------- */
function makeModel(P, T) {
  const nt = T.length / 3, nv = P.length / 3, E = edges(T, nv), N = new Float32Array(nt * 3), A = new Float64Array(nt), notes = [];
  let open = 0, tangled = 0;
  for (let e = 0; e < E.n; e++) { if (E.count[e] === 1) open++; else if (E.count[e] > 2) tangled++; }
  if (unify(T, E, nt)) return Object.assign(makeModel(P, T), { notes: ['turned'] });
  if (!open && volume(P, T) < 0) { for (let i = 0; i < T.length; i += 3) { const s = T[i + 1]; T[i + 1] = T[i + 2]; T[i + 2] = s; } notes.push('flipped'); return Object.assign(makeModel(P, T), { notes }); }
  const thin = [];
  for (let t = 0; t < nt; t++) {
    const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], wx = P[c] - P[b], wy = P[c + 1] - P[b + 1], wz = P[c + 2] - P[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = hypot(x, y, z), L = max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, wx * wx + wy * wy + wz * wz);
    A[t] = l / 2;
    if (l < 1e-5 * L) { A[t] = 0; thin.push(t); } else { N[t * 3] = x / l; N[t * 3 + 1] = y / l; N[t * 3 + 2] = z / l; }
  }
  for (let pass = 0; pass < 4 && thin.length; pass++) for (const t of thin) if (!N[t * 3] && !N[t * 3 + 1] && !N[t * 3 + 2]) { // needle triangles borrow a neighbour's direction
    let bl = -1;
    for (let k = 0; k < 3; k++) { const e = E.te[t * 3 + k], o = E.t0[e] === t ? E.t1[e] : E.t0[e]; if (o < 0 || (!N[o * 3] && !N[o * 3 + 1] && !N[o * 3 + 2])) continue;
      const p = E.a[e] * 3, q = E.b[e] * 3, l = hypot(P[p] - P[q], P[p + 1] - P[q + 1], P[p + 2] - P[q + 2]); if (l > bl) { bl = l; N[t * 3] = N[o * 3]; N[t * 3 + 1] = N[o * 3 + 1]; N[t * 3 + 2] = N[o * 3 + 2]; } }
  }
  return { P, T, nt, nv, E, N, A, open, tangled, notes, box: bounds(P), volume: volume(P, T) };
}

function unify(T, E, nt) { // makes neighbouring triangles agree on which side is out; true if anything changed
  const seen = new Int8Array(nt), fwd = (t, e) => { for (let k = 0; k < 3; k++) if (E.te[t * 3 + k] === e) return T[t * 3 + k] === E.a[e]; };
  let bad = false; for (let e = 0; e < E.n && !bad; e++) if (E.count[e] === 2 && E.t0[e] !== E.t1[e] && fwd(E.t0[e], e) === fwd(E.t1[e], e)) bad = true;
  if (!bad) return false;
  let changed = false;
  for (let s = 0; s < nt; s++) if (!seen[s]) { const q = [s]; seen[s] = 1; let up = 0;
    for (let i = 0; i < q.length; i++) { const t = q[i]; up += seen[t]; for (let k = 0; k < 3; k++) { const e = E.te[t * 3 + k]; if (E.count[e] !== 2) continue; const o = E.t0[e] === t ? E.t1[e] : E.t0[e]; if (seen[o]) continue; seen[o] = fwd(t, e) === fwd(o, e) ? -seen[t] : seen[t]; q.push(o); } }
    const flip = up >= 0 ? -1 : 1; for (const t of q) if (seen[t] === flip) { const x = T[t * 3 + 1]; T[t * 3 + 1] = T[t * 3 + 2]; T[t * 3 + 2] = x; changed = true; } }
  return changed;
}

function segment(m, angle) { // groups triangles into smooth faces, then works out how a pattern should wrap each one
  const { T, P, E, N, A, nt } = m, C = cos(angle * DEG), region = new Int32Array(nt).fill(-1), order = new Int32Array(nt), start = []; let nr = 0, w = 0;
  for (let s = 0; s < nt; s++) if (region[s] < 0) {
    start.push(w); let r = w; region[s] = nr; order[w++] = s;
    while (r < w) { const t = order[r++]; for (let k = 0; k < 3; k++) { const e = E.te[t * 3 + k]; if (E.count[e] !== 2) continue; const o = E.t0[e] === t ? E.t1[e] : E.t0[e];
      if (region[o] < 0 && N[t * 3] * N[o * 3] + N[t * 3 + 1] * N[o * 3 + 1] + N[t * 3 + 2] * N[o * 3 + 2] >= C) { region[o] = nr; order[w++] = o; } } }
    nr++;
  }
  start.push(w);
  Object.assign(m, { region, nr, order, start, angle, regions: [] });
  for (let r = 0; r < nr; r++) m.regions.push(fit(m, r));
  // a few stray facets inside a sculpted surface are part of the sculpture, not flat faces of their own
  const all = A.reduce((a, b) => a + b, 0), near = new Float64Array(nr * 2);
  for (let e = 0; e < E.n; e++) { if (E.count[e] !== 2) continue; const a = region[E.t0[e]], b = region[E.t1[e]]; if (a === b) continue; const p = E.a[e] * 3, q = E.b[e] * 3, l = hypot(P[p] - P[q], P[p + 1] - P[q + 1], P[p + 2] - P[q + 2]);
    near[a * 2] += l; near[b * 2] += l; if (m.regions[b].kind === 'free') near[a * 2 + 1] += l; if (m.regions[a].kind === 'free') near[b * 2 + 1] += l; }
  for (let r = 0; r < nr; r++) if (m.regions[r].kind !== 'free' && start[r + 1] - start[r] <= 40 && m.regions[r].area < all * 0.003 && near[r * 2 + 1] > near[r * 2] * 0.6) m.regions[r].kind = 'free';
  cornerNormals(m);
  return m;
}

const cen = (m, t, o) => { const { P, T } = m; for (let k = 0; k < 3; k++) o[k] = (P[T[t * 3] * 3 + k] + P[T[t * 3 + 1] * 3 + k] + P[T[t * 3 + 2] * 3 + k]) / 3; return o; };

function fit(m, r) {
  const { P, T, E, N, A, order, start, region } = m, a = start[r], b = start[r + 1];
  let S = 0, sx = 0, sy = 0, sz = 0, xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0; const c = [0, 0, 0], g = [0, 0, 0];
  for (let i = a; i < b; i++) { const t = order[i], w = A[t], x = N[t * 3], y = N[t * 3 + 1], z = N[t * 3 + 2]; S += w; sx += w * x; sy += w * y; sz += w * z; xx += w * x * x; xy += w * x * y; xz += w * x * z; yy += w * y * y; yz += w * y * z; zz += w * z * z; cen(m, t, g); c[0] += w * g[0]; c[1] += w * g[1]; c[2] += w * g[2]; }
  const R = { kind: 'free', area: S, count: b - a, n: unit([sx, sy, sz]) };
  if (!(S > 0)) { R.kind = 'plane'; Object.assign(R, frame(R.n)); return R; }
  R.c = c.map(q => q / S);
  if (hypot(sx, sy, sz) / S > 0.9998) { R.kind = 'plane'; Object.assign(R, frame(R.n)); return R; }
  if (b - a < 4) return R;
  const eig = eigen3(xx / S, xy / S, xz / S, yy / S, yz / S, zz / S);
  if (eig[0][0] < 2.5e-4) { // every normal is square to one axis: a cylinder or any straight-sided extrusion
    const ax = upright(eig[0][1]); R.kind = 'extrude'; R.axis = ax; R.s = new Map(); // offset along the profile, per triangle
    let period = 0, ok = true; const q = [order[a]], off = R.s;
    const dir = t => unit(cross(ax, [N[t * 3], N[t * 3 + 1], N[t * 3 + 2]])), along = (t, v) => { const d = dir(t); return d[0] * P[v * 3] + d[1] * P[v * 3 + 1] + d[2] * P[v * 3 + 2]; };
    off.set(order[a], 0);
    for (let i = 0; i < q.length; i++) { const t = q[i]; for (let k = 0; k < 3; k++) { const e = E.te[t * 3 + k]; if (E.count[e] !== 2) continue; const o = E.t0[e] === t ? E.t1[e] : E.t0[e]; if (region[o] !== r) continue;
      const v = T[t * 3 + k], w = T[t * 3 + (k + 1) % 3], here = (along(t, v) + along(t, w)) / 2 + off.get(t), there = (along(o, v) + along(o, w)) / 2;
      if (!off.has(o)) { off.set(o, here - there); q.push(o); }
      else { const d = abs(here - there - off.get(o)); if (d > m.box.diag * 1e-3) { if (!period) period = d; else if (abs(d - period) > period * 0.01) ok = false; } } } }
    R.period = ok ? period : 0; R.closed = !!R.period;
    return R;
  }
  // a turned shape: no normal has a sideways component around the axis
  let best = null; const tries = [[0, 0, 1], [1, 0, 0], [0, 1, 0], ...eig.map(e => e[1])];
  for (const ax of tries) { let bad = 0, flat = 0, mr = 0; const st = max(1, floor((b - a) / 4000)); let W = 0;
    for (let i = a; i < b; i += st) { const t = order[i], w = A[t]; if (!w) continue; cen(m, t, g); const d = [g[0] - R.c[0], g[1] - R.c[1], g[2] - R.c[2]], h = dot(d, ax), rad = [d[0] - h * ax[0], d[1] - h * ax[1], d[2] - h * ax[2]], l = hypot(...rad), n = [N[t * 3], N[t * 3 + 1], N[t * 3 + 2]]; const tan = l > 1e-9 ? dot(cross(ax, rad), n) / l : 0; bad += w * tan * tan; if (abs(dot(n, ax)) > 0.92) flat += w; mr += w * l; W += w; }
    bad = sqrt(bad / W); if (bad < 0.045 && flat / W < 0.04 && (!best || bad < best.bad)) best = { bad, ax, r: mr / W }; }
  if (best) {
    const ax = upright(best.ax), f = unit(abs(ax[2]) > 0.9 ? cross([0, 1, 0], ax) : cross([0, 0, 1], ax));
    Object.assign(R, { kind: 'turned', axis: ax, e1: f, e2: cross(ax, f), radius: best.r, period: 2 * PI * best.r, closed: true });
    let lo = Infinity, hi = -Infinity; const H = v => (P[v * 3] - R.c[0]) * ax[0] + (P[v * 3 + 1] - R.c[1]) * ax[1] + (P[v * 3 + 2] - R.c[2]) * ax[2];
    for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) { const h = H(T[order[i] * 3 + k]); if (h < lo) lo = h; if (h > hi) hi = h; }
    const B = 64, sl = new Float64Array(B), sw = new Float64Array(B);
    for (let i = a; i < b; i++) { const t = order[i], c2 = N[t * 3] * ax[0] + N[t * 3 + 1] * ax[1] + N[t * 3 + 2] * ax[2], q = 1 / sqrt(max(0.12, 1 - c2 * c2)); let h0 = Infinity, h1 = -Infinity; for (let k = 0; k < 3; k++) { const h = H(T[t * 3 + k]); h0 = min(h0, h); h1 = max(h1, h); }
      for (let j = clamp(floor((h0 - lo) / (hi - lo) * B), 0, B - 1), j1 = clamp(floor((h1 - lo) / (hi - lo) * B), 0, B - 1); j <= j1; j++) { sl[j] += q * A[t]; sw[j] += A[t]; } }
    const tab = new Float64Array(B + 1); let last = 1; for (let j = 0; j < B; j++) { if (sw[j]) last = sl[j] / sw[j]; tab[j + 1] = tab[j] + last * (hi - lo) / B; }
    R.lo = lo; R.hi = hi; R.tab = tab;
  }
  return R;
}

function cornerNormals(m) { // one normal per vertex per smooth face
  const { P, T, nt, nv, N, region } = m, head = new Int32Array(nv).fill(-1), next = [], reg = [], CN = [], cn = new Uint32Array(nt * 3);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const v = T[t * 3 + k], a = v * 3, b = T[t * 3 + (k + 1) % 3] * 3, c = T[t * 3 + (k + 2) % 3] * 3, r = region[t];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const ang = atan2(hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx), ux * vx + uy * vy + uz * vz);
    let s = head[v]; while (s >= 0 && reg[s] !== r) s = next[s];
    if (s < 0) { s = reg.length; reg.push(r); next.push(head[v]); head[v] = s; CN.push(0, 0, 0); }
    CN[s * 3] += ang * N[t * 3]; CN[s * 3 + 1] += ang * N[t * 3 + 1]; CN[s * 3 + 2] += ang * N[t * 3 + 2]; cn[t * 3 + k] = s;
  }
  const out = new Float32Array(CN.length);
  for (let i = 0; i < out.length; i += 3) { const l = hypot(CN[i], CN[i + 1], CN[i + 2]) || 1; out[i] = CN[i] / l; out[i + 1] = CN[i + 1] / l; out[i + 2] = CN[i + 2] / l; }
  m.CN = out; m.cn = cn;
}

/* ---------- spatial grid for spheres and segments ---------- */
function makeGrid(box, cell, items, reach) { // items: (i) -> [x0,y0,z0,x1,y1,z1] or null
  const pad = reach + cell, lo = box.lo.map(x => x - pad); let c = cell, d;
  do { d = box.size.map(s => max(1, ceil((s + 2 * pad) / c))); if (d[0] * d[1] * d[2] <= 1.5e6) break; c *= 1.3; } while (true);
  const n = d[0] * d[1] * d[2], count = new Uint32Array(n + 1), rng = [];
  for (let i = 0; i < items.length; i++) { const b = items[i], q = new Int32Array(6); for (let k = 0; k < 3; k++) { q[k] = clamp(floor((b[k] - reach - lo[k]) / c), 0, d[k] - 1); q[k + 3] = clamp(floor((b[k + 3] + reach - lo[k]) / c), 0, d[k] - 1); } rng.push(q); }
  const each = (i, f) => { const q = rng[i]; for (let z = q[2]; z <= q[5]; z++) for (let y = q[1]; y <= q[4]; y++) for (let x = q[0]; x <= q[3]; x++) f(x + d[0] * (y + d[1] * z)); };
  for (let i = 0; i < items.length; i++) each(i, k => count[k + 1]++);
  for (let i = 0; i < n; i++) count[i + 1] += count[i];
  const list = new Uint32Array(count[n]), at = count.slice(0, n);
  for (let i = 0; i < items.length; i++) each(i, k => { list[at[k]++] = i; });
  return { count, list, c, lo, d, cellOf(x, y, z) { const i = floor((x - lo[0]) / c), j = floor((y - lo[1]) / c), k = floor((z - lo[2]) / c); return i < 0 || j < 0 || k < 0 || i >= d[0] || j >= d[1] || k >= d[2] ? -1 : i + d[0] * (j + d[1] * k); } };
}

/* ---------- texture field ----------
   Gives the push distance at any point of the surface.
   job = { zones: [zone], sel: Uint8Array (zone number per triangle, 0 = none), strokes: [{z, x, y, z3, r, n}] }
   zone = { id, map: {w, h, data, aspect}, once, size (width of one tile, mm), depth, mode: 'raise'|'cut'|'both',
            angle, dx, dy, wrap: 'auto'|'box'|'flat'|'around', axis: 'x'|'y'|'z'|'auto', border, edges (bool), undersides (bool), feat (mm), stamp: {p, n} } */
function pyramid(map) {
  const L = [map];
  while (min(L[L.length - 1].w, L[L.length - 1].h) >= 16 && L.length < 7) { const s = L[L.length - 1], w = s.w >> 1, h = s.h >> 1, d = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = (s.data[2 * y * s.w + 2 * x] + s.data[2 * y * s.w + 2 * x + 1] + s.data[(2 * y + 1) * s.w + 2 * x] + s.data[(2 * y + 1) * s.w + 2 * x + 1]) / 4;
    L.push({ w, h, data: d }); }
  return L;
}

function field(m, job, target) {
  const { P, T, N, CN, cn, region, regions, E } = m, zones = [null, ...job.zones], sel = job.sel, strokes = job.strokes || [];
  const Z = zones.map((z, i) => {
    if (!z) return null;
    const L = z.pyr || (z.pyr = pyramid(z.map)), texel = z.size / z.map.w, lv = clamp(floor(Math.log2(target / texel / 1.5)), 0, L.length - 1), M = L[lv];
    const o = { ...z, M, tw: z.size, th: z.size * z.map.aspect, ca: cos(z.angle * DEG), sa: sin(z.angle * DEG), mats: new Map(), box: null, i };
    if (z.once && z.stamp) { o.plane = { n: z.stamp.n, c: z.stamp.p, ...frame(z.stamp.n) }; }
    else if (z.wrap === 'flat' || z.wrap === 'around') { // measure the chosen faces once
      const s = [0, 0, 0], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; let any = false;
      for (let t = 0; t < m.nt; t++) if (sel[t] === i) { any = true; for (let k = 0; k < 3; k++) { s[k] += N[t * 3 + k] * m.A[t]; for (let q = 0; q < 3; q++) { const x = P[T[t * 3 + q] * 3 + k]; lo[k] = min(lo[k], x); hi[k] = max(hi[k], x); } } }
      const c = any ? [0, 1, 2].map(k => (lo[k] + hi[k]) / 2) : [0, 1, 2].map(k => (m.box.lo[k] + m.box.hi[k]) / 2), pick = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[z.axis];
      if (z.wrap === 'flat') { const n = pick || (hypot(...s) > 1e-6 ? unit(s) : [0, 0, 1]); o.plane = { n, c, ...frame(n) }; }
      else { const ax = pick || [0, 0, 1], f = unit(abs(ax[2]) > 0.9 ? cross([0, 1, 0], ax) : cross([0, 0, 1], ax)), sz = [0, 1, 2].filter(k => !ax[k]).map(k => any ? hi[k] - lo[k] : m.box.size[k]);
        const rad = max(0.1, (sz[0] + sz[1]) / 4); o.cyl = { ax, e1: f, e2: cross(ax, f), c, r: rad, period: 2 * PI * rad }; }
    }
    return o;
  });

  function mat(z, key, period) { // surface mm -> tile coordinates, nudged so a closed loop meets itself
    let q = z.mats.get(key);
    if (!q) { const a = z.ca / z.tw, b = z.sa / z.tw, c = -z.sa / z.th, d = z.ca / z.th; let a2 = a, c2 = c;
      if (period) { let i = round(a * period), j = round(c * period); if (!i && !j) abs(a * period) >= abs(c * period) ? i = 1 : j = 1; a2 = i / period; c2 = j / period; }
      q = [a2, b, c2, d]; z.mats.set(key, q); }
    return q;
  }
  function tex(z, q, u, v) {
    const M = z.M, d = M.data, w = M.w, h = M.h; let x, y;
    u -= z.dx; v -= z.dy; x = q[0] * u + q[1] * v; y = q[2] * u + q[3] * v;
    if (z.once) { x += 0.5; y += 0.5; if (x <= 0 || y <= 0 || x >= 1 || y >= 1) return 0; }
    x = x * w - 0.5; y = y * h - 0.5;
    let i = floor(x), j = floor(y); const a = x - i, b = y - j; i %= w; if (i < 0) i += w; j %= h; if (j < 0) j += h; const i1 = i + 1 === w ? 0 : i + 1, j1 = j + 1 === h ? 0 : j + 1;
    if (z.once && (x < 0 || y < 0 || x > w - 1 || y > h - 1)) return 0;
    j *= w; const J = j1 * w;
    return (d[j + i] * (1 - a) + d[j + i1] * a) * (1 - b) + (d[J + i] * (1 - a) + d[J + i1] * a) * b;
  }
  function height(z, x, y, w, t, nx, ny, nz) {
    if (z.plane) { const p = z.plane, a = x - p.c[0], b = y - p.c[1], c = w - p.c[2]; return tex(z, mat(z, -1, 0), a * p.u[0] + b * p.u[1] + c * p.u[2], a * p.v[0] + b * p.v[1] + c * p.v[2]); }
    if (z.cyl) { const p = z.cyl, a = x - p.c[0], b = y - p.c[1], c = w - p.c[2]; return tex(z, mat(z, -2, p.period), atan2(a * p.e2[0] + b * p.e2[1] + c * p.e2[2], a * p.e1[0] + b * p.e1[1] + c * p.e1[2]) * p.r, a * p.ax[0] + b * p.ax[1] + c * p.ax[2]); }
    if (z.wrap === 'auto') {
      const r = region[t], R = regions[r];
      if (R.kind === 'plane') return tex(z, mat(z, -1, 0), x * R.u[0] + y * R.u[1] + w * R.u[2], x * R.v[0] + y * R.v[1] + w * R.v[2]);
      if (R.kind === 'extrude') { const ax = R.axis; let a = N[t * 3], b = N[t * 3 + 1], c = N[t * 3 + 2], dx = ax[1] * c - ax[2] * b, dy = ax[2] * a - ax[0] * c, dz = ax[0] * b - ax[1] * a; const l = sqrt(dx * dx + dy * dy + dz * dz) || 1;
        return tex(z, mat(z, r, R.period), (dx * x + dy * y + dz * w) / l + (R.s.get(t) || 0), x * ax[0] + y * ax[1] + w * ax[2]); }
      if (R.kind === 'turned') { const a = x - R.c[0], b = y - R.c[1], c = w - R.c[2], ax = R.axis, h = a * ax[0] + b * ax[1] + c * ax[2], f = clamp((h - R.lo) / (R.hi - R.lo) * 64, 0, 63.9999), i = f | 0;
        return tex(z, mat(z, r, R.period), atan2(a * R.e2[0] + b * R.e2[1] + c * R.e2[2], a * R.e1[0] + b * R.e1[1] + c * R.e1[2]) * R.radius, R.tab[i] + (R.tab[i + 1] - R.tab[i]) * (f - i)); }
    }
    // blend three straight-on projections
    let a = nx * nx, b = ny * ny, c = nz * nz; a *= a * a; b *= b * b; c *= c * c; const s = a + b + c || 1; a /= s; b /= s; c /= s;
    const q = mat(z, -1, 0); let r = 0;
    if (a > 0.004) r += a * tex(z, q, nx > 0 ? y : -y, w); if (b > 0.004) r += b * tex(z, q, ny > 0 ? -x : x, w); if (c > 0.004) r += c * tex(z, q, nz > 0 ? x : -x, y);
    return r;
  }

  // creases in a sculpted surface: the texture rolls over them, so directions are blended across
  const solid = k => k && !zones[k].flat && !zones[k].once, SOFT = cos(70 * DEG), roll = max(0.6, ...job.zones.filter(z => !z.flat).map(z => z.depth * 4));
  const softAt = e => { const a = E.t0[e], b = E.t1[e]; return b >= 0 && E.count[e] === 2 && region[a] !== region[b] && regions[region[a]].kind === 'free' && regions[region[b]].kind === 'free' && N[a * 3] * N[b * 3] + N[a * 3 + 1] * N[b * 3 + 1] + N[a * 3 + 2] * N[b * 3 + 2] > SOFT; };
  const soft = []; for (let e = 0; e < E.n; e++) if ((sel[E.t0[e]] || (E.t1[e] >= 0 && sel[E.t1[e]]) || strokes.length) && softAt(e)) soft.push(e);
  let CG = null, cs = null;
  if (soft.length) {
    const at = new Map(), corner = (t, v) => cn[t * 3 + (T[t * 3] === v ? 0 : T[t * 3 + 1] === v ? 1 : 2)];
    for (const e of soft) for (const v of [E.a[e], E.b[e]]) { let q = at.get(v); if (!q) at.set(v, q = new Set()); q.add(corner(E.t0[e], v)); q.add(corner(E.t1[e], v)); }
    const dir = new Map(); for (const [v, q] of at) { const n = [0, 0, 0]; for (const c of q) for (let k = 0; k < 3; k++) n[k] += CN[c * 3 + k]; dir.set(v, unit(n)); }
    cs = new Float64Array(soft.length * 14); const it = [];
    soft.forEach((e, i) => { const a = E.a[e], b = E.b[e], o = i * 14, n = dir.get(a), q = dir.get(b); let l = 0; for (let k = 0; k < 3; k++) { cs[o + k] = P[a * 3 + k]; cs[o + 3 + k] = P[b * 3 + k] - P[a * 3 + k]; cs[o + 6 + k] = n[k]; cs[o + 9 + k] = q[k] - n[k]; l += cs[o + 3 + k] ** 2; } cs[o + 12] = region[E.t0[e]]; cs[o + 13] = region[E.t1[e]];
      it.push([0, 1, 2].map(k => min(P[a * 3 + k], P[b * 3 + k])).concat([0, 1, 2].map(k => max(P[a * 3 + k], P[b * 3 + k])))); });
    CG = makeGrid(m.box, max(roll, m.box.diag / 90), it, roll);
  }
  function rollOver(x, y, z, t) { // bends n3 toward the shared direction near a crease
    const c = CG.cellOf(x, y, z), r = region[t]; if (c < 0) return; const e2 = (roll * 0.01) ** 2, own = 9 / roll; let X = n3[0] * own, Y = n3[1] * own, W = n3[2] * own, any = false;
    for (let i = CG.count[c], n = CG.count[c + 1]; i < n; i++) { const o = CG.list[i] * 14; if (cs[o + 12] !== r && cs[o + 13] !== r) continue;
      const bx = cs[o + 3], by = cs[o + 4], bz = cs[o + 5], px = x - cs[o], py = y - cs[o + 1], pz = z - cs[o + 2], l2 = bx * bx + by * by + bz * bz; let f = l2 ? (px * bx + py * by + pz * bz) / l2 : 0; f = f < 0 ? 0 : f > 1 ? 1 : f;
      const d2 = (px - f * bx) ** 2 + (py - f * by) ** 2 + (pz - f * bz) ** 2; if (d2 >= roll * roll) continue; const g = 1 - sqrt(d2) / roll, w = min(sqrt(l2), roll) * g * g / (d2 + e2); any = true;
      X += w * (cs[o + 6] + f * cs[o + 9]); Y += w * (cs[o + 7] + f * cs[o + 10]); W += w * (cs[o + 8] + f * cs[o + 11]); }
    if (!any) return; const l = sqrt(X * X + Y * Y + W * W); if (l > 1e-9) { n3[0] = X / l; n3[1] = Y / l; n3[2] = W / l; }
  }

  // outlines the texture must fade out at: edges of the selection (0) and sharp corners (1)
  const reach = max(0.02, ...job.zones.map(z => max(z.border, z.depth * 1.15, z.join || 0))), seg = [], sk = [], sr = [], sc = [], sj = []; const sharp = cos(28 * DEG);
  for (let e = 0; e < E.n; e++) { const a = E.t0[e], b = E.t1[e]; let kind = -1;
    if (b < 0 || E.count[e] !== 2) { if (sel[a] || strokes.length) kind = 0; } else if (sel[a] !== sel[b]) kind = 0;
    if (kind && b >= 0 && region[a] !== region[b] && (sel[a] || sel[b] || strokes.length) && N[a * 3] * N[b * 3] + N[a * 3 + 1] * N[b * 3 + 1] + N[a * 3 + 2] * N[b * 3 + 2] < sharp) kind = 1;
    const easy = kind >= 0 && softAt(e); if (easy && kind) kind = -1; // rolled over instead
    // two textures side by side: they interlock (kind 3) instead of both fading out
    if (!kind && b >= 0 && E.count[e] === 2 && sel[a] !== sel[b] && solid(sel[a]) && solid(sel[b]) && zones[sel[a]].join > 0 && zones[sel[b]].join > 0 && (easy || region[a] === region[b] || N[a * 3] * N[b * 3] + N[a * 3 + 1] * N[b * 3 + 1] + N[a * 3 + 2] * N[b * 3 + 2] >= sharp)) kind = 3;
    const both = !kind && !easy && b >= 0 && region[a] !== region[b] && N[a * 3] * N[b * 3] + N[a * 3 + 1] * N[b * 3 + 1] + N[a * 3 + 2] * N[b * 3 + 2] < sharp;
    if (kind >= 0) { const p = E.a[e] * 3, q = E.b[e] * 3; seg.push(P[p], P[p + 1], P[p + 2], P[q], P[q + 1], P[q + 2]); sk.push(both ? 2 : kind); sj.push(a, b); sr.push(region[a], b >= 0 ? region[b] : region[a]);
      let bend = 0; if (kind === 1 || (both && strokes.length)) { let o = 0; for (let k = 0; k < 3; k++) { const v = T[b * 3 + k]; if (v !== E.a[e] && v !== E.b[e]) o = v * 3; } bend = (P[o] - P[p]) * N[a * 3] + (P[o + 1] - P[p + 1]) * N[a * 3 + 1] + (P[o + 2] - P[p + 2]) * N[a * 3 + 2] > 0 ? 1 : -1; }
      sc.push(bend); } } // bend: 1 = inside corner, -1 = outside corner
  const ns = sk.length; let G = null;
  if (ns) { const it = []; for (let i = 0; i < ns; i++) { const s = i * 6; it.push([min(seg[s], seg[s + 3]), min(seg[s + 1], seg[s + 4]), min(seg[s + 2], seg[s + 5]), max(seg[s], seg[s + 3]), max(seg[s + 1], seg[s + 4]), max(seg[s + 2], seg[s + 5])]); }
    G = makeGrid(m.box, max(reach, m.box.diag / 90), it, reach); }
  let dSel = 0, dSharp = 0, dIn = 0, dOut = 0;
  const near = new Float64Array(zones.length), nearT = new Int32Array(zones.length); // closest neighbouring texture of each kind, and a triangle of it
  function dist(x, y, z, r, k) {
    near.fill(1e9); dSel = dSharp = dIn = dOut = 1e9; if (!G) return; const c = G.cellOf(x, y, z); if (c < 0) return;
    for (let i = G.count[c], n = G.count[c + 1]; i < n; i++) { const s = G.list[i]; if (sr[s * 2] !== r && sr[s * 2 + 1] !== r) continue; const o = s * 6;
      const ax = seg[o], ay = seg[o + 1], az = seg[o + 2], bx = seg[o + 3] - ax, by = seg[o + 4] - ay, bz = seg[o + 5] - az, px = x - ax, py = y - ay, pz = z - az;
      let t = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz); t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = px - t * bx, ey = py - t * by, ez = pz - t * bz, d = ex * ex + ey * ey + ez * ez;
      if (sk[s] === 3) { const a = sj[s * 2], b = sj[s * 2 + 1], o = sel[a] === k ? b : sel[b] === k ? a : -1; if (o >= 0 && d < near[sel[o]]) { near[sel[o]] = d; nearT[sel[o]] = o; } continue; }
      if (sk[s] !== 1 && d < dSel) dSel = d; if (sk[s] && d < dSharp) dSharp = d; if (sc[s] > 0) { if (d < dIn) dIn = d; } else if (sc[s] && d < dOut) dOut = d; }
    dSel = sqrt(dSel); dSharp = sqrt(dSharp); dIn = sqrt(dIn); dOut = sqrt(dOut);
  }
  const fade = (d, b) => { if (d < 1e-4) return 0; if (d >= b) return 1; const t = d / b; return t * t * (3 - 2 * t); };

  let SG = null;
  if (strokes.length) { const R = max(...strokes.map(s => s.r)); SG = makeGrid(m.box, max(R, m.box.diag / 90), strokes.map(s => [s.x - s.r, s.y - s.r, s.z - s.r, s.x + s.r, s.y + s.r, s.z + s.r]), 0); }

  let zoneAt = 0, others = 0; // set by weight()
  const oz = new Int32Array(zones.length), ot = new Int32Array(zones.length), os = new Float64Array(zones.length), og = new Float64Array(zones.length); // other textures here: zone, triangle, share, strength
  const trim = (z, g, nz) => { if (m.joint && strokes.length) g *= fade(dSel, 0.5); if (z.edges) g *= fade(dSharp, z.border); if (z.undersides) g *= clamp((nz + 0.72) / 0.12, 0, 1); return g; };
  let own = 1; // share of the main texture; the largest one here
  function weight(x, y, w, t, nx, ny, nz) {
    if (m.joint && m.joint[t]) { zoneAt = 0; others = 0; return 0; } // moving surfaces stay bare
    let k = sel[t]; dist(x, y, w, region[t], k); others = 0; own = 1;
    let g = k ? fade(dSel, Z[k].border) : 0;
    if (k) for (let j = 1; j < near.length; j++) if (near[j] < 1e8) { const d = sqrt(near[j]), b = max(Z[k].join, Z[j].join); if (d < b) { const q = d / b; oz[others] = j; ot[others] = nearT[j]; os[others] = 1 - q * q * (3 - 2 * q); og[others++] = fade(dSel, Z[j].border); } }
    if (SG) { const c = SG.cellOf(x, y, w); if (c >= 0) for (let i = SG.count[c], n = SG.count[c + 1]; i < n; i++) { const s = strokes[SG.list[i]], dx = x - s.x, dy = y - s.y, dz = w - s.z, d = dx * dx + dy * dy + dz * dz; if (d >= s.r * s.r || nx * s.n[0] + ny * s.n[1] + nz * s.n[2] < 0.1) continue;
      const q = sqrt(d) / s.r, f = q < 0.7 ? 1 : 1 - (q - 0.7) / 0.3;
      if (s.k === k) { g = max(g, f); own = max(own, f); for (let j = 0; j < others; j++) os[j] = min(os[j], 1 - f); } else if (!g) { if (s.k) { k = s.k; g = f; own = 1; others = 0; } }
      else if (solid(k) && solid(s.k) && Z[k].join > 0 && Z[s.k].join > 0) { // painting one texture over another: share the ground
        let j = 0; while (j < others && oz[j] !== s.k) j++; if (j === others) { oz[j] = s.k; ot[j] = t; os[j] = 0; og[j] = 0; others++; }
        os[j] = max(os[j], f); og[j] = max(og[j], f, g); own = min(own, 1 - f); for (let i = 0; i < others; i++) if (i !== j) os[i] = min(os[i], 1 - f);
        if (os[j] >= own) { const a = os[j], b = og[j]; oz[j] = k; ot[j] = t; os[j] = own; og[j] = g; k = s.k; own = a; g = b; } }
      else { if (f >= 0.5) { k = s.k; g = k ? (f - 0.5) * 2 : 0; others = 0; own = 1; } else { const h = 1 - 2 * f; g = min(g, h); for (let j = 0; j < others; j++) og[j] = min(og[j], h); } } } }
    if (!k || !g) { zoneAt = 0; return 0; }
    const z = Z[k]; if (!z) { zoneAt = 0; return 0; }
    zoneAt = k;
    return trim(z, g, nz);
  }
  const rise = (z, x, y, w, t, nx, ny, nz) => { const h = height(z, x, y, w, t, nx, ny, nz); return z.depth * (z.mode === 'raise' ? h : z.once ? (z.mode === 'cut' ? -h : h - 0.5) : z.mode === 'cut' ? h - 1 : h - 0.5); };
  const top = z => z.depth * (z.mode === 'raise' ? 1 : z.mode === 'cut' ? 0 : 0.5);
  function lift(x, y, w, t, nx, ny, nz) {
    const g = weight(x, y, w, t, nx, ny, nz); if (!g) return 0;
    const z = Z[zoneAt]; if (z.flat) return 0; if (z.once && z.plane && nx * z.plane.n[0] + ny * z.plane.n[1] + nz * z.plane.n[2] < 0.15) return 0;
    let h = g * rise(z, x, y, w, t, nx, ny, nz);
    // where textures meet, whichever stands taller shows; the neighbour sinks away with distance
    if (others) { const low = top(z) - z.depth, near = g; for (let j = 0; j < others; j++) { const o = Z[oz[j]], s = trim(o, og[j], nz) * rise(o, x, y, w, ot[j], nx, ny, nz) - max(0, own - os[j]) * near * max(0, top(o) - low); if (s > h) h = s; } }
    // near a corner, stop before running into the texture coming from the other face
    return clamp(h, -dOut * 0.9, dIn * 0.9);
  }
  // which color shows at the point last pushed: 0 = bare model, 2k-1 = texture k, 2k = its low parts
  let inkAt = 0;
  function push(x, y, w, t, nx, ny, nz) {
    const h = lift(x, y, w, t, nx, ny, nz); if (!job.paint) return h;
    let k = zoneAt; if (!k) { k = sel[t]; if (k && SG && strokeErased(strokes, SG, x, y, w, nx, ny, nz)) k = 0; }
    inkAt = k ? 2 * k - 1 : 0;
    if (k && Z[k].two && !Z[k].flat) { const z = Z[k], q = z.once ? abs(h) / z.depth : h / z.depth + (z.mode === 'raise' ? 0 : z.mode === 'cut' ? 1 : 0.5); if (q < z.level) inkAt = 2 * k; }
    return h;
  }
  const n3 = new Float64Array(3);
  function normalAt(x, y, z, t) {
    if (regions[region[t]].kind === 'plane') { n3[0] = N[t * 3]; n3[1] = N[t * 3 + 1]; n3[2] = N[t * 3 + 2]; return n3; }
    const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], wx = x - P[a], wy = y - P[a + 1], wz = z - P[a + 2];
    const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, wu = wx * ux + wy * uy + wz * uz, wv = wx * vx + wy * vy + wz * vz, D = uu * vv - uv * uv;
    let q = 1 / 3, s = 1 / 3; if (D > 1e-12 * uu * vv) { q = clamp((vv * wu - uv * wv) / D, 0, 1); s = clamp((uu * wv - uv * wu) / D, 0, 1 - q); }
    const p = 1 - q - s, i = cn[t * 3] * 3, j = cn[t * 3 + 1] * 3, k = cn[t * 3 + 2] * 3;
    const X = CN[i] * p + CN[j] * q + CN[k] * s, Y = CN[i + 1] * p + CN[j + 1] * q + CN[k + 1] * s, W = CN[i + 2] * p + CN[j + 2] * q + CN[k + 2] * s, l = sqrt(X * X + Y * Y + W * W) || 1;
    n3[0] = X / l; n3[1] = Y / l; n3[2] = W / l; if (CG && regions[region[t]].kind === 'free') rollOver(x, y, z, t); return n3;
  }
  const boxHits = (x0, y0, z0, x1, y1, z1) => { for (const s of strokes) { const a = max(x0 - s.x, 0, s.x - x1), b = max(y0 - s.y, 0, s.y - y1), c = max(z0 - s.z, 0, s.z - z1); if (a * a + b * b + c * c < s.r * s.r) return true; } return false; };
  return { Z, push, weight, normalAt, strokes, boxHits, SG, zone: () => zoneAt, ink: () => inkAt, reach };
}

/* ---------- adaptive refinement ---------- */
function refine(m, F, job, opt, tick) {
  const { target, cap } = opt, sel = job.sel, t2 = target * target;
  let nv = m.nv, nt = m.nt, P = new Float64Array(max(nv * 6, 4096)), H = new Float32Array(P.length / 3), VN = new Float32Array(P.length), par = new Int32Array(P.length / 3).fill(-1);
  P.set(m.P);
  let T = Uint32Array.from(m.T), O = new Int32Array(nt), done = new Uint8Array(nt);
  const tol = z => z.crisp ? clamp(z.depth * 0.012, 0.008, 0.025) : clamp(z.depth * 0.035, 0.008, 0.04), solid = job.zones.filter(z => !z.flat), minSize = Math.min(...solid.map(z => z.feat), target * 14), paint = !!job.paint;
  const coarse = clamp(minSize * 0.55, target, target * 8), c2 = coarse * coarse, tolMin = min(0.04, ...solid.map(tol)); let K = new Uint8Array(paint ? P.length / 3 : 0);
  const stamps = F.Z.filter(z => z && z.once && z.plane).map(z => { const r = hypot(z.tw, z.th) / 2 + target, o = z.plane, u = z.dx, v = z.dy; return { i: z.i, r, c: [0, 1, 2].map(k => o.c[k] + o.u[k] * u + o.v[k] * v) }; });
  const put = v => { const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], n = F.normalAt(x, y, z, par[v]); VN[v * 3] = n[0]; VN[v * 3 + 1] = n[1]; VN[v * 3 + 2] = n[2]; H[v] = F.push(x, y, z, par[v], n[0], n[1], n[2]); if (paint) K[v] = F.ink(); };
  const inkOf = (v, o) => { const p = par[v]; if (p === o || (sel[p] === sel[o] && m.region[p] === m.region[o])) return K[v]; const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], n = F.normalAt(x, y, z, o); F.push(x, y, z, o, n[0], n[1], n[2]); return F.ink(); }; // a corner can show another color on the next face
  for (let t = 0; t < nt; t++) O[t] = t;
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) { const v = T[t * 3 + k]; if (par[v] < 0 || (!sel[par[v]] && sel[t])) par[v] = t; }
  for (let v = 0; v < nv; v++) if (par[v] >= 0) put(v);
  let capped = false, E;
  const active = t => { // can any texture reach this triangle?
    const o = O[t], a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3, k = sel[o];
    if (!k && !F.SG) return false;
    const x0 = min(P[a], P[b], P[c]), y0 = min(P[a + 1], P[b + 1], P[c + 1]), z0 = min(P[a + 2], P[b + 2], P[c + 2]), x1 = max(P[a], P[b], P[c]), y1 = max(P[a + 1], P[b + 1], P[c + 1]), z1 = max(P[a + 2], P[b + 2], P[c + 2]);
    if (k && !F.Z[k].flat) { const st = stamps.find(s => s.i === k); if (!st) return true; const p = max(x0 - st.c[0], 0, st.c[0] - x1), q = max(y0 - st.c[1], 0, st.c[1] - y1), r = max(z0 - st.c[2], 0, st.c[2] - z1); if (p * p + q * q + r * r < st.r * st.r) return true; }
    return !!F.SG && F.boxHits(x0, y0, z0, x1, y1, z1);
  };
  const D = new Float64Array(3);
  let inkA = 0; const crosses = (a, b, o) => paint && (inkA = inkOf(a, o)) !== inkOf(b, o); // a color line runs across this edge
  const probe = (a, b, t, f) => { const g = 1 - f, x = P[a * 3] * g + P[b * 3] * f, y = P[a * 3 + 1] * g + P[b * 3 + 1] * f, z = P[a * 3 + 2] * g + P[b * 3 + 2] * f; const nx = VN[a * 3] * g + VN[b * 3] * f, ny = VN[a * 3 + 1] * g + VN[b * 3 + 1] * f, nz = VN[a * 3 + 2] * g + VN[b * 3 + 2] * f; let n; const same = VN[a * 3] * VN[b * 3] + VN[a * 3 + 1] * VN[b * 3 + 1] + VN[a * 3 + 2] * VN[b * 3 + 2]; if (same > 0.9) { D[0] = nx; D[1] = ny; D[2] = nz; n = D; } else n = F.normalAt(x, y, z, t); const h = F.push(x, y, z, t, n[0], n[1], n[2]); if (paint && F.ink() !== inkA) return 9; return abs(h - H[a] * g - H[b] * f); };

  for (let it = 0; it < 70; it++) {
    E = edges(T, nv, nt);
    if (it < 10) flip(); // later on, a swap could undo a split forever; without swaps edges only ever halve
    const mark = new Uint8Array(E.n), chk = new Uint8Array(E.n); let any = 0;
    for (let t = 0; t < nt; t++) {
      if (done[t]) continue;
      if (!active(t)) { done[t] = 1; continue; }
      let hit = 0, bl = 0, be = -1, bk = 0;
      for (let k = 0; k < 3; k++) {
        const e = E.te[t * 3 + k], a = E.a[e], b = E.b[e], dx = P[a * 3] - P[b * 3], dy = P[a * 3 + 1] - P[b * 3 + 1], dz = P[a * 3 + 2] - P[b * 3 + 2], l = dx * dx + dy * dy + dz * dz;
        if (l > bl) { bl = l; be = e; bk = k; }
        if (l <= t2) continue;
        if (!chk[e]) { chk[e] = 1; const o = O[t]; if (l > c2 || crosses(a, b, o) || probe(a, b, o, 0.5) > tolMin || probe(a, b, o, 0.25) > tolMin || probe(a, b, o, 0.75) > tolMin) { mark[e] = 1; any++; } }
        if (mark[e]) hit = 1;
      }
      if (!hit && bl > t2) { // a detail hiding in the middle
        const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2], x = (P[a * 3] + P[b * 3] + P[c * 3]) / 3, y = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3, z = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3, n = F.normalAt(x, y, z, O[t]);
        if (abs(F.push(x, y, z, O[t], n[0], n[1], n[2]) - (H[a] + H[b] + H[c]) / 3) > tolMin) { if (!mark[be]) { mark[be] = 1; any++; } hit = 1; }
      }
      if (!hit) done[t] = 1;
    }
    if (!any) break;
    if (it < 12 && any > nt * 0.01) any = thinOut(mark, any); // late rounds just finish the job
    if (it >= 10) for (let more = 1, pass = 0; more && pass < 40; pass++) { // splitting any side also splits the longest one, or thin triangles never finish
      more = 0; for (let t = 0; t < nt; t++) { const te = E.te, x = te[t * 3], y = te[t * 3 + 1], z = te[t * 3 + 2]; if (!(mark[x] | mark[y] | mark[z])) continue;
        const l = e => (P[E.a[e] * 3] - P[E.b[e] * 3]) ** 2 + (P[E.a[e] * 3 + 1] - P[E.b[e] * 3 + 1]) ** 2 + (P[E.a[e] * 3 + 2] - P[E.b[e] * 3 + 2]) ** 2, p = l(x), q = l(y), r = l(z), e = p >= q && p >= r ? x : q >= r ? y : z;
        const best = max(p, q, r) * 0.9999; if ((mark[x] && p >= best) || (mark[y] && q >= best) || (mark[z] && r >= best)) continue; mark[e] = 1; any++; more = 1; } }
    let grow = 0; for (let e = 0; e < E.n; e++) if (mark[e]) grow += E.count[e];
    if (nt + grow > cap) { // out of room: spend what is left on the longest edges
      capped = true; const len = e => { const a = E.a[e] * 3, b = E.b[e] * 3; return hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]); };
      const bins = new Float64Array(400), bin = e => clamp(floor(Math.log2(len(e) / target) * 40), 0, 399); for (let e = 0; e < E.n; e++) if (mark[e]) bins[bin(e)] += E.count[e];
      let room = cap - nt, k = 400; while (k > 0 && room >= bins[k - 1]) room -= bins[--k];
      grow = any = 0; for (let e = 0; e < E.n; e++) if (mark[e]) { if (bin(e) >= k) { grow += E.count[e]; any++; } else mark[e] = 0; }
      if (!any) break;
    }
    if (tick) tick(nt);
    // new vertices
    const mid = new Int32Array(E.n).fill(-1);
    if ((nv + any) * 3 > P.length) { const c = floor((nv + any) * 1.7), g = (x, k, f) => { const y = new x.constructor(c * k); if (f) y.fill(-1); y.set(x.subarray(0, nv * k)); return y; }; P = g(P, 3); H = g(H, 1); VN = g(VN, 3); par = g(par, 1, 1); if (paint) K = g(K, 1); }
    for (let e = 0; e < E.n; e++) if (mark[e]) { const a = E.a[e] * 3, b = E.b[e] * 3, v = nv++; mid[e] = v; for (let k = 0; k < 3; k++) P[v * 3 + k] = (P[a + k] + P[b + k]) / 2;
      const p = O[E.t0[e]], q = E.t1[e] >= 0 ? O[E.t1[e]] : p; par[v] = !sel[p] && sel[q] ? q : p; put(v); }
    // new triangles
    const T2 = new Uint32Array((nt + grow) * 3), O2 = new Int32Array(nt + grow), d2 = new Uint8Array(nt + grow); let o = 0;
    const add = (a, b, c, p, d) => { T2[o * 3] = a; T2[o * 3 + 1] = b; T2[o * 3 + 2] = c; O2[o] = p; d2[o++] = d; };
    const q2 = (a, b) => { const x = P[a * 3] - P[b * 3], y = P[a * 3 + 1] - P[b * 3 + 1], z = P[a * 3 + 2] - P[b * 3 + 2]; return x * x + y * y + z * z; };
    for (let t = 0; t < nt; t++) {
      const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2], p = O[t], x = mid[E.te[t * 3]], y = mid[E.te[t * 3 + 1]], z = mid[E.te[t * 3 + 2]], n = (x >= 0) + (y >= 0) + (z >= 0);
      if (!n) add(a, b, c, p, done[t]);
      else if (n === 3) { add(a, x, z, p, 0); add(x, b, y, p, 0); add(z, y, c, p, 0); add(x, y, z, p, 0); }
      else if (n === 1) { if (x >= 0) { add(a, x, c, p, 0); add(x, b, c, p, 0); } else if (y >= 0) { add(b, y, a, p, 0); add(y, c, a, p, 0); } else { add(c, z, b, p, 0); add(z, a, b, p, 0); } }
      else { let A, B, C, u, v; // edges A-B (u) and B-C (v) are split
        if (z < 0) { A = a; B = b; C = c; u = x; v = y; } else if (x < 0) { A = b; B = c; C = a; u = y; v = z; } else { A = c; B = a; C = b; u = z; v = x; }
        add(u, B, v, p, 0); if (q2(A, v) < q2(u, C)) { add(A, u, v, p, 0); add(A, v, C, p, 0); } else { add(A, u, C, p, 0); add(u, v, C, p, 0); } }
    }
    T = T2; O = O2; done = d2; nt = o;
    if (capped) break;
  }
  return { P, T: T.subarray(0, nt * 3), O, H, VN, nv, nt, par, capped };

  // On flat ground, new points in one round keep their distance from each other. Fans of needle triangles
  // then dissolve into even ones instead of being chopped into smaller needles.
  function thinOut(mark, any) {
    const { a, b, t0, t1, count } = E, N = m.N, free = [], lens = [];
    for (let e = 0; e < E.n; e++) if (mark[e] && count[e] === 2) { const p = O[t0[e]], q = O[t1[e]]; if (p === q || (m.region[p] === m.region[q] && sel[p] === sel[q] && N[p * 3] * N[q * 3] + N[p * 3 + 1] * N[q * 3 + 1] + N[p * 3 + 2] * N[q * 3 + 2] > 0.999998)) { free.push(e); lens.push(hypot(P[a[e] * 3] - P[b[e] * 3], P[a[e] * 3 + 1] - P[b[e] * 3 + 1], P[a[e] * 3 + 2] - P[b[e] * 3 + 2])); } }
    const n = free.length; if (n < 2) return any;
    let cap = 1024; while (cap < n * 2) cap *= 2; const head = new Int32Array(cap).fill(-1), next = new Int32Array(n), q = new Float64Array(n * 3), lv = new Int8Array(n);
    let top = -99, low = 99; for (let i = 0; i < n; i++) { lv[i] = floor(Math.log2(lens[i])); if (lv[i] > top) top = lv[i]; if (lv[i] < low) low = lv[i]; }
    const by = Array.from({ length: top - low + 1 }, () => []); for (let i = 0; i < n; i++) by[top - lv[i]].push(i);
    const key = (x, y, z, l) => { let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(l + 40, 1640531513); return (h ^ (h >>> 15)) & (cap - 1); };
    for (const list of by) for (const i of list) { const e = free[i], x = (P[a[e] * 3] + P[b[e] * 3]) / 2, y = (P[a[e] * 3 + 1] + P[b[e] * 3 + 1]) / 2, z = (P[a[e] * 3 + 2] + P[b[e] * 3 + 2]) / 2, d = lens[i] * 0.45, d2 = d * d; let clash = false;
      for (let l = lv[i]; l <= min(top, lv[i] + 2) && !clash; l++) { const c = 2 ** l * 0.9, X = floor(x / c), Y = floor(y / c), Z = floor(z / c); // a cell is at least as wide as the spacing
        for (let u = -1; u < 2 && !clash; u++) for (let v = -1; v < 2 && !clash; v++) for (let w = -1; w < 2 && !clash; w++) for (let j = head[key(X + u, Y + v, Z + w, l)]; j >= 0; j = next[j]) if (lv[j] === l && (q[j * 3] - x) ** 2 + (q[j * 3 + 1] - y) ** 2 + (q[j * 3 + 2] - z) ** 2 < d2) { clash = true; break; } }
      if (clash) { mark[e] = 0; any--; continue; }
      const c = 2 ** lv[i] * 0.9, k = key(floor(x / c), floor(y / c), floor(z / c), lv[i]); q[i * 3] = x; q[i * 3 + 1] = y; q[i * 3 + 2] = z; next[i] = head[k]; head[k] = i; }
    return any;
  }

  function flip() { // swap diagonals on flat ground so triangles stay well shaped
    const { te, a, b, t0, t1, count } = E, region = m.region, N = m.N, stack = [];
    for (let e = 0; e < E.n; e++) if (count[e] === 2 && !(done[t0[e]] && done[t1[e]])) stack.push(e);
    let budget = stack.length * 4;
    while (stack.length && budget-- > 0) {
      const e = stack.pop(), s = t0[e], t = t1[e]; if (s === t) continue; const p = O[s], q = O[t];
      if (p !== q) { if (region[p] !== region[q] || sel[p] !== sel[q] || N[p * 3] * N[q * 3] + N[p * 3 + 1] * N[q * 3 + 1] + N[p * 3 + 2] * N[q * 3 + 2] < 0.999998) continue; }
      else if (!sel[p] && !F.SG) continue;
      let i = 0; while (te[s * 3 + i] !== e) i++; let j = 0; while (te[t * 3 + j] !== e) j++;
      const A = T[s * 3 + i], B = T[s * 3 + (i + 1) % 3], C = T[s * 3 + (i + 2) % 3], Q = T[t * 3 + (j + 2) % 3]; if (C === Q || T[t * 3 + j] !== B) continue;
      const cax = P[A * 3] - P[C * 3], cay = P[A * 3 + 1] - P[C * 3 + 1], caz = P[A * 3 + 2] - P[C * 3 + 2], cbx = P[B * 3] - P[C * 3], cby = P[B * 3 + 1] - P[C * 3 + 1], cbz = P[B * 3 + 2] - P[C * 3 + 2];
      const dax = P[A * 3] - P[Q * 3], day = P[A * 3 + 1] - P[Q * 3 + 1], daz = P[A * 3 + 2] - P[Q * 3 + 2], dbx = P[B * 3] - P[Q * 3], dby = P[B * 3 + 1] - P[Q * 3 + 1], dbz = P[B * 3 + 2] - P[Q * 3 + 2];
      const sc = hypot(cay * cbz - caz * cby, caz * cbx - cax * cbz, cax * cby - cay * cbx), sd = hypot(day * dbz - daz * dby, daz * dbx - dax * dbz, dax * dby - day * dbx), cc = cax * cbx + cay * cby + caz * cbz, cd = dax * dbx + day * dby + daz * dbz;
      if (cc * sd + cd * sc >= -1e-7 * (abs(cc * sd) + abs(cd * sc) + 1e-30)) continue;
      // both new triangles (C,Q,B) and (Q,C,A) must face the same way as the old ones
      const nx = N[p * 3], ny = N[p * 3 + 1], nz = N[p * 3 + 2];
      const ar = (U, V, W) => { const x1 = P[V * 3] - P[U * 3], y1 = P[V * 3 + 1] - P[U * 3 + 1], z1 = P[V * 3 + 2] - P[U * 3 + 2], x2 = P[W * 3] - P[U * 3], y2 = P[W * 3 + 1] - P[U * 3 + 1], z2 = P[W * 3 + 2] - P[U * 3 + 2]; return (y1 * z2 - z1 * y2) * nx + (z1 * x2 - x1 * z2) * ny + (x1 * y2 - y1 * x2) * nz; };
      if (ar(C, Q, B) <= 1e-12 || ar(Q, C, A) <= 1e-12) continue;
      let u = s, via = te[s * 3 + (i + 1) % 3], taken = false; // walk around C: if C and Q already share an edge, a second one would tangle the mesh
      for (let n = 0; n < 200 && count[via] === 2; n++) { u = t0[via] === u ? t1[via] : t0[via]; if (u === s) break; let c = 0; while (T[u * 3 + c] !== C) c++; if (T[u * 3 + (c + 1) % 3] === Q || T[u * 3 + (c + 2) % 3] === Q) { taken = true; break; } via = te[u * 3 + c] === via ? te[u * 3 + (c + 2) % 3] : te[u * 3 + c]; }
      if (taken) continue;
      const eBC = te[s * 3 + (i + 1) % 3], eCA = te[s * 3 + (i + 2) % 3], eAQ = te[t * 3 + (j + 1) % 3], eQB = te[t * 3 + (j + 2) % 3];
      T[s * 3] = C; T[s * 3 + 1] = Q; T[s * 3 + 2] = B; te[s * 3] = e; te[s * 3 + 1] = eQB; te[s * 3 + 2] = eBC;
      T[t * 3] = Q; T[t * 3 + 1] = C; T[t * 3 + 2] = A; te[t * 3] = e; te[t * 3 + 1] = eCA; te[t * 3 + 2] = eAQ;
      if (t0[eQB] === t) t0[eQB] = s; else if (t1[eQB] === t) t1[eQB] = s;
      if (t0[eCA] === s) t0[eCA] = t; else if (t1[eCA] === s) t1[eCA] = t;
      a[e] = min(C, Q); b[e] = max(C, Q); done[s] = done[t] = 0;
      for (const f of [eBC, eCA, eAQ, eQB]) if (count[f] === 2) stack.push(f);
    }
  }
}

/* ---------- full build ---------- */
function build(m, job, opt, tick) {
  const F = field(m, job, opt.target), R = refine(m, F, job, opt, tick), { P, T, O, H, VN, nv, nt } = R, { region, N } = m;
  // direction of travel: straight out, or mitred where two sharp faces meet
  const seen = new Int32Array(nv).fill(-1), multi = new Map();
  for (let i = 0; i < nt * 3; i++) { const v = T[i], o = O[(i / 3) | 0], r = region[o]; if (!H[v]) continue; if (seen[v] < 0) seen[v] = r; else if (seen[v] !== r || multi.has(v)) { let q = multi.get(v); if (!q) multi.set(v, q = new Map()); q.set(r, o); if (!q.has(seen[v])) q.set(seen[v], R.par[v]); } }
  const X = new Float64Array(nv * 3); let lo = 0, hi = 0;
  for (let v = 0; v < nv; v++) { let h = H[v], x = VN[v * 3], y = VN[v * 3 + 1], z = VN[v * 3 + 2]; const q = h && multi.get(v);
    if (q) { let a = 0, b = 0, c = 0; const ns = []; for (const o of q.values()) { const n = F.normalAt(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], o); ns.push([n[0], n[1], n[2]]); a += n[0]; b += n[1]; c += n[2]; } const l = hypot(a, b, c); if (l > 0.2) { a /= l; b /= l; c /= l; let d = 0; for (const n of ns) d += (n[0] * a + n[1] * b + n[2] * c) / ns.length; h *= min(1.75, 1 / max(0.3, d)); x = a; y = b; z = c; } }
    if (H[v] < lo) lo = H[v]; if (H[v] > hi) hi = H[v];
    X[v * 3] = P[v * 3] + x * h; X[v * 3 + 1] = P[v * 3 + 1] + y * h; X[v * 3 + 2] = P[v * 3 + 2] + z * h; }
  let folded = 0, touched = 0;
  for (let t = 0; t < nt; t++) { const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2]; if (!H[a] && !H[b] && !H[c]) continue; touched++; const A = a * 3, B = b * 3, C = c * 3, o = O[t] * 3;
    const ux = X[B] - X[A], uy = X[B + 1] - X[A + 1], uz = X[B + 2] - X[A + 2], vx = X[C] - X[A], vy = X[C + 1] - X[A + 1], vz = X[C + 2] - X[A + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    if (x * N[o] + y * N[o + 1] + z * N[o + 2] < -1e-9) folded++; }
  let ink = null;
  if (job.paint) { ink = new Uint8Array(nt); const { sel } = job; for (let t = 0; t < nt; t++) { const o = O[t], k = sel[o]; if (!F.SG && (!k || !F.Z[k].two || F.Z[k].flat)) { ink[t] = k ? 2 * k - 1 : 0; continue; } const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3, x = (P[a] + P[b] + P[c]) / 3, y = (P[a + 1] + P[b + 1] + P[c + 1]) / 3, z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3, n = F.normalAt(x, y, z, o); F.push(x, y, z, o, n[0], n[1], n[2]); ink[t] = F.ink(); } }
  return { ink, P: X, T, O, H, nv, nt, capped: R.capped, lo, hi, folded, touched, F, job, base: P, VN };
}

function check(T, nv) { const E = edges(T, nv); let open = 0, tangled = 0; for (let e = 0; e < E.n; e++) { if (E.count[e] === 1) open++; else if (E.count[e] > 2) tangled++; } return { open, tangled }; }

// drawing buffers: vertices split where smooth faces meet
// palette: color per ink number. pick: the areas a click takes, when smooth faces have been split.
function display(m, b, palette, pick) {
  const { P, T, O, H, nv, nt, F, base } = b, { sel, paint } = b.job, area = pick || m.region, faces = m.region;
  const region = new Float64Array(m.nt); for (let t = 0; t < m.nt; t++) region[t] = (faces[t] * 4194304 + area[t]) * 128 + sel[t]; // corners are kept apart wherever any of the three changes
  const head = new Int32Array(nv).fill(-1), src = [], reg = [], next = [], idx = new Uint32Array(nt * 3), par = [];
  for (let i = 0; i < nt * 3; i++) { const v = T[i], o = O[(i / 3) | 0], r = region[o]; let s = head[v]; while (s >= 0 && reg[s] !== r) s = next[s]; if (s < 0) { s = src.length; src.push(v); reg.push(r); par.push(o); next.push(head[v]); head[v] = s; } idx[i] = s; }
  const n = src.length, sm = new Int32Array(n), sh = new Int32Array(nv).fill(-1); // corners that share a smooth face also share their shading
  for (let s = 0; s < n; s++) { const v = src[s], f = faces[par[s]]; let o = sh[v]; while (o >= 0 && faces[par[o]] !== f) o = sm[o]; if (o < 0) { sm[s] = sh[v]; sh[v] = s; } }
  const lead = new Int32Array(n); for (let s = 0; s < n; s++) { const f = faces[par[s]]; let o = sh[src[s]]; while (o >= 0 && faces[par[o]] !== f) o = sm[o]; lead[s] = o; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Uint8Array(n * 4), ink = new Uint8Array(n * 2), acc = new Float64Array(n * 3);
  for (let t = 0; t < nt; t++) { const A = T[t * 3] * 3, B = T[t * 3 + 1] * 3, C = T[t * 3 + 2] * 3, ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const wx = vx - ux, wy = vy - uy, wz = vz - uz, a = ux * ux + uy * uy + uz * uz, c = vx * vx + vy * vy + vz * vz, w = wx * wx + wy * wy + wz * wz, k = [1 / (a * c || 1), 1 / (a * w || 1), 1 / (c * w || 1)];
    for (let j = 0; j < 3; j++) { const s = lead[idx[t * 3 + j]] * 3; acc[s] += x * k[j]; acc[s + 1] += y * k[j]; acc[s + 2] += z * k[j]; } }
  const st = F.strokes.length;
  for (let i = 0; i < n; i++) { const v = src[i] * 3, w = lead[i] * 3, l = hypot(acc[w], acc[w + 1], acc[w + 2]) || 1; for (let k = 0; k < 3; k++) { pos[i * 3 + k] = P[v + k]; nor[i * 3 + k] = acc[w + k] / l; }
    let z, c, slot = 0; const o = par[i]; if (paint) { const q = F.normalAt(base[v], base[v + 1], base[v + 2], o); F.push(base[v], base[v + 1], base[v + 2], o, q[0], q[1], q[2]); const k = F.ink(); z = (k + 1) >> 1; c = palette[k]; slot = k + 1; } else if (st) { const q = F.normalAt(base[v], base[v + 1], base[v + 2], o); F.weight(base[v], base[v + 1], base[v + 2], o, q[0], q[1], q[2]); z = F.zone() || (b.job.sel[o] && !strokeErased(F.strokes, F.SG, base[v], base[v + 1], base[v + 2], q[0], q[1], q[2]) ? b.job.sel[o] : 0); } else z = b.job.sel[o];
    c = c || palette[z ? 2 * z - 1 : 0]; const q = z ? F.Z[z] : null, h = q && !q.flat ? H[src[i]] / q.depth + (q.mode === 'raise' ? 0 : q.mode === 'cut' ? 1 : 0.5) : 1, s = q && !q.flat ? paint ? 0.78 + 0.22 * clamp(h, 0, 1) : 0.6 + 0.4 * clamp(h, 0, 1) : 1; // valleys are drawn darker
    col[i * 4] = c[0] * s; col[i * 4 + 1] = c[1] * s; col[i * 4 + 2] = c[2] * s; col[i * 4 + 3] = q && q.crisp ? 0 : 255; ink[i * 2] = slot; ink[i * 2 + 1] = s * 255; } // alpha 0 asks the page to draw flat facets
  return { pos, nor, col, ink, idx, reg: Float32Array.from(par, o => area[o]), bod: m.body ? Uint16Array.from(par, o => m.body[o]) : null };
}
function strokeErased(S, G, x, y, z, nx, ny, nz) { let gone = false; const c = G.cellOf(x, y, z); if (c < 0) return false; for (let i = G.count[c]; i < G.count[c + 1]; i++) { const s = S[G.list[i]]; if (hypot(x - s.x, y - s.y, z - s.z) < s.r * 0.85 && nx * s.n[0] + ny * s.n[1] + nz * s.n[2] > 0.1) gone = !s.k; } return gone; }

// thinnest material behind the textured faces, by sampling
function thinnest(m, sel, zone) {
  const { P, T, N, A, nt } = m, pool = []; let S = 0; for (let t = 0; t < nt; t++) if (sel[t] === zone && A[t] > 0) { pool.push(t); S += A[t]; }
  if (!pool.length) return null;
  const n = clamp(floor(3e7 / nt), 24, 400); let best = Infinity, acc = 0, next = S / n / 2, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const t of pool) { acc += A[t]; while (acc > next) { next += S / n; let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3, o = [0, 1, 2].map(k => P[a + k] + (P[b + k] - P[a + k]) * u + (P[c + k] - P[a + k]) * v), d = [-N[t * 3], -N[t * 3 + 1], -N[t * 3 + 2]];
    for (let s = 0; s < nt; s++) { if (s === t || N[s * 3] * d[0] + N[s * 3 + 1] * d[1] + N[s * 3 + 2] * d[2] <= 0.05) continue; const i = T[s * 3] * 3, j = T[s * 3 + 1] * 3, k = T[s * 3 + 2] * 3;
      const e1x = P[j] - P[i], e1y = P[j + 1] - P[i + 1], e1z = P[j + 2] - P[i + 2], e2x = P[k] - P[i], e2y = P[k + 1] - P[i + 1], e2z = P[k + 2] - P[i + 2], px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz; if (abs(det) < 1e-12) continue;
      const tx = o[0] - P[i], ty = o[1] - P[i + 1], tz = o[2] - P[i + 2], U = (tx * px + ty * py + tz * pz) / det; if (U < 0 || U > 1) continue; const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, V = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (V < 0 || U + V > 1) continue; const h = (e2x * qx + e2y * qy + e2z * qz) / det; if (h > 1e-4 && h < best) best = h; } } }
  return isFinite(best) ? best : null;
}

/* ---------- sample models ---------- */
function lathe(prof, seg = 128) { // closed profile [[r, z], ...] going up the outside; r = 0 allowed at the ends
  const out = [], pt = ([r, z], i) => [r * cos(i / seg * 2 * PI), r * sin(i / seg * 2 * PI), z];
  for (let k = 0; k < prof.length; k++) { const p = prof[k], q = prof[(k + 1) % prof.length]; if (!p[0] && !q[0]) continue; for (let i = 0; i < seg; i++) { const j = (i + 1) % seg, a = pt(p, i), b = pt(p, j), c = pt(q, j), d = pt(q, i); if (p[0]) out.push(...a, ...b, ...c); if (q[0]) out.push(...a, ...c, ...d); if (!p[0] && q[0]) { /* fan done above */ } } }
  return Float64Array.from(out);
}
function extrude(poly, h, ch = 0) { // counter-clockwise outline, optional top/bottom chamfer
  const n = poly.length, out = [], c = [0, 0]; poly.forEach(p => { c[0] += p[0] / n; c[1] += p[1] / n; });
  const nor = poly.map((p, i) => { const a = poly[(i + n - 1) % n], b = poly[(i + 1) % n], d = hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / d, -(b[0] - a[0]) / d]; });
  const ring = (z, o) => poly.map((p, i) => [p[0] - nor[i][0] * o, p[1] - nor[i][1] * o, z]), R = ch ? [ring(0, ch), ring(ch, 0), ring(h - ch, 0), ring(h, ch)] : [ring(0, 0), ring(h, 0)];
  for (let k = 0; k + 1 < R.length; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.push(...R[k][i], ...R[k][j], ...R[k + 1][j], ...R[k][i], ...R[k + 1][j], ...R[k + 1][i]); }
  const b = R[0], t = R[R.length - 1]; for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.push(c[0], c[1], 0, ...b[j], ...b[i], c[0], c[1], h, ...t[i], ...t[j]); }
  return Float64Array.from(out);
}
const rrect = (w, d, r, k = 12) => { const o = []; for (const [x, y, a] of [[w / 2 - r, d / 2 - r, 0], [-w / 2 + r, d / 2 - r, 1], [-w / 2 + r, -d / 2 + r, 2], [w / 2 - r, -d / 2 + r, 3]]) for (let i = 0; i <= k; i++) { const t = (a + i / k) * PI / 2; o.push([x + r * cos(t), y + r * sin(t)]); } return o; };
const samples = {
  knob: () => lathe([[0, 0], [23, 0], [24, 1], [24, 5], [23, 6], [17.5, 6], [16.5, 7], [16.5, 9], [19, 11.5], [19, 27.5], [17, 29.5], [0, 29.5]], 160),
  handle: () => extrude(rrect(24, 34, 11), 95, 2),
  box: () => extrude(rrect(70, 46, 6), 26, 1.2),
  vase: () => { const o = [], i = [], N = 60; for (let k = 0; k <= N; k++) { const t = k / N, r = 20 + 9 * sin(t * PI * 1.15 + 0.25) - 5 * t + 5 * max(0, t - 0.8) ** 1.5 * 6; o.push([r, t * 90]); if (t > 0.03) i.push([r - 2.4, t * 90]); } return lathe([[0, 0], ...o, ...i.reverse(), [0, i[i.length - 1][1]]], 144); },
  ball: () => { const o = []; for (let k = 0; k <= 48; k++) { const a = k / 48 * PI; o.push([k && k < 48 ? 22 * sin(a) : 0, 22 - 22 * cos(a)]); } return lathe(o, 96); },
  threadtest: () => samples.gaptest(),
  gaptest: () => { const nick = x => [-1.2, -0.05, 1.2].map((d, i) => [x + d, i === 1 ? -6.4 : -8]), xs = [-24, -1.7, 1.7, 20.6, 24, 27.4, 41.5, 44.9, 48.3, 51.7]; return extrude([[-55, -8], ...xs.flatMap(nick), [55, -8], [55, 8], [-55, 8]], 9, 0); }, // 1 to 4 notches to the right of each joint
  tile: () => extrude(rrect(60, 60, 0.01, 1).filter((_, i) => i % 2 === 0), 5),
};

root.TexCore = { weld, makeModel, segment, build, display, check, bounds, volume, thinnest, samples, edges };
})(typeof self !== 'undefined' ? self : globalThis);
