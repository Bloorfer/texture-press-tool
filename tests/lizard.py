# a flat-bottomed lizard with a curving tail, legs and separate eyes: the kind of model people turn into a flexi
import numpy as np,sys,trimesh
from skimage.measure import marching_cubes
s=float(sys.argv[1]);o=sys.argv[2];x,y,z=np.arange(-75,75,s),np.arange(-32,32,s),np.arange(-1.5,16,s);X,Y,Z=np.meshgrid(x,y,z,indexing='ij')
def cap(a,b,r0,r1,f=1.):
    a,b=np.array(a,float),np.array(b,float);d=b-a;t=np.clip(((X-a[0])*d[0]+(Y-a[1])*d[1]+(Z-a[2])*d[2])/d.dot(d),0,1);return np.sqrt((X-a[0]-t*d[0])**2+(Y-a[1]-t*d[1])**2+((Z-a[2]-t*d[2])/f)**2)-(r0+(r1-r0)*t)
def u(a,b,k):h=np.clip(.5+.5*(b-a)/k,0,1);return b*(1-h)+a*h-k*h*(1-h)
sp=lambda t:(-60+118*t,9*np.sin(t*5.5)*(1-t)**.7,5);R=lambda t:3.2+8.3*np.sin(np.clip(t*1.15,0,1)*np.pi*.62)**1.3
f=None;T=np.linspace(0,.86,16)
for a,b in zip(T,T[1:]):c=cap(sp(a),sp(b),R(a),R(b),.8);f=c if f is None else u(f,c,1.5)
f=u(f,cap((46,0,5),(60,0,4.5),9,6,.8),3)
for px,q in((12,1),(12,-1),(38,1),(38,-1)):f=u(f,cap((px,6*q,4),(px+4,22*q,2.5),4,3),1.5)
f=np.maximum(f,-Z)
v,t,_,_=marching_cubes(f,0,spacing=(s,)*3);v+=[x[0],y[0],z[0]];m=trimesh.Trimesh(v,t);m.fix_normals()
P=[m]+[trimesh.creation.icosphere(2,2).apply_translation((56,4*q,9)) for q in(1,-1)];w=trimesh.util.concatenate(P)
w.export(o+'lizard.stl');g=w.copy();k=np.ones(len(g.faces),bool);k[[100,101,5000,9000]]=False;g.update_faces(k);g.export(o+'lizardholes.stl');print(len(w.faces),m.is_watertight,w.bounds.tolist())
