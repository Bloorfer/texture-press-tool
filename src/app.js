import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';

const $ = id => document.getElementById(id), P = self.Patterns, { min, max, sqrt, round, hypot } = Math;
const clamp = (x, a, b) => min(b, max(a, x));
const COLORS = [[47, 91, 234], [212, 60, 34], [18, 128, 88], [138, 72, 212], [190, 40, 116], [0, 118, 146], [146, 104, 0], [92, 98, 116]];
const hex = c => '#' + c.map(x => x.toString(16).padStart(2, '0')).join(''), rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const css = c => `rgb(${c})`;
const CAP = 3e6;

/* ---------- state ---------- */
const newZone = (id = 'diamond', scale = 1) => { const p = P.get(id); return { src: { kind: 'pattern', id }, size: +(p.size * scale).toFixed(2), depth: p.depth, mode: 'raise', angle: 0, soft: 0, seed: 0, invert: false, dx: 0, dy: 0, wrap: 'auto', axis: 'auto', border: 0.8, blend: true, edges: true, undersides: false, repeat: 'once', stamp: null, color: null, low: null, two: false, level: 0.5 }; };
let S = { zones: [newZone()], on: 0, sel: new Uint8Array(0), strokes: [], angleTol: 32, pick: null, paint: false, base: '#d8d5dc' }; // everything undo covers. pick: areas made by splitting faces
let doc = { name: 'knob', sample: 'knob', buf: null, xform: null };                          // the open model
let prefs = { quality: 0.4, format: 'stl', nozzle: 0.4 };
const images = new Map(); // key -> {w, h, l, a, thumb}
let model = null, token = 0, tool = 'face', sub = false, hover = -1, scale = 1;
const zone = () => S.zones[S.on];
const roll = id => P.get(id).random ? 1 + Math.floor(Math.random() * 9999) : 0; // a version number for patterns that have versions

const undoStack = [], redoStack = [];
const snap = () => ({ zones: structuredClone(S.zones), on: S.on, sel: S.sel, strokes: S.strokes, angleTol: S.angleTol, pick: S.pick, paint: S.paint, base: S.base });
const areaOf = t => S.pick ? S.pick[t] : model.region[t]; // what one click takes
let lastTag = '', lastAt = 0;
function edit(fn, tag = '', more = false) { // more: always part of the step before // sel and strokes are replaced, never changed in place
  const now = performance.now();
  if (!(tag && tag === lastTag && (more || now - lastAt < 1200))) { undoStack.push(snap()); if (undoStack.length > 80) undoStack.shift(); }
  lastTag = tag; lastAt = now; redoStack.length = 0;
  fn(); changed();
}
function step(from, to) { if (!from.length) return; to.push(snap()); const s = from.pop(), seg = s.angleTol !== S.angleTol; S = s; lastTag = ''; cutting = null; if (seg) send({ type: 'segment', angle: S.angleTol }); changed(); }
$('undo').onclick = () => step(undoStack, redoStack);
$('redo').onclick = () => step(redoStack, undoStack);

/* ---------- worker ---------- */
const worker = new Worker(self.TP_ENGINE ? URL.createObjectURL(new Blob([self.TP_ENGINE], { type: 'text/javascript' })) : 'worker.js'); // the offline copy carries its engine inside the page
const send = (m, t) => worker.postMessage({ token, ...m }, t || []);
worker.onerror = e => { e.preventDefault?.(); busy(''); hint('The texture engine did not start. Reload the page to try again.'); };
let flying = 0, queued = false, buildId = 0, dragging = false, exporting = false, thinKey = '', thin = [], stats = null;
worker.onmessage = ({ data: m }) => {
  if (m.type === 'model') { if (m.token === token) gotModel(m); }
  else if (m.type === 'preview') { flying = 0; if (m.token === token) showPreview(m); pump(); }
  else if (m.type === 'split') { if (m.token === token) gotSplit(m); }
  else if (m.type === 'thin') { if (m.token === token) { thin = m.values; issues(); } }
  else if (m.type === 'progress') busy(m.text);
  else if (m.type === 'exported') finishExport(m);
  else if (m.type === 'error') {
    busy(''); console.error(m.during, m.message);
    if (m.during === 'build') { flying = 0; hint(m.message); pump(); }
    else if (m.during === 'export') { exporting = false; $('export').disabled = false; $('est').textContent = m.message; }
    else if (m.during === 'load') { hint(m.message); if (prevDoc) { doc = prevDoc.doc; S = prevDoc.S; token = prevDoc.token; prevDoc = null;  } }
  }
};
const plain = () => ({ zones: S.zones, sel: S.sel, strokes: S.strokes, paint: S.paint });
const highOf = (z, i) => z.color || hex(COLORS[i]), lowOf = z => z.low || S.base, inks = () => [S.base, ...S.zones.flatMap((z, i) => [highOf(z, i), lowOf(z)])];
let sentPick = null; const syncPick = () => { if (S.pick !== sentPick) { sentPick = S.pick; send({ type: 'pick', pick: S.pick }); } };
function covered() { const a = new Float64Array(S.zones.length + 1); if (model) for (let t = 0; t < S.sel.length; t++) a[S.sel[t]] += model.area[t]; const seen = S.strokes; let brush = 0; for (const s of seen) if (s.k) brush += s.r * s.r * 0.6; return { a, sum: a.reduce((x, y, i) => i ? x + y : x, 0) + brush }; }
let area = { a: [0], sum: 0 };
const targetFor = budget => max(prefs.quality, sqrt(area.sum / (0.433 * budget)));
function pump() {
  if (flying || !queued || !model || exporting) return;
  queued = false; flying = 1;
  const budget = dragging ? 110e3 : 650e3;
  syncPick(); send({ type: 'build', id: ++buildId, ...plain(), target: targetFor(budget), cap: max(model.nt * 1.3, budget * 1.6), palette: S.paint ? inks().map(rgb) : [[186, 182, 192], ...COLORS.flatMap(c => [c, c])] });
  if (!dragging) busy('Updating');
}
let settle = 0;
function changed() {
  stale();
  area = covered(); queued = true; render(); pump(); clearTimeout(settle);
  settle = setTimeout(() => { checkThin(); save(); }, 500);
}
function checkThin() {
  if (!model || exporting) return; const need = S.zones.some(z => z.mode !== 'raise' && z.src.id !== 'plain'); if (!need) { thin = []; return issues(); }
  let h = 0; for (let i = 0; i < S.sel.length; i++) h = (Math.imul(h, 31) + S.sel[i]) | 0;
  const key = token + ':' + h + ':' + S.zones.length; if (key === thinKey) return; thinKey = key; send({ type: 'thin', sel: S.sel, zones: S.zones.map((_, i) => i + 1) });
}

/* ---------- opening models ---------- */
let prevDoc = null, pendingState = null;
function openDoc(d, state = null) {
  prevDoc = model ? { doc, S, token } : null; doc = d; pendingState = state; token++; busy('Opening ' + d.name);
  send({ type: 'load', reason: 'open', name: d.name, sample: d.sample, buf: d.buf, xform: d.xform, angle: state ? state.angleTol : 32 });
}
async function openFile(f) {
  if (!f) return;
  if (!/\.(stl|obj|3mf)$/i.test(f.name)) return hint(/\.(png|jpe?g|webp|svg|gif)$/i.test(f.name) ? 'That is an image. Use the Image card to press it into the model.' : 'Open an STL, OBJ or 3MF file. For STEP or F3D, export an STL or 3MF from Fusion first.');
  openDoc({ name: f.name, sample: null, buf: await f.arrayBuffer(), xform: null });
}
$('open').onclick = () => $('file').click();
$('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
$('sample').onchange = e => { const v = e.target.value; if (v) openDoc({ name: v, sample: v, buf: null, xform: null }); e.target.value = ''; };
let depth = 0;
addEventListener('dragenter', e => { e.preventDefault(); depth++; $('drop').hidden = false; });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); depth = 0; $('drop').hidden = true; openFile(e.dataTransfer.files[0]); });

