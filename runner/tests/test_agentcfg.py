"""Agents config directory, active file, list/select.
.venv/bin/python -m unittest tests.test_agentcfg"""
import json
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import agentcfg  # noqa: E402


def cfg(**bots):
    return {"workdir": "/w", "providers": {"p": {"label": "P"}},
            "agents": {n: {"role": "developer", "model": "p/m", **o} for n, o in bots.items()}}


class NoWorkdir(unittest.TestCase):
    def test_optional_workdir(self):
        c = cfg(a={})
        del c["workdir"]
        agentcfg.check(c)
        with mock.patch.dict("os.environ", {"AGENTBOARD_WORKDIR": ""}):
            self.assertEqual(agentcfg.summary("x", c)["workdir"], "")
        with mock.patch.dict("os.environ", {"AGENTBOARD_WORKDIR": "/loc"}):
            self.assertEqual(agentcfg.summary("x", c)["workdir"], "/loc")

    def test_bad_workdir_type(self):
        c = cfg(a={})
        c["workdir"] = 3
        with self.assertRaises(ValueError):
            agentcfg.check(c)


class AgentCfg(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "agents").mkdir()
        self.put("default", cfg(a={"tier": "easy"}))
        self.put("other", cfg(b={"enabled": False}))

    def tearDown(self):
        self.tmp.cleanup()

    def put(self, name, c):
        (self.root / "agents" / f"{name}.json").write_text(json.dumps(c))

    def test_default_when_active_file_missing(self):
        self.assertEqual(agentcfg.active_name(self.root), "default")
        self.assertIn("a", agentcfg.load(self.root)["agents"])

    def test_default_when_active_file_is_bad(self):
        (self.root / "agents.active").write_text("../x\n")
        self.assertEqual(agentcfg.active_name(self.root), "default")

    def test_list(self):
        r = agentcfg.listing(self.root, "default", [])
        self.assertEqual([c["name"] for c in r["configs"]], ["default", "other"])
        bot = r["configs"][1]["bots"][0]
        self.assertEqual((bot["name"], bot["model"], bot["enabled"], bot["role"]), ("b", "p/m", False, "developer"))
        self.assertEqual(r["active"], "default")
        self.assertFalse(r["restart_needed"])
        self.assertEqual(r["busy"], [])

    def test_list_reports_invalid_and_busy(self):
        (self.root / "agents" / "broken.json").write_text("{nope")
        r = agentcfg.listing(self.root, "default", ["lisa"])
        self.assertIn("broken", r["invalid"])
        self.assertEqual(r["busy"], ["lisa"])

    def test_select_saves_and_flags_restart(self):
        r = agentcfg.select(self.root, "default", [], "other")
        self.assertTrue(r["ok"])
        self.assertTrue(r["restart_needed"])
        self.assertEqual(agentcfg.active_name(self.root), "other")
        self.assertTrue(agentcfg.listing(self.root, "default", [])["restart_needed"])
        self.assertFalse(agentcfg.listing(self.root, "other", [])["restart_needed"])

    def test_select_refused_when_busy(self):
        r = agentcfg.select(self.root, "default", ["lisa"], "other")
        self.assertFalse(r["ok"])
        self.assertFalse((self.root / "agents.active").exists())

    def test_select_bad_names(self):
        for bad in ["../default", "a/b", "", ".", "x.json", None, 5]:
            self.assertFalse(agentcfg.select(self.root, "default", [], bad)["ok"], bad)
        self.assertFalse((self.root / "agents.active").exists())

    def test_select_unknown_and_invalid(self):
        self.assertFalse(agentcfg.select(self.root, "default", [], "nope")["ok"])
        self.put("thin", {"agents": {}})
        self.assertFalse(agentcfg.select(self.root, "default", [], "thin")["ok"])
        self.assertFalse((self.root / "agents.active").exists())


if __name__ == "__main__":
    unittest.main()
