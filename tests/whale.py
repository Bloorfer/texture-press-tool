# a small whale, about 63 mm long, with thin flippers that hold its belly off the bed
import numpy as np,sys,trimesh
from skimage.measure import marching_cubes
s=.4;ax=[np.arange(-38,36,s),np.arange(-21,21,s),np.arange(-1,23,s)];X,Y,Z=np.meshgrid(*ax,indexing='ij')
t=np.clip((X+31)/50,0,1);R=.9+6.6*np.sin(np.clip(t*1.02+.02,0,1)**.62*np.pi)**.85;cz=12-2*t;body=np.sqrt(Y**2+(Z-cz)**2+np.maximum(0,abs(X+6)-25)**2)-R
f=body
def u(a,b,k):h=np.clip(.5+.5*(b-a)/k,0,1);return b*(1-h)+a*h-k*h*(1-h)
def cap(a,b,r0,r1):
    a,b=np.array(a,float),np.array(b,float);d=b-a;q=np.clip(((X-a[0])*d[0]+(Y-a[1])*d[1]+(Z-a[2])*d[2])/d.dot(d),0,1);return np.sqrt((X-a[0]-q*d[0])**2+(Y-a[1]-q*d[1])**2+(Z-a[2]-q*d[2])**2)-(r0+(r1-r0)*q)
for q in(1,-1):f=u(f,cap((-10,6*q,8),(2,18*q,1.2),1.9,1.1),1);f=u(f,cap((18,0,10),(25,8*q,10),1.6,.8),1)
f=f+.00137
v,g,_,_=marching_cubes(f,0,spacing=(s,)*3);m=trimesh.Trimesh(v+[a[0] for a in ax],g);m.fix_normals();m.export(sys.argv[1]+'whale.stl');print(m.is_watertight,m.extents,len(g))
