# blender -b modeling/dog.blend -P modeling/refine_body.py
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

body = Mesh('Body')
# Transverse sections run from brisket to croup. A raised waist separates
# the two supporting masses; pale fur follows only the underside.
sections = [(-.625,.137,.10,-.28),(-.49,.269,.16,-.389),(-.31,.310,.14,-.421),
            (-.12,.278,.085,-.365),(.075,.244,.076,-.292),(.245,.287,.093,-.330),
            (.35,.286,.075,-.344),(.435,.236,.012,-.265),(.489,.143,-.052,-.188)]
def section(y, width, top, base):
    mid, depth = (top+base)/2, (top-base)/2
    return [(width*math.cos(i*math.tau/12),y,mid+depth*math.sin(i*math.tau/12))
            for i in range(12)]
body.loft([section(*row) for row in sections], 'dark',
          lambda band,k: 'cream' if k in (8,9) else 'dark')

# A scalloped mane surrounds the deeper chest. The front locks fall farther
# than those at the shoulder blades.
mane = []
for width, length, cy, high, fall, jag in [
        (.208,.189,-.435,.157,.03,0),(.292,.250,-.435,.091,.075,0),
        (.326,.276,-.447,-.012,.145,.011),(.298,.211,-.460,-.060,.283,.051),
        (.204,.162,-.448,-.070,.236,.022)]:
    rim = []
    for i in range(24):
        a = i*math.tau/24
        front = (1-math.cos(a))/2
        z = high-fall*front**2.3 - (jag if i%2==0 else 0)
        rim.append((width*math.sin(a)*(1-.26*front**2),cy+length*math.cos(a),z))
    mane.append(rim)
body.loft(mane,'cream')
body.finish()
save()
