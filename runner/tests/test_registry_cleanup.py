"""Registry reconciliation on startup and configuration switches."""
import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import flow  # noqa: E402
import runner  # noqa: E402
from nats.js.errors import KeyNotFoundError, NoKeysError  # noqa: E402


class MemoryRegistry:
    def __init__(self):
        self.data = {}

    async def keys(self):
        if not self.data:
            raise NoKeysError()
        return list(self.data)

    async def get(self, key):
        if key not in self.data:
            raise KeyNotFoundError()
        return SimpleNamespace(value=self.data[key])

    async def put(self, key, value):
        self.data[key] = value

    async def delete(self, key):
        self.data.pop(key, None)


def config(*names, disabled=()):
    return {"providers": {}, "agents": {
        name: {"role": "general" if name == "general" else "developer", "model": "p/m",
               "enabled": name not in disabled} for name in names
    }}


class RegistryCleanup(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.registry = MemoryRegistry()
        self.js = SimpleNamespace(key_value=AsyncMock(return_value=self.registry))
        self.nc = SimpleNamespace(jetstream=lambda: self.js, close=AsyncMock())
        self.connect = patch.object(runner.nats, "connect", AsyncMock(return_value=self.nc))
        self.ensure = patch.object(runner, "ensure_global_infra", AsyncMock())
        self.connect.start()
        self.ensure.start()
        self.addCleanup(self.connect.stop)
        self.addCleanup(self.ensure.stop)

    async def register_all(self, cfg):
        with patch.object(runner, "load_config", return_value=cfg):
            await runner.register_all()

    async def test_switch_removes_old_and_disabled_agents_keeps_other_keys(self):
        await self.register_all(config("general", "homer", "lisa", "shared"))
        await self.registry.put("unrelated", b"preserve")
        await self.registry.put("agent.disabled", b"old")
        await self.register_all(config("general", "lars", "heiko", "shared", "disabled", disabled=("disabled",)))
        self.assertEqual(set(self.registry.data), {"agent.general", "agent.lars", "agent.heiko", "agent.shared", "unrelated"})
        self.assertEqual(self.registry.data["unrelated"], b"preserve")
        self.assertEqual(json.loads(self.registry.data["agent.shared"])["status"], "offline")
        bots = await flow.Ctx(None, None, None, None, None, None, self.registry).bots()
        self.assertEqual([bot["name"] for bot in bots], ["heiko", "lars", "shared"])
        await self.register_all(config("general", "homer", "lisa", "shared"))
        self.assertEqual(set(self.registry.data), {"agent.general", "agent.homer", "agent.lisa", "agent.shared", "unrelated"})

    async def test_empty_registry_and_no_bot_config(self):
        await runner.clean_registry(self.js, config("general"))
        self.assertEqual(await flow.Ctx(None, None, None, None, None, None, self.registry).bots(), [])
        await self.register_all(config("general"))
        self.assertEqual(await flow.Ctx(None, None, None, None, None, None, self.registry).bots(), [])

    async def test_previous_runner_stopping_late_does_not_restore_stale_entry(self):
        old = config("general", "homer")
        new = config("general", "lars")
        await self.register_all(new)
        with patch.object(runner, "load_config", return_value=new):
            await runner.unregister(self.js, old, "homer")
        self.assertEqual(set(self.registry.data), {"agent.general", "agent.lars"})

    async def test_cleanup_error_is_not_silenced_and_connection_is_closed(self):
        await self.registry.put("agent.homer", b"old")
        self.registry.delete = AsyncMock(side_effect=RuntimeError("delete failed"))
        with self.assertRaisesRegex(RuntimeError, "delete failed"):
            await self.register_all(config("general"))
        self.nc.close.assert_awaited_once()

    async def test_individual_runner_cleans_before_starting_heartbeat(self):
        cfg = config("general", "lars")
        await self.registry.put("agent.homer", b"old")
        clean = runner.clean_registry

        async def stop_after_cleanup(js, loaded):
            await clean(js, loaded)
            raise RuntimeError("cleaned")

        with patch.object(runner, "load_config", return_value=cfg), \
             patch.object(runner, "clean_registry", side_effect=stop_after_cleanup), \
             patch.object(runner, "heartbeat_loop") as heartbeat:
            with self.assertRaisesRegex(RuntimeError, "cleaned"):
                await runner.main("lars")
            heartbeat.assert_not_called()
        self.assertNotIn("agent.homer", self.registry.data)

    async def test_bots_ignores_entry_deleted_during_listing(self):
        await self.registry.put("agent.homer", b"old")
        self.registry.get = AsyncMock(side_effect=KeyNotFoundError())
        self.assertEqual(await flow.Ctx(None, None, None, None, None, None, self.registry).bots(), [])
