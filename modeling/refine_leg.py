# Run: blender.exe -b modeling/dog.blend -P modeling/refine_leg.py
# Replaces only Leg_* mesh data. Object, origin, parent and existing slots stay; 'dark' slot is appended.
# Geometry hangs straight down from the hip origin: z 0 .. -0.5 exactly (code stretches along z).
import bpy
import bmesh
import math
from mathutils import Vector

FUR = {
    'F': [(0.05, 0.03, 0.0), (0.05, 0.08, -0.02), (0.09, 0.02, -0.04), (0.07, 0.11, -0.20), (0.05, 0.05, -0.22), (0.09, 0.03, -0.18)],
    'B': [(0.06, 0.00, 0.0), (0.06, 0.09, -0.02), (0.11, 0.04, -0.06), (0.09, 0.12, -0.18), (0.06, 0.06, -0.24), (0.10, 0.02, -0.20)],
}


def ring(z, rx, ry, n=6):
    return [(rx * math.cos(2 * math.pi * k / n), ry * math.sin(2 * math.pi * k / n), z) for k in range(n)]


def slot(me, name):
    m = bpy.data.materials[name]
    if m not in list(me.materials):
        me.materials.append(m)
    return list(me.materials).index(m)


def build(obj):
    me = obj.data
    sx = 1 if obj.name.endswith('L') else -1
    bm = bmesh.new()
    pieces = [
        (ring(0.0, 0.075, 0.08) + ring(-0.24, 0.062, 0.066), 'dark'),
        (ring(-0.24, 0.062, 0.066) + ring(-0.5, 0.052, 0.056), 'cream'),
        ([(x * sx, y, z) for x, y, z in FUR[obj.name[4]]], 'dark'),
    ]
    for pts, mat in pieces:
        mi = slot(me, mat)
        vs = [bm.verts.new(p) for p in pts]
        c = sum((v.co for v in vs), Vector()) / len(vs)
        for f in [g for g in bmesh.ops.convex_hull(bm, input=vs)['geom'] if isinstance(g, bmesh.types.BMFace)]:
            f.material_index = mi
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


for n in ('Leg_FL', 'Leg_FR', 'Leg_BL', 'Leg_BR'):
    build(bpy.data.objects[n])
bpy.ops.wm.save_mainfile()