const areaSel = (a, k, base) => { const out = base.slice(); for (let t = 0; t < out.length; t++) if (areaOf(t) === a) out[t] = k; return out; };
const regionSel = (test, k, base) => { const out = base ? base.slice() : new Uint8Array(model.nt); for (let t = 0; t < out.length; t++) if (test(model.region[t], t)) out[t] = k; return out; };
const onBase = t => model.normal[t * 3 + 2] < -0.9 && model.regions[model.region[t]].c?.[2] < model.box.lo[2] + model.box.size[2] * 0.02;
function markHoles() { // closed walls that face their own middle: bores, screw holes, the inside of a vase
  const f = new Float64Array(model.regions.length), p = model.pos, n = model.normal;
  for (let t = 0; t < model.nt; t++) { const R = model.regions[model.region[t]]; if (R.closed) for (let k = 0; k < 3; k++) f[model.region[t]] += ((p[t * 9 + k] + p[t * 9 + 3 + k] + p[t * 9 + 6 + k]) / 3 - R.c[k]) * n[t * 3 + k] * model.area[t]; }
  model.regions.forEach((R, i) => { R.hole = !!R.closed && f[i] < 0; });
}
function gotModel(m) {
  const first = m.reason === 'open'; model = m; busy(''); prevDoc = null; hover = -1; sentPick = null; cutting = null; joinTo = -1;
  buildPicker(); markHoles();
  if (first) {
    undoStack.length = redoStack.length = 0; thinKey = '';
    const big = max(...m.box.size); scale = clamp(big / 45, 0.35, 4);
    if (pendingState && pendingState.sel.length === m.nt) S = { pick: null, paint: false, base: '#d8d5dc', ...pendingState };
    else {
      const id = S.zones[0].src.kind === 'pattern' ? S.zones[0].src.id : 'diamond';
      S = { zones: [{ ...newZone(id, clamp(scale, 0.6, 2)), seed: roll(id) }], on: 0, sel: new Uint8Array(m.nt), strokes: [], angleTol: 32, pick: null, paint: S.paint, base: S.base }; suit(S.zones[0]);
      const face = m.regions.map((r, i) => [r.area * (r.n[2] < -0.9 ? 0.05 : r.hole ? 0.05 : r.kind === 'plane' && r.n[2] > 0.9 ? 0.6 : 1), i]).sort((a, b) => b[0] - a[0])[0][1];
      S.sel = m.regions.length < 2 ? regionSel(() => true, 1) : regionSel(r => r === face, 1);
      if (doc.sample === 'knob') { // show two textures at work
        S.zones = [{ ...newZone('diamond'), border: 0.9 }, { ...newZone('hex'), size: 3.4, depth: 0.6, border: 1 }];
        const top = m.regions.map((r, i) => [r.kind === 'plane' ? r.c[2] : -1e9, i]).sort((a, b) => b[0] - a[0])[0][1]; S.sel = regionSel(r => r === top, 2, S.sel);
      }
    }
    pendingState = null; frameView(); const cards = $('swatches'); cards.scrollTop = 0;
    hint(m.box.size.every(s => s < 7) ? 'This model is tiny. If it was drawn in inches or metres, set File units under Model size and turn.' : lumpy() ? 'Most of this model is one smooth face. Press Split to divide it into parts.' : 'Click a face to texture it. Drag to turn.');
  } else if (m.reason === 'xform') frameView();
  $('name').textContent = doc.sample ? doc.name[0].toUpperCase() + doc.name.slice(1) + ' (sample)' : doc.name;
  changed();
}

/* ---------- 3D view ---------- */
const canvas = $('view'), gl = (() => { try { return new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) { $('hint').textContent = 'This browser could not start 3D graphics. Turn on hardware acceleration in its settings, or try another browser.'; throw e; } })();
gl.setPixelRatio(min(devicePixelRatio, 2)); gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap; gl.toneMapping = THREE.NoToneMapping;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 0.1, 5000); cam.up.set(0, 0, 1);
const orbit = new OrbitControls(cam, canvas); orbit.enableDamping = true; orbit.dampingFactor = 0.18; orbit.zoomToCursor = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8494, 0.95));
const key = new THREE.DirectionalLight(0xffffff, 2.9); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0xffffff, 0.5); scene.add(rim, rim.target);
const world = new THREE.Group(); scene.add(world); // moves the model onto the bed without changing its coordinates
const uHover = { value: -1 }, uTint = { value: new THREE.Color() };
const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 });
mat.onBeforeCompile = s => {
  s.uniforms.uHover = uHover; s.uniforms.uTint = uTint;
  s.vertexShader = 'attribute float reg; varying float vReg;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvReg = reg;');
  s.fragmentShader = 'uniform float uHover; uniform vec3 uTint; varying float vReg;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (abs(vReg - uHover) < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, uTint, 0.42);').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef USE_COLOR_ALPHA\nif (vColor.a < 0.5) normal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));\n#endif');
};
const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
const wire = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color: 0x000000, wireframe: true, transparent: true, opacity: 0.22 })); wire.visible = false; wire.frustumCulled = false;
const orig = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: 0xbab6c0, roughness: 0.5, flatShading: true })); orig.visible = false; orig.castShadow = orig.receiveShadow = true;
world.add(mesh, wire, orig);
const areas = new THREE.Mesh(new THREE.BufferGeometry(), mat); areas.visible = false; areas.frustumCulled = false; areas.castShadow = areas.receiveShadow = true; world.add(areas); // while splitting: every area in its own color
const picker = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()); picker.raycast = acceleratedRaycast; picker.visible = false; world.add(picker);
const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 64), new THREE.MeshBasicMaterial({ depthTest: false, transparent: true })); ring.visible = false; ring.renderOrder = 5; world.add(ring);
const DABS = 3000, dabs = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), DABS); dabs.count = 0; dabs.frustumCulled = false; world.add(dabs);

// the bed: a gold PEI sheet
const bedTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d'); g.fillStyle = '#c99c40'; g.fillRect(0, 0, 1024, 1024);
  const im = g.getImageData(0, 0, 1024, 1024), d = im.data; for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 34; d[i] += n; d[i + 1] += n * 0.9; d[i + 2] += n * 0.6; } g.putImageData(im, 0, 0);
  g.strokeStyle = '#7a5a1c'; for (let i = 0; i <= 10; i++) { g.globalAlpha = i === 5 ? 0.55 : 0.28; g.lineWidth = i === 5 ? 3 : 2; const p = 42 + i * 94; g.beginPath(); g.moveTo(p, 42); g.lineTo(p, 982); g.moveTo(42, p); g.lineTo(982, p); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })();
const bedShape = (() => { const s = new THREE.Shape(), r = 0.045, h = 0.5; s.moveTo(-h + r, -h); s.lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r); s.lineTo(h, h - r); s.quadraticCurveTo(h, h, h - r, h); s.lineTo(-h + r, h); s.quadraticCurveTo(-h, h, -h, h - r); s.lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h); return s; })();
const bedGeo = new THREE.ShapeGeometry(bedShape, 8); { const p = bedGeo.attributes.position, u = bedGeo.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) + 0.5, p.getY(i) + 0.5); }
const bed = new THREE.Mesh(bedGeo, new THREE.MeshStandardMaterial({ map: bedTex, roughness: 0.75 })); bed.receiveShadow = true; scene.add(bed);

let dirty = true; const redraw = () => { dirty = true; };
orbit.addEventListener('change', redraw);
function resize() { const w = $('stage').clientWidth, h = $('stage').clientHeight; if (!w || !h) return; gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); redraw(); }
new ResizeObserver(resize).observe($('stage')); resize();
(function loop() {
  requestAnimationFrame(loop); orbit.update(); if (!dirty) return; dirty = false;
  const r = orbit.target.distanceTo(cam.position), right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3(0, 0, 1), back = new THREE.Vector3().subVectors(cam.position, orbit.target).setZ(0); if (back.lengthSq() < 1e-6) back.set(0, -1, 0); back.normalize();
  const c = world.userData.center || orbit.target, R = world.userData.r || r; // light rakes in from the upper left of the view, so relief always shows
  key.target.position.copy(c); key.position.copy(c).addScaledVector(right, -R * 2.4).addScaledVector(up, R * 1.75).addScaledVector(back, R * 0.8);
  rim.target.position.copy(c); rim.position.copy(c).addScaledVector(right, R * 2).addScaledVector(up, R * 0.5).addScaledVector(back, R * 0.6);
  gl.render(scene, cam);
})();

