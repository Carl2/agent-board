"""Tests for the external diff review."""
import asyncio
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import ext_diff  # noqa: E402
import projects  # noqa: E402
import runner  # noqa: E402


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

    def test_refresh_review_after_revert(self):
        res = ext_diff.review_task(self.repo, "task", "main", self.make_tool('cp "$old/a.txt" "$new/a.txt"'))
        self.assertEqual(res["edited"], 1)
        review = ext_diff.refresh_review(self.repo, "task", "main")
        self.assertEqual(review["diff"], "")
        self.assertEqual(review["stat"], "")
        self.assertEqual([c["subject"] for c in review["commits"]], ["reviewer edit: 1 file(s)", "work"])
        self.assertEqual(review["commits"][0]["author"], "Reviewer")
        git(self.repo, "merge", "--no-ff", "-qm", "approve", "task")
        self.assertEqual(git(self.repo, "show", "HEAD:a.txt"), "one")

    def test_refresh_review_uses_merge_base_and_caps_diff(self):
        (self.repo / "other.txt").write_text("feature-only\n")
        git(self.repo, "add", "other.txt")
        git(self.repo, "commit", "-qm", "feature work")
        with patch.object(ext_diff, "MAX_DIFF", 10):
            review = ext_diff.refresh_review(self.repo, "task", "main")
        self.assertEqual([c["subject"] for c in review["commits"]], ["work"])
        self.assertEqual(review["diff"], git(self.repo, "diff", "main...task")[:10] + "\n… [diff cut]")
        self.assertIn("a.txt", review["stat"])
        self.assertNotIn("other.txt", review["stat"])

    def test_review_op_updates_record_after_edit(self):
        class MemoryKV:
            def __init__(self, data):
                self.data = {key: json.dumps(value).encode() for key, value in data.items()}

            async def get(self, key):
                return SimpleNamespace(value=self.data[key])

            async def put(self, key, value):
                self.data[key] = value

        async def run():
            clone = self.tmp / "ns" / "general" / "repo"
            clone.parent.mkdir(parents=True)
            self.repo.rename(clone)
            task = {"branch": "task", "base": "main"}
            original = {"task": "T1", "feature": "main", "gate": {"ok": True}, "round": 2,
                        "commits": [], "stat": "stale", "diff": "stale"}
            boards = MemoryKV({"task.T1": task, "review.T1": original})
            js = SimpleNamespace(key_value=AsyncMock(return_value=boards))
            project = {"external_diff_cmd": self.make_tool('cp "$old/a.txt" "$new/a.txt"')}
            with patch.object(runner, "get_project", AsyncMock(return_value=project)), \
                 patch.object(runner, "project_ns", AsyncMock(return_value="ns")), \
                 patch.object(runner, "workdir", return_value=self.tmp):
                result = await runner.ext_diff_op(js, {}, "review", {"project": "p", "task": "T1"})
            self.assertEqual(result["edited"], 1)
            review = json.loads(boards.data["review.T1"])
            self.assertEqual(review["diff"], "")
            self.assertEqual(review["stat"], "")
            self.assertEqual(review["commits"][0]["subject"], "reviewer edit: 1 file(s)")
            for key in ("task", "feature", "gate", "round"):
                self.assertEqual(review[key], original[key])

        asyncio.run(run())

    def test_review_op_skips_refresh_when_no_edits_or_failure(self):
        async def run():
            clone = self.tmp / "ns" / "general" / "repo"
            clone.parent.mkdir(parents=True)
            self.repo.rename(clone)
            boards = SimpleNamespace(get=AsyncMock(return_value=SimpleNamespace(
                value=json.dumps({"branch": "task", "base": "main"}).encode())), put=AsyncMock())
            js = SimpleNamespace(key_value=AsyncMock(return_value=boards))
            with patch.object(runner, "get_project", AsyncMock(return_value={"name": "p"})), \
                 patch.object(runner, "project_ns", AsyncMock(return_value="ns")), \
                 patch.object(runner, "workdir", return_value=self.tmp), \
                 patch.object(ext_diff, "review_task", side_effect=[
                     {"ok": True, "edited": 0, "files": []}, {"ok": False, "error": "failed"}]):
                for expected_ok in (True, False):
                    result = await runner.ext_diff_op(js, {}, "review", {"project": "p", "task": "T1"})
                    self.assertEqual(result["ok"], expected_ok)
            self.assertEqual(boards.get.await_count, 2)
            boards.put.assert_not_awaited()

        asyncio.run(run())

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
