# blender -b modeling/dog.blend -P modeling/refine_tail.py
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

tail = Mesh('Tail')
# Cross the rump, fill out below the topline, then turn the tip up.
# Each station is a transverse slice (x, y, z, half-width, half-height).
sections = [
    (0,-.191,-.099,.084,.085),(-.018,-.121,-.106,.137,.130),
    (-.046,-.058,-.165,.194,.197),(-.080,.018,-.239,.229,.232),
    (-.090,.110,-.279,.243,.219),(-.077,.198,-.278,.180,.142),
    (-.052,.265,-.265,.009,.051),
]
# Lay the dark/cream boundary on the pelt. It dips into the ivory on
# each flank and retreats under the brush, without separate pointed locks.
seam = [4.33,2.91,4.83,4.02,4.69,3.00,4.21,2.01,3.15,1.65,3.12,2.19]
rings = []
for stations in ([0]*12,[1]*12,[(1+s)/2 for s in seam],seam,
                 [(s+5.12)/2 for s in seam],[5.12]*12,[6]*12):
    ring = []
    for i,station in enumerate(stations):
        j = min(int(station),len(sections)-2)
        t = station-j
        x,y,z,rx,rz = (a+(b-a)*t for a,b in zip(sections[j],sections[j+1]))
        angle = math.tau*i/len(stations)
        # The lowest tuft falls between the hocks even as the distal cap rises.
        underside = max(0,-math.sin(angle))
        belly = max(0,1-abs(station-3.8)/2.2)
        ring.append((x+rx*math.cos(angle)+.067*underside**2*belly,
                     y,z+rz*math.sin(angle)-.083*underside**6*belly))
    rings.append(ring)
tail.loft(rings,'dark',lambda band,k: 'cream' if band>=3 else 'dark',end='cream')
tail.finish()
save()