function frameView(dir) {
  const b = model.box, c = [0, 1, 2].map(k => (b.lo[k] + b.hi[k]) / 2), r = hypot(...b.size) / 2 || 1;
  world.position.set(-c[0], -c[1], -b.lo[2]); world.userData = { center: new THREE.Vector3(0, 0, b.size[2] / 2), r };
  const side = max(60, Math.ceil(max(b.size[0], b.size[1]) * 1.75 / 20) * 20); bed.scale.set(side, side, 1); bed.position.z = -r * 0.002;
  const s = key.shadow.camera, q = r * 1.9; s.left = s.bottom = -q; s.right = s.top = q; s.near = 0.1; s.far = r * 8; s.updateProjectionMatrix(); key.shadow.normalBias = r * 0.004; key.shadow.bias = -0.0004;
  const d = new THREE.Vector3(...(dir || [0.55, -1, 0.72])).normalize(), fov = cam.fov * Math.PI / 360, fit = r / Math.sin(Math.atan(Math.tan(fov) * min(1, cam.aspect))) * 1.12;
  orbit.target.set(0, 0, b.size[2] / 2); cam.position.copy(orbit.target).addScaledVector(d, fit); cam.near = r / 60; cam.far = fit + r * 40; cam.updateProjectionMatrix(); orbit.minDistance = r * 0.1; orbit.maxDistance = fit * 4; orbit.update(); redraw();
}
$('vFit').onclick = () => frameView(); $('vTop').onclick = () => frameView([0, -0.001, 1]); $('vFront').onclick = () => frameView([0, -1, 0.02]);
$('vMesh').onclick = () => { wire.visible = !wire.visible; $('vMesh').setAttribute('aria-pressed', wire.visible); redraw(); };
const showOrig = v => { orig.visible = v; mesh.visible = !v && tool !== 'split'; areas.visible = !v && tool === 'split'; wire.visible = !v && tool !== 'split' && $('vMesh').getAttribute('aria-pressed') === 'true'; redraw(); };
{ const b = $('vOrig'); b.onpointerdown = () => showOrig(true); for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(e, () => showOrig(false)); b.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') showOrig(true); }; b.onkeyup = () => showOrig(false); }

function buildPicker() {
  for (const m of [picker, orig]) m.geometry.dispose();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(model.pos, 3)); g.boundsTree = new MeshBVH(g); picker.geometry = g;
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(model.pos, 3)); orig.geometry = o;
}
function showPreview(m) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(m.col, 4, true)); g.setAttribute('reg', new THREE.BufferAttribute(m.reg, 1)); g.setIndex(new THREE.BufferAttribute(m.idx, 1));
  { const c = m.col; for (let i = 0; i < c.length; i++) if (i % 4 < 3) c[i] = LIN[c[i]]; }
  mesh.geometry.dispose(); mesh.geometry = wire.geometry = g; if (!painting) dabs.count = 0;
  stats = m.stats; if (!queued && !exporting) busy(''); redraw(); readout(); issues(); estimate();
  document.documentElement.dataset.ready = m.id;
}
const LIN = Array.from({ length: 256 }, (_, i) => { const x = i / 255; return round(255 * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); });

/* ---------- pointing ---------- */
const ray = new THREE.Raycaster(); ray.firstHitOnly = true;
function hit(x, y, ndc) {
  if (!model) return null; const r = canvas.getBoundingClientRect();
  ray.setFromCamera(ndc ? new THREE.Vector2(x, y) : new THREE.Vector2((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2), cam);
  const h = ray.intersectObject(picker, false)[0]; if (!h) return null;
  const t = Math.floor(picker.geometry.index.array[h.faceIndex * 3] / 3), p = world.worldToLocal(h.point.clone());
  return { t, r: areaOf(t), face: model.region[t], p: [p.x, p.y, p.z], n: [model.normal[t * 3], model.normal[t * 3 + 1], model.normal[t * 3 + 2]] };
}
const brushR = () => { const d = hypot(...model.box.size); return d * 0.008 * 30 ** ($('brush').value / 100); };
function setHover(r) { if (r !== hover) { hover = uHover.value = r; redraw(); } }
function moveRing(h) { ring.visible = tool === 'brush' && !!h; if (ring.visible) { ring.position.set(...h.p); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...h.n)); ring.scale.setScalar(brushR()); ring.material.color.set(sub ? 0x1f1b24 : css(COLORS[S.on])); } redraw(); }
let down = null, painting = false, dabbed = null;
canvas.addEventListener('pointerdown', e => {
  if (e.button) return; const h = hit(e.clientX, e.clientY); down = { x: e.clientX, y: e.clientY, moved: false, h };
  if (tool === 'split' && how === 'line' && h && e.isPrimary) { line = { h, x: e.clientX, y: e.clientY }; orbit.enabled = false; canvas.setPointerCapture(e.pointerId); }
  if (tool === 'brush' && h && e.isPrimary) { painting = true; dabbed = []; orbit.enabled = false; canvas.setPointerCapture(e.pointerId); dab(h, e.shiftKey); }
}, true);
canvas.addEventListener('pointermove', e => {
  if (down && hypot(e.clientX - down.x, e.clientY - down.y) > 5) down.moved = true;
  if (line) return drawLine(e);
  if (e.buttons && !painting) { setHover(-1); ring.visible = false; return; }
  const h = hit(e.clientX, e.clientY);
  if (painting) { if (h) { const l = dabbed[dabbed.length - 1], gap = brushR() * 0.35, d = l ? hypot(h.p[0] - l.x, h.p[1] - l.y, h.p[2] - l.z) : gap; if (d >= gap) dab(h, e.shiftKey); } moveRing(h); return; }
  if (e.pointerType === 'mouse') { setHover(tool !== 'brush' && h ? h.r : -1); uTint.value.setRGB(...(sub || e.shiftKey ? [0.05, 0.04, 0.06] : COLORS[S.on].map(c => (c / 255) ** 2.2))); moveRing(h); canvas.style.cursor = tool === 'brush' ? (h ? 'none' : 'grab') : h ? 'pointer' : 'grab'; }
});
canvas.addEventListener('pointerleave', () => { setHover(-1); ring.visible = false; redraw(); });
function dab(h, shift) {
  dabbed.push({ k: sub || shift ? 0 : S.on + 1, x: h.p[0], y: h.p[1], z: h.p[2], r: brushR(), n: h.n, t: h.t });
  if (dabs.count < DABS) { const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...h.n)), r = brushR() * 0.85, lift = zone().depth * 1.05; m.compose(new THREE.Vector3(h.p[0] + h.n[0] * lift, h.p[1] + h.n[1] * lift, h.p[2] + h.n[2] * lift), q, new THREE.Vector3(r, r, r)); dabs.setMatrixAt(dabs.count++, m); dabs.instanceMatrix.needsUpdate = true; dabs.material.color.set(sub || shift ? 0xbab6c0 : css(COLORS[S.on])); }
  redraw();
}
const endPaint = () => { painting = false; orbit.enabled = true; if (dabbed?.length) { const d = dabbed; dabbed = null; edit(() => { S.strokes = [...S.strokes, ...d]; }); } };
canvas.addEventListener('pointerup', e => {
  const d = down; down = null; if (line) return endLine(e); if (painting) return endPaint();
  if (!d || d.moved || !d.h || e.button) return; const h = d.h;
  if (tool === 'place') return placeAt(h);
  if (tool === 'split') return splitAt(h);
  if (tool !== 'face') return;
  const k = sub || e.shiftKey ? 0 : S.on + 1, had = S.sel[h.t] === k, to = had && k ? 0 : k; // a second click on the same face takes it off
  edit(() => { S.sel = areaSel(h.r, to, S.sel); S.strokes = S.strokes.filter(s => areaOf(s.t) !== h.r); });
});
canvas.addEventListener('pointercancel', () => { down = null; if (line) { line = null; orbit.enabled = true; $('cutLine').toggleAttribute('hidden', true); } if (painting) endPaint(); });

function setTool(t) { tool = t; joinTo = -1; $('splitBar').hidden = t !== 'split'; $('mAdd').hidden = $('mSub').hidden = t === 'split'; showOrig(false); if (t === 'split') paintAreas(); for (const [id, v] of [['tFace', 'face'], ['tSplit', 'split'], ['tBrush', 'brush']]) $(id).setAttribute('aria-pressed', t === v); $('brushSize').hidden = t !== 'brush'; $('place').textContent = t === 'place' ? 'Now click a spot on the model' : 'Place it on the model';
  hint(t === 'split' ? splitHint() : t === 'brush' ? 'Drag on the model to paint. Drag beside it to turn. Hold Shift to erase.' : t === 'place' ? 'Click where the middle should go.' : 'Click a face to texture it. Drag to turn.'); setHover(-1); ring.visible = false; redraw(); }
