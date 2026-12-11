"""Work project creation, configuration and review policy."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import board  # noqa: E402
import flow  # noqa: E402
import projects  # noqa: E402
import runner  # noqa: E402


def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, check=True).stdout.strip()


class MemoryKV:
    def __init__(self):
        self.data = {"_active": b"another"}

    async def get(self, key):
        return SimpleNamespace(value=self.data[key])

    async def put(self, key, value):
        self.data[key] = value


class WorkProjects(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        self.env = patch.dict(os.environ, {"HOME": str(self.home)}, clear=False)
        self.env.start()
        self.addCleanup(self.env.stop)
        os.environ.pop("AGENT_BOARD_WORK_DIR", None)

    def config(self, root):
        path = self.home / ".config/agent-board/config.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"work_dir": root}))

    def test_work_root_precedence_and_tilde_expansion(self):
        self.assertEqual(projects.work_root(), self.home / "git/work")
        self.config("~/configured")
        self.assertEqual(projects.work_root(), self.home / "configured")
        os.environ["AGENT_BOARD_WORK_DIR"] = "~/override"
        self.assertEqual(projects.work_root(), self.home / "override")

    async def test_cli_add_work_creates_cloneable_repo_and_initial_commit(self):
        os.environ["AGENT_BOARD_WORK_DIR"] = str(self.home / "work")
        with patch.object(sys, "argv", ["board", "project", "add", "matrix", "--work"]):
            args = board.parse()
        kv = MemoryKV()
        self.assertEqual(await board.project_cmd(None, kv, args), 0)
        rec = json.loads(kv.data["project.matrix"])
        repo = self.home / "work/matrix"
        self.assertEqual(rec["repo"], str(repo))
        self.assertEqual(rec["kind"], "work")
        self.assertEqual(rec["build_cmd"], "")
        self.assertEqual(rec["test_cmd"], "")
        self.assertEqual(git(repo, "branch", "--show-current"), "main")
        self.assertTrue(git(repo, "rev-parse", "HEAD"))
        flow.ensure_clone(repo, self.home / "clone", "general")
        self.assertEqual(git(self.home / "clone", "rev-parse", "HEAD"), git(repo, "rev-parse", "HEAD"))

    def test_existing_directory_contents_and_custom_base(self):
        repo = self.home / "notes"
        repo.mkdir()
        (repo / "setup.txt").write_text("matrix setup\n")
        rec = projects.prepare({"name": "matrix", "repo": str(repo), "kind": "work", "base": "trunk"})
        self.assertEqual(rec["repo"], str(repo))
        self.assertEqual(git(repo, "branch", "--show-current"), "trunk")
        self.assertEqual(git(repo, "show", "HEAD:setup.txt"), "matrix setup")

    def test_existing_repo_is_not_modified(self):
        repo = self.home / "existing"
        projects.prepare({"name": "existing", "repo": str(repo), "kind": "work"})
        head = git(repo, "rev-parse", "HEAD")
        (repo / "untracked").write_text("not committed")
        projects.prepare({"name": "existing", "repo": str(repo), "kind": "work"})
        self.assertEqual(git(repo, "rev-parse", "HEAD"), head)
        self.assertIn("?? untracked", git(repo, "status", "--porcelain"))

    def test_names_cannot_escape_work_root(self):
        for name in ("", "../outside", "/absolute", "a/b"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                projects.prepare({"name": name, "kind": "work"})

    async def test_viewer_save_resolves_and_persists_work_repo(self):
        self.config("~/viewer-work")
        kv = MemoryKV()

        class JS:
            async def key_value(self, name):
                self.assert_name = name
                return kv

        result = await runner.save_project(JS(), {"name": "matrix", "repo": "", "kind": "work", "base": "main"})
        self.assertTrue(result["ok"])
        stored = json.loads(kv.data["project.matrix"])
        self.assertEqual(stored["repo"], str(self.home / "viewer-work/matrix"))
        self.assertTrue(git(stored["repo"], "rev-parse", "HEAD"))

    async def test_run_start_forces_work_review_but_preserves_normal_choice(self):
        origin = self.home / "origin"
        projects.prepare({"name": "origin", "repo": str(origin), "kind": "work"})
        os.environ["BOARD_WORKDIR"] = str(self.home / "clones")
        flow.ensure_clone(origin, flow.general_repo("test"), "general")

        class Context:
            ns = "test"
            project = {"base": "main", "kind": "work"}

            async def put(self, key, value):
                self.key, self.value = key, value

        ctx = Context()
        self.assertEqual(await flow.run_start(ctx, "feature/work", False), 0)
        self.assertTrue(ctx.value["review"])
        ctx.project = {"base": "main"}
        await flow.run_start(ctx, "feature/normal", False)
        self.assertFalse(ctx.value["review"])
        await flow.run_start(ctx, "feature/normal", True)
        self.assertTrue(ctx.value["review"])

    def test_optional_gate_commands_still_run(self):
        ok, results = flow.gate({"kind": "work", "build_cmd": "true", "test_cmd": "false"}, self.home)
        self.assertFalse(ok)
        self.assertEqual([r["step"] for r in results], ["build", "tests"])
        self.assertEqual(flow.gate({"kind": "work"}, self.home), (True, []))


if __name__ == "__main__":
    unittest.main()
