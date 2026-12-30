import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { pack, unpack, check } from './project.js';

const $ = id => document.getElementById(id), P = self.Patterns, { min, max, sqrt, round, hypot } = Math;
const clamp = (x, a, b) => min(b, max(a, x));
const COLORS = [[47, 91, 234], [212, 60, 34], [18, 128, 88], [138, 72, 212], [190, 40, 116], [0, 118, 146], [146, 104, 0], [92, 98, 116]]; // one for each texture, dark enough for white text
for (let i = 0; COLORS.length < 32; i++) { const h = (20 + i * 137.508) % 360, s = i % 2 ? 0.5 : 0.85, f = (n, l) => { const k = (n + h / 30) % 12; return round(255 * (l - s * min(l, 1 - l) * max(-1, min(k - 3, 9 - k, 1)))); }; let l = i % 3 ? 0.46 : 0.34, c; do { c = [f(0, l), f(8, l), f(4, l)]; l -= 0.02; } while (c.reduce((q, v, j) => q + [0.2126, 0.7152, 0.0722][j] * (v / 255) ** 2.2, 0.05) > 0.21); COLORS.push(c); }
const hex = c => '#' + c.map(x => x.toString(16).padStart(2, '0')).join(''), rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const css = c => `rgb(${c})`;
const CAP = 3e6;

/* ---------- state ---------- */
const newZone = (id = 'diamond', scale = 1) => { const p = P.get(id); return { src: { kind: 'pattern', id }, size: +(p.size * scale).toFixed(2), depth: p.depth, mode: 'raise', angle: 0, soft: 0, seed: 0, invert: false, dx: 0, dy: 0, wrap: 'auto', axis: 'auto', border: 0.8, blend: true, edges: true, undersides: false, repeat: 'once', stamp: null, color: null, low: null, two: false, level: 0.5 }; };
let S = { zones: [newZone()], on: 0, sel: new Uint8Array(0), strokes: [], angleTol: 32, pick: null, paint: false, base: '#d8d5dc', fil: null, fade: 50, cuts: [] }; // everything undo covers. cuts: parts and joints, see joints.js. pick: areas made by splitting faces
let doc = { name: 'knob', sample: 'knob', buf: null, xform: null };                          // the open model
let prefs = { quality: 0.4, format: 'stl', nozzle: 0.4, cut: {}, bed: [220, 220, 250] };
const images = new Map(); // key -> {w, h, l, a, thumb}
let model = null, token = 0, tool = 'face', sub = false, hover = -1, scale = 1;
const zone = () => S.zones[S.on];
const roll = id => P.get(id).random ? 1 + Math.floor(Math.random() * 9999) : 0; // a version number for patterns that have versions

const undoStack = [], redoStack = [];
const snap = () => ({ zones: structuredClone(S.zones), on: S.on, sel: S.sel, strokes: S.strokes, angleTol: S.angleTol, pick: S.pick, paint: S.paint, base: S.base, fil: S.fil, fade: S.fade, cuts: S.cuts });
const areaOf = t => S.pick ? S.pick[t] : model.region[t]; // what one click takes
let lastTag = '', lastAt = 0;
function edit(fn, tag = '', more = false) { // more: always part of the step before // sel and strokes are replaced, never changed in place
  if (recut) return; const now = performance.now();
  if (!(tag && tag === lastTag && (more || now - lastAt < 1200))) { undoStack.push(snap()); if (undoStack.length > 80) undoStack.shift(); }
  lastTag = tag; lastAt = now; redoStack.length = 0;
  fn(); changed();
}
function step(from, to) { if (!from.length || recut) return; to.push(snap()); const s = from.pop(), seg = s.angleTol !== S.angleTol, cut = JSON.stringify(s.cuts) !== JSON.stringify(S.cuts); S = s; lastTag = ''; cutting = null; if (cut) return startCut(false); if (seg) send({ type: 'segment', angle: S.angleTol }); changed(); }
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
    else if (m.during === 'cuts') { if (recut) { S = recut.was; recut = null; nextCuts = null; undoStack.pop(); changed(); } else if (S.cuts.length || pendingState?.cuts?.length) { if (pendingState) pendingState = { ...pendingState, cuts: [], sel: [] }; } hint(m.message); $('cAbout').textContent = m.message; }
    else if (m.during === 'export') { exporting = false; $('export').disabled = false; $('est').textContent = m.message; }
    else if (m.during === 'load') { opened = ''; hint(m.message); if (prevDoc) { doc = prevDoc.doc; S = prevDoc.S; token = prevDoc.token; prevDoc = null;  } }
  }
};
const SMOOTH = 128, ofZone = v => v & 127; // S.sel holds a texture's number for each triangle, plus SMOOTH where only its color shows. Brush marks carry the same as s
let flatOnes = [], flatSel = null, flatStr = null;
function flats() { // the textures that have smooth areas. The engine sees each of those as one more texture without relief
  if (S.sel !== flatSel || S.strokes !== flatStr) { const k = new Set(); for (const v of S.sel) if (v & SMOOTH) k.add(ofZone(v)); for (const s of S.strokes) if (s.k && s.s) k.add(s.k); flatOnes = [...k].sort((a, b) => a - b); flatSel = S.sel; flatStr = S.strokes; }
  return flatOnes.filter(k => k <= S.zones.length);
}
function plain() {
  const f = flats(); if (!f.length) return { zones: S.zones, sel: S.sel, strokes: S.strokes, paint: S.paint };
  const to = k => S.zones.length + 1 + f.indexOf(k);
  return { zones: [...S.zones, ...f.map(k => ({ ...S.zones[k - 1], src: { kind: 'pattern', id: 'plain' }, seed: 0, two: false, stamp: null }))], sel: S.sel.map(v => v & SMOOTH ? to(ofZone(v)) : v), strokes: S.strokes.map(s => s.k && s.s ? { ...s, k: to(s.k) } : s), paint: S.paint };
}
const withFlats = a => [...a, ...flats().flatMap(k => [a[2 * k - 1], a[2 * k]])], sameInk = () => withFlats(S.zones.reduce((a, _, i) => [...a, 2 * i + 1, 2 * i + 2], [0])); // a smooth area uses its texture's own filament
const highOf = (z, i) => z.color || hex(COLORS[i]), lowOf = z => z.low || S.base, inks = () => [S.base, ...S.zones.flatMap((z, i) => [highOf(z, i), lowOf(z)])];
// how each filament looks: { finish: std | matte | silk, kind: one | two | three | rainbow, more: the other colors in the spool }. Only for show, apart from its first color
const PLAINFIL = { finish: 'std', kind: 'one', more: [] }, KINDS = { one: 0, two: 1, three: 2, rainbow: 3 }, fils = () => [S.fil, ...S.zones.flatMap(z => [z.fil, z.low ? z.lowFil : S.fil])].map(f => f || PLAINFIL);
const inkKeys = () => { const f = fils(); return inks().map((c, i) => [c, f[i].finish, f[i].kind, ...f[i].more.slice(0, KINDS[f[i].kind])].join()); }; // two spools of the same color but another look stay two filaments
let sentPick = null; const syncPick = () => { if (S.pick !== sentPick) { sentPick = S.pick; send({ type: 'pick', pick: S.pick }); } };
function covered() { const a = new Float64Array(S.zones.length + 1); if (model) for (let t = 0; t < S.sel.length; t++) a[ofZone(S.sel[t])] += model.area[t]; let sum = 0; if (model) for (let t = 0; t < S.sel.length; t++) if (S.sel[t] && !(S.sel[t] & SMOOTH)) sum += model.area[t]; for (const s of S.strokes) if (s.k && !s.s) sum += s.r * s.r * 0.6; return { a, sum }; }
let area = { a: [0], sum: 0 };
const targetFor = budget => max(prefs.quality, sqrt(area.sum / (0.433 * budget)));
function pump() {
  if (flying || !queued || !model || exporting || recut) return;
  queued = false; flying = 1;
  const budget = dragging ? 110e3 : 650e3;
  syncPick(); send({ type: 'build', id: ++buildId, ...plain(), target: targetFor(budget), cap: max(model.nt * 1.3, budget * 1.6), palette: withFlats(S.paint ? inks().map(rgb) : [[186, 182, 192], ...S.zones.flatMap((_, i) => [COLORS[i], COLORS[i]])]) });
  if (!dragging) busy('Updating');
}
let settle = 0;
function changed() {
  stale(); if (recut) return;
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
  send({ type: 'load', reason: 'open', name: d.name, sample: d.sample, buf: d.buf, xform: d.xform, cuts: state?.cuts, angle: state ? state.angleTol : 32 });
}
async function openFile(f) {
  if (!f) return;
  if (/\.json$/i.test(f.name)) return openProject(f);
  if (!/\.(stl|obj|3mf)$/i.test(f.name)) return hint(/\.(png|jpe?g|webp|svg|gif)$/i.test(f.name) ? 'That is an image. Use the Image card to press it into the model.' : 'Open an STL, OBJ or 3MF file, or a saved project. For STEP or F3D, export an STL or 3MF from Fusion first.');
  openDoc({ name: f.name, sample: null, buf: await f.arrayBuffer(), xform: null });
}
let opened = ''; // what to say once a project is on screen
async function openProject(f) {
  try {
    const w = check(await unpack(await f.text()), { fresh: newZone, known: id => !!P.get(id), most: COLORS.length });
    if (w.doc.sample && ![...$('sample').options].some(o => o.value === w.doc.sample)) throw new Error('This project uses a sample model that this version does not have.');
    for (const k in w.images) { images.set(k, w.images[k]); send({ type: 'image', key: k, ...w.images[k] }); }
    if ([0.6, 0.4, 0.25, 0.15].includes(w.prefs.quality)) prefs.quality = w.prefs.quality; if (['stl', '3mf', 'obj'].includes(w.prefs.format)) prefs.format = w.prefs.format;
    setTool('face'); openDoc(w.doc, w.S); opened = 'Project opened. Everything is as you left it.';
  } catch (e) { hint(e.message); }
}
const usedImages = () => { const used = {}; for (const z of S.zones) if (z.src.key && images.has(z.src.key)) used[z.src.key] = images.get(z.src.key); return used; };
let packing = false;
async function saveProject() {
  if (!model || recut || packing) return; if (inClaude && !downloads) return hint('Still connecting. Try again in a moment.');
  packing = true; try {
    const filename = doc.name.replace(/\.[^.]+$/, '') + '-project.json', data = await pack({ doc, S: snap(), images: usedImages(), prefs: { quality: prefs.quality, format: prefs.format } });
    await giveFile(filename, data); hint('Saved ' + filename + '. Use Open model to open it again.');
  } catch (e) { console.warn(e); hint(e?.code === 'declined' ? 'Project not saved.' : 'The project could not be saved in this view.'); } finally { packing = false; }
}
$('saveProj').onclick = saveProject;
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); if (!e.repeat) saveProject(); } });
$('open').onclick = () => $('file').click();
$('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
$('sample').onchange = e => { const v = e.target.value; if (v) openDoc({ name: v, sample: v, buf: null, xform: null }); e.target.value = ''; };
let depth = 0;
addEventListener('dragenter', e => { e.preventDefault(); depth++; $('drop').hidden = false; });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); depth = 0; $('drop').hidden = true; openFile(e.dataTransfer.files[0]); });

