import unittest
from test_fleet import fixture
from fleet_planner import plan_fleet
from fleet_geometry import first_conflict

class InspectionImportTests(unittest.TestCase):
    def test_shared_depot_released_sorties(self):
        tasks=[{"uavId":"a","start":[10,50,20],"goal":[10,50,20],"waypoints":[{"id":"P1","position":[30,50,20],"dwellSeconds":1}],"earliestDepartureSeconds":0},
               {"uavId":"b","start":[10,50,20],"goal":[10,50,20],"waypoints":[{"id":"P2","position":[30,50,20],"dwellSeconds":1}],"earliestDepartureSeconds":12}]
        job,dep=fixture(tasks=tasks,presenceMode="mission-active")
        result=plan_fleet(job,[],dep)
        self.assertTrue(result["continuousSeparationAuditPassed"])
        self.assertEqual(result["paths"][1]["timesSeconds"][0],12)
        self.assertIsNone(first_conflict({p["uavId"]:p for p in result["paths"]},40,5,3))
        self.assertEqual([p["waypointVisits"][0]["id"] for p in result["paths"]],["P1","P2"])

    def test_boundary_blocks_goal(self):
        job,dep=fixture(operationalBoundary=[[0,0],[50,0],[50,100],[0,100]])
        with self.assertRaisesRegex(ValueError,"boundary"):
            plan_fleet(job,[],dep)

    def test_shared_depot_conflict_can_be_resolved_by_delaying_one_sortie(self):
        tasks=[{"uavId":uid,"start":[10,50,20],"goal":[10,50,20],
                "waypoints":[{"id":wid,"position":[30,50,20],"dwellSeconds":1}]}
               for uid,wid in (("a","P1"),("b","P2"))]
        job,dep=fixture(tasks=tasks,presenceMode="mission-active")
        result=plan_fleet(job,[],dep)
        a,b=result["paths"]
        self.assertEqual(a["timesSeconds"][0],0)
        self.assertGreater(b["timesSeconds"][0],a["timesSeconds"][-1])
        self.assertEqual(b["waypointVisits"][0]["id"],"P2")
        self.assertEqual(b["waypointVisits"][0]["departureSeconds"]-b["waypointVisits"][0]["arrivalSeconds"],1)
        self.assertEqual(result["cbsExpandedNodes"],1)

    def test_self_intersecting_boundary_rejected(self):
        job,dep=fixture(operationalBoundary=[[0,0],[100,100],[100,0],[0,100]])
        with self.assertRaisesRegex(ValueError,"invalid"):
            plan_fleet(job,[],dep)

    def test_narrow_bend_between_grid_rows_preserves_boundary_and_waypoint(self):
        tasks=[{"uavId":"UAV4","start":[15,45,20],"goal":[15,45,20],
                "waypoints":[{"id":"P10","position":[85,45,20],"dwellSeconds":1}]}]
        boundary=[[2,20],[25,20],[25,31],[55,31],[55,41],[75,41],[75,20],[98,20],[98,70],
                  [75,70],[75,47],[49,47],[49,37],[25,37],[25,70],[2,70]]
        job,dep=fixture(tasks=tasks,operationalBoundary=boundary,centeredGrid=True,
                        altitudeLayersM=[20],safetyMarginM=1,maxDurationSeconds=90)
        result=plan_fleet(job,[],dep)
        self.assertEqual(result["paths"][0]["waypointVisits"][0]["id"],"P10")
        self.assertTrue(result["geometryAndRadioAuditPassed"])
        zone={"xM":52,"yM":36,"radiusM":9,"minAltitudeM":0,"maxAltitudeM":40}
        job["options"]["noFlyZones"]=[zone]
        with self.assertRaisesRegex(ValueError,"UAV4.*P10"):
            plan_fleet(job,[],dep)

    def test_risk_zone_is_an_exclusion_and_is_recorded(self):
        zone={"xM":50,"yM":50,"radiusM":8,"minAltitudeM":0,"maxAltitudeM":40}
        job,dep=fixture(riskZones=[zone],centeredGrid=True)
        result=plan_fleet(job,[],dep)
        self.assertTrue(result["geometryAndRadioAuditPassed"])
        self.assertEqual(result["riskZones"],[zone])
        self.assertIn("riskRecords",result)

    def test_unreachable_waypoint_names_target(self):
        tasks=[{"uavId":"UAV1","start":[10,50,20],"goal":[10,50,20],
                "waypoints":[{"id":"P1","position":[90,50,20],"dwellSeconds":0}]}]
        job,dep=fixture(tasks=tasks,maxDurationSeconds=2)
        with self.assertRaisesRegex(ValueError,"UAV1.*P1"):
            plan_fleet(job,[],dep)

    def test_three_agent_event_acceptance_and_no_solution(self):
        from copy import deepcopy
        from shapely.geometry import LineString, Point
        tasks=[{"uavId":f"UAV{i}", "start":[10,y,20], "goal":[90,y,20],
                "waypoints":[{"id":f"P{i}","position":[80,y,20],"dwellSeconds":1}]}
               for i,y in enumerate((20,50,80),1)]
        building={"heightM":45,"geometry":{"type":"Polygon","coordinates":[[[45,15],[55,15],[55,25],[45,25],[45,15]]]}}
        baseline,dep=fixture(tasks=tasks,presenceMode="mission-active",altitudeLayersM=[20])
        original=plan_fleet(baseline,[building],dep)
        event_time=1
        zone={"xM":50,"yM":50,"radiusM":8,"minAltitudeM":0,"maxAltitudeM":40}
        second_zone={**zone,"yM":80}
        for kind in ("normal","risk","nofly","combined"):
            with self.subTest(kind=kind):
                job=deepcopy(baseline)
                for task,path in zip(job["options"]["tasks"],original["paths"]):
                    t=path["timesSeconds"][1]
                    task["start"]=[a+(b-a)*event_time/t for a,b in zip(path["points"][0],path["points"][1])]
                    task["earliestDepartureSeconds"]=event_time
                if kind in ("risk","combined"):
                    job["options"]["riskZones"]=[zone]
                if kind in ("nofly","combined"):
                    job["options"]["noFlyZones"]=[second_zone if kind=="combined" else zone]
                job["options"]["replanContext"]={"sourceJobId":"base","eventTimeSeconds":event_time,"eventKind":kind}
                if kind=="combined":
                    job["options"]["replanContext"].update(addedRiskZones=1,addedNoFlyZones=1)
                result=plan_fleet(job,[building],dep)
                self.assertEqual(len(result["paths"]),3)
                self.assertEqual(len(result["taskAssignments"]),3)
                self.assertTrue(result["continuousSeparationAuditPassed"] and result["geometryAndRadioAuditPassed"])
                for track,task in zip(result["paths"],job["options"]["tasks"]):
                    self.assertEqual(list(track["points"][0]),task["start"])
                    self.assertEqual(track["timesSeconds"][0],event_time)
                    self.assertEqual(track["waypointVisits"][0]["id"],task["waypoints"][0]["id"])
                middle=result["paths"][1]
                distance=LineString([p[:2] for p in middle["points"]]).distance(Point(50,50))
                if kind=="normal": self.assertLess(distance,8)
                else: self.assertGreaterEqual(distance,8)
                if kind=="combined":
                    self.assertEqual(result["replanContext"],job["options"]["replanContext"])
                    for path in result["paths"]:
                        route=LineString([p[:2] for p in path["points"]])
                        self.assertGreaterEqual(route.distance(Point(50,50)),8)
                        self.assertGreaterEqual(route.distance(Point(50,80)),8)
        baseline["options"]["noFlyZones"]=[{**zone,"xM":80}]
        with self.assertRaisesRegex(ValueError,"UAV2.*P2.*禁飞区"):
            plan_fleet(baseline,[building],dep)

if __name__=='__main__':unittest.main()
