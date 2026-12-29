"""Tests for native edit."""
import asyncio
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import native_edit  # noqa: E402
import projects  # noqa: E402
import runner  # noqa: E402


def git(repo, *a):
    return subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@x", *a],
                          capture_output=True, text=True, check=True).stdout.strip()


class NativeEditTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.repo = self.tmp / "repo"
        subprocess.run(["git", "init", "-q", "-b", "main", str(self.repo)], check=True)
        (self.repo / "d").mkdir()
        (self.repo / "d/a.txt").write_text("one\n")
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "-qm", "init")
        git(self.repo, "branch", "feat")
        self.tool = self.tmp / "tool.sh"

    def make_tool(self, body):
        self.tool.write_text("#!/bin/sh\n" + body + "\n")
        self.tool.chmod(0o755)
        return str(self.tool)

    def count(self):
        return int(git(self.repo, "rev-list", "--count", "feat"))

    def test_edit_committed_with_placeholder_and_append(self):
        for cmd in (self.make_tool('echo x >> "$1"') + " '{file}'", self.make_tool('echo x >> "$1"')):
            before = self.count()
            res = native_edit.edit_file(self.repo, "feat", "d/a.txt", cmd)
            self.assertEqual(res, {"ok": True, "edited": 1})
            self.assertEqual(self.count(), before + 1)
        self.assertEqual(git(self.repo, "show", "feat:d/a.txt"), "one\nx\nx")
        self.assertEqual(git(self.repo, "show", "main:d/a.txt"), "one")

    def test_no_change_no_commit(self):
        res = native_edit.edit_file(self.repo, "feat", "d/a.txt", self.make_tool("true"))
        self.assertEqual(res, {"ok": True, "edited": 0})
        self.assertEqual(self.count(), 1)

    def test_errors(self):
        self.assertIn("No native editor", native_edit.edit_file(self.repo, "feat", "d/a.txt", " ")["error"])
        self.assertFalse(native_edit.edit_file(self.repo, "feat", "nope", "true")["ok"])

    def test_config(self):
        with tempfile.TemporaryDirectory() as d, patch.dict(os.environ, {"XDG_CONFIG_HOME": d}):
            with patch.object(projects, "config_file", return_value=Path(d) / "c.json"):
                projects.set_config_key("native_edit_cmd", "g")
                self.assertEqual(projects.effective_edit_cmd({"native_edit_cmd": "mine"}), "mine")
                self.assertEqual(projects.effective_edit_cmd({"native_edit_cmd": ""}), "g")
                with self.assertRaises(ValueError):
                    projects.prepare({"kind": "work", "name": "x", "repo": str(self.tmp / "r2"),
                                      "native_edit_cmd": 3})

    def test_op(self):
        async def run():
            clone = self.tmp / "ns" / "general" / "repo"
            clone.parent.mkdir(parents=True)
            self.repo.rename(clone)
            project = {"native_edit_cmd": self.make_tool('echo y >> "$1"')}
            with patch.object(runner, "get_project", AsyncMock(return_value=project)), \
                 patch.object(runner, "project_ns", AsyncMock(return_value="ns")), \
                 patch.object(runner, "workdir", return_value=self.tmp):
                res = await runner.ext_diff_op(SimpleNamespace(), {}, "edit",
                                               {"project": "p", "branch": "feat", "path": "d/a.txt"})
            self.assertEqual(res, {"ok": True, "edited": 1})

        asyncio.run(run())
        with tempfile.TemporaryDirectory() as d, patch.object(projects, "config_file", return_value=Path(d) / "c.json"):
            async def gs():
                await runner.ext_diff_op(None, {}, "set", {"native_edit_cmd": " ed "})
                return await runner.ext_diff_op(None, {}, "get", {})
            self.assertEqual(asyncio.run(gs())["native_edit_cmd"], "ed")


if __name__ == "__main__":
    unittest.main()
