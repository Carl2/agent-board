"""Tests for `board plot write/read/list`: NATS KV record, revisions, validation and no approval gate."""
import asyncio
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import nats  # noqa: E402
import runner  # noqa: E402

HERE = Path(__file__).resolve().parent
BOARD = [sys.executable, str(HERE.parent / "board.py")]
SCRIPT1 = "import matplotlib.pyplot as plt\nplt.plot([1, 2], [3, 4])\n"
SCRIPT2 = "import matplotlib.pyplot as plt\nplt.plot([1, 2], [5, 6])\n"


@unittest.skipUnless(shutil.which("nats-server"), "nats-server is not installed")
class BoardPlotTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        self.url = f"nats://127.0.0.1:{self.port}"
        self.server = subprocess.Popen(["nats-server", "-a", "127.0.0.1", "-p", str(self.port), "-js", "-sd", self.tmp.name],
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.nc = None

        async def ignore_connect_error(_error):
            pass

        for _ in range(50):
            try:
                self.nc = await nats.connect(self.url, allow_reconnect=False, connect_timeout=0.1,
                                             error_cb=ignore_connect_error)
                break
            except Exception:
                await asyncio.sleep(0.1)
        self.assertIsNotNone(self.nc, "NATS did not start")
        js = self.nc.jetstream()
        await runner.ensure_global_infra(js)
        await runner.ensure_project_infra(js, "t")
        projects = await js.key_value("projects")
        await projects.put("project.t", json.dumps({"name": "t", "repo": "/x", "base": "main", "context": ""}).encode())
        await projects.put("_active", b"t")
        self.boards = await js.key_value("boards_t")

    async def asyncTearDown(self):
        if self.nc:
            await self.nc.close()
        self.server.terminate()
        self.server.wait(timeout=10)
        self.tmp.cleanup()

    async def board(self, *args, stdin=""):
        env = {**os.environ, "NATS_URL": self.url, "BOARD_NS": "t", "BOARD_PROJECT": "t", "BOARD_AGENT": "general"}
        p = await asyncio.to_thread(subprocess.run, [*BOARD, *args], input=stdin, capture_output=True, text=True, env=env, timeout=60)
        return p.returncode, (p.stdout + p.stderr).strip()

    async def test_write_read_list_and_revisions(self):
        rc, out = await self.board("plot", "write", "measurement", "--title", "Temperature", stdin=SCRIPT1)
        self.assertEqual(rc, 0, out)
        self.assertIn("revision 1", out)
        rec = json.loads((await self.boards.get("plot.measurement")).value)
        self.assertEqual(rec["id"], "measurement")
        self.assertEqual(rec["title"], "Temperature")
        self.assertEqual(rec["rev"], 1)
        self.assertIn("plt.plot", rec["source"])
        self.assertEqual([r["rev"] for r in rec["revs"]], [1])

        rc, out = await self.board("plot", "read", "measurement")
        self.assertEqual(rc, 0, out)
        self.assertIn("plt.plot([1, 2], [3, 4])", out)

        rc, out = await self.board("plot", "list")
        self.assertEqual(rc, 0, out)
        self.assertIn("measurement", out)
        self.assertIn("rev 1", out)
        self.assertIn("Temperature", out)

        # same source again: no new revision
        rc, out = await self.board("plot", "write", "measurement", "--title", "Temperature", stdin=SCRIPT1)
        self.assertEqual(rc, 0, out)
        self.assertIn("unchanged", out)
        rec = json.loads((await self.boards.get("plot.measurement")).value)
        self.assertEqual(rec["rev"], 1)

        # changed source: revision 2 keeps both revisions
        rc, out = await self.board("plot", "write", "measurement", stdin=SCRIPT2)
        self.assertEqual(rc, 0, out)
        self.assertIn("revision 2", out)
        rec = json.loads((await self.boards.get("plot.measurement")).value)
        self.assertEqual(rec["rev"], 2)
        self.assertEqual([r["rev"] for r in rec["revs"]], [1, 2])
        self.assertIn("plt.plot([1, 2], [3, 4])", rec["revs"][0]["source"])
        self.assertIn("plt.plot([1, 2], [5, 6])", rec["revs"][1]["source"])
        # metadata not repeated is kept, and the record has an updated timestamp
        self.assertEqual(rec["title"], "Temperature")
        self.assertIsInstance(rec["ts"], int)

        rc, out = await self.board("plot", "read", "measurement", "--rev", "1")
        self.assertEqual(rc, 0, out)
        self.assertIn("plt.plot([1, 2], [3, 4])", out)
        rc, out = await self.board("plot", "read", "measurement", "--rev", "2")
        self.assertEqual(rc, 0, out)
        self.assertIn("plt.plot([1, 2], [5, 6])", out)
        rc, out = await self.board("plot", "read", "measurement", "--rev", "9")
        self.assertEqual(rc, 1, out)
        self.assertIn("no plot 'measurement' revision 9", out)

        rc, out = await self.board("plot", "read", "missing")
        self.assertEqual(rc, 1, out)
        self.assertIn("no plot 'missing'", out)

    async def test_validation(self):
        rc, out = await self.board("plot", "write", "bad id!", stdin=SCRIPT1)
        self.assertEqual(rc, 1, out)
        self.assertIn("letters, digits, - and _", out)

        rc, out = await self.board("plot", "write", "empty", stdin="  \n\n")
        self.assertEqual(rc, 1, out)
        self.assertIn("empty", out)

        big = "x = 1\n" * 11_000
        rc, out = await self.board("plot", "write", "big", stdin=big)
        self.assertEqual(rc, 1, out)
        self.assertIn("too long", out)

        rc, out = await self.board("plot", "list")
        self.assertEqual(rc, 0, out)
        self.assertIn("(no plots)", out)
        try:
            keys = await self.boards.keys()
        except Exception:
            keys = []
        self.assertEqual(keys, [])

    async def test_delete(self):
        await self.board("plot", "write", "a", stdin=SCRIPT1)
        await self.board("plot", "write", "b", stdin=SCRIPT1)
        rc, out = await self.board("plot", "delete", "a")
        self.assertEqual(rc, 0, out)
        self.assertIn("deleted plot 'a'", out)
        with self.assertRaises(Exception):
            await self.boards.get("plot.a")
        rc, out = await self.board("plot", "list")
        self.assertNotIn("a  rev", out)
        self.assertIn("b  rev", out)
        rc, out = await self.board("plot", "read", "a")
        self.assertEqual(rc, 1, out)
        self.assertIn("no plot 'a'", out)
        rc, out = await self.board("plot", "delete", "a")
        self.assertEqual(rc, 1, out)
        self.assertIn("no plot 'a'", out)

    async def test_plots_do_not_block_ready(self):
        await self.board("write", "spec", stdin="GOAL: test\n")
        rc, out = await self.board("plot", "write", "measurement", stdin=SCRIPT1)
        self.assertEqual(rc, 0, out)
        rc, out = await self.board("ready")
        self.assertEqual(rc, 0, out)
        self.assertIn("marked ready", out)
        # writing a plot never creates a design approval state
        with self.assertRaises(Exception):
            await self.boards.get("design.state")


if __name__ == "__main__":
    unittest.main()
