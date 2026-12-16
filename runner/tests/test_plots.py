import os
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import plots  # noqa: E402

try:
    import matplotlib  # noqa: F401
    HAVE_MPL = True
except ImportError:
    HAVE_MPL = False

OK = "import matplotlib.pyplot as plt\nplt.plot([1,2,3],[1,4,9])\nplt.title('t')\n"


class RenderTests(unittest.TestCase):
    @unittest.skipUnless(HAVE_MPL, 'matplotlib missing')
    def test_ok(self):
        r = plots.render(OK)
        self.assertTrue(r["ok"], r)
        self.assertIn("<svg", r["svg"])

    def test_syntax_error(self):
        r = plots.render("def (:\n")
        self.assertFalse(r["ok"])
        self.assertIn("message", r["error"])

    def test_runtime_error_line(self):
        r = plots.render("x = 1\nraise ValueError('boom')\n")
        self.assertFalse(r["ok"])
        self.assertIn("boom", r["error"]["message"])
        self.assertEqual(r["error"]["line"], 2)

    def test_no_figure(self):
        self.assertFalse(plots.render("x = 1\n")["ok"])

    def test_too_long_source(self):
        self.assertFalse(plots.render("#" * (plots.MAX_SOURCE + 1))["ok"])

    def test_timeout(self):
        with mock.patch.object(plots, "TIMEOUT", 1):
            r = plots.render("import time\ntime.sleep(10)\n")
        self.assertFalse(r["ok"])
        self.assertTrue(r["error"].get("timeout"))

    @unittest.skipUnless(HAVE_MPL, 'matplotlib missing')
    def test_oversized(self):
        with mock.patch.object(plots, "MAX_SVG", 100):
            r = plots.render(OK)
        self.assertFalse(r["ok"])
        self.assertTrue(r["error"].get("too_large"))

    def test_sanitise(self):
        dirty = '<svg><script>alert(1)</script><foreignObject><p/></foreignObject><a href="http://x" onclick="e()"><rect onload=\'x()\' fill="red"/></a><use xlink:href="#ok"/></svg>'
        clean = plots.sanitise(dirty)
        for bad in ("script", "foreignObject", "onclick", "onload", "http://x"):
            self.assertNotIn(bad, clean)
        self.assertIn('xlink:href="#ok"', clean)


def git(repo, *a):
    return subprocess.run(["git", "-C", repo, *a], capture_output=True, text=True, check=True).stdout


class ExportTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = self.tmp.name
        git(self.repo, "init", "-q", "-b", "feat")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init")

    def tearDown(self):
        self.tmp.cleanup()

    def req(self, **kw):
        return {"id": "p1", "rev": 2, "source": OK, "svg": "<svg/>", "choice": "both", **kw}

    def test_both(self):
        r = plots.export(self.repo, "feat", self.req())
        self.assertTrue(r["ok"], r)
        self.assertIn("docs/plots/p1/p1.py", r["paths"])
        self.assertIn("docs/plots/p1/p1.svg", r["paths"])
        self.assertTrue(os.path.exists(os.path.join(self.repo, "docs/plots/p1/p1.svg")))
        self.assertIn("Export plot p1", git(self.repo, "log", "-1", "--format=%s"))

    def test_source_only(self):
        r = plots.export(self.repo, "feat", self.req(choice="source"))
        self.assertTrue(r["ok"])
        self.assertFalse(os.path.exists(os.path.join(self.repo, "docs/plots/p1/p1.svg")))

    def test_errors(self):
        self.assertFalse(plots.export(self.repo, "feat", self.req(id="../x"))["ok"])
        self.assertFalse(plots.export(self.repo, "feat", self.req(choice="x"))["ok"])
        self.assertFalse(plots.export(self.repo, "feat", self.req(svg=None))["ok"])
        self.assertFalse(plots.export(self.repo, "other", self.req())["ok"])
        self.assertFalse(plots.export(self.repo + "/nope", "feat", self.req())["ok"])


if __name__ == "__main__":
    unittest.main()
