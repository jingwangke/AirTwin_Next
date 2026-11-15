import unittest
import numpy as np
from radio_sampling import building_index, indoor_mask, refinement_samples, refine_missing, MAX_REFINEMENT_RAYS


class RadioSamplingTests(unittest.TestCase):
    def test_indoor_mask_keeps_courtyards_and_rooftops(self):
        geometry = {"type":"Polygon","coordinates":[
            [[0,0],[10,0],[10,10],[0,10],[0,0]],[[4,4],[4,6],[6,6],[6,4],[4,4]]]}
        index = building_index([{"geometry":geometry,"heightM":20}])
        centers = np.array([[[2,2,10],[5,5,10],[15,15,10],[0,2,10]]])
        self.assertEqual(indoor_mask(index, centers, 10).tolist(), [[True,False,False,True]])
        self.assertFalse(indoor_mask(index, centers, 20).any())

    def test_refinement_keeps_original_values_and_updates_complete_sector_vectors(self):
        rss = np.array([[[3.,0.,0.,0.]],[[1.,0.,0.,0.]]])
        sinr = rss.copy()
        retry_rss = np.array([[[30.,2.,4.,0.]],[[10.,5.,8.,0.]]])
        recovered = refine_missing(rss,sinr,retry_rss,retry_rss*2,np.array([[False,True,False,True]]))
        self.assertEqual(recovered.tolist(), [[False,True,False,False]])
        np.testing.assert_array_equal(rss, [[[3,2,0,0]],[[1,5,0,0]]])
        np.testing.assert_array_equal(sinr, [[[3,4,0,0]],[[1,10,0,0]]])

    def test_budget(self):
        self.assertEqual(refinement_samples(20_000,1,1),80_000)
        self.assertLessEqual(refinement_samples(20_000,32,5)*32*5,MAX_REFINEMENT_RAYS)