const made = t => !!model.src && model.src[t] < 0; // a surface made by a cut: it stays bare so that joints move
const areaSel = (a, k, base) => { const out = base.slice(); for (let t = 0; t < out.length; t++) if (areaOf(t) === a && !made(t)) out[t] = k; return out; };
const regionSel = (test, k, base) => { const out = base ? base.slice() : new Uint8Array(model.nt); for (let t = 0; t < out.length; t++) if (test(model.region[t], t) && !made(t)) out[t] = k; return out; };
const onBase = t => model.normal[t * 3 + 2] < -0.9 && model.regions[model.region[t]].c?.[2] < model.box.lo[2] + model.box.size[2] * 0.02;
function markHoles() { // closed walls that face their own middle: bores, screw holes, the inside of a vase
  const f = new Float64Array(model.regions.length), p = model.pos, n = model.normal;
  for (let t = 0; t < model.nt; t++) { const R = model.regions[model.region[t]]; if (R.closed) for (let k = 0; k < 3; k++) f[model.region[t]] += ((p[t * 9 + k] + p[t * 9 + 3 + k] + p[t * 9 + 6 + k]) / 3 - R.c[k]) * n[t * 3 + k] * model.area[t]; }
  model.regions.forEach((R, i) => { R.hole = !!R.closed && f[i] < 0; });
}
function gotModel(m) {
  const first = m.reason === 'open', done = recut; if (done && done.remap && !first) carry(done, m); recut = null; model = m; busy(''); prevDoc = null; rest = null; moved = 0; $('move').value = 0; hover = -1; sentPick = null; cutting = null; joinTo = -1;
  buildPicker(); markHoles();
  if (first) {
    undoStack.length = redoStack.length = 0; thinKey = '';
    const big = max(...m.box.size); scale = clamp(big / 45, 0.35, 4);
    if (pendingState && pendingState.sel.length !== m.nt && opened) opened = 'The model opened, but its textures could not be put back in place.';
    if (pendingState && pendingState.sel.length === m.nt) S = { paint: false, base: '#d8d5dc', fil: null, fade: 50, cuts: [], ...pendingState, pick: pendingState.pick?.length === m.nt ? pendingState.pick : null, strokes: pendingState.strokes.filter(s => s.t < m.nt) };
    else {
      const id = S.zones[0].src.kind === 'pattern' ? S.zones[0].src.id : 'diamond';
      S = { zones: [{ ...newZone(id, clamp(scale, 0.6, 2)), seed: roll(id) }], on: 0, sel: new Uint8Array(m.nt), strokes: [], angleTol: 32, pick: null, paint: S.paint, base: S.base, fil: S.fil, fade: clamp(round(m.box.size[2]), 20, 200), cuts: [] }; picked = -1; suit(S.zones[0]);
      const face = m.regions.map((r, i) => [r.area * (r.n[2] < -0.9 ? 0.05 : r.hole ? 0.05 : r.kind === 'plane' && r.n[2] > 0.9 ? 0.6 : 1), i]).sort((a, b) => b[0] - a[0])[0][1];
      S.sel = m.regions.length < 2 ? regionSel(() => true, 1) : regionSel(r => r === face, 1);
      if (doc.sample === 'knob') { // show two textures at work
        S.zones = [{ ...newZone('diamond'), border: 0.9 }, { ...newZone('hex'), size: 3.4, depth: 0.6, border: 1 }];
        const top = m.regions.map((r, i) => [r.kind === 'plane' ? r.c[2] : -1e9, i]).sort((a, b) => b[0] - a[0])[0][1]; S.sel = regionSel(r => r === top, 2, S.sel);
      }
    }
    if (doc.sample === 'gaptest' && !pendingState) { S.sel = new Uint8Array(m.nt); const n = prefs.nozzle; setTimeout(() => { setTool('cut'); changeCuts(() => [0.5, 0.75, 1, 1.25].map((q, i) => ({ p: [-36 + i * 24, 0, 9], n: [1, 0, 0], kind: 'hinge', gap: max(0.15, round(n * q * 20) / 20), size: 0.4, bend: 25, flip: false, noz: n }))); hint('Print this strip flat, then see which joints move freely. The notches to the right of a joint are its number; 1 is the tightest.'); }); }
    if (doc.sample === 'threadtest' && !pendingState) { S.sel = new Uint8Array(m.nt); const n = prefs.nozzle; setTimeout(() => { setTool('thread'); changeCuts(() => [0.25, 0.5, 0.75, 1].map((q, i) => ({ kind: 'hole', p: [-36 + i * 24, 0, 9], n: [0, 0, 1], aim: 'face', d: 10, pitch: 1.5, len: 9, gap: max(0.05, round(n * q * 20) / 20), mate: !i, noz: n }))); hint('Print the strip and the bolt, then try the bolt in each hole. The notches to the right of a hole are its number; 1 is the tightest.'); }); }
    pendingState = null; frameView(); const cards = $('swatches'); cards.scrollTop = 0;
    const told = opened; opened = ''; hint(told ? told : m.box.size.every(s => s < 7) ? 'This model is tiny. If it was drawn in inches or metres, set File units under Model size and turn.' : lumpy() ? 'Most of this model is one smooth face. Press Split to divide it into parts.' : 'Click a face to texture it. Drag to turn.');
  } else if (m.reason === 'xform') { if (scaled) afterScaling(); else frameView(); }
  if (S.sel.length !== m.nt) { S.sel = new Uint8Array(m.nt); S.pick = null; }
  if (nextCuts) { const c = nextCuts; nextCuts = null; if (JSON.stringify(c) !== JSON.stringify(S.cuts)) { const was = snap(); S = { ...S, cuts: c }; startCut(true, was); return; } }
  $('name').textContent = doc.sample ? ({ gaptest: 'Joint gap test', threadtest: 'Thread fit test' }[doc.sample] || doc.name[0].toUpperCase() + doc.name.slice(1)) + ' (sample)' : doc.name;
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
const SLOTS = 4 * COLORS.length + 2, filData = new Float32Array(SLOTS * 16), filTex = new THREE.DataTexture(filData, 4, SLOTS, THREE.RGBAFormat, THREE.FloatType), uF = { uFils: { value: filTex }, uFade: { value: 50 } }; // a row for each color: its look, then the other colors in the spool
function showFils() { // slot 0 is the plain look, for areas and models without color
  withFlats(fils()).forEach((f, i) => { if (++i >= SLOTS) return; const k = KINDS[f.kind]; filData.set([f.finish === 'silk' ? 1 : f.finish === 'matte' ? -1 : 0, +(k === 1), +(k === 2), +(k === 3)], i * 16); for (let j = 0; j < 3; j++) new THREE.Color(f.more[j] || '#000').toArray(filData, i * 16 + 4 + j * 4); }); filTex.needsUpdate = true; uF.uFade.value = S.fade || 50; redraw();
}
const FILV = `attribute vec2 ink; uniform highp sampler2D uFils; varying vec4 vC2, vC3, vFil; varying vec3 vC4;\n`;
// Two and three color spools carry the colors side by side, so which one shows depends on the way a wall faces and where you look from. Rainbow spools change along their length, so with height.
const FILF = `
vec3 filN = inverseTransformDirection(normal, viewMatrix), filV = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
vec2 filM = filN.xy + filV.xy * 0.55; vec3 filC = diffuseColor.rgb;
vec2 filQ = filN.xy - filV.xy * 0.45; vec3 filT = exp(4.5 * vec3(dot(filQ, vec2(-0.999, 0.021)), dot(filQ, vec2(0.482, -0.876)), dot(filQ, vec2(0.517, 0.856)))); filT /= filT.x + filT.y + filT.z;
float filH = fract(vC2.w / uFade) * 4.0; vec4 filR = max(vec4(0.0), 1.0 - abs(vec4(filH < 2.0 ? filH : filH - 4.0, filH - 1.0, filH - 2.0, filH - 3.0)));
diffuseColor.rgb = filC * max(0.0, 1.0 - vFil.y - vFil.z - vFil.w) + mix(filC, vC2.rgb, smoothstep(-0.4, 0.4, dot(filM, vec2(0.88, 0.47)))) * vFil.y + (filC * filT.x + vC2.rgb * filT.y + vC3.rgb * filT.z) * vFil.z + (filC * filR.x + vC2.rgb * filR.y + vC3.rgb * filR.z + vC4 * filR.w) * vFil.w;
if (abs(vReg - uHover) < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, uTint, 0.42);
`, FILM = `
float silk = max(vFil.x, 0.0), matte = max(-vFil.x, 0.0); vec3 filR3 = reflect(-filV, filN);
material.specularColor = mix(material.specularColor, 0.08 + diffuseColor.rgb * 0.6, silk) * (1.0 - matte); material.roughness = mix(mix(material.roughness, 0.3, silk), 1.0, matte); material.diffuseColor *= 1.0 - 0.3 * silk;
totalEmissiveRadiance += silk * (diffuseColor.rgb * 0.75 + 0.05) * (smoothstep(0.35, 0.95, filR3.z) * 0.6 + smoothstep(0.75, 0.98, dot(filR3, vec3(-0.75, -0.6, 0.28))) + 0.45 * pow(1.0 - max(dot(filN, filV), 0.0), 3.0));
`;
const uHover = { value: -1 }, uTint = { value: new THREE.Color() };
const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 });
mat.onBeforeCompile = s => {
  Object.assign(s.uniforms, uF, { uHover, uTint });
  s.vertexShader = FILV + 'attribute float reg; varying float vReg;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvReg = reg; { int k = int(ink.x + 0.5); float q = pow(ink.y / 255.0, 2.2); vC2 = vec4(texelFetch(uFils, ivec2(1, k), 0).rgb * q, (modelMatrix * vec4(transformed, 1.0)).z); vC3 = vec4(texelFetch(uFils, ivec2(2, k), 0).rgb * q, 0.0); vC4 = texelFetch(uFils, ivec2(3, k), 0).rgb * q; vFil = texelFetch(uFils, ivec2(0, k), 0); }');
  s.fragmentShader = 'uniform float uHover, uFade; uniform vec3 uTint; varying float vReg; varying vec4 vC2, vC3, vFil; varying vec3 vC4;\n' + s.fragmentShader.replace('#include <lights_physical_fragment>', FILF + '#include <lights_physical_fragment>' + FILM).replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef USE_COLOR_ALPHA\nif (vColor.a < 0.5) normal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));\n#endif');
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
const bed = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.75 })); bed.receiveShadow = true; scene.add(bed);
function layBed() { // drawn at the real size of the printer: a thin line every 10 mm and a strong one every 50 mm
  const [bw, bd] = prefs.bed, px = 2048 / max(bw, bd), W = Math.round(bw * px), H = Math.round(bd * px), c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#c99c40'; g.fillRect(0, 0, W, H);
  const im = g.getImageData(0, 0, W, H), d = im.data; for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 34; d[i] += n; d[i + 1] += n * 0.9; d[i + 2] += n * 0.6; } g.putImageData(im, 0, 0);
  g.strokeStyle = '#7a5a1c'; for (const [n, l] of [[bw, 0], [bd, 1]]) for (let i = 1; i * 10 < n - 1; i++) { const big = i % 5 === 0, p = l ? H - i * 10 * px : i * 10 * px; g.globalAlpha = big ? 0.6 : 0.22; g.lineWidth = big ? 4 : 2; g.beginPath(); if (l) { g.moveTo(0, p); g.lineTo(W, p); } else { g.moveTo(p, 0); g.lineTo(p, H); } g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const s = new THREE.Shape(), r = 7, x = bw / 2, y = bd / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  const geo = new THREE.ShapeGeometry(s, 8), p = geo.attributes.position, u = geo.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / bw + 0.5, p.getY(i) / bd + 0.5);
  bed.geometry.dispose(); bed.geometry = geo; bed.material.map?.dispose(); bed.material.map = t; bed.material.needsUpdate = true; redraw();
}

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
  gl.render(scene, cam); placeMarks();
})();

function settleModel() { // stands the model in the middle of the bed and fits light and camera limits to it, without moving the view
  const b = model.box, c = [0, 1, 2].map(k => (b.lo[k] + b.hi[k]) / 2), r = hypot(...b.size) / 2 || 1, room = hypot(prefs.bed[0], prefs.bed[1]);
  world.position.set(-c[0], -c[1], -b.lo[2]); world.userData = { center: new THREE.Vector3(0, 0, b.size[2] / 2), r }; bed.position.z = -r * 0.002;
  const s = key.shadow.camera, q = r * 1.9; s.left = s.bottom = -q; s.right = s.top = q; s.near = 0.1; s.far = r * 8; s.updateProjectionMatrix(); key.shadow.normalBias = r * 0.004; key.shadow.bias = -0.0004;
  const fov = cam.fov * Math.PI / 360, fit = r / Math.sin(Math.atan(Math.tan(fov) * min(1, cam.aspect))) * 1.12;
  cam.near = r / 60; orbit.minDistance = r * 0.1; orbit.maxDistance = max(fit * 4, room * 4); cam.far = orbit.maxDistance + max(r * 40, room * 2); cam.updateProjectionMatrix(); redraw(); return fit;
}
function frameView(dir) {
  const fit = settleModel(), d = new THREE.Vector3(...(dir || [0.55, -1, 0.72])).normalize();
  orbit.target.set(0, 0, model.box.size[2] / 2); cam.position.copy(orbit.target).addScaledVector(d, fit); orbit.update(); redraw();
}
function afterScaling() { // the bed and the camera stay put, so the change in size shows. Only a model that no longer fits the view, or is a speck in it, moves the camera
  const fit = settleModel(), d = cam.position.distanceTo(orbit.target); if (fit > d * 1.5 || fit < d * 0.1) frameView(cam.position.clone().sub(orbit.target).toArray()); else orbit.update();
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
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(m.col, 4, true)); g.setAttribute('ink', new THREE.BufferAttribute(m.ink, 2)); g.setAttribute('reg', new THREE.BufferAttribute(m.reg, 1)); g.setIndex(new THREE.BufferAttribute(m.idx, 1));
  { const c = m.col; for (let i = 0; i < c.length; i++) if (i % 4 < 3) c[i] = LIN[c[i]]; }
  mesh.geometry.dispose(); mesh.geometry = wire.geometry = g; rest = m.bod ? { pos: m.pos.slice(), nor: m.nor.slice(), bod: m.bod } : null; if (moved) setMove(moved); if (!painting) dabs.count = 0;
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
function setHover(r) { if (tool === 'cut') r = -1; if (r !== hover) { hover = uHover.value = r; redraw(); } }
function moveRing(h) { const th = tool === 'thread' && !!h && wishT().kind !== 'there' && !made(h.t); if (th) { const w = wishT(), n = aimed(h, w); ring.visible = true; ring.position.set(...h.p.map((v, i) => v + n[i] * 0.05)); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...n)); ring.scale.setScalar(w.d / 2); ring.material.color.set(0x2f5bea); return redraw(); }
  ring.visible = tool === 'brush' && !!h; if (ring.visible) { ring.position.set(...h.p); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...h.n)); ring.scale.setScalar(brushR()); ring.material.color.set(sub ? 0x1f1b24 : css(COLORS[S.on])); } redraw(); }
