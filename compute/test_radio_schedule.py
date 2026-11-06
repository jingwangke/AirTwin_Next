import copy
import random
import unittest
from test_fleet import fixture
from fleet_radio import ScheduledRadio
from fleet_planner import plan_fleet
from fleet_geometry import segments


def scheduled_fixture(**options):
    job,source=fixture(minSinrDb=5,**options)
    source["result"].update(sectors=[{},{}],thermalNoisePowerW=1.)
    for layer in source["result"]["layers"]:
        layer["sectorPowerW"]=[[10.]*len(layer["cellCenters"]),[9. if p[0]>=50 else 0. for p in layer["cellCenters"]]]
    job["options"]["sectorActivitySchedule"]=[{"startSeconds":0,"factors":[1,1]},{"startSeconds":8,"factors":[1,0]}]
    return job,source


class ScheduleTests(unittest.TestCase):
    def radio(self,job,source):
        return ScheduledRadio(source,job["snapshot"],"radio",job["options"]["sectorActivitySchedule"],40,1)

    def test_segment_split_uses_position_at_switch(self):
        job,source=scheduled_fixture();radio=self.radio(job,source)
        self.assertLess(radio.timed_minimum((10,50,20),(90,50,20),0,12),5)
        self.assertGreaterEqual(radio.timed_minimum((10,50,20),(90,50,20),0,20),5)

    def test_switch_instant_checks_both_sides(self):
        job,source=scheduled_fixture();radio=self.radio(job,source)
        self.assertLess(radio.timed_minimum((90,50,20),(90,50,20),8,8),5)
        self.assertGreater(radio.timed_minimum((90,50,20),(90,50,20),9,9),5)

    def test_fractional_time_step_keeps_switch_conservative(self):
        job,source=scheduled_fixture()
        schedule=[{"startSeconds":0,"factors":[1,1]},{"startSeconds":2.1,"factors":[1,0]}]
        radio=ScheduledRadio(source,job["snapshot"],"radio",schedule,14,.7)
        point=(90,50,20)
        for time in (2.1,3*.7): self.assertLess(radio.timed_minimum(point,point,time,time),5)
        self.assertGreater(radio.timed_minimum(point,point,2.100001,2.100001),5)
        self.assertGreater(radio.timed_minimum(point,point,14,14+1e-8),5)

    def test_time_dependent_route_and_final_audit(self):
        job,source=scheduled_fixture();original=copy.deepcopy(source)
        result=plan_fleet(job,[],source)
        self.assertEqual(result["engine"],"bounded-3d-time-cbs-scheduled-radio-v1")
        path=result["paths"][0]
        self.assertGreater(path["arrivalSeconds"],8)
        radio=self.radio(job,source)
        for a,b,t0,t1 in segments(path,40): self.assertGreaterEqual(radio.timed_minimum(a,b,t0,t1),5)
        self.assertEqual(source,original)

    def test_future_global_outage_cannot_be_hidden_by_early_arrival(self):
        job,source=scheduled_fixture(maxLowLevelExpansions=1)
        job["options"]["sectorActivitySchedule"]=[{"startSeconds":0,"factors":[1,0]},{"startSeconds":20,"factors":[0,0]}]
        with self.assertRaisesRegex(ValueError,"no feasible path"): plan_fleet(job,[],source)

    def test_goal_hold_bound_uses_next_slot_after_last_bad_period(self):
        job,source=scheduled_fixture();radio=self.radio(job,source)
        self.assertEqual(radio.earliest_hold_slot((90,50,20),5,1),9)
        self.assertEqual(radio.earliest_hold_slot((10,50,20),5,1),0)

    def test_waypoint_dwell_checked_at_actual_time(self):
        job,source=scheduled_fixture(tasks=[{"uavId":"a","start":[10,50,20],"goal":[10,50,20],
            "waypoints":[{"id":"inspect","position":[70,50,20],"dwellSeconds":4}]}])
        result=plan_fleet(job,[],source)
        visit=result["paths"][0]["waypointVisits"][0]
        self.assertGreater(visit["arrivalSeconds"],8)
        self.assertEqual(visit["departureSeconds"]-visit["arrivalSeconds"],4)

    def test_invalid_schedules_are_not_silently_static(self):
        bad=[None,[],[{"startSeconds":1,"factors":[1,1]}],[{"startSeconds":0,"factors":None}],
             [{"startSeconds":0,"factors":[1,1]},{"startSeconds":0,"factors":[1,0]}],
             [{"startSeconds":0,"factors":[1,1]},{"startSeconds":.5,"factors":[1,0]}],
             [{"startSeconds":0,"factors":[1,1],"extra":1}],
             [{"startSeconds":0,"factors":[1,1]},{"startSeconds":40,"factors":[1,0]}],
             [{"startSeconds":x,"factors":[1,1]} for x in range(17)]]
        for schedule in bad:
            job,source=scheduled_fixture();job["options"]["sectorActivitySchedule"]=schedule
            with self.subTest(schedule=schedule),self.assertRaises(ValueError): plan_fleet(job,[],source)
        job,source=scheduled_fixture();job["options"]["sectorActivityFactors"]=[1,1]
        with self.assertRaisesRegex(ValueError,"not both"): plan_fleet(job,[],source)

    def test_initial_outage_rejected_even_if_later_enabled(self):
        job,source=scheduled_fixture();job["options"]["sectorActivitySchedule"][0]["factors"]=[0,0]
        with self.assertRaisesRegex(ValueError,"start violates"): plan_fleet(job,[],source)

    def test_goal_with_temporary_outage_can_be_reached_later(self):
        job,source=scheduled_fixture(tasks=[{"uavId":"a","start":[10,50,20],"goal":[30,50,20]}])
        for layer in source["result"]["layers"]:
            layer["sectorPowerW"][1]=[9. if p[0]>=25 else 0. for p in layer["cellCenters"]]
        job["options"]["sectorActivitySchedule"]=[{"startSeconds":0,"factors":[1,0]},
            {"startSeconds":6,"factors":[1,1]},{"startSeconds":12,"factors":[1,0]}]
        result=plan_fleet(job,[],source)
        self.assertGreater(result["paths"][0]["arrivalSeconds"],12)
        self.assertTrue(result["geometryAndRadioAuditPassed"])

    def test_random_segments_against_dense_time_sampling(self):
        job,source=scheduled_fixture();radio=self.radio(job,source)
        rng=random.Random(59)
        for _ in range(100):
            a=tuple(rng.uniform(5,95) for _ in range(2))+(20,)
            b=tuple(rng.uniform(5,95) for _ in range(2))+(20,)
            t0=rng.uniform(0,20);t1=rng.uniform(t0,40)
            actual=radio.timed_minimum(a,b,t0,t1)
            sampled=[]
            for i in range(101):
                t=t0+(t1-t0)*i/100
                point=tuple(x+(y-x)*i/100 for x,y in zip(a,b))
                sampled.append(radio.grids[0 if t<=8 else 1].value(point))
            self.assertIsNotNone(actual)
            self.assertLessEqual(actual,min(sampled)+1e-9)

    def test_two_uav_conflicts_and_time_dependent_barrier(self):
        job,source=scheduled_fixture(tasks=[{"uavId":"a","start":[10,50,20],"goal":[90,50,20]},
                                            {"uavId":"b","start":[90,50,20],"goal":[10,50,20]}])
        for layer in source["result"]["layers"]:
            layer["sectorPowerW"][1]=[9. if 40<=p[0]<=60 else 0. for p in layer["cellCenters"]]
        result=plan_fleet(job,[],source)
        self.assertGreater(result["cbsExpandedNodes"],1)
        self.assertTrue(result["continuousSeparationAuditPassed"])
        radio=self.radio(job,source)
        for path in result["paths"]:
            for a,b,t0,t1 in segments(path,40): self.assertGreaterEqual(radio.timed_minimum(a,b,t0,t1),5)
