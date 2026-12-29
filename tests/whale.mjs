// joints on a small model: they shrink with it, stay round and never stick out of it
import{run,cut,C,IO,D,ok,J}from'./joints.mjs';import fs from'fs';const b0=fs.readFileSync(D+'in/whale.stl'),w=C.weld(await IO.read(b0.buffer.slice(b0.byteOffset,b0.byteOffset+b0.length),'whale.stl'));
const W=await loadSolid(),solid=(P,T)=>new W.Manifold(new W.Mesh64({numProp:3,vertProperties:Float64Array.from(P),triVerts:Uint32Array.from(T)})),whole=solid(w.P,w.T);
export const XS=[-24,-16,2,9,14];
for(const kind of['rings','hinge']){let good=0;for(const x of XS){const r=await run(kind+' at '+x,w,[cut([x,0,11],[1,0,0],kind)],-1),q=r.report[0],out=solid(r.P,r.T).subtract(whole).volume();ok(out<.01,'nothing sticks out: '+out.toFixed(4)+' mm3');if(q.ok&&!q.loose.length&&q.bend>=8)good++}console.log(kind,good+' of '+XS.length);ok(good>=(kind==='rings'?5:3),'enough of them work')}
const r=await run('all rings',w,XS.map(x=>cut([x,0,11],[1,0,0],'rings')),6);fs.writeFileSync(D+'whale-rings.stl',Buffer.from(await IO.writeSTL(r).arrayBuffer()));
