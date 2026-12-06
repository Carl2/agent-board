import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import locales as L


class T(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        self.h = self.d.name
        L.save(self.h, "default", {"WORKDIR": "/w"})

    def tearDown(self):
        self.d.cleanup()

    def test_parse(self):
        v = L.parse('# c\nA=1\nB="x y"\nexport C=\'z\'\n bad line\n1X=2\n')
        self.assertEqual(v, {"A": "1", "B": "x y", "C": "z"})

    def test_roundtrip_quotes(self):
        L.save(self.h, "q", {"A": " pad ", "B": ""})
        self.assertEqual(L.get(self.h, "q")["vars"], {"A": " pad ", "B": ""})

    def test_list_select(self):
        L.save(self.h, "b", {"X": "1"})
        r = L.listing(self.h, "default", [])
        self.assertEqual([x["name"] for x in r["locales"]], ["b", "default"])
        self.assertEqual(r["active"], "default")
        self.assertFalse(r["restart_needed"])
        self.assertFalse(L.select(self.h, "default", ["bot"], "b")["ok"])
        self.assertFalse(L.select(self.h, "default", [], "nope")["ok"])
        self.assertFalse(L.select(self.h, "default", [], "../x")["ok"])
        s = L.select(self.h, "default", [], "b")
        self.assertTrue(s["ok"] and s["restart_needed"])
        r = L.listing(self.h, "default", [])
        self.assertEqual([x["active"] for x in r["locales"]], [True, False])
        self.assertEqual([x["loaded"] for x in r["locales"]], [False, True])

    def test_save_bad(self):
        self.assertFalse(L.save(self.h, "a/b", {})["ok"])
        self.assertFalse(L.save(self.h, "ok", {"1A": "x"})["ok"])
        self.assertFalse(L.save(self.h, "ok", {"A-B": "x"})["ok"])
        self.assertFalse(L.save(self.h, "ok", {"A": "x\ny"})["ok"])
        self.assertFalse(L.save(self.h, "ok", {"A": 1})["ok"])

    def test_copy(self):
        self.assertTrue(L.copy(self.h, "default", "c")["ok"])
        self.assertEqual(L.get(self.h, "c")["vars"], {"WORKDIR": "/w"})
        self.assertFalse(L.copy(self.h, "default", "c")["ok"])
        self.assertFalse(L.copy(self.h, "nope", "d")["ok"])
        self.assertFalse(L.copy(self.h, "default", "bad name")["ok"])

    def test_delete(self):
        self.assertFalse(L.delete(self.h, "default")["ok"])
        L.save(self.h, "b", {})
        self.assertFalse(L.delete(self.h, "default")["ok"])
        self.assertTrue(L.delete(self.h, "b")["ok"])
        self.assertFalse(L.delete(self.h, "b")["ok"])

    def test_delete_last(self):
        L.save(self.h, "b", {})
        L.select(self.h, "default", [], "b")
        self.assertTrue(L.delete(self.h, "default")["ok"])
        self.assertFalse(L.delete(self.h, "b")["ok"])


if __name__ == "__main__":
    unittest.main()
