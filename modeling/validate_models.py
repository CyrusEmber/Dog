# Run: blender.exe -b modeling/dog.blend -P modeling/validate_models.py -- [x.glb ...]
# Or:  python modeling/validate_models.py x.glb ...   (GLB checks need no bpy)
# Read-only. Exit code 1 on any FAIL.
import json
import os
import struct
import sys
from collections import Counter

TOL = 0.001
MATS = {'dark', 'cream', 'red', 'pink', 'gray', 'eye'}
# name: (parent, Blender local location)
NODES = {
    'Dog': (None, (0, 0, 0)),
    'Root': ('Dog', (0, 0, 0)),
    'Body': ('Root', (0, 0, 0)),
    'Head': ('Root', (0, -0.60, 0.20)),
    'Ear_L': ('Head', (0.18, 0.04, 0.18)),
    'Ear_R': ('Head', (-0.18, 0.04, 0.18)),
    'Socket_Mouth': ('Head', (0, -0.279, -0.055)),
    'Tail': ('Root', (0, 0.56, 0.10)),
    'Socket_Neck': ('Root', (0, -0.40, 0.08)),
}
for fb, y in (('F', -0.30), ('B', 0.30)):
    for n, x in (('L', 0.16), ('R', -0.16)):
        NODES['Leg_%s%s' % (fb, n)] = ('Root', (x, y, -0.12))
        NODES['Paw_%s%s' % (fb, n)] = ('Dog', (x, y, -0.632))

fails = []


def check(ok, msg):
    if not ok:
        print('FAIL ' + msg)
        fails.append(msg)


def dup(n):
    return '.' in n and n.rsplit('.', 1)[1].isdigit()


def near(a, b):
    return max(abs(x - y) for x, y in zip(a, b)) <= TOL


ACC = {'Scarf': None, 'Scarf_Tail': 'Scarf', 'Stick': None, 'Bone': None, 'Ball': None}
# name: (axis index, expected (min, max)) of local vertex extent
ACC_EXTENT = {'Stick': (0, (-0.25, 0.25)), 'Bone': (0, (-0.175, 0.175)), 'Ball': (1, (-0.14, 0.0))}


def check_accessories(bpy, objs):
    from mathutils import Matrix
    check(set(objs) == set(ACC), 'accessory names: missing %s extra %s' % (sorted(set(ACC) - set(objs)), sorted(set(objs) - set(ACC))))
    ident = Matrix.Identity(4)
    tris = {}
    for name, parent in ACC.items():
        o = objs.get(name)
        if o is None:
            continue
        check((o.parent.name if o.parent else None) == parent, name + ' parent')
        if parent is None:
            check(near(o.location, (0, 0, 0)), '%s origin must be the socket, got %s' % (name, tuple(o.location)))
        check(near(o.rotation_euler, (0, 0, 0)) and near(o.scale, (1, 1, 1)), name + ' rotation/scale')
        check(all(near(r, q) for r, q in zip(o.matrix_parent_inverse, ident)), name + ' parent inverse not identity')
        me = o.data
        tris[name] = sum(len(p.vertices) - 2 for p in me.polygons)
        vol = sum(p.center.dot(p.normal) * p.area for p in me.polygons) / 3
        check(vol > 0, '%s normals inverted (volume %.5f)' % (name, vol))
        if name in ACC_EXTENT:
            ax, want = ACC_EXTENT[name]
            vs = [v.co[ax] for v in me.vertices]
            check(near((min(vs), max(vs)), want), '%s extent %.4f..%.4f, want %s' % (name, min(vs), max(vs), want))
    print('tris', tris)
    used = {m.name for m in bpy.data.materials}
    check(used <= MATS, 'material names %s' % sorted(used - MATS))


def ears_match(left, right):
    from mathutils.kdtree import KDTree
    if not left.vertices or not right.vertices:
        return False
    target = KDTree(len(right.vertices))
    right_coords = [tuple(v.co) for v in right.vertices]
    for i,co in enumerate(right_coords):
        target.insert(co,i)
    target.balance()
    left_coords = []
    for v in left.vertices:
        _,i,distance = target.find((-v.co.x,v.co.y,v.co.z))
        if distance > TOL:
            return False
        left_coords.append(right_coords[i])

    def panels(mesh, coords):
        return Counter((mesh.materials[f.material_index].name,tuple(sorted(coords[i] for i in f.vertices)))
                       for f in mesh.polygons)
    return set(left_coords)==set(right_coords) and panels(left,left_coords)==panels(right,right_coords)


