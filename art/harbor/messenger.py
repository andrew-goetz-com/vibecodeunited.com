"""Brass courier owl, an original static model. Tags: robot:owl, robot, owl.

From the repository root in a fresh Blender 5.3 session:
blender -b --factory-startup --python-exit-code 1 -P art/harbor/messenger.py -- --pack assets/messenger.bin.gz

Profile coordinates use X for width, Y for height and Z toward the viewer.
The wing tips beyond |x| = .40 are clear of the central hull for flexion.
"""
import gzip
from math import cos, hypot, isfinite, radians, sin, tau
from pathlib import Path
from struct import Struct
import sys

import bpy


# Use an empty isolated scene or Blender's factory startup.
if '--pack' in sys.argv:
    bpy.ops.wm.read_factory_settings(use_empty=True)
elif len(bpy.context.scene.objects):
    raise RuntimeError('Build the owl in an empty scene')


# Each surface uses the same linear color in the editable scene and packed mesh.
materials = []
colors = []
parts = []


def finish(name, color, metal=0, roughness=.32, glow=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    shader = mat.node_tree.nodes.get('Principled BSDF').inputs
    shader['Base Color'].default_value = mat.diffuse_color
    shader['Roughness'].default_value = roughness
    shader['Metallic'].default_value = metal
    shader['Emission Color'].default_value = mat.diffuse_color
    shader['Emission Strength'].default_value = glow
    materials.append(mat)
    colors.append((*color, glow))
    return len(materials) - 1


ivory = finish('Porcelain', (.96, .88, .71), .11, .24)
pearl = finish('Champagne', (.93, .61, .29), .57)
gold = finish('Polished gold', (1., .49, .075), .75, .24)
copper = finish('Antique brass', (.45, .14, .035), .75)
rose = finish('Coral lacquer', (.91, .105, .051), .27)
navy = finish('Blued steel', (.012, .038, .071), .43)
glass = finish('Midnight glass', (.002, .009, .026), .18, .14)
teal = finish('Peacock enamel', (.007, .185, .205), .35, .23)
light = finish('Cyan phosphor', (.017, .945, .868), glow=1.75)
amber = finish('Amber quartz', (1., .39, .034), glow=1.75)
glint = finish('Pinlight', (.78, 1., .98), glow=1.75)


def loft(name, axis, rows, paint, count=12, side=1, caps=None, power=1.):
    """Sweep the outline through a series of elliptical hoops, then close both ends."""
    vertices, faces, swatches = [], [], []
    for x, y, z, a, b in rows:
        for j in range(count):
            angle = j*tau/count
            u, v = cos(angle), sin(angle)
            u = a * (1 if u > 0 else -1) * abs(u)**power
            v = b * (1 if v > 0 else -1) * abs(v)**power
            if axis == 'x':
                p = (x, y + u, z + v)
            elif axis == 'y':
                p = (x + u, y, z - v)
            else:
                p = (x + u, y + v, z)
            vertices.append((side*p[0], -p[2], p[1]))
    for i in range(len(rows) - 1):
        for j in range(count):
            a, b = i*count+j, i*count+(j+1)%count
            faces.append((a, b, b+count, a+count))
            swatches.append(paint(i, j) if callable(paint) else paint[i])
    faces.extend((tuple(reversed(range(count))), tuple(range(len(vertices)-count, len(vertices)))))
    swatches.extend(caps or (swatches[0], swatches[-1]))
    if side < 0:
        faces = [face[::-1] for face in faces]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    if mesh.validate():
        raise ValueError(name)
    palette = sorted(set(swatches))
    for index in palette:
        mesh.materials.append(materials[index])
    for face, color in zip(mesh.polygons, swatches):
        face.material_index = palette.index(color)
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=radians(44))
    mesh.polygons[-1].use_smooth = mesh.polygons[-2].use_smooth = False
    mesh.update()
    bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))
    parts.append((mesh, swatches))


def lens(name, side, x, y, shape, paint, count=16, aspect=1, cap=None):
    loft(name, 'z', [(x, y, z, r, r*aspect) for z, r in shape], paint,
         count, side, (paint[0], cap if cap is not None else paint[-1]))


def wire(name, side, points, color, width=.006):
    loft(name, 'x', [(*p, width, width) for p in points], [color]*(len(points)-1), 6, side)


