# blender -b modeling/dog.blend -P modeling/refine_ear.py
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, save

# Inset triangular ear lining, broad outer fold, rounded back. Coordinates
# are relative to the existing ear pivot, which is nested inside the skull.
border = [(-.112,-.015,.135),(-.080,-.004,.229),(.068,.039,.435),
          (.111,.054,.413),(.244,.059,.282),(.186,.005,.161),(.110,-.014,.082)]
lining = [(-.048,-.025,.180),(-.028,-.015,.242),(.074,.016,.348),
          (.085,.017,.342),(.132,-.003,.260),(.108,-.022,.198),(.050,-.034,.152)]
for suffix, sign in [('L',1),('R',-1)]:
    ear = Mesh('Ear_' + suffix)
    def mirror(points):
        return [(sign*(x*1.28+.02),y+.011+.22*(x-.055)-.30*max(0,z-.17),
                 z*1.18+.016) for x,y,z in points]
    back = [(.055+(x-.055)*.79,y+.142,.241+(z-.241)*.73) for x,y,z in border]
    inner = [(.047+(x-.047)*.54,y+.016,.239+(z-.239)*.54) for x,y,z in lining]
    # The dark rim rolls back over the pinna. A dark lip before the
    # recessed pink interior keeps the triangular opening readable.
    rim = [(x,y-.021,z) for x,y,z in border]
    lip = [(x,y-.013,z) for x,y,z in lining]
    ear.loft([mirror(back),mirror(border),mirror(rim),mirror(lip),mirror(lining),mirror(inner)],
             'dark', lambda band, side: 'pink' if band>=3 else 'dark', end='pink')
    # The tip folds forward over the outer corner of the opening.
    ear.lock((sign*.12,-.02,.49),(sign*.34,0,.36),(0,-1,0),.16,.04,'dark')
    ear.finish()
save()
