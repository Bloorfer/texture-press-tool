// Height maps for the built-in textures. Each one is a repeating tile of heights from 0 (valley) to 1 (peak).
// Plain script: runs in the page, the worker, and in Node for tests.
(function (root) {
'use strict';
const { sin, cos, abs, min, max, floor, sqrt, PI, hypot } = Math;
const TAU = PI * 2, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const mod = (a, n) => ((a % n) + n) % n, fr = x => x - floor(x);
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const tri = x => 1 - abs(fr(x) * 2 - 1); // 0 at whole numbers, 1 halfway

// SEED picks one of many versions of a natural pattern (0 is the standard one). WIDE makes the tile that many times
// larger before it repeats. Both are set by tile() just before a pattern is drawn.
let SEED = 0, WIDE = 1;
const vary = (i, usual, lo, hi) => SEED ? lo + (hi - lo) * hash(i, 7, 999) : usual; // a trait that differs between versions
const id = (i, n) => mod(i, n * WIDE); // brick, plank or lattice number, repeating with the tile

// repeating noise
const hash = (x, y, s) => { s += SEED * 7919; let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const tables = new Map(); // random numbers looked up many times per tile; emptied before each new tile
function table(kind, px, py, s, make) {
  const k = kind + 2 * (s + 512 * (px + 4096 * py)); let t = tables.get(k);
  if (!t) { const w = px * WIDE, h = py * WIDE; t = new Float32Array(w * h * 3); for (let j = 0, o = 0; j < h; j++) for (let i = 0; i < w; i++, o += 3) make(t, o, i, j); tables.set(k, t); }
  return t;
}
function noise(x, y, px, py, s) {
  const ix = floor(x), iy = floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const T = table(0, px, py, s, (t, o, i, j) => { const q = hash(i, j, s) * TAU; t[o] = cos(q); t[o + 1] = sin(q); });
  const g = (a, b) => { const o = (id(iy + b, py) * px * WIDE + id(ix + a, px)) * 3; return T[o] * (fx - a) + T[o + 1] * (fy - b); };
  const a = g(0, 0), b = g(1, 0), c = g(0, 1), d = g(1, 1);
  return ((a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v) * 1.4;
}
const fbm = (x, y, px, py, s, o = 4) => { let r = 0, a = 0.5, k = 1; for (let i = 0; i < o; i++) { r += a * noise(x * k, y * k, px * k, py * k, s + i); a *= 0.5; k *= 2; } return r; };
function cells(x, y, px, py, s, jit = 0.9) { // nearest and second nearest seed
  const ix = floor(x), iy = floor(y); let a = 9, b = 9, tag = 0;
  const T = table(1, px, py, s, (t, o, i, j) => { t[o] = (hash(i, j, s) - 0.5) * jit; t[o + 1] = (hash(i, j, s + 9) - 0.5) * jit; t[o + 2] = hash(i, j, s + 5); });
  const fx = x - ix - 0.5, fy = y - iy - 0.5;
  for (let j = -2; j <= 2; j++) { const row = id(iy + j, py) * px * WIDE; for (let i = -2; i <= 2; i++) {
    const o = (row + id(ix + i, px)) * 3, dx = i + T[o] - fx, dy = j + T[o + 1] - fy, d = sqrt(dx * dx + dy * dy);
    if (d < a) { b = a; a = d; tag = T[o + 2]; } else if (d < b) b = d;
  } }
  return [a, b, tag];
}
// Overlapping six-sided crystals: at each point the tallest one shows. shape(d, tall) gives the height at hex distance d.
function crystals(x, y, n, s, jit, lean, shape) {
  const ix = floor(x), iy = floor(y); let best = -9;
  const A = table(1, n, n, s, (t, o, i, j) => { t[o] = (hash(i, j, s) - 0.5) * jit; t[o + 1] = (hash(i, j, s + 1) - 0.5) * jit; t[o + 2] = hash(i, j, s + 2); });
  const B = table(0, n, n, s, (t, o, i, j) => { const a = hash(i, j, s + 3) * PI / 3, q = hash(i, j, s + 4) * TAU, m = lean * hash(i, j, s + 5); t[o] = a; t[o + 1] = cos(q) * m; t[o + 2] = sin(q) * m; });
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
    const o = (id(iy + j, n) * n * WIDE + id(ix + i, n)) * 3, dx = x - ix - i - 0.5 - A[o], dy = y - iy - j - 0.5 - A[o + 1], far = sqrt(dx * dx + dy * dy);
    if (shape(far * 0.866, A[o + 2]) + lean * far < best) continue; // cannot win from here
    const c = cos(B[o]), q = sin(B[o]), u = abs(dx * c + dy * q), v = abs(dx * (c * 0.5 - q * 0.8660254) + dy * (q * 0.5 + c * 0.8660254)), w = abs(dx * (c * -0.5 - q * 0.8660254) + dy * (q * -0.5 + c * 0.8660254));
    const h = shape(max(u, v, w), A[o + 2]) + dx * B[o + 1] + dy * B[o + 2]; if (h > best) best = h;
  }
  return best;
}
const R3 = sqrt(3);
function hex(x, y) { // hexagons one unit wide; distance to the edge, 0 to 0.5
  const f = (ox, oy) => { const a = x - ox - Math.round(x - ox), b = (y - oy) - R3 * Math.round((y - oy) / R3); return [a, b]; };
  const p = f(0, 0), q = f(0.5, R3 / 2), c = p[0] ** 2 + p[1] ** 2 < q[0] ** 2 + q[1] ** 2 ? p : q;
  const ax = abs(c[0]), ay = abs(c[1]);
  return [0.5 - max(ax, ax * 0.5 + ay * R3 / 2), hypot(c[0], c[1])];
}
const lozenge = (x, y, a) => { const c = cos(a), s = sin(a), u = x * c + y * s, v = -x * s + y * c; const w = 0.13 * (1 - (u / 0.46) ** 2); return abs(u) < 0.46 && abs(v) < w ? sqrt(max(0, 1 - (v / w) ** 2)) * min(1, w / 0.05) : 0; };

// Overlapping rows whose tips point down and lie over the row below. shape(across, along 0..1, random) gives a height, or less than 0 outside.
function lap(x, y, nx, ny, jit, s, len, shape) {
  let best = 0; const top = floor(y) + Math.ceil(len) + 1;
  for (let j = floor(y) - 1; j <= top; j++) for (let i = floor(x) - 1; i <= floor(x) + 2; i++) {
    const a = id(i, nx), b = id(j, ny), r = jit ? hash(a, b, s) : 0.5, cx = i + (mod(j, 2) ? 0.5 : 0) + (r - 0.5) * jit, cy = j + (jit ? (hash(a, b, s + 1) - 0.5) * jit : 0), t = (cy - y) / len;
    if (t < 0 || t > 1) continue; const h = shape(x - cx, t, r); if (h > best) best = h;
  }
  return best;
}
// round bumps of mixed sizes, r0 to r1 across, on a loose grid
function domes(x, y, n, s, r0, r1, share = 1) {
  const ix = floor(x), iy = floor(y); let best = 0;
  const T = table(1, n, n, s, (t, o, i, j) => { const r = hash(i, j, s + 2) < share ? r0 + (r1 - r0) * hash(i, j, s + 3) : 0, m = max(0, 1 - 2 * r); t[o] = 0.5 + (hash(i, j, s) - 0.5) * m; t[o + 1] = 0.5 + (hash(i, j, s + 1) - 0.5) * m; t[o + 2] = r; });
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const o = (id(iy + j, n) * n * WIDE + id(ix + i, n)) * 3, r = T[o + 2]; if (!r) continue; const d = ((x - ix - i - T[o]) ** 2 + (y - iy - j - T[o + 1]) ** 2) / (r * r); if (d < 1) best = max(best, sqrt(1 - d) * r); }
  return best;
}
// winding ridges like brain coral: noise that is sharpened between two blurs until it settles into even stripes
function maze(x, y, n, s) {
  const G = 14, N = n * WIDE * G, key = 'maze' + s; let D = tables.get(key);
  if (!D) {
    D = new Float32Array(N * N); for (let i = 0; i < N * N; i++) D[i] = hash(i % N, floor(i / N), s) - 0.5;
    for (let k = 0; k < 14; k++) { const a = blur({ w: N, h: N, data: D }, 2).data, b = blur({ w: N, h: N, data: D }, 5).data; D = new Float32Array(N * N); for (let i = 0; i < N * N; i++) D[i] = clamp((a[i] - b[i]) * 6, -1, 1); }
    D = blur({ w: N, h: N, data: D }, 2).data; tables.set(key, D);
  }
  const u = x * G - 0.5, v = y * G - 0.5, i = floor(u), j = floor(v), W = t => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6], a = W(u - i), b = W(v - j); let r = 0;
  for (let q = 0; q < 4; q++) { const o = mod(j + q - 1, N) * N; for (let p = 0; p < 4; p++) r += a[p] * b[q] * D[o + mod(i + p - 1, N)]; } return r;
}
const arch = u => sqrt(max(0, 1 - u * u));

/* n: repeats of the feature across the tile, h: tile height / width, feat: smallest detail as a share of the feature size.
   f(x, y) takes x in 0..n and y in 0..n*h. */
const LIST = [
  { id: 'diamond', name: 'Diamond knurl', group: 'Grip', n: 4, h: 1, feat: 0.5, size: 2.4, depth: 0.7, f: (x, y) => min(tri(x + y), tri(x - y)) },
  { id: 'ribs', name: 'Straight knurl', group: 'Grip', n: 6, h: 1, feat: 0.5, size: 2, depth: 0.6, f: x => tri(x) },
  { id: 'flutes', name: 'Flutes', group: 'Grip', n: 4, h: 1, feat: 0.4, size: 3.5, depth: 0.9, f: x => { const t = fr(x) * 2 - 1; return sqrt(max(0, 1 - t * t * 0.98)); } },
  { id: 'dots', name: 'Grip dots', group: 'Grip', n: 3, h: R3 / 1 * (2 / 3), feat: 0.5, size: 2.6, depth: 0.7, f: (x, y) => { const d = hex(x, y)[1]; return d < 0.36 ? sqrt(1 - (d / 0.36) ** 2) : 0; } },
  { id: 'plate', name: 'Tread plate', group: 'Grip', n: 4, h: 1, feat: 0.26, size: 5, depth: 0.7, f: (x, y) => { let r = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = floor(x) + i, cy = floor(y) + j; r = max(r, lozenge(x - cx - 0.5, y - cy - 0.5, mod(cx + cy, 2) ? PI / 4 : -PI / 4)); } return r; } },
  { id: 'waves', name: 'Waves', group: 'Grip', n: 4, h: 1, feat: 0.5, size: 3.5, depth: 0.8, f: (x, y) => 0.5 + 0.5 * cos(TAU * (y + 0.22 * sin(TAU * x / 2))) },

  { id: 'hex', name: 'Hex tiles', group: 'Geometric', n: 3, h: R3 * (2 / 3), feat: 0.2, size: 4, depth: 0.6, f: (x, y) => ss(0.045, 0.13, hex(x, y)[0]) },
  { id: 'honeycomb', name: 'Honeycomb', group: 'Geometric', n: 3, h: R3 * (2 / 3), feat: 0.2, size: 4.5, depth: 0.7, f: (x, y) => 1 - ss(0.07, 0.15, hex(x, y)[0]) },
  { id: 'waffle', name: 'Waffle', group: 'Geometric', n: 4, h: 1, feat: 0.25, size: 3.2, depth: 0.7, f: (x, y) => ss(0.12, 0.4, min(tri(x), tri(y))) },
  { id: 'pyramid', name: 'Pyramids', group: 'Geometric', n: 4, h: 1, feat: 0.5, size: 4, depth: 1, f: (x, y) => min(tri(x), tri(y)) },
  { id: 'facets', name: 'Low-poly facets', group: 'Geometric', n: 6, h: 1, feat: 0.6, size: 5, depth: 1, f: (x, y) => { const ix = floor(x), iy = floor(y), a = x - ix, b = y - iy, g = (i, j) => hash(id(ix + i, 6), id(iy + j, 6), 3); return mod(ix + iy, 2) ? (a + b < 1 ? g(0, 0) * (1 - a - b) + g(1, 0) * a + g(0, 1) * b : g(1, 1) * (a + b - 1) + g(0, 1) * (1 - a) + g(1, 0) * (1 - b)) : (a > b ? g(0, 0) * (1 - a) + g(1, 0) * (a - b) + g(1, 1) * b : g(0, 0) * (1 - b) + g(0, 1) * (b - a) + g(1, 1) * a); } },
  { id: 'scales', name: 'Scales', group: 'Geometric', n: 4, h: 1, feat: 0.4, size: 4, depth: 0.8, f: (x, y) => { // each row overlaps the one below it
      let best = 0; const r = floor(y * 2);
      for (let k = r + 2; k >= r - 1; k--) { const cx = x - (mod(k, 2) ? 0.5 : 0), dx = cx - Math.round(cx), dy = y - (k / 2 + 0.1); const d = hypot(dx, dy); if (d < 0.56 && dy < 0.45) { best = clamp(0.95 - (dy + 0.56) * 0.75) * ss(0.56, 0.49, d) + 0.05; if (dy <= 0.12) return best; } }
      return best; } },

  { id: 'carbon', name: 'Carbon fiber', group: 'Woven', n: 8, h: 1, feat: 0.5, size: 1.8, depth: 0.45, f: (x, y) => { // 2x2 twill
      const ix = floor(x), iy = floor(y), a = fr(x) * 2 - 1, b = fr(y) * 2 - 1, over = mod(ix + iy, 4) < 2;
      const run = over ? (mod(ix + iy, 4) + fr(x)) / 2 : (mod(ix + iy, 4) - 2 + fr(y)) / 2, side = over ? b : a;
      return sqrt(max(0, 1 - side * side * 0.85)) * (0.45 + 0.55 * sqrt(max(0, sin(PI * clamp(run))))); } },
  { id: 'basket', name: 'Basket weave', group: 'Woven', n: 4, h: 1, feat: 0.4, size: 3.5, depth: 0.8, f: (x, y) => { const o = mod(floor(x) + floor(y), 2), u = o ? fr(x) : fr(y), v = o ? fr(y) : fr(x); return (0.35 + 0.65 * sin(PI * u)) * ss(0, 0.16, min(v, 1 - v)); } },
  { id: 'knit', name: 'Knit', group: 'Woven', n: 4, h: 1, feat: 0.35, size: 3.6, depth: 0.8, f: (x, y) => { const s = fr(x) * 2 - 1, a = abs(s), t = fr(y * 1.5 - a * 0.75); const u = (a - 0.5) * 2; return sqrt(max(0, 1 - u * u)) * (0.25 + 0.75 * sqrt(max(0, 1 - (t * 2 - 1) ** 2))); } },
  { id: 'linen', name: 'Linen', group: 'Woven', n: 10, h: 1, feat: 0.5, size: 1.4, depth: 0.35, f: (x, y) => { const o = mod(floor(x) + floor(y), 2), j = 0.75 + 0.25 * hash(id(floor(o ? y : x), 10), o, 4); return (o ? sin(PI * fr(y)) * (0.4 + 0.6 * sin(PI * fr(x))) : sin(PI * fr(x)) * (0.4 + 0.6 * sin(PI * fr(y)))) * j; } },

  { id: 'leather', name: 'Leather', group: 'Natural', n: 12, h: 1, feat: 0.35, size: 1.8, depth: 0.4, f: (x, y) => { const k = vary(1, 0.35, 0.15, 0.6), wx = x + k * noise(x, y, 12, 12, 21), wy = y + k * noise(x, y, 12, 12, 22), c = cells(wx, wy, 12, 12, 7); return ss(0.02, 0.34, c[1] - c[0]) * (0.72 + 0.28 * c[2]) + 0.06 * noise(x * 3, y * 3, 36, 36, 8); } },
  { id: 'wood', name: 'Wood grain', group: 'Natural', n: 8, h: 1, feat: 0.35, size: 2.4, depth: 0.5, f: (x, y) => { const w = x + vary(1, 1.5, 0.7, 2.6) * noise(x / 4, y / 8, 2, 1, 31) + vary(2, 0.35, 0.15, 0.6) * noise(x, y / 2, 8, 4, 32), r = fr(w); return 0.82 * (r < 0.78 ? 1 - 0.55 * (r / 0.78) ** 2 : 0.45 + 0.55 * ss(0.78, 1, r)) + 0.3 * fbm(x * 3, y / 4, 24, 2, 33, 3); } },
  { id: 'bark', name: 'Bark', group: 'Natural', n: 6, h: 1, feat: 0.3, size: 4, depth: 1.2, f: (x, y) => { const wx = x + vary(1, 0.5, 0.25, 0.9) * noise(x, y / 2, 6, 3, 41), c = cells(wx, y / 3 + 0.25 * noise(x, y, 6, 6, 42), 6, 2, 43); return clamp(ss(0, 0.42, c[1] - c[0]) * 0.85 + vary(2, 0.35, 0.2, 0.5) * fbm(x * 2, y / 2, 12, 3, 44)); } },
  { id: 'stone', name: 'Rough stone', group: 'Natural', n: 4, h: 1, feat: 0.12, size: 8, depth: 1, f: (x, y) => { const c = cells(x + 0.3 * noise(x, y, 4, 4, 51), y + 0.3 * noise(x, y, 4, 4, 52), 4, 4, 53); return 0.45 + 0.75 * fbm(x, y, 4, 4, 54, 6) + vary(1, 0.4, 0.1, 0.7) * c[0]; } },
  { id: 'cracked', name: 'Cracked earth', group: 'Natural', n: 6, h: 1, feat: 0.18, size: 6, depth: 0.8, f: (x, y) => { const c = cells(x + 0.18 * fbm(x * 2, y * 2, 12, 12, 61), y + 0.18 * fbm(x * 2, y * 2, 12, 12, 62), 6, 6, 63); return ss(0.03, vary(1, 0.16, 0.12, 0.24), c[1] - c[0]) * (0.85 + 0.15 * c[2]); } },
  { id: 'crystal', name: 'Crystal facets', group: 'Natural', n: 5, h: 1, feat: 0.5, size: 5.5, depth: 3, f: (x, y) => crystals(x, y, 5, 151, 0.95, vary(1, 0.8, 0.5, 1), (d, t) => 0.35 * t - d * 1.5) },
  { id: 'quartz', name: 'Quartz cluster', group: 'Natural', n: 6, h: 1, feat: 0.5, size: 5, depth: 3, f: (x, y) => { const k = vary(1, 0.55, 0.4, 0.75); return max(-0.75, crystals(x, y, 6, 161, 0.9, vary(2, 0.35, 0.15, 0.5), (d, t) => { const w = 0.3 + 0.28 * t; return k * t - d * 0.95 - max(0, d - w) * 3; })); } },
  { id: 'ripples', name: 'Sand ripples', group: 'Natural', n: 6, h: 1, feat: 0.4, size: 3.5, depth: 0.7, f: (x, y) => { const r = fr(y + vary(1, 1.1, 0.6, 1.5) * noise(x / 3, y / 3, 2, 2, 71) + 0.4 * noise(x, y, 6, 6, 72)); return r < 0.68 ? ss(0, 0.68, r) : 1 - ss(0.68, 1, r); } },

  { id: 'brick', name: 'Brick', group: 'Built', n: 2, h: 1, feat: 0.09, size: 8, depth: 0.7, f: (x, y) => { const r = floor(y * 2), X = x + (mod(r, 2) ? 0.5 : 0), u = fr(X), v = fr(y * 2), e = min(min(u, 1 - u), min(v, 1 - v) / 2); return ss(0.025, 0.065, e) * (1 - vary(1, 0.14, 0.2, 0.4) * hash(id(floor(X), 2), id(r, 4), 81)) + 0.07 * fbm(x * 8, y * 8, 16, 16, 82, 3); } },
  { id: 'cobble', name: 'Cobblestone', group: 'Built', n: 6, h: 1, feat: 0.3, size: 6, depth: 1.2, f: (x, y) => { const c = cells(x, y, 6, 6, 91, vary(1, 0.7, 0.5, 0.9)); return sqrt(ss(0.0, 0.62, c[1] - c[0])) * (0.8 + 0.2 * c[2]); } },
  { id: 'shingle', name: 'Roof shingles', group: 'Built', n: 4, h: 1, feat: 0.15, size: 5, depth: 0.9, f: (x, y) => { const r = floor(y), X = x + (mod(r, 2) ? 0.5 : 0), u = fr(X), v = fr(y); return (1 - 0.8 * v) * ss(0.02, 0.07, min(u, 1 - u)) * ss(0, 0.05, v) * (1 - vary(1, 0.12, 0.25, 0.45) * hash(id(floor(X), 4), id(r, 4), 101)); } },
  { id: 'planks', name: 'Planks', group: 'Built', n: 4, h: 1, feat: 0.12, size: 7, depth: 0.7, f: (x, y) => { const i = id(floor(x), 4), u = fr(x), Y = fr(y / 4 + hash(i, 0, 111)); return ss(0.02, 0.07, min(u, 1 - u)) * ss(0.004, 0.018, min(Y, 1 - Y)) * (0.78 + 0.1 * hash(i, 1, 112) + 0.35 * fbm(x * 6, y / 2 + i, 24, 2, 113, 3)); } },
  { id: 'hammered', name: 'Hammered metal', group: 'Built', n: 6, h: 1, feat: 0.5, size: 4.5, depth: 0.6, f: (x, y) => { const c = cells(x, y, 6, 6, 121, vary(1, 0.8, 0.55, 1)); return clamp((c[0] / 0.75) ** 2); } },
  { id: 'layers', name: 'Contour lines', group: 'Built', n: 4, h: 1, feat: 0.16, size: 9, depth: 0.8, f: (x, y) => { const v = (0.5 + 0.9 * fbm(x, y, 4, 4, 131, 2)) * 7, i = floor(v); return clamp((i + ss(0.72, 1, v - i)) / 7); } },
  { id: 'fine', name: 'Fine grain', group: 'Natural', n: 24, h: 1, feat: 0.5, size: 1, depth: 0.25, f: (x, y) => 0.5 + 0.6 * noise(x, y, 24, 24, 141) + 0.3 * noise(x * 2, y * 2, 48, 48, 142) },

  { id: 'triangles', name: 'Triangles', group: 'Geometric', n: 3, h: R3 * (2 / 3), feat: 0.25, size: 5, depth: 0.7, f: (x, y) => { const e = t => min(fr(t), 1 - fr(t)); return ss(0.04, 0.2, min(e(2 * y / R3), e(x + y / R3), e(x - y / R3))); } },
  { id: 'stars', name: 'Star tiles', group: 'Geometric', n: 3, h: 1, feat: 0.12, size: 9, depth: 0.7, f: (x, y) => { const a = abs(fr(x) - 0.5), b = abs(fr(y) - 0.5), d = min(max(a, b), (a + b) * 0.7071) - 0.3536; return ss(0.012, 0.045, abs(d)) * (d < 0 ? 0.8 + 0.2 * ss(0.05, 0.09, -d) : 0.62); } },
  { id: 'voronoi', name: 'Voronoi web', group: 'Geometric', n: 5, h: 1, feat: 0.2, size: 6, depth: 0.9, f: (x, y) => { const c = cells(x, y, 5, 5, 201); return 1 - ss(0.07, 0.2, c[1] - c[0]); } },
  { id: 'bubbles', name: 'Bubbles', group: 'Geometric', n: 4, h: 1, feat: 0.3, size: 6, depth: 1.2, f: (x, y) => max(domes(x, y, 4, 211, 0.22, 0.44, 0.85), domes(x * 2, y * 2, 8, 221, 0.25, 0.5) / 2, domes(x * 4, y * 4, 16, 231, 0.3, 0.5) / 4) },
  { id: 'circuit', name: 'Circuit board', group: 'Geometric', n: 8, h: 1, feat: 0.24, size: 2.6, depth: 0.5, f: (x, y) => { // copper lines between grid points, with round pads at some of them
      const ix = floor(x), iy = floor(y); let d = 9, pad = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const a = id(ix + i, 8), b = id(iy + j, 8), u = x - ix - i, v = y - iy - j, r = hash(a, b, 241), q = hash(a, b, 242), seg = (ex, ey) => { const t = clamp((u * ex + v * ey) / (ex * ex + ey * ey)); return hypot(u - t * ex, v - t * ey); };
        if (r < 0.4) d = min(d, seg(1, 0)); else if (r < 0.75) d = min(d, seg(0, 1)); else if (r < 0.88) d = min(d, seg(1, 1));
        if (q < 0.4) { const c = hypot(u, v); if (c < 0.3) pad = max(pad, c < 0.1 ? 0.01 : ss(0.3, 0.26, c)); }
      }
      return pad || 0.62 * ss(0.15, 0.1, d); } },

  { id: 'denim', name: 'Denim', group: 'Woven', n: 12, h: 1, feat: 0.5, size: 1.3, depth: 0.35, f: (x, y) => { const u = fr(x + y), k = floor(x + y), t = fr((x - y + k) / 3); return arch(u * 2 - 1) * (0.4 + 0.6 * sqrt(arch(t * 2 - 1))) * (1 + 0.45 * noise(x, y, 12, 12, 251)); } },
  { id: 'cable', name: 'Cable knit', group: 'Woven', n: 4, h: 1, feat: 0.2, size: 6, depth: 1.3, f: (x, y) => { // two strands crossing, with a purled gap on each side
      const u = (fr(x / 2) - 0.5) * 2, q = PI * y; let h = 0.12 + 0.12 * abs(sin(TAU * x)) * abs(sin(TAU * y));
      for (const k of [1, -1]) { const c = k * 0.29 * sin(q), w = (u - c) / 0.3, over = 0.5 + 0.5 * k * cos(q); if (abs(w) < 1) h = max(h, arch(w) * (0.5 + 0.4 * over) * (0.8 + 0.2 * arch(fr(y * 3 - abs(w) * 0.9) * 2 - 1))); }
      return h; } },
  { id: 'quilted', name: 'Quilted', group: 'Woven', n: 4, h: 1, feat: 0.15, size: 7, depth: 1.2, f: (x, y) => { const a = fr(x + y), b = fr(x - y), ea = min(a, 1 - a), eb = min(b, 1 - b), st = (e, t) => e < 0.035 && fr(t * 5) < 0.6 ? 0.22 : 0; return max(sqrt(sin(PI * a) * sin(PI * b)), st(ea, x - y), st(eb, x + y)); } },
  { id: 'chainmail', name: 'Chainmail', group: 'Woven', n: 4, h: 1, feat: 0.17, size: 5, depth: 1, f: (x, y) => { let h = 0; const Y = y * 2; // rings in rows that lean opposite ways, each through its neighbors
      for (let j = floor(Y) - 1; j <= floor(Y) + 2; j++) for (let i = -1; i <= 1; i++) { const o = mod(j, 2), cx = floor(x) + i + (o ? 0.5 : 0) , dx = x - cx, dy = (Y - j) / 2, w = (hypot(dx, dy) - 0.4) / 0.095; if (abs(w) < 1) h = max(h, 0.3 * arch(w) + 0.4 + (o ? 1 : -1) * dx * 0.7); }
      return h; } },
  { id: 'rope', name: 'Rope', group: 'Woven', n: 4, h: 1, feat: 0.3, size: 5, depth: 1.3, f: (x, y) => { const u = fr(x) * 2 - 1, t = fr(y * 1.5 + u * 0.55) * 2 - 1; return arch(u * 0.98) * (0.55 + 0.45 * arch(t)) * (0.94 + 0.06 * cos(TAU * 1.5 * (t + u * 0.4))); } },

  { id: 'fur', name: 'Fur', group: 'Natural', n: 6, h: 1, feat: 0.16, size: 4.5, depth: 1.1, f: (x, y) => { const sway = 0.35 * noise(x / 2, y / 2, 3, 3, 261); return lap(x + sway, y * 3, 6, 18, 0.8, 262, 4.6, (d, t, r) => { const c = d - (r - 0.5) * 0.9 * t * t, w = 0.46 * (1 - t) ** 0.7 * ss(-0.05, 0.12, t) + 0.01; return abs(c) > w ? -1 : (0.15 + 0.75 * t) * (0.72 + 0.28 * arch(c / w)) + 0.07 * sin(c * 46 * (1 + t * 0.8)); }); } },
  { id: 'feathers', name: 'Feathers', group: 'Natural', n: 4, h: 1, feat: 0.12, size: 8, depth: 1, f: (x, y) => lap(x, y * 2, 4, 8, 0, 0, 2.6, (d, t) => { const w = 0.52 * (t < 0.6 ? 1 : arch((t - 0.6) / 0.4)); if (abs(d) > w) return -1; return 0.2 + 0.55 * t - 0.25 * (d / 0.52) ** 2 + 0.05 * sin(TAU * (t * 6 + abs(d) * 6)) + 0.18 * ss(0.045, 0.015, abs(d)); }) },
  { id: 'dragon', name: 'Dragon scales', group: 'Natural', n: 4, h: 1, feat: 0.2, size: 7, depth: 1.6, f: (x, y) => lap(x, y * 2, 4, 8, 0, 0, 2.3, (d, t) => { const w = 0.5 * (t < 0.45 ? 1 : 1 - ((t - 0.45) / 0.55) ** 1.6), a = abs(d); return a > w ? -1 : 0.1 + 0.62 * t + 0.28 * (1 - a / 0.5) - 0.12 * ss(0.07, 0, w - a); }) },
  { id: 'snake', name: 'Snake skin', group: 'Natural', n: 6, h: 1, feat: 0.25, size: 3.4, depth: 0.7, f: (x, y) => { const a = fr(x + y / 1.5), b = fr(x - y / 1.5), e = min(a, 1 - a, b, 1 - b); return ss(0.03, 0.12, e) * (0.55 + 0.45 * sqrt(e * 2)); } },
  { id: 'coral', name: 'Brain coral', group: 'Natural', n: 8, h: 1, feat: 0.4, size: 2.6, depth: 0.9, f: (x, y) => ss(-0.75, 0.75, maze(x, y, 8, 271)) },
  { id: 'endgrain', name: 'End grain', group: 'Natural', n: 3, h: 1, feat: 0.07, size: 12, depth: 0.6, f: (x, y) => { // sawn blocks, each with its own rings
      const k = floor(y), X = x + (mod(id(k, 3), 3)) / 3, i = floor(X), a = id(i, 3), b = id(k, 3), u = X - i, v = y - k, q = hash(a, b, 281) * TAU, m = 0.2 + 0.9 * hash(a, b, 282), d = hypot(u - 0.5 - cos(q) * m, v - 0.5 - sin(q) * m) + 0.07 * noise(x * 2, y * 2, 6, 6, 283), r = fr(d * 8), e = min(u, 1 - u, v, 1 - v);
      return ss(0.008, 0.03, e) * (0.55 + 0.12 * hash(a, b, 284) + 0.33 * (r < 0.75 ? r / 0.75 : 1 - (r - 0.75) / 0.25)); } },
  { id: 'lava', name: 'Lava rock', group: 'Natural', n: 4, h: 1, feat: 0.15, size: 7, depth: 1.2, f: (x, y) => 1 - max(domes(x, y, 4, 291, 0.2, 0.42, 0.75) * 1.5, domes(x * 2, y * 2, 8, 301, 0.2, 0.45, 0.8), domes(x * 4, y * 4, 16, 311, 0.2, 0.45, 0.8) * 0.6) + 0.35 * fbm(x, y, 4, 4, 321, 4) },
  { id: 'ice', name: 'Cracked ice', group: 'Natural', n: 4, h: 1, feat: 0.12, size: 9, depth: 0.7, f: (x, y) => { const a = cells(x, y, 4, 4, 331, 1), b = cells(x * 2, y * 2, 8, 8, 341, 1); return 0.7 + 0.3 * a[2] + 0.12 * b[2] - 0.6 * ss(0.07, 0.01, a[1] - a[0]) - 0.22 * ss(0.08, 0.02, b[1] - b[0]) + 0.12 * noise(x, y, 4, 4, 351); } },

  { id: 'damask', name: 'Damask', group: 'Decorative', n: 2, h: 1.5, feat: 0.06, size: 16, depth: 0.7, f: (x, y) => { // mirrored flowers inside pointed ovals
      let v = y / 1.5, u = x; const g = cos(TAU * u) + cos(TAU * v) + 0.35 * sin(TAU * u) ** 2 * (cos(TAU * u) + cos(TAU * v) > 0 ? -1 : 1); if (cos(TAU * u) + cos(TAU * v) < 0) { u += 0.5; v += 0.5; }
      const a = abs(u - Math.round(u)), b = (v - Math.round(v)) * 1.5, r = hypot(a, b), q = Math.atan2(a, b), frame = ss(0.2, 0.13, abs(g)), bloom = r / (0.16 + 0.05 * cos(6 * q) + 0.02), tip = r / (0.02 + 0.4 * abs(cos(q)) ** 5 * (0.75 + 0.25 * cos(14 * q))), side = hypot(a - 0.17, (abs(b) - 0.2) * 0.8) / 0.075;
      const cut = r < 0.05 ? 1 : r < 0.075 ? 0 : 0.85 + 0.15 * cos(6 * q); return max(frame, ss(1.08, 0.94, bloom) * cut, 0.8 * ss(1.08, 0.94, tip) * ss(1.05, 1.25, bloom), 0.7 * ss(1.1, 0.85, side) * ss(0.25, 0.45, side)); } },
  { id: 'celtic', name: 'Celtic knot', group: 'Decorative', n: 3, h: 1, feat: 0.14, size: 9, depth: 1, f: (x, y) => { let h = 0; // rings that pass over and under each other in turn
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const dx = x - floor(x) - i - 0.5, dy = y - floor(y) - j - 0.5, w = abs(hypot(dx, dy) - 0.62) / 0.1; if (w < 1) h = max(h, ss(1, 0.75, w) * (0.62 + 0.3 * clamp(-1.4 * sin(4 * Math.atan2(dy, dx) - PI), -1, 1)) - 0.14 * ss(0.4, 0.15, w)); }
      return h; } },
  { id: 'seigaiha', name: 'Japanese waves', group: 'Decorative', n: 4, h: 1, feat: 0.12, size: 9, depth: 0.7, f: (x, y) => { const Y = y * 4; for (let k = floor(Y) - 2; k <= floor(Y); k++) { const cx = x - (mod(k, 2) ? 0.5 : 0), d = hypot(cx - Math.round(cx), (Y - k) / 4) / 0.5; if (d < 1) return ss(0, 0.22, abs(fr(d * 3.5 + 0.5) - 0.5) * 2 - 0.12) * (0.8 + 0.2 * d); } return 0; } },
  { id: 'mosaic', name: 'Mosaic', group: 'Decorative', n: 6, h: 1, feat: 0.14, size: 4.5, depth: 0.7, f: (x, y) => { const ix = floor(x), iy = floor(y); let h = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const a = id(ix + i, 6), b = id(iy + j, 6), q = (hash(a, b, 361) - 0.5) * 0.24, u = x - ix - i - 0.5, v = y - iy - j - 0.5, c = cos(q), s = sin(q), X = u * c + v * s, Y = v * c - u * s, e = 0.47 - max(abs(X) + 0.07 * hash(a, b, 362), abs(Y) + 0.07 * hash(a, b, 363)); if (e > 0) h = max(h, ss(0, 0.05, e) * (0.62 + 0.3 * hash(a, b, 364) + 0.3 * X * (hash(a, b, 365) - 0.5))); } return h; } },
];

