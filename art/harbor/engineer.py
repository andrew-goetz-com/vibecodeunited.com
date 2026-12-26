"""Pose the owner's Flint model for the Shipyard. Tags: humanoid:engineer, humanoid, engineer.
Base color texture tags: texture:humanoid, texture, humanoid.

Use Blender 5.3 and the original local GLB. No animation, scene or account data is exported.
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P art/harbor/engineer.py -- flint.glb assets
"""
import gzip
from math import hypot, isfinite, radians
from pathlib import Path
from struct import Struct
import sys
import bpy
from mathutils import Matrix, Vector


def influence(low, high, value):
    weight = min(1., max(0., (value-low)/(high-low)))
    return weight*weight*(3-2*weight)


def turn(axis, degrees):
    return Matrix.Rotation(radians(degrees), 3, axis)


def pose(mesh):
    # Coordinates are in the original mesh's local Blender space. The reach and
    # the relaxed arm use separate shoulder pivots and a soft crease at the elbow.
    neck = Vector((.004, .151, .336))
    glance = turn('Z', 7) @ turn('X', 24)
    reach = turn('Y', 8) @ turn('X', -5)
    relax = turn('Y', -10) @ turn('X', 8)
    for v in mesh.vertices:
        p = v.co.copy()
        x, _, z = p
        side = 1 if x > .005 else -1
        lateral = side*(x-.005)
        if lateral < .086 and z > .302:
            v.co = p.lerp(neck + glance @ (p-neck), influence(.307, .37, z))
            continue
        if lateral < .073 or z < -.073 or z > .342:
            continue
        shoulder = Vector((.005+side*.111, .154, .284))
        elbow = Vector((.005+side*.146, .135, .155))
        bend = 1-influence(.119, .191, z)
        if side == 1:
            swing = reach
            flex = turn('Z', -57*bend) @ turn('X', -63*bend)
        else:
            swing = relax
            flex = turn('Z', 15*bend) @ turn('X', 14*bend)
        forearm = elbow + flex @ (p-elbow)
        moved = shoulder + swing @ (forearm-shoulder)
        boundary = .127 - .064*influence(.132, .32, z)
        weight = influence(boundary, boundary+.024, lateral) * (1-influence(.286, .344, z))
        v.co = p.lerp(moved, weight)
    mesh.update()


def pack(mesh, destination):
    # The last four slots on the Shipyard vertex carry UVs for this model.
    # The browser image starts at its upper left, Blender UVs at the lower left.
    record = Struct('<10f')
    data = bytearray()
    points = [v.co for v in mesh.vertices]
    floor = min(p.z for p in points)
    scale = 1.76 / (max(p.z for p in points)-floor)
    center = Vector((.005, .15, floor))
    uv = mesh.uv_layers.active.uv
    mesh.calc_loop_triangles()
    for tri in mesh.loop_triangles:
        if tri.area < 1e-12:
            continue
        for i in tri.loops:
            p = (points[mesh.loops[i].vertex_index] - center)*scale
            n = mesh.corner_normals[i].vector
            u, v = uv[i].vector
            if not .999 < hypot(*n) < 1.001 or not all(map(isfinite, (*p, u, v))):
                raise ValueError('Invalid vertex')
            if not (0 <= u <= 1 and 0 <= v <= 1):
                raise ValueError('UV outside atlas')
            data.extend(record.pack(p.x, p.z, -p.y, n.x, n.z, -n.y, u, 1-v, 0, 0))
    if not 10000 <= len(data)//120 <= 14000:
        raise ValueError('Unexpected LOD size')
    with destination.open('wb') as stream:
        with gzip.GzipFile(filename='', mode='wb', fileobj=stream, compresslevel=9, mtime=0) as out:
            out.write(data)
    print(f'{len(data)//120} triangles, {destination.stat().st_size} compressed bytes')
    for point in points:
        point[:] = (point - center)*scale
    mesh.update()


def engineer(source, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source), merge_vertices=True)
    obj, = bpy.context.scene.objects
    mesh = obj.data
    if obj.type != 'MESH' or len(mesh.polygons) != 60000 or len(mesh.uv_layers) != 1:
        raise ValueError('Expected the original Flint geometry')
    bpy.context.view_layer.objects.active = obj
    if mesh.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    pose(mesh)
    lod = obj.modifiers.new('Shipyard', 'DECIMATE')
    lod.ratio = .215
    lod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=lod.name)
    mesh.shade_smooth()
    mesh.update()
    pack(mesh, out/'engineer.bin.gz')

    shader = next(node for node in obj.active_material.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    image = shader.inputs['Base Color'].links[0].from_node.image
    if image.colorspace_settings.name != 'sRGB':
        raise ValueError('Expected a color texture')
    image.scale(1024, 1024)
    image.file_format = 'WEBP'
    image.save(filepath=str(out/'engineer.webp'), quality=94)


if __name__ == '__main__':
    source, folder = sys.argv[sys.argv.index('--')+1:]
    engineer(Path(source).resolve(), Path(folder).resolve())
