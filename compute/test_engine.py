import io
import json
import unittest
import zipfile
import shapefile
from shapely.geometry import shape, LineString
from engine import execute, read_buildings


def document():
    return {"bounds":{"originLongitude":113.35,"originLatitude":23.15,"widthM":100,"lengthM":100,"maxAltitudeM":200},"baseStations":[]}

def building(points=None,height=60):
    return {"type":"FeatureCollection","features":[{"type":"Feature","properties":{"height_m":height},"geometry":{"type":"Polygon","coordinates":[points or [[40,0],[60,0],[60,80],[40,80],[40,0]]]}}]}

def job(kind="PLAN_ROUTE",**options):
    return {"kind":kind,"snapshot":{"id":"test-scene","version":1,"content_sha256":"test-hash","document":document()},
            "options":{"inputCoordinates":"LOCAL_ENU",**({"start":[10,50,30],"goal":[90,50,30],"gridResolutionM":5,"safetyMarginM":2} if kind=="PLAN_ROUTE" else {}),**options}}


class EngineTests(unittest.TestCase):
    def test_scene_geometry_settings_are_retained(self):
        doc=document()
        doc['geometrySettings']={'inputCoordinates':'LOCAL_ENU','heightField':'Height'}
        payload=building()
        payload['features'][0]['properties']={'Height':42}
        rows,_=read_buildings(json.dumps(payload).encode(),doc,{})
        self.assertEqual(rows[0]['heightM'],42)
        with self.assertRaises(ValueError):
            read_buildings(json.dumps(payload).encode(),doc,{'heightField':'missing'})

    def test_empty_scene_direct(self):
        r=execute(job(),None)
        self.assertAlmostEqual(r["lengthM"],80)
        self.assertTrue(r["collisionAuditPassed"])

    def test_route_around_building(self):
        data=json.dumps(building()).encode()
        r=execute(job(),data)
        obstacle=shape(building()["features"][0]["geometry"]).buffer(2)
        self.assertGreater(r["lengthM"],80)
        self.assertTrue(all(not LineString([a[:2],b[:2]]).intersects(obstacle) for a,b in zip(r["points"],r["points"][1:])))
        original=shape(building()["features"][0]["geometry"])
        self.assertTrue(all(LineString([a[:2],b[:2]]).distance(original)>=2 for a,b in zip(r["points"],r["points"][1:])))

    def test_no_path(self):
        data=json.dumps(building([[40,0],[60,0],[60,100],[40,100],[40,0]])).encode()
        with self.assertRaisesRegex(ValueError,"No collision-free"): execute(job(),data)

    def test_above_rooftop(self):
        r=execute(job(start=[10,50,100],goal=[90,50,100]),json.dumps(building()).encode())
        self.assertAlmostEqual(r["lengthM"],80)

    def test_no_fly_zone(self):
        r=execute(job(noFlyZones=[{"xM":50,"yM":50,"radiusM":10}]),None)
        self.assertGreater(r["lengthM"],80)

    def test_reject_3d_climb(self):
        with self.assertRaisesRegex(ValueError,"equal start/goal altitude"): execute(job(goal=[90,50,40]),None)

    def test_start_inside(self):
        with self.assertRaisesRegex(ValueError,"Start/goal violates"): execute(job(start=[50,50,30]),json.dumps(building()).encode())

    def test_wrong_crs(self):
        with self.assertRaises(ValueError): execute(job(inputCoordinates="WGS84"),json.dumps(building()).encode())

    def test_explicit_crs84_import_and_conflict_rejection(self):
        points=[[113.3501,23.1501],[113.3502,23.1501],[113.3502,23.1502],[113.3501,23.1502],[113.3501,23.1501]]
        data=building(points)
        data["crs"]={"type":"name","properties":{"name":"urn:ogc:def:crs:OGC:1.3:CRS84"}}
        result=execute(job("IMPORT_BUILDINGS",inputCoordinates="WGS84"),json.dumps(data).encode())
        self.assertEqual(result["buildingCount"],1)
        x,y=shape(result["buildings"][0]["geometry"]).bounds[:2]
        self.assertGreater(x,9);self.assertLess(x,11)
        self.assertAlmostEqual(y,11.132,places=3)
        with self.assertRaisesRegex(ValueError,"CRS84"):
            execute(job("IMPORT_BUILDINGS"),json.dumps(data).encode())
        for crs in ({},None,{"type":"name","properties":{"name":"EPSG:3857"}}):
            data["crs"]=crs
            with self.subTest(crs=crs),self.assertRaisesRegex(ValueError,"CRS84"):
                execute(job("IMPORT_BUILDINGS",inputCoordinates="WGS84"),json.dumps(data).encode())

    def test_invalid_polygon(self):
        data=json.dumps(building([[10,10],[20,20],[10,20],[20,10],[10,10]])).encode()
        with self.assertRaisesRegex(ValueError,"valid nonempty"): execute(job("IMPORT_BUILDINGS"),data)

    def test_missing_height(self):
        b=building();b["features"][0]["properties"]={}
        with self.assertRaisesRegex(ValueError,"height_m"): execute(job("IMPORT_BUILDINGS"),json.dumps(b).encode())

    def test_zip_slip(self):
        stream=io.BytesIO()
        with zipfile.ZipFile(stream,"w") as z: z.writestr("../bad.shp",b"x")
        with self.assertRaisesRegex(ValueError,"Unsafe ZIP"): execute(job("IMPORT_BUILDINGS"),stream.getvalue())

    def test_shapefile_import(self):
        shp,dbf=io.BytesIO(),io.BytesIO()
        with shapefile.Writer(shp=shp,dbf=dbf,shapeType=shapefile.POLYGON) as w:
            w.field("height_m","N",decimal=2)
            w.poly([[[10,10],[10,20],[20,20],[20,10],[10,10]]]);w.record(25)
        data=io.BytesIO()
        with zipfile.ZipFile(data,"w") as z:
            z.writestr("buildings.shp",shp.getvalue());z.writestr("buildings.dbf",dbf.getvalue())
        r=execute(job("IMPORT_BUILDINGS"),data.getvalue())
        self.assertEqual(r["buildingCount"],1)
        self.assertEqual(r["buildings"][0]["heightM"],25)

    def test_unknown_radio_constraint_not_ignored(self):
        with self.assertRaisesRegex(ValueError,"Unsupported task options"): execute(job(minSinr=10),None)

    def test_unknown_engine_no_fallback(self):
        with self.assertRaisesRegex(ValueError,"Unsupported engine"): execute(job("SIONNA"),None)

    def test_nonfinite(self):
        with self.assertRaises(ValueError): execute(job(start=[float("nan"),50,30]),None)

    def test_floor_clearance(self):
        with self.assertRaisesRegex(ValueError,"floor/ceiling"): execute(job(start=[10,50,1],goal=[90,50,1]),None)

    def test_ceiling_clearance(self):
        with self.assertRaisesRegex(ValueError,"floor/ceiling"): execute(job(start=[10,50,199],goal=[90,50,199]),None)


if __name__=="__main__": unittest.main()