for (const p of LIST) p.random = ['facets', 'linen', 'leather', 'wood', 'bark', 'stone', 'cracked', 'ripples', 'brick', 'cobble', 'shingle', 'planks', 'hammered', 'layers', 'fine', 'crystal', 'quartz', 'voronoi', 'bubbles', 'circuit', 'denim', 'fur', 'coral', 'endgrain', 'lava', 'ice', 'mosaic'].includes(p.id);
for (const p of LIST) p.crisp = ['crystal', 'quartz', 'facets', 'pyramid', 'diamond'].includes(p.id); // flat facets with real edges

const cache = new Map();
// -> {w, h, data: Float32Array 0..1, aspect: tile height / width}. seed and wide only matter for patterns marked random.
function tile(name, w = 512, seed = 0, wide = 1) {
  const p = LIST.find(q => q.id === name) || LIST[0]; if (!p.random) { seed = 0; wide = 1; }
  const key = [name, w, seed, wide].join();
  if (cache.has(key)) return cache.get(key);
  SEED = seed; WIDE = wide; tables.clear();
  const h = Math.max(4, Math.round(w * p.h / 4) * 4), d = new Float32Array(w * h);
  let lo = Infinity, hi = -Infinity;
  for (let j = 0, o = 0; j < h; j++) for (let i = 0; i < w; i++, o++) {
    const v = d[o] = p.f((i + 0.5) / w * p.n * wide, (j + 0.5) / h * p.n * p.h * wide);
    if (v < lo) lo = v; if (v > hi) hi = v;
  }
  for (let i = 0; i < d.length; i++) d[i] = (d[i] - lo) / (hi - lo);
  const t = { w, h, data: d, aspect: p.h };
  if (cache.size > 80) cache.delete(cache.keys().next().value);
  cache.set(key, t);
  return t;
}