const smoothing = shift => mode === 'smooth' && !shift && zone().src.id !== 'plain';
let down = null, painting = false, dabbed = null;
canvas.addEventListener('pointerdown', e => {
  if (e.button) return; const h = hit(e.clientX, e.clientY); down = { x: e.clientX, y: e.clientY, moved: false, h };
  const draw = tool === 'cut' && (armed || e.shiftKey); if (draw && moved) setMove(0); // in Cut, a plain drag always turns the model
  if ((draw || (tool === 'split' && how === 'line' && h)) && e.isPrimary) { line = { h, x: e.clientX, y: e.clientY, held: e.shiftKey }; if (tool === 'cut' && prefs.cutHow === 'paint') line.pts = [[line.x, line.y]]; orbit.enabled = false; canvas.setPointerCapture(e.pointerId); }
  if (tool === 'brush' && h && e.isPrimary) { painting = true; dabbed = []; orbit.enabled = false; canvas.setPointerCapture(e.pointerId); dab(h, e.shiftKey); }
}, true);
canvas.addEventListener('pointermove', e => {
  if (down && hypot(e.clientX - down.x, e.clientY - down.y) > 5) down.moved = true;
  if (line) return drawLine(e);
  if (e.buttons && !painting) { setHover(-1); ring.visible = false; return; }
  const h = hit(e.clientX, e.clientY);
  if (painting) { if (h) { const l = dabbed[dabbed.length - 1], gap = brushR() * 0.35, d = l ? hypot(h.p[0] - l.x, h.p[1] - l.y, h.p[2] - l.z) : gap; if (d >= gap) dab(h, e.shiftKey); } moveRing(h); return; }
  if (e.pointerType === 'mouse') { setHover(tool !== 'brush' && h && (tool !== 'thread' || wishT().kind === 'there') ? h.r : -1); uTint.value.setRGB(...(sub || e.shiftKey ? [0.05, 0.04, 0.06] : COLORS[S.on].map(c => (c / 255) ** 2.2))); moveRing(h); canvas.style.cursor = tool === 'cut' ? (armed || e.shiftKey ? 'crosshair' : 'grab') : tool === 'brush' ? (h ? 'none' : 'grab') : h ? 'pointer' : 'grab'; }
});
canvas.addEventListener('pointerleave', () => { setHover(-1); ring.visible = false; redraw(); });
function dab(h, shift) {
  dabbed.push({ k: sub || shift ? 0 : S.on + 1, ...(smoothing(shift) ? { s: 1 } : {}), x: h.p[0], y: h.p[1], z: h.p[2], r: brushR(), n: h.n, t: h.t });
  if (dabs.count < DABS) { const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...h.n)), r = brushR() * 0.85, lift = zone().depth * 1.05; m.compose(new THREE.Vector3(h.p[0] + h.n[0] * lift, h.p[1] + h.n[1] * lift, h.p[2] + h.n[2] * lift), q, new THREE.Vector3(r, r, r)); dabs.setMatrixAt(dabs.count++, m); dabs.instanceMatrix.needsUpdate = true; dabs.material.color.set(sub || shift ? 0xbab6c0 : css(COLORS[S.on])); }
  redraw();
}
const endPaint = () => { painting = false; orbit.enabled = true; if (dabbed?.length) { const d = dabbed; dabbed = null; edit(() => { S.strokes = [...S.strokes, ...d]; }); } };
canvas.addEventListener('pointerup', e => {
  const d = down; down = null; if (line) return endLine(e); if (painting) return endPaint();
  if (!d || d.moved || !d.h || e.button) return; const h = d.h;
  if (tool === 'cut') return;
  if (tool === 'thread') return addThread(h);
  if (tool === 'place') return placeAt(h);
  if (tool === 'split') return splitAt(h);
  if (tool !== 'face') return;
  const k = sub || e.shiftKey ? 0 : S.on + 1, s = smoothing(e.shiftKey), had = S.sel[h.t] === (s ? k | SMOOTH : k), to = s ? had ? k : k | SMOOTH : had && k ? 0 : k; // a second click takes the texture off, or brings it back to a smooth area
  edit(() => { S.sel = areaSel(h.r, to, S.sel); S.strokes = S.strokes.filter(s => areaOf(s.t) !== h.r); });
});
canvas.addEventListener('pointercancel', () => { down = null; if (line) { line = null; orbit.enabled = true; $('cutLine').toggleAttribute('hidden', true); } if (painting) endPaint(); });

let armed = false; // the next drag draws a cut
function arm(on) { armed = on; $('cutPen').setAttribute('aria-pressed', on); canvas.style.cursor = on ? 'crosshair' : 'grab'; if (tool === 'cut') hint(cutHint()); }
function setTool(t) { tool = t; joinTo = -1; $('splitBar').hidden = t !== 'split'; $('mAdd').hidden = $('mSmooth').hidden = $('mSub').hidden = t === 'split' || t === 'cut' || t === 'thread'; picked = -1; $('cutBox').hidden = t !== 'cut'; $('threadBox').hidden = t !== 'thread'; $('panel').classList.toggle('cutting', t === 'cut' || t === 'thread'); if (t !== 'cut' && moved) setMove(0); arm(false); $('cutPen').hidden = t !== 'cut'; if (t === 'cut' || t === 'thread') render(); showOrig(false); if (t === 'split') paintAreas(); for (const [id, v] of [['tFace', 'face'], ['tSplit', 'split'], ['tCut', 'cut'], ['tThread', 'thread'], ['tBrush', 'brush']]) $(id).setAttribute('aria-pressed', t === v); $('brushSize').hidden = t !== 'brush'; $('place').textContent = t === 'place' ? 'Now click a spot on the model' : 'Place it on the model';
  hint(t === 'cut' ? cutHint() : t === 'thread' ? threadHint() : t === 'split' ? splitHint() : t === 'brush' ? 'Drag on the model to paint. Drag beside it to turn. Hold Shift to erase.' : t === 'place' ? 'Click where the middle should go.' : 'Click a face to texture it. Drag to turn.'); setHover(-1); ring.visible = false; redraw(); }
$('tFace').onclick = $('splitDone').onclick = () => setTool('face'); $('tSplit').onclick = () => setTool('split'); $('tBrush').onclick = () => setTool('brush'); $('cutPen').onclick = () => arm(!armed); $('cutDone').onclick = $('threadDone').onclick = () => setTool('face'); $('tThread').onclick = () => setTool('thread');
$('tCut').onclick = () => { if (tool !== 'cut' && model && !realCuts().length) frameView([0, -0.001, 1]); setTool('cut'); }; // joints are drawn most easily from above
let mode = 'add'; // what a click or the brush does: add, smooth or sub
function setMode(m) { mode = m; sub = m === 'sub'; for (const [id, v] of [['mAdd', 'add'], ['mSmooth', 'smooth'], ['mSub', 'sub']]) $(id).setAttribute('aria-pressed', v === m); }
const setSub = v => setMode(v ? 'sub' : 'add'), smoothHint = () => tool === 'brush' ? 'Paint where this texture should be smooth. The color stays.' : 'Click an area to make it smooth but keep the color. Click again to bring the texture back.';
$('mAdd').onclick = () => setSub(false); $('mSub').onclick = () => setSub(true); $('mSmooth').onclick = () => { if (tool !== 'brush') setTool('face'); setMode('smooth'); hint(smoothHint()); };
$('place').onclick = () => setTool(tool === 'place' ? 'face' : 'place');
function placeAt(h, quiet) {
  const R = model.regions[h.face], fn = () => { const z = zone(), k = S.on + 1; z.stamp = { p: h.p, n: R.kind === 'plane' ? R.n : h.n }; z.dx = z.dy = 0; S.sel = areaSel(h.r, k, S.sel.map(v => v === k ? 0 : v)); S.strokes = S.strokes.filter(s => s.k !== k || s.s); };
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
  edit(() => { if (q === 'none') { S.sel = S.sel.map(v => ofZone(v) === k ? 0 : v); S.strokes = S.strokes.filter(s => s.k !== k); return; }
    const nz = r => model.regions[r].n[2], side = r => { const R = model.regions[r]; return R.hole ? false : R.kind === 'plane' ? Math.abs(nz(r)) < 0.5 : R.closed ? true : Math.abs(nz(r)) < 0.7; };
    S.strokes = q === 'all' ? S.strokes.filter(s => s.s) : S.strokes; S.sel = S.sel.map((v, t) => { if (made(t)) return 0; if (v & SMOOTH) return v; const r = model.region[t], yes = q === 'all' || (q === 'nobase' ? !onBase(t) : q === 'top' ? model.normal[t * 3 + 2] > 0.7 : side(r) && Math.abs(model.normal[t * 3 + 2]) < 0.9); return yes && (!v || v === k || S.zones.length === 1) ? k : v === k ? 0 : v; }); }); };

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
  const pc = card('Color only', () => edit(() => { const z = zone(); z.src = { kind: 'pattern', id: 'plain' }; z.seed = 0; z.stamp = null; if (!z.color || (!z.mine && S.zones.some(o => o !== z && o.color === z.color))) z.color = hex(COLORS[S.on]); startPaint(); })); pc.insertAdjacentHTML('beforeend', '<span class="ico"><span class="drops"><i style="background:#e8862e"></i><i style="background:#d4c23a"></i><i style="background:#3f8fb5"></i></span></span>');
  cards.set('plain', pc); cards.set('image', ic); cards.set('text', tc); box.append(ic, tc, pc);
  for (const p of P.LIST) { const b = card(p.name, () => edit(() => { const z = zone(), was = z.src.kind === 'pattern' && z.src.id !== 'plain' ? P.get(z.src.id) : null, f = was ? clamp(z.size / was.size, 0.4, 3) : clamp(scale, 0.6, 2), g = was ? clamp(z.depth / was.depth, 0.4, 2.5) : 1; z.src = { kind: 'pattern', id: p.id }; z.seed = roll(p.id); suit(z); z.size = +(p.size * f).toFixed(2); z.depth = +(p.depth * g).toFixed(2); if (!was) { z.invert = false; z.stamp = null; } })); const c = document.createElement('canvas'); c.width = 120; c.height = 96; b.append(c); b.dataset.group = p.group; cards.set(p.id, b); box.append(b); }
  const todo = [...P.LIST]; (function next() { const end = performance.now() + 12; while (todo.length && performance.now() < end) { const p = todo.shift(); drawSwatch(cards.get(p.id).lastElementChild, p, [176, 171, 184]); } if (todo.length) setTimeout(next, 8); })();
}

