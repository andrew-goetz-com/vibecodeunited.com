"""Shipyard writing desk for VCU. Tags: furniture:workstation, furniture, workstation.

blender -b --factory-startup --python-exit-code 1 -P art/harbor/station.py -- assets/station.bin.gz
Shipyard coordinates are +Y up, +Z toward the visitor. A cool emissive surface
is part of the holographic program, while the desk lamp keeps its warm light.
"""
import gzip
from math import cos, hypot, isfinite, radians, sin, tau
from pathlib import Path
from struct import Struct
import sys
import bpy


navy = (.018, .043, .097, 0)
slate = (.052, .126, .195, 0)
brass = (.53, .215, .042, 0)
gold = (1., .59, .124, 0)
ivory = (.98, .875, .645, 0)
walnut = (.31, .086, .028, 0)
maple = (.544, .215, .067, 0)
teal = (.014, .24, .272, 0)
coral = (.845, .071, .028, 0)
glow = (.017, .94, .925, 1.7)
pale = (.42, 1., .95, 1.72)
ink = (.008, .068, .108, .14)
edge = (.013, .234, .282, .37)
warm = (1., .656, .188, 1.9)
cream = (1., .889, .524, 1.75)
surfaces = []


def piece(name, points, faces, colors, smooth=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x, -z, y) for x, y, z in points], [], faces)
    if mesh.validate():
        raise ValueError(name)
    if smooth:
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=radians(39))
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    surfaces.append((mesh, colors))


