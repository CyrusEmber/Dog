# blender -b modeling/dog.blend -P modeling/refine_paw.py
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_mesh import Mesh, oval, save

# Three subtle toe lobes share one perimeter and a broad, flat sole.
outline = [(0,-.143),(.033,-.141),(.040,-.122),(.072,-.133),(.091,-.116),
           (.104,-.070),(.100,.038),(.078,.083),(.042,.096),(0,.099)]
outline += [(-x,y) for x,y in outline[-2:0:-1]]
for pair in ('F','B'):
    for side in ('L','R'):
        paw = Mesh('Paw_'+pair+side)
        rings = []
        for z, s, forward in [(-.067,.84,0),(-.053,1,0),(-.009,1,0),
                               (.025,.95,.012),(.068,.87,.022)]:
            rings.append([(x*s,y*s*(1.15 if y<0 else 1)+forward,z + (.016*min(y,0)/.14 if z==.025 else 0))
                          for x,y in outline])
        paw.loft(rings,'cream')
        # The central pad and four toe beans are visible on the underside.
        for x,y,rx,ry in [(0,.007,.048,.042),(-.058,-.047,.018,.021),
                           (-.022,-.075,.019,.023),(.022,-.075,.019,.023),(.058,-.047,.018,.021)]:
            pad = [[(px+x,py,pz) for px,py,pz in oval(rx*s,ry*s,z,y,8)]
                   for s,z in ((.85,-.068),(1,-.065))]
            paw.loft(pad,'pink')
        paw.finish()
save()
