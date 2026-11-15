import io
import json
import struct
import unittest
import zipfile

from shapely.geometry import shape

from city_map import read_city_buildings


class TestCityMap(unittest.TestCase):
    def test_clip_duplicate_tiles_and_merge_roof_triangles(self):
        # Duplicated corner vertices are typical of rendered LoD1 triangles.
        vertices = [(0,0,25),(20,0,25),(20,20,25),(0,0,25),(20,20,25),(0,20,25),
                    (0,0,0),(20,0,0),(20,0,25)]
        tile = b"ATPNRM1\0" + struct.pack("<II",len(vertices),9)
        tile += b"".join(struct.pack("<fff",*p) for p in vertices)
        tile += struct.pack("<9I",*range(9))
        package = io.BytesIO()
        with zipfile.ZipFile(package,"w") as archive:
            archive.writestr("manifest.json",json.dumps({"format":"airtwin-city-map-v1","origin_wgs84":[0,0],
                "meters_per_longitude_degree":111320,"meters_per_latitude_degree":111320,
                "tiles":[{"id":"0_0"},{"id":"0_1"}]}))
            archive.writestr("tiles/0_0.bin",tile)
            archive.writestr("tiles/0_1.bin",tile)
        buildings,_ = read_city_buildings(package.getvalue(),{"originLongitude":5/111320,"originLatitude":0,"widthM":10,"lengthM":10})
        self.assertEqual(len(buildings),1)
        self.assertEqual(buildings[0]["heightM"],25)
        self.assertAlmostEqual(shape(buildings[0]["geometry"]).area,100)
        self.assertEqual(shape(buildings[0]["geometry"]).bounds,(0,0,10,10))


if __name__ == "__main__":
    unittest.main()