def stack(name, x, z, levels, bands, sides=16, *, angle=0, corners=None, top=None):
    """Turn a profile, or extrude beveled rectangles with the given corner radius."""
    points, faces, colors = [], [], []
    n = 12 if corners else sides
    for y, width, depth in levels:
        for j in range(n):
            if corners:
                a = (j//3 + .5*(j%3)) * tau/4
                u = (width-corners) * (1 if j//3 in (0, 3) else -1) + corners*cos(a)
                v = (depth-corners) * (1 if j < 6 else -1) + corners*sin(a)
            else:
                u, v = width*cos(tau*j/n), depth*sin(tau*j/n)
            points.append((x + u*cos(angle) - v*sin(angle), y, z + u*sin(angle) + v*cos(angle)))
    for i, color in enumerate(bands):
        for j in range(n):
            a, b = n*i+j, n*i+(j+1)%n
            faces.append((a, a+n, b+n, b))
            colors.append(color)
    faces.extend([tuple(range(n)), tuple(reversed(range(len(points)-n, len(points))))])
    colors.extend([bands[0], top or bands[-1]])
    piece(name, points, faces, colors, True)


def urn(name, x, z, levels, bands, sides=16, top=None):
    stack(name, x, z, [(y, r, r) for y, r in levels], bands, sides, top=top)


def tile(name, x, y, z, w, h, d, color, angle=0):
    points = []
    for height in (y, y+h):
        for i, j in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
            points.append((x + (w*i*cos(angle)-d*j*sin(angle))*.5, height,
                           z + (w*i*sin(angle)+d*j*cos(angle))*.5))
    piece(name, points, [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1),
                         (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], [color]*6)


def desk():
    stack('Dais', 0, 0, [
        (0, 1.19, .85), (.052, 1.209, .87), (.076, 1.202, .863),
        (.105, 1.168, .838), (.14, 1.14, .817), (.15, 1.125, .802),
        (.15, 1.023, .723), (.152, .992, .699), (.152, .893, .626)
    ], [navy, brass, gold, slate, brass, navy, glow, slate], 40, top=navy)
    for i in range(32):
        a = tau*i/32
        tile('Inlay', 1.071*cos(a), .1505, .763*sin(a), .052, .004, .02 if i%4 else .044,
             gold if i%4 else ivory, a)
    stack('Induction coil', 0, 0, [
        (.152, .70, .376), (.19, .707, .383), (.235, .63, .337),
        (.257, .608, .314), (.354, .559, .262), (.371, .534, .248)
    ], [brass, slate, gold, navy, glow], 24, top=teal)
    stack('Cantilever', 0, 0, [
        (.425, .516, .23), (.452, .544, .245), (.47, .559, .255),
        (.623, .856, .348), (.676, .957, .37), (.703, .975, .398)
    ], [glow, brass, navy, ivory, gold], 24, top=navy)
    for i in range(-4, 5):
        x = i*.134
        z = .368*(1 - (x/.87)**2)**.5
        tile('Brass flute', x, .57, z-.038, .031, .101, .045, gold, -.47*x)
    stack('Writing surface', 0, 0, [
        (.69, 1.07, .403), (.717, 1.119, .452), (.749, 1.133, .463),
        (.77, 1.129, .459), (.841, 1.119, .449), (.863, 1.099, .429),
        (.863, 1.069, .399), (.864, 1.045, .375)
    ], [navy, brass, glow, ivory, gold, maple, brass], corners=.19, top=walnut)
    # Each board has a lighter center and a brass edge along the front.
    for j in range(6):
        z = .106 * j - .266
        tile('Walnut grain', 0, .864, z, 1.89, .001, .005, maple)
    stack('Writing pad', 0, .187, [(.865, .523, .171), (.879, .52, .167)],
          [brass], corners=.044, top=navy)
    for j in range(4):
        for k in range(10):
            if j == 3 and k in range(3, 8):
                continue
            tile('Key', -.448+k*.068+.006*j, .879, .081+j*.065,
                 .056, .014, .048, glow if (j, k) in ((0, 0), (2, 9)) else ivory)
    tile('Space', -.089, .879, .276, .328, .014, .048, gold)
    tile('Touch surface', .371, .879, .182, .228, .01, .20, slate)
    tile('Touch edge', .371, .889, .254, .156, .004, .009, glow)


def display():
    stack('Projector', 0, -.201, [(.865, .478, .12), (.917, .492, .122),
          (.943, .469, .108), (.951, .44, .087)], [navy, brass, glow], corners=.069, top=slate)

    def panel(name, left, bottom, width, height, depth, color, strips=1):
        points, faces = [], []
        for i in range(strips+1):
            x = left + width*i/strips
            for y in (bottom, bottom+height):
                points.append((x, y, -.209 + .325*x*x - .212*(y-1.17) + depth))
            j = i*2
            if i:
                faces.append((j-2, j, j+1, j-1))
        piece(name, points, faces, [color]*strips)

    # The nested panes follow the same curve, with brighter etching on the outer layer.
    panel('Glass', -.607, 1.021, 1.214, .629, 0, ink, 20)
    panel('Bezel', -.604, 1.592, 1.208, .056, .003, edge, 20)
    for y in (1.021, 1.64):
        panel('Edge', -.609, y, 1.218, .01, .006, glow, 20)
    for x in (-.61, .6):
        panel('Edge', x, 1.021, .01, .629, .006, glow)
    for i in range(3):
        panel('Indicator', -.564+.057*i, 1.604, .031, .024, .009, [cream, glow, pale][i])
    panel('Status', .307, 1.61, .222, .011, .009, pale, 4)
    panel('Gutter', -.46, 1.064, .006, .486, .008, edge)
    for i, (indent, width) in enumerate([(0, .29), (1, .129), (2, .217), (1, .24),
                                          (1, .152), (2, .107), (0, .083)]):
        y = 1.51 - i*.066
        x = -.416 + indent*.058
        panel('Number', -.547, y, .039, .018, .008, edge)
        panel('Statement', x, y, width, .023, .011, glow if i%3 else pale, 5)
        if i < 6:
            panel('Value', x+width+.034, y, .116+i*.017, .023, .011, cream if i%3 == 0 else edge, 4)
    # Miniature three-axis wireframe glyph.
    for i in range(3):
        x = .374 + i*.043
        panel('Keyline', x, 1.17+i*.025, .034, .163, .013, [edge, glow, pale][i])
    for i in range(3):
        panel('Meter', .34, 1.093+.032*i, .186-i*.022, .008, .012, edge, 4)


def accessories():
    for i, color in enumerate((teal, coral, navy)):
        y = .865+i*.081
        angle = (-.14, .081, -.063)[i]
        for level, thick, width, depth, material in [
                (0, .014, .361, .235, color), (.014, .052, .346, .22, ivory),
                (.066, .015, .361, .235, color)]:
            tile('Journal', -.819, y+level, .182, width, thick, depth, material, angle)
        tile('Spine', -.819+.087*sin(angle), y+.013, .182-.087*cos(angle),
             .357, .057, .06, color, angle)
    tile('Embossing', -.819, 1.108, .182, .106, .004, .106, gold, tau/8)
    tile('Stamp', -.819, 1.112, .182, .061, .002, .061, teal, tau/8)
    x, z = -.873, -.174
    urn('Lamp base', x, z, [(.865, .132), (.894, .143), (.917, .122), (.935, .104),
        (.954, .101), (.982, .083)], [navy, gold, brass, warm, navy], top=gold)
    urn('Floating lantern', x, z, [(1.085, .034), (1.13, .081), (1.159, .114),
        (1.202, .137), (1.254, .147), (1.303, .14), (1.353, .115), (1.382, .071),
        (1.397, .04)], [gold, brass, warm, cream, cream, warm, brass, gold])
    urn('Equator', x, z, [(1.24, .158), (1.259, .158)], [gold], 20)
    urn('Finial', x, z, [(1.394, .034), (1.468, .005)], [gold], 8)
    # Radial pairs of fleshy leaves with creased midribs.
    x, z = .882, -.121
    urn('Planter', x, z, [(.865, .101), (.907, .128), (1.011, .161),
        (1.036, .166), (1.063, .16)], [brass, ivory, teal, gold], 12, walnut)
    for row, count in enumerate((9, 7, 5)):
        for i in range(count):
            a = tau*i/count + row*.39
            r, h = .19-.057*row, .139+.063*row
            def leaf(radius, height, delta):
                return (x+radius*cos(a)-delta*sin(a), 1.049+height, z+radius*sin(a)+delta*cos(a))
            points = [leaf(.023, 0, 0), leaf(.68*r, h*.57, .049), leaf(.68*r, h*.57, -.049),
                      leaf(.46*r, h*.64, 0), leaf(.84*r, h*.43, 0), leaf(r, h, 0)]
            color = [(.026, .399, .169, 0), (.15, .708, .219, 0), (.62, .91, .15, 0)][row]
            piece('Leaf', points, [(0, 1, 3), (0, 3, 2), (0, 4, 1), (0, 2, 4),
                  (5, 3, 1), (5, 2, 3), (5, 1, 4), (5, 4, 2)], [color]*8)
    urn('Control dial', .788, .207, [(.865, .122), (.893, .133), (.914, .13),
        (.94, .109), (.955, .091), (.976, .085)], [brass, glow, navy, gold, slate], 12)
    tile('Index', .788, .976, .19, .017, .005, .075, pale)


def export(path):
    data = bytearray()
    record = Struct('<10f')
    for mesh, colors in surfaces:
        mesh.calc_loop_triangles()
        for tri in mesh.loop_triangles:
            if tri.area < 1e-10:
                raise ValueError(mesh.name)
            for i in tri.loops:
                p = mesh.vertices[mesh.loops[i].vertex_index].co
                n = mesh.corner_normals[i].vector
                if not .999 < hypot(*n) < 1.001 or not all(map(isfinite, p)):
                    raise ValueError(mesh.name)
                data.extend(record.pack(p.x, p.z, -p.y, n.x, n.z, -n.y, *colors[tri.polygon_index]))
    with path.open('wb') as file:
        with gzip.GzipFile(filename='', mode='wb', fileobj=file, compresslevel=9, mtime=0) as out:
            out.write(data)
    print(f'{len(data)//120} triangles, {path.stat().st_size} compressed bytes')


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    desk()
    display()
    accessories()
    export(Path(sys.argv[sys.argv.index('--') + 1]))
