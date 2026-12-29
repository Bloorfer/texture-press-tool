import fs from 'fs';const S=new URL('./out/',import.meta.url).pathname;
await import('../src/patterns.js');await import('../src/core.js');await import('../src/io.js');const{TexCore:C,Patterns:Pt,MeshIO:IO}=globalThis;
const zone=(id,o={})=>{const p=Pt.get(id);return{map:Pt.tile(id),size:p.size*p.n,depth:p.depth,mode:'raise',angle:0,dx:0,dy:0,wrap:'auto',axis:'auto',border:.8,edges:true,undersides:false,feat:p.feat*p.size,...o}};
fs.mkdirSync(S+'out',{recursive:true});for(const f of fs.readdirSync(S+'in')){try{const w=C.weld(await IO.read(fs.readFileSync(S+'in/'+f),f)),m=C.segment(C.makeModel(w.P,w.T),32),sel=new Uint8Array(m.nt).fill(1);
 for(const[v,o]of Object.entries({raise:{},cutwrap:{mode:'cut',edges:false,border:0},box:{wrap:'box'},around:{wrap:'around',axis:'z',mode:'both'},deep:{mode:'cut',depth:2.5}})){if(f==='inch.stl')break;const t=performance.now(),b=C.build(m,{zones:[zone(v==='raise'?'hex':'diamond',o)],sel,strokes:[]},{target:.4,cap:3e6}),c=C.check(b.T,b.nv);
  console.log(f.padEnd(13),v.padEnd(8),m.nt,'->',b.nt,(performance.now()-t|0)+'ms','open',m.open+'->'+c.open,'tangled',c.tangled,'folded',b.folded,m.notes.join());if(!/hole/.test(f)&&(c.open||c.tangled))console.log('  FAIL');
  fs.writeFileSync(S+'out/'+f.replace('.','_')+'_'+v+'.stl',Buffer.from(await IO.writeSTL(b).arrayBuffer()))}
 }catch(e){console.log('FAIL',f,e.message)}}
for(const[n,b]of[['x.stl',Buffer.alloc(0)],['x.stl',Buffer.from('hello world')],['x.step',Buffer.from('ISO')],['x.3mf',Buffer.from('PK\x03\x04junk')],['x.stl',fs.readFileSync(S+'in/bracket.stl').subarray(0,9000)]])try{await IO.read(b,n);console.log('FAIL no error',n)}catch(e){console.log('rejects:',e.message)}
