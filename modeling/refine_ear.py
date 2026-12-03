# blender -b modeling/dog.blend -P modeling/refine_ear.py
import sys
from pathlib import Path

import bmesh

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

# One ear in joint-local space. Follow the front silhouette from the
# buried medial root over the peak to the folded outer rim.
outline = [(-.089,.145,.018),(-.069,.283,.010),(.078,.451,-.004),
           (.108,.477,-.013),(.138,.449,-.015),(.302,.302,-.048),
           (.239,.169,-.010),(.105,.089,.010)]
# A narrow triangular window points up inside the dark rim. Its lower
# medial edge goes under the crown, as on the frontal drawing.
window = [(.005,.248),(.016,.278),(.085,.376),(.101,.394),
          (.112,.365),(.136,.260),(.139,.201),(.068,.231)]

def pinna(x, z, depth):
    return (x, .036+.48*(x-.09)-.26*(z-.29)+depth, z)

rim = [pinna(x,z,d) for x,z,d in outline]
shoulder = [pinna(.089+.93*(x-.089), .245+.86*(z-.245), .096+.35*d)
            for x,z,d in outline]
heel = [pinna(.095+.63*(x-.095), .242+.67*(z-.242), .245-.20*abs(x-.095))
        for x,z,d in outline]
lip = [pinna(x,z,-.008) for x,z in window]
lining = [pinna(.078+.90*(x-.078), .274+.92*(z-.274), .007) for x,z in window]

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
