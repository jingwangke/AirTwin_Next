"""Task-local Sionna scene export; no import of the original global pipeline.

Only prepares geometry. It does not claim that a radio-map solve has run.
"""
from pathlib import Path
import struct

from shapely import constrained_delaunay_triangles
from shapely.geometry import shape
from shapely.geometry.polygon import orient


def extrude_geometry(geometry, height):
    """Closed outward-facing mesh, preserving concavities and courtyard holes."""
    if height <= 0:
        raise ValueError("Building height must be positive")
    geometry = shape(geometry)
    if geometry.geom_type not in ("Polygon", "MultiPolygon") or not geometry.is_valid or geometry.is_empty:
        raise ValueError("A valid Polygon or MultiPolygon is required")
    vertices, faces, index = [], [], {}

    def vertex(x, y, z):
        key = (float(x), float(y), float(z))
        if key not in index:
            index[key] = len(vertices)
            vertices.append(key)
        return index[key]

    polygons = [geometry] if geometry.geom_type == "Polygon" else geometry.geoms
    for polygon in polygons:
        polygon = orient(polygon, sign=1.0)
        triangles = constrained_delaunay_triangles(polygon)
        for triangle in triangles.geoms:
            coords = list(orient(triangle, sign=1.0).exterior.coords)[:3]
            faces.append(tuple(vertex(x, y, height) for x, y in coords))
            faces.append(tuple(vertex(x, y, 0) for x, y in reversed(coords)))
        for ring in (polygon.exterior, *polygon.interiors):
            points = list(ring.coords)
            for a, b in zip(points, points[1:]):
                if a == b:
                    continue
                bottom_a, bottom_b = vertex(*a[:2], 0), vertex(*b[:2], 0)
                top_a, top_b = vertex(*a[:2], height), vertex(*b[:2], height)
                faces.extend(((bottom_a, bottom_b, top_b), (bottom_a, top_b, top_a)))
    return vertices, faces


def write_ply(path, vertices, faces):
    with Path(path).open("wb") as output:
        output.write(("ply\nformat binary_little_endian 1.0\n"
                      f"element vertex {len(vertices)}\nproperty float x\nproperty float y\nproperty float z\n"
                      f"element face {len(faces)}\nproperty list uchar int vertex_indices\nend_header\n").encode("ascii"))
        for xyz in vertices:
            output.write(struct.pack("<fff", *xyz))
        for face in faces:
            output.write(struct.pack("<Biii", 3, *face))


def export_scene(folder, buildings, bounds):
    """Caller supplies its disposable job directory, never a shared scene path."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    vertices, faces = [], []
    for building in buildings:
        part_vertices, part_faces = extrude_geometry(building["geometry"], building["heightM"])
        offset = len(vertices)
        vertices.extend(part_vertices)
        faces.extend(tuple(offset + i for i in face) for face in part_faces)
        if len(vertices) > 500_000 or len(faces) > 1_000_000:
            raise ValueError("Radio scene mesh exceeds geometry budget")
    width, length = bounds["widthM"], bounds["lengthM"]
    write_ply(folder / "ground.ply", [(0,0,0),(width,0,0),(width,length,0),(0,length,0)], [(0,1,2),(0,2,3)])
    building_xml = ""
    if faces:
        write_ply(folder / "buildings.ply", vertices, faces)
        building_xml = '<shape type="ply" id="buildings"><string name="filename" value="buildings.ply"/><ref id="concrete" name="bsdf"/></shape>'
    xml = ('<scene version="3.0.0">'
           '<bsdf type="itu-radio-material" id="concrete"><string name="type" value="concrete"/><float name="thickness" value="0.1"/></bsdf>'
           '<shape type="ply" id="ground"><string name="filename" value="ground.ply"/><ref id="concrete" name="bsdf"/></shape>'
           + building_xml + '</scene>')
    path = folder / "scene.xml"
    path.write_text(xml, encoding="utf-8")
    return path
