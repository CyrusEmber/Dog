# blender -b modeling/dog.blend -P modeling/refine_body.py
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

body = Mesh('Body')
# Transverse sections run from brisket to croup. A raised waist separates
# the two supporting masses; pale fur follows only the underside.
sections = [(-.625,.15,.10,-.30),(-.49,.29,.16,-.42),(-.31,.35,.151,-.46),
            (-.12,.32,.12,-.43),(.075,.31,.12,-.41),(.245,.34,.15,-.44),
            (.35,.33,.13,-.43),(.435,.26,.05,-.34),(.489,.16,-.02,-.22)]
def section(y, width, top, base):
    mid, depth = (top+base)/2, (top-base)/2
    return [(width*math.cos(i*math.tau/12),y,mid+depth*math.sin(i*math.tau/12))
            for i in range(12)]
body.loft([section(*row) for row in sections], 'dark',
          lambda band,k: 'cream' if k in (8,9) or (band>=6 and k in (7,10)) else 'dark',
          end='cream')
# Dark skirt locks hang from the flank outside the legs, and two frame the
# cream rump.
for sign in (1,-1):
    for y, drop, width in [(-.40,.24,.20),(-.24,.31,.22),(-.07,.22,.20),
                           (.11,.24,.20),(.27,.31,.22),(.41,.25,.20)]:
        body.lock((sign*.29,y,-.20),(sign*.35,y+.03,-.20-drop),(sign,0,0),width,.07,'dark')
    body.lock((sign*.17,.40,-.10),(sign*.15,.50,-.36),(sign*.4,1,0),.20,.07,'dark')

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
# Overlapping, broad throat locks follow the chest rather than ending at
# one circular hem. The outer pair rolls over the shoulder.
for angle, length, width in [(0,.308,.129),(-.64,.245,.113),(.64,.245,.113),
                             (-1.21,.170,.095),(1.21,.170,.095)]:
    sa,ca = math.sin(angle),math.cos(angle)
    loops = []
    for t, size in [(0,.45),(.29,1),(.62,.83),(.85,.44),(1,.035)]:
        x = (.285-.056*t)*sa
        y = -.422-(.228+.022*math.sin(math.pi*t)-.033*t)*ca
        z = -.077+.08*(1-ca)-length*t
        ring = []
        for k in range(6):
            a = k*math.tau/6
            tangent = width*size*math.cos(a)
            normal = .047*size*math.sin(a)
            ring.append((x+tangent*ca+normal*sa,y+tangent*sa-normal*ca,z))
        loops.append(ring)
    body.loft(loops,'cream')
body.finish()
save()
