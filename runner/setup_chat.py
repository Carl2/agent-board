"""Setup chat: general talks with the human in a scratch clone and finds setup, build and test commands."""
import asyncio
import json
import re
import subprocess
from pathlib import Path

KEYS = ("setup_cmd", "build_cmd", "test_cmd")
TIMEOUT = 900

PROMPT = """You help a human to find the commands that set up, build and test a project.
You work in a scratch clone of the project. You can run any command in it. You do not need approval.
Try the commands. Make sure that each command works before you suggest it.
Rules:
- Use short, simple sentences (ASD-STE100 Simplified Technical English).
- setup_cmd runs one time in a new clone, before build and test.
- build_cmd and test_cmd run after setup_cmd.
- Do not change files that you want to keep. The clone is only for tests.
- You may read the other projects below, for example to see how they are set up.
- Run commands only in the scratch clone (your working directory). Do not run commands in other projects.
At the end of your answer, write one fenced json block with only the commands that you found and tested:
```json
{{"setup_cmd": "...", "build_cmd": "...", "test_cmd": "..."}}
```
Current commands: {current}
Other projects (read only):
{others}
Conversation until now:
{history}
Human: {message}
"""


def scratch_path(workdir, ns):
    return Path(workdir) / ns / "setup_chat" / "repo"


def ensure_clone(repo, dest, base):
    """Create the scratch clone, or reset it to the base branch. It is separate from the developer clones."""
    dest = Path(dest)
    if (dest / ".git").exists():
        cmds = [["fetch", "origin"], ["checkout", "-f", "-B", "scratch", f"origin/{base}"], ["clean", "-fdx"]]
    else:
        dest.parent.mkdir(parents=True, exist_ok=True)
        r = subprocess.run(["git", "clone", str(repo), str(dest)], capture_output=True, text=True)
        if r.returncode:
            raise RuntimeError(f"git clone failed: {r.stderr.strip()}")
        cmds = [["checkout", "-f", "-B", "scratch", f"origin/{base}"]]
    for c in cmds:
        r = subprocess.run(["git", "-C", str(dest), *c], capture_output=True, text=True)
        if r.returncode:
            raise RuntimeError(f"git {c[0]} failed: {r.stderr.strip()}")
    return dest


def summarize_others(projects):
    lines = []
    for p in projects or []:
        parts = [f"name={p.get('name', '')}", f"repo={p.get('repo', '')}"] + [f"{k}={p.get(k) or ''}" for k in KEYS]
        lines.append("- " + ", ".join(parts))
    return "\n".join(lines) or "(none)"


def build_prompt(req, others=None):
    hist = "\n".join(f"{'Human' if h.get('role') == 'user' else 'General'}: {h.get('text', '')}"
                     for h in req.get("history") or [] if isinstance(h, dict))
    return PROMPT.format(current=json.dumps(req.get("current") or {}), others=summarize_others(others), history=hist or "(none)", message=req.get("message", ""))


def parse_reply(text):
    """Return (reply without the json block, commands found)."""
    cmds = {}
    blocks = list(re.finditer(r"```json\s*(.*?)```", text, re.S))
    for m in reversed(blocks):
        try:
            data = json.loads(m.group(1))
        except ValueError:
            continue
        if isinstance(data, dict):
            cmds = {k: data[k].strip() for k in KEYS if isinstance(data.get(k), str) and data[k].strip()}
            text = text[:m.start()] + text[m.end():]
            break
    return text.strip(), cmds


async def opencode_agent(model, cwd, prompt):
    """Run opencode in cwd; return the text of its answer."""
    proc = await asyncio.create_subprocess_exec(
        "opencode", "run", "--standalone", "-m", model, "--auto", "--format", "json", prompt,
        cwd=str(cwd), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT, limit=2**24)
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), TIMEOUT)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        raise RuntimeError("the agent took too long")
    parts = []
    for line in out.decode(errors="replace").splitlines():
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        if isinstance(ev, dict) and ev.get("type") == "text":
            parts.append(((ev.get("part") or {}).get("text")) or "")
    return "\n".join(p for p in parts if p)


async def handle(workdir, ns, project, req, model, agent=opencode_agent, others=None):
    """ops.project.setup_chat: {project, message, history, current} -> {ok, reply, commands}."""
    if not (req.get("message") or "").strip():
        return {"ok": False, "error": "The message is empty."}
    repo = (project or {}).get("repo") or (req.get("repo") or "").strip()
    if not repo:
        return {"ok": False, "error": "There is no saved project and no repo."}
    base = (project or {}).get("base") or req.get("base") or "main"
    try:
        dest = await asyncio.to_thread(ensure_clone, repo, scratch_path(workdir, ns), base)
    except RuntimeError as e:
        return {"ok": False, "error": str(e)}
    answer = await agent(model, dest, build_prompt(req, others))
    reply, cmds = parse_reply(answer)
    return {"ok": True, "reply": reply, "commands": cmds}
