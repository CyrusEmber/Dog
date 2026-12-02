# blender -b modeling/dog.blend -P modeling/refine_head.py
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy
from refine_mesh import Mesh, save

# The first graybox predates the eye slot.
if bpy.data.materials.get('eye') is None:
    bpy.data.materials.new('eye').use_nodes = True
# The swatches are authored in sRGB and stored in scene-linear space.
for name, rgb in [('dark',(77,60,66)),('cream',(249,220,196)),('pink',(225,139,129)),('eye',(26,20,24))]:
    color = tuple(((v/255+.055)/1.055)**2.4 for v in rgb)+(1,)
    mat = bpy.data.materials[name]
    mat.diffuse_color = color
    mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = color
eye = bpy.data.materials['eye'].node_tree.nodes['Principled BSDF']
eye.inputs['Roughness'].default_value = .55
eye.inputs['Specular IOR Level'].default_value = .12
head = Mesh('Head', add_material='eye')
# Each half-contour runs from nose bridge to nape. The two flared courses
# form the overlapping cheek tufts in the silhouette of the skull itself.
# z, radius, front y, rear y, width of blaze, drop of lateral fur tips
levels = [
    (-.241, .063, -.160, .145, .028, .005),
    (-.173, .275, -.307, .238, .040, .010),
    (-.090, .385, -.287, .305, .046, .012),
    ( .040, .479, -.337, .396, .078, .108),
    ( .115, .399, -.236, .342, .038, .048),
    ( .177, .442, -.192, .404, .056, .088),
    ( .265, .365, -.176, .332, .092, .023),
    ( .359, .291, -.116, .264, .066, .005),
    ( .416, .147, -.042, .174, .011, .000),
]
rings = []
for z, r, front, back, blaze, drop in levels:
    span = back - front
    # The cream muzzle rises centrally to the bridge. The tufts turn down and
    # back from the temples, while the rear of the skull stays convex.
    muzzle = z == .040
    half = [(0,front,z + (.044 if muzzle else 0)),
            (blaze,front+.014*span,z + (.029 if muzzle else 0)),
            (.55*r,front+.103*span,z-(.025 if muzzle else .008)),
            (.82*r,front+.263*span,z-(.042 if muzzle else .014)),
            (r,front+.60*span,z-drop),
            (.82*r,front+.84*span,z-drop*1.18),
            (.44*r,back-.029,z-drop*.77), (0,back,z-drop*.70)]
    rings.append(half + [(-x,y,h) for x,y,h in half[-2:0:-1]])

def coat(band, k):
    side = min(k, 13-k)
    if (band < 3 and side <= 2) or (band < 2 and side == 3) or side == 0:
        return 'cream'
    return 'dark'

head.loft(rings, 'dark', coat)

# The brow rests above a separate oval eye, both tangent to the face.
for sign in (-1,1):
    def mirrored(points):
        return [(sign*x,y,z) for x,y,z in points]

    eye_rings = []
    for depth, scale in ((.028,.72), (.001,1), (-.009,.83), (-.012,.48)):
        rim = []
        for i in range(12):
            angle = math.tau*i/12
            x = .206 + .047*math.cos(angle)*scale
            z = .129 + .063*math.sin(angle)*scale
            rim.append((x,-.188 + .54*(x-.206) + .30*(z-.129) + depth,z))
        eye_rings.append(mirrored(rim))
    head.loft(eye_rings,'eye')
    head.hull(mirrored([(x,y+.052,z) for x,y,z in [(.125,-.283,.168),(.133,-.280,.195),(.249,-.222,.236),
                        (.278,-.186,.227),(.256,-.221,.207),(.145,-.287,.164),
                        (.187,-.181,.186)]]),'eye')

# The bridge and the jowls make one tapered cream volume. Its upper ridge
# projects ahead of the eye sockets in profile and supports the leather nose.
muzzle = []
for y, width, base, top in [(-.162,.280,-.159,.025),(-.283,.232,-.151,.065),
                             (-.349,.170,-.130,.086),(-.386,.099,-.080,.077)]:
    half = [(0,y,top),(.62*width,y+.007,top-.010),(width,y+.010,(top+base)/2),
            (.86*width,y+.011,base+.022),(.37*width,y,base),(0,y,base+.009)]
    muzzle.append(half + [(-x,depth,z) for x,depth,z in half[-2:0:-1]])
head.loft(muzzle,'cream')
# Lip ridges meet just below the nose.
for sign in (-1,1):
    # Lip line slopes down from a common center under the nose.
    head.hull([(sign*x,y,z) for x,y,z in [(0,-.390,-.075),(.053,-.376,-.102),
              (.113,-.345,-.131),(.066,-.363,-.119),(0,-.385,-.090),(.049,-.349,-.105)]],'eye')
nose = [(-.064,.051),(-.048,.066),(.048,.066),(.064,.051),(.052,.018),(0,-.014),(-.052,.018)]
head.loft([[(x*s,y,z*s+.023) for x,z in nose] for s,y in ((.82,-.326),(1,-.369),(.82,-.410))],'eye')
# Fit the face to the frontal outline while tucking the chin up under the
# jowls. Keep the mouth socket within the lip and the fixed ear pivots buried.
for vertex in head.bm.verts:
    point = vertex.co
    point.x *= 1.035
    point.y += .018
    if point.z >= 0:
        point.z *= 1.09
    elif point.z < -.135:
        point.z = -.135 + (point.z+.135)*.66
head.finish()
save()
