# Run: blender.exe -b modeling/dog.blend -P modeling/refine_paw.py
# Replaces only Paw_* mesh data. Object, origin, parent and material slots stay.
# Paw local: z -0.068 is world -0.70 (hard constraint), toes point -Y, top z 0.068 wraps the leg bottom.
import bpy
import bmesh
from mathutils import Vector

PIECES = [
    ([(-0.065, -0.075, 0.068), (0.065, -0.075, 0.068), (-0.065, 0.080, 0.068), (0.065, 0.080, 0.068),
      (-0.075, -0.100, 0.000), (0.075, -0.100, 0.000), (-0.075, 0.085, 0.000), (0.075, 0.085, 0.000),
      (-0.082, -0.120, -0.060), (0.082, -0.120, -0.060), (-0.082, 0.080, -0.060), (0.082, 0.080, -0.060)], 'cream', False),
    ([(-0.030, -0.100, -0.010), (0.030, -0.100, -0.010), (-0.030, -0.100, -0.060), (0.030, -0.100, -0.060),
      (-0.028, -0.150, -0.060), (0.028, -0.150, -0.060), (-0.026, -0.150, -0.038), (0.026, -0.150, -0.038)], 'cream', False),
    ([(0.050, -0.100, -0.010), (0.085, -0.090, -0.010), (0.050, -0.100, -0.060), (0.085, -0.090, -0.060),
      (0.055, -0.140, -0.060), (0.082, -0.130, -0.060), (0.055, -0.140, -0.040), (0.080, -0.130, -0.040)], 'cream', True),
    ([(-0.050, -0.085, -0.050), (0.050, -0.085, -0.050), (-0.050, 0.050, -0.050), (0.050, 0.050, -0.050),
      (-0.050, -0.085, -0.068), (0.050, -0.085, -0.068), (-0.050, 0.050, -0.068), (0.050, 0.050, -0.068)], 'pink', False),
]


def build(obj):
    me = obj.data
    mats = {m.name: i for i, m in enumerate(me.materials) if m}
    bm = bmesh.new()
    for pts, mat, mirror in PIECES:
        for sx in ((1, -1) if mirror else (1,)):
            vs = [bm.verts.new((x * sx, y, z)) for x, y, z in pts]
            c = sum((v.co for v in vs), Vector()) / len(vs)
            for f in [g for g in bmesh.ops.convex_hull(bm, input=vs)['geom'] if isinstance(g, bmesh.types.BMFace)]:
                f.material_index = mats[mat]
                f.normal_update()
                if (f.calc_center_median() - c).dot(f.normal) < 0:
                    f.normal_flip()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    me.clear_geometry()
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
    me.update()
    print(obj.name, 'tris', sum(len(p.vertices) - 2 for p in me.polygons))


for n in ('Paw_FL', 'Paw_FR', 'Paw_BL', 'Paw_BR'):
    build(bpy.data.objects[n])
bpy.ops.wm.save_mainfile()
