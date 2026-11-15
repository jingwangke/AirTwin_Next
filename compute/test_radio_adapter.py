import copy
import unittest
from unittest.mock import patch
import numpy as np
from radio_adapter import additional_layers, configuration, mechanical_target, MAX_PRIMARY_RAYS
from radio_antenna import array_config_for_mode, electrical_tilt_weights


def radio_document():
    return {"bounds":{"widthM":100,"lengthM":100,"maxAltitudeM":200},"baseStations":[
        {"id":"BS1","xM":50,"yM":50,"heightM":25,"sectors":[
            {"id":"S1","pattern":"SECTOR","azimuthDeg":0,"mechanicalTiltDeg":0,"electricalTiltDeg":0,
             "txPowerDbm":30,"antennaGainDbi":17,"frequencyMhz":3500,"bandwidthMhz":100,"txPorts":8}]}]}


class RadioAdapterTests(unittest.TestCase):
    def test_interference_excludes_serving_sector_and_preserves_unknown(self):
        rss = np.array([[[1e-9, 0, 0, 1e-8]], [[2e-10, 5e-13, 0, 1e-25]], [[1e-10, 0, 0, 0]]])
        assoc = rss.argmax(axis=0)
        result = additional_layers(rss, assoc, rss.max(axis=0), np.array([[10, 10, 0, 1]]), np.array([[True, True, False, True]]))
        np.testing.assert_allclose([result["interferencePowerW"][i] for i in (0, 1, 3)], [3e-10, 0, 1e-25], atol=0)
        self.assertIsNone(result["interferencePowerW"][2])
        self.assertEqual(result["communicationRisk"], [0, 1, None, 1])

    def test_risk_uses_either_threshold_and_bad_power_is_unknown(self):
        rss = np.array([[[1e-15, 1e-8, 1e-8]], [[0, 0, np.nan]]])
        result = additional_layers(rss, np.zeros((1,3), dtype=int), rss[0], np.array([[10,.1,10]]), np.ones((1,3), dtype=bool))
        self.assertEqual(result["communicationRisk"], [2, 2, None])
        self.assertEqual(result["interferencePowerW"], [0, 0, None])

    @patch.dict('radio_limits.LIMITS', {"maxSectorValues": 100000})
    def test_sector_power_opt_in_and_budget(self):
        doc=radio_document()
        self.assertFalse(configuration(doc,{"heightsM":[1]})[3]["includeSectorPower"])
        self.assertTrue(configuration(doc,{"heightsM":[1],"includeSectorPower":True})[3]["includeSectorPower"])
        for value in (1,0,"true",None):
            with self.subTest(value=value),self.assertRaisesRegex(ValueError,"boolean"):
                configuration(doc,{"heightsM":[1],"includeSectorPower":value})
        doc["baseStations"][0]["sectors"]*=11
        with self.assertRaisesRegex(ValueError,"100000 values"):
            configuration(doc,{"heightsM":[1],"gridResolutionM":1,"includeSectorPower":True})

    def test_zero_tilt_preserved(self):
        sectors,heights,grid,settings = configuration(radio_document(),{"heightsM":[1.5,80]})
        self.assertEqual(sectors[0]["electricalTiltDeg"],0)
        self.assertEqual(heights,[1.5,80])

    def test_native_default_budget_scales_by_sector_and_height(self):
        doc=radio_document()
        self.assertEqual(configuration(doc,{'heightsM':[1]})[3]['samplesPerTx'],1_000_000)
        doc['baseStations'][0]['sectors']*=21
        options={'heightsM':[1.5,60,120]}
        settings=configuration(doc,options)[3]
        self.assertEqual(settings['samplesPerTx'],MAX_PRIMARY_RAYS//63)
        self.assertEqual(settings['maxDepth'],3)
        with self.assertRaisesRegex(ValueError,'samplesPerTx'):
            configuration(doc,{**options,'samplesPerTx':1_000_000})

    def test_options_bounded(self):
        for options in ({}, {"heightsM":[1,1]}, {"heightsM":[201]}, {"heightsM":[1],"samplesPerTx":1e9},
                        {"heightsM":[1],"maxDepth":1.5}, {"heightsM":[1],"unknown":1}):
            with self.subTest(options=options), self.assertRaises(ValueError):
                configuration(radio_document(),options)

    @patch.dict('radio_limits.LIMITS', {"maxCells": 20000})
    def test_cell_budget(self):
        with self.assertRaisesRegex(ValueError,"total cells"):
            configuration(radio_document(),{"heightsM":[1,2,3],"gridResolutionM":1})

    def test_wushan_25m_budget(self):
        doc=radio_document()
        doc['bounds'].update(widthM=2471,lengthM=3071)
        doc['baseStations'][0]['sectors']*=21
        configuration(doc,{'heightsM':[20,40],'gridResolutionM':25,'includeSectorPower':True})
        with self.assertRaisesRegex(ValueError,'values'):
            configuration(doc,{'heightsM':[20,40],'gridResolutionM':15,'includeSectorPower':True})

    def test_mixed_carriers_rejected(self):
        doc=radio_document()
        other=copy.deepcopy(doc["baseStations"][0]["sectors"][0]);other["frequencyMhz"]=2600
        doc["baseStations"][0]["sectors"].append(other)
        with self.assertRaisesRegex(ValueError,"common frequency"):
            configuration(doc,{"heightsM":[1]})

    def test_north_east_and_mechanical_down(self):
        sector=configuration(radio_document(),{"heightsM":[1]})[0][0]
        np.testing.assert_allclose(mechanical_target(sector),[50,150,25])
        sector["azimuthDeg"]=90
        np.testing.assert_allclose(mechanical_target(sector),[150,50,25])
        sector["mechanicalTiltDeg"]=30
        self.assertAlmostEqual(mechanical_target(sector)[2],-25)

    def test_ret_weights_change_and_keep_unit_power(self):
        config=array_config_for_mode("8T")
        a,b=electrical_tilt_weights(config,0),electrical_tilt_weights(config,12)
        self.assertFalse(np.allclose(a,b))
        self.assertAlmostEqual(float(np.linalg.norm(a)),1,places=6)
        self.assertAlmostEqual(float(np.linalg.norm(b)),1,places=6)

    def test_single_element_ret_rejected(self):
        doc=radio_document();s=doc["baseStations"][0]["sectors"][0]
        s["txPorts"]=1;s["electricalTiltDeg"]=10
        with self.assertRaisesRegex(ValueError,"one-element"):
            configuration(doc,{"heightsM":[1]})


if __name__=="__main__": unittest.main()
