"""Serves only the operations (diagram rendering, project check) on an existing NATS server and seeds one project,
so the viewer can be tested without any LLM. Used by viewer/test/run-design-test.sh."""
import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import nats  # noqa: E402
import runner  # noqa: E402


async def main():
    nc = await nats.connect(os.environ["NATS_URL"])
    js = nc.jetstream()
    await runner.ensure_global_infra(js)
    await runner.ensure_project_infra(js, "t")
    projects = await js.key_value("projects")
    await projects.put("project.t", json.dumps({"name": "t", "repo": os.environ.get("FILES_REPO", "/x"), "base": "main", "context": "", "build_cmd": "", "test_cmd": ""}).encode())
    await projects.put("_active", b"t")
    if os.environ.get("FILES_FEATURE"):
        boards = await js.key_value("boards_t")
        await boards.put("run", json.dumps({"feature": os.environ["FILES_FEATURE"], "base": "main", "status": "running", "started": 1}).encode())
    await runner.serve_ops(nc, js, runner.load_config())
    print("ops ready", flush=True)
    await asyncio.Event().wait()


asyncio.run(main())
