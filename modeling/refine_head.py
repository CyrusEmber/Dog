# blender -b modeling/dog.blend -P modeling/refine_head.py
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, paint_fur, save

if bpy.data.materials.get('eye') is None:
    bpy.data.materials.new('eye').use_nodes = True
for name, rgb in [('dark',(92,74,76)),('cream',(254,226,202)),('pink',(236,152,142)),('eye',(34,25,28))]:
    color = tuple(((v/255+.055)/1.055)**2.4 for v in rgb)+(1,)
    mat = bpy.data.materials[name]
    mat.diffuse_color = color
    mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = color
eye = bpy.data.materials['eye'].node_tree.nodes['Principled BSDF']
eye.inputs['Roughness'].default_value = .74
eye.inputs['Specular IOR Level'].default_value = .115

# Sculpt front planes in joint-local space. Every row runs from the blaze
# through the muzzle or brow to an outer lock, then folds around the nape.
head = Mesh('Head', add_material='eye')
profiles = [
    [(0,-.215,-.223),(.051,-.208,-.220),(.107,-.182,-.208),(.162,-.121,-.196),(.194,-.046,-.179),(.201,.073,-.155)],
    [(0,-.336,-.164),(.072,-.335,-.157),(.169,-.301,-.144),(.279,-.229,-.124),(.349,-.121,-.110),(.360,.060,-.100)],
    [(0,-.372,-.078),(.085,-.388,-.077),(.181,-.336,-.107),(.276,-.246,-.112),(.381,-.116,-.098),(.420,.090,-.060)],
    [(0,-.420,-.004),(.094,-.431,-.005),(.180,-.359,-.045),(.283,-.237,-.055),(.374,-.112,-.093),(.455,.100,-.010)],
    [(0,-.410,.122),(.083,-.382,.120),(.166,-.252,.034),(.278,-.217,.022),(.362,-.100,-.075),(.470,.110,.050)],
    [(0,-.306,.158),(.043,-.290,.153),(.160,-.210,.104),(.283,-.159,.109),(.367,-.039,.119),(.465,.110,.120)],
    [(0,-.242,.250),(.095,-.234,.252),(.186,-.178,.204),(.299,-.112,.196),(.367,-.002,.190),(.440,.120,.190)],
    [(0,-.169,.351),(.072,-.162,.360),(.183,-.132,.321),(.278,-.066,.295),(.342,.012,.275),(.370,.120,.270)],
    [(0,-.065,.445),(.012,-.063,.445),(.116,-.038,.435),(.205,.012,.398),(.244,.072,.374),(.250,.146,.357)],
]
# The back of the skull is a plain faceted dome; the wedge locks below
# supply the jagged outline.
nape = [(.14,-.150),(.24,-.115),(.30,-.075),(.335,-.02),(.355,.05),
        (.36,.13),(.345,.21),(.30,.29),(.219,.363)]
rings = []
for half, (back, height) in zip(profiles,nape):
    x,y,z = half[-1]
    half = half + [(.92*x, y+(back-y)*.60, z-.009),
                   (.66*x,back-.009,height-.014),(.32*x,back,height),(0,back+.009,height+.008)]
    rings.append(half + [(-x,y,h) for x,y,h in half[-2:0:-1]])

def coat(band, side):
    k = min(side,17-side)
    return 'cream' if k==0 or (band<=3 and k<=3) or (band<=2 and k<=4) else 'dark'

