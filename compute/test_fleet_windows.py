"""Time windows must never remove pre-departure or post-arrival occupancy."""
import copy
import unittest
from fleet_planner import plan_fleet
from fleet_geometry import first_conflict
from test_fleet import fixture


class FleetWindowTests(unittest.TestCase):
    def solve(self, tasks, **options):
        job, source = fixture(tasks=tasks, **options)
        before = copy.deepcopy(job)
        result = plan_fleet(job, [], source)
        self.assertEqual(job, before)
        return result

    def task(self, **extra):
        return {"uavId": "a", "start": [10,50,20], "goal": [90,50,20], **extra}

    def test_wait_before_departure(self):
        path = self.solve([self.task(earliestDepartureSeconds=10, latestArrivalSeconds=18)])["paths"][0]
        self.assertEqual(path["arrivalSeconds"], 18)
        self.assertEqual(path["timesSeconds"][0], 0)
        for point, time in zip(path["points"], path["timesSeconds"]):
            if time <= 10: self.assertEqual(point, (10,50,20))

    def test_impossible_deadline_fails(self):
        with self.assertRaisesRegex(ValueError, "no feasible path"):
            self.solve([self.task(earliestDepartureSeconds=10, latestArrivalSeconds=17)])

    def test_invalid_windows(self):
        for fields in ({"earliestDepartureSeconds": True}, {"latestArrivalSeconds": float("nan")},
                       {"latestArrivalSeconds": 41}, {"earliestDepartureSeconds": .3},
                       {"earliestDepartureSeconds": 10, "latestArrivalSeconds": 9},
                       {"latestArrivalSeconds": None}, {"earliestDepartureSeconds": -1}):
            with self.subTest(fields=fields), self.assertRaises(ValueError): self.solve([self.task(**fields)])

    def test_fractional_time_step(self):
        path = self.solve([self.task(earliestDepartureSeconds=1.5, latestArrivalSeconds=9.5)], timeStepSeconds=.5)["paths"][0]
        self.assertEqual(path["arrivalSeconds"], 9.5)

    def test_waypoint_service_waits_for_release(self):
        path = self.solve([self.task(earliestDepartureSeconds=5, waypoints=[
            {"position": [10,50,20], "dwellSeconds": 2}])])["paths"][0]
        self.assertGreaterEqual(path["waypointVisits"][0]["arrivalSeconds"], 5)
        self.assertGreaterEqual(path["arrivalSeconds"], 15)

    def test_idle_task_cannot_finish_before_release(self):
        path = self.solve([self.task(goal=[10,50,20], earliestDepartureSeconds=5)])["paths"][0]
        self.assertEqual(path["arrivalSeconds"], 5)

    def test_waiting_uav_remains_collision_obstacle(self):
        tasks = [self.task(earliestDepartureSeconds=10),
                 {"uavId": "b", "start": [10,10,20], "goal": [10,90,20]}]
        result = self.solve(tasks)
        self.assertIsNone(first_conflict({p["uavId"]:p for p in result["paths"]},40,5,3))
        self.assertGreater(result["cbsExpandedNodes"],1)

    def test_shared_start_not_enabled_by_windows(self):
        with self.assertRaisesRegex(ValueError,"start positions"):
            self.solve([self.task(), self.task(uavId="b",goal=[90,90,20],earliestDepartureSeconds=20)])

    def test_assignment_respects_release_and_deadline(self):
        with self.assertRaisesRegex(ValueError,"Assignment has no insertion"):
            self.solve([self.task(earliestDepartureSeconds=30,latestArrivalSeconds=39)],
                       unassignedWaypoints=[{"id":"p","position":[50,50,20],"dwellSeconds":2}])

    def test_wait_cannot_hide_temporary_radio_outage(self):
        from test_radio_schedule import scheduled_fixture
        job, source = scheduled_fixture(tasks=[self.task(earliestDepartureSeconds=10)])
        job["options"]["sectorActivitySchedule"] = [
            {"startSeconds":0,"factors":[1,0]},
            {"startSeconds":5,"factors":[0,0]},
            {"startSeconds":8,"factors":[1,0]}]
        with self.assertRaisesRegex(ValueError,"no feasible path"):
            plan_fleet(job, [], source)

    def test_deadline_does_not_end_radio_occupancy(self):
        from test_radio_schedule import scheduled_fixture
        job, source = scheduled_fixture(tasks=[self.task(latestArrivalSeconds=10)])
        job["options"]["sectorActivitySchedule"] = [
            {"startSeconds":0,"factors":[1,0]}, {"startSeconds":20,"factors":[0,0]}]
        with self.assertRaisesRegex(ValueError,"no feasible path"):
            plan_fleet(job, [], source)


if __name__ == "__main__": unittest.main()
