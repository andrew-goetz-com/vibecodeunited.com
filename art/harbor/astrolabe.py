"""VCU owner's procedural harbor gate. Run only in a clean background Blender process."""

from math import sin, cos, pi
from pathlib import Path
import bpy
import bmesh

if not bpy.app.background:
    raise RuntimeError("Use background Blender")
bpy.ops.wm.read_factory_settings(use_empty=True)
palette = {
    "dark": ("petrol", (0.009264, 0.030074, 0.046964), 0.81),
    "bronze": ("bronze", (0.354692, 0.11928, 0.030074), 0.76),
    "gold": ("gilt", (0.911408, 0.462361, 0.11928), 0.72),
    "ivory": ("enamel", (0.868899, 0.729347, 0.477), 0.24),
    "mint": ("tidelight", (0.00854, 0.911408, 0.890006), 0),
    "ember": ("sunlight", (1, 0.491905, 0.063724), 0),
}
materials = {}
for key, (label, color, metal) in palette.items():
    m = bpy.data.materials.new(label)
    m.use_nodes = True
    bs = m.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*color, 1)
    bs.inputs["Metallic"].default_value = metal
    materials[key] = m


def polar(r, a):
    return (r * cos(a * pi / 180), r * sin(a * pi / 180))


def revolve(profile, segs=96):
    points = profile[:-1]
    n = len(points)
    vertices = [(*polar(r, i * 360 / segs), z) for i in range(segs) for r, z in points]
    faces = []
    for i in range(segs):
        a, b = i * n, (i + 1) % segs * n
        for j in range(n):
            k = (j + 1) % n
            faces.append((a + j, b + j, b + k, a + k))
    return vertices, faces


def rail(a, b, d):
    return revolve([(a, -d), (b, -d), (b, d), (a, d), (a, -d)])


def extrude(points, lo, hi):
    n = len(points)
    vertices = [(x, y, z) for z in (lo, hi) for x, y in points]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    faces.extend((i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n))
    return vertices, faces


def arc(r, a, b, n):
    return [polar(r, a + (b - a) * i / n) for i in range(n + 1)]


def strip(r, R, a, b, n, h, t):
    return extrude(arc(r, b, a, n) + arc(R, a, b, n), h, t)


def box(l, w, h, at):
    x, y, z = at
    return extrude(
        [
            (x + i * l / 2, y + j * w / 2)
            for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))
        ],
        z - h / 2,
        z + h / 2,
    )


def cyl(r, h, segs, at):
    x, y, z = at
    return extrude(
        [(x + dx, y + dy) for dx, dy in arc(r, 0, 360, segs)[:-1]], z - h / 2, z + h / 2
    )


