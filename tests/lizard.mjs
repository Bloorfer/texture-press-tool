// a whole flexi lizard, clean and damaged; joints must also print without support
import{run,cut,C,IO,D,ok,J}from'./joints.mjs';import fs from'fs';
const read=async f=>{const b=fs.readFileSync(D+'in/'+f),w=C.weld(await IO.read(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),f));return w},sp=t=>[-60+118*t,9*Math.sin(t*5.5)*(1-t)**.7];
const at=(t,kind,o)=>{const a=sp(t-.01),b=sp(t+.01),p=sp(t);return cut([...p,5],[b[0]-a[0],b[1]-a[1],0],kind,o)};export const chain=(kind,ts,o)=>ts.map(t=>at(t,kind,o));
const TS=[.12,.24,.36,.48,.72];
for(const [f,kind]of[['lizard.stl','hinge'],['lizardholes.stl','hinge'],['lizard.stl','rings']]){const w=await read(f),r=await run(f+' '+kind,w,chain(kind,TS,{size:.5}),6),good=r.report.filter(q=>q.ok&&!q.loose.length&&q.bend>=12);ok(good.length>=(kind==='hinge'?5:3),good.length+' of '+TS.length+' work');
 // surfaces made by the cut that face down steeper than 45 degrees, away from the bed: how far do they reach out?
 let down=0;for(let t=0;t<r.src.length;t++)if(r.src[t]<0){const[a,b,c]=[0,1,2].map(k=>r.T[t*3+k]*3),u=[0,1,2].map(i=>r.P[b+i]-r.P[a+i]),v=[0,1,2].map(i=>r.P[c+i]-r.P[a+i]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],l=Math.hypot(...n);if(l&&n[2]/l<-.73&&r.P[a+2]>.3)down+=l/2}console.log('    roofs to bridge:',(down/Math.max(1,good.length)).toFixed(0),'mm2 a joint');
 let own=0;for(const s of r.src)if(s>=0)own++;ok(own/r.src.length>.5,'skin traced back to the original '+(own/r.src.length).toFixed(2));fs.writeFileSync(D+'flex-'+kind+'.stl',Buffer.from(await IO.writeSTL({P:r.P,T:r.T}).arrayBuffer()))}
