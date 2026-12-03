# Run: blender.exe -b --factory-startup -P modeling/build_dog.py
# First-time greybox only. Refuses to run once dog.blend exists.
import bpy
import os
import sys

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'dog.blend')
if os.path.exists(OUT):
    sys.exit('dog.blend exists: edit the .blend or use refine_<part>.py, do not rebuild')

PALETTE = {'dark': 0x453d47, 'cream': 0xf0e4d2, 'red': 0xd24a30, 'pink': 0xe8a39b, 'gray': 0xb4aab0}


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


# SECTION: helpers (parent inverse stays identity, so location is parent-local)
def link(ob, parent, loc):
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    ob.location = loc
    return ob


def empty(name, parent, loc):
    return link(bpy.data.objects.new(name, None), parent, loc)


def box(c, s):
    cx, cy, cz = c
    hx, hy, hz = (v / 2 for v in s)
    v = [(cx + a * hx, cy + b * hy, cz + d * hz) for d in (-1, 1) for b in (-1, 1) for a in (-1, 1)]
    f = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    return v, f


def part(name, parent, loc, geo, mats):
    v, f = geo
    me = bpy.data.meshes.new(name)
    me.from_pydata(v, [], f)
    me.update()
    for m in mats:
        me.materials.append(MATS[m])
    return link(bpy.data.objects.new(name, me), parent, loc)


# SECTION: hierarchy and parts (greybox placeholders, geometry is joint-local)
def build():
    dog = empty('Dog', None, (0, 0, 0))
    root = empty('Root', dog, (0, 0, 0))
    part('Body', root, (0, 0, 0), box((0, 0, 0), (0.56, 1.16, 0.56)), ['dark', 'cream'])
    head = part('Head', root, (0, -0.60, 0.20), box((0, -0.17, 0), (0.50, 0.56, 0.50)), ['dark', 'cream'])
    for side, n in ((1, 'L'), (-1, 'R')):
        part('Ear_' + n, head, (side * 0.18, 0.04, 0.18), box((0, 0, 0.12), (0.12, 0.08, 0.24)), ['dark', 'pink'])
    empty('Socket_Mouth', head, (0, -0.279, -0.055))
    part('Tail', root, (0, 0.56, 0.10), box((0, 0.22, 0), (0.12, 0.45, 0.12)), ['dark', 'cream'])
    empty('Socket_Neck', root, (0, -0.40, 0.08))
    for fb, y in (('F', -0.30), ('B', 0.30)):
        for side, n in ((1, 'L'), (-1, 'R')):
            x = side * 0.16
            part('Leg_%s%s' % (fb, n), root, (x, y, -0.12), box((0, 0, -0.25), (0.12, 0.12, 0.50)), ['cream'])
            part('Paw_%s%s' % (fb, n), dog, (x, y, -0.632), box((0, 0, 0), (0.17, 0.21, 0.136)), ['cream', 'pink'])


# SECTION: main
bpy.ops.wm.read_factory_settings(use_empty=True)
MATS = make_materials()
build()
tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print('saved', OUT, 'tris', tris)
