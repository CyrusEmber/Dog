# blender -b modeling/accessories.blend -P modeling/refine_scarf.py
import math
import sys
from pathlib import Path

import bpy
sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

scarf = Mesh('Scarf')
rings = []
# Follow the rolled top edge and two unequal draped folds down the bib.
# Relief changes sign across each crease and vanishes where the knot gathers.
for position,rx,ry,relief in [
        (-.07,.243,.280,-.010),(0,.282,.305,0),
        (.085,.294,.305,.003),
        (.36,.299,.297,.008),(.44,.293,.284,-.004),

        (.97,.292,.261,.002),(1,.288,.257,0),(.975,.280,.249,-.002)]:
    ring = []
    for k in range(18):
        a = k*math.tau/18
        c,s = math.cos(a),math.sin(a)
        front = (1-c)/2
        bib = (1-abs(k-9)/9)**2.2
        sweep = .039*math.sin(a+.35)*math.sin(math.pi*max(0,position))*front
        z = .066-.100*front - position*(.048+.259*bib) + sweep
        bulge = relief*(.4+.6*front) + .055*front*min(1,max(0,position)*3)
        ring.append(((rx+bulge)*s,-.065+(ry+bulge)*c+.035*max(0,c),z))
    rings.append(ring)
scarf.loft(rings,'red',closed=True)
scarf.finish()

bow_obj = bpy.data.objects['Scarf_Tail']
bow_obj.location = (0,.252,.043)
bow = Mesh('Scarf_Tail')
# Folded ribbon wings compress at the knot and open into cupped blades.
for sign in (-1,1):
    for end_z, end_y, length in [(.073,.036,.165),(-.116,.084,.136)]:
        wing = []
        for t,r in [(0,.18),(.16,.43),(.42,.89),(.67,1),(.87,.67),(1,.09)]:
            x,y,z = sign*(.014+length*t),end_y*t,end_z*t
            ring = []
            for k in range(6):
                a = k*math.tau/6
                s,c = math.sin(a),math.cos(a)
                ring.append((x,y+r*(.021*c+.019*s*s),z+r*.046*s))
            wing.append(ring)
        bow.loft(wing,'red')
knot = []
for x,r in [(-.046,.55),(-.037,.96),(-.013,1),(.022,.91),(.039,.96),(.046,.55)]:
    knot.append([(x,.035*r*math.cos(k*math.tau/12),
                 .046*r*math.sin(k*math.tau/12)-.12*x) for k in range(12)])
bow.loft(knot,'red')
bow.finish()
save()
