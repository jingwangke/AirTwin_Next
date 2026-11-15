"""Explicit, bounded compute contracts. This is NOT the original Sionna/CBS engine."""
from __future__ import annotations

import heapq
import io
import json
import math
import zipfile
from pathlib import PurePosixPath

from pyproj import CRS, Transformer
import shapefile
from shapely.geometry import LineString, Point, box, mapping, shape
from shapely.ops import transform, unary_union


def number(value, name, low, high):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f"{name} must be a finite number in [{low}, {high}]")
    return float(value)


def local_transform(bounds, source):
    to_geo = None if source == "LOCAL_ENU" else Transformer.from_crs(source, "EPSG:4326", always_xy=True)
    lon0, lat0 = bounds["originLongitude"], bounds["originLatitude"]
    scale = 111320 * math.cos(math.radians(lat0))
    if abs(scale) < 1e-3 and to_geo is not None:
        raise ValueError("Polar origins are not supported by the local projection")
    def convert(x, y, z=None):
        if to_geo is not None:
            x, y = to_geo.transform(x, y)
            x, y = (x - lon0) * scale, (y - lat0) * 111320
        if not math.isfinite(x) or not math.isfinite(y):
            raise ValueError("Non-finite geometry coordinate")
        return x, y
    return convert


def read_buildings(data: bytes | None, document, options):
    options = {**(document.get("geometrySettings") or {}), **options}
    if data is None:
        return [], ["No building file attached; obstacle checks use only explicit no-fly zones"]
    from city_map import CITY_MAP_BOUNDS, read_city_buildings
    if document.get("cityMapRegion") == CITY_MAP_BOUNDS:
        if options.get("inputCoordinates", "WGS84") != "WGS84":
            raise ValueError("城市地图选区使用固定 WGS84 投影")
        return read_city_buildings(data,document["bounds"])
    coordinate_mode = options.get("inputCoordinates", "WGS84")
    if coordinate_mode not in ("WGS84", "LOCAL_ENU"):
        raise ValueError("inputCoordinates must be WGS84 or LOCAL_ENU")
    features = []
    source = "LOCAL_ENU" if coordinate_mode == "LOCAL_ENU" else "EPSG:4326"
    if data[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            info = archive.infolist()
            if len(info) > 32 or sum(x.file_size for x in info) > 50_000_000:
                raise ValueError("Shapefile ZIP exceeds entry or expanded-size limit")
            names = {}
            for entry in info:
                path = PurePosixPath(entry.filename)
                if entry.is_dir():
                    continue
                if path.is_absolute() or ".." in path.parts or "\\" in entry.filename or ":" in entry.filename:
                    raise ValueError("Unsafe ZIP entry path")
                if entry.flag_bits & 1 or entry.file_size > 30_000_000:
                    raise ValueError("Encrypted or oversized ZIP entry")
                if path.suffix.lower() not in {".shp", ".shx", ".dbf", ".prj", ".cpg"}:
                    raise ValueError("ZIP must contain only one shapefile and its sidecars")
                if path.suffix.lower() in names:
                    raise ValueError("ZIP contains multiple shapefiles/duplicate sidecars")
                names[path.suffix.lower()] = entry
            if not {".shp", ".dbf"} <= names.keys():
                raise ValueError("ZIP must include SHP and DBF")
            if len({str(PurePosixPath(x.filename).with_suffix("")).lower() for x in names.values()}) != 1:
                raise ValueError("Shapefile sidecar names must match")
            if ".prj" in names:
                source = CRS.from_wkt(archive.read(names[".prj"]).decode("utf-8-sig"))
                if coordinate_mode == "LOCAL_ENU":
                    raise ValueError("LOCAL_ENU cannot override a shapefile PRJ; remove ambiguity")
            elif coordinate_mode != "LOCAL_ENU":
                raise ValueError("Geographic shapefile requires PRJ; no CRS is guessed")
            encoding = options.get("dbfEncoding", "utf-8")
            if encoding not in ("utf-8", "gbk", "gb18030", "latin1"):
                raise ValueError("Unsupported DBF encoding")
            with shapefile.Reader(shp=io.BytesIO(archive.read(names[".shp"])), dbf=io.BytesIO(archive.read(names[".dbf"])), encoding=encoding) as reader:
                if len(reader) > 10000:
                    raise ValueError("At most 10000 building features")
                for item in reader.iterShapeRecords():
                    features.append({"geometry": item.shape.__geo_interface__, "properties": item.record.as_dict()})
    else:
        payload = json.loads(data.decode("utf-8-sig"))
        if not isinstance(payload, dict) or payload.get("type") != "FeatureCollection" or not isinstance(payload.get("features"), list):
            raise ValueError("Expected GeoJSON FeatureCollection")
        if "crs" in payload:
            # Original campus exports use explicit longitude/latitude CRS84.
            # Do not guess EPSG axis order or silently ignore a conflicting CRS.
            crs84={"type":"name","properties":{"name":"urn:ogc:def:crs:OGC:1.3:CRS84"}}
            if coordinate_mode!="WGS84" or payload["crs"]!=crs84:
                raise ValueError("Legacy GeoJSON crs must be explicit CRS84 with WGS84 inputCoordinates")
        features = payload["features"]
    if len(features) > 10000:
        raise ValueError("At most 10000 building features")
    bounds = document["bounds"]
    region = box(0, 0, bounds["widthM"], bounds["lengthM"])
    convert = local_transform(bounds, source)
    buildings, warnings = [], []
    vertices = 0
    field = options.get("heightField", "height_m")
    if not isinstance(field, str) or not 1 <= len(field) <= 64:
        raise ValueError("Invalid heightField")
    for i, feature in enumerate(features):
        if not isinstance(feature, dict) or not isinstance(feature.get("properties"), dict):
            raise ValueError(f"Building {i+1}: missing properties")
        geom = shape(feature.get("geometry"))
        if geom.geom_type not in ("Polygon", "MultiPolygon") or geom.is_empty or not geom.is_valid:
            raise ValueError(f"Building {i+1}: expected valid nonempty Polygon/MultiPolygon")
        parts = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
        vertices += sum(len(p.exterior.coords) + sum(len(r.coords) for r in p.interiors) for p in parts)
        if vertices > 100000:
            raise ValueError("At most 100000 polygon vertices")
        height = number(feature["properties"].get(field), f"Building {i+1} {field}", 0.1, 20000)
        geom = transform(convert, geom)
        if not geom.is_valid or not region.covers(geom):
            raise ValueError(f"Building {i+1}: geometry invalid or outside scene; verify CRS/origin/bounds")
        buildings.append({"id": str(i+1), "heightM": height, "geometry": mapping(geom)})
    if coordinate_mode != "LOCAL_ENU":
        warnings.append("Local equirectangular projection; not a terrain or survey-grade geodetic model")
    return buildings, warnings


def plan_route(document, buildings, options, progress):
    bounds = document["bounds"]
    width, length, max_z = bounds["widthM"], bounds["lengthM"], bounds["maxAltitudeM"]
    def position(name):
        value = options.get(name)
        if not isinstance(value, list) or len(value) != 3:
            raise ValueError(f"{name} must be [x,y,z] in local metres")
        return (number(value[0], name+".x", 0, width), number(value[1], name+".y", 0, length), number(value[2], name+".z", 0.1, max_z))
    start, goal = position("start"), position("goal")
    if abs(start[2]-goal[2]) > 1e-6:
        raise ValueError("This single-UAV planner requires equal start/goal altitude; 3D climb planning is not yet implemented")
    margin = number(options.get("safetyMarginM", 5), "safetyMarginM", 0, 100)
    step = number(options.get("gridResolutionM", 10), "gridResolutionM", 1, 1000)
    speed = number(options.get("speedMps", 12), "speedMps", 0.1, 100)
    nx, ny = math.floor(width/step), math.floor(length/step)
    if (nx+1)*(ny+1) > 250000:
        raise ValueError("Planning grid exceeds 250000 cells; increase gridResolutionM")
    z = start[2]
    if z < margin or z + margin > max_z:
        raise ValueError("Flight altitude violates floor/ceiling safety clearance")
    # Round joins are polygonal approximations: expand slightly so the requested clearance is conservative.
    safe_radius = margin / math.cos(math.pi/64)
    blocked = [shape(b["geometry"]).buffer(safe_radius, quad_segs=16) for b in buildings if b["heightM"]+margin >= z]
    zones = options.get("noFlyZones", [])
    if not isinstance(zones, list) or len(zones) > 100:
        raise ValueError("At most 100 noFlyZones")
    for zone in zones:
        if not isinstance(zone, dict) or set(zone)-{"xM","yM","radiusM","minAltitudeM","maxAltitudeM"}:
            raise ValueError("Invalid no-fly zone fields")
        low = number(zone.get("minAltitudeM", 0), "zone.minAltitudeM", 0, max_z)
        high = number(zone.get("maxAltitudeM", max_z), "zone.maxAltitudeM", low, max_z)
        x = number(zone.get("xM"), "zone.xM", 0, width)
        y = number(zone.get("yM"), "zone.yM", 0, length)
        radius = number(zone.get("radiusM"), "zone.radiusM", 0.1, 100000)
        if low-margin <= z <= high+margin:
            # buffer is an inscribed polygon: enlarge to circumscribe the true safety circle.
            blocked.append(Point(x,y).buffer((radius+margin)/math.cos(math.pi/64), quad_segs=16))
    obstacles = unary_union(blocked)
    region = box(margin, margin, width-margin, length-margin)
    if width <= 2*margin or length <= 2*margin:
        raise ValueError("Safety margin consumes the scene")
    def clear(a, b):
        line = LineString([a,b]) if a != b else Point(a)
        return region.covers(line) and not obstacles.intersects(line)
    s, g = start[:2], goal[:2]
    if not clear(s,s) or not clear(g,g):
        raise ValueError("Start/goal violates building, no-fly zone or boundary clearance")
    expanded = 0
    if clear(s,g):
        route = [s,g] if s != g else [s]
    else:
        def xy(node): return (node[0]*step,node[1]*step)
        queue, costs, parent = [], {}, {}
        sx, sy = round(s[0]/step), round(s[1]/step)
        for dx in range(-2,3):
            for dy in range(-2,3):
                node = (sx+dx,sy+dy)
                if 0<=node[0]<=nx and 0<=node[1]<=ny and clear(s,xy(node)):
                    d=math.dist(s,xy(node)); costs[node]=d; parent[node]=None
                    heapq.heappush(queue,(d+math.dist(xy(node),g),d,node))
        found = None
        closed = set()
        while queue:
            _, cost, node = heapq.heappop(queue)
            if node in closed or cost != costs[node]: continue
            closed.add(node); expanded += 1
            point = xy(node)
            if math.dist(point,g)<=step*3 and clear(point,g): found=node; break
            if expanded % 500 == 0: progress(min(90, 20+int(70*expanded/((nx+1)*(ny+1)))))
            for dx,dy in ((-1,0),(1,0),(0,-1),(0,1),(-1,-1),(-1,1),(1,-1),(1,1)):
                other=(node[0]+dx,node[1]+dy)
                if not (0<=other[0]<=nx and 0<=other[1]<=ny) or other in closed: continue
                q=xy(other)
                if not clear(point,q): continue
                d=cost+math.dist(point,q)
                if d < costs.get(other,math.inf):
                    costs[other]=d; parent[other]=node
                    heapq.heappush(queue,(d+math.dist(q,g),d,other))
        if found is None: raise ValueError("No collision-free route at the requested altitude/grid resolution")
        reverse=[]
        while found is not None: reverse.append(xy(found)); found=parent[found]
        route=[s]+list(reversed(reverse))+[g]
        # Greedy line-of-sight shortening; every final segment is checked again below.
        smooth=[route[0]]; index=0
        while index<len(route)-1:
            nxt=min(len(route)-1,index+100)
            while nxt>index+1 and not clear(route[index],route[nxt]): nxt-=1
            smooth.append(route[nxt]); index=nxt
        route=smooth
    if any(not clear(a,b) for a,b in zip(route,route[1:])): raise RuntimeError("Final collision audit failed")
    distance=sum(math.dist(a,b) for a,b in zip(route,route[1:]))
    return {"engine":"single-uav-constant-altitude-a-star-v1", "points":[[x,y,z] for x,y in route],
            "lengthM":distance,"durationSeconds":distance/speed,"expandedNodes":expanded,
            "safetyMarginM":margin,"collisionAuditPassed":True,
            "limitations":["No multi-UAV conflict resolution", "No radio-quality constraint", "No terrain, takeoff or landing model", "Not an operational flight authorization"]}


def execute(job, data, progress=lambda p: None, radio_dependency=None):
    document = job["snapshot"]["document"]
    options = job["options"]
    if not isinstance(options, dict): raise ValueError("options must be an object")
    kind = job["kind"]
    allowed={"inputCoordinates","heightField","dbfEncoding"}
    if kind=="PLAN_ROUTE": allowed|={"start","goal","gridResolutionM","safetyMarginM","speedMps","noFlyZones"}
    if kind=="RADIO_MAP": allowed|={"heightsM","gridResolutionM","samplesPerTx","maxDepth","seed","includeSectorPower"}
    if kind=="FLEET_PLAN":
        from fleet_planner import OPTIONS
        allowed=OPTIONS
    if set(options)-allowed: raise ValueError("Unsupported task options: "+", ".join(sorted(set(options)-allowed)))
    read_options=options
    if kind=="FLEET_PLAN":
        from fleet_radio import RadioGrid
        RadioGrid(radio_dependency,job["snapshot"],options.get("radioJobId"),options.get("sectorActivityFactors"))
        read_options=radio_dependency["sourceOptions"]
    buildings,warnings=read_buildings(data,document,read_options)
    progress(15)
    provenance={"sceneId":job["snapshot"]["id"],"sceneVersion":job["snapshot"]["version"],"sceneSha256":job["snapshot"]["content_sha256"],"warnings":warnings}
    if kind=="VALIDATE_SCENE":
        result={"engine":"scene-validator-v1","buildingCount":len(buildings),"stationCount":len(document["baseStations"]),"valid":True}
    elif kind=="IMPORT_BUILDINGS":
        if data is None: raise ValueError("No building file attached")
        result={"engine":"building-import-v1","coordinateSystem":"LOCAL_ENU","buildings":buildings,"buildingCount":len(buildings)}
    elif kind=="PLAN_ROUTE": result=plan_route(document,buildings,options,progress)
    elif kind=="FLEET_PLAN":
        from fleet_planner import plan_fleet
        result=plan_fleet(job,buildings,radio_dependency,progress)
    elif kind=="RADIO_MAP":
        import tempfile
        from radio_adapter import solve_radio_map
        with tempfile.TemporaryDirectory(prefix="radio-scene-") as folder:
            result=solve_radio_map(document,buildings,options,folder,progress)
    else: raise ValueError("Unsupported engine; no fallback simulation is performed")
    result.update(provenance)
    return result
