import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from process_runner import child_environment, compute_input, supervise


class ProcessRunnerTests(unittest.TestCase):
    def run_child(self, code, heartbeat=lambda progress: {}, **kwargs):
        with tempfile.TemporaryDirectory() as folder:
            command = [sys.executable, "-c", code, folder]
            return supervise(folder, heartbeat, command=command, heartbeat_interval=0.03, **kwargs)

    def test_allowlist_excludes_current_and_future_credentials(self):
        source = {"PATH":"/bin", "WORKER_SECRET":"secret", "REDIS_PASSWORD":"secret",
                  "AWS_ACCESS_KEY_ID":"secret", "NEW_SERVICE_TOKEN":"secret", "PYTHONPATH":"untrusted"}
        result = child_environment(source)
        self.assertEqual(result.pop("PATH"), "/bin")
        self.assertTrue(set(result) <= {"HOME","MPLCONFIGDIR","XDG_CACHE_HOME"})
        self.assertNotIn("secret", json.dumps(result))

    def test_payload_excludes_lease_and_owner_metadata(self):
        job = {"id":"job", "leaseToken":"secret", "kind":"VALIDATE_SCENE", "options":{},
               "snapshot":{"id":"scene", "version":1, "content_sha256":"hash", "document":{}, "owner":1}}
        result = compute_input(job)
        self.assertNotIn("secret", json.dumps(result))
        self.assertNotIn("owner", result["snapshot"])

    def test_success_utf8_result(self):
        result = self.run_child("import pathlib,sys; pathlib.Path(sys.argv[1], 'result.json').write_bytes('{\"name\":\"建筑\"}'.encode('utf-8'))")
        self.assertEqual(result, ("SUCCEEDED", {"name":"建筑"}, None))

    def test_native_crash_is_failed(self):
        self.assertEqual(self.run_child("import os; os._exit(139)")[0], "FAILED")

    def test_missing_result_is_failed_not_retried(self):
        state, result, error = self.run_child("pass")
        self.assertEqual(state, "FAILED")
        self.assertIsNone(result)
        self.assertIn("invalid", error)

    def test_invalid_results(self):
        for content in ('[]', '{"x":NaN}', '{"x":Infinity}', 'invalid'):
            with self.subTest(content=content):
                code = f"import pathlib,sys; pathlib.Path(sys.argv[1], 'result.json').write_text({content!r})"
                self.assertEqual(self.run_child(code)[0], "FAILED")

    def test_oversized_result(self):
        code = "import pathlib,sys; pathlib.Path(sys.argv[1], 'result.json').write_bytes(b' '*8000001)"
        self.assertEqual(self.run_child(code)[0], "FAILED")

    def test_timeout_terminates_real_process(self):
        start = time.monotonic()
        result = self.run_child("import time; time.sleep(30)", timeout=0.15)
        self.assertEqual(result[0], "FAILED")
        self.assertIn("timeout", result[2])
        self.assertLess(time.monotonic()-start, 5)

    def test_cancel_precedes_success(self):
        self.assertEqual(self.run_child("import time; time.sleep(30)", heartbeat=lambda p:{"cancelRequested":True}),
                         ("CANCELLED", None, None))

    def test_lease_loss_propagates_and_kills_process(self):
        def heartbeat(progress):
            raise RuntimeError("lease lost")
        start = time.monotonic()
        with self.assertRaisesRegex(RuntimeError, "lease lost"):
            self.run_child("import time; time.sleep(30)", heartbeat=heartbeat)
        self.assertLess(time.monotonic()-start, 5)

    def test_malformed_events_cannot_crash_parent(self):
        code = "import sys,time; print('[]'); print('{\"progress\":\"oops\"}'); print('{\"progress\":NaN}'); print('x'*20000); print('{\"error\":\"expected failure\"}'); sys.exit(1)"
        self.assertEqual(self.run_child(code), ("FAILED", None, "expected failure"))

    def test_progress_is_monotonic_and_bounded(self):
        seen=[]
        code = "import time; print('{\"progress\":90}',flush=True); time.sleep(.15); print('{\"progress\":10}',flush=True); time.sleep(.15); print('{\"progress\":200}',flush=True); time.sleep(.15)"
        self.run_child(code, heartbeat=lambda value: seen.append(value) or {})
        self.assertEqual(seen, sorted(seen))
        self.assertIn(99, seen)

    @unittest.skipUnless(os.name == "posix", "Linux worker process-group lifecycle")
    def test_cancel_kills_descendants(self):
        with tempfile.TemporaryDirectory() as folder:
            marker = Path(folder, "survived")
            descendant = f"import pathlib,time; time.sleep(.7); pathlib.Path({str(marker)!r}).touch()"
            code = f"import subprocess,sys,time; subprocess.Popen([sys.executable,'-c',{descendant!r}]); time.sleep(30)"
            supervise(folder, lambda p:{}, command=[sys.executable,"-c",code], timeout=.25)
            time.sleep(.8)
            self.assertFalse(marker.exists())


if __name__ == "__main__":
    unittest.main()
