"""Real native RT tests; run explicitly in Dockerfile.radio, never silently skip."""
import copy
import json
from pathlib import Path
import tempfile
import unittest
import numpy as np
from radio_adapter import solve_radio_map
from test_radio_adapter import radio_document
from process_runner import supervise
from radio_activity import scenario_sinr


class RadioIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.doc=radio_document()
        cls.options={"heightsM":[1.5],"gridResolutionM":20,"samplesPerTx":10000,"maxDepth":0}
        cls.directory=tempfile.TemporaryDirectory()
        cls.baseline=solve_radio_map(cls.doc,[],cls.options,cls.directory.name)

    @classmethod
    def tearDownClass(cls): cls.directory.cleanup()

    def solve(self,field,value):
        doc=copy.deepcopy(self.doc);doc["baseStations"][0]["sectors"][0][field]=value
        with tempfile.TemporaryDirectory() as folder:
            return solve_radio_map(doc,[],self.options,folder)

    def values(self,result):
        return np.array([np.nan if x is None else x for x in result["layers"][0]["rssDbm"]])

    def test_real_radio_values(self):
        self.assertGreater(np.isfinite(self.values(self.baseline)).sum(),10)
        layer=self.baseline["layers"][0]
        self.assertEqual(len(layer["rssDbm"]),len(layer["cellCenters"]))
        self.assertEqual(len(layer["rssDbm"]),np.prod(layer["shape"]))

    def test_power_changes_same_cells(self):
        difference=self.values(self.solve("txPowerDbm",33))-self.values(self.baseline)
        np.testing.assert_allclose(difference[np.isfinite(difference)],3,atol=.001)

    def test_gain_changes_same_cells(self):
        difference=self.values(self.solve("antennaGainDbi",20))-self.values(self.baseline)
        np.testing.assert_allclose(difference[np.isfinite(difference)],3,atol=.001)

    def test_electrical_tilt_changes_same_cells(self):
        difference=self.values(self.solve("electricalTiltDeg",12))-self.values(self.baseline)
        self.assertGreater(np.nanmax(np.abs(difference)),1)

    def test_mechanical_tilt_changes_same_cells(self):
        difference=self.values(self.solve("mechanicalTiltDeg",12))-self.values(self.baseline)
        self.assertGreater(np.nanmax(np.abs(difference)),1)

    def test_azimuth_changes_same_cells(self):
        difference=self.values(self.solve("azimuthDeg",90))-self.values(self.baseline)
        self.assertGreater(np.nanmax(np.abs(difference)),1)

    def test_multiple_heights(self):
        with tempfile.TemporaryDirectory() as folder:
            result=solve_radio_map(self.doc,[],{**self.options,"heightsM":[1.5,10]},folder)
        self.assertEqual([layer["heightM"] for layer in result["layers"]],[1.5,10])
        self.assertNotEqual(result["layers"][0]["rssDbm"],result["layers"][1]["rssDbm"])
        for layer in result["layers"]:
            self.assertEqual(len(layer["communicationRisk"]),len(layer["cellCenters"]))
            self.assertEqual(layer["interferencePowerW"],[None if r is None else 0 for r in layer["rssDbm"]])

    def test_sparse_open_scene_recovers_outdoor_samples(self):
        doc=copy.deepcopy(self.doc)
        doc["baseStations"][0]["sectors"][0].update(pattern="OMNI",txPorts=1,antennaGainDbi=0)
        with tempfile.TemporaryDirectory() as folder:
            result=solve_radio_map(doc,[],{**self.options,"gridResolutionM":5,"samplesPerTx":1000},folder)
        coverage=result["layers"][0]["samplingCoverage"]
        self.assertEqual(coverage["refinementSamplesPerTx"],4000)
        self.assertGreater(coverage["recoveredByRefinement"],0)
        self.assertEqual(coverage["outdoorValid"]+coverage["outdoorMissing"],400)
        self.assertGreater(coverage["outdoorMissing"],0)
        self.assertEqual(coverage["indoorCells"],0)

    def test_sector_power_matches_best_rss_and_order(self):
        doc=copy.deepcopy(self.doc)
        sector=copy.deepcopy(doc["baseStations"][0]["sectors"][0])
        sector.update(id="S2",azimuthDeg=180,txPowerDbm=27)
        doc["baseStations"][0]["sectors"].append(sector)
        with tempfile.TemporaryDirectory() as folder:
            result=solve_radio_map(doc,[],{**self.options,"includeSectorPower":True},folder)
        layer=result["layers"][0]
        power=np.asarray(layer["sectorPowerW"])
        self.assertEqual(power.shape,(2,len(layer["cellCenters"])))
        self.assertEqual([s["sectorId"] for s in result["sectors"]],["S1","S2"])
        for i,value in enumerate(layer["rssDbm"]):
            if value is not None:
                self.assertAlmostEqual(10*np.log10(power[:,i].max())+30,value)
                self.assertEqual(int(power[:,i].argmax()),layer["servingSector"][i])
                self.assertEqual(float(power[1-layer["servingSector"][i],i]),layer["interferencePowerW"][i])
        self.assertNotIn("sectorPowerW",self.baseline["layers"][0])
        recalculated=scenario_sinr(result,layer,[1,1])
        for expected,actual in zip(layer["sinrDb"],recalculated):
            if expected is not None:
                # Native RT stores float32 and computes interference via a
                # total-minus-serving reduction; our positive-term fsum avoids
                # that cancellation. Allow 0.002 dB numerical discrepancy.
                self.assertAlmostEqual(expected,actual,delta=.002)

    def test_disposable_child_with_resource_limits(self):
        with tempfile.TemporaryDirectory() as folder:
            job={"kind":"RADIO_MAP","options":self.options,"snapshot":{"id":"test","version":2,"content_sha256":"test-hash","document":self.doc}}
            Path(folder,"job.json").write_text(json.dumps(job),encoding="utf-8")
            state,result,error=supervise(folder,lambda progress:{})
            self.assertEqual(state,"SUCCEEDED",error)
            self.assertEqual(result["sceneSha256"],"test-hash")

    def test_building_blocks_direct_paths(self):
        building={"heightM":80,"geometry":{"type":"Polygon","coordinates":[[[0,59],[100,59],[100,66],[0,66],[0,59]]]}}
        with tempfile.TemporaryDirectory() as folder:
            blocked=solve_radio_map(self.doc,[building],{**self.options,"heightsM":[1.5,90],"gridResolutionM":10},folder)
        shadow=blocked["layers"][0]
        north=[i for i,xyz in enumerate(shadow["cellCenters"]) if xyz[1]>=80]
        self.assertGreater(len(north),0)
        self.assertTrue(all(shadow["sampleSource"][i]==5 and shadow["rssDbm"][i] is None for i in north))
        self.assertEqual(shadow["samplingCoverage"]["indoorCells"],10)
        self.assertEqual(blocked["layers"][1]["samplingCoverage"]["indoorCells"],0)
        for layer in blocked["layers"]:
            for source,rss,sinr,interference,risk in zip(*(layer[k] for k in ('sampleSource','rssDbm','sinrDb','interferencePowerW','communicationRisk'))):
                self.assertEqual([v is None for v in (rss,sinr,interference,risk)],[source in (5,6)]*4)

    def test_isotropic_free_space_matches_friis(self):
        doc=copy.deepcopy(self.doc)
        sector=doc["baseStations"][0]["sectors"][0]
        sector.update(pattern="OMNI",txPorts=1,antennaGainDbi=0)
        with tempfile.TemporaryDirectory() as folder:
            result=solve_radio_map(doc,[],{**self.options,"gridResolutionM":5,"samplesPerTx":200000},folder)
        layer=result["layers"][0]
        residual=[]
        wavelength=299792458/(sector["frequencyMhz"]*1e6)
        for point,observed in zip(layer["cellCenters"],layer["rssDbm"]):
            if observed is not None:
                distance=np.linalg.norm(np.array(point)-np.array([50,50,25]))
                expected=sector["txPowerDbm"]+20*np.log10(wavelength/(4*np.pi*distance))
                residual.append(observed-expected)
        self.assertGreater(len(residual),350)
        self.assertLess(abs(np.median(residual)),1.0)


if __name__=="__main__": unittest.main()
