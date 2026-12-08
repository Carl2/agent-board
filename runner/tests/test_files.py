"""Tests for files.py against temporary git repos (no NATS, no models).   python -m unittest tests.test_files"""
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import files  # noqa: E402

CPP = """#pragma once
class Store {
public:
    virtual ~Store() = default;
    virtual bool load(int *code, int max_len, int *out_len) = 0;
    int size() const;
};
"""
IMPL = """#include "store.h"
class NvsStore : public Store {
public:
    bool load(int *code, int max_len, int *out_len) override {
        return helper(code, max_len, out_len);
    }
};
bool Store::load(int *code, int max_len, int *out_len) { return false; }
void user(Store &s) { int n; s.load(0, 1, &n); if (s.load(0, 1, &n)) return; }
"""


def put(path, data, mode="w"):
    with open(path, mode) as f:
        f.write(data)


def git(repo, *args):
    p = subprocess.run(["git", "-C", repo, "-c", "user.email=t@t", "-c", "user.name=T", *args], capture_output=True, text=True)
    assert p.returncode == 0, p.stderr
    return p.stdout


class FilesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        t = cls.tmp.name
        cls.origin = os.path.join(t, "origin")
        os.makedirs(os.path.join(cls.origin, "main", "sub"))
        git(cls.origin, "init", "-q", "-b", "main")
        put(os.path.join(cls.origin, "main", "store.h"), CPP, "w")
        put(os.path.join(cls.origin, "main", "store.cpp"), IMPL, "w")
        put(os.path.join(cls.origin, "main", "sub", "x.py"), "def load():\n    pass\n", "w")
        put(os.path.join(cls.origin, "README.md"), "# demo\n", "w")
        put(os.path.join(cls.origin, "blob.bin"), b"\x00\x01\x02" * 10, "wb")
        put(os.path.join(cls.origin, "huge.txt"), "x" * (files.MAX_FILE + 10), "w")
        git(cls.origin, "add", "-A")
        git(cls.origin, "commit", "-qm", "first")
        git(cls.origin, "branch", "old-work")
        cls.clone = os.path.join(t, "clone")
        git(t, "clone", "-q", cls.origin, cls.clone)
        git(cls.clone, "checkout", "-qb", "feature/x")
        put(os.path.join(cls.clone, "new.txt"), "only on the feature branch\n", "w")
        git(cls.clone, "add", "-A")
        git(cls.clone, "commit", "-qm", "feature work")
        git(cls.clone, "checkout", "-qb", "bot/homer/T1", "feature/x")
        git(cls.clone, "checkout", "-q", "main")
        files._fetched.clear()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_refs_in_a_clone_group_the_run_first(self):
        r = files.refs(self.clone, True, "feature/x")
        names = [(x["group"], x["name"]) for x in r["refs"]]
        self.assertEqual(names[0], ("run", "feature/x"))
        self.assertIn(("run", "bot/homer/T1"), names)
        self.assertIn(("repo", "origin/main"), names)
        self.assertIn(("repo", "origin/old-work"), names)
        self.assertNotIn(("run", "main"), names)

    def test_refs_without_a_clone_are_the_repo_branches(self):
        r = files.refs(self.origin, False, None)
        self.assertEqual({x["name"] for x in r["refs"]}, {"main", "old-work"})

    def test_tree_lists_one_folder_dirs_first(self):
        r = files.tree(self.clone, "feature/x", "")
        self.assertTrue(r["ok"])
        self.assertEqual(r["entries"][0]["type"], "dir")
        self.assertEqual(r["entries"][0]["name"], "main")
        self.assertIn("new.txt", [e["name"] for e in r["entries"]])
        sub = files.tree(self.clone, "feature/x", "main")
        self.assertEqual([e["name"] for e in sub["entries"]], ["sub", "store.cpp", "store.h"])

    def test_branches_differ(self):
        self.assertNotIn("new.txt", [e["name"] for e in files.tree(self.clone, "origin/main", "")["entries"]])

    def test_read_text_binary_and_too_big(self):
        r = files.read(self.clone, "feature/x", "main/store.h")
        self.assertTrue(r["ok"])
        self.assertIn("virtual bool load", r["text"])
        self.assertTrue(files.read(self.clone, "feature/x", "blob.bin")["binary"])
        big = files.read(self.clone, "feature/x", "huge.txt")
        self.assertTrue(big["too_big"])
        self.assertEqual(big["text"], "")

    def test_read_errors(self):
        self.assertFalse(files.read(self.clone, "feature/x", "nope.txt")["ok"])
        self.assertIn("not a file", files.read(self.clone, "feature/x", "main")["error"])
        self.assertFalse(files.read(self.clone, "no-such-branch", "README.md")["ok"])

    def test_paths_and_refs_cannot_escape_or_inject(self):
        for bad in ["../etc/passwd", "/etc/passwd", "main/../../x", "-x", "a\\b", "main//store.h"]:
            self.assertFalse(files.read(self.clone, "feature/x", bad)["ok"], bad)
        for bad in ["--output=/tmp/pwned", "-p", "main..feature/x", "a b", "$(id)", ""]:
            self.assertFalse(files.tree(self.clone, bad, "")["ok"], bad)
        self.assertFalse(os.path.exists("/tmp/pwned"))

    def test_find_by_file_name(self):
        r = files.find(self.clone, "feature/x", "store")
        self.assertEqual(r["paths"][0][:4], "main")
        self.assertEqual(set(r["paths"]), {"main/store.h", "main/store.cpp"})
        self.assertEqual(files.find(self.clone, "feature/x", "main x.py")["paths"], ["main/sub/x.py"])

    def test_search_is_fixed_text_and_case_insensitive(self):
        r = files.search(self.clone, "feature/x", "LOAD(")
        paths = {h["path"] for h in r["hits"]}
        self.assertEqual(paths, {"main/store.h", "main/store.cpp", "main/sub/x.py"})
        self.assertEqual(files.search(self.clone, "feature/x", "(.*")["hits"], [])  # not a regex: no error, no match
        self.assertEqual(files.search(self.clone, "feature/x", "")["hits"], [])

    def test_definitions_rank_the_declaration_and_definition_before_the_calls(self):
        r = files.definitions(self.clone, "feature/x", "load")
        self.assertTrue(r["ok"])
        top = [(h["path"], h["line"]) for h in r["hits"] if h["definition"]]
        self.assertIn(("main/store.h", 5), top)
        self.assertIn(("main/store.cpp", 4), top)
        self.assertIn(("main/store.cpp", 8), top)
        calls = [h for h in r["hits"] if "s.load" in h["text"]]
        self.assertTrue(calls and not any(h["definition"] for h in calls))
        self.assertTrue(all(h["definition"] for h in r["hits"][:4]))
        self.assertFalse(files.definitions(self.clone, "feature/x", "a b")["ok"])

    def test_history_of_a_file(self):
        r = files.history(self.clone, "feature/x", "new.txt")
        self.assertEqual([c["subject"] for c in r["commits"]], ["feature work"])
        self.assertEqual(len(files.history(self.clone, "feature/x", "README.md")["commits"]), 1)
        shown = files.show_commit(self.clone, "feature/x", r["commits"][0]["sha"], "new.txt")
        self.assertIn("only on the feature branch", shown["text"])

    def test_delete_branch(self):
        git(self.clone, "branch", "user/tmp", "main")
        r = files.delete_branch(self.clone, "user/tmp", "feature/x", ("main",))
        self.assertEqual(r, {"ok": True, "deleted": "user/tmp"})
        self.assertEqual(git(self.clone, "branch", "--list", "user/tmp"), "")

    def test_delete_branch_refusals(self):
        for ref, word in [("origin/old-work", "not a local"), ("main", "base"), ("feature/x", "feature branch"),
                          ("nope", "no local branch"), ("--force", "valid"), ("a..b", "valid"), ("", "valid")]:
            r = files.delete_branch(self.clone, ref, "feature/x", ("main",))
            self.assertFalse(r["ok"], ref)
            self.assertIn(word, r["error"])
        git(self.clone, "checkout", "-q", "bot/homer/T1")
        try:
            r = files.delete_branch(self.clone, "bot/homer/T1", None, ())
            self.assertIn("checked out", r["error"])
        finally:
            git(self.clone, "checkout", "-q", "main")
        self.assertIn("origin/old-work", git(self.clone, "branch", "-r"))
        self.assertIn("old-work", git(self.origin, "branch"))
        self.assertFalse(files.dispatch("delete_branch", {"ref": "x"}, self.origin, False, None)["ok"])

    def test_dispatch(self):
        self.assertTrue(files.dispatch("refs", {}, self.clone, True, "feature/x")["ok"])
        self.assertFalse(files.dispatch("rm", {}, self.clone, True, None)["ok"])


if __name__ == "__main__":
    unittest.main()