$('tFace').onclick = $('splitDone').onclick = () => setTool('face'); $('tSplit').onclick = () => setTool('split'); $('tBrush').onclick = () => setTool('brush');
const setSub = v => { sub = v; $('mAdd').setAttribute('aria-pressed', !v); $('mSub').setAttribute('aria-pressed', v); };
$('mAdd').onclick = () => setSub(false); $('mSub').onclick = () => setSub(true);
$('place').onclick = () => setTool(tool === 'place' ? 'face' : 'place');
function placeAt(h, quiet) {
  const R = model.regions[h.face], fn = () => { const z = zone(), k = S.on + 1; z.stamp = { p: h.p, n: R.kind === 'plane' ? R.n : h.n }; z.dx = z.dy = 0; S.sel = areaSel(h.r, k, S.sel.map(v => v === k ? 0 : v)); S.strokes = S.strokes.filter(s => s.k !== k); };
  if (quiet) fn(); else { edit(fn); setTool('face'); }
}
function autoPlace() { // the middle of what is already covered, as seen now
  const k = S.on + 1, hits = []; for (let y = -0.9; y <= 0.9; y += 0.06) for (let x = -0.9; x <= 0.9; x += 0.06) { const h = hit(x, y, true); if (h) hits.push(h); }
  const mine = hits.filter(h => S.sel[h.t] === k), use = mine.length > 4 ? mine : hits; if (!use.length) return;
  const count = new Map(); for (const h of use) count.set(h.r, (count.get(h.r) || 0) + 1); const r = [...count].sort((a, b) => b[1] - a[1])[0][0], on = use.filter(h => h.r === r), R = model.regions[on[0].face];
  const c = [0, 1, 2].map(i => on.reduce((s, h) => s + h.p[i], 0) / on.length), h = on.sort((a, b) => hypot(...a.p.map((v, i) => v - c[i])) - hypot(...b.p.map((v, i) => v - c[i])))[0];
  placeAt(R.kind === 'plane' && !S.pick ? { ...h, p: R.c } : h, true);
}
$('quick').onclick = e => { const q = e.target.dataset.q; if (!q || !model) return; const k = S.on + 1;
  edit(() => { if (q === 'none') { S.sel = S.sel.map(v => v === k ? 0 : v); S.strokes = S.strokes.filter(s => s.k !== k); return; }
    const nz = r => model.regions[r].n[2], side = r => { const R = model.regions[r]; return R.hole ? false : R.kind === 'plane' ? Math.abs(nz(r)) < 0.5 : R.closed ? true : Math.abs(nz(r)) < 0.7; };
    S.strokes = q === 'all' ? [] : S.strokes; S.sel = S.sel.map((v, t) => { const r = model.region[t], yes = q === 'all' || (q === 'nobase' ? !onBase(t) : q === 'top' ? model.normal[t * 3 + 2] > 0.7 : side(r) && Math.abs(model.normal[t * 3 + 2]) < 0.9); return yes && (!v || v === k || S.zones.length === 1) ? k : v === k ? 0 : v; }); }); };

/* ---------- panel ---------- */
const hint = t => { $('hint').textContent = t; };
const busy = t => { $('busy').hidden = !t; $('busy').lastElementChild.textContent = t; };
const fmt = x => Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2);
const nameOf = z => z.src.kind === 'pattern' ? P.get(z.src.id).name : z.src.kind === 'text' ? '“' + (t => t.length > 20 ? t.slice(0, 19).trim() + '…' : t)(z.src.text.trim().replace(/\s+/g, ' ')) + '”' : 'Image';
let group = 'All';
const GROUPS = ['All', ...new Set(P.LIST.map(p => p.group))];
$('groups').append(...GROUPS.map(g => { const b = document.createElement('button'); b.textContent = g; b.onclick = () => { group = g; render(); }; return b; }));

const card = (label, onclick) => { const b = document.createElement('button'); b.className = 'card'; b.setAttribute('role', 'option'); const n = document.createElement('span'); n.className = 'name'; n.textContent = label; b.append(n); b.onclick = onclick; return b; };
const cards = new Map();
function drawSwatch(c, p, rgb, seed = 0) { // a small lit sample of the real height map
  const w = c.width, h = c.height, t = P.tile(p.id, 128, seed), g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data, reps = max(3, min(p.n, 5)), s = reps / p.n * t.w / w, at = (x, y) => t.data[((y % t.h + t.h) % t.h) * t.w + ((x % t.w + t.w) % t.w)], k = t.w / p.n * p.depth / p.size * 0.5;
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const i = Math.floor(x * s), j = Math.floor((h - y) * s), dx = (at(i + 1, j) - at(i - 1, j)) * k, dy = (at(i, j + 1) - at(i, j - 1)) * k, l = sqrt(dx * dx + dy * dy + 1), v = max(0, (dx * 0.62 - dy * 0.66 + 0.62) / l) * 1.05 + 0.24 + at(i, j) * 0.12, sp = max(0, (dx * 0.35 - dy * 0.38 + 0.86) / l) ** 24 * 26; for (let q = 0; q < 3; q++) d[o + q] = rgb[q] * v + sp; d[o + 3] = 255; }
  g.putImageData(im, 0, 0);
}
{
  const box = $('swatches');
  const ic = card('Your image', () => { const z = zone(); if (z.src.kind === 'image') return; $('imgFile').click(); }); ic.insertAdjacentHTML('beforeend', '<span class="ico"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 17 5-5 4 4 3-3 4 4"/><circle cx="15.5" cy="9.5" r="1.3"/></svg></span>');
  const tc = card('Your text', () => { if (zone().src.kind !== 'text') useText({ text: 'GRIP', font: 'cond', align: 'center', gap: 1 }, true); }); tc.insertAdjacentHTML('beforeend', '<span class="ico"><b>Aa</b></span>');
  const pc = card('Color only', () => edit(() => { const z = zone(); z.src = { kind: 'pattern', id: 'plain' }; z.seed = 0; z.stamp = null; if (!z.color) z.color = highOf(z, S.on); startPaint(); })); pc.insertAdjacentHTML('beforeend', '<span class="ico"><span class="drops"><i style="background:#e8862e"></i><i style="background:#d4c23a"></i><i style="background:#3f8fb5"></i></span></span>');
  cards.set('plain', pc); cards.set('image', ic); cards.set('text', tc); box.append(ic, tc, pc);
  for (const p of P.LIST) { const b = card(p.name, () => edit(() => { const z = zone(), was = z.src.kind === 'pattern' && z.src.id !== 'plain' ? P.get(z.src.id) : null, f = was ? clamp(z.size / was.size, 0.4, 3) : clamp(scale, 0.6, 2), g = was ? clamp(z.depth / was.depth, 0.4, 2.5) : 1; z.src = { kind: 'pattern', id: p.id }; z.seed = roll(p.id); suit(z); z.size = +(p.size * f).toFixed(2); z.depth = +(p.depth * g).toFixed(2); if (!was) { z.invert = false; z.stamp = null; } })); const c = document.createElement('canvas'); c.width = 120; c.height = 96; b.append(c); b.dataset.group = p.group; cards.set(p.id, b); box.append(b); }
  const todo = [...P.LIST]; (function next() { const end = performance.now() + 12; while (todo.length && performance.now() < end) { const p = todo.shift(); drawSwatch(cards.get(p.id).lastElementChild, p, [176, 171, 184]); } if (todo.length) setTimeout(next, 8); })();
}

