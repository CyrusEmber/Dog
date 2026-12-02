# blender -b modeling/dog.blend -P modeling/refine_tail.py
import math
import sys
from pathlib import Path

from mathutils import Vector
sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

tail = Mesh('Tail')
# Only the bend of the brush gets a new cross-section. The cream boundary
# sweeps between two sections so its lightning-shaped edge cuts across planes.
centers = [Vector(p) for p in [(0,-.171,-.120),(-.066,-.060,-.157),
           (-.183,.015,-.166),(-.271,.075,-.095),(-.337,.123,.043),
           (-.367,.151,.188)]]
widths = [(.067,.075),(.139,.129),(.180,.174),(.210,.185),(.149,.140),(.009,.012)]
seam = [.26,.10,.57,.79,.33,.52,.86,.48,.18,.59]
rings = []
for band in range(6):
    ring = []
    for k, offset in enumerate(seam):
        a = k*math.tau/len(seam)
        # The color change cuts through the broad flank between stations 2 and 4.
        station = (0,1,2,2+2*offset,4.19,5)[band]
        j = min(int(station),len(centers)-2)
        t = station-j
        center = centers[j].lerp(centers[j+1],t)
        tangent = (centers[min(j+2,5)]-centers[max(j-1,0)]).normalized()
        across = tangent.cross(Vector((1,0,0))).normalized()
        radial = tangent.cross(across).normalized()
        width,depth = [a0+(a1-a0)*t for a0,a1 in zip(widths[j],widths[j+1])]
        ring.append(center + across*width*math.cos(a) + radial*depth*math.sin(a))
    rings.append(ring)
tail.loft(rings,'dark',lambda band,k: 'cream' if band>=3 else 'dark',end='cream')
tail.finish()
save()
