# blender -b modeling/dog.blend -P modeling/refine_body.py
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

body = Mesh('Body')
# Transverse sections run from brisket to croup. A raised waist separates
# the two supporting masses; pale fur follows only the underside.
sections = [(-.600,.16,.12,-.30),(-.462,.316,.174,-.431),(-.30,.352,.170,-.465),
            (-.13,.299,.127,-.338),(.072,.265,.125,-.273),(.225,.318,.155,-.370),
            (.329,.342,.151,-.423),(.414,.273,.145,-.331),(.480,.214,.135,-.240),
            (.556,.142,.115,-.121),(.604,.081,.078,-.052)]
def section(y, width, top, base):
    half = [(0,1),(.60,.94),(.95,.74),(1,.25),(.82,.055),(0,0)]
    rim = half + [(-x,h) for x,h in half[-2:0:-1]]
    return [(width*x,y,base+(top-base)*h) for x,h in rim]
body.loft([section(*row) for row in sections], 'dark',
          lambda band,k: 'cream' if band<7 and k in (4,5) else 'dark')
# One folded ruff. Each height is the hem of a lock going from the nape
# over one shoulder to the front of the brisket.
hem = [.107,.112,.074,-.035,-.009,-.205,-.155,-.282,-.395]
mane = []
for width,length,cy,drop in [(.226,.224,-.403,0),(.282,.247,-.404,.40),
                              (.350,.269,-.433,1),(.286,.215,-.431,.91)]:
    rim = []
    for i in range(16):
        a = i*math.tau/16
        collar = .100+.054*math.cos(a)
        z = collar+(hem[min(i,16-i)]-collar)*drop
        rim.append((width*math.sin(a),cy+length*math.cos(a),z))
    mane.append(rim)
body.loft(mane,'cream')
body.finish()
save()
