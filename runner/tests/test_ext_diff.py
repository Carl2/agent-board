"""Tests for the external diff review."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import ext_diff  # noqa: E402
import projects  # noqa: E402


def git(repo, *a):
    return subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@x", *a],
                          capture_output=True, text=True, check=True).stdout.strip()


class ExtDiffTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.repo = self.tmp / "repo"
        subprocess.run(["git", "init", "-q", "-b", "main", str(self.repo)], check=True)
        (self.repo / "a.txt").write_text("one\n")
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "-qm", "init")
        git(self.repo, "checkout", "-qb", "task")
        (self.repo / "a.txt").write_text("two\n")
        git(self.repo, "commit", "-qam", "work")
        git(self.repo, "checkout", "-q", "main")
        self.tool = self.tmp / "tool.sh"

    def make_tool(self, body):
        self.tool.write_text("#!/bin/sh\nold=$1\nnew=$2\n" + body + "\n")
        self.tool.chmod(0o755)
        return f"{self.tool} '{{old}}' '{{new}}'"

    def count(self):
        return int(git(self.repo, "rev-list", "--count", "main..task"))

    def test_edit_is_committed(self):
        cmd = self.make_tool('grep -q one "$old/a.txt" && echo edited > "$new/a.txt"')
        res = ext_diff.review_task(self.repo, "task", "main", cmd)
        self.assertEqual((res["ok"], res["edited"]), (True, 1))
        self.assertEqual(self.count(), 2)
        self.assertEqual(git(self.repo, "show", "task:a.txt"), "edited")
        self.assertIn("reviewer edit", git(self.repo, "log", "-1", "--format=%s", "task"))

    def test_no_edit_no_commit(self):
        res = ext_diff.review_task(self.repo, "task", "main", self.make_tool("true"))
        self.assertEqual(res["edited"], 0)
        self.assertEqual(self.count(), 1)

    def test_empty_cmd_is_error(self):
        res = ext_diff.review_task(self.repo, "task", "main", "  ")
        self.assertFalse(res["ok"])
        self.assertIn("command", res["error"])

    def test_project_override_beats_global(self):
        cfg = self.tmp / "config.json"
        with patch.object(projects, "config_file", lambda: cfg):
            self.assertEqual(projects.effective_diff_cmd({}), "")
            projects.set_config_key("external_diff_cmd", "global")
            self.assertEqual(projects.effective_diff_cmd({}), "global")
            self.assertEqual(projects.effective_diff_cmd({"external_diff_cmd": "mine"}), "mine")
            self.assertEqual(projects.effective_diff_cmd({"external_diff_cmd": ""}), "global")


if __name__ == "__main__":
    unittest.main()
