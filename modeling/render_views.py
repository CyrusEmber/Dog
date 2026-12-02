# Run: blender.exe -b <blend> -P modeling/render_views.py -- [out_dir]
# Read-only: renders front/side/back/three-quarter PNGs, never saves the .blend.
import bpy
import math
import os
import sys
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else os.path.join(HERE, 'renders')
os.makedirs(OUT, exist_ok=True)

# Dog faces Blender -Y. Camera positions: front -Y, side +X (head on image left), back +Y, 3/4 front-left.
VIEWS = {
    'front': (0.0, -4.6, 0.15),
    'side': (4.6, 0.0, 0.15),
    'back': (0.0, 4.6, 0.15),
    'threeq': (-3.1, -3.4, 0.9),
}
TARGET = Vector((0.0, -0.1, -0.05))

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.render.resolution_x = 640
scene.render.resolution_y = 640
scene.render.image_settings.file_format = 'PNG'
sh = scene.display.shading
sh.light = 'STUDIO'
sh.color_type = 'MATERIAL'
sh.show_shadows = True
sh.show_cavity = False

world = bpy.data.worlds.new('RenderWorld')
world.color = (0.93, 0.92, 0.94)
scene.world = world

cam_data = bpy.data.cameras.new('RenderCam')
cam_data.lens = 85
cam = bpy.data.objects.new('RenderCam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

for name, pos in VIEWS.items():
    cam.location = Vector(pos)
    cam.rotation_euler = (TARGET - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', scene.render.filepath)
