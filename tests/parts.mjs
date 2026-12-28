// split a mesh file into parts, check the result, and write a colored picture source
import fs from 'fs';await import('../src/core.js');await import('../src/io.js');await import('../src/parts.js');const {TexCore:C,MeshIO:IO,TexParts:X}=globalThis,O=new URL('./out/',import.meta.url).pathname;
const f=process.argv[2],soup=C.samples[f]?C.samples[f]():await IO.read(fs.readFileSync(O+'in/'+f+'.stl').buffer.slice(0),f+'.stl'),w=C.weld(soup),m=C.segment(C.makeModel(w.P,w.T),32);
const big=m.regions.map((r,i)=>[r.area,i]).sort((a,b)=>b[0]-a[0])[0][1],tris=[];for(let t=0;t<m.nt;t++)if(m.region[t]===big)tris.push(t);console.log(f,m.nt,'tris',m.nr,'faces; biggest holds',tris.length);
const out={P:[...m.P],T:[...m.T],sets:[]};let bad=0;
for(const how of['crease','angle']){let t0=performance.now();const pl=X.plan(m,Int32Array.from(tris),how),t1=performance.now();for(const n of[0,...process.argv.slice(3).map(Number)]){const t2=performance.now(),r=X.cut(m,pl,n),a=Array(r.count).fill(0);r.labels.forEach((l,i)=>a[l]+=m.A[tris[i]]);const S=a.reduce((x,y)=>x+y);
 let split=0;{const seen=new Uint8Array(tris.length),q=[];let comps=0;for(let s=0;s<tris.length;s++)if(!seen[s]){comps++;seen[s]=1;q.push(s);while(q.length){const i=q.pop();for(let k=0;k<3;k++){const j=pl.q.nb[i*3+k];if(j>=0&&!seen[j]&&r.labels[j]===r.labels[i]){seen[j]=1;q.push(j)}}}}split=comps-r.count}
 console.log(how,n||'auto',r.count,'parts; plan',(t1-t0).toFixed(0)+'ms','cut',(performance.now()-t2).toFixed(0)+'ms','patches',pl.q.nc,'loose bits',split,a.sort((x,y)=>y-x).slice(0,12).map(x=>(x/S*100).toFixed(1)).join(' '));
 if(n&&r.count!==Math.min(n,pl.most))bad++;const lab=new Array(m.nt).fill(-1);r.labels.forEach((l,i)=>lab[tris[i]]=l);out.sets.push({name:how+' '+r.count,lab})}}
fs.writeFileSync(O+'parts_'+f+'.json',JSON.stringify(out));console.log(bad?'FAILED':'PASS');