// gaussian-like blur; wrap = tile repeats
function blur(t, r, wrap = true) {
  if (r < 0.5) return t;
  let { w, h } = t, src = t.data, k = Math.max(1, Math.round(r * 0.6));
  for (let pass = 0; pass < 3; pass++) for (const horiz of [true, false]) {
    const dst = new Float32Array(w * h), N = horiz ? w : h, M = horiz ? h : w, st = horiz ? 1 : w, sm = horiz ? w : 1;
    const at = i => wrap ? mod(i, N) : clamp(i, 0, N - 1);
    for (let m = 0; m < M; m++) {
      let s = 0; const o = m * sm;
      for (let i = -k; i <= k; i++) s += src[o + at(i) * st];
      for (let i = 0; i < N; i++) { dst[o + i * st] = s / (2 * k + 1); s += src[o + at(i + k + 1) * st] - src[o + at(i - k) * st]; }
    }
    src = dst;
  }
  return { w, h, data: src, aspect: t.aspect };
}

const PLAIN = { id: 'plain', name: 'Color only', group: 'All', n: 1, h: 1, feat: 1, size: 5, depth: 0.4 }; // no relief at all: just paints the area
root.Patterns = { LIST, tile, blur, get: id => id === 'plain' ? PLAIN : LIST.find(p => p.id === id) };
})(typeof self !== 'undefined' ? self : globalThis);
