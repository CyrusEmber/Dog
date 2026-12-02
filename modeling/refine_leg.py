# blender -b modeling/dog.blend -P modeling/refine_leg.py
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

for pair in ('F','B'):
    fore = pair=='F'
    for side, sign in [('L',1),('R',-1)]:
        leg = Mesh('Leg_'+pair+side, add_material='dark')
        sections = [(0,.133,.144,0),(-.091,.164,.170,0),
                    (-.186,.154,.160,.008),(-.255,.132,.138,.010),
                    (-.348,.116,.116,.005),(-.50,.094,.098,0)]
        rings = []
        for band,(z,rx,ry,y) in enumerate(sections):
            rim = []
            for i in range(8):
                a = (i+.5)*math.tau/8
                # Slightly fuller breeches and a higher rear sock on the hock.
                jag = (.031 if i%2==0 else -.027) if band==3 else 0
                hock = .054*math.sin(a) if band==3 and not fore else 0
                rim.append((sign*rx*math.cos(a),y+ry*math.sin(a)*(1 if fore else 1.18),
                            z+jag+hock+(.027*math.sin(a) if band in (1,2) else 0)))
            rings.append(rim)
        leg.loft(rings,'cream',lambda band,k: 'dark' if band<3 else 'cream')
        leg.finish()
save()
