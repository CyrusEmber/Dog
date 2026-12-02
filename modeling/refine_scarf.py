# blender -b modeling/accessories.blend -P modeling/refine_scarf.py
import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

scarf = Mesh('Scarf')
# Around Socket_Neck, angle 0 is the knot, pi is the pointed bib.
rings = []
for band in ('inner','rim','fold','hem','lining'):
    ring = []
    for i in range(20):
        a = i*math.tau/20
        front = (1-math.cos(a))/2
        # A triangular point rather than a uniformly drooping collar.
        bib = (1-abs(i-10)/10)**2.3
        top = .060-.102*front
        if band=='inner':
            rx, ry, z = .230,.286,top-.006
        elif band=='rim':
            rx, ry, z = .282,.304,top
        elif band=='fold':
            rx, ry, z = .294,.288,top-.029-.038*bib
        else:
            rx, ry, z = .292,.261,top-.048-.243*bib
            if band=='lining':
                rx-=.016
                ry-=.016
                z+=.007
        ring.append((rx*math.sin(a),-.065 + ry*math.cos(a) + .035*max(0,math.cos(a)),z))
    rings.append(ring)
# Hollow band: bridge the inner and outer boundaries, leaving the neck open.
scarf.loft(rings,'red', closed=True)
scarf.finish()

bow_obj = bpy.data.objects['Scarf_Tail']
bow_obj.location = (0,.252,.043)
bow = Mesh('Scarf_Tail')
bow.hull([(-.043,-.028,.008),(-.035,.026,.029),(.031,.027,.030),(.047,-.017,0),
          (.027,.029,-.037),(-.029,.021,-.035),(0,-.031,.038)],'red')
for s in (-1,1):
    bow.hull([(s*x,y,z) for x,y,z in [(.018,0,0),(.059,-.016,.034),(.148,-.001,.065),
              (.166,.021,.047),(.143,.041,-.010),(.086,.043,-.024),(.037,.019,-.012)]],'red')
    bow.hull([(s*x,y,z) for x,y,z in [(.022,.004,-.008),(.064,.013,-.019),(.099,.042,-.058),
              (.143,.076,-.092),(.092,.073,-.088),(.081,.064,-.105),(.046,.036,-.064)]],'red')
bow.finish()
save()
