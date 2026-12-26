"""Pack the Blender export of the Shipyard gate as a gzipped WebGPU triangle list."""
import gzip
from math import hypot, isfinite
from pathlib import Path
from struct import Struct
import sys

VERTEX = Struct("<10f")
GLOW = {"tidelight": 2.5, "sunlight": 1.9}


def pack(obj):
    # Blender emits linear Kd values in the Wavefront material file.
    colors = {}
    for line in obj.with_suffix(".mtl").read_text().splitlines():
        if line.startswith("newmtl "):
            name = line.split()[1]
        elif line.startswith("Kd "):
            colors[name] = tuple(map(float, line.split()[1:]))

    positions, normals = [], []
    data = bytearray()
    for line in obj.read_text().splitlines():
        if line.startswith("v "):
            x, y, z = map(float, line.split()[1:])
            if not .72 <= hypot(x, y) <= 1.00001 or abs(z) > .14:
                raise ValueError("Geometry outside the gate envelope")
            positions.append((x, y, z))
        elif line.startswith("vn "):
            normal = tuple(map(float, line.split()[1:]))
            length = hypot(*normal)
            if not .999 < length < 1.001:
                raise ValueError("Expected a unit normal")
            normals.append(tuple(value / length for value in normal))
        elif line.startswith("usemtl "):
            material = line.split()[1]
            surface = (*colors[material], GLOW.get(material, 0))
        elif line.startswith("f "):
            corners = line.split()[1:]
            if len(corners) != 3:
                raise ValueError("Export with triangulation enabled")
            for corner in corners:
                point, _, normal = corner.split("/")
                record = (*positions[int(point)-1], *normals[int(normal)-1], *surface)
                if not all(map(isfinite, record)):
                    raise ValueError("Invalid vertex")
                data.extend(VERTEX.pack(*record))
    if not data:
        raise ValueError("No triangles found")
    return data


if __name__ == "__main__":
    source, destination = map(Path, sys.argv[1:])
    data = pack(source)
    # The gzip header contains neither a wall-clock timestamp nor a local path.
    with destination.open("wb") as output:
        with gzip.GzipFile(filename="", mode="wb", fileobj=output, compresslevel=9, mtime=0) as archive:
            archive.write(data)
    print(f"{len(data) // (3 * VERTEX.size)} triangles, {len(data)} bytes, {destination.stat().st_size} compressed")
