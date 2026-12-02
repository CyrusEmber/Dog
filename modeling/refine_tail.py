# blender -b modeling/dog.blend -P modeling/refine_tail.py
import math
import sys
from pathlib import Path

from mathutils import Vector
sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

tail = Mesh('Tail')
# A full plume leaves the croup and droops in the sagittal plane, as in the
# side and back views of the sheet, so it stays clear of the head from
# behind. The cream boundary sweeps between two sections so its
# lightning-shaped edge cuts across planes.
centers = [Vector(p) for p in [(0,-.17,-.12),(0,-.04,-.10),(0,.10,-.12),
           (0,.22,-.20),(0,.31,-.32),(0,.36,-.46)]]
widths = [(.075,.07),(.15,.13),(.21,.18),(.22,.19),(.16,.14),(.012,.009)]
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
# Dark feathering overlaps the cream from above and both sides; cream locks
# break up the tip.
for root, tip, width, material in [
        ((0,.02,-.02),(0,.27,-.13),.22,'dark'),
        ((.11,.04,-.08),(.21,.27,-.30),.19,'dark'),
        ((-.11,.04,-.08),(-.21,.27,-.30),.19,'dark'),
        ((0,.24,-.26),(0,.43,-.52),.20,'cream'),
        ((.07,.24,-.28),(.16,.39,-.47),.15,'cream'),
        ((-.07,.24,-.28),(-.16,.39,-.47),.15,'cream')]:
    out = Vector(tip)-Vector(root)
    tail.lock(root,tip,(out.x,-out.z,out.y),width,.45*width,material)
tail.finish()
save()
