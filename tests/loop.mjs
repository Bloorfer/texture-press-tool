// bodies with an opening: a cut has to go through every place that still holds the two sides together
import { cut, C, J } from './joints.mjs';
let bad = 0; const ok = (v, t) => { console.log(v ? '  ok  ' : '  FAIL', t); if (!v) bad++; };

function torus(R, r, n = 72, m = 36, sx = 1) { const P = [], T = []; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i / n * 2 * Math.PI, b = j / m * 2 * Math.PI; P.push((R + r * Math.cos(b)) * Math.cos(a) * sx, (R + r * Math.cos(b)) * Math.sin(a), r + r * Math.sin(b)); const q = (x, y) => (x % n) * m + y % m; T.push(q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j), q(i + 1, j + 1), q(i, j + 1)); } return [P, T]; }
const [P, T] = torus(30, 9);
for (const kind of ['pins', 'plain', 'rings', 'hinge']) for (const [name, p, n] of [['across the opening', [0, 30, 18], [1, 0, 0]], ['off center', [12, 28, 18], [1, 0, 0]], ['at an angle', [0, 30, 18], [.9, .3, 0]]]) {
  const r = await J.apply(Float64Array.from(P), Uint32Array.from(T), [cut(p, n, kind, { gap: .45, size: .5 })], .4), q = r.report[0], k = C.check(r.T, r.P.length / 3);
  ok(q.ok && q.through === 2 && q.A !== q.B && !k.open && !k.tangled, `${kind} ${name}: ${JSON.stringify({ ok: q.ok, why: q.why, through: q.through, scraps: q.scraps, bend: q.bend, bodies: r.bodies, pins: r.pins, open: k.open })}`);
}
{ // one side of the ring only: the line there ends at the opening, the cut still parts the model
  const Pf = Float64Array.from(P), Tf = Uint32Array.from(T), c = cut([0, 30, 18], [1, 0, 0], 'pins', { gap: .25, size: .15 }), a = await J.apply(Pf, Tf, [c], .4);
  for (let i = 0; i < Pf.length; i++) Pf[i] *= 2; J.forget(); const b = await J.apply(Pf, Tf, [{ ...c, p: c.p.map(v => v * 2) }], .4); ok(a.report[0].ok && b.report[0].ok, 'cut again after scaling in place');
}
console.log(bad ? 'loop FAILED' : 'ALL PASS'); process.exit(bad ? 1 : 0);
