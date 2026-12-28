await import('../src/patterns.js');const{LIST,tile}=globalThis.Patterns;let bad=0;
for(const p of LIST.filter(p=>p.random)){const t0=performance.now(),a=tile(p.id,1024,77,3),ms=performance.now()-t0,b=tile(p.id,256,5),c=tile(p.id,256,6),again=(tile(p.id,256,5,2),tile(p.id,256,5));
 // seam: worst jump across the join must be no worse than the worst jump found inside
 const J=(t,x)=>{let s=0;for(let y=0;y<t.h;y++)s+=Math.abs(t.data[y*t.w+x]-t.data[y*t.w+(x+1)%t.w]);return s/t.h},K=(t,y)=>{let s=0;for(let x=0;x<t.w;x++)s+=Math.abs(t.data[y*t.w+x]-t.data[((y+1)%t.h)*t.w+x]);return s/t.w};
 let ix=0,iy=0;for(let i=0;i<a.w-1;i++)ix=Math.max(ix,J(a,i));for(let i=0;i<a.h-1;i++)iy=Math.max(iy,K(a,i));const sx=J(a,a.w-1),sy=K(a,a.h-1);
 let d=0,third=0;for(let i=0;i<b.data.length;i++)d+=Math.abs(b.data[i]-c.data[i])/b.data.length;const w=a.w/3|0;for(let y=0;y<a.h;y+=4)for(let x=0;x<w;x+=4)third+=Math.abs(a.data[y*a.w+x]-a.data[y*a.w+x+w]);third/=(a.h/4)*(w/4);
 const ok=sx<=ix*1.05+1e-3&&sy<=iy*1.05+1e-3&&d>.02&&again===b&&a.data.every(isFinite);if(!ok)bad++;console.log(ok?'ok  ':'FAIL',p.id.padEnd(9),ms.toFixed(0)+'ms','seam',sx.toFixed(3),'/',ix.toFixed(3),sy.toFixed(3),'/',iy.toFixed(3),'versions differ',d.toFixed(3),'within part',third.toFixed(3))}
console.log(bad?bad+' FAILED':'ALL PASS')