def check_blend(bpy):
    from mathutils import Matrix
    objs = {o.name: o for o in bpy.data.objects}
    check(not any(dup(n) for n in objs), 'node name has .NNN suffix')
    if 'Dog' not in objs:
        return check_accessories(bpy, objs)
    check(set(objs) == set(NODES), 'node names: missing %s extra %s' % (sorted(set(NODES) - set(objs)), sorted(set(objs) - set(NODES))))
    ident = Matrix.Identity(4)
    tris = 0
    for name, (parent, loc) in NODES.items():
        o = objs.get(name)
        if o is None:
            continue
        check((o.parent.name if o.parent else None) == parent, name + ' parent')
        check(near(o.location, loc), '%s location %s' % (name, tuple(o.location)))
        check(near(o.rotation_euler, (0, 0, 0)) and near(o.scale, (1, 1, 1)), name + ' rotation/scale')
        check(all(near(r, q) for r, q in zip(o.matrix_parent_inverse, ident)), name + ' parent inverse not identity')
        if o.type != 'MESH':
            continue
        me = o.data
        tris += sum(len(p.vertices) - 2 for p in me.polygons)
        vol = sum(p.center.dot(p.normal) * p.area for p in me.polygons) / 3
        check(vol > 0, '%s normals inverted (volume %.5f)' % (name, vol))
        zs = [v.co.z for v in me.vertices]
        if name.startswith('Leg_'):
            check(near((min(zs), max(zs)), (-0.5, 0)), '%s z range %.4f..%.4f, want -0.5..0' % (name, min(zs), max(zs)))
        if name.startswith('Paw_'):
            low = min((o.matrix_world @ v.co).z for v in me.vertices)
            check(near((low,), (-0.70,)), '%s world bottom %.4f, want -0.70' % (name, low))
    for a, b in (('Ear_L', 'Ear_R'), ('Leg_FL', 'Leg_FR'), ('Leg_BL', 'Leg_BR'), ('Paw_FL', 'Paw_FR'),
                 ('Paw_BL', 'Paw_BR'), ('Head', 'Head'), ('Body', 'Body')):
        if a in objs and b in objs:
            check(ears_match(objs[a].data, objs[b].data), '%s / %s faces or materials differ across x=0' % (a, b))
    if 'Head' in objs and 'Socket_Mouth' in objs:
        x,y,z = objs['Socket_Mouth'].location
        hit, front, _, _ = objs['Head'].ray_cast((x,-1,z), (0,1,0))
        check(hit and front.y <= y + TOL, 'Socket_Mouth sits outside the muzzle')
    print('tris', tris)
    used = {m.name for m in bpy.data.materials}
    check(used <= MATS, 'material names %s' % sorted(used - MATS))
    if MATS - used:
        print('WARN missing materials', sorted(MATS - used))


def read_glb(path):
    with open(path, 'rb') as f:
        magic, _, _ = struct.unpack('<4sII', f.read(12))
        size, kind = struct.unpack('<I4s', f.read(8))
        if magic != b'glTF' or kind != b'JSON':
            sys.exit('not a GLB: ' + path)
        return json.loads(f.read(size))


def check_glb(path):
    g = read_glb(path)
    nodes = g.get('nodes', [])
    names = [n.get('name', '') for n in nodes]
    check(not any(dup(n) for n in names), path + ' node name has .NNN suffix')
    check(not (g.get('cameras') or g.get('animations') or 'KHR_lights_punctual' in g.get('extensions', {})), path + ' has camera/light/animation')
    mats = {m.get('name') for m in g.get('materials', [])}
    check(mats <= MATS, '%s material names %s' % (path, sorted(mats - MATS)))
    acc = g.get('accessors', [])
    tris = 0
    for n in nodes:
        for p in g['meshes'][n['mesh']]['primitives'] if 'mesh' in n else ():
            tris += acc[p.get('indices', p['attributes']['POSITION'])]['count'] // 3
    print(path, 'tris', tris)
    parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    base = os.path.basename(path)
    if base != 'dog.glb':
        extents = {'stick.glb': (0, (-0.25, 0.25)), 'bone.glb': (0, (-0.175, 0.175)),
                   'ball.glb': (2, (0.0, 0.14))}
        if base != 'scarf_red.glb' and base not in extents:
            return
        ext = extents.get(base)
        check(all(near(n.get('translation', (0, 0, 0)), (0, 0, 0)) for i, n in enumerate(nodes) if i not in parent), base + ' root origin must be the socket')
        if ext:
            ax, want = ext
            pos = [acc[p['attributes']['POSITION']] for n in nodes if 'mesh' in n for p in g['meshes'][n['mesh']]['primitives']]
            got = (min(a['min'][ax] for a in pos), max(a['max'][ax] for a in pos))
            check(near(got, want), '%s extent %.4f..%.4f, want %s' % (base, got[0], got[1], want))
        return
    check(set(names) == set(NODES), 'dog.glb node names: missing %s extra %s' % (sorted(set(NODES) - set(names)), sorted(set(names) - set(NODES))))
    for i, n in enumerate(nodes):
        want = NODES.get(names[i])
        if want is None:
            continue
        p, (x, y, z) = want
        check((names[parent[i]] if i in parent else None) == p, names[i] + ' glb parent')
        check(near(n.get('translation', (0, 0, 0)), (x, z, -y)), names[i] + ' glb translation')
        check(near(n.get('rotation', (0, 0, 0, 1)), (0, 0, 0, 1)) and near(n.get('scale', (1, 1, 1)), (1, 1, 1)), names[i] + ' glb rotation/scale')


try:
    import bpy
except ImportError:
    bpy = None
glbs = [a for a in sys.argv[1:] if a.lower().endswith('.glb')]
if bpy is None and not glbs:
    sys.exit('usage: blender -b dog.blend -P validate_models.py | python validate_models.py x.glb')
if bpy is not None:
    check_blend(bpy)
for p in glbs:
    check_glb(p)
print('FAILED %d' % len(fails) if fails else 'OK')
sys.exit(1 if fails else 0)
