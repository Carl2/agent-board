"""Feature validation, switching and legacy workspace migration.

Run: .venv/bin/python -m unittest discover -s tests -p test_features.py
"""
import json
import sys
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import features  # noqa: E402
import runner  # noqa: E402


class MemoryKV:
    def __init__(self):
        self.data = {}

    async def get(self, key):
        return SimpleNamespace(value=self.data[key])

    async def put(self, key, value):
        self.data[key] = value

    async def keys(self):
        return list(self.data)

    async def delete(self, key):
        del self.data[key]


class MemoryJS:
    def __init__(self):
        self.buckets = {name: MemoryKV() for name in ("projects", "registry")}

    async def key_value(self, name):
        return self.buckets[name]

    async def delete_key_value(self, name):
        if name not in self.buckets:
            raise runner.BucketNotFoundError()
        del self.buckets[name]


class NameValidation(unittest.TestCase):
    def test_allowed_names(self):
        for name in ("main", "global-remember", "a1-2", "0", "-", "a--b"):
            with self.subTest(name=name):
                self.assertTrue(features.valid(name))

    def test_rejected_names(self):
        for name in ("", "Upper", "under_score", "two words", "a.b", "a/b", "å", "hello\n", " hello"):
            with self.subTest(name=name):
                self.assertFalse(features.valid(name))


