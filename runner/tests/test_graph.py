import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import importlib.util

_spec = importlib.util.spec_from_file_location("runner_mod", Path(__file__).resolve().parents[1] / "runner.py")
runner = importlib.util.module_from_spec(_spec)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
_spec.loader.exec_module(runner)


def git(cwd, *a):
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], cwd=cwd, check=True,
                          capture_output=True, text=True).stdout.strip()


def commit(cwd, name):
    Path(cwd, name).write_text(name)
    git(cwd, "add", "-A")
    git(cwd, "commit", "-m", name)
    return git(cwd, "rev-parse", "HEAD")


class GraphMerged(unittest.TestCase):
    def test_edges_bot_feature_main_after_merge(self):
        with tempfile.TemporaryDirectory() as d:
            git(d, "init", "-b", "main")
            commit(d, "a")
            git(d, "checkout", "-b", "feature/x")
            commit(d, "f1")
            git(d, "checkout", "-b", "bot/lisa/T1")
            b1 = commit(d, "b1")
            b2 = commit(d, "b2")
            git(d, "checkout", "feature/x")
            git(d, "merge", "--no-ff", "-m", "merge T1", "bot/lisa/T1")
            m1 = git(d, "rev-parse", "HEAD")
            git(d, "checkout", "main")
            git(d, "merge", "--no-ff", "-m", "merge feature", "feature/x")
            m2 = git(d, "rev-parse", "HEAD")
            g = runner.build_graph(Path(d), "main", "feature/x")
            by = {c["sha"]: c for c in g["commits"]}
            self.assertEqual(by[b1]["lane"], "bot/lisa/T1")
            self.assertEqual(by[b2]["lane"], "bot/lisa/T1")
            self.assertEqual(by[m1]["lane"], "feature/x")
            self.assertEqual(by[m2]["lane"], "main")
            self.assertIn(b2, by[m1]["parents"])
            self.assertIn(m1, by[m2]["parents"])
            for sha in (b1, b2, m1, m2):
                for p in by[sha]["parents"]:
                    self.assertIn(p, by)


if __name__ == "__main__":
    unittest.main()
