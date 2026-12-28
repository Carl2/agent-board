"""Tests for setup_chat.py with a stubbed agent.   python -m unittest tests.test_setup_chat"""
import asyncio
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import setup_chat  # noqa: E402


def sh(*a, cwd=None):
    subprocess.run(a, cwd=cwd, check=True, capture_output=True)


class SetupChatTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = os.path.join(self.tmp.name, "repo")
        sh("git", "init", "-b", "main", self.repo)
        sh("git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-m", "x", cwd=self.repo)

    def tearDown(self):
        self.tmp.cleanup()

    def test_reply_and_commands(self):
        seen = {}

        async def agent(model, cwd, prompt):
            seen.update(cwd=cwd, prompt=prompt)
            return 'It works.\n```json\n{"setup_cmd": "uv sync", "build_cmd": "", "test_cmd": "pytest", "x": "y"}\n```'

        req = {"message": "find it", "history": [{"role": "user", "text": "hi"}], "current": {}}
        res = asyncio.run(setup_chat.handle(self.tmp.name, "ns", {"repo": self.repo, "base": "main"}, req, "m", agent))
        self.assertEqual(res, {"ok": True, "reply": "It works.", "commands": {"setup_cmd": "uv sync", "test_cmd": "pytest"}})
        self.assertIn("Human: hi", seen["prompt"])
        self.assertEqual(seen["cwd"], setup_chat.scratch_path(self.tmp.name, "ns"))
        self.assertNotIn("general", str(seen["cwd"]))
        # second call reuses the clone and resets it
        open(os.path.join(seen["cwd"], "junk"), "w").write("1")
        asyncio.run(setup_chat.handle(self.tmp.name, "ns", {"repo": self.repo, "base": "main"}, req, "m", agent))
        self.assertFalse(os.path.exists(os.path.join(seen["cwd"], "junk")))

    def test_unsaved_project_and_others(self):
        seen = {}

        async def agent(model, cwd, prompt):
            seen.update(prompt=prompt)
            return "ok"

        others = [{"name": "o", "repo": "/r/o", "setup_cmd": "uv sync", "build_cmd": "make", "test_cmd": "pytest"}]
        req = {"message": "hi", "repo": self.repo}
        res = asyncio.run(setup_chat.handle(self.tmp.name, "ns", None, req, "m", agent, others=others))
        self.assertTrue(res["ok"])
        self.assertIn("name=o, repo=/r/o, setup_cmd=uv sync, build_cmd=make, test_cmd=pytest", seen["prompt"])
        self.assertIn("only in the scratch clone", seen["prompt"])
        res = asyncio.run(setup_chat.handle(self.tmp.name, "ns", None, {"message": "hi"}, "m", agent))
        self.assertFalse(res["ok"])

    def test_no_json(self):
        self.assertEqual(setup_chat.parse_reply("plain"), ("plain", {}))

    def test_empty_message(self):
        res = asyncio.run(setup_chat.handle(self.tmp.name, "ns", {"repo": self.repo}, {"message": " "}, "m"))
        self.assertFalse(res["ok"])


if __name__ == "__main__":
    unittest.main()
