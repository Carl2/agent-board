"""board fix start/commit/merge against a temp repo."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import board  # noqa: E402
import flow  # noqa: E402
from nats.js.errors import KeyNotFoundError  # noqa: E402


def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, check=True).stdout.strip()


class KV:
    def __init__(self):
        self.d = {}

    async def get(self, key):
        if key not in self.d:
            raise KeyNotFoundError()
        return type("E", (), {"value": self.d[key]})

    async def put(self, key, value):
        self.d[key] = value


class FixCmd(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        env = patch.dict(os.environ, {"BOARD_WORKDIR": str(root / "w")})
        env.start()
        self.addCleanup(env.stop)
        self.repo = flow.general_repo("t")
        self.repo.mkdir(parents=True)
        git(self.repo, "init", "-q", "-b", "feature/x")
        git(self.repo, "config", "user.email", "a@b")
        git(self.repo, "config", "user.name", "a")
        (self.repo / "a.txt").write_text("a\n")
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "-q", "-m", "init")
        self.kv = KV()
        self.ctx = flow.Ctx(None, None, "t", "general", {"name": "t", "repo": "x", "base": "main"}, self.kv, None)

        async def chat(*a, **k):
            pass
        self.ctx.chat = chat
        self.kv.d["run"] = json.dumps({"feature": "feature/x", "base": "main", "status": "delivered"}).encode()

    async def test_flow_success(self):
        self.assertEqual(await flow.fix_start(self.ctx, "typo"), 0)
        self.assertEqual(git(self.repo, "rev-parse", "--abbrev-ref", "HEAD"), "fix/typo")
        task = await self.ctx.get("task.Ftypo")
        self.assertEqual((task["status"], task["owner"], task["branch"]), ("in_progress", "general", "fix/typo"))
        (self.repo / "a.txt").write_text("b\n")
        self.assertEqual(await flow.fix_commit(self.ctx, "typo", "fix typo"), 0)
        self.assertEqual((await self.ctx.get("task.Ftypo"))["status"], "in_review")
        with patch.object(flow, "gate", lambda p, c: (True, [])):
            self.assertEqual(await flow.fix_merge(self.ctx, "typo"), 0)
        self.assertEqual((await self.ctx.get("task.Ftypo"))["status"], "merged")
        self.assertEqual(git(self.repo, "rev-parse", "--abbrev-ref", "HEAD"), "feature/x")
        self.assertEqual((self.repo / "a.txt").read_text(), "b\n")

    async def test_merge_rolls_back_on_gate_failure(self):
        await flow.fix_start(self.ctx, "bad")
        (self.repo / "a.txt").write_text("bad\n")
        await flow.fix_commit(self.ctx, "bad", "bad")
        git(self.repo, "checkout", "-q", "feature/x")
        before = git(self.repo, "rev-parse", "HEAD")
        res = [{"step": "test", "ok": False, "cmd": "t", "tail": "boom"}]
        with patch.object(flow, "gate", lambda p, c: (False, res)):
            self.assertEqual(await flow.fix_merge(self.ctx, "bad"), 1)
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), before)
        self.assertEqual((await self.ctx.get("task.Fbad"))["status"], "in_review")

    async def test_commit_refuses_wrong_branch_and_big_fix(self):
        self.assertEqual(await flow.fix_commit(self.ctx, "x", "m"), 1)
        await flow.fix_start(self.ctx, "big")
        for i in range(6):
            (self.repo / f"f{i}.txt").write_text("x")
        self.assertEqual(await flow.fix_commit(self.ctx, "big", "m"), 1)
        self.assertEqual((await self.ctx.get("task.Fbig"))["status"], "in_progress")

    def test_cli_parse(self):
        with patch.object(sys, "argv", ["board", "fix", "commit", "n", "-m", "msg"]):
            a = board.parse()
        self.assertEqual((a.cmd, a.action, a.name, a.message), ("fix", "commit", "n", "msg"))
        self.assertIn("fix", board.FLOW_COMMANDS)


if __name__ == "__main__":
    unittest.main()
