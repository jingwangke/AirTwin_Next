import copy
import math
import unittest
from radio_activity import scenario_sinr
from test_fleet import fixture
from fleet_radio import RadioGrid
from fleet_planner import plan_fleet


class ActivityTests(unittest.TestCase):
    def setUp(self):
        self.result={"sectors":[{},{}],"thermalNoisePowerW":1.}
        self.layer={"cellCenters":[[0,0,20]],"sectorPowerW":[[10.],[2.]]}

    def test_full_activity_and_reduced_interference(self):
        self.assertAlmostEqual(scenario_sinr(self.result,self.layer,[1,1])[0],10*math.log10(10/3))
        self.assertAlmostEqual(scenario_sinr(self.result,self.layer,[1,.5])[0],10*math.log10(5))

    def test_serving_duty_cycle_not_mislabeled_throughput(self):
        self.assertEqual(scenario_sinr(self.result,self.layer,[.1,1]),scenario_sinr(self.result,self.layer,[1,1]))

    def test_disabled_serving_reassociates(self):
        self.assertAlmostEqual(scenario_sinr(self.result,self.layer,[0,1])[0],10*math.log10(2))
        self.assertEqual(scenario_sinr(self.result,self.layer,[0,0]),[None])

    def test_no_sample_no_invented_signal(self):
        self.layer["sectorPowerW"]=[[0.],[0.]]
        self.assertEqual(scenario_sinr(self.result,self.layer,[1,1]),[None])

    def test_malformed_activity_and_power_rejected(self):
        for values in ([],[1],[True,1],[float('nan'),1],[-.1,1],[1,1.1]):
            with self.subTest(values=values),self.assertRaises(ValueError): scenario_sinr(self.result,self.layer,values)
        for power in (None,[[1]],[[1],[float('inf')]],[[1],[-1]],[[1],[True]]):
            with self.subTest(power=power),self.assertRaises(ValueError):
                scenario_sinr(self.result,{**self.layer,"sectorPowerW":power},[1,1])
        with self.assertRaises(ValueError): scenario_sinr({"sectors":[{},{}]},self.layer,[1,1])

    def test_planner_consumes_scenario_and_preserves_source(self):
        job,source=fixture(sectorActivityFactors=[1,0],minSinrDb=5)
        result=source["result"]
        result.update(sectors=[{},{}],thermalNoisePowerW=1.)
        for layer in result["layers"]:
            layer["sectorPowerW"]=[[10.]*100,[9.]*100]
        original=copy.deepcopy(source)
        planned=plan_fleet(job,[],source)
        self.assertEqual(planned["radioScenario"]["model"],"fixed-sector-activity-v1")
        self.assertAlmostEqual(planned["paths"][0]["minSinrDb"],10)
        job["options"]["sectorActivityFactors"]=[1,1]
        with self.assertRaisesRegex(ValueError,"start violates"): plan_fleet(job,[],source)
        self.assertEqual(source,original)

    def test_old_radio_result_requires_explicit_regeneration(self):
        job,source=fixture()
        with self.assertRaises(ValueError): RadioGrid(source,job["snapshot"],"radio",[1])
        job["options"]["sectorActivityFactors"]=None
        with self.assertRaises(ValueError): plan_fleet(job,[],source)
