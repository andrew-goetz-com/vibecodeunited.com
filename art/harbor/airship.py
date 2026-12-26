"""The Kingfisher, an original mail packet for VCU. Tags: vehicle:airship, vehicle, airship.

Run with Blender 5.3 from the repository root:
blender -b --factory-startup --python-exit-code 1 -P art/harbor/airship.py -- assets/airship.bin.gz
All drawings use the Shipyard axes (+X forward, +Y up, +Z starboard).
"""
import gzip
from math import cos, hypot, isfinite, radians, sin, tau
from pathlib import Path
from struct import Struct
import sys

import bpy
from mathutils import Vector


# Linear RGB and the emission value used in the district shader.
ivory = (.98, .89, .68, 0)
bone = (.60, .44, .23, 0)
gold = (1.0, .53, .093, 0)
brass = (.50, .20, .045, 0)
navy = (.021, .058, .12, 0)
lapis = (.014, .16, .22, 0)
glass = (.016, .33, .42, 0)
lamp = (.02, .94, .91, 2.1)
water = (.017, .48, .64, .36)
ice = (.48, 1.0, .96, 2.3)
surfaces = []


def loft(name, rows, finish, count=12, *, side=1, caps=None):
    """Join elliptical frames (x, height, vertical radius, half beam, optional offset).

    Each band has its own finish. A section may fold back into the preceding one,
    as in the recessed turbine throats. Both ends are sealed.
    """
    vertices, faces, colors = [], [], []
    for x, y, h, w, *offset in rows:
        z = side * (offset[0] if offset else 0)
        for j in range(count):
            a = tau * j / count
            vertices.append((x, -z - w * sin(a), y + h * cos(a)))
    for i in range(len(rows) - 1):
        for j in range(count):
            p, q = i * count + j, i * count + (j + 1) % count
            faces.append((p, q, q + count, p + count))
            colors.append(finish(i, j) if callable(finish) else finish[i])
    faces.extend([tuple(reversed(range(count))), tuple(range(len(vertices) - count, len(vertices)))])
    colors.extend(caps or (colors[0], colors[-1]))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    if mesh.validate():
        raise ValueError(name)
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=radians(43))
    mesh.polygons[-1].use_smooth = mesh.polygons[-2].use_smooth = False
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    surfaces.append((mesh, colors))


def rail(name, side, points, finish, radius=.012):
    loft(name, [(x, y, radius, radius, z) for x, y, z in points],
         [finish] * (len(points) - 1), 4, side=side)


def fair(frames):
    """Insert Catmull-Rom midpoints along the hull and its long swept feathers."""
    result = [frames[0]]
    for i in range(len(frames) - 1):
        knots = (frames[max(i-1, 0)], frames[i], frames[i+1], frames[min(i+2, len(frames)-1)])
        result.append(tuple((9*(b+c) - a - d) / 16 for a, b, c, d in zip(*knots)))
        result.append(frames[i+1])
    return result


