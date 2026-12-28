// Packs src/ into one offline file: Texture-Press.html. Run with: npm run build
import fs from 'fs';import {createRequire} from 'module';import {build} from 'esbuild';
process.chdir(new URL('.',import.meta.url).pathname);const V=JSON.parse(fs.readFileSync('../package.json','utf8')).version;
const S='../src/',rd=f=>fs.readFileSync(S+f,'utf8'),NM=new URL('../node_modules/',import.meta.url).pathname;
const js=(await build({absWorkingDir:process.cwd(),entryPoints:[S+'app.js'],bundle:true,minify:true,format:'iife',write:false,legalComments:'eof',alias:{'three/addons':NM+'three/examples/jsm','three-mesh-bvh':NM+'three-mesh-bvh/build/index.module.js','three':NM+'three/build/three.module.js'}})).outputFiles[0].text;
const engine=[rd('patterns.js'),rd('core.js'),rd('parts.js'),rd('io.js'),rd('worker.js').replace(/^importScripts.*$/m,'')].join('\n;\n');
const inl=s=>s.replace(/<\/script/gi,'<\\/script').replace(/<!--/g,'<\\!--');
let fonts=fs.readFileSync('fonts.css','utf8'),h=rd('index.html');
const cut=(re,to='')=>{if(!re.test(h))throw Error('missing '+re);h=h.replace(re,()=>to)};
cut(/<meta name="claude:search"[^>]*>\n/);cut(/<link rel="preconnect".*\n/);cut(/<link rel="stylesheet" href="https:.*\n/);cut(/<link rel="stylesheet" href="style.css">/,'<style>'+fonts+rd('style.css')+'</style>');cut(/<script type="importmap">.*<\/script>\n/);cut(/\s*<claude-share><\/claude-share>/);
cut(/<script src="patterns.js"><\/script>/,'<script>'+inl(rd('patterns.js'))+'</script>\n<script>self.TP_ENGINE='+inl(JSON.stringify(engine))+'</script>');cut(/<script type="module" src="app.js"><\/script>/,'<script>'+inl(js)+'</script>');
cut(/<title>/,'<link rel="icon" href="data:image/png;base64,'+fs.readFileSync('icon.png').toString('base64')+'">\n<title>');
cut(/(<ul id="issues"><\/ul><\/section>\n)/,'<ul id="issues"></ul></section>\n      <section><p class="note">Version '+V+'. <a href="https://github.com/Bloorfer/texture-press" target="_blank" rel="noopener" style="color:inherit">Get the newest version</a></p></section>\n');
h=h.replace('</body>',()=>'<script type="text/plain" id="licenses">\n'+inl(fs.readFileSync('../THIRD-PARTY.md','utf8'))+'</script>\n</body>');
const left=h.replace(/<script[\s\S]*?<\/script>/g,'').replace(/<a [^>]*>/g,'').match(/(src|href)="(?!data:)[^"]*"/g);if(left)throw Error('still external: '+left);
fs.writeFileSync('../Texture-Press.html',h);console.log((h.length/1e6).toFixed(2)+' MB');
