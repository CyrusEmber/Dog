# blender -b modeling/dog.blend -P modeling/render_views.py -- [output_directory]
import math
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
meshes = [obj for obj in scene.objects if obj.type == 'MESH']

scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.resolution_x = scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
world = bpy.data.worlds.new('Studio')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.85, 0.81, 0.85, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.38


def softbox(name, pos, watts, size, color):
    light = bpy.data.lights.new(name, 'AREA')
    light.energy, light.shape, light.size, light.color = watts, 'DISK', size, color
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = pos
    obj.rotation_euler = (-Vector(pos)).to_track_quat('-Z', 'Y').to_euler()


softbox('Key', (2, -4, 5), 570, 3.5, (1.0, 0.86, 0.75))
softbox('Fill', (-3, -2, 2), 135, 3, (0.72, 0.81, 1.0))
softbox('Rim', (-2, 2, 4), 410, 3, (0.95, 0.89, 1.0))
cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = 'ORTHO'
def render(name, direction, subjects, scale=None, up=None):
    for obj in meshes:
        obj.hide_render = obj not in subjects
    points = [obj.matrix_world @ v.co for obj in subjects for v in obj.data.vertices]
    axis = Vector(direction).normalized()
    rot = (-axis).to_track_quat('-Z', 'Y')
    if up is not None:
        from mathutils import Matrix
        up = Vector(up)
        rot = Matrix((up.cross(axis), up, axis)).transposed().to_quaternion()
    right, up = rot @ Vector((1,0,0)), rot @ Vector((0,1,0))
    xs, ys = [v.dot(right) for v in points], [v.dot(up) for v in points]
    center = right * ((max(xs)+min(xs))/2) + up * ((max(ys)+min(ys))/2)
    cam.location = center + axis * 5
    cam.rotation_euler = rot.to_euler()
    cam.data.ortho_scale = scale or max(max(xs)-min(xs), max(ys)-min(ys)) * 1.10
    scene.render.filepath = str(out / (name + '.png'))
    bpy.ops.render.render(write_still=True)


for name, direction in {'front': (0,-1,0), 'side': (1,0,0), 'back': (0,1,0),
                        'threeq': (-0.82,-1,0.18)}.items():
    render(name, direction, meshes)

# Match the detail callouts on the design sheet. Keep the physical scale of
# each close-up constant between revisions, including when the shape changes.
for name, parts, direction, scale in [
        ('face', ('Head','Ear_L','Ear_R'), (0,-1,0), 1.17),
        ('nape', ('Head','Ear_L','Ear_R'), (0,1,0), 1.17),
        ('rear_threeq', ('Head','Ear_L','Ear_R'), (.82,1,.10), 1.17),
        ('brush', ('Tail',), (.85,.95,.08), .89),
        ('sole', ('Paw_FL',), (0,0,-1), .32),
        ('kerchief', ('Scarf','Scarf_Tail'), (1,-.65,.16), .89)]:
    render(name, direction, [bpy.data.objects[part] for part in parts],
           scale, (0,-1,0) if name=='sole' else None)

# A perspective studio portrait shows contact shadows and the matte finish at
# tabletop distance. The measured views above always use the rest pose.
for obj in meshes:
    obj.hide_render = False
bpy.data.objects['Head'].rotation_euler.x = math.radians(-6)
bpy.data.objects['Tail'].rotation_euler.x = math.radians(72)
axis = Vector((-.74,-1,.16)).normalized()
forward = Vector((-axis.x,-axis.y,0)).normalized()
across = Vector((forward.y,-forward.x,0))
cyclorama = [(-9,-.70),(1.8,-.70)]
for i in range(1,13):
    angle = i*math.pi/24
    cyclorama.append((1.8+1.4*math.sin(angle),.70-1.4*math.cos(angle)))
cyclorama.append((3.2,8))
vertices = [forward*d + across*x + Vector((0,0,z)) for d,z in cyclorama for x in (-9,9)]
backdrop = bpy.data.meshes.new('Studio sweep')
backdrop.from_pydata(vertices,[],[(i,i+1,i+3,i+2) for i in range(0,len(vertices)-2,2)])
floor = bpy.data.objects.new('Studio sweep',backdrop)
scene.collection.objects.link(floor)
mat = bpy.data.materials.new('Warm paper')
mat.diffuse_color = (.88,.78,.74,1)
mat.use_nodes = True
bsdf = mat.node_tree.nodes['Principled BSDF']
bsdf.inputs['Base Color'].default_value = mat.diffuse_color
bsdf.inputs['Roughness'].default_value = 1
floor.data.materials.append(mat)
scene.render.film_transparent = False
scene.cycles.samples = 32
scene.render.resolution_x = scene.render.resolution_y = 880
cam.data.type = 'PERSP'
cam.data.lens = 66
target = Vector((-.035,-.21,.07))
cam.location = target+axis*3.84
cam.rotation_euler = (-axis).to_track_quat('-Z','Y').to_euler()
scene.render.filepath = str(out / 'portrait.png')
bpy.ops.render.render(write_still=True)