const ctls = [];
const turned = a => a > 180 || a < -180 ? ((a + 180) % 360 + 360) % 360 - 180 || 0 : a; // 270 typed in is the same as -90
$('turns').onclick = e => { const by = +e.target.dataset.by; if (by) edit(() => { const a = turned(zone().angle + by); zone().angle = a === -180 ? 180 : a; }); };
for (const el of document.querySelectorAll('.ctl')) {
  const d = el.dataset, id = 'c-' + (d.k || d.g), lo = +d.min, hi = +d.max, log = !!d.log, pct = !!d.pct, k = d.k;
  const lab = document.createElement('label'); lab.textContent = d.label; lab.htmlFor = id;
  const r = Object.assign(document.createElement('input'), { type: 'range', id, min: 0, max: 1000, step: 1 }), wrap = document.createElement('span'), n = Object.assign(document.createElement('input'), { type: 'number', id: id + '-n', step: 'any' });
  n.setAttribute('aria-label', d.label + ' in ' + (d.unit === '°' ? 'degrees' : d.unit === '%' ? 'percent' : d.unit)); wrap.className = 'num'; wrap.append(n, d.unit); el.append(lab, r, wrap);
  const to = v => log ? Math.log(max(v, lo) / lo) / Math.log(hi / lo) * 1000 : (v - lo) / (hi - lo) * 1000, from = x => { let v = log ? lo * (hi / lo) ** (x / 1000) : lo + (hi - lo) * x / 1000; if (d.step) v = round(v / d.step) * d.step; else if (!pct) v = +v.toPrecision(v < 1 ? 2 : 3); return +v.toFixed(3); };
  const get = () => k ? zone()[k] : S[d.g];
  const set = (v, tag) => { if (!isFinite(v)) return; if (k === 'angle') v = turned(v); v = clamp(v, k === 'size' || k === 'dx' || k === 'dy' ? (k === 'size' ? 0.2 : -500) : lo, k === 'size' ? 400 : k === 'dx' || k === 'dy' ? 500 : k === 'depth' ? 20 : hi); if (v === get()) return; if (k) edit(() => { zone()[k] = v; }, tag); else edit(() => { S.angleTol = v; S.pick = null; cutting = null; send({ type: 'segment', angle: v }); }, tag); };
  r.oninput = () => { dragging = !!k; set(from(+r.value), id); }; r.onchange = () => { if (dragging) { dragging = false; queued = true; pump(); } };
  n.onchange = () => { set(pct ? n.value / 100 : +n.value, ''); render(); };
  ctls.push(() => { const v = get(); if (document.activeElement !== r || !dragging) r.value = to(v); if (document.activeElement !== n) n.value = pct ? round(v * 100) : +v.toFixed(2); });
}
const seg = (id, get, set) => { $(id).onclick = e => { const v = e.target.dataset.v; if (v !== undefined) set(v); }; for (const b of $(id).children) b.setAttribute('role', 'radio'); ctls.push(() => { for (const b of $(id).children) b.setAttribute('aria-checked', String(get()) === b.dataset.v); }); };
seg('mode', () => zone().mode, v => edit(() => { zone().mode = v; }));
seg('repeat', () => zone().repeat, v => edit(() => { const z = zone(); z.repeat = v; if (v === 'once') { if (!z.stamp) autoPlace(); } }));
seg('quality', () => prefs.quality, v => { prefs.quality = +v; changed(); });
for (const id of ['blend', 'invert', 'edges', 'undersides']) { $(id).onchange = e => edit(() => { zone()[id] = e.target.checked; }); ctls.push(() => { $(id).checked = zone()[id] ?? id === 'blend'; }); } // models saved before Blend existed get it too
for (const id of ['wrap', 'axis']) { $(id).onchange = e => edit(() => { zone()[id] = e.target.value; }); ctls.push(() => { $(id).value = zone()[id]; }); }
const setSeed = v => { if (zone().src.kind === 'pattern' && P.get(zone().src.id).random) edit(() => { zone().seed = v; }); };
$('shuffle').onclick = () => setSeed(roll(zone().src.id));
$('seed').onchange = e => { setSeed(clamp(round(+e.target.value) || 0, 0, 99999)); render(); };
ctls.push(() => { const z = zone(), p = z.src.kind === 'pattern' && P.get(z.src.id), on = !!p && p.random, seed = z.seed || 0; $('version').hidden = !on; if (!on) return; if (document.activeElement !== $('seed')) $('seed').value = seed;
  const c = cards.get(p.id).lastElementChild; if ((c.dataset.seed || '0') !== String(seed)) { c.dataset.seed = seed; drawSwatch(c, p, [176, 171, 184], seed); } });
$('nozzle').onchange = e => { prefs.nozzle = +e.target.value; issues(); save(); };
$('format').onchange = e => { prefs.format = e.target.value; estimate(); issues(); save(); };

