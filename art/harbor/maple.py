"""Autumn lantern maple. Tags: tree:maple, tree, maple, foliage, autumn, lantern.

From a clean checkout with Blender 5.3:
blender -b --factory-startup --python-exit-code 1 -P art/harbor/maple.py -- --pack assets/maple.bin.gz
The local drawing axes are X across, Y up and Z toward the viewer.
"""
import gzip
from math import cos, exp, hypot, isfinite, radians, sin, sqrt, tau
from pathlib import Path
from random import Random
from struct import Struct
import sys

import bpy
from mathutils import Vector


if '--pack' in sys.argv:
    bpy.ops.wm.read_factory_settings(use_empty=True)
elif len(bpy.context.scene.objects):
    raise RuntimeError('Use an empty scene for this model')


rng = Random(317)
pick = rng.uniform
up = Vector((0, 1, 0))
parts = []
clusters = []


def radial(angle):
    return Vector((cos(angle), 0, sin(angle)))


def tint(color, strength):
    return tuple(min(1., channel * strength) for channel in color)


def surface(name, positions, faces, colors, metal=0., glow=0., smooth=False):
    """Use identical per-vertex diffuse colors for the Blender and WebGPU models."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x, -z, y) for x, y, z in positions], [], faces)
    if mesh.validate():
        raise ValueError(name)
    if smooth:
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=radians(58))
    attr = mesh.color_attributes.new('Autumn', 'FLOAT_COLOR', 'POINT')
    for target, color in zip(attr.data, colors, strict=True):
        target.color = (*color, 1.)
    mesh.update()
    material = bpy.data.materials.get(name)
    if material is None:
        material = bpy.data.materials.new(name)
        tree = material.node_tree
        shader = tree.nodes.get('Principled BSDF').inputs
        shader['Metallic'].default_value = metal
        shader['Roughness'].default_value = .31 if metal else .68
        color = tree.nodes.new('ShaderNodeVertexColor')
        color.layer_name = 'Autumn'
        tree.links.new(color.outputs['Color'], shader['Base Color'])
        if glow:
            shader['Emission Color'].default_value = (*colors[0], 1.)
            shader['Emission Strength'].default_value = glow
    mesh.materials.append(material)
    bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))
    parts.append((mesh, colors, glow))


def sweep(name, points, radii, sides, color, metal=0., glow=0., rough=False):
    """Carry a fluted cross section along a changing tangent without sudden twists."""
    verts, colors, faces = [], [], []
    u = Vector((1, 0, 0))
    ribs = [pick(.86, 1.14) if rough else 1. for _ in range(sides)]
    for i, (p, r) in enumerate(zip(points, radii, strict=True)):
        axis = (points[min(i+1, len(points)-1)] - points[max(i-1, 0)]).normalized()
        if i == 0 and p.y < .01:
            axis = up
        v = axis.cross(u).normalized()
        u = v.cross(axis).normalized()
        for j in range(sides):
            angle = j*tau/sides + (.135*i if rough else 0)
            vertex = p + (u*cos(angle) + v*sin(angle)) * (r*ribs[j])
            vertex.y = max(0, vertex.y)
            verts.append(vertex)
            if rough:
                # Bark is darkest where branches emerge, and warm on exposed ridges.
                shade = (.64 + .36*min(1, i/2)) * (1 + 3*(ribs[j]-1))
                colors.append(tint(color, shade * pick(.86, 1.06)))
            else:
                colors.append(color)
            if i:
                a, b = (i-1)*sides + j, (i-1)*sides + (j+1)%sides
                faces.append((a, b, b+sides, a+sides))
    faces.extend((tuple(reversed(range(sides))), tuple(range(len(verts)-sides, len(verts)))))
    surface(name, verts, faces, colors, metal, glow, rough)
    return verts


def limb(path, radii, sides):
    return sweep('Russet bark', list(map(Vector, path)), radii, sides, (.127, .041, .027), rough=True)


def lantern(top, drop):
    # A brass crown, six-sided amber glass, protective lower rim and hanging bead.
    def turned(name, profile, color, sides, metal=0., glow=0.):
        sweep(name, [top-up*h for h, _ in profile], [r for _, r in profile], sides, color, metal, glow)
    gold = (.93, .43, .073)
    turned('Cord', [(0, .008), (drop, .006)], (.095, .025, .014), 4)
    top -= up*drop
    turned('Crown', [(0,.019), (.033,.078), (.046,.083)], gold, 6, .66)
    turned('Amber light', [(.044,.051), (.092,.068), (.169,.045)], (1.,.545,.085), 6, glow=2.15)
    turned('Shoe', [(.164,.054), (.184,.058), (.200,.014)], gold, 6, .66)
    turned('Pendant', [(.193,.008), (.229,.022), (.276,.003)], (1.,.245,.02), 5, glow=1.35)


def branches():
    # An asymmetric, wind-bent leader and a low fork. The trunk flares into roots.
    leader = [
        (0,0,0), (.044,.15,.012), (.048,.38,.037), (-.054,.71,.04),
        (-.135,.97,.016), (-.086,1.19,-.015), (.132,1.53,-.068),
        (.175,1.71,-.137), (.163,1.94,-.20), (.021,2.27,-.17),
        (-.029,2.57,-.082), (.124,2.92,.081), (.23,3.28,.125)
    ]
    trunk = limb(leader, [.262,.218,.173,.153,.156,.134,.112,.097,.089,.075,.059,.038,.014], 11)
    # Raised seams follow the twisting cross sections, with a glint on the ridges.
    for j in (0, 2, 4, 6, 8, 10):
        count = 7 + j%3
        path = [trunk[i*11+j] for i in range(count)]
        path[0] = path[0].lerp(path[1], .23)
        tone = (.20,.068,.034) if j%4 else (.058,.018,.019)
        sweep('Bark seam', path, [.004,.024,.020,.012,.016,.009,.008,.005,.003][:count], 5, tone)
    for j in range(7):
        a = j*tau/7 + pick(-.16,.16)
        d = pick(.39, .585)
        limb([radial(a+.25)*.088 + up*.42, radial(a)*.146 + up*.22,
              radial(a-.18)*.248 + up*.09, radial(a+.02)*d + up*.016],
             [.057, .080, .061, .013], 6)

    # Root on leader, azimuth, reach and crown height. Each arm fans out into
    # several smaller sprays. Preserve space between the lowest and highest tiers.
    arms = [
        (4, 168, 1.12, 2.03), (5, -59, 1.03, 2.12), (6, 24, 1.24, 2.25),
        (5, 91, 1.08, 2.31), (7,-145,1.14, 2.53), (7, -11, 1.18, 2.68),
        (8, 130, 1.01, 2.81), (8,-88, 1.14, 2.93), (9, 54, .90, 2.95),
        (9, 190, .88, 3.08), (10,-29,.72, 3.26), (10, 96,.47, 3.32),
        (11,-137,.39, 3.46), (11, 19,.28, 3.57)
    ]
    for i, (fork, angle, reach, height) in enumerate(arms):
        azimuth = radians(angle)
        out, tangent = radial(azimuth), radial(azimuth+tau/4)
        start = Vector(leader[fork])
        end = out*reach + up*height
        bend = tangent*pick(-.23,.23)
        elbow = start.lerp(end,.53) + bend + up*pick(-.12,.15)
        tip = end - up*.14
        joints = [start, start.lerp(elbow,.53)-up*.04-out*.07, elbow,
                  elbow.lerp(tip,.56)-up*.07-bend*.42, tip]
        width = .102-.0046*i
        limb(joints, [width, width*.83, width*.64, width*.4, .014], 7)
        if i in (0,1,2,3,4,5):
            drop = (.36, .49, .45, .62, .41, .56)[i]
            lantern(joints[3].lerp(tip, .18 if i==5 else .66), drop)
        for j in range(4):
            offset = tangent*((j-1.5)*.248+pick(-.054,.054))
            offset += out*((-.087, .145, -.193, .034)[j] + pick(-.052,.052))
            offset += up*((-.071, -.016, .11, .039)[j] + pick(-.064,.064))
            center = end+offset
            origin = joints[2 if j == 2 else 3]
            limb([origin, origin.lerp(center, .6) + out*.04 + up*pick(-.07,.08), center],
                 [.025, .016, .006], 4)
            season = .38 + .24*cos(azimuth*2.3+i) + pick(-.2,.2)
            clusters.append((center, pick(.314,.421), season))
    # Two sprays tuck under the top shelf, where side branches turn upward.
    for pos, base in [((-.43,2.79,.56),9), ((.32,2.51,-.54),8)]:
        end = Vector(pos)
        limb([leader[base], end*.72+up*.68, end], [.033,.018,.006], 4)
        clusters.append((end, .28, .60))


def canopy():
    # Five lobes with a sharply folded central vein. Each pair of adjacent
    # lobes shares an inset notch. The petiole points back toward the twig.
    outline = [(0,-.71), (.87,-.38), (.51,-.16), (1,.48), (.32,.31),
               (0,1.19), (-.32,.31), (-1,.48), (-.51,-.16), (-.87,-.38)]
    # Linear RGB from deep carmine through vermilion to backlit amber.
    autumn = [(.35,.008,.018),(.68,.014,.013),(.91,.039,.013),
              (1.,.109,.009),(1.,.24,.012),(1.,.489,.035),(1.,.708,.119)]
    verts, faces, colors = [], [], []
    for center, radius, season in clusters:
        # Bake canopy occlusion from neighbouring masses and underside depth.
        shade = sum(exp(-3.8*(center-other).length_squared)
                    for other, *_ in clusters if other.y > center.y+.07)
        shelter = max(.46, 1 / (1 + .22*shade))
        phase = pick(0, tau)
        for j in range(19):
            angle = phase + j*2.399963
            length = sqrt((j+1)/19)
            direction = radial(angle)
            pos = (center + direction*radius*length
                   + up*(pick(.012,.168) - .24*length**3))
            # Outside leaves droop and twist, while the top catches the sky.
            pitch = .15 - .95*length**3 + pick(-.53,.46)
            direction = radial(angle + pick(-.64,.64))
            across = direction.cross(up)
            along = direction*cos(pitch) + up*sin(pitch)
            normal = across.cross(along).normalized()
            roll = pick(-.83,.83)
            across = across*cos(roll) + normal*sin(roll)
            normal = across.cross(along).normalized()
            size = pick(.121,.189)
            hue = season + pick(-.23,.21) + (.13 if length < .5 else 0)
            color = autumn[min(len(autumn)-1, max(0, int(hue*len(autumn))))]
            light = shelter * pick(.83,1.11) * (1.04-.26*length**2)
            k = len(verts)
            verts.append(pos)
            colors.append(tint(color, .78*light))
            for n, (u, v) in enumerate(outline):
                fold = abs(u)*.25 + v*v*.12
                verts.append(pos + (across*u + along*v - normal*fold)*size)
                colors.append(tint(color, light*(1 + .24*v + .16*abs(u))))
                faces.append((k, k+1+n, k+1+(n+1)%len(outline)))
    surface('Autumn foliage', verts, faces, colors)


def pack(path):
    data = bytearray()
    record = Struct('<10f')
    for mesh, colors, glow in parts:
        mesh.calc_loop_triangles()
        for triangle in mesh.loop_triangles:
            if triangle.area < 1e-10:
                raise ValueError(mesh.name)
            for index in triangle.loops:
                corner = mesh.loops[index].vertex_index
                p = mesh.vertices[corner].co
                n = mesh.corner_normals[index].vector
                if not all(map(isfinite, p)) or not .999 < hypot(*n) < 1.001:
                    raise ValueError(mesh.name)
                data.extend(record.pack(p.x, p.z, -p.y, n.x, n.z, -n.y, *colors[corner], glow))
    with path.open('wb') as output:
        with gzip.GzipFile(filename='', mode='wb', fileobj=output, compresslevel=9, mtime=0) as archive:
            archive.write(data)
    print(f'{len(data)//120} triangles, {path.stat().st_size} compressed bytes')


branches()
canopy()
if '--pack' in sys.argv:
    pack(Path(sys.argv[sys.argv.index('--pack') + 1]))
