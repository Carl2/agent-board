"""Write ops of agentcfg.
.venv/bin/python -m unittest tests.test_agentcfg_write"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import agentcfg  # noqa: E402

P = {"p": {"label": "P"}}


class Write(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        self.h = Path(self.d.name)
        (self.h / "agents").mkdir()
        r = agentcfg.create_config(self.h, [], {"name": "default", "providers": P, "general": {"model": "p/g"},
                                                "bots": [{"name": "a", "model": "p/m", "tier": "easy"}]})
        self.assertTrue(r["ok"], r)

    def tearDown(self):
        self.d.cleanup()

    def load(self, n="default"):
        return json.loads((self.h / "agents" / f"{n}.json").read_text())

    def test_create(self):
        r = agentcfg.create_config(self.h, [], {"name": "x", "providers": P, "general": {"name": "boss", "model": "p/g"}})
        self.assertTrue(r["ok"] and r["restart_needed"])
        self.assertEqual(self.load("x")["agents"]["boss"]["role"], "general")

    def test_create_errors(self):
        for req in ({"name": "bad name", "general": {"model": "p/g"}}, {"name": "default", "general": {"model": "p/g"}},
                    {"name": "y", "general": {}}, {"name": "y", "general": {"model": "p/g"}, "providers": 3},
                    {"name": "y", "general": {"model": "p/g"}, "bots": [{"name": "b", "model": "p/m", "tier": "x"}]}):
            self.assertFalse(agentcfg.create_config(self.h, [], req)["ok"], req)
        self.assertFalse((self.h / "agents" / "y.json").exists())

    def test_add_bot(self):
        r = agentcfg.add_bot(self.h, [], {"name": "default", "bot": "b", "model": "p/n", "tier": "hard"})
        self.assertTrue(r["ok"] and r["restart_needed"])
        self.assertEqual(self.load()["agents"]["b"], {"role": "developer", "model": "p/n", "tier": "hard", "enabled": True})

    def test_add_bot_errors(self):
        for req in ({"bot": "a", "model": "p/m", "tier": "easy"}, {"bot": "b c", "model": "p/m", "tier": "easy"},
                    {"bot": "b", "model": "p/m", "tier": "huge"}, {"bot": "b", "model": "p/m", "tier": "easy", "enabled": "yes"},
                    {"bot": "b", "tier": "easy"}):
            self.assertFalse(agentcfg.add_bot(self.h, [], {"name": "default", **req})["ok"], req)
        self.assertEqual(list(self.load()["agents"]), ["general", "a"])

    def test_edit_and_rename(self):
        r = agentcfg.edit_bot(self.h, [], {"name": "default", "bot": "a", "new_name": "z", "tier": "hard", "enabled": False})
        self.assertTrue(r["ok"])
        a = self.load()["agents"]
        self.assertEqual(list(a), ["general", "z"])
        self.assertEqual((a["z"]["tier"], a["z"]["enabled"]), ("hard", False))

    def test_edit_errors(self):
        base = {"name": "default", "bot": "a"}
        for req in ({"new_name": "general"}, {"new_name": "no good"}, {"tier": "x"}, {"bot": "nope"}, {"role": "general"}):
            self.assertFalse(agentcfg.edit_bot(self.h, [], {**base, **req})["ok"], req)
        self.assertFalse(agentcfg.edit_bot(self.h, [], {"name": "missing", "bot": "a"})["ok"])

    def test_edit_general(self):
        r = agentcfg.edit_general(self.h, [], {"name": "default", "new_name": "boss", "model": "p/h", "workdir": "/q"})
        self.assertTrue(r["ok"])
        c = self.load()
        self.assertEqual((c["agents"]["boss"]["model"], c["agents"]["boss"]["role"], c["workdir"]), ("p/h", "general", "/q"))
        self.assertFalse(agentcfg.edit_general(self.h, [], {"name": "default", "new_name": "a"})["ok"])

    def test_remove_bot(self):
        self.assertFalse(agentcfg.remove_bot(self.h, [], {"name": "default", "bot": "general"})["ok"])
        self.assertFalse(agentcfg.remove_bot(self.h, [], {"name": "default", "bot": "q"})["ok"])
        self.assertTrue(agentcfg.remove_bot(self.h, [], {"name": "default", "bot": "a"})["ok"])
        self.assertEqual(list(self.load()["agents"]), ["general"])

    def test_delete(self):
        agentcfg.create_config(self.h, [], {"name": "x", "providers": P, "general": {"model": "p/g"}})
        self.assertFalse(agentcfg.delete_config(self.h, [], {"name": "default"})["ok"])
        self.assertFalse(agentcfg.delete_config(self.h, [], {"name": "nope"})["ok"])
        self.assertTrue(agentcfg.delete_config(self.h, [], {"name": "x"})["ok"])
        self.assertFalse((self.h / "agents" / "x.json").exists())

    def test_busy_refused(self):
        before = self.load()
        for op, req in (("create_config", {"name": "n", "general": {"model": "p/g"}, "providers": P}),
                        ("add_bot", {"name": "default", "bot": "b", "model": "p/m", "tier": "easy"}),
                        ("edit_bot", {"name": "default", "bot": "a", "tier": "hard"}),
                        ("edit_general", {"name": "default", "model": "p/x"}),
                        ("remove_bot", {"name": "default", "bot": "a"}),
                        ("delete_config", {"name": "default"})):
            r = getattr(agentcfg, op)(self.h, ["lisa"], req)
            self.assertFalse(r["ok"], op)
            self.assertIn("lisa", r["error"])
        self.assertEqual(self.load(), before)
        self.assertFalse((self.h / "agents" / "n.json").exists())


if __name__ == "__main__":
    unittest.main()
