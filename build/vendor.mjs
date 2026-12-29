// Turns the manifold-3d package into src/solid.js: one plain script that carries its own WebAssembly. Run after changing its version.
import fs from 'fs';process.chdir(new URL('.',import.meta.url).pathname);
const D='../node_modules/manifold-3d/',V=JSON.parse(fs.readFileSync(D+'package.json','utf8')).version,js=fs.readFileSync(D+'manifold.js','utf8').replace(/export default Module;?\s*$/,'').replaceAll('import.meta.url',"(self.location?self.location.href:'file:///')");
if(/^export |import\.meta/m.test(js))throw Error('the package changed shape');
fs.writeFileSync('../src/solid.js',`// Manifold ${V} by Emmett Lalish and contributors, Apache License 2.0, https://github.com/elalish/manifold. Made by build/vendor.mjs; do not edit.
(function (self) { self.loadSolid = async () => {
${js}
const s = atob('${fs.readFileSync(D+'manifold.wasm').toString('base64')}'), b = new Uint8Array(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i);
const M = await Module({ wasmBinary: b, locateFile: () => "in-this-file" }); M.setup(); return M; }; })(globalThis);
`);console.log('src/solid.js',(fs.statSync('../src/solid.js').size/1e6).toFixed(2)+' MB');
