// Divides one smooth face into natural areas: along its creases, or by which way it points.
// Works on a few thousand even patches, then merges them pair by pair, so any number of parts can be read off at once.
(function (root) {
'use strict';
const { sqrt, max, min, abs, floor, hypot } = Math;

function heap() { // smallest key first
  let K = new Float64Array(1024), V = new Int32Array(1024), n = 0;
  return { get size() { return n; },
    push(k, v) { if (n === K.length) { const a = new Float64Array(n * 2), b = new Int32Array(n * 2); a.set(K); b.set(V); K = a; V = b; } let i = n++; while (i) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; },
    pop() { const r = [K[0], V[0]]; const k = K[--n], v = V[n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; return r; } };
}

function patches(m, tris) { // even patches whose borders prefer to run along bends
  const { P, T, E, A } = m, n = tris.length, loc = new Int32Array(m.nt).fill(-1), nb = new Int32Array(n * 3).fill(-1), C = new Float64Array(n * 3);
  let S = 0; for (let i = 0; i < n; i++) { const t = tris[i]; loc[t] = i; S += A[t]; for (let k = 0; k < 3; k++) C[i * 3 + k] = (P[T[t * 3] * 3 + k] + P[T[t * 3 + 1] * 3 + k] + P[T[t * 3 + 2] * 3 + k]) / 3; }
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const e = E.te[tris[i] * 3 + k]; if (E.count[e] !== 2) continue; nb[i * 3 + k] = loc[E.t0[e] === tris[i] ? E.t1[e] : E.t0[e]]; }
  const s = sqrt(S / 3500) || 1; let N = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) N[i * 3 + k] = m.N[tris[i] * 3 + k];
  for (let pass = 0; pass < 3; pass++) { const M = new Float32Array(n * 3); for (let i = 0; i < n; i++) { let w = A[tris[i]], x = N[i * 3] * w, y = N[i * 3 + 1] * w, z = N[i * 3 + 2] * w; for (let k = 0; k < 3; k++) { const j = nb[i * 3 + k]; if (j < 0) continue; w = A[tris[j]]; x += N[j * 3] * w; y += N[j * 3 + 1] * w; z += N[j * 3 + 2] * w; } const l = hypot(x, y, z) || 1; M[i * 3] = x / l; M[i * 3 + 1] = y / l; M[i * 3 + 2] = z / l; } N = M; }
  const cell = new Int32Array(n).fill(-1), seeds = [];
  if (n < 5000) { for (let i = 0; i < n; i++) seeds.push(i); } else {
    const seen = new Uint8Array(n), key = i => floor(C[i * 3] / s) * 73856093 ^ floor(C[i * 3 + 1] / s) * 19349663 ^ floor(C[i * 3 + 2] / s) * 83492791;
    for (let i = 0; i < n; i++) if (!seen[i]) { const q = [i], h = key(i); seen[i] = 1; let a = 0, x = 0, y = 0, z = 0; for (let r = 0; r < q.length; r++) { const t = q[r], w = A[tris[t]]; a += w; x += w * C[t * 3]; y += w * C[t * 3 + 1]; z += w * C[t * 3 + 2]; for (let k = 0; k < 3; k++) { const j = nb[t * 3 + k]; if (j >= 0 && !seen[j] && key(j) === h) { seen[j] = 1; q.push(j); } } }
      if (a < 0.3 * s * s) continue; x /= a; y /= a; z /= a; let b = -1, bd = Infinity; for (const t of q) { const d = (C[t * 3] - x) ** 2 + (C[t * 3 + 1] - y) ** 2 + (C[t * 3 + 2] - z) ** 2; if (d < bd) { bd = d; b = t; } } seeds.push(b); }
  }
  const D = new Float64Array(n).fill(Infinity), H = heap(), start = i => { cell[i] = nc++; D[i] = 0; H.push(0, i); }; let nc = 0; for (const i of seeds) start(i);
  const run = () => { while (H.size) { const [d, i] = H.pop(); if (d > D[i]) continue; for (let k = 0; k < 3; k++) { const j = nb[i * 3 + k]; if (j < 0) continue; const e = d + hypot(C[i * 3] - C[j * 3], C[i * 3 + 1] - C[j * 3 + 1], C[i * 3 + 2] - C[j * 3 + 2]) + s * 1.5 * (1 - N[i * 3] * N[j * 3] - N[i * 3 + 1] * N[j * 3 + 1] - N[i * 3 + 2] * N[j * 3 + 2]); if (e < D[j]) { D[j] = e; cell[j] = cell[i]; H.push(e, j); } } } };
  run(); for (let i = 0; i < n; i++) if (cell[i] < 0) { start(i); run(); }
  const a = new Float64Array(nc), c = new Float64Array(nc * 3), g = new Float64Array(nc * 3), links = new Map(), len = (i, k) => { const t = tris[i] * 3, p = T[t + k] * 3, q = T[t + (k + 1) % 3] * 3; return hypot(P[p] - P[q], P[p + 1] - P[q + 1], P[p + 2] - P[q + 2]); };
  for (let i = 0; i < n; i++) { const w = A[tris[i]] || 1e-12, o = cell[i]; a[o] += w; for (let k = 0; k < 3; k++) { c[o * 3 + k] += w * C[i * 3 + k]; g[o * 3 + k] += w * m.N[tris[i] * 3 + k]; const j = nb[i * 3 + k]; if (j > i && cell[j] !== o) { const x = min(o, cell[j]), y = max(o, cell[j]), h = x * nc + y; links.set(h, (links.get(h) || 0) + len(i, k)); } } }
  for (let o = 0; o < nc; o++) for (let k = 0; k < 3; k++) { c[o * 3 + k] /= a[o]; g[o * 3 + k] /= a[o]; }
  return { tris, nb, cell, nc, a, c, g, S, s, len, links: [...links].map(([h, l]) => [floor(h / nc), h % nc, l]) };
}

function smooth(q, X, times) { // spreads a value over neighbouring patches
  for (let r = 0; r < times; r++) { const Y = new Float64Array(X.length), w = new Float64Array(q.nc); for (let i = 0; i < q.nc; i++) { w[i] = q.a[i]; for (let k = 0; k < 3; k++) Y[i * 3 + k] = X[i * 3 + k] * q.a[i]; }
    for (const [i, j, l] of q.links) { const f = l * q.s * 0.8; w[i] += f; w[j] += f; for (let k = 0; k < 3; k++) { Y[i * 3 + k] += X[j * 3 + k] * f; Y[j * 3 + k] += X[i * 3 + k] * f; } }
    for (let i = 0; i < q.nc; i++) for (let k = 0; k < 3; k++) Y[i * 3 + k] /= w[i]; X = Y; }
  return X;
}

function plan(m, tris, how) { // -> { q, merges: [[a, b], ...] in order, cost }
  const q = patches(m, tris), { nc, a, c, S, s } = q, adj = Array.from({ length: nc }, () => new Map()), A = Float64Array.from(a), G = Float64Array.from(q.g), ver = new Int32Array(nc), flow = [];
  if (how === 'crease') {
    const N = smooth(q, q.g, 1), h = new Float64Array(nc); for (let i = 0; i < nc; i++) { const l = hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) N[i * 3 + k] /= l; }
    let X = c; for (const more of [4, 12]) { X = smooth(q, X, more); for (let i = 0; i < nc; i++) h[i] = max(h[i], ((X[i * 3] - c[i * 3]) * N[i * 3] + (X[i * 3 + 1] - c[i * 3 + 1]) * N[i * 3 + 1] + (X[i * 3 + 2] - c[i * 3 + 2]) * N[i * 3 + 2]) / s / sqrt(more / 4)); } // how deep each patch sits in a valley
    for (const [i, j, l] of q.links) { const d = [0, 1, 2].map(k => c[j * 3 + k] - c[i * 3 + k]), D = hypot(...d) || 1, bend = ((N[j * 3] - N[i * 3]) * d[0] + (N[j * 3 + 1] - N[i * 3 + 1]) * d[1] + (N[j * 3 + 2] - N[i * 3 + 2]) * d[2]) / D;
      const v = max(0, -bend) + max(0, h[i] + h[j]) * 0.5 + 0.2 * max(0, bend - 0.25), e = { w: v * l, l }; flow.push(Math.exp(-6 * v)); adj[i].set(j, e); adj[j].set(i, e); }
  } else for (const [i, j, l] of q.links) { const e = { w: 0, l }; flow.push(1); adj[i].set(j, e); adj[j].set(i, e); }
  const cost = (i, j, e) => { const small = min(A[i], A[j]) / S; if (how === 'crease') return (e.w / e.l + 0.02) * sqrt(small); let d = 0; for (let k = 0; k < 3; k++) d += (G[i * 3 + k] - G[j * 3 + k]) ** 2; return (d + 0.002) * A[i] * A[j] / (A[i] + A[j]) / S; };
  const H = heap(), jobs = [], put = (i, j, e) => { H.push(cost(i, j, e), jobs.length); jobs.push([i, j, ver[i], ver[j]]); }, dead = new Uint8Array(nc), merges = [], price = [];
  for (let i = 0; i < nc; i++) for (const [j, e] of adj[i]) if (i < j) put(i, j, e);
  while (H.size) { const [p, id] = H.pop(); let [i, j, x, y] = jobs[id]; if (dead[i] || dead[j] || ver[i] !== x || ver[j] !== y) continue;
    if (adj[i].size < adj[j].size) [i, j] = [j, i]; dead[j] = 1; ver[i]++; merges.push([i, j]); price.push(p); const w = A[i] + A[j]; for (let k = 0; k < 3; k++) G[i * 3 + k] = (G[i * 3 + k] * A[i] + G[j * 3 + k] * A[j]) / w; A[i] = w; adj[i].delete(j);
    for (const [o, e] of adj[j]) { if (o === i) continue; adj[o].delete(j); const f = adj[i].get(o); if (f) { f.w += e.w; f.l += e.l; } else { adj[i].set(o, e); adj[o].set(i, e); } }
    for (const [o, e] of adj[i]) put(i, o, e); }
  const last = price.slice(-23), top = max(0, ...last); let auto = 2; for (let i = 0; i < last.length; i++) if (last[i] >= top * 0.22) { auto = last.length - i + 1; break; }
  return { q, merges, flow, auto: min(max(2, auto), 24), least: nc - merges.length, most: min(80, nc) };
}