head.loft(rings,'cream',coat,end='dark')
head.finish()
# Project the eyes, brows, nose and lip onto the finished skin. This keeps
# each attachment seated on the changing curvature at the side of the head.
skin = bmesh.new()
skin.from_mesh(head.data)
surface = BVHTree.FromBMesh(skin)
features = Mesh('Head')
# Two staggered rows of wedge locks seat on the dome. The upper row tucks
# under the ears; the lower row is the hem and the broad cheek tufts. The
# centre lock stays short to clear the scarf bow.
for degrees, z, flare, droop, width, material in [
        (28,.22,.07,.10,.26,'dark'),(72,.20,.08,.09,.26,'dark'),(112,.17,.08,.07,.22,'dark'),
        (0,.10,.05,.05,.28,'dark'),(50,.03,.09,.10,.30,'dark'),(92,0,.09,.10,.30,'dark'),
        (118,-.10,.04,.05,.26,'cream')]:
    for sign in (1,-1) if degrees else (1,):
        angle = math.radians(degrees)
        radial = Vector((sign*math.sin(angle),math.cos(angle),0))
        seat = surface.ray_cast(Vector((0,.06,z))+radial*2,-radial)[0]
        reach = radial*flare-Vector((0,0,droop))
        features.lock(seat-reach*.7-radial*.06,seat+reach,radial,width,.42*width,material)
def point(x,z,relief):
    hit = surface.ray_cast((x,-1,z),(0,1,0))[0]
    if hit is None:
        raise ValueError(f'Facial landmark outside skull at {x}, {z}')
    return (x,hit.y-relief,z)

for sign in (-1,1):
    rings = []
    # Fit a planar oval just ahead of the socket. Only the back rim follows
    # the skin, keeping the eye from stretching down the slope of the muzzle.
    rim = [(math.cos(i*math.tau/14),math.sin(i*math.tau/14)) for i in range(14)]
    cx,cz,rx,rz = .189,.153,.047,.062
    eye_y = min(point(sign*(cx+rx*c),cz+rz*h,0)[1]-.56*rx*c-.30*rz*h for c,h in rim)
    for size,relief in [(.84,-.018),(1,.002),(.94,.010),(.71,.015)]:
        ring = []
        for c,h in rim:
            x,z = cx+rx*c*size,cz+rz*h*size
            y = point(sign*x,z,0)[1] if relief<0 else eye_y+.56*(x-cx)+.30*(z-cz)
            ring.append((sign*x,y-relief,z))
        rings.append(ring)
    features.loft(rings,'eye')
    # The brow is a tapered chisel shape with a broad front plane.
    brow = []
    for x,z,r in [(.111,.179,.006),(.126,.187,.014),(.214,.215,.016),(.251,.227,.009)]:
        brow.append([point(sign*x,z+r*dz,relief) for dz,relief in
                     [(-.82,-.005),(-1,.014),(.54,.016),(1,.005),(.63,-.008)]])
    features.loft(brow,'eye')

# A single broad face on the triangular nose, with narrow bevels at the
# top and wings, keeps the dark shape readable against the cream bridge.
outline = [(0,.087),(.046,.086),(.068,.078),(.074,.060),(.067,.044),
           (.024,.010),(0,.003)]
outline = [(x,z+.033) for x,z in outline]
outline += [(-x,z) for x,z in outline[-2:0:-1]]
nose = []
nose_y = min(point(x,z,0)[1] for x,z in outline)
for size,relief in [(.87,-.018),(1,.008),(.85,.024)]:
    rim = []
    for x,z in outline:
        x,z = x*size,.088+(z-.088)*size
        y = point(x,z,0)[1] if relief<0 else nose_y+.15*(z-.088)
        rim.append((x,y-relief,z))
    nose.append(rim)
features.loft(nose,'eye')
# A single shallow curved lip runs beneath both muzzle lobes.
lip = []
for u in (-1,-.72,-.31,0,.31,.72,1):
    x,z = .098*u,-.038-.039*abs(u)**1.1
    thickness = .002+.007*(1-abs(u)**2)
    lip.append([point(x,z+thickness*math.sin(a*math.tau/8),
                      .002+.009*math.cos(a*math.tau/8)) for a in range(8)])
features.loft(lip,'eye')
features.finish()
skin.from_mesh(features.data)
skin.to_mesh(features.data)
skin.free()
features.data.update()
paint_fur(features.data)
save()