def packet():
    # Two strakes of gold leaf curve up from the keel into the figurehead.
    hull = [
        (-1.38, .104, .025, .046), (-1.17, .064, .14, .175), (-.92, .012, .205, .245),
        (-.64, -.044, .27, .305), (-.29, -.062, .302, .343), (.13, -.072, .31, .35),
        (.47, -.051, .283, .329), (.81, -.016, .245, .271), (1.1, .048, .174, .197),
        (1.33, .119, .109, .114), (1.528, .216, .048, .052), (1.643, .295, .009, .009)
    ]

    def enamel(i, j):
        if i // 2 in (0, 10):
            return gold
        layer = min(j, 19 - j)
        return [ivory, ivory, bone, gold, lapis, navy, navy, lapis, navy, brass][layer]

    skin = fair(hull)
    loft('Porcelain prow', skin, enamel, 20)
    loft('Keel', [(-1.1, -.065, .028, .02), (-.71, -.248, .103, .07),
                  (-.35, -.341, .135, .085), (.2, -.371, .083, .086),
                  (.65, -.288, .039, .055), (1.06, -.113, .015, .021)],
         [brass, gold, brass, gold, gold], 8)
    loft('Ventrolight', [(-.438, -.451, .014, .036), (-.31, -.47, .027, .048),
                         (.11, -.45, .022, .04), (.265, -.437, .009, .015)],
         [brass, lamp, brass], 8)
    for side in (-1, 1):
        for a, color, radius in [(1.23, gold, .014), (1.88, gold, .013), (2.56, gold, .011)]:
            rail('Hull pinstripe', side, [(x, y + cos(a)*h, sin(a)*w) for x, y, h, w in skin[2:-2]],
                 color, radius)
        for i in range(2, 9):
            x, y, h, w = hull[i]
            u, v, _, b = hull[i+1]
            loft('Gallery', [
                (x+.028, y, .019, .009, w+.003), (x+.048, y, .039, .012, w+.009),
                (u-.051, v, .039, .012, b+.013), (u-.03, v, .019, .008, b+.013)
            ], [gold, lamp if i % 2 == 0 else water, gold], 6, side=side)
        # The two raised bow blades leave a hollow eye beside the beak.
        loft('Prow vane', [
            (.54, -.239, .009, .02, .195), (.88, -.164, .045, .032, .235),
            (1.16, -.038, .07, .039, .209), (1.415, .125, .063, .035, .17),
            (1.542, .299, .032, .016, .102), (1.582, .408, .006, .008, .064)
        ], [gold, ivory, ivory, gold, gold], 8, side=side)
        rail('Bow inlay', side, [(.8, -.19, .26), (1.16, -.05, .244),
             (1.405, .123, .206), (1.52, .28, .136)], gold)
        loft('Compass star', [
            (.952, -.156, .004, .007, .253), (1.107, -.089, .028, .021, .248),
            (1.156, -.049, .109, .024, .247), (1.182, -.038, .029, .018, .24),
            (1.341, .069, .005, .006, .22)
        ], [gold, gold, gold, gold], 4, side=side)
        loft('Beacon', [(1.11, -.07, .005, .007, .256), (1.154, -.05, .04, .018, .264),
             (1.186, -.032, .005, .006, .25)], [lamp, ice], 4, side=side)

    # Pilot gallery with brass mullions and a luminous lower transom.
    cabin = [(-.63, .19, .052, .13), (-.4, .205, .147, .218),
             (-.26, .212, .178, .234), (-.06, .22, .196, .24),
             (.19, .219, .177, .227), (.44, .206, .135, .192),
             (.72, .177, .072, .123), (.834, .187, .031, .069)]
    loft('Pilot gallery', cabin, lambda i, j: [ivory, gold, glass, water, navy, navy, navy, navy][min(j, 15-j)], 16)
    for x, y, h, w in cabin[1:-1]:
        loft('Mullion', [(x-.016, y, h+.005, w+.006), (x+.006, y, h+.007, w+.008),
                         (x+.02, y, h+.002, w+.005)], [gold, brass], 12)
    loft('Cabin crown', [(-.825, .338, .008, .01), (-.413, .352, .029, .091),
         (-.07, .411, .021, .098), (.21, .391, .016, .075), (.55, .314, .007, .018)],
         [gold, ivory, ivory, gold], 8)

    # Three staggered quills give the stern its forked outline.
    for side in (-1, 1):
        for tier in range(2):
            loft('Tail quill', [
                (-1.656 + tier*.10, .62 - tier*.228, .006, .007, .32 + tier*.17),
                (-1.442, .552 - tier*.227, .051, .024, .295 + tier*.16),
                (-1.172, .385 - tier*.188, .108, .048, .235 + tier*.14),
                (-.924, .241 - tier*.132, .127, .067, .17 + tier*.115),
                (-.618, .184 - tier*.094, .047, .034, .122 + tier*.10),
                (-.501, .154 - tier*.08, .012, .015, .102 + tier*.08)
            ], lambda i, j: gold if i in (0, 4) or j in (0, 7) else
                (ivory if min(j, 7-j) < 3 else (gold if tier else lapis)), 8, side=side)
        rail('Tail tracer', side, [(-1.442, .547, .313), (-1.172, .372, .285),
            (-.924, .218, .234), (-.726, .173, .183)], lamp, .011)


