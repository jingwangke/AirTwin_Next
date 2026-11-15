import copy
import json
import math
import random
import unittest
from engine import execute
from fleet_geometry import conflict_interval,first_conflict
from fleet_radio import RadioGrid
from fleet_planner import plan_fleet,Environment,configuration


def fixture(tasks=None,**options):
    document={"bounds":{"originLongitude":113.35,"originLatitude":23.15,"widthM":100,"lengthM":100,"maxAltitudeM":100},"baseStations":[]}
    snapshot={"id":"scene","version":2,"content_sha256":"hash","document":document}
    tasks=tasks or [{"uavId":"u1","start":[10,50,20],"goal":[90,50,20]}]
    job={"kind":"FLEET_PLAN","snapshot":snapshot,"options":{"radioJobId":"radio","tasks":tasks,"altitudeLayersM":[20,40],
        "gridResolutionM":10,"maxDurationSeconds":40,"safetyMarginM":1,"maxLowLevelExpansions":10000,**options}}
    layers=[]
    for z in (20,40):
        centers=[[x,y,z] for y in range(5,100,10) for x in range(5,100,10)]
        layers.append({"heightM":z,"cellCenters":centers,"sinrDb":[10.]*len(centers)})
    dependency={"jobId":"radio","sourceOptions":{"inputCoordinates":"LOCAL_ENU"},"result":{
        "engine":"sionna-rt-2.0.1-cpu","sceneId":"scene","sceneVersion":2,"sceneSha256":"hash","gridResolutionM":10,"layers":layers}}
    return job,dependency


class ContinuousConflictTests(unittest.TestCase):
    def test_random_segments_against_dense_reference(self):
        rng=random.Random(41)
        for _ in range(200):
            p,q,r,s=[tuple(rng.uniform(-10,10) for _ in range(3)) for i in range(4)]
            interval=conflict_interval((p,q,0,10),(r,s,0,10),3,2)
            def distances(t):
                relative=[p[i]+(q[i]-p[i])*t/10-r[i]-(s[i]-r[i])*t/10 for i in range(3)]
                return math.hypot(*relative[:2]),abs(relative[2])
            hits=[distances(t/10) for t in range(101)]
            if any(h<=3 and v<=2 for h,v in hits): self.assertIsNotNone(interval)
            if interval:
                h,v=distances(sum(interval)/2)
                self.assertLessEqual(h,3+1e-7);self.assertLessEqual(v,2+1e-7)

    def test_crossing_between_samples(self):
        interval=conflict_interval(((-10,0,20),(10,0,20),0,1),((0,-10,20),(0,10,20),0,1),1,1)
        self.assertIsNotNone(interval)
        self.assertLess(interval[0],.5);self.assertGreater(interval[1],.5)

    def test_vertical_separation(self):
        self.assertIsNone(conflict_interval(((0,0,20),(10,0,20),0,1),((0,0,40),(10,0,40),0,1),5,3))

    def test_non_overlapping_times(self):
        self.assertIsNone(conflict_interval(((0,0,20),(10,0,20),0,1),((0,0,20),(10,0,20),2,3),5,3))

    def test_arrived_uav_still_occupies_goal(self):
        paths={"a":{"points":[[0,0,20],[10,0,20]],"timesSeconds":[0,1]},
               "b":{"points":[[10,20,20],[10,-20,20]],"timesSeconds":[0,10]}}
        conflict=first_conflict(paths,20,1,1)
        self.assertIsNotNone(conflict)
        self.assertGreater(conflict[0],1)


class RadioGridTests(unittest.TestCase):
    def test_wrong_snapshot_or_job_rejected(self):
        for key,value in (("sceneVersion",1),("sceneSha256","other"),("sceneId","other")):
            job,source=fixture();source["result"][key]=value
            with self.assertRaises(ValueError): RadioGrid(source,job["snapshot"],"radio")
        job,source=fixture()
        with self.assertRaises(ValueError): RadioGrid(source,job["snapshot"],"different")

    def test_null_cell_cannot_be_skipped_on_long_edge(self):
        job,source=fixture()
        for layer in source["result"]["layers"]:
            for i,point in enumerate(layer["cellCenters"]):
                if point[0]==55: layer["sinrDb"][i]=None
        radio=RadioGrid(source,job["snapshot"],"radio")
        self.assertIsNone(radio.edge_minimum((10,50,20),(90,50,20)))

    def test_conservative_vertical_interpolation(self):
        job,source=fixture();source["result"]["layers"][1]["sinrDb"]=[-10.]*100
        radio=RadioGrid(source,job["snapshot"],"radio")
        self.assertEqual(radio.value((10,10,20)),10)
        self.assertEqual(radio.value((10,10,21)),-10)
        self.assertIsNone(radio.value((10,10,41)))

    def test_display_estimates_do_not_clear_a_radio_barrier(self):
        job,source=fixture();source['result']['radioLayerSchemaVersion']=4
        for layer in source['result']['layers']:
            layer['sampleSource']=[3 if x==55 else 2 if x==65 else 1 for x,_,_ in layer['cellCenters']]
        radio=RadioGrid(source,job['snapshot'],'radio')
        self.assertEqual(radio.value((45,45,20)),10)
        self.assertIsNone(radio.value((55,45,20)))
        self.assertIsNone(radio.value((65,45,20)))
        self.assertIsNone(radio.edge_minimum((10,50,20),(90,50,20)))

    def test_native_indoor_values_are_visible_in_results_but_not_for_flight(self):
        job,source=fixture();source['result']['radioLayerSchemaVersion']=5
        for layer in source['result']['layers']:
            layer['sampleSource']=[4 if x==55 else 1 for x,_,_ in layer['cellCenters']]
        radio=RadioGrid(source,job['snapshot'],'radio')
        self.assertEqual(radio.value((45,45,20)),10)
        self.assertIsNone(radio.value((55,45,20)))

    def test_missing_grid_cell_rejected(self):
        job,source=fixture();layer=source["result"]["layers"][0]
        layer["cellCenters"].pop();layer["sinrDb"].pop()
        with self.assertRaises(ValueError): RadioGrid(source,job["snapshot"],"radio")


