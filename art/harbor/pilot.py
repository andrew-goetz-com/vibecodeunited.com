"""Bind a neutral, unrigged character and author four cycles in deck space."""
import gzip
import math
import os
import struct
import sys

import bpy
from mathutils import Matrix, Vector

T = Matrix.Translation

# Fit directly to the owner's unskinned T-pose, after scaling and grounding.
# Each row gives the action channel, parent index, pivot in metres and side.
JOINTS = [
    ('Pelvis', None, (0, 1.02, 0), 0),
    ('Spine', 0, (0, 1.15, 0), 0),
    ('Head', 1, (0, 1.71, .015), 0),
]
for side in (1, -1):
    base = len(JOINTS)
    JOINTS.extend([
        ('UpLeg', 0, (.12*side, 1.01, -.02), side),
        ('Leg', base, (.18*side, .55, -.075), side),
        ('Foot', base+1, (.255*side, .15, -.13), side),
    ])
for side in (1, -1):
    base = len(JOINTS)
    JOINTS.extend([
        ('Arm', 1, (.205*side, 1.586, .0), side),
        ('ForeArm', base, (.455*side, 1.545, .024), side),
        ('Hand', base+1, (.677*side, 1.6, .139), side),
    ])


def bind(p):
    """Blend across the suit's seams, using two influences per vertex."""
    def blend(a, b, t):
        t = min(1., max(0., .5+t*.5))
        t = t*t*(3-2*t)
        return (a, b, 1-t) if t < .5 else (b, a, t)

    x, y = abs(p.x), p.y
    if y < 1.1:
        hip = 3 if p.x > 0 else 6
        if y < .32:
            return blend(hip+2, hip+1, (y-.16)/.1)
        if y < .78:
            return blend(hip+1, hip, (y-.55)/.125)
        return blend(hip, 0, (y-.96)/.14)
    if y < 1.435:
        return blend(0, 1, (y-1.23)/.13)
    if x < .142:
        return blend(1, 2, (y-1.7)/.067)
    arm = 9 if p.x > 0 else 12
    if x < .325:
        return blend(1, arm, (x-.212)/.075)
    if x < .57:
        return blend(arm, arm+1, (x-.455)/.081)
    return blend(arm+1, arm+2, (x-.68)/.05)


def export_mesh(source):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(source), merge_vertices=True)
    obj, = bpy.context.scene.objects
    if obj.type != 'MESH' or obj.vertex_groups or bpy.data.armatures or bpy.data.actions:
        raise ValueError('Expected one unrigged mesh without animation')
    if len(obj.data.polygons) != 60000 or len(obj.data.uv_layers) != 1:
        raise ValueError('Unexpected input geometry')
    simplify = obj.modifiers.new('Silhouette', 'DECIMATE')
    simplify.ratio = .26
    simplify.use_collapse_triangulate = True
    bpy.context.view_layer.update()
    model = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = model.data
    mesh.calc_loop_triangles()
    coords = Matrix.Scale(2.24,4) @ Matrix.Rotation(-math.pi/2,4,'X') @ obj.matrix_world
    coords.translation.y -= min((coords @ v.co).y for v in mesh.vertices)
    normals = coords.to_3x3().inverted().transposed()
    uv = mesh.uv_layers.active.data
    feet = []
    skinned = []
    for vertex in mesh.vertices:
        p = coords @ vertex.co
        n = (normals @ vertex.normal).normalized()
        j, k, weight = bind(p)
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
    return feet


def performance(name, length):
    # Each joint moves around its own pivot in the parent's coordinate frame.
    for frame in range(length+1):
        phase = math.tau * frame / length
        pace = {'Idle':0, 'Walk':1, 'Run':1.6, 'Jump':0}[name]
        run = name == 'Run'
        leap = name == 'Jump'
        air = max(0, -math.cos(phase)) if leap else 0
        load = math.sin(phase)**4 if leap else 0
        sway = .024 * math.sin(phase)
        pos = []
        for part, parent_index, point, side in JOINTS:
            pivot = Vector(point)
            parent = pos[parent_index] if parent_index is not None else T((sway, 0, 0))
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
            pos.append(parent @ T(pivot) @ rotation @ T(-pivot))
        yield pos, .79*air + .045*run*math.sin(phase)**2


def pack(out, poses, feet):
    samples = []
    for matrices, lift in poses:
        low = min((matrices[j] @ p).y*w + (matrices[k] @ p).y*(1-w) for p, j, k, w in feet)
        for matrix in matrices:
            matrix.translation.y += .017 + lift - low
            samples.extend(v for column in matrix.col for v in column)
    out.write(struct.pack('<I', len(samples)//(16*len(JOINTS))))
    out.write(struct.pack(f'<{len(samples)}f', *samples))


if __name__ == '__main__':
    boots = export_mesh(sys.argv[sys.argv.index('--')+1])
    with gzip.GzipFile('poses.bin.gz', 'wb', mtime=0) as out:
        for action, duration in [('Idle', 105), ('Walk', 29), ('Run', 21), ('Jump', 39)]:
            pack(out, performance(action, duration), boots)
