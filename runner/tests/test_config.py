"""Machine-specific settings: local.env, the PlantUML jar lookup, idf-env.sh, and a guard against personal paths in the repo.
.venv/bin/python -m unittest tests.test_config"""
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import diagrams  # noqa: E402

REPO = HERE.parent.parent


def bash(script, env=None, cwd=None):
    e = {"PATH": os.environ["PATH"], "HOME": "/nonexistent-home", **(env or {})}
    p = subprocess.run(["bash", "-c", script], capture_output=True, text=True, env=e, cwd=cwd)
    return p.returncode, p.stdout.strip(), p.stderr.strip()


class JarLookup(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_environment_wins_over_local_env(self):
        (self.root / "local.env").write_text("PLANTUML_JAR=/from/local.env.jar\n")
        self.assertEqual(diagrams.resolve_jar({"PLANTUML_JAR": "/from/env.jar"}, self.root), "/from/env.jar")

    def test_local_env_is_used_when_the_environment_has_nothing(self):
        (self.root / "local.env").write_text("# comment\n\nOTHER=1\nPLANTUML_JAR=\"/from/local.env.jar\"\n")
        self.assertEqual(diagrams.resolve_jar({}, self.root), "/from/local.env.jar")

    def test_tilde_means_the_real_home_not_HOME(self):
        (self.root / "local.env").write_text("PLANTUML_JAR=~/tools/p.jar\n")
        self.assertEqual(diagrams.resolve_jar({}, self.root), str(diagrams.real_home()) + "/tools/p.jar")

    def test_default_does_not_depend_on_HOME(self):
        old = os.environ.get("HOME")
        os.environ["HOME"] = "/nonexistent-home"
        try:
            found = diagrams.resolve_jar({}, self.root)
        finally:
            os.environ["HOME"] = old
        self.assertTrue(found.endswith("plantuml.jar"))
        self.assertNotIn("nonexistent-home", found if Path(found).exists() else "")
        real_candidate = diagrams.real_home() / ".local/bin/plantuml.jar"
        if real_candidate.exists():
            self.assertEqual(found, str(real_candidate))

    def test_local_env_parsing_ignores_garbage(self):
        (self.root / "local.env").write_text("no equals sign\n=novalue\n  # indented comment\nA = b c \n")
        self.assertEqual(diagrams.local_env(self.root), {"A": "b c"})
        self.assertEqual(diagrams.local_env(self.root / "missing"), {})


class IdfEnv(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        for name in ("idf-env.sh", "localenv.sh"):
            (self.dir / name).write_text((REPO / name).read_text())
        self.idf = self.dir / "idf"
        self.idf.mkdir()
        (self.idf / "export.sh").write_text('echo "IDF exported from $IDF_SRC"\n')

    def tearDown(self):
        self.tmp.cleanup()

    def run_env(self, env=None, local=None):
        if local is not None:
            (self.dir / "local.env").write_text(local)
        return bash(f'. {self.dir}/idf-env.sh || exit 3; echo "SRC=$IDF_SRC TOOLS=$IDF_TOOLS_PATH PY=${{IDF_PYTHON_ENV_PATH-unset}}"', env)

    def test_local_env_supplies_the_settings(self):
        rc, out, err = self.run_env(local=f"IDF_SRC={self.idf}\nIDF_TOOLS_PATH=/tools\nIDF_PYTHON_ENV_PATH=/py\n")
        self.assertEqual(rc, 0, err)
        self.assertIn(f"IDF exported from {self.idf}", out)
        self.assertIn(f"SRC={self.idf} TOOLS=/tools PY=/py", out)

    def test_a_variable_you_set_yourself_wins(self):
        rc, out, err = self.run_env({"IDF_TOOLS_PATH": "/mine", "IDF_SRC": str(self.idf)}, local="IDF_TOOLS_PATH=/from-file\nIDF_SRC=/nowhere\n")
        self.assertEqual(rc, 0, err)
        self.assertIn("TOOLS=/mine", out)
        self.assertIn(f"SRC={self.idf}", out)

    def test_defaults_come_from_the_real_home_and_python_env_stays_unset(self):
        rc, out, err = self.run_env({"IDF_SRC": str(self.idf)})
        self.assertEqual(rc, 0, err)
        real = subprocess.run(["getent", "passwd", str(os.getuid())], capture_output=True, text=True).stdout.split(":")[5]
        self.assertIn(f"TOOLS={real}/.espressif", out)
        self.assertIn("PY=unset", out)

    def test_missing_idf_explains_where_to_set_it(self):
        rc, out, err = self.run_env(local="# nothing\n")
        self.assertNotEqual(rc, 0)
        self.assertIn("IDF_SRC", err)
        self.assertIn("local.env", err)
        self.assertIn("esp/esp-idf", err)


class NoPersonalPaths(unittest.TestCase):
    def test_no_home_folders_or_secrets_in_tracked_files(self):
        files = subprocess.run(["git", "-C", str(REPO), "ls-files"], capture_output=True, text=True).stdout.split()
        if not files:
            self.skipTest("not a git checkout")
        bad = []
        skip = ("viewer/dist/", "viewer/package-lock.json", "diagrams/")
        pattern = re.compile(r"/home/(?!you/|user/|name/|me/|example/)[a-z][a-z0-9_-]*/|/Users/[A-Za-z]|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|sk-[A-Za-z0-9_-]{20,}|BEGIN [A-Z ]*PRIVATE KEY|volvo", re.I)
        for f in files:
            if f.startswith(skip) or f.endswith(".png") or f == "runner/tests/test_config.py":
                continue
            try:
                text = (REPO / f).read_text()
            except (UnicodeDecodeError, OSError):
                continue
            for n, line in enumerate(text.splitlines(), 1):
                if pattern.search(line):
                    bad.append(f"{f}:{n}: {line.strip()[:100]}")
        self.assertEqual(bad, [], "personal paths or credentials in tracked files")


if __name__ == "__main__":
    unittest.main()