class FleetPlannerTests(unittest.TestCase):
    def solve(self,job=None,source=None,buildings=None):
        if job is None: job,source=fixture()
        return plan_fleet(job,buildings or [],source)

    def test_single_uav(self):
        result=self.solve()
        self.assertEqual(result["paths"][0]["points"][0],(10,50,20))
        self.assertEqual(result["paths"][0]["points"][-1],(90,50,20))
        self.assertTrue(result["continuousSeparationAuditPassed"])

    def test_exact_off_grid_endpoints_preserved(self):
        job,source=fixture(tasks=[{"uavId":"u1","start":[13,17,22],"goal":[87,83,35]}])
        path=self.solve(job,source)["paths"][0]
        self.assertEqual(path["points"][0],(13,17,22));self.assertEqual(path["points"][-1],(87,83,35))

    def test_ordered_waypoints_and_dwell(self):
        task={"uavId":"u1","start":[10,50,20],"goal":[90,50,20],"waypoints":[
            {"id":"P1","position":[30,30,20],"dwellSeconds":2},{"id":"P2","position":[70,30,40],"dwellSeconds":1}]}
        job,source=fixture(tasks=[task])
        path=self.solve(job,source)["paths"][0]
        self.assertEqual([v["id"] for v in path["waypointVisits"]],["P1","P2"])
        for visit in path["waypointVisits"]:
            self.assertEqual(visit["departureSeconds"]-visit["arrivalSeconds"],visit["dwellSeconds"])
            self.assertIn(visit["position"],path["points"])

    def test_closed_inspection_route_does_not_skip_waypoint(self):
        task={"uavId":"u1","start":[10,50,20],"goal":[10,50,20],"waypoints":[{"position":[80,50,20]}]}
        job,source=fixture(tasks=[task])
        path=self.solve(job,source)["paths"][0]
        self.assertEqual(path["points"][0],path["points"][-1])
        self.assertIn((80,50,20),path["points"])
        self.assertGreater(path["arrivalSeconds"],0)

    def test_dwell_conflict_is_resolved_continuously(self):
        tasks=[{"uavId":"a","start":[10,50,20],"goal":[90,50,20],"waypoints":[{"position":[50,50,20],"dwellSeconds":4}]},
               {"uavId":"b","start":[50,10,20],"goal":[50,90,20]}]
        job,source=fixture(tasks=tasks)
        result=self.solve(job,source)
        self.assertIsNone(first_conflict({p["uavId"]:p for p in result["paths"]},40,5,3))
        self.assertEqual(result["paths"][0]["waypointVisits"][0]["dwellSeconds"],4)

    def test_crossing_uavs_resolved(self):
        job,source=fixture(tasks=[{"uavId":"east","start":[10,50,20],"goal":[90,50,20]},
                                  {"uavId":"north","start":[50,10,20],"goal":[50,90,20]}])
        result=self.solve(job,source)
        self.assertGreater(result["cbsExpandedNodes"],1)
        self.assertIsNone(first_conflict({p["uavId"]:p for p in result["paths"]},40,5,3))

    def test_shared_start_rejected(self):
        job,source=fixture(tasks=[{"uavId":"a","start":[10,50,20],"goal":[90,50,20]},
                                  {"uavId":"b","start":[10,50,20],"goal":[90,90,20]}])
        with self.assertRaisesRegex(ValueError,"start positions"): self.solve(job,source)

    def test_shared_goal_rejected(self):
        job,source=fixture(tasks=[{"uavId":"a","start":[10,50,20],"goal":[90,50,20]},
                                  {"uavId":"b","start":[10,90,20],"goal":[90,50,20]}])
        with self.assertRaisesRegex(ValueError,"goal positions"): self.solve(job,source)

    def test_climb_over_wall_and_respect_speed(self):
        job,source=fixture()
        wall={"heightM":25,"geometry":{"type":"Polygon","coordinates":[[[40,0],[60,0],[60,100],[40,100],[40,0]]]}}
        result=self.solve(job,source,[wall]);path=result["paths"][0]
        self.assertGreater(max(p[2] for p in path["points"]),26)
        for a,b,t0,t1 in zip(path["points"],path["points"][1:],path["timesSeconds"],path["timesSeconds"][1:]):
            self.assertLessEqual(abs(b[2]-a[2])/(t1-t0),3+1e-7)
            self.assertLessEqual(math.dist(a[:2],b[:2])/(t1-t0),10+1e-7)

    def test_no_fly_zone_detour(self):
        job,source=fixture(noFlyZones=[{"xM":50,"yM":50,"radiusM":12}])
        result=self.solve(job,source)
        points=result["paths"][0]["points"]
        self.assertTrue(any(p[1]!=50 for p in points))

    def test_spatial_index_matches_exhaustive_obstacle_query(self):
        job,source=fixture()
        c,_=configuration(job["snapshot"]["document"],job["options"])
        radio=RadioGrid(source,job["snapshot"],"radio")
        buildings=[{"heightM":25,"geometry":{"type":"Polygon","coordinates":[[[x,y],[x+3,y],[x+3,y+3],[x,y+3],[x,y]]]}}
                   for x in range(20,80,10) for y in range(20,80,10)]
        indexed=Environment(job["snapshot"]["document"],buildings,job["options"],c,radio)
        exhaustive=Environment(job["snapshot"]["document"],buildings,job["options"],c,radio)
        class EveryObstacle:
            def query(self,line): return range(len(buildings))
        exhaustive.obstacle_index=EveryObstacle()
        rng=random.Random(19)
        for _ in range(100):
            a=tuple(rng.uniform(5,95) for i in range(2))+(rng.choice((20,30,40)),)
            b=tuple(rng.uniform(5,95) for i in range(2))+(rng.choice((20,30,40)),)
            self.assertEqual(indexed.edge(a,b),exhaustive.edge(a,b))

    def test_null_radio_barrier_fails_without_fallback(self):
        job,source=fixture(maxLowLevelExpansions=1000)
        for layer in source["result"]["layers"]:
            for i,p in enumerate(layer["cellCenters"]):
                if p[0]==55: layer["sinrDb"][i]=None
        with self.assertRaises(ValueError): self.solve(job,source)

    def test_start_in_weak_coverage_fails(self):
        job,source=fixture(minSinrDb=11)
        with self.assertRaisesRegex(ValueError,"start violates"): self.solve(job,source)

    def test_explicit_budget_failure(self):
        job,source=fixture(maxLowLevelExpansions=1)
        with self.assertRaisesRegex(ValueError,"budget exhausted"): self.solve(job,source)

    def test_cbs_node_limit_does_not_return_conflicted_plan(self):
        job,source=fixture(tasks=[{"uavId":"a","start":[10,50,20],"goal":[90,50,20]},
                                  {"uavId":"b","start":[50,10,20],"goal":[50,90,20]}],maxCbsNodes=1)
        with self.assertRaisesRegex(ValueError,"CBS search exhausted"): self.solve(job,source)

    def test_unsupported_waypoint_fields_and_fractional_dwell(self):
        for waypoint in ({"position":[30,30,20],"speed":10},{"position":[30,30,20],"dwellSeconds":.3}):
            job,source=fixture(tasks=[{"uavId":"a","start":[10,50,20],"goal":[90,50,20],"waypoints":[waypoint]}])
            with self.assertRaises(ValueError): self.solve(job,source)

    def test_unknown_options_rejected(self):
        job,source=fixture(loadAware=True)
        with self.assertRaisesRegex(ValueError,"Unsupported fleet options"): self.solve(job,source)

    def test_environment_caches_are_per_task(self):
        job,source=fixture()
        c,_=configuration(job["snapshot"]["document"],job["options"])
        radio=RadioGrid(source,job["snapshot"],"radio")
        first=Environment(job["snapshot"]["document"],[],job["options"],c,radio)
        second=Environment(job["snapshot"]["document"],[],job["options"],c,radio)
        first.edge((10,10,20),(20,20,20))
        self.assertEqual(second.edge.cache_info().currsize,0)

    def test_source_geometry_settings_are_inherited(self):
        job,source=fixture()
        building={"type":"FeatureCollection","features":[{"type":"Feature","properties":{"height_m":25},"geometry":{"type":"Polygon","coordinates":[[[40,0],[60,0],[60,100],[40,100],[40,0]]]}}]}
        result=execute(job,json.dumps(building).encode(),radio_dependency=source)
        self.assertEqual(result["sceneVersion"],2)
        self.assertGreater(max(p[2] for p in result["paths"][0]["points"]),26)
        job["options"]["inputCoordinates"]="WGS84"
        with self.assertRaisesRegex(ValueError,"Unsupported task options"):
            execute(job,json.dumps(building).encode(),radio_dependency=source)


if __name__=="__main__": unittest.main()