def wing(side):
    # Curved outriggers around the lift pods. Split distal feathers break the silhouette.
    loft('Lift spar', [
        (-1.11, -.075, .014, .055, .417), (-.945, -.068, .048, .242, .455),
        (-.485, -.032, .059, .345, .504), (.042, -.021, .086, .335, .412),
        (.337, .024, .070, .235, .318), (.65, .063, .014, .066, .246)
    ], lambda i, j: gold if i in (0, 4) else (brass if min(j, 11-j) > 2 else ivory), 12, side=side)
    outer = [
        (-1.527, .326, .006, .009, 1.04), (-1.319, .219, .049, .031, 1.013),
        (-.96, .062, .081, .069, .958), (-.548, -.043, .088, .089, .899),
        (-.21, -.066, .067, .123, .799), (.105, -.027, .065, .138, .624),
        (.419, .054, .04, .083, .416), (.596, .083, .009, .026, .292)
    ]
    sweep = fair(outer)
    loft('Ivory sweep', sweep, lambda i, j: gold if i // 2 in (0, 6) else
         [gold, ivory, ivory, bone, brass][min(j, 9-j)], 10, side=side)
    rail('Running light', side, [(x, y, z+w) for x, y, h, w, z in sweep[2:-2]], lamp, .012)
    loft('Split feather', [
        (-1.382, -.142, .005, .009, .965), (-1.195, -.173, .029, .033, .95),
        (-.958, -.189, .053, .066, .912), (-.666, -.158, .061, .093, .879),
        (-.425, -.084, .047, .084, .817), (-.255, -.049, .015, .031, .752)
    ], [gold, brass, gold, ivory, gold], 8, side=side)
    loft('Turbine', [(x, -.092, r, r, .597) for x, r in [
        (-1.219, .088), (-1.177, .139), (-1.132, .149), (-1.081, .129),
        (-1.014, .137), (-.978, .176), (-.928, .188), (-.796, .179),
        (-.682, .198), (-.63, .206), (-.586, .199), (-.381, .178),
        (-.312, .166), (-.271, .179), (-.216, .175), (-.188, .16),
        (-.188, .129), (-.223, .12), (-.248, .096), (-.253, .055)
    ]], [lamp, gold, brass, lamp, navy, gold, navy, lapis, gold, brass, ivory, navy,
         lamp, brass, gold, gold, lamp, navy, water], 16, side=side, caps=(ice, ice))
    loft('Spinner', [(-.269, -.092, .051, .051, .597), (-.222, -.092, .048, .048, .597),
         (-.116, -.092, .013, .013, .597)], [gold, brass], 8, side=side, caps=(gold, ice))
    for k in range(6):
        a = k*tau/6
        rail('Turbo vanes', side, [(x, -.092 + cos(a)*r, .597 + sin(a)*r) for x, r in [
            (-.948, .182), (-.795, .18), (-.651, .199)
        ]], gold, .013)
    loft('Engine wick', [(-1.466, -.092, .007, .007, .597), (-1.243, -.092, .058, .058, .597),
                         (-1.19, -.092, .062, .062, .597)], [water, ice], 8, side=side)


def export(path):
    record = Struct('<10f')
    data = bytearray()
    # Roll and bank about the middle of the glider's envelope.
    points = [vertex.co for mesh, _ in surfaces for vertex in mesh.vertices]
    center = Vector([(min(axis) + max(axis)) * .5 for axis in zip(*points)])
    for mesh, colors in surfaces:
        mesh.calc_loop_triangles()
        for tri in mesh.loop_triangles:
            if tri.area < 1e-10:
                raise ValueError('Degenerate triangle in ' + mesh.name)
            for index in tri.loops:
                p = mesh.vertices[mesh.loops[index].vertex_index].co - center
                n = mesh.corner_normals[index].vector
                if not .999 < hypot(*n) < 1.001 or not all(map(isfinite, p)):
                    raise ValueError('Invalid vertex in ' + mesh.name)
                data.extend(record.pack(p.x, p.z, -p.y, n.x, n.z, -n.y, *colors[tri.polygon_index]))
    with path.open('wb') as stream:
        with gzip.GzipFile(filename='', mode='wb', fileobj=stream, compresslevel=9, mtime=0) as out:
            out.write(data)
    print(f'{len(data)//120} triangles, {path.stat().st_size} compressed bytes')


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    packet()
    wing(-1)
    wing(1)
    export(Path(sys.argv[sys.argv.index('--') + 1]))
