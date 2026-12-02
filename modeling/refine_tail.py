# blender -b modeling/dog.blend -P modeling/refine_tail.py
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

tail = Mesh('Tail')
# Elliptical sections descend over the croup and sweep back toward the tip.
# A staggered ring gives the cream tip a feathered boundary on the rump side.
sections = [(.017,-.105,.062,.076),(-.022,-.044,.132,.126),
            (-.104,.004,.181,.159),(-.172,.053,.208,.162),
            (-.255,.091,.199,.153),(-.374,.128,.169,.147),
            (-.445,.178,.107,.106),(-.458,.249,.029,.036)]
rings = []
for band,(z,y,rx,ry) in enumerate(sections):
    rim = []
    for i in range(12):
        a = i*math.tau/12
        rear = math.cos(a)
        offset = 0
        if band in (3,4,5):
            # On the back the white rises in one point, as on the reference.
            offset = (.065*max(0,rear)**3 - (.031 if i%2 else 0)) * (1 if band==4 else .45)
        sweep = band / (len(sections)-1)
        rim.append((rx*math.sin(a)-.103*sweep, .78*(y+ry*rear)-.067, z+offset))
    rings.append(rim)

def coat(band, side):
    rearward = min(side,11-side)
    transition = (2,3,3,4,4,5)[rearward]
    return 'cream' if band>=transition else 'dark'

tail.loft(rings,'dark',coat,end='cream')
tail.finish()
save()
