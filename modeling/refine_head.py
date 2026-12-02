# Run: blender.exe -b modeling/dog.blend -P modeling/refine_head.py
# Replaces only the Head mesh data. Object, origin, parent and existing slots stay; 'eye' slot is appended.
# Every piece is a convex hull of joint-local points (Head local, face toward -Y, +X = L).
import bpy
import bmesh
from mathutils import Vector

head = bpy.data.objects['Head']
me = head.data
bm = bmesh.new()
EYE = 0x1a1418


def srgb(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1.0,)


def slot(name):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
        m.diffuse_color = srgb(EYE)
        m.use_nodes = True
        b = m.node_tree.nodes.get('Principled BSDF')
        b.inputs['Base Color'].default_value = srgb(EYE)
        b.inputs['Roughness'].default_value = 0.2
    names = [x.name for x in me.materials if x]
    if name not in names:
        me.materials.append(m)
        names.append(name)
    return names.index(name)


def piece(pts, mat, mirror=False):
    mi = slot(mat)
    for sx in ((1, -1) if mirror else (1,)):
        vs = [bm.verts.new((x * sx, y, z)) for x, y, z in pts]
        c = sum((v.co for v in vs), Vector()) / len(vs)
        for f in [g for g in bmesh.ops.convex_hull(bm, input=vs)['geom'] if isinstance(g, bmesh.types.BMFace)]:
            f.material_index = mi
            f.normal_update()
            if (f.calc_center_median() - c).dot(f.normal) < 0:
                f.normal_flip()


# SECTION: skull (cranium, back-of-head fur tufts)
piece([(-0.24, 0.12, -0.20), (0.24, 0.12, -0.20), (-0.28, 0.12, 0.12), (0.28, 0.12, 0.12), (-0.18, 0.10, 0.28), (0.18, 0.10, 0.28),
       (-0.26, -0.18, -0.16), (0.26, -0.18, -0.16), (-0.28, -0.18, 0.14), (0.28, -0.18, 0.14), (-0.16, -0.16, 0.26), (0.16, -0.16, 0.26)], 'dark')

# SECTION: fur tufts (spiky dark wedges flaring off cranium)
piece([(0.20, -0.10, -0.12), (0.20, 0.04, -0.26), (0.38, -0.04, -0.22), (0.46, 0.06, -0.32), (0.30, 0.14, -0.30), (0.26, 0.10, -0.08)], 'dark', True)
piece([(0.04, -0.22, -0.26), (0.22, -0.14, -0.28), (0.10, 0.02, -0.32), (0.26, 0.00, -0.34), (0.06, -0.10, -0.40), (0.20, -0.12, -0.38)], 'cream', True)
piece([(-0.10, -0.20, -0.24), (0.10, -0.20, -0.24), (-0.07, -0.30, -0.26), (0.07, -0.30, -0.26), (0.0, -0.16, -0.42), (0.0, -0.28, -0.36)], 'cream')
piece([(0.25, -0.10, -0.10), (0.25, 0.06, 0.10), (0.25, 0.10, -0.16), (0.42, -0.06, -0.16), (0.40, 0.10, 0.02), (0.36, 0.14, -0.24)], 'dark', True)
piece([(0.18, -0.04, 0.20), (0.26, 0.06, 0.14), (0.18, 0.10, 0.26), (0.34, 0.00, 0.30), (0.28, 0.10, 0.36), (0.12, 0.02, 0.32)], 'dark', True)
piece([(-0.20, 0.10, -0.12), (0.20, 0.10, -0.12), (-0.18, 0.10, 0.20), (0.18, 0.10, 0.20), (-0.12, 0.30, -0.18), (0.12, 0.30, -0.18), (-0.10, 0.26, 0.10), (0.10, 0.26, 0.10)], 'dark')
piece([(-0.16, -0.02, 0.26), (0.16, -0.02, 0.26), (-0.12, 0.10, 0.28), (0.12, 0.10, 0.28), (-0.06, 0.02, 0.38), (0.06, 0.02, 0.38)], 'dark')

