// joints: made, closed, held together, free to bend, and with the gap that was asked for
import fs from 'fs';for(const f of['io','core','solid','joints'])await import('../src/'+f+'.js');const{TexCore:C,Joints:J,MeshIO:IO}=globalThis,D=new URL('./out/',import.meta.url).pathname;let bad=0;const ok=(c,m)=>{console.log(c?'  ok  ':'  FAIL',m);if(!c)bad++};
const cut=(p,n,kind,o={})=>({p,n,kind,gap:.45,size:.5,bend:25,flip:false,...o});
const bar=(l,w,h)=>{const s=C.weld(C.samples.box());const b=C.bounds(s.P);const P=Float64Array.from(s.P,(v,i)=>((v-(b.lo[i%3]+b.hi[i%3])/2)/b.size[i%3]+(i%3===2?.5:0))*[l,w,h][i%3]);return{P,T:s.T}};
const run=async(name,m,cuts,want,noz=.4)=>{const t=Date.now(),r=await J.apply(m.P,m.T,cuts,noz),k=C.check(r.T,r.P.length/3);console.log(name,r.bodies,'bodies',r.T.length/3,'tris',Date.now()-t,'ms');for(const q of r.report)console.log('    ',JSON.stringify({...q,pivot:undefined,a:undefined,b:undefined,axis:undefined}));ok(!k.open&&!k.tangled,'closed');if(want>=0)ok(r.bodies===want,'bodies '+r.bodies+' of '+want);return r};
const good=(r,g)=>{for(const q of r.report){ok(q.ok&&!q.loose.length,'held in every direction');ok(q.bend>=16,'bends '+q.bend);ok(q.real>g*.85&&q.real<=g*1.05,'gap '+q.real+' of '+g);ok(q.A>=0&&q.B>=0&&q.A!==q.B,'parts '+q.A+' '+q.B)}};
export{run,good,cut,bar,J,C,IO,D,ok};
if(process.argv[1]===new URL(import.meta.url).pathname){
 good(await run('hinge',bar(60,20,10),[cut([0,0,10],[1,0,0],'hinge')],2),.45);
 good(await run('small hinge',bar(40,11,6),[cut([0,0,6],[1,0,0],'hinge',{gap:.35})],2),.35);
 good(await run('four hinges, one turned',bar(120,24,14),[-40,-14,14,40].map((x,i)=>cut([x,0,14],[1,i===1?.2:0,0],'hinge',{flip:i===2,size:i/3})),5),.45);
 good(await run('rings',bar(60,24,16),[cut([0,0,16],[1,0,0],'rings')],2),.45);
 {const r=await run('pins',bar(60,30,30),[cut([0,0,30],[1,0,.3],'pins')],4);ok(r.report[0].A!==r.report[0].B&&r.pins===2,'two pins and two halves')}
 {const r=await run('plain cut',bar(60,30,30),[cut([0,0,30],[0,0,1],'plain',{p:[30,0,12]})],2);ok(r.report[0].A!==r.report[0].B,'halves')}
 {const r=await run('too thin',bar(60,6,3),[cut([0,0,3],[1,0,0],'hinge')],1);ok(r.report[0].why==='small','says it is too thin')}
 console.log(bad?'FAILED':'ALL PASS')}
