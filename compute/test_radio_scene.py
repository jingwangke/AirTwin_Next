from collections import Counter
import tempfile
import unittest
from pathlib import Path
from xml.etree import ElementTree
import numpy as np
from shapely.geometry import Polygon, MultiPolygon, mapping
from radio_scene import extrude_geometry, export_scene


class RadioSceneTests(unittest.TestCase):
    def audit(self, polygon, height=10):
        vertices, faces = extrude_geometry(mapping(polygon), height)
        edges = Counter()
        volume = 0
        roof_area = 0
        for face in faces:
            points = [np.array(vertices[i]) for i in face]
            volume += np.dot(points[0], np.cross(points[1], points[2]))/6
            for a, b in zip(face, face[1:]+face[:1]):
                edges[(a,b)] += 1
            if all(p[2] == height for p in points):
                triangle = Polygon([p[:2] for p in points])
                self.assertTrue(polygon.covers(triangle))
                roof_area += triangle.area
        self.assertAlmostEqual(roof_area, polygon.area)
        self.assertAlmostEqual(volume, polygon.area*height)
        for (a,b), count in edges.items():
            self.assertEqual(count, 1)
            self.assertEqual(edges[(b,a)], 1)

    def test_rectangle(self):
        self.audit(Polygon([(0,0),(10,0),(10,10),(0,10)]))

    def test_concave_roof(self):
        self.audit(Polygon([(0,0),(10,0),(10,3),(3,3),(3,10),(0,10)]))

    def test_courtyard_not_filled(self):
        self.audit(Polygon([(0,0),(10,0),(10,10),(0,10)], [[(3,3),(7,3),(7,7),(3,7)]]))

    def test_multipolygon_and_reversed_winding(self):
        self.audit(MultiPolygon([Polygon([(0,0),(0,2),(2,2),(2,0)]), Polygon([(5,5),(7,5),(7,7),(5,7)])]))

    def test_invalid_geometry_rejected(self):
        with self.assertRaises(ValueError):
            extrude_geometry(mapping(Polygon([(0,0),(10,10),(0,10),(10,0)])), 10)

    def test_export_empty_scene_has_no_empty_mesh(self):
        with tempfile.TemporaryDirectory() as folder:
            path = export_scene(folder, [], {"widthM":100,"lengthM":100})
            xml = ElementTree.parse(path)
            self.assertEqual(len(xml.findall("shape")), 1)
            self.assertFalse(Path(folder,"buildings.ply").exists())

    def test_job_exports_are_separate(self):
        with tempfile.TemporaryDirectory() as root:
            building = {"geometry":mapping(Polygon([(0,0),(2,0),(2,2),(0,2)])),"heightM":10}
            a = export_scene(Path(root,"a"), [building], {"widthM":10,"lengthM":10})
            before = a.with_name("buildings.ply").read_bytes()
            building["heightM"] = 30
            b = export_scene(Path(root,"b"), [building], {"widthM":10,"lengthM":10})
            self.assertEqual(before, a.with_name("buildings.ply").read_bytes())
            self.assertNotEqual(before, b.with_name("buildings.ply").read_bytes())


if __name__ == "__main__":
    unittest.main()
