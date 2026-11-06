"""Run only in the explicitly selected native radio test suite; no skips."""
import importlib.metadata
from pathlib import Path
import re
import unittest


class RadioDependencyTests(unittest.TestCase):
    def test_installed_inventory_matches_constraints(self):
        def normalized(name): return re.sub(r"[-_.]+","-",name).lower()
        expected={}
        for line in Path(__file__).with_name("requirements-radio.lock").read_text().splitlines():
            if not line or line.startswith("#"): continue
            name,version=line.split("==")
            expected[normalized(name)]=version
        actual={normalized(d.metadata["Name"]):d.version for d in importlib.metadata.distributions()
                if normalized(d.metadata["Name"]) not in {"pip","setuptools","wheel"}}
        self.assertEqual(expected,actual)
