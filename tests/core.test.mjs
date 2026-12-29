import fs from 'fs';
await import('../src/patterns.js');await import('../src/core.js');await import('../src/io.js');
const {TexCore:C,Patterns:Pt,MeshIO:IO}=globalThis;let bad=0;const ok=(c,m)=>{if(!c){bad++;console.log('  FAIL',m)}};
const zone=(id='diamond',o={})=>{const p=Pt.get(id),size=(o.cell||p.size)*p.n;return{id:1,map:Pt.tile(id),size,depth:p.depth,mode:'raise',angle:0,dx:0,dy:0,wrap:'auto',axis:'auto',border:.8,edges:true,undersides:false,feat:p.feat*p.size,...o}};
const model=(n,a=32)=>{const w=C.weld(typeof n==='string'?C.samples[n]():n);return C.segment(C.makeModel(w.P,w.T),a)};
const kinds=m=>m.regions.slice().sort((a,b)=>b.area-a.area).slice(0,8).map(r=>r.kind+(r.closed?'*':'')).join(' ');
const only=process.argv[2];const all=!only||only==="rest";for(const n in C.samples)if(all){const m=model(n);console.log(n,m.nt,'tris',m.nr,'regions',kinds(m),'vol',m.volume.toFixed(0),'open',m.open,'tangled',m.tangled);ok(m.open+m.tangled===0,'sample watertight');ok(m.volume>0,'volume')}
for(const n in C.samples)if(!only||only.split(',').includes(n))for(const id of (process.argv[3]||'diamond,hex,leather').split(','))for(const mode of ['raise','cut']){
 const m=model(n),sel=new Uint8Array(m.nt).fill(1),job={zones:[zone(id,{mode})],sel,strokes:[]};
 const t0=performance.now(),b=C.build(m,job,{target:.35,cap:3e6}),ms=performance.now()-t0,c=C.check(b.T,b.nv),v=C.volume(b.P,b.T);
 console.log(n.padEnd(7),id.padEnd(8),mode.padEnd(6),(b.nt/1e3).toFixed(0)+'k',ms.toFixed(0)+'ms','H',b.lo.toFixed(2),b.hi.toFixed(2),'folded',b.folded,'dV',(v-m.volume).toFixed(0),c.open,c.tangled,b.capped?'CAPPED':'');
 ok(!c.open&&!c.tangled,'watertight');ok(mode==='raise'?v>m.volume:v<m.volume,'volume direction');ok(b.nt<=3e6,'cap');ok(b.folded<b.nt*.002,'folds '+b.folded);
 ok(b.P.every(isFinite),'finite');let sh=9;for(let t=0;t<b.nt;t++)for(let k=0;k<3;k++){const p=b.T[t*3+k]*3,q=b.T[t*3+(k+1)%3]*3;sh=Math.min(sh,Math.hypot(b.base[p]-b.base[q],b.base[p+1]-b.base[q+1],b.base[p+2]-b.base[q+2]))}ok(sh>1e-4,'shortest edge '+sh)}
if(all){
// seam: height just either side of the wrap on closed regions
{const m=model('knob'),sel=new Uint8Array(m.nt);const big=m.regions.map((r,i)=>[r.kind==='extrude'?r.area:0,i]).sort((a,b)=>b[0]-a[0])[0][1];for(let t=0;t<m.nt;t++)if(m.region[t]===big)sel[t]=1;
 for(const angle of[0,17,45])for(const id of ['diamond','brick','hex','leather']){const b=C.build(m,{zones:[zone(id,{angle})],sel,strokes:[]},{target:.3,cap:3e6});
  // compare radius profile rotated: max height jump across neighbours should not depend on position
  let j=[0,0];for(let t=0;t<b.nt;t++)for(let k=0;k<3;k++){const p=b.T[t*3+k],q=b.T[t*3+(k+1)%3];const a=Math.atan2(b.base[p*3+1],b.base[p*3]),x=Math.atan2(b.base[q*3+1],b.base[q*3]);const near=Math.abs(a)>3.1&&Math.abs(x)>3.1&&a*x<0||Math.abs(a)<.02&&Math.abs(x)<.02;const d=Math.abs(b.H[p]-b.H[q])/Math.hypot(b.base[p*3]-b.base[q*3],b.base[p*3+1]-b.base[q*3+1],b.base[p*3+2]-b.base[q*3+2]);j[+near]=Math.max(j[+near],d)}
  console.log('seam',id,angle,'max slope elsewhere',j[0].toFixed(2),'at seam',j[1].toFixed(2));ok(j[1]<=j[0]*1.15+.05,'seam')}}
// untouched surface stays exactly put
{const m=model('box'),sel=new Uint8Array(m.nt);for(let t=0;t<m.nt;t++)if(m.N[t*3+2]>.9)sel[t]=1;const b=C.build(m,{zones:[zone('waffle')],sel,strokes:[]},{target:.3,cap:3e6});const bb=C.bounds(b.P);ok(Math.abs(bb.size[0]-70)<1e-6&&Math.abs(bb.size[1]-46)<1e-6&&bb.lo[2]===0,'only top moved '+bb.size);console.log('top only',b.nt,bb.size.map(x=>x.toFixed(3)).join(' x '))}
// brush only, on two-triangle faces
{const m=model('tile');const st=[];for(let i=0;i<20;i++)st.push({k:1,x:-20+2*i,y:0,z:5,r:5,n:[0,0,1]});st.push({k:0,x:0,y:0,z:5,r:4,n:[0,0,1]});const b=C.build(m,{zones:[zone('dots')],sel:new Uint8Array(m.nt),strokes:st},{target:.3,cap:3e6});const c=C.check(b.T,b.nv);let bottom=0;for(let v=0;v<b.nv;v++)if(b.H[v]&&b.base[v*3+2]<4.9)bottom++;console.log('brush',b.nt,'hi',b.hi.toFixed(2),'moved off-top',bottom);ok(b.hi>.5&&!bottom&&!c.open&&!c.tangled,'brush');let hole=0;for(let v=0;v<b.nv;v++)if(b.H[v]&&Math.hypot(b.base[v*3],b.base[v*3+1])<2.7)hole++;ok(!hole,'erase')}
// files round trip
{const m=model('knob'),b=C.build(m,{zones:[zone()],sel:new Uint8Array(m.nt).fill(1),strokes:[]},{target:.5,cap:3e6}),v=C.volume(b.P,b.T);
 for(const[n,w]of[['a.stl',IO.writeSTL(b)],['a.3mf',await IO.write3MF([b])]]){const buf=await w.arrayBuffer();const s=await IO.read(buf,n),q=C.weld(s),c=C.check(q.T,q.P.length/3);console.log(n,(buf.byteLength/1e6).toFixed(2)+'MB',s.length/9,b.nt,'dV',Math.abs(C.volume(q.P,q.T)-v).toFixed(4),'open',c.open,c.tangled);ok(s.length/9===b.nt&&Math.abs(C.volume(q.P,q.T)-v)<.1&&!c.open&&!c.tangled,n);fs.writeFileSync(new URL('./out/',import.meta.url).pathname+n,Buffer.from(buf))}
 const z=await(await IO.writeOBJ([b],'a')).arrayBuffer();fs.writeFileSync((new URL('./out/',import.meta.url).pathname+'obj.zip'),Buffer.from(z))}
}
console.log(bad?bad+' FAILED':'ALL PASS');