function render() {
  const z = zone(), c = COLORS[S.on], own = z.src.kind !== 'pattern';
  document.documentElement.style.setProperty('--zone', css(c));
  const tabs = S.zones.map((q, i) => { const b = document.createElement('button'); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', i === S.on); b.style.setProperty('--c', S.paint ? highOf(q, i) : css(COLORS[i])); b.append(document.createElement('i'), nameOf(q)); b.onclick = () => { S.on = i; render(); save(); }; return b; });
  if (S.zones.length < COLORS.length) { const b = document.createElement('button'); b.className = 'add'; b.textContent = 'Add texture'; b.onclick = () => { edit(() => { const used = S.zones.map(q => q.src.id), id = ['hex', 'leather', 'carbon', 'wood', 'ribs', 'dots', 'waves'].find(q => !used.includes(q)); S.zones.push({ ...newZone(id, clamp(scale, 0.6, 2)), seed: roll(id) }); S.on = S.zones.length - 1; suit(zone()); }); setSub(false); setTool('face'); hint('Click the faces for this texture.'); }; tabs.push(b); }
  if (S.zones.length > 1) { const b = document.createElement('button'); b.className = 'add'; b.textContent = 'Delete'; b.onclick = () => edit(() => { const k = S.on + 1; S.zones.splice(S.on, 1); S.sel = S.sel.map(v => v === k ? 0 : v > k ? v - 1 : v); S.strokes = S.strokes.filter(s => s.k !== k).map(s => s.k > k ? { ...s, k: s.k - 1 } : s); S.on = max(0, S.on - 1); }); tabs.push(b); }
  $('zones').replaceChildren(...tabs);
  for (const b of $('groups').children) b.setAttribute('aria-pressed', b.textContent === group);
  const cur = own ? z.src.kind : z.src.id;
  for (const [id, b] of cards) { b.setAttribute('aria-selected', id === cur); b.hidden = group !== 'All' && !!b.dataset.group && b.dataset.group !== group; }
  const flat = z.src.id === 'plain'; $('sliders').hidden = $('fit').hidden = flat;
  $('own').hidden = !own; $('textBox').hidden = z.src.kind !== 'text'; $('imgPick').hidden = z.src.kind !== 'image'; $('place').hidden = !own || z.repeat !== 'once';
  if (z.src.kind === 'text' && document.activeElement !== $('txt')) { $('txt').value = z.src.text; } if (z.src.kind === 'text') { $('font').value = z.src.font; $('gap').value = String(z.src.gap || 1); $('align').hidden = $('gapBox').hidden = linesOf(z.src.text).length < 2; }
  document.querySelector('label[for=c-size]').textContent = own ? 'Width' : 'Size';
  $('wrap').disabled = own && z.repeat === 'once'; $('axisLine').hidden = !['around', 'flat'].includes(z.wrap) || $('wrap').disabled;
  for (const f of ctls) f();
  $('nozzle').value = String(prefs.nozzle); $('format').value = prefs.format; $('undo').disabled = !undoStack.length; $('redo').disabled = !redoStack.length;
  if (model) { const a = area.a[S.on + 1], brushed = S.strokes.some(s => s.k === S.on + 1); $('cover').textContent = a ? (a / 100).toFixed(a < 1000 ? 1 : 0) + ' cm²' + (brushed ? ' + brushed' : '') : brushed ? 'Brushed area' : 'Nothing chosen yet'; }
  issues(); estimate();
}
function readout() { if (!model || !stats) return; const a = model.box.size, b = stats.box.size, t = s => s.map(x => +x.toFixed(1)).join(' × '); $('dims').textContent = t(a) === t(b) ? t(a) + ' mm' : t(a) + ' → ' + t(b) + ' mm'; }
function issues() {
  if (!model) return; const out = [], z = zone(), flat = z.src.id === 'plain', noz = prefs.nozzle, add = (w, text, act, fn) => { const li = document.createElement('li'), d = document.createElement('div'); if (w) li.className = 'w'; d.textContent = text; if (act) { const b = document.createElement('button'); b.textContent = act; b.onclick = fn; d.append(b); } li.append(d); out.push(li); };
  if (model.open || model.tangled) add(1, `The original file is not a closed solid (${(model.open + model.tangled).toLocaleString()} bad edges). The texture will still work, but let your slicer repair the result.`);
  else add(0, 'Watertight: the mesh stays closed with this texture.');
  if (model.notes.length) add(0, 'Some faces in the file were inside out. They have been turned the right way.');
  if (!area.sum) add(1, 'Nothing is covered yet. Click a face on the model.');
  else {
    if (z.src.kind === 'pattern') { const p = P.get(z.src.id), f = p.feat * z.size; if (flat); else if (f < noz * 0.99) { const need = Math.ceil(noz / p.feat * 10) / 10; add(1, `The finest detail is about ${fmt(f)} mm, thinner than a ${noz} mm nozzle can print.`, `Set size to ${need} mm`, () => edit(() => { zone().size = need; })); } else add(0, `Detail of about ${fmt(f)} mm suits a ${noz} mm nozzle.`); }
    if (S.paint) { const used = usedInks(); add(0, used.length < 2 ? 'Prints in one color.' : `Prints in ${used.length} colors.`); if (prefs.format !== '3mf' && used.length > 1) add(1, `${prefs.format.toUpperCase()} files cannot hold colors.`, 'Save as 3MF', () => { prefs.format = '3mf'; render(); save(); }); }
    if (!flat && z.depth < 0.15) add(1, `At ${fmt(z.depth)} mm deep, this will hardly show. Most textures need 0.3 mm or more.`, 'Set depth to 0.3 mm', () => edit(() => { zone().depth = 0.3; }));
    const wall = thin[S.on], bite = flat ? 0 : z.mode === 'cut' ? z.depth : z.mode === 'both' ? z.depth / 2 : 0;
    if (bite && wall != null && wall < 60) { const left = wall - bite; if (left < noz * 2) { add(1, `The thinnest wall here is about ${fmt(wall)} mm, so cutting ${fmt(bite)} mm leaves ${left > 0 ? fmt(left) + ' mm' : 'a hole'}.`, 'Raise it instead', () => edit(() => { zone().mode = 'raise'; })); } else add(0, `Walls keep at least ${fmt(left)} mm behind the texture.`); }
    if (stats && stats.folded > max(40, stats.touched * 0.002)) add(1, 'The texture folds over itself in tight curves. Use less depth or a larger size.');
    const max3 = z.src.kind === 'pattern' && !flat ? z.depth / (P.get(z.src.id).feat * z.size) : 0; if (max3 > 1.6) add(1, 'This is very deep for its size, so it may leave stringy, fragile peaks.');
    if (z.mode === 'raise' && !flat) add(0, `Raising adds up to ${fmt(z.depth)} mm on each textured face. Choose Cut in if the part has to fit something.`);
  }
  $('issues').replaceChildren(...out);
}
function estimate() {
  if (!stats || exporting) return; const ratio = stats.target / prefs.quality, n = min(CAP, stats.nt + stats.touched * (ratio ** 1.1 - 1)), mb = prefs.format === 'stl' ? n * 50 / 1e6 : n * 11.5 / 1e6;
  $('est').textContent = `About ${n >= 1e6 ? (n / 1e6).toFixed(1) + ' million' : (round(n / 1000) || 1) + ' thousand'} triangles, ${mb < 1 ? 'under 1' : round(mb)} MB${n >= CAP ? ' (the limit; detail is eased to fit)' : ''}.`;
}

/* ---------- your own image or text ---------- */
let serial = 0;
function addImage(cv, key) { // canvas -> brightness and opacity maps
  const { width: w, height: h } = cv, d = cv.getContext('2d').getImageData(0, 0, w, h).data, l = new Float32Array(w * h), a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = ((h - 1 - y) * w + x), i = (y * w + x) * 4; l[o] = (d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722) / 255; a[o] = d[i + 3] / 255; }
  images.set(key, { w, h, l, a }); send({ type: 'image', key, w, h, l, a }); return images.get(key);
}
async function useImage(f) {
  if (!f) return; const url = URL.createObjectURL(f), im = new Image();
  try { im.src = url; await im.decode(); } catch { return hint('That image could not be read. Try a PNG or JPG.'); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  const iw = im.naturalWidth || 512, ih = im.naturalHeight || 512, s = min(1, 1024 / max(iw, ih)) * (f.type.includes('svg') ? max(1, 1024 / max(iw, ih)) : 1), c = document.createElement('canvas'); c.width = max(8, round(iw * s)); c.height = max(8, round(ih * s)); c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, c.width, c.height);
  const key = 'i' + Date.now() + '-' + ++serial, m = addImage(c, key); let la = 0, sa = 0, edge = 0, ne = 0; for (let i = 0; i < m.l.length; i++) { la += m.l[i] * m.a[i]; sa += m.a[i]; } for (let x = 0; x < m.w; x++) { edge += m.l[x] + m.l[m.l.length - 1 - x]; ne += 2; }
  const clear = sa < m.a.length * 0.97, dark = clear ? la / (sa || 1) < 0.5 : edge / ne > 0.6; // dark artwork, or a white page behind it: raise the ink
  own({ kind: 'image', key }, dark, min(m.w / m.h, 1));
}
function own(src, invert, wide) {
  edit(() => { const z = zone(), was = z.src.kind; z.src = src; z.invert = invert; if (was === 'pattern') { z.low = null; z.two = false; z.repeat = 'once'; z.angle = 0; z.soft = src.kind === 'text' ? 0.05 : 0.1; z.depth = max(0.6, z.depth); z.stamp = null; }
    if (z.repeat === 'once' && !z.stamp) { autoPlace(); let R = null, on = 0; for (let t = 0; t < S.sel.length; t++) if (S.sel[t] === S.on + 1) { R ||= model.regions[model.region[t]]; on += model.area[t]; } z.size = +clamp(sqrt((on || 400) / (R?.closed ? 3.5 : 1)) * 0.62 * wide, 3, 300).toFixed(1); } });
}
$('imgFile').onchange = e => { useImage(e.target.files[0]); e.target.value = ''; }; $('imgPick').onclick = () => $('imgFile').click();
const FONTS = { cond: '700 200px "Barlow Semi Condensed"', sans: '600 200px Barlow', stencil: '400 200px "Black Ops One"', serif: '700 200px Georgia, serif', mono: '700 200px "Courier New", monospace' };
const linesOf = text => text.replace(/^\s*\n|\s+$/g, '').split('\n').map(t => t.trim());
async function textImage({ text, font, align = 'center', gap = 1 }) {
  try { await document.fonts.load(FONTS[font], text); } catch {}
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), lines = linesOf(text), pad = 20, step = 200 * gap; g.font = FONTS[font];
  const m = lines.map(t => g.measureText(t || ' ')), left = max(...m.map(q => q.actualBoundingBoxLeft)), wide = max(1, ...m.map(q => q.width)), right = max(...m.map(q => q.actualBoundingBoxRight - q.width), 0);
  const top = max(...m.map((q, i) => (lines[i] ? q.actualBoundingBoxAscent : 0) - i * step)), low = max(...m.map((q, i) => (lines[i] ? q.actualBoundingBoxDescent : 0) + i * step)); // measured from the first baseline
  const W = max(0, left) + wide + right + pad * 2, H = top + low + pad * 2, k = min(1, 1500 / max(W, H));
  c.width = max(16, round(W * k)); c.height = max(16, round(H * k)); g.scale(k, k); g.font = FONTS[font]; g.fillStyle = '#fff';
  lines.forEach((t, i) => g.fillText(t, pad + max(0, left) + (wide - m[i].width) * { left: 0, center: 0.5, right: 1 }[align], pad + top + i * step));
  const key = 't:' + font + ':' + (lines.length > 1 ? align + gap + ':' : '') + lines.join('\n'); if (!images.has(key)) addImage(c, key).k = k; return key; // k: pixels per lettering unit
}
async function useText(want, fresh, step) {
  const src = { kind: 'text', ...want, key: await textImage(want) }; if (fresh) return own(src, false, 1.15);
  edit(() => { const z = zone(); if (z.src.kind !== 'text') return; const a = images.get(z.src.key), b = images.get(src.key); if (a && b) z.size = +(z.size * (a.k && b.k ? (b.w / b.k) / (a.w / a.k) : (b.w / b.h) / (a.w / a.h))).toFixed(1); z.src = src; }, step); // letters keep their size
}
const reText = change => { const { text, font, align = 'center', gap = 1 } = zone().src; useText({ text, font, align, gap, ...change }, false, 'text' in change ? 'text' : undefined); }; // typing is one undo step, each other choice its own
$('txt').oninput = e => { if (e.target.value.trim()) reText({ text: e.target.value }); }; $('font').onchange = e => reText({ font: e.target.value }); $('gap').onchange = e => reText({ gap: +e.target.value });
seg('align', () => zone().src.align || 'center', v => reText({ align: v }));

