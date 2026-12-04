# blender -b modeling/dog.blend -P modeling/refine_ear.py
import sys
from pathlib import Path

import bmesh

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

# One ear in joint-local space. Follow the front silhouette from the
# buried medial root over the rounded peak to the tapered outer cheek edge.
outline = [(-.088,.148,.018),(-.062,.298,.006),(.068,.454,-.008),
           (.114,.482,-.014),(.160,.448,-.012),(.296,.286,-.020),
           (.228,.120,.002),(.082,.072,.014)]
# A softly pointed pink triangle sits inside a thicker outer dark rim,
# with its base tucked into the crown contour.
window = [(-.006,.222),(.006,.292),(.072,.386),(.104,.408),
          (.128,.374),(.168,.276),(.156,.192),(.068,.208)]

def pinna(x, z, depth):
    return (x, .012+.38*(x-.09)-.30*(z-.29)+depth, z)

def taper(z):
    return max(0.0, min(1.0, (z - .10) / .38))

rim = [pinna(x,z,d) for x,z,d in outline]
shoulder = [pinna(.094+.92*(x-.094), .248+.88*(z-.248),
                  .036+.082*(1-.60*taper(z))+.30*d)
            for x,z,d in outline]
heel = [pinna(.096+.60*(x-.096), .240+.70*(z-.240),
              .060+.150*(1-.66*taper(z))-.14*abs(x-.096))
        for x,z,d in outline]
lip = [pinna(x,z,-.005) for x,z in window]
lining = [pinna(.082+.86*(x-.082), .278+.86*(z-.278), .022) for x,z in window]

for suffix in ('L','R'):
    ear = Mesh('Ear_'+suffix)
    ear.loft([heel,shoulder,rim,lip,lining], 'dark',
             lambda band, side: 'pink' if band==3 else 'dark', end='pink')
    # Fix the diagonals before reflection so both GLB surfaces have the
    # same folds even across non-planar panels.
    bmesh.ops.triangulate(ear.bm, faces=list(ear.bm.faces), quad_method='FIXED')
    if suffix=='R':
        for vertex in ear.bm.verts:
            vertex.co.x = -vertex.co.x
    ear.finish()
save()
