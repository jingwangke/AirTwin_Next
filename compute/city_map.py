"""Recover bounded LoD1 footprints from the horizontal roof triangles in a city map."""
import io
import json
import math
import struct
import zipfile

from shapely.geometry import Polygon, box, mapping
from shapely.ops import unary_union

CITY_MAP_BOUNDS = "_map_bounds"
METERS_PER_DEGREE = 111320


def _polygons(value):
    if value.geom_type == "Polygon":
        yield value
    elif value.geom_type in ("MultiPolygon", "GeometryCollection"):
        for item in value.geoms:
            yield from _polygons(item)


def _footprints(data, transform, extent, boundary):
    if len(data) < 16 or data[:7] != b"ATPNRM1":
        raise ValueError("Unsupported city building tile")
    vertex_count, index_count = struct.unpack_from("<II", data, 8)
    offset = 16 + 12 * vertex_count
    if index_count % 3 or offset + index_count * 4 != len(data):
        raise ValueError("Invalid city building tile length")
    buffer = memoryview(data)
    vertices = list(struct.iter_unpack("<fff", buffer[16:offset]))
    parents, roofs, edges = [], [], {}

    def root(i):
        while parents[i] != i:
            parents[i] = parents[parents[i]]
            i = parents[i]
        return i

    west, south, east, north = extent
    for indices in struct.iter_unpack("<III", buffer[offset:]):
        if max(indices) >= vertex_count:
            raise ValueError("Invalid city building tile index")
        points = [vertices[index] for index in indices]
        a, b, c = points
        height = a[2]
        if not (.1 <= height <= 20000 and height == b[2] == c[2]):
            continue
        if not all(math.isfinite(value) for p in points for value in p[:2]):
            raise ValueError("Non-finite city building coordinate")
        xs, ys = [p[0] for p in points], [p[1] for p in points]
        if max(xs) <= west or min(xs) >= east or max(ys) <= south or min(ys) >= north:
            continue
        triangle = Polygon([transform(x, y) for x, y, _ in points])
        if triangle.area <= 1e-8:
            continue
        index = len(roofs)
        roofs.append((height, triangle))
        parents.append(index)
        # Vertex copies are not necessarily shared by index, but their XYZ values are.
        for start, end in ((a,b),(b,c),(c,a)):
            edge = tuple(sorted((start,end)))
            other = edges.setdefault(edge,index)
            parents[root(other)] = root(index)

    groups = {}
    for index, (_, triangle) in enumerate(roofs):
        groups.setdefault(root(index), []).append(triangle)
    for index, triangles in groups.items():
        geometry = (triangles[0] if len(triangles)==1 else unary_union(triangles)).intersection(boundary)
        for footprint in _polygons(geometry):
            if footprint.area > 1e-6:
                yield roofs[index][0], footprint


def read_city_buildings(data, bounds):
    with zipfile.ZipFile(io.BytesIO(data)) as package:
        entries = package.infolist()
        if len(entries)>120 or sum(entry.file_size for entry in entries)>30_000_000:
            raise ValueError("City map package exceeds its bounds")
        manifest = json.loads(package.read("manifest.json"))
        if manifest.get("format") != "airtwin-city-map-v1":
            raise ValueError("Invalid city map manifest")
        lon0, lat0 = manifest["origin_wgs84"]
        sx, sy = manifest["meters_per_longitude_degree"], manifest["meters_per_latitude_degree"]
        scale = METERS_PER_DEGREE * math.cos(math.radians(bounds["originLatitude"]))
        west = (bounds["originLongitude"] - lon0) * sx
        south = (bounds["originLatitude"] - lat0) * sy
        width, length = bounds["widthM"], bounds["lengthM"]
        east, north = west + width * sx / scale, south + length * sy / METERS_PER_DEGREE
        extent = (west,south,east,north)
        boundary = box(0,0,width,length)

        def transform(x, y):
            return (x-west)*scale/sx, (y-south)*METERS_PER_DEGREE/sy

        buildings, seen = [], set()
        for tile in manifest["tiles"]:
            data = package.read("tiles/"+tile["id"]+".bin")
            for height, footprint in _footprints(data,transform,extent,boundary):
                key = height, footprint.normalize().wkb
                if key in seen:
                    continue
                seen.add(key)
                if len(buildings)>=60_000:
                    raise ValueError("地图选区内建筑过多，请缩小计算范围")
                buildings.append({"id":str(len(buildings)+1),"heightM":height,"geometry":mapping(footprint)})
        warnings = ["建筑轮廓由城市地图的 LoD1 屋顶提取，按选区裁切；仅供仿真。"]
        if not buildings:
            warnings.append("选区内没有可用的建筑轮廓；请核对地图覆盖。")
        return buildings,warnings