function cut(m, pl, want) { // the parts, as one label per triangle
  const { q, merges } = pl, { nc, tris, nb, len } = q, n = tris.length, count = min(pl.most, max(pl.least, want || pl.auto)), up = Int32Array.from({ length: nc }, (_, i) => i);
  for (let i = 0; i < nc - count; i++) up[merges[i][1]] = merges[i][0];
  const find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  // let each part's claim spread a little, except across creases; the borders then follow the smooth line where two claims are equal
  let claim = Array.from({ length: nc }, (_, i) => new Map([[find(i), 1]])); const near = Array.from({ length: nc }, () => []);
  for (const [i, j] of q.links) { near[i].push(j); near[j].push(i); }
  for (let step = 0; step < 8; step++) { const next = claim.map((c, i) => { const o = new Map(); for (const [k, v] of c) o.set(k, v * q.a[i]); return o; }), w = Float64Array.from(q.a);
    q.links.forEach(([i, j, l], e) => { const f = l * q.s * 0.8 * pl.flow[e]; w[i] += f; w[j] += f; if (claim[i].size === 1 && claim[j].size === 1 && claim[i].keys().next().value === claim[j].keys().next().value) { const k = claim[i].keys().next().value; next[i].set(k, (next[i].get(k) || 0) + f * claim[j].get(k)); next[j].set(k, (next[j].get(k) || 0) + f * claim[i].get(k)); return; }
      for (const [k, v] of claim[j]) next[i].set(k, (next[i].get(k) || 0) + f * v); for (const [k, v] of claim[i]) next[j].set(k, (next[j].get(k) || 0) + f * v); });
    next.forEach((c, i) => { for (const [k, v] of c) c.set(k, v / w[i]); }); claim = next; }
  const { P, T } = m, wide = 1 / (q.s * q.s * 0.7), lead = claim.map(c => { let b = -1, v = -1; for (const [k, x] of c) if (x > v) { v = x; b = k; } return b; }), calm = lead.map((k, i) => near[i].every(j => lead[j] === k));
  let L = new Int32Array(n); const sum = new Map();
  for (let i = 0; i < n; i++) { const o = q.cell[i]; if (calm[o]) { L[i] = lead[o]; continue; } const t = tris[i] * 3, x = [0, 1, 2].map(k => (P[T[t] * 3 + k] + P[T[t + 1] * 3 + k] + P[T[t + 2] * 3 + k]) / 3); sum.clear();
    for (let h = -1; h < near[o].length; h++) { const g = h < 0 ? o : near[o][h], f = Math.exp(-wide * ((x[0] - q.c[g * 3]) ** 2 + (x[1] - q.c[g * 3 + 1]) ** 2 + (x[2] - q.c[g * 3 + 2]) ** 2)) + 1e-12; for (const [k, v] of claim[g]) sum.set(k, (sum.get(k) || 0) + f * v); }
    let b = lead[o], v = -1; for (const [k, y] of sum) if (y > v) { v = y; b = k; } L[i] = b; }
  for (let pass = 0; pass < 8; pass++) { let moved = 0; for (let i = 0; i < n; i++) { let own = 0, best = -1, bl = 0; for (let k = 0; k < 3; k++) { const j = nb[i * 3 + k]; if (j < 0) continue; const w = len(i, k); if (L[j] === L[i]) own += w; else { let s = 0; for (let g = 0; g < 3; g++) { const o = nb[i * 3 + g]; if (o >= 0 && L[o] === L[j]) s += len(i, g); } if (s > bl) { bl = s; best = L[j]; } } } if (best >= 0 && bl > own * 1.0001) { L[i] = best; moved++; } } if (!moved) break; } // straightens the borders
  { const alive = new Set(L); for (let i = 0; i < n; i++) { const k = find(q.cell[i]); if (!alive.has(k)) L[i] = k; } } // a small part must not vanish
  for (let pass = 0; pass < 3; pass++) { // specks cut off from their part join whatever surrounds them
    const piece = new Int32Array(n).fill(-1), list = [], best = new Map(); for (let i = 0; i < n; i++) if (piece[i] < 0) { const id = list.length, o = [i]; let w = 0; piece[i] = id; for (let r = 0; r < o.length; r++) { w += m.A[tris[o[r]]]; for (let k = 0; k < 3; k++) { const j = nb[o[r] * 3 + k]; if (j >= 0 && piece[j] < 0 && L[j] === L[i]) { piece[j] = id; o.push(j); } } } list.push({ o, w, k: L[i] }); if (!(best.get(L[i])?.w >= w)) best.set(L[i], list[id]); }
    let moved = 0; for (const c of list) if (best.get(c.k) !== c) { const t = new Map(); for (const i of c.o) for (let k = 0; k < 3; k++) { const j = nb[i * 3 + k]; if (j >= 0 && L[j] !== c.k) t.set(L[j], (t.get(L[j]) || 0) + len(i, k)); } let to = -1, v = 0; for (const [k, x] of t) if (x > v) { v = x; to = k; } if (to >= 0) { for (const i of c.o) L[i] = to; moved++; } }
    if (!moved) break; }
  const ids = new Map(); for (let i = 0; i < n; i++) { let k = ids.get(L[i]); if (k === undefined) ids.set(L[i], k = ids.size); L[i] = k; }
  return { labels: L, count: ids.size };
}
root.TexParts = { plan, cut };
})(typeof self !== 'undefined' ? self : globalThis);
