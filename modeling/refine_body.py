# Run: blender.exe -b modeling/dog.blend -P modeling/refine_body.py
# Replaces only the Body mesh data. Object, origin, parent and material slots stay.
# Every piece is a convex hull of joint-local points (Body local, head toward -Y, +X = L).
import bpy
import bmesh
from mathutils import Vector

me = bpy.data.objects['Body'].data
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


# SECTION: torso (dark back, shoulders wide, waist narrow, haunch wide)
piece([(-0.14, -0.50, 0.30), (0.14, -0.50, 0.30), (-0.27, -0.50, 0.06), (0.27, -0.50, 0.06), (-0.22, -0.50, -0.12), (0.22, -0.50, -0.12),
       (-0.11, 0.00, 0.28), (0.11, 0.00, 0.28), (-0.22, 0.00, 0.04), (0.22, 0.00, 0.04), (-0.19, 0.00, -0.14), (0.19, 0.00, -0.14),
       (-0.13, 0.54, 0.28), (0.13, 0.54, 0.28), (-0.27, 0.54, 0.04), (0.27, 0.54, 0.04), (-0.22, 0.54, -0.12), (0.22, 0.54, -0.12)], 'dark')

# SECTION: belly (cream underside)
piece([(-0.18, -0.50, -0.28), (0.18, -0.50, -0.28), (-0.26, -0.50, -0.06), (0.26, -0.50, -0.06),
       (-0.16, 0.50, -0.24), (0.16, 0.50, -0.24), (-0.24, 0.50, -0.08), (0.24, 0.50, -0.08)], 'cream')

# SECTION: chest ruff (jagged cream wedges at front)
piece([(0.00, -0.50, -0.30), (-0.14, -0.50, -0.04), (0.14, -0.50, -0.04), (0.00, -0.68, -0.26), (-0.09, -0.58, 0.00), (0.09, -0.58, 0.00)], 'cream')
piece([(0.10, -0.50, -0.28), (0.27, -0.50, -0.04), (0.12, -0.50, 0.04), (0.22, -0.64, -0.24), (0.31, -0.56, -0.02), (0.18, -0.58, 0.04)], 'cream', True)

# SECTION: shoulder and flank fur (mirrored dark wedges)
piece([(0.22, -0.46, 0.16), (0.22, -0.46, -0.10), (0.22, -0.12, 0.20), (0.36, -0.40, -0.02), (0.38, -0.20, -0.18), (0.30, -0.10, 0.06)], 'dark', True)
piece([(0.22, 0.00, 0.20), (0.22, 0.00, -0.10), (0.22, 0.40, 0.18), (0.36, 0.10, -0.04), (0.40, 0.30, -0.14), (0.32, 0.44, 0.02)], 'dark', True)

# SECTION: haunch fur (rear)
piece([(0.22, 0.30, 0.18), (0.22, 0.30, -0.12), (0.22, 0.58, 0.14), (0.36, 0.40, -0.06), (0.38, 0.58, -0.18), (0.30, 0.64, 0.02)], 'dark', True)
piece([(-0.14, 0.50, 0.22), (0.14, 0.50, 0.22), (-0.10, 0.50, -0.20), (0.10, 0.50, -0.20), (-0.10, 0.70, 0.06), (0.10, 0.70, 0.06), (0.00, 0.72, -0.18)], 'cream')


# SECTION: main
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
me.clear_geometry()
bm.to_mesh(me)
bm.free()
for p in me.polygons:
    p.use_smooth = False
me.update()
print('body tris', sum(len(p.vertices) - 2 for p in me.polygons))
bpy.ops.wm.save_mainfile()
