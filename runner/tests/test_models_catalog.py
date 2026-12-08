"""OpenCode model catalog parsing and failure fallback."""
import asyncio
import json
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import models_catalog  # noqa: E402


SAMPLE = json.dumps({"location": {"directory": "/home/example"}, "data": [
    {"providerID": "openrouter", "id": "vendor/model", "name": "Model",
     "type": "chat", "cost": [{"input": 1.5, "output": 6, "cache": {"read": 0.1}},
                               {"tier": {"type": "context", "size": 200000}, "input": 3, "output": 12}],
     "settings": {"apiKey": "must-not-leak"}},
    {"providerID": "local", "id": "model", "name": "Local", "cost": []},
    {"providerID": "free", "id": "model", "cost": [{"input": 0, "output": 0}]},
    {"providerID": "p", "id": "image", "type": "image"},
]})


class Catalog(unittest.TestCase):
    def test_parse_models_and_prices(self):
        models = models_catalog.parse(SAMPLE)
        self.assertEqual([m["id"] for m in models], ["free/model", "local/model", "openrouter/vendor/model"])
        self.assertEqual(models[0], {"id": "free/model", "provider": "free", "name": "model",
                                     "cost": [{"input": 0, "output": 0}]})
        self.assertIsNone(models[1]["cost"])
        self.assertEqual(models[2]["cost"][1]["tier"]["size"], 200000)
        self.assertNotIn("settings", models[2])

    def test_listing_success(self):
        with mock.patch.object(models_catalog.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, SAMPLE)) as run:
            result = models_catalog.listing()
        self.assertTrue(result["ok"])
        self.assertEqual(len(result["models"]), 3)
        self.assertEqual(run.call_args.args[0], ["opencode", "api", "get", "/api/model"])

    def test_failures_return_empty_list_and_error(self):
        for outcome in (FileNotFoundError(), subprocess.TimeoutExpired("opencode", 8),
                        subprocess.CalledProcessError(1, "opencode", stderr="secret"),
                        subprocess.CompletedProcess([], 0, "invalid"),
                        subprocess.CompletedProcess([], 0, '{"data": []}'),
                        subprocess.CompletedProcess([], 0, '{"data": [{}]}')):
            with self.subTest(outcome=outcome):
                kwargs = {"side_effect": outcome} if isinstance(outcome, Exception) else {"return_value": outcome}
                with mock.patch.object(models_catalog.subprocess, "run", **kwargs):
                    result = models_catalog.listing()
                self.assertFalse(result["ok"])
                self.assertEqual(result["models"], [])
                self.assertTrue(result["error"])
                self.assertNotIn("secret", result["error"])

    def test_config_op_does_not_need_registry_or_block_event_loop(self):
        import runner
        expected = {"ok": True, "models": []}
        with mock.patch.object(runner.models_catalog, "listing", return_value=expected), \
             mock.patch.object(runner, "working_agents", side_effect=AssertionError("unexpected registry lookup")):
            self.assertEqual(asyncio.run(runner.config_op(None, "models", {})), expected)


if __name__ == "__main__":
    unittest.main()
