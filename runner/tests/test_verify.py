"""Tests for project verification and the verification operation."""
import asyncio
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import flow  # noqa: E402
import runner  # noqa: E402
import verify_op  # noqa: E402


class VerifyTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo = Path(self.tmp.name) / "source"
        subprocess.run(["git", "init", "-q", "-b", "main", str(self.repo)], check=True)
        (self.repo / "tracked").write_text("original")
        subprocess.run(["git", "-C", str(self.repo), "add", "tracked"], check=True)
        subprocess.run(["git", "-C", str(self.repo), "-c", "user.name=test", "-c", "user.email=test@example.com",
                        "commit", "-qm", "initial"], check=True)
        self.project = {"repo": str(self.repo), "base": "main", "setup_cmd": "echo setup >> steps",
                        "build_cmd": "echo build >> steps", "test_cmd": "echo tests >> steps"}

    def test_order_and_setup_stamp(self):
        ok, results = flow.verify(self.repo, self.project)
        self.assertTrue(ok)
        self.assertEqual([r["step"] for r in results], ["setup", "build", "tests"])
        self.assertEqual((self.repo / "steps").read_text().splitlines(), ["setup", "build", "tests"])
        self.assertEqual([r["step"] for r in flow.verify(self.repo, self.project)[1]], ["build", "tests"])
        self.project["setup_cmd"] = "echo changed >> steps"
        self.assertEqual([r["step"] for r in flow.verify(self.repo, self.project)[1]], ["setup", "build", "tests"])

    def test_stops_on_each_failure_and_retries_setup(self):
        for failing in ("setup", "build", "tests"):
            with self.subTest(failing=failing):
                # Each run has a distinct setup command so its stamp does not skip setup.
                project = {"setup_cmd": f"echo {failing} > /dev/null", "build_cmd": "true", "test_cmd": "true"}
                project[{"setup": "setup_cmd", "build": "build_cmd", "tests": "test_cmd"}[failing]] = "echo error; false"
                ok, results = flow.verify(self.repo, project)
                self.assertFalse(ok)
                self.assertEqual(results[-1]["step"], failing)
                self.assertEqual(len(results), ("setup", "build", "tests").index(failing) + 1)
                self.assertIn("error", results[-1]["tail"])
                if failing == "setup":
                    self.assertEqual(flow.verify(self.repo, project)[1][0]["step"], "setup")

    def test_gate_delegates_to_verify(self):
        with patch.object(flow, "verify", return_value=(True, [])) as verify:
            self.assertEqual(flow.gate(self.project, self.repo), (True, []))
            verify.assert_called_once_with(self.repo, self.project)

    def test_fresh_clone_each_time_and_source_untouched(self):
        (self.repo / "tracked").write_text("uncommitted")
        self.project.update(setup_cmd="test ! -e steps && echo setup > steps",
                            build_cmd="test \"$(cat tracked)\" = original && echo build >> steps",
                            test_cmd="cat steps")
        root = Path(self.tmp.name) / "scratch"
        for _ in range(2):
            res = asyncio.run(verify_op.handle(root, self.project))
            self.assertTrue(res["ok"], res)
            self.assertEqual(res["step"], "tests")
            self.assertIn("setup\nbuild", res["output"])
            self.assertEqual(list(root.iterdir()), [])
        self.assertEqual((self.repo / "tracked").read_text(), "uncommitted")
        self.assertFalse((self.repo / "steps").exists())

    def test_operation_failure_and_empty_commands(self):
        self.project.update(setup_cmd="echo no; false", build_cmd="echo never", test_cmd="echo never")
        root = Path(self.tmp.name) / "scratch"
        res = asyncio.run(verify_op.handle(root, self.project))
        self.assertEqual(res["step"], "setup")
        self.assertFalse(res["ok"])
        self.assertIn("no", res["output"])
        self.assertNotIn("never", res["output"])
        self.project.update(setup_cmd="", build_cmd="", test_cmd="")
        self.assertEqual(asyncio.run(verify_op.handle(root, self.project)), {"ok": True, "step": None, "output": ""})
        self.project["repo"] = str(root / "missing")
        self.assertEqual(asyncio.run(verify_op.handle(root, self.project))["step"], "clone")

    def test_operation_returns_full_output(self):
        self.project.update(setup_cmd="", build_cmd="printf '%04000d' 0", test_cmd="")
        res = asyncio.run(verify_op.handle(Path(self.tmp.name) / "scratch", self.project))
        self.assertTrue(res["ok"])
        self.assertEqual(res["output"], "[build] " + "0" * 4000)

    def test_nats_operation_dispatch(self):
        project = dict(self.project)

        class KV:
            async def get(self, key):
                if key != "project.demo":
                    raise KeyError(key)
                return type("Entry", (), {"value": json.dumps(project).encode()})()

        class JS:
            async def key_value(self, name):
                return KV()

        class NC:
            async def subscribe(self, subject, cb):
                self.cb = cb

        class Msg:
            subject = "ops.project.verify"
            data = b'{"project":"demo"}'

            async def respond(self, data):
                self.response = json.loads(data)
                self.done.set()

        async def run():
            nc, msg = NC(), Msg()
            msg.done = asyncio.Event()
            await runner.serve_ops(nc, JS(), {"workdir": self.tmp.name})
            await nc.cb(msg)
            await asyncio.wait_for(msg.done.wait(), 10)
            return msg.response

        res = asyncio.run(run())
        self.assertTrue(res["ok"], res)
        self.assertEqual(res["step"], "tests")


if __name__ == "__main__":
    unittest.main()
