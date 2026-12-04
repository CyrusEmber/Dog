# blender -b modeling/dog.blend -P modeling/refine_head.py
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, paint_fur, save

if bpy.data.materials.get('eye') is None:
    bpy.data.materials.new('eye').use_nodes = True
for name, rgb in [('dark',(82,66,70)),('cream',(254,226,202)),('pink',(236,152,142)),('eye',(34,25,28))]:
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
    [(0,-.220,-.246),(.058,-.211,-.235),(.123,-.178,-.214),(.177,-.111,-.196),(.209,-.040,-.178),(.220,.068,-.153)],
    [(0,-.354,-.164),(.087,-.353,-.157),(.183,-.306,-.143),(.293,-.218,-.127),(.362,-.098,-.119),(.401,.078,-.104)],
    [(0,-.392,-.086),(.102,-.407,-.082),(.196,-.364,-.093),(.290,-.256,-.099),(.389,-.100,-.089),(.449,.124,-.092)],
    [(0,-.423,-.005),(.102,-.464,-.002),(.194,-.383,-.019),(.286,-.265,-.028),(.374,-.108,-.083),(.471,.137,-.058)],
    [(0,-.429,.126),(.075,-.408,.121),(.159,-.268,.082),(.277,-.211,.079),(.408,-.112,-.068),(.510,.163,-.055)],
    [(0,-.305,.169),(.046,-.299,.163),(.160,-.255,.127),(.276,-.207,.139),(.360,-.035,.137),(.427,.112,.084)],
    [(0,-.246,.267),(.089,-.243,.269),(.186,-.236,.225),(.304,-.166,.212),(.378,-.003,.184),(.462,.149,.138)],
    [(0,-.170,.372),(.068,-.163,.374),(.184,-.137,.348),(.282,-.074,.318),(.341,.012,.276),(.365,.110,.254)],
    [(0,-.061,.464),(.010,-.060,.464),(.120,-.039,.450),(.208,.006,.419),(.247,.069,.393),(.258,.138,.376)],
]
# At the back the upper cheek locks die out near the sides. The crown
# widens continuously down to one broad mantle, then turns in at the neck.
# Rows give the underlying width, rear depth, height and fringe relief.
nape = [(.215,.172,-.166,.50),(.307,.284,-.137,.78),(.372,.333,-.107,.85),
        (.426,.372,-.076,.88),(.479,.412,-.024,1.0),(.439,.373,.092,.65),
        (.393,.334,.205,.31),(.350,.297,.309,0),(.252,.215,.391,0)]
# A change of plane around each muzzle pad separates the projecting ivory
# bridge from the flatter cheek under the eye.
muzzle_edge = [(.088,-.195,-.226),(.138,-.340,-.153),(.152,-.408,-.079),
               (.152,-.439,-.006),(.119,-.377,.106),(.109,-.274,.147),
               (.135,-.239,.249),(.127,-.151,.362),(.065,-.052,.456)]
rings = []
for half, edge, (width, back, height, fringe) in zip(profiles,muzzle_edge,nape):
    half = half[:2] + [edge] + half[2:]
    x,y,z = half[-1]
    half += [(.93*x, y+(back-y)*.45, .64*z+.36*height-.010)]
    # The long planes fan down from between the ears. The cut line is
    # lower at the centre and outer corners than at the two inner tufts.
    for radius, sweep, arch, hem in [(.78,.70,.73,-.018),(.53,.87,.40,-.012),
                                    (.26,.965,.11,.019),(0,1,0,-.031)]:
        half.append((radius*width,y+(back-y)*sweep,
                     height+(1-fringe)*arch*(z-height)+fringe*hem))
    rings.append(half + [(-x,y,h) for x,y,h in half[-2:0:-1]])

def coat(band, side):
    k = min(side,len(rings[0])-1-side)
    return 'cream' if k==0 or (band<=3 and k<=4) else 'dark'

head.loft(rings,'cream',coat,end='dark')
# The loft's two caps are its only n-gons. Shape the upper cap around
# a midline crown point so the exporter cannot cut a diagonal across the nape.
crown = max((f for f in head.bm.faces if len(f.verts)>4),key=lambda f: f.calc_center_median().z)
bmesh.ops.poke(head.bm,faces=[crown])['verts'][0].co = (0,.049,.468)
head.finish()
# Project the eyes, brows, nose and lip onto the finished skin. This keeps
# each attachment seated on the changing curvature at the side of the head.
skin = bmesh.new()
skin.from_mesh(head.data)
surface = BVHTree.FromBMesh(skin)
features = Mesh('Head')
def point(x,z,relief):
    hit = surface.ray_cast((abs(x),-1,z),(0,1,0))[0]
    if hit is None:
        raise ValueError(f'Facial landmark outside skull at {x}, {z}')
    return (x,hit.y-relief,z)

for sign in (-1,1):
    rings = []
    # Fit a planar oval just ahead of the socket. Only the back rim follows
    # the skin, keeping the eye from stretching down the slope of the muzzle.
    rim = [(math.cos(i*math.tau/14),math.sin(i*math.tau/14)) for i in range(14)]
    cx,cz,rx,rz = .181,.160,.046,.062
    eye_y = min(point(sign*(cx+rx*c),cz+rz*h,0)[1]-.52*rx*c-.10*rz*h for c,h in rim)
    for size,relief in [(.84,-.010),(1,.001),(.95,.004),(.77,.008)]:
        ring = []
        for c,h in rim:
            x,z = cx+rx*c*size,cz+rz*h*size
            y = point(sign*x,z,0)[1] if relief<0 else eye_y+.52*(x-cx)+.10*(z-cz)
            ring.append((sign*x,y-relief,z))
        rings.append(ring)
    features.loft(rings,'eye')
    # The brow is a tapered chisel shape with a broad front plane.
    brow = []
    for x,z,r in [(.108,.185,.007),(.126,.191,.015),(.210,.219,.017),(.250,.230,.009)]:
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
# Seat the head over the front paws, bringing the lip back to its socket.
# Compress depth only; the cheek widths and the bevels keep their profiles.
for v in skin.verts:
    v.co.y = .92*v.co.y+.090
skin.to_mesh(features.data)
skin.free()
features.data.update()
paint_fur(features.data)
bpy.data.objects['Socket_Mouth'].location = (0, -.279, -.055)
save()
