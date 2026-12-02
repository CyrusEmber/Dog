"""Closed cross-sections for sculpting faceted volumes in joint-local space."""
import math

import bmesh
import bpy


def oval(rx, ry, z, y=0, sides=12):
    return [(rx * math.cos(a * math.tau / sides), y + ry * math.sin(a * math.tau / sides), z)
            for a in range(sides)]


class Mesh:
    def __init__(self, name, *, add_material=None):
        self.data = bpy.data.objects[name].data
        if add_material and self.data.materials.find(add_material) < 0:
            self.data.materials.append(bpy.data.materials[add_material])
        self.bm = bmesh.new()
        self.slots = {m.name: i for i, m in enumerate(self.data.materials)}

    def loft(self, rings, material, panels=None, *, end=None, closed=False):
        """Join equal-sized perimeters; panels can color a specific band and side."""
        rings = [[self.bm.verts.new(p) for p in ring] for ring in rings]
        def face(vertices, name):
            polygon = self.bm.faces.new(vertices)
            polygon.material_index = self.slots[name]
        if closed:
            rings.append(rings[0])
        else:
            face(rings[0][::-1], material)
        for band, (lower, upper) in enumerate(zip(rings, rings[1:])):
            for k in range(len(lower)):
                j = (k + 1) % len(lower)
                face((lower[k], lower[j], upper[j], upper[k]),
                     panels(band, k) if panels else material)
        if not closed:
            face(rings[-1], end or material)

    def hull(self, points, material):
        vertices = [self.bm.verts.new(p) for p in points]
        result = bmesh.ops.convex_hull(self.bm, input=vertices)
        for face in result['geom']:
            if isinstance(face, bmesh.types.BMFace):
                face.material_index = self.slots[material]

    def finish(self):
        bm = self.bm
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        self.data.clear_geometry()
        bm.to_mesh(self.data)
        bm.free()
        self.data.update()


def save():
    # Preserve the artist's existing .blend1 during scripted iterations.
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_mainfile()
