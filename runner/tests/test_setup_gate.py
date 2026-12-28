"""Tests for the setup step in flow.gate.   python -m unittest tests.test_setup_gate"""
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import flow  # noqa: E402


class SetupGate(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        subprocess.run(["git", "init", "-q", self.d], check=True)

    def steps(self, project):
        ok, res = flow.gate(project, self.d)
        return ok, [r["step"] for r in res]

    def test_order(self):
        p = {"setup_cmd": "true", "build_cmd": "true", "test_cmd": "true"}
        self.assertEqual(self.steps(p), (True, ["setup", "build", "tests"]))

    def test_setup_failure_stops(self):
        p = {"setup_cmd": "false", "build_cmd": "true", "test_cmd": "true"}
        self.assertEqual(self.steps(p), (False, ["setup"]))

    def test_runs_once_until_changed(self):
        p = {"setup_cmd": "true", "build_cmd": "true"}
        self.assertEqual(self.steps(p)[1], ["setup", "build"])
        self.assertEqual(self.steps(p)[1], ["build"])
        p["setup_cmd"] = "echo hi"
        self.assertEqual(self.steps(p)[1], ["setup", "build"])

    def test_failed_setup_reruns(self):
        p = {"setup_cmd": "false"}
        self.steps(p)
        self.assertEqual(self.steps(p)[1], ["setup"])


if __name__ == "__main__":
    unittest.main()
