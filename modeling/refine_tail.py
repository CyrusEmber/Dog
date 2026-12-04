# blender -b modeling/dog.blend -P modeling/refine_tail.py
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

tail = Mesh('Tail')
# Extend from the rump into a full, fluffy brush, then sweep upward to a sharp ivory tip.
# Each station is a transverse slice (x, y, z, half-width, half-height).
sections = [
    (0, -.155, -.055, .085, .085),
    (0, -.055, -.095, .148, .145),
    (0,  .055, -.165, .212, .206),
    (0,  .165, -.228, .240, .228),
    (0,  .265, -.240, .210, .192),
    (0,  .345, -.200, .142, .126),
    (0,  .395, -.132, .064, .058),
    (0,  .418, -.072, .005, .005),
]
# Sawtooth dark/cream boundary around 12 angular spokes (i=0:+X, 3:+Z, 6:-X, 9:-Z):
# dips low on the flanks with sharp tufted points, rises to a central ivory peak at the top.
seam = [3.75, 2.95, 4.25, 2.65, 4.25, 2.95, 3.75, 2.55, 2.95, 1.75, 2.95, 2.55]
flare = [.030, -.010, .028, -.006, .028, -.010, .030, -.008, .016, -.004, .016, -.008]
rings = []
ring_specs = [
    ([0]*12, 0.0),
    ([1]*12, 0.0),
    ([(1+s)/2 for s in seam], 0.35),
    (seam, 1.0),
    ([(s+5.35)/2 for s in seam], 0.35),
    ([5.50]*12, 0.15),
    ([6.25]*12, 0.0),
    ([7]*12, 0.0),
]
for stations, tuft in ring_specs:
    ring = []
    for i, station in enumerate(stations):
        j = min(int(station), len(sections)-2)
        t = station - j
        x, y, z, rx, rz = (a+(b-a)*t for a, b in zip(sections[j], sections[j+1]))
        angle = math.tau * i / len(stations)
        ca, sa = math.cos(angle), math.sin(angle)
        boost = 1.0 + tuft * flare[i] / max(rx, .05)
        # Full belly tuft hangs between the hocks while the distal tip sweeps up.
        underside = max(0.0, -sa)
        belly = max(0.0, 1.0 - abs(station - 3.2) / 2.1)
        ring.append((x + rx * boost * ca,
                     y,
                     z + rz * boost * sa - .055 * (underside**4) * belly))
    rings.append(ring)
tail.loft(rings, 'dark', lambda band, k: 'cream' if band >= 3 else 'dark', end='cream')
tail.finish()
save()
