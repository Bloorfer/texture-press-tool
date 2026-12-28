# a smooth creature head: skull, snout, two horns, two ear fins, neck, all blended; eyes are separate shells
import numpy as np,sys
from skimage.measure import marching_cubes
import trimesh
N=int(sys.argv[1]);L=34.;g=np.linspace(-L,L,N);X,Y,Z=np.meshgrid(g,g,g,indexing='ij')
el=lambda c,r:(np.sqrt(((X-c[0])/r[0])**2+((Y-c[1])/r[1])**2+((Z-c[2])/r[2])**2)-1)*min(r)
def cap(a,b,r0,r1):
    a,b=np.array(a,float),np.array(b,float);d=b-a;t=np.clip(((X-a[0])*d[0]+(Y-a[1])*d[1]+(Z-a[2])*d[2])/d.dot(d),0,1)
    return np.sqrt((X-a[0]-t*d[0])**2+(Y-a[1]-t*d[1])**2+(Z-a[2]-t*d[2])**2)-(r0+(r1-r0)*t)
def u(a,b,k):h=np.clip(.5+.5*(b-a)/k,0,1);return b*(1-h)+a*h-k*h*(1-h)
f=el((0,2,2),(12,13,11));f=u(f,el((0,-13,-2),(7,11,6)),4)
for s in(-1,1):f=u(f,cap((6*s,9,10),(13*s,22,24),3.4,1.1),2.0);f=u(f,cap((10*s,6,0),(24*s,14,2),3,1.4),2.0)
f=u(f,cap((0,8,-8),(0,14,-27),8,9),4);f=np.maximum(f,-Z-28)
f+=.22*np.sin(X*2.1)*np.sin(Y*2.1)*np.sin(Z*2.1)  # sculpted skin detail
v,t,_,_=marching_cubes(f,0,spacing=(g[1]-g[0],)*3);v-=L
m=trimesh.Trimesh(v,t);m.fix_normals();P=[m]
for s in(-1,1):P.append(trimesh.creation.icosphere(3,2.2).apply_translation((8.2*s,-7,7)))
o=trimesh.util.concatenate(P);o.export(sys.argv[2]);print(len(o.faces),m.is_watertight)