const ctls = [];
ctls.push(() => { const no = zone().src.id === 'plain'; $('mSmooth').disabled = no; if (no && mode === 'smooth') setMode('add'); });
const turned = a => a > 180 || a < -180 ? ((a + 180) % 360 + 360) % 360 - 180 || 0 : a; // 270 typed in is the same as -90
$('turns').onclick = e => { const by = +e.target.dataset.by; if (by) edit(() => { const a = turned(zone().angle + by); zone().angle = a === -180 ? 180 : a; }); };
for (const el of document.querySelectorAll('.ctl')) {
  const d = el.dataset, id = 'c-' + (d.k || d.g), lo = +d.min, hi = +d.max, log = !!d.log, pct = !!d.pct, k = d.k;
  const lab = document.createElement('label'); lab.textContent = d.label; lab.htmlFor = id;
  const r = Object.assign(document.createElement('input'), { type: 'range', id, min: 0, max: 1000, step: 1 }), wrap = document.createElement('span'), n = Object.assign(document.createElement('input'), { type: 'number', id: id + '-n', step: 'any' });
  n.setAttribute('aria-label', d.label + ' in ' + (d.unit === '°' ? 'degrees' : d.unit === '%' ? 'percent' : d.unit)); wrap.className = 'num'; wrap.append(n, d.unit); el.append(lab, r, wrap);
  const to = v => log ? Math.log(max(v, lo) / lo) / Math.log(hi / lo) * 1000 : (v - lo) / (hi - lo) * 1000, from = x => { let v = log ? lo * (hi / lo) ** (x / 1000) : lo + (hi - lo) * x / 1000; if (d.step) v = round(v / d.step) * d.step; else if (!pct) v = +v.toPrecision(v < 1 ? 2 : 3); return +v.toFixed(3); };
  const get = () => k ? zone()[k] : S[d.g];
  const set = (v, tag) => { if (!isFinite(v)) return; if (k === 'angle') v = turned(v); v = clamp(v, k === 'size' || k === 'dx' || k === 'dy' ? (k === 'size' ? 0.2 : -500) : lo, k === 'size' ? 400 : k === 'dx' || k === 'dy' ? 500 : k === 'depth' ? 20 : hi); if (v === get()) return; if (k) edit(() => { zone()[k] = v; }, tag); else if (d.g === 'fade') edit(() => { S.fade = v; }, tag); else edit(() => { S.angleTol = v; S.pick = null; cutting = null; send({ type: 'segment', angle: v }); }, tag); };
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
$('nozzle').onchange = e => { prefs.nozzle = +e.target.value; if (S.cuts.length) changeCuts(c => c.map(q => ({ ...q, noz: prefs.nozzle }))); issues(); save(); };
$('format').onchange = e => { prefs.format = e.target.value; estimate(); issues(); save(); };

function render() {
  const z = zone(), c = COLORS[S.on], own = z.src.kind !== 'pattern';
  document.documentElement.style.setProperty('--zone', css(c));
  const tabs = S.zones.map((q, i) => { const b = document.createElement('button'); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', i === S.on); b.style.setProperty('--c', S.paint ? spool(q, i) : css(COLORS[i])); const n = nameOf(q), same = S.zones.filter(o => nameOf(o) === n); b.append(document.createElement('i'), same.length > 1 ? n + ' ' + (same.indexOf(q) + 1) : n); b.onclick = () => { S.on = i; render(); save(); }; return b; });
  if (S.zones.length < COLORS.length) { const b = document.createElement('button'); b.className = 'add'; b.textContent = 'Add texture'; b.onclick = () => { edit(() => { const used = S.zones.map(q => q.src.id), id = ['hex', 'leather', 'carbon', 'wood', 'ribs', 'dots', 'waves'].concat(P.LIST.map(p => p.id)).find(q => !used.includes(q)) || 'hex'; S.zones.push({ ...newZone(id, clamp(scale, 0.6, 2)), seed: roll(id) }); S.on = S.zones.length - 1; suit(zone()); }); setSub(false); setTool('face'); hint('Click the faces for this texture.'); }; tabs.push(b); }
  if (S.zones.length > 1) { const b = document.createElement('button'); b.className = 'add'; b.textContent = 'Delete'; b.onclick = () => edit(() => { const k = S.on + 1; S.zones.splice(S.on, 1); S.sel = S.sel.map(v => ofZone(v) === k ? 0 : ofZone(v) > k ? v - 1 : v); S.strokes = S.strokes.filter(s => s.k !== k).map(s => s.k > k ? { ...s, k: s.k - 1 } : s); S.on = max(0, S.on - 1); }); tabs.push(b); }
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
  issues(); estimate(); if (tool === 'cut' || tool === 'thread') drawCuts();
}
function readout() { if (!model || !stats) return; const a = model.box.size, b = stats.box.size, t = s => s.map(x => +x.toFixed(1)).join(' × '); $('dims').textContent = t(a) === t(b) ? t(a) + ' mm' : t(a) + ' → ' + t(b) + ' mm'; }
function issues() {
  if (!model) return; const out = [], z = zone(), flat = z.src.id === 'plain', noz = prefs.nozzle, add = (w, text, act, fn) => { const li = document.createElement('li'), d = document.createElement('div'); if (w) li.className = 'w'; d.textContent = text; if (act) { const b = document.createElement('button'); b.textContent = act; b.onclick = fn; d.append(b); } li.append(d); out.push(li); };
  if (model.open || model.tangled) add(1, `The original file is not a closed solid (${(model.open + model.tangled).toLocaleString()} bad edges). The texture will still work, but let your slicer repair the result.`);
  else add(0, 'Watertight: the mesh stays closed with this texture.');
  if (model.notes.length) add(0, 'Some faces in the file were inside out. They have been turned the right way.');
  if (tooBig()) add(1, tooBig() + (realCuts().length ? ' Its cut parts may still fit.' : ' Scale it down, turn it, or cut it into parts.'));
  for (const [w, t] of [...cutNotes(true), ...threadNotes(true)]) add(w, t);
  if (!area.sum) add(S.cuts.length ? 0 : 1, S.cuts.length ? 'No texture yet. Click a face to add one.' : 'Nothing is covered yet. Click a face on the model.');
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
    g.setAttribute('position', new THREE.BufferAttribute(model.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 12), 4, true)); g.setAttribute('reg', new THREE.BufferAttribute(new Float32Array(n * 3), 1)); g.setAttribute('ink', new THREE.BufferAttribute(new Uint8Array(n * 6), 2)); }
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
  if (line.pts) { for (const q of e.getCoalescedEvents?.() || []) line.pts.push([q.clientX, q.clientY]); line.pts.push([e.clientX, e.clientY]); const r = canvas.getBoundingClientRect(), s = $('cutLine'); s.toggleAttribute('hidden', false); s.lastElementChild.setAttribute('d', 'M' + line.pts.map(p => (p[0] - r.left).toFixed(1) + ' ' + (p[1] - r.top).toFixed(1)).join('L')); return; }
  let x = e.clientX, y = e.clientY; if (e.ctrlKey || (e.shiftKey && !line.held)) Math.abs(x - line.x) > Math.abs(y - line.y) ? y = line.y : x = line.x; line.x2 = x; line.y2 = y;
  const r = canvas.getBoundingClientRect(), l = $('cutLine').firstElementChild, dx = x - line.x, dy = y - line.y, q = 3000 / (hypot(dx, dy) || 1); $('cutLine').toggleAttribute('hidden', false);
  for (const [k, v] of [['x1', line.x - r.left - dx * q], ['y1', line.y - r.top - dy * q], ['x2', line.x - r.left + dx * q], ['y2', line.y - r.top + dy * q]]) l.setAttribute(k, v); // the cut runs on past both ends
}
function endLine() {
  const l = line; line = null; orbit.enabled = true; $('cutLine').toggleAttribute('hidden', true); $('cutLine').lastElementChild.removeAttribute('d'); for (const k of ['x1', 'y1', 'x2', 'y2']) $('cutLine').firstElementChild.setAttribute(k, 0); if (tool === 'cut') return l.pts ? paintedCut(l.pts) : addCut(l); if (l.x2 === undefined || hypot(l.x2 - l.x, l.y2 - l.y) < 12) return hint(splitHint());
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
const LOOKS = { wood: ['#a9713f', '#6b4324'], bark: ['#7a5a3e', '#3f2d20'], planks: ['#b98a56', '#5e4026'], brick: ['#a8503a', '#cfc8bc'], cobble: ['#8f8d8a', '#4f4d4b'], stone: ['#9a968f', '#5f5c57'], cracked: ['#b58a62', '#5a3f2b'], ripples: ['#dcc08c', '#b8955c'], shingle: ['#6d5a50', '#3b302b'], leather: ['#8a5533', '#54311c'], hammered: ['#b8793f', '#7d4d25'], carbon: ['#3a3c42', '#17181b'], crystal: ['#8fc4d8', '#4d7f99'], quartz: ['#d9c8e8', '#8d6fb0'], scales: ['#4d8c57', '#24492f'], facets: ['#6f8fb8', '#40597c'], knit: ['#c4574e', '#83332d'], linen: ['#d6cbb4', '#a89a7c'], basket: ['#c79d62', '#7f5c30'], plate: ['#a9aeb5', '#6a6f77'], diamond: ['#8c9199', '#50545b'], triangles: ['#4f9aa8', '#24525c'], stars: ['#2f7f86', '#e6dcc4'], voronoi: ['#e4e0d8', '#5b6470'], bubbles: ['#7cc3cf', '#3b7f93'], circuit: ['#d2a640', '#14593a'], denim: ['#3f5f92', '#22365a'], cable: ['#e2d8c4', '#b3a488'], quilted: ['#8c2f3b', '#571b25'], chainmail: ['#a7adb5', '#3e434a'], rope: ['#c9a874', '#8a6c40'], fur: ['#8a5a34', '#4a2e1a'], feathers: ['#3d7f8f', '#1f4452'], dragon: ['#8c2b2b', '#401414'], snake: ['#8d8a4a', '#45431f'], coral: ['#e58a74', '#a04c40'], endgrain: ['#c08a52', '#6e4524'], lava: ['#4a4646', '#c8431c'], ice: ['#cfe6ef', '#7fb0c6'], damask: ['#c8a24a', '#4a1f36'], celtic: ['#b9964a', '#2c4a38'], seigaiha: ['#2f5b9a', '#e8ecf0'], mosaic: ['#3a86a0', '#ded7c8'], hex: ['#e0a02c', '#3b3632'], honeycomb: ['#e0a02c', '#8a5a12'] };
const look = z => LOOKS[z.src.id] || ['#7f8792', '#474c55'];
function suit(z) { if (S.paint && z.src.kind === 'pattern' && z.src.id !== 'plain' && !z.mine) [z.color, z.low] = look(z); } // mine: the person picked the color, so it stays
function startPaint() { if (S.paint) return; S.paint = true; for (const z of S.zones) { suit(z); if (!z.color) z.color = '#2b2b30'; } if (prefs.format !== '3mf') { prefs.format = '3mf'; hint('Colors are kept in 3MF files, so the file type is now 3MF.'); } }
const usedInks = () => { const all = inkKeys(), k = new Set(); if (model) { const on = new Set(S.sel); for (const s of S.strokes) if (s.k) on.add(s.s ? s.k | SMOOTH : s.k); for (const v of on) { const i = ofZone(v); if (!i) { k.add(all[0]); continue; } const z = S.zones[i - 1]; if (!z) continue; k.add(all[2 * i - 1]); if (!(v & SMOOTH) && z.src.id !== 'plain' && (z.two || z.src.kind !== 'pattern')) k.add(all[2 * i]); } if (S.strokes.length && on.has(0)) k.add(all[0]); } return [...k]; };
$('paint').onchange = e => edit(() => { if (e.target.checked) startPaint(); else S.paint = false; });
for (const [id, put] of [['cBase', v => { S.base = v; }], ['cHigh', v => { zone().color = v; zone().mine = true; }], ['cLow', v => { zone().low = v; zone().mine = true; }]]) { $(id).oninput = e => { dragging = true; edit(() => put(e.target.value), id); }; $(id).onchange = () => { dragging = false; queued = true; pump(); }; }
$('two').onchange = e => edit(() => { zone().two = e.target.checked; if (!zone().low) zone().low = look(zone())[1]; });
$('match').onclick = () => edit(() => { const z = zone(); z.mine = false; z.fil = z.lowFil = null; suit(z); });
ctls.push(() => { const z = zone(), flat = z.src.id === 'plain', art = z.src.kind !== 'pattern'; $('paint').checked = S.paint; $('inks').hidden = !S.paint; $('cBase').value = S.base; $('cHigh').value = highOf(z, S.on); $('cLow').value = lowOf(z); $('two').checked = !!z.two;
  $('twoBox').hidden = flat || art; $('lowBox').hidden = flat || (!art && !z.two); $('levelBox').hidden = flat || art || !z.two; $('match').hidden = flat || art || (!z.mine && z.color === look(z)[0]);
  $('lowBox').lastElementChild.textContent = art ? 'Behind it' : 'Low parts'; const n = usedInks().length; $('inkNote').textContent = n > 1 ? `Your slicer needs ${n} filaments, in this order: model, then each texture. Set them up before opening the file.` + (n > 32 ? ' That is too many: OrcaSlicer reads at most 32.' : n > 15 ? ' PrusaSlicer reads at most 15.' : '') : ''; });

let who = 1; // whose filament the controls below show: 0 the model, 1 this texture, 2 its low parts
const SETS = { 'Silk, one color': { Gold: ['#d9a62e'], Silver: ['#c3c7cd'], Copper: ['#c06a3c'], Bronze: ['#8f6a35'], Red: ['#c2202c'], Blue: ['#2458c4'], Green: ['#1f9150'], Purple: ['#7a35b8'], White: ['#f0eee8'] },
  'Silk, two colors': { 'Gold and silver': ['#d9a62e', '#c3c7cd'], 'Red and gold': ['#c2202c', '#dfae35'], 'Blue and green': ['#2354cc', '#22a765'], 'Purple and teal': ['#7a35b8', '#1fa3a3'], 'Black and copper': ['#26242a', '#c06a3c'], 'Pink and blue': ['#e0569a', '#3a78dc'] },
  'Silk, three colors': { 'Red, yellow, blue': ['#cc2230', '#e8b92c', '#2559cc'], 'Gold, silver, copper': ['#d9a62e', '#c3c7cd', '#c06a3c'], 'Blue, purple, pink': ['#2a62d8', '#7a35b8', '#e0569a'], 'Green, gold, purple': ['#1f9150', '#dfae35', '#7a35b8'] },
  'Matte, one color': { Charcoal: ['#37383c'], Bone: ['#e6dcc6'], Terracotta: ['#b8603f'], Sage: ['#8a9a78'], Slate: ['#5d6f82'], Mustard: ['#c99a3a'], Plum: ['#6b3f5a'] },
  'Matte, two and three colors': { 'Bone and charcoal': ['#e6dcc6', '#37383c'], 'Sage and terracotta': ['#8a9a78', '#b8603f'], 'Red, white, blue': ['#a83a3a', '#e6e2d8', '#3b5688'], 'Sage, bone, slate': ['#8a9a78', '#e6dcc6', '#5d6f82'], 'Plum, mustard, teal': ['#6b3f5a', '#c99a3a', '#3c7f7c'] },
  Rainbow: { 'Silk rainbow': ['#d8262c', '#ecc02e', '#26a55a', '#2b5fd6'], 'Matte pastel': ['#e3a0a6', '#ead9a0', '#a6cfae', '#a3b9dd'], 'Silk sunset': ['#f0b13a', '#e2572f', '#b52a6c', '#5a2f9e'], 'Silk ocean': ['#1b3f8f', '#2487c4', '#38c0b0', '#d6ecdf'] } };
const setList = Object.entries(SETS).flatMap(([g, o]) => Object.entries(o).map(([name, c]) => ({ g, name, c, finish: g.startsWith('Matte') || name.startsWith('Matte') ? 'matte' : 'silk', kind: g === 'Rainbow' ? 'rainbow' : ['one', 'two', 'three'][c.length - 1] })));
for (const g of Object.keys(SETS)) { const o = document.createElement('optgroup'); o.label = g; setList.forEach((s, i) => { if (s.g === g) o.append(new Option(s.name, i)); }); $('fSet').append(o); }
const slotFil = () => (who === 0 ? S.fil : who === 1 ? zone().fil : zone().low ? zone().lowFil : S.fil) || PLAINFIL, slotColor = () => who === 0 ? S.base : who === 1 ? highOf(zone(), S.on) : lowOf(zone());
function putFil(f, color) { const z = zone(); if (who === 0) { S.fil = f; if (color) S.base = color; return; } if (who === 1) { z.fil = f; z.color = color || highOf(z, S.on); } else { z.low = color || lowOf(z); z.lowFil = f; } if (color || f.kind !== 'one') z.mine = true; }
const spin = (c, by) => { const o = {}, q = new THREE.Color(c); q.getHSL(o, THREE.SRGBColorSpace); return '#' + q.setHSL((o.h + by) % 1, max(o.s, 0.55), clamp(o.l, 0.35, 0.65), THREE.SRGBColorSpace).getHexString(); };
seg('fWho', () => who, v => { who = +v; render(); });
seg('fFinish', () => slotFil().finish, v => edit(() => putFil({ ...slotFil(), finish: v })));
seg('fKind', () => slotFil().kind, v => edit(() => { const f = slotFil(), n = KINDS[v], c = slotColor(), more = f.more.slice(); for (let i = more.length; i < n; i++) more.push(spin(c, (i + 1) / (n + 1))); putFil({ ...f, kind: v, more }); }));
$('fSet').onchange = e => { const s = setList[e.target.value]; e.target.value = ''; if (s) edit(() => putFil({ finish: s.finish, kind: s.kind, more: s.c.slice(1) }, s.c[0])); };
[1, 2, 3].forEach(i => { const el = $('f' + i); el.oninput = () => { dragging = true; edit(() => { const f = slotFil(), more = f.more.slice(); more[i - 1] = el.value; putFil({ ...f, more }); }, 'f' + i); }; el.onchange = () => { dragging = false; queued = true; pump(); }; });
ctls.push(() => { const z = zone(), low = !$('lowBox').hidden; if (who === 2 && !low) who = 1; const f = slotFil(), n = KINDS[f.kind]; $('fWho').lastElementChild.hidden = !low; for (const b of $('fWho').children) b.setAttribute('aria-checked', +b.dataset.v === who);
  $('fMore').hidden = !n; [1, 2, 3].forEach(i => { $('f' + i).parentElement.hidden = i > n; if (i <= n) $('f' + i).value = f.more[i - 1]; }); $('fadeBox').hidden = n !== 3;
  $('filNote').textContent = [n === 1 || n === 2 ? 'The colors sit side by side in the filament, so they shift as you turn the model.' : n === 3 ? 'The color changes with height. The real length depends on the spool and the size of the print.' : '', n || f.finish !== 'std' ? 'This is only an example of the look. The saved file holds the first color, and the real print will vary.' : ''].join(' ').trim(); showFils(); });

/* ---------- cutting into parts, and joints ---------- */
var recut = null, nextCuts = null, picked = -1, moved = 0, rest = null; // recut: a cut being worked out. picked: the cut being changed, -1 = all of them
const ABOUT = { hinge: 'A pin inside a ring. Bends side to side and prints in one piece.', rings: 'Two round rings through each other. Moves in every direction, like a chain, and fits smaller models than a hinge.', pins: 'Makes two parts with matching holes, plus loose pins to glue in.', screw: 'Makes two parts that screw together: a threaded stud on one, the hole for it in the other. The cut is always flat.', plain: 'Makes two parts with flat faces to glue.' };
const isJoint = c => c.kind === 'hinge' || c.kind === 'rings', autoGap = n => max(0.3, round(n * 1.1 * 20) / 20);
const cutHint = () => armed ? (prefs.cutHow === 'paint' ? 'Now paint a line across the model, from one side to the other.' : 'Now drag a line right across the model.') : `Drag to turn the model. To cut, hold Shift and ${prefs.cutHow === 'paint' ? 'paint' : 'drag'} across it, or press Draw a cut.`;
const wish = () => ({ kind: 'hinge', gap: 0, size: 0.5, bend: 25, face: 'dome', ...prefs.cut }), isThread = c => c.kind === 'hole' || c.kind === 'post', realCuts = () => S.cuts.filter(c => !isThread(c)), place = i => S.cuts.slice(0, i).filter(c => isThread(c) === isThread(S.cuts[i])).length + 1; // threads and cuts share one list, each numbered from 1
const current = () => (S.cuts[picked] && !isThread(S.cuts[picked]) ? S.cuts[picked] : realCuts().pop()) || wish(), working = () => realCuts().length ? 'Working out the joints' : S.cuts.length ? 'Making the threads' : 'Putting it back together';
function startCut(remap, was) { recut = { remap, old: model, sel: S.sel, pick: S.pick, was: was || snap() }; token++; hover = -1; busy(working()); send({ type: 'cuts', cuts: S.cuts, angle: S.angleTol }); render(); }
function changeCuts(fn, tag = '') { // the model is cut again from the original each time, so any joint can be changed later
  if (!model) return; if (recut) { nextCuts = fn(structuredClone(nextCuts || S.cuts)); return; }
  const was = snap(), now = performance.now(); if (!(tag && tag === lastTag && now - lastAt < 2500)) { undoStack.push(was); if (undoStack.length > 80) undoStack.shift(); } lastTag = tag; lastAt = now; redoStack.length = 0;
  S = { ...S, cuts: fn(structuredClone(S.cuts)) }; picked = min(picked, S.cuts.length - 1); startCut(true, was);
}
function carry({ old, sel, pick, ap }, m) { // textures and areas follow their triangles onto the cut model
  const from = new Map(), mid = (p, t, f) => { const q = [0, 1, 2].map(k => (p[t * 9 + k] + p[t * 9 + 3 + k] + p[t * 9 + 6 + k]) / 3); return f ? f(q) : q; };
  for (let t = 0; t < old.nt; t++) { const s = old.src ? old.src[t] : t; if (s < 0) continue; const l = from.get(s); if (l === undefined) from.set(s, t); else if (typeof l === 'number') from.set(s, [l, t]); else l.push(t); }
  const to = new Int32Array(m.nt).fill(-1), back = new Map(); for (let t = 0; t < m.nt; t++) { const s = m.src ? m.src[t] : t; if (s < 0) continue; let l = from.get(s); if (l === undefined) continue; if (typeof l !== 'number') { const c = mid(m.pos, t); let b = l[0], bd = 1e9; for (const o of l) { const q = mid(old.pos, o, ap), d = hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]); if (d < bd) { bd = d; b = o; } } l = b; } to[t] = l; if (!back.has(l)) back.set(l, t); }
  // skin that a removed or narrowed gap gives back takes after whatever is closest and faces the same way
  const lost = []; for (let t = 0; t < m.nt; t++) if (to[t] < 0 && (!m.src || m.src[t] >= 0)) lost.push(t);
  if (lost.length) { const nor = (p, t) => { const o = t * 9, a = [0, 1, 2].map(k => p[o + 3 + k] - p[o + k]), b = [0, 1, 2].map(k => p[o + 6 + k] - p[o + k]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = hypot(...n) || 1; return n.map(v => v / l); };
    const every = Math.ceil(lost.length * old.nt / 3e8), C = [], ids = []; for (let t = 0; t < old.nt; t += every) if (!old.src || old.src[t] >= 0) { ids.push(t); C.push(...mid(old.pos, t, ap), ...nor(old.pos, t)); }
    const F = Float32Array.from(C); for (const t of lost) { const c = mid(m.pos, t), n = nor(m.pos, t); let bd = 1e9; for (let i = 0; i < ids.length; i++) { const o = i * 6, x = F[o] - c[0], y = F[o + 1] - c[1], z = F[o + 2] - c[2], d = x * x + y * y + z * z + 20 * (1 - F[o + 3] * n[0] - F[o + 4] * n[1] - F[o + 5] * n[2]); if (d < bd) { bd = d; to[t] = ids[i]; } } } }
  let top = 0; if (pick) for (const v of pick) if (v > top) top = v;
  S.sel = Uint8Array.from(to, o => o < 0 ? 0 : sel[o]); S.pick = pick && Int32Array.from(to, (o, t) => o < 0 ? top + 1 + m.region[t] : pick[o]); S.strokes = S.strokes.map(s => ({ ...s, t: back.get(s.t) ?? 0 }));
}
function paintedCut(pts) { // a freehand line: the straight line through it sets the direction, the line itself shapes the cut
  let len = 0; const q = [pts[0]]; for (const p of pts.slice(1)) { const l = q[q.length - 1], d = hypot(p[0] - l[0], p[1] - l[1]), n = Math.ceil(d / 5); len += d; for (let i = 1; i <= n; i++) q.push([l[0] + (p[0] - l[0]) * i / n, l[1] + (p[1] - l[1]) * i / n]); }
  const a = q[0], b = q[q.length - 1]; if (len < 12) return hint(cutHint()); if (hypot(b[0] - a[0], b[1] - a[1]) < len * 0.35) return hint('Paint across the model from one side to the other, without going back or around.');
  const on = q.map(p => ({ s: p, h: hit(...p) })).filter(p => p.h); if (on.length < 3) return hint(cutHint());
  const m = [0, 1].map(k => on.reduce((t, p) => t + p.s[k], 0) / on.length); let xx = 0, xy = 0, yy = 0; for (const { s } of on) { const x = s[0] - m[0], y = s[1] - m[1]; xx += x * x; xy += x * y; yy += y * y; } const t = 0.5 * Math.atan2(2 * xy, xx - yy), d = [Math.cos(t), Math.sin(t)], u = on.map(p => (p.s[0] - m[0]) * d[0] + (p.s[1] - m[1]) * d[1]), lo = min(...u), hi = max(...u);
  let c = 0; u.forEach((v, i) => { if (Math.abs(v - (lo + hi) / 2) < Math.abs(u[c] - (lo + hi) / 2)) c = i; }); const every = Math.ceil(on.length / 60), path = on.filter((_, i) => i % every === 0 || i === on.length - 1).map(p => p.h.p.map(v => +v.toFixed(3)));
  addCut({ x: m[0] + d[0] * lo, y: m[1] + d[1] * lo, x2: m[0] + d[0] * hi, y2: m[1] + d[1] * hi }, { h: on[c].h, s: on[c].s, path });
}
function addCut(l, paint) {
  if (l.x2 === undefined || hypot(l.x2 - l.x, l.y2 - l.y) < 12) return hint(cutHint()); const r = canvas.getBoundingClientRect();
  const at = (x, y) => new THREE.Vector3((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2, 0.5).unproject(cam).sub(cam.position), n = at(l.x, l.y).cross(at(l.x2, l.y2)).normalize();
  const on = []; for (let i = 0; i <= 40; i++) { const h = hit(l.x + (l.x2 - l.x) * i / 40, l.y + (l.y2 - l.y) * i / 40); if (h) on.push(h); } if (!on.length && !paint) return hint(cutHint());
  const h = paint ? paint.h : on[on.length >> 1], w = wish(), c = { p: h.p.map((v, i) => v - h.n[i] * 0.05), n: [n.x, n.y, n.z], ...w, flip: false, noz: prefs.nozzle }; if (paint) { const d = at(...paint.s).normalize(); c.path = paint.path; c.dir = [d.x, d.y, d.z]; }
  arm(false); picked = -1; changeCuts(q => [...q, c]);
}
const setCut = (k, v, tag) => { prefs.cut = { ...prefs.cut, [k]: v }; if (realCuts().length) changeCuts(c => c.map((q, i) => !isThread(q) && (picked < 0 || picked === i) ? { ...q, [k]: v } : q), tag); render(); save(); };
seg('cKind', () => current().kind, v => setCut('kind', v)); seg('cFace', () => current().face || 'flat', v => setCut('face', v)); seg('cHow', () => prefs.cutHow || 'line', v => { prefs.cutHow = v; hint(cutHint()); save(); render(); });
for (const [k, label, unit, lo, hi, st, of, to] of [['gap', 'Gap', 'mm', 0.15, 1, 0.05, v => v || autoGap(prefs.nozzle), v => v], ['size', 'Joint size', '%', 0, 100, 5, v => v * 100, v => v / 100], ['bend', 'Bend', '°', 10, 45, 1, v => v, v => v]]) {
  const row = document.createElement('div'), id = 'j-' + k; row.className = 'ctl'; row.id = id + '-row'; const lab = Object.assign(document.createElement('label'), { textContent: label, htmlFor: id }), s = Object.assign(document.createElement('input'), { type: 'range', id, min: lo, max: hi, step: st }), w = document.createElement('span'), n = Object.assign(document.createElement('input'), { type: 'number', id: id + '-n', min: lo, max: hi, step: 'any' }); n.setAttribute('aria-label', label); w.className = 'num'; w.append(n, unit); row.append(lab, s, w); $('cSet').append(row);
  s.oninput = () => { n.value = +(+s.value).toFixed(2); }; s.onchange = () => setCut(k, to(+s.value), id); n.onchange = () => { if (n.value !== '' && isFinite(n.value)) setCut(k, to(clamp(+n.value, lo, hi)), ''); };
  ctls.push(() => { const v = +of(current()[k]).toFixed(2); if (document.activeElement !== n) n.value = v; if (!s.matches(':active')) s.value = v; });
}
const WHY = { upright: 'Joints bend side to side, so the cut has to stand upright. Draw it from above, turn the model under Model size and turn, or use Pins.', miss: 'This line misses the model.', joined: 'The two sides are still connected, so nothing was cut. Draw the line right across the model, past both edges.', loops: 'A screw can only go through one place, and here the cut goes through several. Move it, or use Pins.', broken: 'The joint does not form cleanly here. Move it, or try another size.' };
function cutNotes(brief) { // -> [warn, text]
  if (!model || !realCuts().length || recut) return []; const rep = (model.report || []).filter(r => !r.thread), list = realCuts(), out = [], many = list.length > 1, up = []; let fine = 0;
  if (model.repaired && !brief) out.push([0, 'The file had holes or shared edges. They were closed before cutting.']);
  rep.forEach((r, i) => { const c = list[i], who = many ? (isJoint(c) ? 'Joint ' : 'Cut ') + (i + 1) + ': ' : '', say = t => out.push([1, who + (who ? t : t[0].toUpperCase() + t.slice(1))]); if (!c) return;
    if (!r.ok) return say(r.why === 'small' ? `too thin here${r.need ? `. A ${{ rings: 'pair of rings', screw: 'screw' }[c.kind] || 'hinge'} needs about ${fmt(r.need[0])} mm across and ${fmt(r.need[1])} mm tall${r.have ? `, and this spot is ${fmt(r.have[0])} by ${fmt(r.have[1])} mm at most` : ''}` : ''}. ${c.kind === 'hinge' ? 'Move it, try Rings, which fit smaller spots, or make the model bigger.' : 'Move it, or make the model bigger.'}` : WHY[r.why] || WHY.broken);
    let bad = false; const warn = t => { bad = true; say(t); };
    if (r.loose?.length) warn(`the parts could slip apart ${r.loose[0] === 'along' ? 'when pulled' : r.loose[0]}. Try a larger size.`);
    if (r.bend !== undefined && r.bend < (c.kind === 'hinge' ? min(r.asked - 5, 40) : 8)) warn(`bends only about ${r.bend}° each way before it touches.`);
    if (r.gap && isJoint(c) && r.gap < (c.noz || 0.4) * 0.7) { if (doc.sample !== 'gaptest') warn(`a ${fmt(r.gap)} mm gap may fuse with a ${c.noz} mm nozzle.`); }
    if (r.flat && !brief) out.push([0, (who || '') + (who ? 'r' : 'R') + 'ounded faces do not fit here, so this one is flat.']);
    if (c.kind === 'rings' && r.dims?.bar < 1.2) warn(`the rings are only ${fmt(r.dims.bar)} mm thick here, so they may snap. A larger model or joint size makes them stronger.`);
    if (r.scraps) warn(`the opening also cuts ${r.scraps === 1 ? 'a piece' : r.scraps + ' pieces'} loose. Try a smaller Bend, or another spot.`);
    if (r.through > 1 && !brief) out.push([0, (who || '') + (who ? 't' : 'T') + `his body loops around, so the cut goes through it in ${r.through} places.`]);
    if (c.kind === 'screw') { if (r.bump) warn('other parts of the model bump into each other when it is turned. Move the cut, or use Pins.'); if (!brief) out.push([0, (who || '') + (who ? 'the' : 'The') + ` screw is ${fmt(r.dims.d)} mm wide and ${fmt(r.dims.len)} mm long.`]); }
    if (r.close) warn('very close to its neighbor. Space them out so both stay strong.');
    if (r.lift > 0.6 && isJoint(c)) { bad = true; up.push([i + 1, r.lift]); }
    if (r.warn === 'thinpin') warn('too small for pins, so it is a plain cut.'); if (!bad) fine++; });
  if (up.length) out.push([1, `${many ? `Joint${up.length > 1 ? 's' : ''} ${up.map(u => u[0]).join(', ')}` : 'The joint'} ${up.length > 1 ? 'are' : 'is'} up off the bed (${fmt(max(...up.map(u => u[1])))} mm${up.length > 1 ? ' at most' : ''}), so print with supports.`]);
  if (fine) out.unshift([0, brief ? `${fine === rep.length ? (fine === 1 ? 'The cut is' : `All ${fine} cuts are`) : `${fine} of ${rep.length} cuts are`} good.` : fine === rep.length ? (many ? `All ${fine} checked: ` : 'Checked: ') + (list.every(isJoint) ? 'held together, and free to bend.' : 'clean cuts.') : `${fine} of ${rep.length} work.`]);
  return brief ? out.filter(([w], i) => w ? i < 3 : true) : out;
}
const badCut = i => { const r = model?.report?.[i]; return !!r && !recut && (!r.ok || !!r.loose?.length); };
function drawCuts() {
  const list = $('cList'), mk = (t, i) => { const b = document.createElement('button'); b.textContent = t; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', picked === i); if (badCut(i)) b.className = 'bad'; b.onclick = () => { picked = i; render(); redraw(); }; return b; };
  const mine = S.cuts.map((_, i) => i).filter(i => !isThread(S.cuts[i])), has = mine.length; if (picked >= 0 && !S.cuts[picked]) picked = -1; list.hidden = has < 2; list.replaceChildren(mk('All', -1), ...mine.map(i => mk(String(place(i)), i))); if (has === 1 && mine[0] === picked) picked = -1;
  const c = current(), j = isJoint(c); $('cAbout').textContent = ABOUT[c.kind]; $('j-gap-row').hidden = c.kind === 'plain'; $('j-size-row').hidden = c.kind === 'plain'; $('j-bend-row').hidden = c.kind !== 'hinge' && !(c.kind === 'rings' && c.face === 'dome'); $('cFaceRow').hidden = c.kind !== 'rings'; $('cHowRow').hidden = c.kind === 'screw'; $('cFlip').hidden = !j && c.kind !== 'screw'; $('cFlip').disabled = $('cDel').disabled = $('cClear').disabled = !has; $('cDel').hidden = has > 1 && picked < 0; $('cClear').hidden = has < 2; { const g = growth(); $('cGrow').hidden = !g; $('cGrow').textContent = `Scale the model to ${g}% so they fit`; } $('moveBox').hidden = !model?.report?.some(r => r.ok && !r.thread);
  $('cIssues').replaceChildren(...(has ? cutNotes(false) : [[0, `Press Draw a cut, or hold Shift, and ${prefs.cutHow === 'paint' ? 'paint' : 'drag'} a line across the model where it should part.`]]).map(note));
  drawThreads(mk);
  const n = S.cuts.map((_, i) => i).filter(i => tool === (isThread(S.cuts[i]) ? 'thread' : 'cut')); $('marks').replaceChildren(...n.map(i => { const b = document.createElement('button'); b.textContent = place(i); b.dataset.i = i; b.title = 'Change this one'; b.setAttribute('aria-pressed', picked === i); if (badCut(i)) b.className = 'bad'; b.onclick = () => { picked = picked === i ? -1 : i; render(); redraw(); }; return b; })); redraw();
}
function placeMarks() { const m = $('marks'); if (tool !== 'cut' && tool !== 'thread') { if (m.children.length) m.replaceChildren(); return; } const r = canvas.getBoundingClientRect(), v = new THREE.Vector3(); [...m.children].forEach(b => { const i = +b.dataset.i, c = S.cuts[i]; if (!c) return; const R = model?.report?.[i], q = R?.pivot && moved ? moveOf(i) : null; v.set(...c.p); if (q) v.applyMatrix4(q); world.localToWorld(v).project(cam); b.style.left = (v.x + 1) / 2 * r.width + 'px'; b.style.top = (1 - v.y) / 2 * r.height + 'px'; }); }
$('cFlip').onclick = () => changeCuts(c => c.map((q, i) => !isThread(q) && (picked < 0 || picked === i) ? { ...q, flip: !q.flip } : q));
const drop = th => { const mine = S.cuts.map((_, i) => i).filter(i => isThread(S.cuts[i]) === th), i = mine.length === 1 ? mine[0] : picked; if (!mine.includes(i)) return; picked = -1; changeCuts(c => c.filter((_, j) => j !== i)); }, dropAll = th => { picked = -1; changeCuts(c => c.filter(q => isThread(q) !== th)); };
$('cDel').onclick = () => drop(false); $('cClear').onclick = () => dropAll(false); $('tDel').onclick = () => drop(true); $('tClear').onclick = () => dropAll(true);

/* ---------- threads ---------- */
const TURN = { hole: 'A threaded hole for a screw. Click the model where it should go.', post: 'A threaded post that stands on the model. Click where it should go.', there: 'Adds a thread to a round hole or peg the model already has. Click inside the hole or on the side of the peg.' };
const SIZES = [...$('tSize').options].filter(o => o.value).map(o => o.value.split(',').map(Number)), threadGap = n => max(0.1, round(n * 0.5 * 20) / 20);
const pitchFor = d => { const m = SIZES.slice(0, 10), i = clamp(m.findIndex(q => q[0] > d) - 1, -1, 9); if (d <= m[0][0]) return 0.7; if (d >= 30) return min(5, round((3.5 + (d - 30) / 12) * 20) / 20); const [a, b] = [m[i], m[i + 1]]; return round((a[1] + (b[1] - a[1]) * (d - a[0]) / (b[0] - a[0])) * 20) / 20; };
const wishT = () => { const w = { kind: 'hole', d: 8, pitch: 1.25, len: 0, gap: 0, aim: 'face', mate: false, ...prefs.thread }; return { ...w, auto: !w.len, len: w.len || round(w.d * 1.5) }; };
const currentT = () => (S.cuts[picked] && isThread(S.cuts[picked]) ? S.cuts[picked] : S.cuts.filter(isThread).pop()) || wishT();
const threadHint = () => wishT().kind === 'there' ? 'Click a round hole or peg to thread it. Drag to turn.' : `Click the model to add a threaded ${wishT().kind}. Drag to turn.`;
const aimed = (h, w) => { const R = model.regions[h.face], n = R.kind === 'plane' ? R.n : h.n; if (w.aim !== 'axis') return n; const i = [0, 1, 2].reduce((a, b) => Math.abs(n[b]) > Math.abs(n[a]) ? b : a); return n.map((v, j) => j === i ? Math.sign(v) : 0); };
function roundAt(face) { // is this face the wall of a round hole or peg? -> its middle line and radius
  const A = model.regions[face].axis; if (!A) return null; const u = Math.abs(A[2]) < 0.9 ? [A[1], -A[0], 0] : [0, A[2], -A[1]], l = hypot(...u), e = u.map(v => v / l), f = [A[1] * e[2] - A[2] * e[1], A[2] * e[0] - A[0] * e[2], A[0] * e[1] - A[1] * e[0]], dot = (a, o) => a[0] * model.pos[o] + a[1] * model.pos[o + 1] + a[2] * model.pos[o + 2];
  const q = []; let lo = 1e9, hi = -1e9, side = 0; for (let t = 0; t < model.nt; t++) if (model.region[t] === face) for (let k = 0; k < 3; k++) { const o = t * 9 + k * 3, h = dot(A, o); q.push([dot(e, o), dot(f, o), t]); lo = min(lo, h); hi = max(hi, h); }
  const n = q.length, mx = q.reduce((s, p) => s + p[0], 0) / n, my = q.reduce((s, p) => s + p[1], 0) / n; let a = 0, b = 0, c = 0, d = 0, g = 0; for (const p of q) { const x = p[0] - mx, y = p[1] - my, z = x * x + y * y; a += x * x; b += x * y; c += y * y; d += x * z; g += y * z; }
  const D = 2 * (a * c - b * b); if (!(Math.abs(D) > 1e-9)) return null; const cx = mx + (d * c - g * b) / D, cy = my + (g * a - d * b) / D, rs = q.map(p => hypot(p[0] - cx, p[1] - cy)), r = rs.reduce((s, v) => s + v, 0) / n; if (rs.some(v => Math.abs(v - r) > max(0.05, r * 0.02))) return null;
  const seen = new Set(); q.forEach(p => { seen.add(Math.floor((Math.atan2(p[1] - cy, p[0] - cx) / Math.PI + 1) * 3.999)); const N = p[2] * 3, x = p[0] - cx, y = p[1] - cy; side += [0, 1, 2].reduce((s, i) => s + model.normal[N + i] * (e[i] * x + f[i] * y), 0); }); if (seen.size < 6) return null;
  const at = h => [0, 1, 2].map(i => e[i] * cx + f[i] * cy + A[i] * h); return { r, A, lo, hi, at, hole: side < 0 };
}
const fitTo = (r, hole) => { const near = SIZES.map(([d, p]) => ({ d, pitch: p, off: hole ? (d - 1.0825 * p) / (2 * r) - 1 : d / (2 * r) - 1 })).filter(q => q.off > -0.03 && q.off < (hole ? 0.08 : 0.02)).sort((a, b) => Math.abs(a.off) - Math.abs(b.off))[0]; if (near) return { d: near.d, pitch: near.pitch }; const p = pitchFor(2 * r); return { d: +(2 * r + (hole ? 1.0825 * p : 0)).toFixed(2), pitch: p }; }; // the standard size this hole or peg was made for, else one that just fits
function addThread(h) {
  if (recut) return; if (made(h.t)) return hint('That is part of a thread or cut already. Click the model itself.');
  const w = wishT(), R = w.kind === 'post' ? null : roundAt(h.face), base = { gap: w.gap, aim: w.aim, mate: w.mate, noz: prefs.nozzle }; let c;
  if (w.kind === 'there' && !R) return hint('That is not a round hole or peg. Click inside a hole, or on the side of a peg.');
  if (R && (w.kind === 'there' || R.hole)) { const mid = R.at((R.lo + R.hi) / 2), v = world.worldToLocal(cam.position.clone()), up = [v.x, v.y, v.z].reduce((s, x, i) => s + (x - mid[i]) * R.A[i], 0) >= 0, fit = fitTo(R.r, R.hole), deep = R.hi - R.lo; c = { kind: R.hole ? 'hole' : 'post', p: R.at(up ? R.hi : R.lo), n: up ? R.A : R.A.map(x => -x), bore: R.r, deep, ...fit, len: +min(deep, max(12, fit.d * 2.5)).toFixed(2), ...base }; }
  else c = { kind: w.kind, p: h.p, n: aimed(h, { aim: 'face' }), d: w.d, pitch: w.pitch, len: w.len, ...base };
  ring.visible = false; picked = -1; changeCuts(q => [...q, c]); hint(c.bore ? `This ${c.kind === 'hole' ? 'hole' : 'peg'} is ${fmt(2 * c.bore)} mm wide. The thread was sized to match.` : threadHint());
}
const setThread = (o, tag) => { // the settings count for the picked thread, or for all of them, and for the next one
  const { own, ...keep } = o; prefs.thread = { ...prefs.thread, ...keep }; if (o.d && !own && !prefs.thread.len) delete prefs.thread.len;
  if (S.cuts.some(isThread)) changeCuts(c => c.map((q, i) => { if (!isThread(q) || (picked >= 0 && picked !== i)) return q; const n = { ...q, ...keep }; if (o.d && !prefs.thread.len && !q.bore) n.len = round(n.d * 1.5); if (q.bore) { n.kind = q.kind; n.len = min(n.len, q.deep); } return n; }), tag); render(); save(); };
seg('tKind', () => wishT().kind, v => { prefs.thread = { ...prefs.thread, kind: v }; const i = picked >= 0 ? picked : S.cuts.filter(isThread).length === 1 ? S.cuts.findIndex(isThread) : -1; if (v !== 'there' && picked >= 0 && !S.cuts[i].bore) changeCuts(c => c.map((q, j) => j === i ? { ...q, kind: v } : q)); hint(threadHint()); render(); save(); });
seg('tAim', () => currentT().aim, v => setThread({ aim: v })); $('tMate').onchange = e => setThread({ mate: e.target.checked });
let ownSize = false; $('tSize').onchange = e => { ownSize = !e.target.value; if (ownSize) return render(); const [d, pitch] = e.target.value.split(',').map(Number); setThread({ d, pitch }); };
for (const [k, label, lo, hi, st, of] of [['d', 'Diameter', 3, 80, 0.5, v => v], ['pitch', 'Pitch', 0.5, 6, 0.05, v => v], ['len', 'Length', 2, 80, 0.5, v => v], ['gap', 'Gap', 0.05, 0.6, 0.05, v => v || threadGap(prefs.nozzle)]]) {
  const row = document.createElement('div'), id = 't-' + k; row.className = 'ctl'; row.id = id + '-row'; const lab = Object.assign(document.createElement('label'), { textContent: label, htmlFor: id }), s = Object.assign(document.createElement('input'), { type: 'range', id, min: lo, max: hi, step: st }), w = document.createElement('span'), n = Object.assign(document.createElement('input'), { type: 'number', id: id + '-n', min: lo, max: k === 'd' || k === 'len' ? 300 : hi, step: 'any' }); n.setAttribute('aria-label', label); w.className = 'num'; w.append(n, 'mm'); row.append(lab, s, w); $('tSet').append(row);
  const put = (v, tag) => setThread(k === 'd' ? { d: v, pitch: pitchFor(v) } : { [k]: v }, tag); s.oninput = () => { n.value = +(+s.value).toFixed(2); }; s.onchange = () => put(+s.value, id); n.onchange = () => { if (n.value !== '' && isFinite(n.value)) put(clamp(+n.value, lo, +n.max), ''); };
  ctls.push(() => { const v = +(+of(currentT()[k])).toFixed(2); if (document.activeElement !== n) n.value = v; if (!s.matches(':active')) s.value = v; });
}
ctls.push(() => { const c = currentT(), v = c.d + ',' + c.pitch, known = [...$('tSize').options].some(o => o.value === v); $('tSize').value = known && !ownSize ? v : ''; $('t-d-row').hidden = $('t-pitch-row').hidden = known && !ownSize; $('tMate').checked = !!c.mate; $('tMateL').textContent = c.kind === 'post' ? 'Add a nut that fits' : c.kind === 'hole' ? 'Add a bolt that fits' : 'Add a bolt or nut that fits'; $('tAimRow').hidden = !!c.bore || (!S.cuts.some(isThread) && wishT().kind === 'there'); });
const note = ([w, t]) => { const li = document.createElement('li'), d = document.createElement('div'); if (w) li.className = 'w'; d.textContent = t; li.append(d); return li; };
function threadNotes(brief) { // -> [warn, text]
  const list = S.cuts.filter(isThread), rep = (model?.report || []).filter(r => r.thread); if (!list.length || recut) return []; const out = [], many = list.length > 1, by = new Map(); let fine = 0;
  const say = (i, t, w = 1) => { if (!by.has(t)) by.set(t, { w, on: [] }); by.get(t).on.push(i + 1); };
  rep.forEach((r, i) => { const c = list[i], was = by.size, n0 = [...by.values()].reduce((s, q) => s + (q.w ? q.on.length : 0), 0); if (!c) return;
    if (!r.ok) return say(i, r.why === 'coarse' ? 'the pitch is too large for this diameter.' : 'there is no solid material here. Delete it and click another spot.');
    if (r.fine) say(i, `a ${fmt(c.pitch)} mm pitch is very fine for a ${c.noz || 0.4} mm nozzle and may not come out. M6 or larger prints better, or use a metal insert.`);
    else if (r.grip < 0.25) say(i, 'the gap leaves little for the thread to grip. Use a smaller gap or a larger thread.');
    if (r.thin) say(i, c.kind === 'hole' ? 'the wall around the hole is thin. Move it, or use a smaller size.' : 'the wall behind this thread is thin.');
    if (r.hang) say(i, 'the surface falls away under the post, so part of it hangs free. Choose Off the surface, or a flatter spot.');
    if (r.scraps) say(i, 'this cuts a piece of the model loose. Move it, or use a smaller size.');
    if (r.lying) say(i, 'it lies on its side, so it will print rough. Turn the model so the thread stands upright if you can.');
    if ([...by.values()].reduce((s, q) => s + (q.w ? q.on.length : 0), 0) === n0) fine++; if (r.exits && !c.bore && !brief) say(i, 'goes right through the model.', 0); });
  if (fine) out.push([0, fine < rep.length ? `${fine} of ${rep.length} threads are good.` : many ? `All ${fine} threads are good.` : 'The thread is good.']);
  for (const [t, { w, on }] of by) out.push([w, many ? `Thread${on.length > 1 ? 's' : ''} ${on.join(', ')}: ${t}` : t[0].toUpperCase() + t.slice(1)]); return brief ? out.filter(([w], i) => !w || i < 3) : out;
}
function drawThreads(mk) {
  const mine = S.cuts.map((_, i) => i).filter(i => isThread(S.cuts[i])), n = mine.length; $('tAbout').textContent = TURN[wishT().kind]; $('tList').hidden = n < 2; $('tList').replaceChildren(mk('All', -1), ...mine.map(i => mk(String(place(i)), i))); $('tDel').disabled = !n; $('tDel').hidden = n > 1 && picked < 0; $('tClear').hidden = n < 2; $('tIssues').replaceChildren(...threadNotes(false).map(note));
}
let mats = [];
const moveOf = i => { const R = model.report[i]; return mats[R.A] || null; };
function setMove(v) { // shows how the joints bend; the saved model is always straight
  moved = v; $('move').value = v; if (!rest || !model?.report) { moved = 0; return; } const n = model.bodies, f = v / 100, size = new Float64Array(n), links = model.report.map((r, i) => ({ ...r, c: S.cuts[i] })).filter(r => r.ok && r.A >= 0 && r.B >= 0 && r.A !== r.B); if (model.body) for (let t = 0; t < model.nt; t++) size[model.body[t]] += model.area[t];
  mats = Array.from({ length: n }, () => null); const main = links[0]?.axis || [1, 0, 0], order = [...size.keys()].sort((a, b) => size[b] - size[a]), far = hypot(...model.box.size) * 0.18;
  for (const s of order) { if (mats[s]) continue; mats[s] = new THREE.Matrix4(); const q = [s]; while (q.length) { const b = q.shift(); for (const r of links) { const o = r.A === b ? r.B : r.B === b ? r.A : -1; if (o < 0 || mats[o]) continue; const d = o === r.A ? 1 : -1, M = new THREE.Matrix4();
    if (r.c && isJoint(r.c)) { const a = f * min(r.bend || 0, r.c.kind === 'hinge' ? r.asked || 60 : 60) * Math.PI / 180 * (d * (r.axis[0] * main[0] + r.axis[1] * main[1]) >= 0 ? 1 : -1); M.makeTranslation(...r.pivot).multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...(r.turn || [0, 0, 1])).normalize(), a)).multiply(new THREE.Matrix4().makeTranslation(...r.pivot.map(x => -x))); } else M.makeTranslation(...r.axis.map(x => x * d * Math.abs(f) * far));
    mats[o] = mats[b].clone().multiply(M); q.push(o); } } }
  if (S.cuts.some(c => c.kind === 'pins')) for (let b = 0; b < n; b++) if (!links.some(r => r.A === b || r.B === b)) mats[b].makeTranslation(Math.abs(f) * far * 1.5, 0, 0); // loose pins step aside
  const p = mesh.geometry.attributes.position, w = mesh.geometry.attributes.normal; if (p.array.length !== rest.pos.length) return; const e = mats.map(m => m.elements);
  for (let i = 0, o = 0; o < p.array.length; i++, o += 3) { const m = e[rest.bod[i]], x = rest.pos[o], y = rest.pos[o + 1], z = rest.pos[o + 2], a = rest.nor[o], b = rest.nor[o + 1], c = rest.nor[o + 2]; for (let k = 0; k < 3; k++) { p.array[o + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]; w.array[o + k] = m[k] * a + m[4 + k] * b + m[8 + k] * c; } }
  p.needsUpdate = w.needsUpdate = true; redraw();
}
$('move').oninput = e => setMove(+e.target.value); $('moveBack').onclick = () => setMove(0);