/* ---------- splitting a face into parts ---------- */
let how = 'crease', cutting = null, joinTo = -1, line = null, cuts = 0; // cutting: the split the Parts slider still controls
const lumpy = () => { const all = model.area.reduce((a, b) => a + b, 0); return model.nt > 3000 && !S.pick && model.regions.some(r => r.kind === 'free' && r.area > all * 0.45); };
const splitHint = () => how === 'join' ? (joinTo < 0 ? 'Click the area to keep.' : 'Now click each area to add to it.') : how === 'line' ? 'Start on the area to cut and drag across it. Hold Shift for a level or upright cut.' : cutting ? 'Slide Parts for more or fewer, or click any part to split it again.' : 'Click an area to split it.';
const TONES = Array.from({ length: 97 }, (_, i) => { const c = new THREE.Color().setHSL(i * 0.618034 % 1, 0.5 + (i % 3) * 0.12, 0.52 + (i % 4) * 0.055); return [c.r * 255, c.g * 255, c.b * 255]; });
function paintAreas() {
  if (!model) return; const n = model.nt; let g = areas.geometry;
  if (areas.userData.of !== model.pos) { g.dispose(); g = areas.geometry = new THREE.BufferGeometry(); areas.userData.of = model.pos; const nor = new Float32Array(n * 9); for (let i = 0; i < n * 9; i++) nor[i] = model.normal[((i / 9) | 0) * 3 + i % 3];
    g.setAttribute('position', new THREE.BufferAttribute(model.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 12), 4, true)); g.setAttribute('reg', new THREE.BufferAttribute(new Float32Array(n * 3), 1)); }
  const c = g.attributes.color, r = g.attributes.reg; for (let t = 0; t < n; t++) { const a = areaOf(t), q = a === joinTo ? [25, 20, 30] : TONES[a % 97]; for (let k = 0; k < 3; k++) { const o = (t * 3 + k) * 4; c.array[o] = q[0]; c.array[o + 1] = q[1]; c.array[o + 2] = q[2]; c.array[o + 3] = 255; r.array[t * 3 + k] = a; } }
  c.needsUpdate = r.needsUpdate = true; redraw();
}
const picks = () => S.pick || model.region, fresh = p => { let n = 0; for (let t = 0; t < p.length; t++) if (p[t] > n) n = p[t]; return n + 1; };
const ownArea = a => { const p = picks(), out = []; for (let t = 0; t < p.length; t++) if (p[t] === a) out.push(t); return Int32Array.from(out); };
function splitAt(h) {
  if (how === 'join') { if (joinTo < 0) joinTo = h.r; else if (h.r === joinTo) joinTo = -1; else { const a = h.r, to = joinTo; edit(() => { S.pick = Int32Array.from(picks(), v => v === a ? to : v); }); } hint(splitHint()); return paintAreas(); }
  if (how === 'line') return hint(splitHint());
  const tris = ownArea(h.r); if (tris.length < 2) return hint('This area is a single triangle, so it cannot be split.');
  cutting = { key: ++cuts, tris, before: picks(), first: true }; busy('Finding the parts'); send({ type: 'split', key: cutting.key, how, tris, want: 0 });
}
let wait = 0, wants = 0; // one count in the works at a time
$('parts').oninput = e => { $('partsN').textContent = e.target.value; if (!cutting || cutting.first) return; wants = +e.target.value; if (!wait) askParts(); };
function askParts() { wait = 1; const want = wants; wants = 0; send({ type: 'split', key: cutting.key, how: cutting.how, tris: cutting.tris, want }); }
function gotSplit(m) {
  wait = 0; busy(''); if (!cutting || m.key !== cutting.key) return;
  const { tris, before } = cutting, first = cutting.first; cutting.first = false; cutting.how = m.how;
  if (m.count < 2 && first) { cutting = null; return hint('No parts found here. Try another way of splitting, or draw a line.'); }
  const next = Int32Array.from(before), old = before[tris[0]], base = fresh(before) - 1; for (let i = 0; i < tris.length; i++) next[tris[i]] = m.labels[i] ? base + m.labels[i] : old;
  edit(() => { S.pick = next; }, 'split' + m.key, !first); const s = $('parts'); s.max = m.most; if (first) { s.value = m.count; $('partsN').textContent = m.count; } hint(splitHint());
  if (wants) askParts();
}
function drawLine(e) {
  let x = e.clientX, y = e.clientY; if (e.shiftKey) Math.abs(x - line.x) > Math.abs(y - line.y) ? y = line.y : x = line.x; line.x2 = x; line.y2 = y;
  const r = canvas.getBoundingClientRect(), l = $('cutLine').firstElementChild, dx = x - line.x, dy = y - line.y, q = 3000 / (hypot(dx, dy) || 1); $('cutLine').toggleAttribute('hidden', false);
  for (const [k, v] of [['x1', line.x - r.left - dx * q], ['y1', line.y - r.top - dy * q], ['x2', line.x - r.left + dx * q], ['y2', line.y - r.top + dy * q]]) l.setAttribute(k, v); // the cut runs on past both ends
}
function endLine() {
  const l = line; line = null; orbit.enabled = true; $('cutLine').toggleAttribute('hidden', true); if (l.x2 === undefined || hypot(l.x2 - l.x, l.y2 - l.y) < 12) return hint(splitHint());
  const r = canvas.getBoundingClientRect(), at = (x, y) => new THREE.Vector3((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2, 0.5).unproject(cam).sub(cam.position), n = at(l.x, l.y).cross(at(l.x2, l.y2)).normalize(), o = world.worldToLocal(cam.position.clone()), p = model.pos;
  const tris = ownArea(l.h.r), id = fresh(picks()), next = Int32Array.from(picks()), side = i => (p[i] - o.x) * n.x + (p[i + 1] - o.y) * n.y + (p[i + 2] - o.z) * n.z; let a = 0, b = 0, torn = 0;
  for (const t of tris) { const s = [0, 3, 6].map(k => side(t * 9 + k)), up = s[0] + s[1] + s[2] > 0, w = model.area[t]; if (up) { next[t] = id; a += w; } else b += w; if (min(...s) < 0 && max(...s) > 0) torn += w; }
  if (!a || !b) return hint(torn ? 'This area is made of triangles too large to cut here. Use the Brush instead.' : 'That line misses the area it started on. Drag right across it.');
  cutting = null; edit(() => { S.pick = next; }); hint(torn > (a + b) * 0.12 ? 'Cut, but the edge is rough: this area is made of large triangles. The Brush gives a cleaner edge.' : 'Cut in two. Draw another line, or press Done.');
}
$('unsplit').onclick = () => { if (!S.pick) return; cutting = null; joinTo = -1; edit(() => { S.pick = null; }); hint(splitHint()); };
seg('how', () => how, v => { how = v; joinTo = -1; cutting = null; hint(splitHint()); render(); });
ctls.push(() => { $('partsRow').hidden = !cutting || !['crease', 'angle'].includes(how); $('unsplit').disabled = !S.pick; if (tool === 'split') paintAreas(); });

/* ---------- color ---------- */
const LOOKS = { wood: ['#a9713f', '#6b4324'], bark: ['#7a5a3e', '#3f2d20'], planks: ['#b98a56', '#5e4026'], brick: ['#a8503a', '#cfc8bc'], cobble: ['#8f8d8a', '#4f4d4b'], stone: ['#9a968f', '#5f5c57'], cracked: ['#b58a62', '#5a3f2b'], ripples: ['#dcc08c', '#b8955c'], shingle: ['#6d5a50', '#3b302b'], leather: ['#8a5533', '#54311c'], hammered: ['#b8793f', '#7d4d25'], carbon: ['#3a3c42', '#17181b'], crystal: ['#8fc4d8', '#4d7f99'], quartz: ['#d9c8e8', '#8d6fb0'], scales: ['#4d8c57', '#24492f'], facets: ['#6f8fb8', '#40597c'], knit: ['#c4574e', '#83332d'], linen: ['#d6cbb4', '#a89a7c'], basket: ['#c79d62', '#7f5c30'], plate: ['#a9aeb5', '#6a6f77'], diamond: ['#8c9199', '#50545b'], hex: ['#e0a02c', '#3b3632'], honeycomb: ['#e0a02c', '#8a5a12'] };
const look = z => LOOKS[z.src.id] || ['#7f8792', '#474c55'];
function suit(z) { if (S.paint && z.src.kind === 'pattern' && z.src.id !== 'plain' && !z.mine) [z.color, z.low] = look(z); } // mine: the person picked the color, so it stays
function startPaint() { if (S.paint) return; S.paint = true; for (const z of S.zones) { suit(z); if (!z.color) z.color = '#2b2b30'; } if (prefs.format !== '3mf') { prefs.format = '3mf'; hint('Colors are kept in 3MF files, so the file type is now 3MF.'); } }
const usedInks = () => { const all = inks(), k = new Set(); if (model) { const on = new Set(S.sel); for (const s of S.strokes) if (s.k) on.add(s.k); for (const i of on) { if (!i) { k.add(all[0]); continue; } const z = S.zones[i - 1]; if (!z) continue; k.add(all[2 * i - 1]); if (z.src.id !== 'plain' && (z.two || z.src.kind !== 'pattern')) k.add(all[2 * i]); } if (S.strokes.length && on.has(0)) k.add(all[0]); } return [...k]; };
$('paint').onchange = e => edit(() => { if (e.target.checked) startPaint(); else S.paint = false; });
for (const [id, put] of [['cBase', v => { S.base = v; }], ['cHigh', v => { zone().color = v; zone().mine = true; }], ['cLow', v => { zone().low = v; zone().mine = true; }]]) { $(id).oninput = e => { dragging = true; edit(() => put(e.target.value), id); }; $(id).onchange = () => { dragging = false; queued = true; pump(); }; }
$('two').onchange = e => edit(() => { zone().two = e.target.checked; if (!zone().low) zone().low = look(zone())[1]; });
$('match').onclick = () => edit(() => { const z = zone(); z.mine = false; suit(z); });
ctls.push(() => { const z = zone(), flat = z.src.id === 'plain', art = z.src.kind !== 'pattern'; $('paint').checked = S.paint; $('inks').hidden = !S.paint; $('cBase').value = S.base; $('cHigh').value = highOf(z, S.on); $('cLow').value = lowOf(z); $('two').checked = !!z.two;
  $('twoBox').hidden = flat || art; $('lowBox').hidden = flat || (!art && !z.two); $('levelBox').hidden = flat || art || !z.two; $('match').hidden = flat || art || (!z.mine && z.color === look(z)[0]);
  $('lowBox').lastElementChild.textContent = art ? 'Behind it' : 'Low parts'; const n = usedInks().length; $('inkNote').textContent = n > 1 ? `Your slicer needs ${n} filaments, in this order: model, then each texture. Set them up before opening the file.` : ''; });

/* ---------- turning and scaling ---------- */
const mulM = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
function transform(m, f = 1) { // applies to the model, brush marks and stamps alike; it starts a fresh undo history
  if (!model) return; const ap = p => [0, 1, 2].map(i => m[i * 3] * p[0] + m[i * 3 + 1] * p[1] + m[i * 3 + 2] * p[2]), rot = p => ap(p).map(x => x / f);
  S = { ...S, zones: S.zones.map(z => ({ ...z, stamp: z.stamp && { p: ap(z.stamp.p), n: rot(z.stamp.n) } })), strokes: S.strokes.map(s => { const p = ap([s.x, s.y, s.z]); return { ...s, x: p[0], y: p[1], z: p[2], r: s.r * f, n: rot(s.n) }; }) };
  undoStack.length = redoStack.length = 0; doc.xform = mulM(m, doc.xform || [1, 0, 0, 0, 1, 0, 0, 0, 1]); token++; thinKey = ''; send({ type: 'xform', m, angle: S.angleTol });
}
$('modelBox').onclick = e => { const a = e.target.dataset.turn; if (a) transform({ x: [1, 0, 0, 0, 0, -1, 0, 1, 0], y: [0, 0, 1, 0, 1, 0, -1, 0, 0], z: [0, -1, 0, 1, 0, 0, 0, 0, 1] }[a]); };
$('units').onchange = e => { const f = e.target.value / (doc.unit || 1); doc.unit = +e.target.value; transform([f, 0, 0, 0, f, 0, 0, 0, f], f); };
ctls.push(() => { $('units').value = String(doc.unit || 1); });

/* ---------- presets ---------- */
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('texture-press:' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('texture-press:' + k, JSON.stringify(v)); return true; } catch { return false; } } };
function drawPresets() { const list = store.get('presets', []); $('presets').replaceChildren(...list.map((p, i) => { const d = document.createElement('div'), a = document.createElement('button'), x = document.createElement('button'); a.textContent = p.name; a.onclick = () => edit(() => { Object.assign(zone(), structuredClone(p.zone), { stamp: null }); if (S.paint) suit(zone()); }); x.textContent = 'Delete'; x.setAttribute('aria-label', 'Delete preset ' + p.name); x.onclick = () => { store.set('presets', store.get('presets', []).filter((_, j) => j !== i)); drawPresets(); }; d.append(a, x); return d; })); }
$('saveP').onsubmit = e => { e.preventDefault(); const z = structuredClone(zone()); if (z.src.kind !== 'pattern') return hint('Presets hold built-in patterns, not images or text.'); delete z.stamp; const name = $('pname').value.trim() || nameOf(z) + ' ' + z.size + ' mm'; if (!store.set('presets', [...store.get('presets', []).filter(p => p.name !== name), { name, zone: z }])) hint('This browser is blocking saved presets.'); $('pname').value = ''; drawPresets(); };
drawPresets();

