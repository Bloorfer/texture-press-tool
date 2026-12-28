import trimesh,numpy as np,zipfile,sys
o=sys.argv[1]+'/in/'
b=trimesh.creation.box([80,50,12]);cs=[trimesh.creation.cylinder(r,40,sections=96) for r in(3,3,3,3,11)]
for c,(x,y) in zip(cs,[(-33,-18),(33,-18),(-33,18),(33,18),(0,0)]):c.apply_translation([x,y,0])
boss=trimesh.creation.cylinder(16,14,sections=128);boss.apply_translation([0,0,9])
m=trimesh.boolean.difference([trimesh.boolean.union([b,boss])]+cs);m.apply_translation([100,40,30]);print('bracket',len(m.faces),m.is_watertight,m.volume)
m.export(o+'bracket.stl');open(o+'ascii.stl','w').write(trimesh.exchange.stl.export_stl_ascii(m))
def mdl(objs,build,ext=''):return '<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"><resources>'+objs+'</resources><build>'+build+'</build></model>'
c=trimesh.creation.box([20,20,20]);mesh='<mesh><vertices>'+''.join('<vertex x="%g" y="%g" z="%g"/>'%tuple(v) for v in c.vertices)+'</vertices><triangles>'+''.join('<triangle v1="%d" v2="%d" v3="%d" paint_color="4"/>'%tuple(f) for f in c.faces)+'</triangles></mesh>'
z=zipfile.ZipFile(o+'bambu.3mf','w',zipfile.ZIP_DEFLATED)
z.writestr('_rels/.rels','<Relationships><Relationship Target="/3D/3dmodel.model" Id="r" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
z.writestr('3D/Objects/object_1.model',mdl('<object id="1" type="model">'+mesh+'</object>',''))
z.writestr('3D/3dmodel.model',mdl('<object id="2" type="model"><components><component p:path="/3D/Objects/object_1.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/><component p:path="/3D/Objects/object_1.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 30 0 0"/></components></object>','<item objectid="2" transform="1 0 0 0 1 0 0 0 1 128 128 10" printable="1"/>'));z.close()
open(o+'quads.obj','w').write('# cube\n'+''.join('v %d %d %d\n'%p for p in[(0,0,0),(20,0,0),(20,20,0),(0,20,0),(0,0,20),(20,0,20),(20,20,20),(0,20,20)])+'vn 0 0 1\n'+''.join('f '+' '.join('%d//1'%i for i in q)+'\n' for q in[(4,3,2,1),(5,6,7,8),(1,2,6,5),(2,3,7,6),(3,4,8,7),(-4,-8,-5,-1)]))
h=m.copy();h.update_faces(np.arange(len(h.faces))>5);h.export(o+'hole.stl')
i=m.copy();i.invert();i.export(o+'inverted.stl')
s=trimesh.creation.icosphere(5,25);s.vertices*=1+.12*np.sin(s.vertices[:,:1]/4)*np.cos(s.vertices[:,1:2]/5);s.export(o+'organic.stl');print('organic',len(s.faces))
b.apply_scale(1/25.4);b.export(o+'inch.stl')