class FeatureOperations(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.js = MemoryJS()
        self.projects = await self.js.key_value("projects")
        self.registry = await self.js.key_value("registry")
        await self.projects.put("_active", b"demo")

    async def bot(self, name, status, online=True, age_ms=0):
        rec = {"name": name, "status": status, "online": online,
               "lastSeen": int(time.time() * 1000) - age_ms}
        await self.registry.put(f"agent.{name}", json.dumps(rec).encode())

    async def test_migration_preserves_legacy_workspace_and_is_idempotent(self):
        # Existing boards and streams stay at the original namespace, not a copied bucket.
        legacy = MemoryKV()
        self.js.buckets["boards_demo"] = legacy
        await legacy.put("spec", b"legacy requirements")
        first = await features.list_features(self.projects, "demo")
        self.assertEqual(len(first), 1)
        self.assertEqual(first[0]["name"], "main")
        self.assertEqual(first[0]["branch"], "feature/main")
        self.assertEqual(first[0]["ns"], "demo")
        self.assertEqual((await self.projects.get("featureactive.demo")).value, b"main")
        self.assertEqual(await features.active_ns(self.projects, "demo"), "demo")
        self.assertEqual((await (await self.js.key_value("boards_demo")).get("spec")).value, b"legacy requirements")
        self.assertEqual(await features.list_features(self.projects, "demo"), first)

        await features.add(self.projects, "demo", "new-feature")
        self.assertEqual([r["name"] for r in await features.list_features(self.projects, "demo")], ["main", "new-feature"])
        self.assertEqual(await features.active_ns(self.projects, "demo"), "demo")
        self.assertEqual(await features.active_ns(self.projects, "other"), "other")

    async def test_add_rejects_bad_names_and_duplicates_without_overwriting(self):
        for name in ("Bad", "a_b", "a\n", ""):
            with self.subTest(name=name), self.assertRaises(ValueError):
                await features.add(self.projects, "demo", name)
        rec = await features.add(self.projects, "demo", "new-feature")
        self.assertEqual(rec["branch"], "feature/new-feature")
        with self.assertRaisesRegex(ValueError, "already exists"):
            await features.add(self.projects, "demo", "new-feature")
        self.assertEqual(json.loads((await self.projects.get("feature.demo.new-feature")).value), rec)

    async def test_switch_guard_uses_live_registry_and_preserves_active_when_blocked(self):
        await features.add(self.projects, "demo", "new-feature")
        await self.bot("homer", "working on T1")
        with patch.object(runner, "ensure_project_infra", new_callable=AsyncMock) as ensure:
            result = await runner.feature_op(self.js, "use", {"feature": "new-feature"})
            self.assertFalse(result["ok"])
            self.assertIn("homer", result["error"])
            self.assertEqual((await self.projects.get("featureactive.demo")).value, b"main")
            ensure.assert_not_awaited()

            await self.bot("homer", "retrying T1")
            self.assertFalse((await runner.feature_op(self.js, "guard", {}))["ok"])
            await self.bot("homer", "idle")
            await self.bot("offline", "working", online=False)
            await self.bot("stale", "working", age_ms=120_000)
            result = await runner.feature_op(self.js, "use", {"feature": "new-feature"})
            self.assertEqual(result, {"ok": True, "active": "new-feature", "branch": "feature/new-feature", "ns": "demo-new-feature"})
            self.assertEqual(await features.active_ns(self.projects, "demo"), "demo-new-feature")
            ensure.assert_awaited_once_with(self.js, "demo-new-feature")

            result = await runner.feature_op(self.js, "use", {"feature": "main"})
            self.assertEqual(result["ns"], "demo")
            self.assertEqual((await self.projects.get("featureactive.demo")).value, b"main")

    async def test_unknown_feature_does_not_change_active(self):
        await features.list_features(self.projects, "demo")
        result = await features.switch(self.projects, "demo", "missing", [])
        self.assertFalse(result["ok"])
        self.assertIn("missing", result["error"])
        self.assertEqual((await self.projects.get("featureactive.demo")).value, b"main")


class RemoveFeature(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import subprocess
        import tempfile
        self.js = MemoryJS()
        env = patch.dict("os.environ")
        env.start()
        self.addCleanup(env.stop)
        __import__("os").environ.pop("AGENTBOARD_WORKDIR", None)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.cfg = {"workdir": self.tmp.name}
        await features.list_features(self.js.buckets["projects"], "p")
        await features.add(self.js.buckets["projects"], "p", "old")
        self.clone = Path(self.tmp.name) / "p" / "general" / "repo"
        self.clone.mkdir(parents=True)
        for a in (["init", "-q", "-b", "main"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"], ["branch", "feature/old"]):
            subprocess.run(["git", "-C", str(self.clone), *a], check=True)
        self.js.buckets["boards_p-old"] = MemoryKV()

    def branches(self):
        return runner.run_git(self.clone, "branch", "--list", "feature/old").stdout.strip()

    async def remove(self, name="old", busy=()):
        with patch.object(runner, "working_agents", AsyncMock(return_value=list(busy))):
            return await runner.feature_op(self.js, "remove", {"project": "p", "feature": name}, self.cfg)

    async def test_success(self):
        res = await self.remove()
        self.assertTrue(res["ok"], res)
        self.assertNotIn("feature.p.old", self.js.buckets["projects"].data)
        self.assertNotIn("boards_p-old", self.js.buckets)
        self.assertEqual(self.branches(), "")
        self.assertIn("feature.p.main", self.js.buckets["projects"].data)

    async def test_missing_bucket_and_branch_ok(self):
        del self.js.buckets["boards_p-old"]
        runner.run_git(self.clone, "branch", "-D", "feature/old")
        self.assertTrue((await self.remove())["ok"])

    async def test_unknown(self):
        self.assertIn("no feature", (await self.remove("nope"))["error"])

    async def test_only_feature(self):
        await self.js.buckets["projects"].delete("feature.p.old")
        res = await self.remove("main")
        self.assertIn("only feature", res["error"])

    async def test_active(self):
        await features.switch(self.js.buckets["projects"], "p", "old", [])
        res = await self.remove("old")
        self.assertFalse(res["ok"])
        self.assertIn("switch to another feature first", res["error"])

    async def test_busy(self):
        res = await self.remove(busy=["bob"])
        self.assertFalse(res["ok"])
        self.assertIn("bob", res["error"])
        self.assertIn("feature.p.old", self.js.buckets["projects"].data)
        self.assertIn("boards_p-old", self.js.buckets)


if __name__ == "__main__":
    unittest.main()