piece([(0.26, -0.06, -0.04), (0.26, 0.12, -0.04), (0.26, 0.06, 0.16), (0.46, 0.00, -0.10), (0.50, 0.12, -0.02), (0.44, 0.10, 0.10)], 'dark', True)
piece([(0.24, 0.00, -0.16), (0.24, 0.14, -0.16), (0.26, 0.16, -0.10), (0.30, 0.02, -0.08), (0.40, 0.04, -0.34), (0.34, 0.20, -0.36)], 'dark', True)
piece([(-0.14, -0.06, 0.28), (0.14, -0.06, 0.28), (-0.10, 0.12, 0.30), (0.10, 0.12, 0.30), (-0.12, 0.04, 0.36), (0.00, 0.14, 0.38), (0.12, 0.04, 0.36)], 'dark')

# SECTION: muzzle (cream wedge, nose)
piece([(-0.20, -0.14, -0.20), (0.20, -0.14, -0.20), (-0.20, -0.14, 0.06), (0.20, -0.14, 0.06),
       (-0.11, -0.40, -0.17), (0.11, -0.40, -0.17), (-0.09, -0.40, -0.02), (0.09, -0.40, -0.02)], 'cream')
piece([(-0.075, -0.38, -0.075), (0.075, -0.38, -0.075), (-0.075, -0.38, 0.0), (0.075, -0.38, 0.0),
       (-0.05, -0.45, -0.06), (0.05, -0.45, -0.06), (-0.05, -0.45, -0.01), (0.05, -0.45, -0.01)], 'dark')
piece([(-0.07, -0.395, -0.125), (0.07, -0.395, -0.125), (-0.07, -0.395, -0.105), (0.07, -0.395, -0.105),
       (-0.04, -0.415, -0.14), (0.04, -0.415, -0.14), (-0.04, -0.415, -0.115), (0.04, -0.415, -0.115)], 'dark')

# SECTION: cheek fur (mirrored cream/dark wedges)
piece([(0.22, -0.12, -0.14), (0.22, -0.12, 0.08), (0.22, 0.08, -0.18), (0.22, 0.08, 0.08),
       (0.34, -0.02, -0.24), (0.34, -0.02, 0.00), (0.30, 0.08, -0.26), (0.30, 0.08, -0.04)], 'dark', True)
piece([(0.16, -0.22, -0.24), (0.16, -0.22, -0.08), (0.28, -0.06, -0.26), (0.28, -0.06, -0.06),
       (0.20, -0.12, -0.28), (0.20, -0.12, -0.10), (0.12, -0.14, -0.24), (0.12, -0.14, -0.08)], 'cream', True)

# SECTION: brow and blaze (cream stripe between ears)
piece([(-0.07, -0.19, 0.06), (0.07, -0.19, 0.06), (-0.04, -0.18, 0.25), (0.04, -0.18, 0.25),
       (-0.05, -0.02, 0.20), (0.05, -0.02, 0.20), (-0.035, -0.02, 0.295), (0.035, -0.02, 0.295)], 'cream')
piece([(0.05, -0.20, 0.06), (0.05, -0.20, 0.11), (0.21, -0.20, 0.10), (0.21, -0.20, 0.16),
       (0.05, -0.15, 0.06), (0.05, -0.15, 0.12), (0.21, -0.15, 0.10), (0.21, -0.15, 0.17)], 'dark', True)

# SECTION: eyes (mirrored, 'eye' material)
piece([(0.07, -0.19, 0.02), (0.07, -0.19, 0.09), (0.19, -0.19, 0.05), (0.19, -0.19, 0.13),
       (0.07, -0.26, 0.025), (0.07, -0.26, 0.09), (0.19, -0.26, 0.055), (0.19, -0.26, 0.12)], 'eye', True)


# SECTION: main
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
me.clear_geometry()
bm.to_mesh(me)
bm.free()
for p in me.polygons:
    p.use_smooth = False
me.update()
print('head tris', sum(len(p.vertices) - 2 for p in me.polygons))
bpy.ops.wm.save_mainfile()
