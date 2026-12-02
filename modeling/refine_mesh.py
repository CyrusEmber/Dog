"""Closed cross-sections for sculpting faceted volumes in joint-local space."""
import bmesh
import bpy
from mathutils import Vector


# Scene-linear paint multipliers. Fur warms toward the crown and goes plummy
# in shadow; ivory takes on peach under the jaw and inside the paw.
WASH = {'dark': ((.68,.68,.74), (1,.97,.93)),
        'cream': ((.89,.72,.64), (1,.99,.98)),
        'pink': ((.82,.62,.66), (1,.96,.88))}


def paint_fur(mesh):
    painted = {i: mat for i,mat in enumerate(mesh.materials) if mat.name in WASH}
    if not painted:
        return
    for mat in painted.values():
        tree = mat.node_tree
        bsdf = tree.nodes.get('Principled BSDF')
        mix = tree.nodes.get('Coat wash')
        if mix is None:
            attribute = tree.nodes.new('ShaderNodeVertexColor')
            attribute.layer_name = 'Coat wash'
            mix = tree.nodes.new('ShaderNodeMix')
            mix.name = 'Coat wash'
            mix.data_type = 'RGBA'
            mix.blend_type = 'MULTIPLY'
            mix.inputs[0].default_value = 1
            tree.links.new(attribute.outputs['Color'],mix.inputs[7])
            tree.links.new(mix.outputs[2],bsdf.inputs['Base Color'])
        mix.inputs[6].default_value = mat.diffuse_color
        bsdf.inputs['Roughness'].default_value = .91
        bsdf.inputs['Specular IOR Level'].default_value = .15

    colors = mesh.color_attributes.get('Coat wash')
    if colors is None:
        colors = mesh.color_attributes.new(name='Coat wash', type='BYTE_COLOR', domain='CORNER')
    zs = [v.co.z for v in mesh.vertices]
    bottom, height = min(zs), max(zs)-min(zs)
    for face in mesh.polygons:
        mat = painted.get(face.material_index)
        if mat is None:
            continue
        shadow, light = WASH[mat.name]
        for loop in face.loop_indices:
            x,y,z = mesh.vertices[mesh.loops[loop].vertex_index].co
            t = max(0,min(1,(z-bottom)/height - .08*y + .035*x))
            t = t*t*(3-2*t)
            colors.data[loop].color = tuple(a+(b-a)*t for a,b in zip(shadow,light))+(1,)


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

    def lock(self, root, tip, out, width, depth, material):
        """Fur wedge: a buried diamond root broadens to a ridged belly, then closes to a point."""
        root, tip = Vector(root), Vector(tip)
        axis = tip - root
        side = axis.cross(Vector(out)).normalized() * width / 2
        ridge = side.cross(axis).normalized() * depth
        rings = [[self.bm.verts.new(root + axis*t + offset*size)
                  for offset in (side, ridge, -side, -ridge*.4)]
                 for t, size in ((0,.55),(.4,1))]
        apex = self.bm.verts.new(tip)
        faces = [rings[0][::-1]]
        for k in range(4):
            j = (k + 1) % 4
            faces += [(rings[0][k], rings[0][j], rings[1][j], rings[1][k]),
                      (rings[1][k], rings[1][j], apex)]
        for vertices in faces:
            self.bm.faces.new(vertices).material_index = self.slots[material]

    def finish(self):
        bm = self.bm
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        self.data.clear_geometry()
        bm.to_mesh(self.data)
        bm.free()
        self.data.update()
        paint_fur(self.data)


def save():
    # Preserve the artist's existing .blend1 during scripted iterations.
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_mainfile()
