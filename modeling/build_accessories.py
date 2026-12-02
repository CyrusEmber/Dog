# Run: blender.exe -b --factory-startup -P modeling/build_accessories.py
# First-time greybox only. Refuses to run once accessories.blend exists.
# Every accessory origin is its socket; all four sit at the origin, export one at a time.
import bmesh
import bpy
import math
import os
import sys
from mathutils import Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'accessories.blend')
if os.path.exists(OUT):
    sys.exit('accessories.blend exists: edit the .blend, do not rebuild')

PALETTE = {'cream': 0xf0e4d2, 'red': 0xd24a30, 'gray': 0xb4aab0}


def srgb(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1.0,)


def make_materials():
    mats = {}
    for name, hexv in PALETTE.items():
        m = bpy.data.materials.new(name)
        m.diffuse_color = srgb(hexv)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        if bsdf:
            bsdf.inputs['Base Color'].default_value = srgb(hexv)
            bsdf.inputs['Roughness'].default_value = 0.85
        mats[name] = m
    return mats


# SECTION: helpers
def hull(bm, pts):
    vs = [bm.verts.new(p) for p in pts]
    c = sum((v.co for v in vs), Vector()) / len(vs)
    for f in [g for g in bmesh.ops.convex_hull(bm, input=vs)['geom'] if isinstance(g, bmesh.types.BMFace)]:
        f.normal_update()
        if (f.calc_center_median() - c).dot(f.normal) < 0:
            f.normal_flip()


def ring_x(x, r, n=6, oy=0.0, oz=0.0):
    return [(x, oy + r * math.cos(2 * math.pi * k / n), oz + r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def make(name, parent, loc, build, mat):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    build(bm)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS[mat])
    for p in me.polygons:
        p.use_smooth = False
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    ob.location = loc
    return ob


# SECTION: scarf (neck ring, chest triangle) and bow (Scarf_Tail, origin at the bow)
def scarf(bm):
    n, cz = 8, -0.08
    for k in range(n):
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        hull(bm, [(r * 0.30 * math.cos(a), y, cz + r * 0.30 * math.sin(a)) for a in (a0, a1) for r in (1.0, 0.88) for y in (-0.05, 0.05)])
    hull(bm, [(-0.26, -0.06, -0.02), (0.26, -0.06, -0.02), (-0.26, -0.12, -0.02), (0.26, -0.12, -0.02), (0.0, -0.10, -0.42), (0.0, -0.14, -0.42)])


def bow(bm):
    hull(bm, [(-0.02, -0.02, -0.02), (0.02, -0.02, -0.02), (-0.02, 0.03, 0.02), (0.02, 0.03, 0.02), (0.0, 0.0, 0.03)])
    for sx in (1, -1):
        hull(bm, [(0.02 * sx, 0.0, 0.0), (0.14 * sx, 0.0, 0.06), (0.14 * sx, 0.0, -0.05), (0.02 * sx, 0.05, 0.0), (0.14 * sx, 0.05, 0.06), (0.14 * sx, 0.05, -0.05)])
        hull(bm, [(0.01 * sx, 0.02, -0.02), (0.05 * sx, 0.02, -0.02), (0.02 * sx, 0.08, -0.14), (0.07 * sx, 0.07, -0.13), (0.01 * sx, 0.05, -0.02), (0.05 * sx, 0.05, -0.02)])


# SECTION: stick, bone, ball (mouth props)
def stick(bm):
    hull(bm, ring_x(-0.25, 0.025) + ring_x(0.25, 0.025))


def bone(bm):
    hull(bm, ring_x(-0.13, 0.02) + ring_x(0.13, 0.02))
    for sx in (1, -1):
        for oy in (0.03, -0.03):
            hull(bm, ring_x(0.13 * sx, 0.03, oy=oy) + ring_x(0.175 * sx, 0.03, oy=oy))


def ball(bm):
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    for v in bm.verts:
        v.co = v.co.normalized() * 0.07 + Vector((0.0, -0.07, 0.0))


# SECTION: main
bpy.ops.wm.read_factory_settings(use_empty=True)
MATS = make_materials()
sc = make('Scarf', None, (0, 0, 0), scarf, 'red')
make('Scarf_Tail', sc, (0, 0, 0.24), bow, 'red')
make('Stick', None, (0, 0, 0), stick, 'gray')
make('Bone', None, (0, 0, 0), bone, 'cream')
make('Ball', None, (0, 0, 0), ball, 'red')
for o in bpy.data.objects:
    print(o.name, 'tris', sum(len(p.vertices) - 2 for p in o.data.polygons))
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print('saved', OUT)
