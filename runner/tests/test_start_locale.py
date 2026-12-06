"""Exercise locale loading through start.sh without starting real services."""
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class StartLocale(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for name in ("start.sh", "localenv.sh"):
            shutil.copy(ROOT / name, self.root / name)
        self.runner = self.root / "runner"
        self.locales = self.runner / "locales"
        self.locales.mkdir(parents=True)
        team = self.runner / "team.sh"
        team.write_text('#!/bin/bash\nprintf "WORKDIR=%s AGENTBOARD_WORKDIR=%s TOOL=%s\\n" "${WORKDIR-unset}" "${AGENTBOARD_WORKDIR-unset}" "${TOOL-unset}"\n')
        team.chmod(0o755)

    def status(self, env=None):
        return subprocess.run(
            ["bash", str(self.root / "start.sh"), "status"],
            env={"PATH": os.environ["PATH"], "HOME": "/nonexistent-home", **(env or {})},
            capture_output=True, text=True, check=True,
        )

    def test_selected_locale_is_exported_and_active_file_is_unchanged(self):
        active = self.runner / "locale.active"
        active.write_text("foo\n")
        (self.locales / "foo.env").write_text("WORKDIR=/foo\nTOOL=/foo/tool\n")
        (self.locales / "default.env").write_text("TOOL=/default/tool\n")
        result = self.status()
        self.assertIn("WORKDIR=/foo AGENTBOARD_WORKDIR=/foo TOOL=/foo/tool", result.stdout)
        self.assertEqual(active.read_text(), "foo\n")

    def test_shell_variables_win_and_workdir_mapping_respects_override(self):
        (self.locales / "default.env").write_text("WORKDIR=/locale\nTOOL=/locale/tool\n")
        result = self.status({"WORKDIR": "/shell", "TOOL": "/shell/tool"})
        self.assertIn("WORKDIR=/shell AGENTBOARD_WORKDIR=/shell TOOL=/shell/tool", result.stdout)
        result = self.status({"AGENTBOARD_WORKDIR": "/explicit"})
        self.assertIn("WORKDIR=/locale AGENTBOARD_WORKDIR=/explicit TOOL=/locale/tool", result.stdout)

    def test_legacy_migration_only_when_default_missing(self):
        legacy = self.root / "local.env"
        legacy.write_text("TOOL=/old\n")
        self.assertIn("TOOL=/old", self.status().stdout)
        default = self.locales / "default.env"
        self.assertEqual(default.read_text(), "TOOL=/old\n")
        legacy.write_text("TOOL=/new\n")
        self.assertIn("TOOL=/old", self.status().stdout)
        self.assertEqual(default.read_text(), "TOOL=/old\n")

    def test_invalid_selection_falls_back_to_default(self):
        (self.runner / "locale.active").write_text("../escape\n")
        (self.locales / "default.env").write_text("TOOL=/default\n")
        result = self.status()
        self.assertIn("TOOL=/default", result.stdout)
        self.assertIn("Invalid locale name", result.stderr)


if __name__ == "__main__":
    unittest.main()
