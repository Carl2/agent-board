"""Verify saved project commands in a new, disposable clone."""
import asyncio
import tempfile
from pathlib import Path

import flow
import setup_chat


def verify(workdir, project):
    root = Path(workdir)
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="project-verify-", dir=root) as tmp:
        try:
            clone = setup_chat.ensure_clone(project["repo"], Path(tmp) / "repo", project.get("base") or "main")
        except (OSError, RuntimeError, KeyError) as e:
            return {"ok": False, "step": "clone", "output": str(e)}
        ok, results = flow.verify(clone, project)
        output = "\n".join(f"[{r['step']}] {r['output']}".rstrip() for r in results)
        return {"ok": ok, "step": results[-1]["step"] if results else None, "output": output}


async def handle(workdir, project):
    return await asyncio.to_thread(verify, workdir, project)