def head():
    # The armor wraps the back of the glass and folds over its rim.
    loft('Porcelain hood', 'z', [
        (0, .184, -.231, .127, .088), (0, .186, -.210, .202, .152),
        (0, .182, -.186, .256, .189), (0, .180, -.168, .271, .203),
        (0, .177, -.152, .277, .207), (0, .177, -.094, .309, .228),
        (0, .176, -.075, .315, .235), (0, .176, -.052, .317, .236),
        (0, .176, .039, .321, .233), (0, .175, .110, .305, .215),
        (0, .174, .151, .288, .200), (0, .173, .163, .277, .189),
        (0, .173, .160, .263, .174)
    ], [navy, teal, gold, navy, ivory, pearl, gold, ivory, ivory, ivory, gold, navy],
        36, power=.83)
    loft('Visor', 'z', [
        (0, .171, .139, .269, .172), (0, .171, .178, .273, .178),
        (0, .171, .202, .258, .164), (0, .171, .214, .228, .146),
        (0, .171, .221, .168, .103), (0, .171, .223, .060, .039)
    ], [navy, glass, glass, glass, glass], 36, power=.80)
    # Recessed cooling grille and three status lamps on the rear housing.
    lens('Back bezel', 1, 0, .182, [(-.246,.143),(-.241,.158),(-.223,.174),(-.205,.183)],
         [gold, navy, copper], 24, .68)
    loft('Grille', 'z', [(0, .182, -.253, .130, .082), (0, .182, -.24, .135, .088)],
         [navy], 24, caps=(glass, navy))
    for i in range(-2, 3):
        r = .115-.009*i*i
        wire('Cooling louvre', 1, [(-r, .182+i*.026, -.254), (0, .182+i*.026, -.269),
             (r, .182+i*.026, -.254)], teal if i%2 else copper, .008)
    for i in range(-1, 2):
        lens('Status', 1, i*.04, .183, [(-.279,.01), (-.264,.012)],
             [light if i == 0 else amber], 8)
    for side in (-1, 1):
        # A bronze recess around each glass lens keeps the eyes legible at a distance.
        lens('Orbital rim', side, .123, .181, [
            (.173, .103), (.224, .108), (.231, .103), (.237, .096),
            (.238, .089), (.247, .079), (.252, .073)
        ], [navy, copper, gold, pearl, teal, glass], 32, 1.03, glass)
        lens('Optic', side, .119, .184, [
            (.251, .073), (.258, .069), (.265, .055), (.268, .044),
            (.270, .037), (.274, .028)
        ], [teal, light, light, teal, glass], 28, 1.08, glass)
        lens('Catchlight', side, .102, .207, [(.269, .015), (.278, .012)], [glint], 10)
        lens('Glimmer', side, .14, .175, [(.272, .007), (.277, .006)], [glint], 8)
        # Raised feather eyebrows terminate in two backward swept receiver vanes.
        loft('Brow', 'x', [
            (.009, .301, .217, .007, .008), (.053, .330, .212, .016, .018),
            (.109, .346, .190, .021, .018), (.179, .350, .157, .023, .025),
            (.242, .365, .129, .017, .021), (.288, .414, .086, .004, .005)
        ], lambda i,j: gold if j in (1, 2) or i == 4 else ivory, 8, side)
        wire('Crest ridge', side, [(.057,.329,.233), (.113,.346,.212),
             (.177,.350,.183), (.236,.364,.151)], copper, .004)
        loft('Receiver', 'y', [
            (.208, .296, .054, .067, .076), (.237, .359, .028, .065, .074),
            (.264, .429, -.025, .047, .052), (.296, .486, -.085, .026, .022),
            (.310, .526, -.124, .003, .004)
        ], lambda i,j: gold if i == 3 or j in (5, 9) else rose if j in (6, 7) else ivory, 10, side)
        loft('Temple cuff', 'x', [
            (.286, .157, -.01, .088, .101), (.326, .157, -.01, .097, .097),
            (.342, .157, -.01, .085, .085), (.349, .157, -.01, .062, .062),
            (.356, .157, -.01, .048, .048), (.358, .157, -.01, .024, .024)
        ], [navy, gold, navy, light, teal], 14, side, (navy, gold))
        wire('Coral cheeks', side, [(.109, .053, .218), (.170, .058, .213),
                                    (.217, .078, .199)], rose, .010)
        for i in range(3):
            lens('Perforation', side, .147+.021*i, .058+.006*i, [(.205-.003*i,.004),
                 (.226-.003*i,.004)], [pearl], 6)
        # Gilt vents follow the curve of the temple.
        for i in range(3):
            y = .266 + .021*i
            shift = .017*i
            wire('Temple vent', side, [(.261-shift,y,.119), (.283-shift,y,.095),
                 (.294-shift,y,.066), (.295-shift,y,.022)], navy, .006)
    # A tiny amber brass bill projects beyond the faceplate.
    loft('Bill', 'y', [
        (0, .029, .280, .004, .004), (0, .093, .269, .045, .048),
        (0, .123, .251, .036, .031), (0, .125, .238, .027, .019)
    ], [gold, amber, copper], 6)
    lens('Crown', 1, 0, .337, [(.159, .038), (.215, .036), (.222, .026),
         (.228, .018)], [gold, navy, light], 4, 1.51, light)


