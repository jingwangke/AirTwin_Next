import copy
import unittest
from unittest.mock import patch
import numpy as np
from radio_adapter import configuration, mechanical_target
from radio_antenna import array_config_for_mode, electrical_tilt_weights


def radio_document():
    return {"bounds":{"widthM":100,"lengthM":100,"maxAltitudeM":200},"baseStations":[
        {"id":"BS1","xM":50,"yM":50,"heightM":25,"sectors":[
            {"id":"S1","pattern":"SECTOR","azimuthDeg":0,"mechanicalTiltDeg":0,"electricalTiltDeg":0,
             "txPowerDbm":30,"antennaGainDbi":17,"frequencyMhz":3500,"bandwidthMhz":100,"txPorts":8}]}]}


class RadioAdapterTests(unittest.TestCase):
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
