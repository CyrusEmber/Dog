# blender -b modeling/dog.blend -P modeling/refine_paw.py
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

for pair in ('F','B'):
    for side in ('L','R'):
        paw = Mesh('Paw_'+pair+side)
        rings = []
        # The four digital lobes share the palm. The grooves continue up
        # the sloped forefoot and disappear where it meets the pastern.
        for z,width,length,cy,groove in [
                (-.065,.086,.120,-.022,.003),(-.056,.099,.132,-.025,.016),
                (-.038,.108,.138,-.026,.022),(-.010,.109,.133,-.024,.024),
                (.018,.106,.123,-.017,.020),(.041,.097,.103,-.004,.009),
                (.065,.089,.089,.006,.002),(.068,.081,.081,.006,0)]:
            rim = []
            for k in range(32):
                a = math.tau*k/32
                c,s = math.cos(a),math.sin(a)
                # A softly squared sole gives both outer digits room.
                x = width*math.copysign(abs(c)**.80,c)
                y = cy+length*math.copysign(abs(s)**.78,s)
                front = max(0,-s)**4
                cut = sum(math.exp(-((x/width-g)/.105)**2) for g in (-.59,0,.59))
                rim.append((x,y+groove*cut*front,z-.34*groove*cut*front))
            rings.append(rim)
        paw.loft(rings,'cream')
        # Heart-shaped metacarpal pad and four oval digital pads. Their
        # crowns reach the floor and their shoulders sink into the sole.
        for main,x,y,rx,ry,lean in [(True,0,.016,.062,.051,0),
                (False,-.073,-.060,.021,.030,-.28),(False,-.026,-.097,.023,.032,-.08),
                (False,.026,-.097,.023,.032,.08),(False,.073,-.060,.021,.030,.28)]:
            pad = []
            for scale,z in [(.56,-.068),(.78,-.068),(1,-.064),(1.04,-.058),(.88,-.052)]:
                rim = []
                for k in range(12):
                    a = math.tau*k/12
                    c,s = math.cos(a), math.sin(a)
                    px = rx*c*(1+.23*s if main else 1)
                    py = ry*s
                    if main:
                        py -= .018*max(0,s)**14
                    rim.append((x+scale*(px*math.cos(lean)-py*math.sin(lean)),
                                y+scale*(py*math.cos(lean)+px*math.sin(lean)),z))
                pad.append(rim)
            paw.loft(pad,'pink')
        paw.finish()
save()