def body():
    loft('Hull', 'y', [
        (0, -.407, -.015, .064, .066), (0, -.361, -.013, .128, .119),
        (0, -.303, -.01, .17, .147), (0, -.254, -.01, .186, .163),
        (0, -.183, -.01, .198, .18), (0, -.137, -.01, .193, .179),
        (0, -.110, -.01, .183, .167), (0, -.078, -.01, .148, .134),
        (0, -.026, -.01, .134, .127)
    ], [copper, navy, teal, ivory, ivory, gold, navy, navy], 20)
    loft('Gorget', 'y', [
        (0, -.12, .012, .186, .178), (0, -.094, .012, .205, .190),
        (0, -.075, .012, .208, .192), (0, -.035, .012, .193, .18),
        (0, -.023, .012, .171, .17)
    ], [gold, rose, rose, gold], 22)
    lens('Compass rose', 1, 0, -.19, [(.131, .088), (.184, .084), (.194, .073),
         (.197, .065), (.202, .056)], [navy, gold, pearl, navy], 16, 1., teal)
    lens('North star', 1, 0, -.19, [(.202, .053), (.214, .04), (.218, .024)],
         [gold, amber], 4, 1.17, glint)
    for side in (-1, 1):
        for i in range(3):
            x = .048 + .032*i
            z = .203 - .008*i - .003*i*i
            lens('Scarf pin', side, x, -.063, [(z-.014, .01), (z,.009)],
                 [gold], 8, 1.6, amber if i == 0 else gold)
        for k in range(3):
            shift = k*.038
            wire('Breast filigree', side, [(.005, -.257-shift, .152-k*.013),
                 (.057, -.246-shift, .149-k*.014), (.108, -.210-shift, .14-k*.018),
                 (.153, -.177-shift, .108-k*.016), (.180, -.151-shift, .047-k*.015)],
                 (gold, pearl, gold)[k], .009)
        for k in range(2):
            wire('Rear leaf', side, [(.004, -.302+k*.078, -.16-k*.032),
                 (.054, -.275+k*.078, -.162-k*.013), (.106, -.217+k*.058, -.16+k*.005),
                 (.138, -.165+k*.044, -.141+k*.01)], gold if k else pearl, .013)
        loft('Talon', 'y', [
            (.112, -.448, .092, .011, .022), (.113, -.430, .064, .039, .067),
            (.106, -.394, .033, .048, .079), (.093, -.372, .013, .042, .076),
            (.074, -.33, -.001, .046, .052)
        ], [gold, copper, gold, navy], 10, side)
        for i in (-1,1):
            x = .108 + .022*i
            loft('Claw', 'y', [(x, -.454, .13, .003, .004), (x, -.435, .126, .015, .028),
                 (x, -.409, .096, .021, .027), (x, -.403, .08, .012, .019)],
                 [gold, pearl, gold], 7, side)
    loft('Suspension jet', 'y', [
        (0, -.451, -.037, .06, .057), (0, -.437, -.037, .086, .082),
        (0, -.419, -.037, .09, .087), (0, -.409, -.037, .089, .088),
        (0, -.395, -.037, .098, .098), (0, -.371, -.037, .099, .10)
    ], [light, gold, navy, teal, navy], 14, caps=(glint, navy))
    loft('Exhaust', 'y', [(0, -.518, -.037, .005, .005), (0, -.47, -.037, .031, .03),
                          (0, -.448, -.037, .042, .042)], [teal, light], 8)