/* ---------- turning and scaling ---------- */
const mulM = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
let scaled = false;
function transform(m, f = 1) { // applies to the model, brush marks and stamps alike; it starts a fresh undo history
  if (!model || recut) return; const ap = p => [0, 1, 2].map(i => m[i * 3] * p[0] + m[i * 3 + 1] * p[1] + m[i * 3 + 2] * p[2]), rot = p => ap(p).map(x => x / f);
  S = { ...S, zones: S.zones.map(z => ({ ...z, stamp: z.stamp && { p: ap(z.stamp.p), n: rot(z.stamp.n) } })), strokes: S.strokes.map(s => { const p = ap([s.x, s.y, s.z]); return { ...s, x: p[0], y: p[1], z: p[2], r: s.r * f, n: rot(s.n) }; }) };
  if (recut) return; S.cuts = S.cuts.map(c => ({ ...c, p: ap(c.p), n: rot(c.n), ...(c.path ? { path: c.path.map(ap), dir: rot(c.dir) } : {}), ...(c.bore ? { bore: c.bore * f, deep: c.deep * f, len: c.len * f, ...(f === 1 ? {} : fitTo(c.bore * f, c.kind === 'hole')) } : {}) })); // a new thread keeps its real size when the model is scaled; one in an existing hole follows the hole
  if (S.cuts.length) recut = { remap: true, old: model, sel: S.sel, pick: S.pick, was: snap(), ap };
  scaled = f !== 1; undoStack.length = redoStack.length = 0; doc.xform = mulM(m, doc.xform || [1, 0, 0, 0, 1, 0, 0, 0, 1]); token++; thinKey = ''; busy(S.cuts.length ? working() : 'Changing the model'); send({ type: 'xform', m, cuts: S.cuts, angle: S.angleTol });
}
$('modelBox').onclick = e => { const a = e.target.dataset.turn; if (a) transform({ x: [1, 0, 0, 0, 0, -1, 0, 1, 0], y: [0, 0, 1, 0, 1, 0, -1, 0, 0], z: [0, -1, 0, 1, 0, 0, 0, 0, 1] }[a]); };
$('units').onchange = e => { const f = e.target.value / (doc.unit || 1); doc.unit = +e.target.value; transform([f, 0, 0, 0, f, 0, 0, 0, f], f); };
ctls.push(() => { $('units').value = String(doc.unit || 1); });
const wholeSize = () => (model.whole || model.box).size; // before any cuts
const scaleNow = () => { const m = doc.xform; if (!m) return 1; return Math.cbrt(Math.abs(m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]))) / (doc.unit || 1); };
function scaleBy(f) { if (!model || recut || !(f > 0) || !isFinite(f)) return; const big = max(...wholeSize()); f = clamp(f, 1 / big, 2000 / big); if (Math.abs(f - 1) < 1e-6) return render(); transform([f, 0, 0, 0, f, 0, 0, 0, f], f); }
[['Width', 0], ['Depth', 1], ['Height', 2], ['Scale', -1]].forEach(([name, k]) => { // the size of the untextured model; typing one changes all
  const l = document.createElement('label'), w = document.createElement('span'), n = Object.assign(document.createElement('input'), { type: 'number', min: 0, step: 'any', id: 'size-' + name.toLowerCase() }); n.setAttribute('aria-label', name + (k < 0 ? ' in percent' : ' in mm')); w.className = 'num'; w.append(n, k < 0 ? '%' : ''); l.append(name, w); $('sizes').append(l);
  n.onchange = () => { const v = +n.value; if (v > 0) scaleBy(k < 0 ? v / 100 / scaleNow() : v / wholeSize()[k]); else render(); };
  ctls.push(() => { if (model && document.activeElement !== n) n.value = +(k < 0 ? scaleNow() * 100 : wholeSize()[k]).toFixed(k < 0 ? 1 : 2); });
});
[['Bed width', 0], ['Bed depth', 1], ['Bed height', 2]].forEach(([name, k]) => {
  const l = document.createElement('label'), w = document.createElement('span'), n = Object.assign(document.createElement('input'), { type: 'number', min: 30, max: 2000, step: 'any', id: 'bed-' + k }); w.className = 'num'; w.append(n); l.append(name.replace('Bed ', '').replace(/^./, x => x.toUpperCase()), w); n.setAttribute('aria-label', name + ' in mm'); $('bedSizes').append(l);
  n.onchange = () => { const v = +n.value; if (v >= 30 && v <= 2000) { prefs.bed = prefs.bed.map((x, i) => i === k ? v : x); newBed(); } else render(); }; ctls.push(() => { if (document.activeElement !== n) n.value = prefs.bed[k]; });
});
let ownBed = false; const newBed = () => { layBed(); if (model) settleModel(); render(); save(); };
$('bedPick').onchange = e => { ownBed = !e.target.value; if (!ownBed) prefs.bed = e.target.value.split(',').map(Number); newBed(); };
const tooBig = () => { if (!model) return ''; const [x, y, z] = wholeSize(), [w, d, h] = prefs.bed, e = 0.01, flat = (x <= w + e && y <= d + e) || (y <= w + e && x <= d + e); return flat && z <= h + e ? '' : !flat && z > h + e ? 'The model is too wide and too tall for this printer.' : flat ? `The model is ${fmt(z - h)} mm too tall for this printer.` : 'The model is wider than the bed.'; };
ctls.push(() => { const v = prefs.bed.join(), p = $('bedPick'), known = [...p.options].some(o => o.value === v); p.value = known && !ownBed ? v : ''; $('bedSizes').hidden = known && !ownBed; $('bedNote').textContent = tooBig() || 'The bed is drawn at its real size, with a strong line every 50 mm.'; $('bedNote').classList.toggle('over', !!tooBig()); });
const growth = () => { let f = 1; if (!recut) for (const r of model?.report || []) if (!r.ok && r.why === 'small' && r.need && r.have) f = max(f, r.need[0] / r.have[0] * 1.15, r.need[1] / r.have[1] * 1.15); return f > 1 && f < 20 ? Math.ceil(scaleNow() * f * 20) * 5 : 0; }; // the scale at which every joint should fit
$('cGrow').onclick = () => { const g = growth(); if (g) scaleBy(g / 100 / scaleNow()); };

