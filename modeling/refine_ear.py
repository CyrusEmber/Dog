# Run: blender.exe -b modeling/dog.blend -P modeling/refine_ear.py
# Replaces only Ear_L / Ear_R mesh data. Object, origin, parent and material slots stay.
# Pieces are convex hulls of Ear-local points built for L (+X outward); R is mirrored in x.
import bpy
import bmesh
from mathutils import Vector

SHELL = [
    [(-0.07, -0.05, 0.0), (0.07, -0.05, 0.0), (-0.07, 0.05, 0.0), (0.07, 0.05, 0.0),
     (-0.04, -0.03, 0.14), (0.04, -0.03, 0.14), (-0.04, 0.04, 0.14), (0.04, 0.04, 0.14)],
    [(-0.05, -0.04, 0.14), (0.05, -0.04, 0.14), (-0.05, 0.05, 0.14), (0.05, 0.05, 0.14),
     (0.14, -0.08, 0.20), (0.16, 0.02, 0.17), (0.09, -0.05, 0.25), (0.12, 0.03, 0.24)],
]
INNER = [
    [(-0.045, -0.062, 0.03), (0.045, -0.062, 0.03), (-0.025, -0.058, 0.15), (0.025, -0.058, 0.15),
     (-0.045, -0.04, 0.03), (0.045, -0.04, 0.03), (-0.025, -0.04, 0.15), (0.025, -0.04, 0.15)],
]


def build(obj, sx):
    me = obj.data
    mats = {m.name: i for i, m in enumerate(me.materials) if m}
    bm = bmesh.new()
    for pts, mat in [(p, 'dark') for p in SHELL] + [(p, 'pink') for p in INNER]:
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


build(bpy.data.objects['Ear_L'], 1)
build(bpy.data.objects['Ear_R'], -1)
bpy.ops.wm.save_mainfile()
