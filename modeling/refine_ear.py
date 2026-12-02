# blender -b modeling/dog.blend -P modeling/refine_ear.py
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

# Inset triangular ear lining, broad outer fold, rounded back. Coordinates
# are relative to the existing ear pivot, which is nested inside the skull.
border = [(-.112,-.015,.135),(-.080,-.004,.229),(.078,.045,.424),
          (.111,.054,.413),(.236,.050,.282),(.186,.005,.161),(.110,-.014,.082)]
lining = [(-.048,-.025,.180),(-.028,-.015,.242),(.074,.016,.348),
          (.085,.017,.342),(.132,-.003,.260),(.108,-.022,.198),(.050,-.034,.152)]
for suffix, sign in [('L',1),('R',-1)]:
    ear = Mesh('Ear_' + suffix)
    def mirror(points):
        return [(sign*(x*1.035+.006),y+.018+.48*(x-.055)-.30*max(0,z-.17),
                 z*1.09+.016) for x,y,z in points]
    back = [(.055+(x-.055)*.70,y+.140,.241+(z-.241)*.73) for x,y,z in border]
    inner = [(.047+(x-.047)*.54,y+.021,.239+(z-.239)*.54) for x,y,z in lining]
    # Face cap at inner; rear cap must remain dark.
    ear.loft([mirror(back),mirror(border),mirror(lining),mirror(inner)],'dark',
             lambda band, side: 'pink' if band == 2 else 'dark', end='pink')
    ear.finish()
save()
