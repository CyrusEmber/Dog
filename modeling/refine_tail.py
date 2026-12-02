# Run: blender.exe -b modeling/dog.blend -P modeling/refine_tail.py
# Replaces only the Tail mesh data. Object, origin, parent and material slots stay.
# Every piece is a convex hull of joint-local points (Tail local, +Y = backward, +Z = up, +X = L).
import bpy
import bmesh
from mathutils import Vector

me = bpy.data.objects['Tail'].data
mats = {m.name: i for i, m in enumerate(me.materials) if m}
bm = bmesh.new()


def piece(pts, mat, mirror=False):
    mi = mats[mat]
    for sx in ((1, -1) if mirror else (1,)):
        vs = [bm.verts.new((x * sx, y, z)) for x, y, z in pts]
        c = sum((v.co for v in vs), Vector()) / len(vs)
        for f in [g for g in bmesh.ops.convex_hull(bm, input=vs)['geom'] if isinstance(g, bmesh.types.BMFace)]:
            f.material_index = mi
            f.normal_update()
            if (f.calc_center_median() - c).dot(f.normal) < 0:
                f.normal_flip()


# SECTION: base and mid (dark, flaring and rising)
piece([(-0.06, 0.00, -0.06), (0.06, 0.00, -0.06), (-0.06, 0.00, 0.07), (0.06, 0.00, 0.07),
       (-0.12, 0.18, -0.06), (0.12, 0.18, -0.06), (-0.11, 0.18, 0.12), (0.11, 0.18, 0.12)], 'dark')
piece([(-0.12, 0.18, -0.06), (0.12, 0.18, -0.06), (-0.11, 0.18, 0.12), (0.11, 0.18, 0.12),
       (-0.13, 0.42, 0.02), (0.13, 0.42, 0.02), (-0.10, 0.42, 0.22), (0.10, 0.42, 0.22)], 'dark')

# SECTION: side fur (mirrored dark wedges)
piece([(0.10, 0.14, 0.00), (0.10, 0.30, -0.06), (0.10, 0.34, 0.14), (0.22, 0.24, -0.04), (0.20, 0.40, 0.06), (0.16, 0.36, 0.20)], 'dark', True)

# SECTION: tip and underside (cream)
piece([(-0.10, 0.40, 0.02), (0.10, 0.40, 0.02), (-0.09, 0.40, 0.22), (0.09, 0.40, 0.22),
       (0.00, 0.62, 0.34), (0.00, 0.60, 0.10), (-0.05, 0.54, 0.06), (0.05, 0.54, 0.06)], 'cream')
piece([(-0.05, 0.20, -0.07), (0.05, 0.20, -0.07), (-0.08, 0.44, -0.04), (0.08, 0.44, -0.04), (0.00, 0.52, -0.10)], 'cream')


# SECTION: main
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
me.clear_geometry()
bm.to_mesh(me)
bm.free()
for p in me.polygons:
    p.use_smooth = False
me.update()
print('tail tris', sum(len(p.vertices) - 2 for p in me.polygons))
bpy.ops.wm.save_mainfile()