/* ---------- presets ---------- */
const spool = (z, i) => { const f = z.fil, n = f ? KINDS[f.kind] : 0, c = highOf(z, i); return n ? `linear-gradient(90deg, ${[c, ...f.more.slice(0, n)].join()})` : c; };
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
  const name = doc.name.replace(/\.[^.]+$/, '') + '-textured'; send({ type: 'export', ...plain(), target: prefs.quality, cap: max(CAP, model.nt + 1e6), format: prefs.format, name, inks: withFlats(inks()), keys: withFlats(inkKeys()), same: sameInk() });
};
async function giveFile(filename, data) { if (downloads) return downloads.save({ filename, data }); const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); }
async function finishExport(m) {
  busy(''); exporting = false; $('export').disabled = false; m.filename = doc.name.replace(/\.[^.]+$/, '') + '-textured.' + (prefs.format === 'obj' || (prefs.format === 'stl' && m.pieces > 1) ? 'zip' : prefs.format);
  m.line = `${m.nt.toLocaleString()} triangles, ${m.pieces > 1 ? m.pieces + ' separate parts, ' : ''}${m.colors?.length > 1 && prefs.format === '3mf' ? m.colors.length + ' colors, ' : ''}${(m.blob.size / 1e6).toFixed(1)} MB, ${m.open || m.tangled ? (m.open + m.tangled).toLocaleString() + ' open or shared edges, as in the original' : 'watertight'}${m.capped ? '. Detail was eased to stay within 3 million triangles' : ''}.`;
  window.lastExport = m; pump(); await offer(m);
}
async function offer(m) {
  const say = t => { $('est').textContent = t; };
  try {
    if (downloads) say('Confirm the save. ' + m.line); await giveFile(m.filename, m.blob);
    ready = null; $('export').textContent = 'Save model'; say((downloads ? 'Saved ' : 'Finished ') + m.filename + ': ' + m.line);
  } catch (e) {
    const c = e?.code; if (['declined', 'rate_limited', 'unavailable'].includes(c) || !c) { ready = m; $('export').textContent = 'Save ' + m.filename; say(c === 'declined' ? 'Not saved. The file is ready if you change your mind.' : 'The save did not go through. Press again to retry.'); }
    else say(c === 'too_large' ? 'That file is too large to save here. Pick a coarser detail level.' : c === 'host_unavailable' ? 'This app cannot save files. Open the page in a browser on your computer.' : 'This view could not save the file (' + c + ').');
  }
}
function stale() { if (ready) { ready = null; $('export').textContent = 'Save model'; } }

