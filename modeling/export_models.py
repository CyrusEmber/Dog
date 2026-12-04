# Run: blender.exe -b modeling/dog.blend -P modeling/export_models.py
#      blender.exe -b modeling/accessories.blend -P modeling/export_models.py
# Read-only: exports GLB from the open .blend, never saves or modifies it.
import bpy
import os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), 'sheepdog-3d', 'src', 'assets', 'models')
# accessories: root object name -> glb name
ACCESSORIES = {'Scarf': 'scarf_red', 'Stick': 'stick', 'Bone': 'bone', 'Ball': 'ball'}


def export(roots, path):
    for o in bpy.data.objects:
        o.select_set(False)
    stack = list(roots)
    while stack:
        o = stack.pop()
        o.select_set(True)
        stack.extend(o.children)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True,
        export_normals=True, export_texcoords=False, export_animations=False,
        export_cameras=False, export_lights=False, export_yup=True,
        export_draco_mesh_compression_enable=False)
    print('exported', path, os.path.getsize(path), 'bytes')


objs = bpy.data.objects
if 'Dog' in objs:
    export([objs['Dog']], os.path.join(OUT, 'dog.glb'))
for name, glb in ACCESSORIES.items():
    if name in objs:
        export([objs[name]], os.path.join(OUT, 'accessories', glb + '.glb'))
