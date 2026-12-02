# blender -b modeling/dog.blend -P modeling/render_views.py -- [output_directory]
import sys
from pathlib import Path

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
out = Path(args[0]) if args else HERE / 'renders'
out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene

# Assemble the independent wearable exactly as a socket consumer does.
with bpy.data.libraries.load(str(HERE / 'accessories.blend')) as (_, loaded):
    loaded.objects = ['Scarf', 'Scarf_Tail']
for obj in loaded.objects:
    scene.collection.objects.link(obj)
bpy.data.objects['Scarf'].parent = bpy.data.objects['Socket_Neck']
bpy.context.view_layer.update()
points = [obj.matrix_world @ v.co for obj in scene.objects if obj.type == 'MESH'
          for v in obj.data.vertices]

scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.resolution_x = scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
world = bpy.data.worlds.new('Studio')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.85, 0.81, 0.85, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.65


def softbox(name, pos, watts, size, color):
    light = bpy.data.lights.new(name, 'AREA')
    light.energy, light.shape, light.size, light.color = watts, 'DISK', size, color
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = pos
    obj.rotation_euler = (-Vector(pos)).to_track_quat('-Z', 'Y').to_euler()


softbox('Key', (-3, -4, 5), 440, 4, (1.0, 0.86, 0.78))
softbox('Fill', (3, -2, 2), 190, 3, (0.88, 0.91, 1.0))
softbox('Rim', (1, 3, 4), 380, 3, (1.0, 0.87, 0.78))
cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = 'ORTHO'
for name, direction in {'front': (0,-1,0), 'side': (1,0,0), 'back': (0,1,0),
                        'threeq': (-0.82,-1,0.18)}.items():
    axis = Vector(direction).normalized()
    rot = (-axis).to_track_quat('-Z', 'Y')
    right, up = rot @ Vector((1,0,0)), rot @ Vector((0,1,0))
    xs, ys = [v.dot(right) for v in points], [v.dot(up) for v in points]
    center = right * ((max(xs)+min(xs))/2) + up * ((max(ys)+min(ys))/2)
    cam.location = center + axis * 5
    cam.rotation_euler = rot.to_euler()
    cam.data.ortho_scale = max(max(xs)-min(xs), max(ys)-min(ys)) * 1.10
    scene.render.filepath = str(out / (name + '.png'))
    bpy.ops.render.render(write_still=True)