def wing(side):
    loft('Axle', 'x', [(.151, -.136, -.02, .066, .065), (.216, -.126, -.02, .082, .079),
         (.237, -.113, -.02, .07, .068), (.266, -.104, -.02, .073, .063),
         (.311, -.100, -.02, .061, .052)], [copper, gold, navy, teal], 12, side)
    # Four staggered, individually hinged airfoils. The rib is visible from above.
    for i, (tip, height) in enumerate([(.720, .209), (.694, .037), (.638, -.151), (.563, -.311)]):
        root = -.035 - i*.038
        z = -.042 + i*.015
        def section(t, h, w):
            curve = sin(t*tau/2)
            return (.329+(tip-.329)*t, root+(height-root)*t-(.047-i*.009)*curve, z-.062*t+.04*curve, h, w)
        rows = [section(.0, .033, .022), section(.23, .056, .032), section(.45, .062, .038),
                section(.65, .050, .032), section(.83, .029, .023), section(1., .003, .003)]
        def color(band, panel):
            if band == 4 or panel in (0, 4, 9):
                return gold
            if band == 0 or panel in (5, 6):
                return navy
            return (ivory, teal, ivory, rose)[i]
        loft('Quill', 'x', rows, color, 10, side)
        wire('Quill inlay', side, [(x, y+.008, z+w) for x, y, z, h, w in rows[1:-1]],
             light if i in (1, 3) else gold, .006)
        wire('Quill spar', side, [(x, y+.008, z-w) for x, y, z, h, w in rows[1:-1]],
             gold if i in (1, 3) else teal, .007)
    lens('Turbine', side, .323, -.112, [
        (-.161,.058), (-.143,.085), (-.126,.099), (-.097,.104), (-.071,.119),
        (.005,.123), (.031,.118), (.054,.109), (.063,.102), (.071,.083),
        (.058,.076), (.053,.061), (.049,.052)
    ], [teal, gold, navy, copper, ivory, gold, navy, gold, pearl, light, teal, glass], 22, 1, glass)
    lens('Reactor', side, .323, -.112, [(-.193, .029), (-.185,.051), (-.175,.067),
         (-.159,.061)], [light, navy, gold], 16, 1, light)
    for k in range(8):
        theta = k*tau/8
        blade = [(.323 + r*cos(theta+a), -.112 + r*sin(theta+a), z, w, w)
                 for z,r,a,w in [(.05,.023,0,.006),(.055,.036,.21,.010),
                                 (.06,.048,.36,.008),(.065,.063,.48,.003)]]
        loft('Fan vane', 'z', blade, [gold, copper, pearl], 5, side)
        lens('Hub nut', side, .323+.095*cos(theta), -.112+.095*sin(theta),
             [(.06,.005), (.07,.005)], [navy], 6)
    lens('Hub', side, .323, -.112, [(.048, .031), (.066, .029), (.077,.019)],
         [gold, amber], 10, 1, amber)


def pack(path):
    data = bytearray()
    vertex = Struct('<10f')
    for mesh, swatches in parts:
        mesh.calc_loop_triangles()
        for triangle in mesh.loop_triangles:
            if triangle.area < 1e-10:
                raise ValueError(mesh.name)
            for corner in triangle.loops:
                p = mesh.vertices[mesh.loops[corner].vertex_index].co
                n = mesh.corner_normals[corner].vector
                if not all(map(isfinite, p)) or not .999 < hypot(*n) < 1.001:
                    raise ValueError(mesh.name)
                data.extend(vertex.pack(p.x, p.z, -p.y, n.x, n.z, -n.y, *colors[swatches[triangle.polygon_index]]))
    with path.open('wb') as output:
        with gzip.GzipFile(filename='', mode='wb', fileobj=output, compresslevel=9, mtime=0) as archive:
            archive.write(data)
    print(f'{len(data)//120} triangles, {path.stat().st_size} compressed bytes')


head()
body()
wing(-1)
wing(1)
if '--pack' in sys.argv:
    pack(Path(sys.argv[sys.argv.index('--pack') + 1]))