def part(label, shape, finish, count=1, bevel=0):
    mesh = bpy.data.meshes.new(label)
    vertices, faces = shape
    mesh.from_pydata(vertices, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    if bevel:
        top = max(v.co.z for v in bm.verts)
        rim = [e for e in bm.edges if all(abs(v.co.z - top) < 1e-6 for v in e.verts)]
        bmesh.ops.bevel(
            bm, geom=rim, offset=bevel, segments=1, affect="EDGES", clamp_overlap=True
        )
    if not all(e.is_manifold and e.is_contiguous for e in bm.edges):
        raise ValueError("Open geometry in " + label)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(materials[finish])
    for i in range(count):
        obj = bpy.data.objects.new(label, mesh)
        obj.rotation_euler.z = i * 2 * pi / count
        bpy.context.scene.collection.objects.link(obj)


# VCU Shipyard, one unit from center to compass tip. XY plane, +Z faces visitors.
# Cross-section through the oxidized hull. Close the profile to leave the aperture open.
part(
    "spine",
    revolve(
        [
            (0.749, -0.047),
            (0.770, -0.068),
            (0.836, -0.068),
            (0.878, -0.029),
            (0.878, 0.029),
            (0.836, 0.068),
            (0.770, 0.068),
            (0.749, 0.047),
            (0.749, -0.047),
        ],
        segs=96,
    ),
    "dark",
    1,
    0,
)
part("bore", rail(0.727, 0.738, 0.036), "mint", 1, 0)
part("lip", rail(0.738, 0.749, 0.051), "gold", 1, 0)
part("bezel", rail(0.769, 0.778, 0.072), "bronze", 1, 0)
part("rim", rail(0.833, 0.841, 0.069), "gold", 1, 0)
part("rimlight", rail(0.841, 0.849, 0.064), "ember", 1, 0)
# A double row of alternating ivory and copper inlays. The tiny gap at each end
# of a sector reveals the mechanism below.
part("scale", strip(0.780, 0.829, 1.95, 13.05, 3, 0.068, 0.082), "bronze", 24, 0.003)
part("scaleCap", strip(0.785, 0.817, 2.4, 12.6, 3, 0.082, 0.088), "ivory", 24, 0)
part("tick", box(0.046, 0.034, 0.020, at=(0.802, 0, 0.078)), "dark", 24, 0)
part("noon", box(0.031, 0.007, 0.004, at=(0.802, 0, 0.088)), "mint", 24, 0)
part("sun", strip(0.793, 0.806, 4.0, 11, 3, 0.088, 0.091), "dark", 24, 0)
part("spark", strip(0.797, 0.802, 4.1, 10.9, 3, 0.091, 0.093), "ember", 24, 0)
# Outriggers. Bare space between the curved brass rail and the rotating hull
# is part of the silhouette. Hinged pale shields protect the leading edges.
part(
    "anchor",
    extrude(
        [(0.827, -0.057), (0.900, -0.039), (0.939, 0), (0.900, 0.039), (0.827, 0.057)],
        -0.049,
        0.049,
    ),
    "dark",
    12,
    0,
)
part("railway", strip(0.896, 0.908, 2.3, 27.7, 7, -0.012, 0.012), "gold", 12, 0)
part("railshine", strip(0.886, 0.891, 2.7, 27.3, 7, -0.008, 0.008), "mint", 12, 0)
part(
    "crown",
    extrude(
        [
            polar(0.863, 3.7),
            polar(0.922, 1.6),
            polar(0.953, 4.1),
            polar(0.938, 8.2),
            polar(0.922, 12.5),
            polar(0.901, 9),
            polar(0.861, 6.4),
        ],
        -0.037,
        0.041,
    ),
    "bronze",
    12,
    0,
)
part(
    "shell",
    extrude(
        [
            polar(0.88, 4),
            polar(0.930, 2.8),
            polar(0.944, 4.1),
            polar(0.922, 11.4),
            polar(0.889, 7),
        ],
        0.041,
        0.054,
    ),
    "ivory",
    12,
    0.004,
)
part(
    "feather",
    extrude(
        [
            polar(0.861, 23.5),
            polar(0.922, 17.9),
            polar(0.946, 24),
            polar(0.929, 28.6),
            polar(0.866, 26.4),
        ],
        -0.026,
        0.032,
    ),
    "dark",
    12,
    0,
)
part(
    "inset",
    extrude(
        [
            polar(0.883, 23.6),
            polar(0.918, 19),
            polar(0.932, 24),
            polar(0.918, 27),
            polar(0.899, 26),
        ],
        0.032,
        0.044,
    ),
    "gold",
    12,
    0.003,
)
part(
    "arrow",
    extrude(
        [polar(0.895, 23.8), polar(0.914, 20.5), polar(0.919, 24.5), polar(0.915, 25)],
        0.044,
        0.047,
    ),
    "mint",
    12,
    0,
)
# Astronomical pinions mark each hour. Four long compass diamonds run past the rim.
part(
    "housing",
    extrude(
        [(0.822, -0.022), (0.895, -0.055), (0.959, 0), (0.895, 0.055), (0.822, 0.022)],
        0.049,
        0.082,
    ),
    "bronze",
    12,
    0.005,
)
part("seat", cyl(0.041, 0.008, segs=12, at=(0.889, 0, 0.086)), "gold", 12, 0)
part("socket", cyl(0.034, 0.007, segs=12, at=(0.889, 0, 0.0935)), "dark", 12, 0)
part(
    "star",
    extrude(
        [
            (0.856, 0),
            (0.882, -0.007),
            (0.889, -0.030),
            (0.896, -0.007),
            (0.922, 0),
            (0.896, 0.007),
            (0.889, 0.030),
            (0.882, 0.007),
        ],
        0.097,
        0.105,
    ),
    "ember",
    12,
    0,
)
part(
    "compass",
    extrude(
        [
            (0.74, 0),
            (0.865, -0.041),
            (0.904, -0.041),
            (1, 0),
            (0.904, 0.041),
            (0.865, 0.041),
        ],
        0.105,
        0.121,
    ),
    "gold",
    4,
    0.003,
)
part(
    "compassSeat",
    extrude(
        [
            (0.761, 0),
            (0.873, -0.034),
            (0.901, -0.034),
            (0.984, 0),
            (0.901, 0.034),
            (0.873, 0.034),
        ],
        0.121,
        0.128,
    ),
    "dark",
    4,
    0,
)
part(
    "compassStar",
    extrude(
        [
            (0.772, 0),
            (0.874, -0.008),
            (0.889, -0.031),
            (0.904, -0.008),
            (0.970, 0),
            (0.904, 0.008),
            (0.889, 0.031),
            (0.874, 0.008),
        ],
        0.128,
        0.135,
    ),
    "mint",
    4,
    0.001,
)

bpy.ops.wm.obj_export(
    filepath=str(Path("harbor.obj").resolve()),
    forward_axis="NEGATIVE_Y",
    up_axis="Z",
    export_triangulated_mesh=True,
    export_normals=True,
)