/* ---------- remembering your work ---------- */
const db = new Promise(res => { try { const r = indexedDB.open('texture-press', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch { res(null); } });
async function save() { store.set('prefs', prefs); const d = await db; if (!d || !model) return; try { d.transaction('kv', 'readwrite').objectStore('kv').put({ v: 1, doc, S: snap(), images: usedImages() }, 'work'); } catch {} }
async function restore() { const d = await db; if (!d) return null; return new Promise(res => { try { const q = d.transaction('kv').objectStore('kv').get('work'); q.onsuccess = () => res(q.result); q.onerror = () => res(null); } catch { res(null); } }); }

/* ---------- keys ---------- */
addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { e.preventDefault(); return k === 'y' || e.shiftKey ? step(redoStack, undoStack) : step(undoStack, redoStack); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === 'f') setTool('face'); else if (k === 's') setTool('split'); else if (k === 't') $('turns').firstElementChild.click(); else if (k === 'b') setTool('brush'); else if (k === 'm' && !$('mSmooth').hidden && !$('mSmooth').disabled) mode === 'smooth' ? setSub(false) : $('mSmooth').click(); else if (k === 'c') $('tCut').click(); else if ((k === 'delete' || k === 'backspace') && (tool === 'cut' || tool === 'thread')) $(tool === 'cut' ? 'cDel' : 'tDel').click(); else if (k === 'h') setTool('thread'); else if (k === 'escape') armed ? arm(false) : setTool('face'); else if (k === 'd' && tool === 'cut') arm(!armed); else if (k === 'r') $('shuffle').click(); else if (k === 'w') $('vMesh').click(); else if (k === '0') frameView(); else if (k === '7') $('vTop').click(); else if (k === '1') $('vFront').click(); else if (k === 'o' && !e.repeat) showOrig(true);
  else if (k === '[' || k === ']') { $('brush').value = +$('brush').value + (k === ']' ? 6 : -6); if (ring.visible) { ring.scale.setScalar(brushR()); redraw(); } }
});
addEventListener('keyup', e => { if (e.key.toLowerCase() === 'o') showOrig(false); });

/* ---------- start ---------- */
prefs = { ...prefs, ...store.get('prefs', {}) }; if (!Array.isArray(prefs.bed) || prefs.bed.length !== 3 || !prefs.bed.every(v => v >= 30 && v <= 2000)) prefs.bed = [220, 220, 250];
layBed();
render();
restore().then(w => {
  try { if (w && w.v === 1 && (w.doc.sample || w.doc.buf)) { for (const k in w.images) { images.set(k, w.images[k]); send({ type: 'image', key: k, ...w.images[k] }); } return openDoc(w.doc, w.S); } } catch (e) { console.warn(e); }
  openDoc(doc);
});
window.TP = { get S() { return S; }, get model() { return model; }, get stats() { return stats; }, mesh, hit, areas, inks, screen: q => { const v = world.localToWorld(new THREE.Vector3(...q)).project(cam), r = canvas.getBoundingClientRect(); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]; } };
