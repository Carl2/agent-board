"""Exercise feature switching and legacy data against an isolated JetStream server."""
import asyncio
import json
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import features  # noqa: E402
import nats  # noqa: E402
import runner  # noqa: E402


@unittest.skipUnless(shutil.which("nats-server"), "nats-server is not installed")
class FeaturesJetStream(unittest.IsolatedAsyncioTestCase):
    async def test_migration_guard_and_isolated_workspaces(self):
        with tempfile.TemporaryDirectory() as store:
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            server = subprocess.Popen(["nats-server", "-a", "127.0.0.1", "-p", str(port), "-js", "-sd", store],
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            nc = None
            try:
                async def ignore_connect_error(_error):
                    pass

                for _ in range(50):
                    try:
                        nc = await nats.connect(f"nats://127.0.0.1:{port}", allow_reconnect=False,
                                                connect_timeout=0.1, error_cb=ignore_connect_error)
                        break
                    except (OSError, nats.errors.NoServersError):
                        await asyncio.sleep(0.1)
                self.assertIsNotNone(nc, "NATS did not start")
                js = nc.jetstream()
                await runner.ensure_global_infra(js)
                await runner.ensure_project_infra(js, "demo")
                projects = await js.key_value("projects")
                registry = await js.key_value("registry")
                old_boards = await js.key_value("boards_demo")
                await projects.put("_active", b"demo")
                await old_boards.put("spec", b"legacy spec")
                await js.publish("p.demo.chat.user", b"legacy chat")
                await registry.put("agent.homer", json.dumps({"name": "homer", "online": True,
                                   "status": "working on T1", "lastSeen": runner.now_ms()}).encode())

                main = await features.active(projects, "demo")
                self.assertEqual(main["name"], "main")
                self.assertEqual(await features.active_ns(projects, "demo"), "demo")
                await features.add(projects, "demo", "next")
                blocked = await runner.feature_op(js, "use", {"feature": "next"})
                self.assertFalse(blocked["ok"])
                self.assertIn("homer", blocked["error"])
                self.assertEqual(await features.active_ns(projects, "demo"), "demo")

                await registry.put("agent.homer", json.dumps({"name": "homer", "online": True,
                                   "status": "idle", "lastSeen": runner.now_ms()}).encode())
                switched = await runner.feature_op(js, "use", {"feature": "next"})
                self.assertEqual((switched["ok"], switched["branch"], switched["ns"]),
                                 (True, "feature/next", "demo-next"))
                new_boards = await js.key_value("boards_demo-next")
                await new_boards.put("spec", b"new spec")
                await js.publish("p.demo-next.chat.user", b"new chat")
                self.assertEqual((await old_boards.get("spec")).value, b"legacy spec")
                self.assertEqual((await new_boards.get("spec")).value, b"new spec")
                self.assertEqual((await js.get_msg("CHAT_demo", 1)).data, b"legacy chat")
                self.assertEqual((await js.get_msg("CHAT_demo-next", 1)).data, b"new chat")

                back = await runner.feature_op(js, "use", {"feature": "main"})
                self.assertEqual(back["ns"], "demo")
                self.assertEqual((await (await js.key_value("boards_" + back["ns"])).get("spec")).value, b"legacy spec")
                self.assertEqual([r["name"] for r in await features.list_features(projects, "demo")], ["main", "next"])
            finally:
                if nc:
                    await nc.close()
                server.terminate()
                server.wait(timeout=10)


if __name__ == "__main__":
    unittest.main()
