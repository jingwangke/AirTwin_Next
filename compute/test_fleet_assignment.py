import copy
import unittest
from fleet_assignment import assign_waypoints,improve_routes
from fleet_planner import configuration,plan_fleet
from test_fleet import fixture
from test_radio_schedule import scheduled_fixture


class AssignmentTests(unittest.TestCase):
    def test_automatic_depot_excludes_obstacles_and_weak_radio(self):
        job,source=fixture(altitudeLayersM=[20],autoDepotHeightM=20,presenceMode="mission-active",
                           tasks=[{"uavId":"UAV1"},{"uavId":"UAV2","earliestDepartureSeconds":8}],
                           unassignedWaypoints=[{"id":"A","position":[20,50,20]},{"id":"B","position":[80,50,20]}],
                           maxDurationSeconds=70)
        building={"heightM":60,"geometry":{"type":"Polygon","coordinates":[[[54,44],[56,44],[56,56],[54,56],[54,44]]]}}
        for index in (44,54): source["result"]["layers"][0]["sinrDb"][index]=-20
        result=plan_fleet(job,[building],source)
        self.assertNotIn(result["autoDepot"],[(45,45,20),(45,55,20),(55,45,20),(55,55,20)])
        for task,path in zip(result["taskAssignments"],result["paths"]):
            self.assertEqual(task["start"],result["autoDepot"])
            self.assertEqual(task["goal"],result["autoDepot"])
            self.assertEqual(path["points"][-1],result["autoDepot"])
        self.assertTrue(result["geometryAndRadioAuditPassed"])
        self.assertTrue(result["continuousSeparationAuditPassed"])
        source["result"]["layers"][0]["sinrDb"]=[None]*100
        with self.assertRaisesRegex(ValueError,"未找到"):
            plan_fleet(job,[building],source)

    def fixture(self):
        return fixture(tasks=[{"uavId":"left","start":[10,20,20],"goal":[10,20,20]},
                              {"uavId":"right","start":[90,80,20],"goal":[90,80,20]}])

    def assign(self,points,job=None):
        if job is None: job,_=self.fixture()
        c,tasks=configuration(job["snapshot"]["document"],job["options"])
        return assign_waypoints(tasks,points,job["snapshot"]["document"]["bounds"],c)

    def test_balanced_assignment_and_input_order_independence(self):
        points=[{"id":"L","position":[20,20,20]},{"id":"R","position":[80,80,20]}]
        a,metadata=self.assign(points)
        b,_=self.assign(points[::-1])
        self.assertEqual(a,b)
        self.assertEqual([[p["id"] for p in t["waypoints"]] for t in a],[["L"],["R"]])
        self.assertEqual(metadata["model"],"balanced-vrp-local-search-v2")
        self.assertLessEqual(metadata["estimatedMakespanSeconds"],metadata["initialMakespanSeconds"])

    def test_local_search_improves_an_unbalanced_seed(self):
        routes=[(0,1,2,3),()]
        estimate=lambda _,route: len(route)*10
        score=lambda times: (max(times),sum(times))
        times,rounds=improve_routes(routes,estimate,score,[60,60],[(0,1),()])
        self.assertEqual(times,[20,20])
        self.assertGreater(rounds,0)
        self.assertEqual(routes[0],(0,1))
        self.assertEqual(sorted(routes[1]),[2,3])

    def test_full_planner_visits_every_assigned_point_once(self):
        job,source=self.fixture()
        job["options"]["unassignedWaypoints"]=[{"id":"L","position":[20,20,20],"dwellSeconds":2},
                                               {"id":"R","position":[80,80,20]}]
        original=copy.deepcopy(job)
        result=plan_fleet(job,[],source)
        visits=[p for path in result["paths"] for p in path["waypointVisits"]]
        self.assertEqual(sorted(p["id"] for p in visits),["L","R"])
        for task,path in zip(result["taskAssignments"],result["paths"]):
            self.assertEqual([p["id"] for p in task["waypoints"]],[p["id"] for p in path["waypointVisits"]])
        self.assertEqual(next(p for p in visits if p["id"]=="L")["dwellSeconds"],2)
        self.assertTrue(result["continuousSeparationAuditPassed"])
        self.assertEqual(job,original)

    def test_preassigned_order_preserved(self):
        job,_=self.fixture()
        job["options"]["tasks"][0]["waypoints"]=[{"id":"A","position":[20,20,20]},{"id":"B","position":[30,20,20]}]
        resolved,_=self.assign([{"id":"C","position":[25,20,20]}],job)
        ids=[p["id"] for p in resolved[0]["waypoints"]]
        self.assertLess(ids.index("A"),ids.index("B"))

    def test_five_aircraft_inspect_fifteen_points(self):
        starts=[10,30,50,70,90]
        job,source=fixture(tasks=[{"uavId":f"U{i+1}","start":[10,y,20],"goal":[10,y,20]}
                                  for i,y in enumerate(starts)],maxDurationSeconds=50)
        points=[{"id":f"P{i*3+j+1}","position":[x,y,20],"dwellSeconds":1}
                for i,y in enumerate(starts) for j,x in enumerate((20,30,40))]
        job["options"]["unassignedWaypoints"]=points
        result=plan_fleet(job,[],source)
        visits={path["uavId"]:[visit["id"] for visit in path["waypointVisits"]] for path in result["paths"]}
        self.assertEqual(len(visits),5)
        self.assertCountEqual([point for route in visits.values() for point in route],[p["id"] for p in points])
        self.assertEqual(visits,{task["uavId"]:[p["id"] for p in task["waypoints"]]
                                 for task in result["taskAssignments"]})
        self.assertTrue(result["continuousSeparationAuditPassed"])

    def test_capacity_and_duration_rejected_without_partial_output(self):
        job,_=fixture()
        with self.assertRaisesRegex(ValueError,"capacity"):
            self.assign([{"id":f"P{i}","position":[20,20,20]} for i in range(9)],job)
        job["options"]["maxDurationSeconds"]=1
        with self.assertRaisesRegex(ValueError,"no insertion"):
            self.assign([{"id":"far","position":[20,20,20]}],job)

    def test_invalid_points_rejected(self):
        bad=[[],None,[{"id":"P","position":[20,20,20]},{"id":"P","position":[30,30,20]}],
             [{"id":"P","position":[101,0,20]}],[{"id":"P","position":[True,20,20]}],
             [{"id":"P","position":[20,20,20],"dwellSeconds":.5}],
             [{"id":"P","position":[20,20,20],"priority":1}]]
        for points in bad:
            with self.subTest(points=points),self.assertRaises(ValueError): self.assign(points)

    def test_assignment_does_not_bypass_obstacles(self):
        job,source=self.fixture();job["options"]["unassignedWaypoints"]=[{"id":"blocked","position":[50,50,20]}]
        building={"heightM":60,"geometry":{"type":"Polygon","coordinates":[[[40,40],[60,40],[60,60],[40,60],[40,40]]]}}
        with self.assertRaisesRegex(ValueError,"waypoint violates"): plan_fleet(job,[building],source)

    def test_assignment_combines_with_scheduled_radio(self):
        job,source=scheduled_fixture(tasks=[{"uavId":"a","start":[10,50,20],"goal":[10,50,20]}])
        job["options"]["unassignedWaypoints"]=[{"id":"late","position":[70,50,20],"dwellSeconds":2}]
        result=plan_fleet(job,[],source)
        self.assertGreater(result["paths"][0]["waypointVisits"][0]["arrivalSeconds"],8)
        self.assertIsNotNone(result["assignment"])

    def test_maximum_batch_respects_per_uav_capacity(self):
        starts=[(10,10),(90,10),(10,90),(90,90)]
        job,_=fixture(tasks=[{"uavId":f"U{i}","start":[x,y,20],"goal":[x,y,20]} for i,(x,y) in enumerate(starts)],maxDurationSeconds=120)
        points=[{"id":f"P{i}_{j}","position":[x+(1 if x<50 else -1)*(j+1),y,20]} for i,(x,y) in enumerate(starts) for j in range(8)]
        resolved,_=self.assign(points,job)
        self.assertEqual(sum(len(t["waypoints"]) for t in resolved),32)
        self.assertTrue(all(len(t["waypoints"])==8 for t in resolved))
        with self.assertRaisesRegex(ValueError,"1 to 32"):
            self.assign(points+[{"id":"overflow","position":[50,50,20]}],job)
