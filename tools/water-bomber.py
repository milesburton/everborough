"""Turns a CC0 airliner into a water bomber: no wheels, a boat hull, wing floats and fire-service paint.

Usage: blender -b --disable-autoexec twin_turboprop_rigged.blend -P tools/water-bomber.py -- out.glb
"""
import math
import sys

import bpy
from mathutils import Matrix

YELLOW, RED, DARK, GLASS = (0.83, 0.5, 0.03), (0.6, 0.03, 0.02), (0.02, 0.02, 0.025), (0.06, 0.13, 0.2)
PAINT = {
    'fus.000': RED, 'fus.010': YELLOW, 'fus.1': YELLOW, 'eng.000': YELLOW, 'wing.000': YELLOW,
    'tail.000': RED, 'cock.000': DARK, 'wint.000': DARK, 'Glass': GLASS,
}


def material(name, colour):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    made.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*colour, 1)
    return made


def hull(name, stations, x, paint):
    """A V-bottomed hull. Each station is (y, half width, deck, chine, keel)."""
    points = [p for y, w, deck, chine, keel in stations
              for p in ((x - w, y, deck), (x - w, y, chine), (x, y, keel), (x + w, y, chine), (x + w, y, deck))]
    faces = [(i * 5 + k, i * 5 + (k + 1) % 5, i * 5 + 5 + (k + 1) % 5, i * 5 + 5 + k)
             for i in range(len(stations) - 1) for k in range(5)]
    last = (len(stations) - 1) * 5
    faces += [(4, 3, 2, 1, 0), tuple(last + k for k in range(5))]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.materials.append(paint)
    made = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(made)
    return made


def select(objects):
    bpy.ops.object.select_all(action='DESELECT')
    for one in objects:
        one.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


plane = bpy.data.objects['an24']
for other in list(bpy.data.objects):
    if other is not plane:
        bpy.data.objects.remove(other, do_unlink=True)
plane.modifiers.clear()
plane.parent = None
for slot in plane.material_slots:
    name = slot.material.name if slot.material else 'fus.1'
    slot.material = material(f'paint {name}', PAINT[name])
select([plane])
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.separate(type='LOOSE')
bpy.ops.object.mode_set(mode='OBJECT')

body, props = [], []
for part in list(bpy.data.objects):
    spots = [part.matrix_world @ v.co for v in part.data.vertices]
    low, high = ([f(p[k] for p in spots) for k in range(3)] for f in (min, max))
    if high[2] < 0.45 and low[2] < -0.85:
        bpy.data.objects.remove(part, do_unlink=True)
    elif low[1] > 2.35 and high[1] < 2.65 and high[2] - low[2] > 3:
        props.append((part, (low[0] + high[0]) / 2, (low[2] + high[2]) / 2))
    else:
        body.append(part)

yellow, red = material('hull', YELLOW), material('float', RED)
body.append(hull('hull', [(8.4, 0.25, 0.3, -0.2, -0.35), (6.2, 1.15, 0.3, -0.55, -1.2), (2.5, 1.45, 0.3, -0.75, -1.6),
                          (-3.4, 1.45, 0.3, -0.75, -1.6), (-3.5, 1.4, 0.3, -0.6, -1.15), (-9.5, 0.8, 0.5, -0.1, -0.35),
                          (-13.0, 0.15, 0.9, 0.6, 0.5)], 0, red))
for side in (-1, 1):
    x = side * 11.2
    body.append(hull('float', [(0.6, 0.1, 0.1, -0.1, -0.2), (-0.6, 0.42, 0.25, -0.2, -0.55),
                               (-2.8, 0.42, 0.25, -0.2, -0.55), (-4.8, 0.1, 0.2, 0.05, 0.0)], x, yellow))
    body.append(hull('strut', [(-1.7, 0.09, 1.9, 0.2, 0.15), (-2.6, 0.09, 1.9, 0.2, 0.15)], x, red))

keep = [props[0][0]]
hubs = [(round(x, 3), round(z, 3)) for _, x, z in props]
print('HUBS', hubs)
bpy.data.objects.remove(props[1][0], do_unlink=True)
_, hub_x, hub_z = props[0]
select(body)
bpy.ops.object.join()
bpy.context.object.name = 'body'
keep[0].name = 'propeller'
keep[0].matrix_world = Matrix.Translation((-hub_x, -2.5, -hub_z)) @ keep[0].matrix_world
# The nose points along -y here, which is +z in glTF.
for one in (bpy.data.objects['body'], keep[0]):
    one.matrix_world = Matrix.Rotation(math.pi, 4, 'Z') @ one.matrix_world
    select([one])
    bpy.ops.object.transform_apply()
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.shade_flat()
bpy.ops.export_scene.gltf(filepath=sys.argv[-1], export_format='GLB', export_animations=False)
if '--render' in sys.argv:
    scene = bpy.context.scene
    camera = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(camera)
    camera.location = (24, -26, 12)
    camera.rotation_euler = (math.radians(71), 0, math.radians(43))
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy, sun.rotation_euler = 4, (0.7, 0.2, 0.6)
    scene.collection.objects.link(sun)
    bpy.data.objects['propeller'].hide_render = True
    scene.camera, scene.render.engine = camera, 'CYCLES'
    scene.cycles.samples, scene.cycles.device = 12, 'CPU'
    scene.render.resolution_x, scene.render.resolution_y = 900, 600
    scene.render.filepath = sys.argv[-1].replace('.glb', '.png')
    bpy.ops.render.render(write_still=True)
