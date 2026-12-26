"""Pack the owner's rigged pilot and author four cycles in game coordinates.
Run with Blender in a scratch folder. See README for the input contract.
"""
import gzip
import math
import os
import struct
import sys

import bpy
from mathutils import Matrix, Vector

FPS = 30
UP = Matrix.Rotation(-math.pi / 2, 4, 'X')
SCALE = Matrix.Scale(2.24, 4)
T = Matrix.Translation


def load(source):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(source), merge_vertices=True)
    rig, = [obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE']
    mesh, = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH' and obj.find_armature() == rig]
    assert len(rig.data.bones) == 25
    return rig, mesh


def export_mesh(rig, obj):
    rig.data.pose_position = 'REST'
    simplify = obj.modifiers.new('Silhouette', 'DECIMATE')
    simplify.ratio = .26
    simplify.use_collapse_triangulate = True
    bpy.context.view_layer.update()
    model = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = model.data
    mesh.calc_loop_triangles()
    coords = SCALE @ UP @ obj.matrix_world
    normals = coords.to_3x3().inverted().transposed()
    uv = mesh.uv_layers.active.data
    joints = {b.name: i for i, b in enumerate(rig.data.bones)}
    feet = []
    skinned = []
    for vertex in mesh.vertices:
        p = coords @ vertex.co
        n = (normals @ vertex.normal).normalized()
        links = sorted(((g.weight, joints[obj.vertex_groups[g.group].name])
                        for g in vertex.groups), reverse=True)
        (a, j), (b, k) = (links + [(0, 0)])[:2]
        weight = a / (a + b)
        skinned.append((*p, *n, j + 32 * k, weight))
        if p.y < .23:
            feet.append((p, j, k, weight))
    with gzip.GzipFile('pilot.bin.gz', 'wb', mtime=0) as out:
        for triangle in mesh.loop_triangles:
            for index in triangle.loops:
                point = skinned[mesh.loops[index].vertex_index]
                u, v = uv[index].uv
                out.write(struct.pack('<10f', *point[:6], u, 1-v, *point[6:]))
    print(len(mesh.loop_triangles), 'pilot triangles')
    image, = [i for i in bpy.data.images if i.packed_file and i.colorspace_settings.name == 'sRGB']
    with open('pilot-color', 'wb') as out:
        out.write(image.packed_file.data)
    rig.data.pose_position = 'POSE'
    return feet


def performance(rig, name, length):
    # Independent joint choreography. All angles here are in the neutral
    # model's axes. Each child's pivot moves along with its parent.
    basis = SCALE @ UP @ rig.matrix_world
    for frame in range(length+1):
        phase = math.tau * frame / length
        pace = {'Idle':0, 'Walk':1, 'Run':1.6, 'Jump':0}[name]
        run = name == 'Run'
        leap = name == 'Jump'
        air = max(0, -math.cos(phase)) if leap else 0
        load = math.sin(phase)**4 if leap else 0
        sway = .024 * math.sin(phase)
        pos = {}
        for bone in rig.data.bones:
            key = bone.name.split(':')[-1]
            pivot = basis @ bone.head_local
            parent = pos[bone.parent.name] if bone.parent else T((sway, 0, 0))
            side = 1 if key.startswith('Left') else -1
            part = key.removeprefix('Left').removeprefix('Right')
            swing = math.sin(phase) * side
            knee = max(0, -side * math.cos(phase))
            x = y = z = 0
            if part == 'UpLeg':
                x = -.36 * pace * swing - .12 * pace - .49 * load - air * (.52+.41*side)
                z = -.09 * side
            elif part == 'Leg':
                x = .15 + pace * (.11 + .66*knee) + load * .95 + air * .87
            elif part == 'Foot':
                x = -.11 - .27*pace*knee - .4*load
            elif part == 'Spine':
                x = .025 * math.cos(phase) + .14 * run + .26 * load
                y = .12 * math.sin(phase)
            elif part == 'Head':
                y = -.09 * math.sin(phase) + .12 * math.cos(phase)
                x = -.08 * run
            elif part == 'Arm':
                z = side * (-1.365 + .04 * math.sin(phase) + air*.75)
                # Apply arm swing after lowering the arms from the bind pose.
                x = .34 * pace * swing + .16 * pace - .1 + .7*load - air
            elif part == 'ForeArm':
                y = -side * (.22 + run*.84 + air*.43)
            rotation = Matrix.Rotation(x, 4, 'X') @ Matrix.Rotation(y, 4, 'Y') @ Matrix.Rotation(z, 4, 'Z')
            pos[bone.name] = parent @ T(pivot) @ rotation @ T(-pivot)
        yield list(pos.values()), .79*air + .045*run*math.sin(phase)**2


def pack(out, poses, feet):
    samples = []
    for matrices, lift in poses:
        low = min((matrices[j] @ p).y*w + (matrices[k] @ p).y*(1-w) for p, j, k, w in feet)
        for matrix in matrices:
            matrix.translation.y += .017 + lift - low
            samples.extend(v for column in matrix.col for v in column)
    out.write(struct.pack('<I', len(samples)//400))
    out.write(struct.pack(f'<{len(samples)}f', *samples))


if __name__ == '__main__':
    rig, obj = load(sys.argv[sys.argv.index('--')+1])
    boots = export_mesh(rig, obj)
    with gzip.GzipFile('poses.bin.gz', 'wb', mtime=0) as out:
        for action, duration in [('Idle', 105), ('Walk', 29), ('Run', 21), ('Jump', 39)]:
            pack(out, performance(rig, action, duration), boots)