/* ---------- saving the result ---------- */
let downloads = null; const inClaude = !!window.claude?.use;
if (inClaude) window.claude.use('downloads').then(d => { downloads = d; if (!d) { $('export').disabled = true; $('est').textContent = 'Saving files is not available in this view.'; } });
var ready = null; // a finished file waiting for a second press, if the first save was turned down
$('export').onclick = () => {
  if (ready) return offer(ready);
  if (!model || exporting) return; if (inClaude && !downloads) return void ($('est').textContent = 'Still connecting. Try again in a moment.');
  exporting = true; $('export').disabled = true; $('est').textContent = 'Working. Fine detail can take up to a minute.';
  const name = doc.name.replace(/\.[^.]+$/, '') + '-textured'; send({ type: 'export', ...plain(), target: prefs.quality, cap: max(CAP, model.nt + 1e6), format: prefs.format, name, inks: inks() });
};
async function finishExport(m) {
  busy(''); exporting = false; $('export').disabled = false; m.filename = doc.name.replace(/\.[^.]+$/, '') + '-textured.' + (prefs.format === 'obj' ? 'zip' : prefs.format);
  m.line = `${m.nt.toLocaleString()} triangles, ${m.colors?.length > 1 && prefs.format === '3mf' ? m.colors.length + ' colors, ' : ''}${(m.blob.size / 1e6).toFixed(1)} MB, ${m.open || m.tangled ? (m.open + m.tangled).toLocaleString() + ' open or shared edges, as in the original' : 'watertight'}${m.capped ? '. Detail was eased to stay within 3 million triangles' : ''}.`;
  window.lastExport = m; pump(); await offer(m);
}
async function offer(m) {
  const say = t => { $('est').textContent = t; };
  try {
    if (downloads) { say('Confirm the save. ' + m.line); await downloads.save({ filename: m.filename, data: m.blob }); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(m.blob); a.download = m.filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); }
    ready = null; $('export').textContent = 'Save model'; say((downloads ? 'Saved ' : 'Finished ') + m.filename + ': ' + m.line);
  } catch (e) {
    const c = e?.code; if (['declined', 'rate_limited', 'unavailable'].includes(c) || !c) { ready = m; $('export').textContent = 'Save ' + m.filename; say(c === 'declined' ? 'Not saved. The file is ready if you change your mind.' : 'The save did not go through. Press again to retry.'); }
    else say(c === 'too_large' ? 'That file is too large to save here. Pick a coarser detail level.' : c === 'host_unavailable' ? 'This app cannot save files. Open the page in a browser on your computer.' : 'This view could not save the file (' + c + ').');
  }
}
function stale() { if (ready) { ready = null; $('export').textContent = 'Save model'; } }

/* ---------- remembering your work ---------- */
const db = new Promise(res => { try { const r = indexedDB.open('texture-press', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch { res(null); } });
async function save() { store.set('prefs', prefs); const d = await db; if (!d || !model) return; try { const used = {}; for (const z of S.zones) if (z.src.key && images.has(z.src.key)) used[z.src.key] = images.get(z.src.key); d.transaction('kv', 'readwrite').objectStore('kv').put({ v: 1, doc, S: snap(), images: used }, 'work'); } catch {} }
async function restore() { const d = await db; if (!d) return null; return new Promise(res => { try { const q = d.transaction('kv').objectStore('kv').get('work'); q.onsuccess = () => res(q.result); q.onerror = () => res(null); } catch { res(null); } }); }

/* ---------- keys ---------- */
addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { e.preventDefault(); return k === 'y' || e.shiftKey ? step(redoStack, undoStack) : step(undoStack, redoStack); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === 'f') setTool('face'); else if (k === 's') setTool('split'); else if (k === 't') $('turns').firstElementChild.click(); else if (k === 'b') setTool('brush'); else if (k === 'escape') setTool('face'); else if (k === 'r') $('shuffle').click(); else if (k === 'w') $('vMesh').click(); else if (k === '0') frameView(); else if (k === '7') $('vTop').click(); else if (k === '1') $('vFront').click(); else if (k === 'o' && !e.repeat) showOrig(true);
  else if (k === '[' || k === ']') { $('brush').value = +$('brush').value + (k === ']' ? 6 : -6); if (ring.visible) { ring.scale.setScalar(brushR()); redraw(); } }
});
addEventListener('keyup', e => { if (e.key.toLowerCase() === 'o') showOrig(false); });

/* ---------- start ---------- */
prefs = { ...prefs, ...store.get('prefs', {}) };
render();
restore().then(w => {
  try { if (w && w.v === 1 && (w.doc.sample || w.doc.buf)) { for (const k in w.images) { images.set(k, w.images[k]); send({ type: 'image', key: k, ...w.images[k] }); } return openDoc(w.doc, w.S); } } catch (e) { console.warn(e); }
  openDoc(doc);
});
window.TP = { get S() { return S; }, get model() { return model; }, get stats() { return stats; }, mesh, hit, areas, inks };
