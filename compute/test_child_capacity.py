"""Run the real child entry point with a synthetic engine, without RF computation."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


class ChildCapacityTests(unittest.TestCase):
    def run_child(self, size):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ('child.py', 'radio_limits.py', 'radio_limits.json'):
                shutil.copyfile(Path(__file__).with_name(name), root / name)
            (root / 'engine.py').write_text(
                f"def execute(*args, **kwargs): return {{'payload': 'x' * {size}}}", encoding='utf-8')
            (root / 'job.json').write_text(json.dumps({'kind': 'RADIO_MAP'}), encoding='utf-8')
            result = subprocess.run([sys.executable, str(root / 'child.py'), str(root)],
                                    capture_output=True, text=True, timeout=30)
            size = (root / 'result.json').stat().st_size if (root / 'result.json').exists() else 0
            return result, size

    def test_result_above_old_file_limit(self):
        result, size = self.run_child(10_000_000)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertGreater(size, 9_000_000)

    def test_result_above_shared_limit_rejected(self):
        result, size = self.run_child(32_000_001)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Result exceeds 32000000 bytes', result.stdout)
        self.assertEqual(size, 0)
