#!/usr/bin/env python3
"""Agent runner: wakes one agent when signals arrive in its inbox.

    runner.py <agent>        run the agent (the agent with "ops": true also serves the project/archive operations)
    runner.py --register     publish every configured agent (model, location) to the registry as offline

Every project has its own workspace in NATS (streams SIGNALS_<ns>, CHAT_<ns>, ACTIVITY_<ns>, buckets
boards_<ns>, seen_<ns>, subjects p.<ns>.*), where <ns> is the project name. Only registry and projects are global.
The runner follows the active project: when it changes, the agent re-binds to that project's inbox.

For each wake it drains the agent's durable JetStream consumer, skips signals it has
already handled, runs `opencode run --format json` with the agent's role prompt, streams
every tool call to the ACTIVITY stream, and acks only after the run succeeded.
The runner, not the LLM, enforces idempotency, retries and the activity status.
"""
import asyncio
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

import nats
import agentcfg
import diagrams
import ext_diff
import native_edit
import plots
import features
import files
import flow
import locales
import models_catalog
import projects as project_support
import setup_chat
import userwork
import verify_op
from nats.errors import TimeoutError as NatsTimeout
from nats.js.errors import BucketNotFoundError, NoKeysError, NotFoundError

HERE = Path(__file__).resolve().parent
URL = os.environ.get("NATS_URL", "nats://127.0.0.1:4222")
MAX_RUN_SECONDS = 20 * 60
MAX_ATTEMPTS = 3
MAX_BLOCKED_STREAK = 3  # runs in a row of one bot on one task that end without any result
HEARTBEAT_SECONDS = 15


def log(agent, msg):
    print(time.strftime("%H:%M:%S"), f"[{agent}]", msg, flush=True)


def now_ms():
    return int(time.time() * 1000)


LOADED = {"name": None, "locale": None}


def load_config():
    LOADED["name"] = agentcfg.active_name(HERE)
    LOADED["locale"] = locales.active_name(HERE)
    return agentcfg.load(HERE, LOADED["name"])


async def config_op(js, op, req):
    if op == "models":
        return await asyncio.to_thread(models_catalog.listing)
    busy = await working_agents(js)
    loaded = LOADED["name"] or agentcfg.active_name(HERE)
    if op == "list":
        return agentcfg.listing(HERE, loaded, busy)
    if op == "select":
        return agentcfg.select(HERE, loaded, busy, req.get("name"))
    if op == "restart":
        return restart_team(busy)
    if op in agentcfg.WRITE_OPS:
        return getattr(agentcfg, op)(HERE, busy, req)
    return {"ok": False, "error": f"unknown operation config.{op}"}


async def locale_op(js, op, req):
    busy = await working_agents(js)
    loaded = LOADED["locale"] or locales.active_name(HERE)
    if op == "list":
        return locales.listing(HERE, loaded, busy)
    if op == "select":
        return locales.select(HERE, loaded, busy, req.get("name"))
    if op == "save":
        return locales.save(HERE, req.get("name"), req.get("vars"))
    if op == "copy":
        return locales.copy(HERE, req.get("src"), req.get("dst"))
    if op == "delete":
        return locales.delete(HERE, req.get("name"))
    if op == "restart":
        return restart_team(busy)
    return {"ok": False, "error": f"unknown operation locale.{op}"}


def restart_team(busy):
    if busy:
        return {"ok": False, "error": f"{', '.join(busy)} is working right now. Wait until it is idle."}
    team = HERE / "team.sh"
    subprocess.Popen(["bash", "-c", f'sleep 1; "{team}" stop; "{team}" start'], start_new_session=True,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return {"ok": True, "restarting": True}


# ---------------------------------------------------------------- infrastructure

def ns_of(name):
    return re.sub(r"[^A-Za-z0-9_-]", "_", name)


def names(ns):
    return {
        "signals": f"SIGNALS_{ns}",
        "chat": f"CHAT_{ns}",
        "activity": f"ACTIVITY_{ns}",
        "boards": f"boards_{ns}",
        "seen": f"seen_{ns}",
    }


async def ensure_global_infra(js):
    from nats.js.api import KeyValueConfig
    for bucket, history in (("registry", 1), ("projects", 5)):
        try:
            await js.key_value(bucket)
        except BucketNotFoundError:
            await js.create_key_value(KeyValueConfig(bucket=bucket, history=history))


async def ensure_project_infra(js, ns):
    """Create the streams and buckets of one project workspace if they do not exist yet."""
    from nats.js.api import KeyValueConfig, StreamConfig
    n = names(ns)
    for key, subject in (("signals", f"p.{ns}.board.*.inbox"), ("chat", f"p.{ns}.chat.>"), ("activity", f"p.{ns}.activity.>")):
        try:
            await js.stream_info(n[key])
        except NotFoundError:
            await js.add_stream(StreamConfig(name=n[key], subjects=[subject]))
    for key, history in (("boards", 20), ("seen", 1)):
        try:
            await js.key_value(n[key])
        except BucketNotFoundError:
            await js.create_key_value(KeyValueConfig(bucket=n[key], history=history))


def provider_info(cfg, model):
    prov = model.split("/")[0]
    info = cfg.get("providers", {}).get(prov, {})
    return {"provider": info.get("label", prov), "location": info.get("location", "")}


async def register(js, cfg, agent, online, status="idle"):
    acfg = cfg["agents"][agent]
    reg = await js.key_value("registry")
    entry = {
        "name": agent,
        "role": acfg["role"],
        "model": acfg["model"],
        "tier": acfg.get("tier", "hard"),
        **provider_info(cfg, acfg["model"]),
        "host": socket.gethostname(),
        "online": online,
        "status": status,
        "lastSeen": now_ms(),
    }
    await reg.put(f"agent.{agent}", json.dumps(entry).encode())


async def clean_registry(js, cfg):
    """Remove agent entries not enabled in the loaded configuration."""
    reg = await js.key_value("registry")
    enabled = {name for name, agent in cfg["agents"].items() if agent.get("enabled", True)}
    try:
        keys = await reg.keys()
    except NoKeysError:
        return
    for key in keys:
        if key.startswith("agent.") and key[6:] not in enabled:
            await reg.delete(key)


async def unregister(js, cfg, agent):
    try:
        await register(js, cfg, agent, False, "offline")
    finally:
        # A previous-config runner can stop after its replacement starts.
        await clean_registry(js, load_config())


async def get_project(js, cfg=None, name=None):
    """The named (default: active) project record, or None when there is none."""
    projects = await js.key_value("projects")
    try:
        if name is None:
            name = (await projects.get("_active")).value.decode()
        rec = json.loads((await projects.get(f"project.{name}")).value)
        rec.setdefault("name", name)
        return rec
    except Exception:
        return None


# ---------------------------------------------------------------- workspace and prompt

def task_session_id(agent, ns, run_started, task, gen=0):
    """opencode accepts our own session ids as long as they start with "ses"; the same id means the same conversation.
    `gen` is bumped when a conversation turned out to be useless (the bot answered without doing anything): a new id starts clean."""
    raw = f"{agent}_{ns}_{run_started}_{task}" + (f"_g{gen}" if gen else "")
    return "ses_agentboard_" + re.sub(r"[^A-Za-z0-9_-]", "_", raw)


class SkipWake(Exception):
    """The signal refers to something that no longer exists; acknowledge it and move on."""


def workdir(cfg):
    return Path(os.environ.get("AGENTBOARD_WORKDIR") or cfg.get("workdir") or ".")


def run_git(repo, *args):
    p = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
    return p


async def prepare_workspace(js, ns, cfg, project, acfg, agent, signals):
    """The directory an agent works in. Clones persist between wakes.
    Returns (cwd, extra environment, opencode session id or None). A developer keeps one opencode session per task, so
    rework and rebase wakes of the same task continue the conversation (cheap, the code is still in context) while a new
    task starts clean. The run's start time is in the id, so an archived and restarted run never resumes an old session."""
    wd = workdir(cfg)
    boards = await js.key_value(names(ns)["boards"])

    async def rec(key):
        try:
            return json.loads((await boards.get(key)).value)
        except Exception:
            return None

    if acfg["role"] == "general":
        dest = flow.ensure_clone(project["repo"], wd / ns / "general" / "repo", agent)
        run_git(dest, "fetch", "-q", "origin")
        run = await rec("run")
        if not run or run.get("status") != "running":
            # no run in progress: look at the base branch as it is in the real repo
            run_git(dest, "checkout", "-q", "-f", "-B", project["base"], f"origin/{project['base']}")
        return dest, {}, None

    if acfg["role"] == "developer":
        sig = next((x for x in signals if x.get("kind") in ("task_assigned", "changes_requested", "rebase_needed")), None)
        if not sig:
            raise SkipWake("no task signal")
        tid = sig["task"]
        task, run = await rec(f"task.{tid}"), await rec("run")
        if not task or not run or task.get("assignee") != agent:
            raise SkipWake(f"task {tid} is not assigned to {agent} any more")
        general = wd / ns / "general" / "repo"
        if not (general / ".git").exists():
            raise SkipWake("the General's clone does not exist")
        dest = flow.ensure_clone(general, wd / ns / agent / "repo", agent)
        run_git(dest, "fetch", "-q", "--prune", "origin")
        branch, feature = task["branch"], run["feature"]
        have = run_git(dest, "rev-parse", "--verify", "--quiet", f"origin/{branch}").returncode == 0
        run_git(dest, "checkout", "-q", "-f", "-B", branch, f"origin/{branch}" if have else f"origin/{feature}")
        run_git(dest, "clean", "-fdq")
        if task.get("status") in ("assigned", "changes_requested", "needs_rebase"):
            task["status"] = "in_progress"
            await boards.put(f"task.{tid}", json.dumps(task, ensure_ascii=False).encode())
        return dest, {"BOARD_TASK": tid}, task_session_id(agent, ns, run.get("started", 0), tid, int(task.get("session_gen", 0)))

    wd_other = wd / ns / agent
    wd_other.mkdir(parents=True, exist_ok=True)
    return wd_other, {}, None


async def task_unfinished(js, ns, agent, signals):
    """True when a bot's run ended while its task is still waiting for it: not delivered (done), not reported blocked."""
    sig = next((x for x in signals if x.get("kind") in ("task_assigned", "changes_requested", "rebase_needed")), None)
    if not sig:
        return False
    boards = await js.key_value(names(ns)["boards"])
    try:
        task = json.loads((await boards.get(f"task.{sig['task']}")).value)
    except Exception:
        return False
    return task.get("assignee") == agent and task.get("status") in ("assigned", "in_progress", "changes_requested", "needs_rebase")


async def new_session_generation(js, ns, signals):
    sig = next((x for x in signals if x.get("kind") in ("task_assigned", "changes_requested", "rebase_needed")), None)
    if not sig:
        return
    boards = await js.key_value(names(ns)["boards"])
    try:
        task = json.loads((await boards.get(f"task.{sig['task']}")).value)
        task["session_gen"] = int(task.get("session_gen", 0)) + 1
        await boards.put(f"task.{sig['task']}", json.dumps(task, ensure_ascii=False).encode())
    except Exception:
        pass


async def bot_safety_net(js, ns, agent, signals, reason):
    """A bot's wake ended but the task is not done: tell the General instead of leaving it hanging."""
    sig = next((x for x in signals if x.get("kind") in ("task_assigned", "changes_requested", "rebase_needed")), None)
    if not sig:
        return
    boards = await js.key_value(names(ns)["boards"])
    try:
        task = json.loads((await boards.get(f"task.{sig['task']}")).value)
    except Exception:
        return
    if task.get("assignee") != agent or task.get("status") not in ("assigned", "in_progress", "changes_requested", "needs_rebase"):
        return
    streak = int(task.get("blocked_streak", 0)) + 1
    task["blocked_streak"] = streak
    task["status"] = "failed" if streak >= MAX_BLOCKED_STREAK else "blocked"
    await boards.put(f"task.{sig['task']}", json.dumps(task, ensure_ascii=False).encode())
    try:
        old = json.loads((await boards.get(f"feedback.{sig['task']}")).value)
    except Exception:
        old = {}
    keep = f"\n\nThe instructions it was working on:\n{old['comment']}" if old.get("comment") and old.get("kind") != "blocked" else ""
    if streak >= MAX_BLOCKED_STREAK:
        reason += f" That is {streak} times in a row without any progress, so the task is marked failed. Give it to another bot (`board reassign`) or ask the human."
    fb = {"round": task.get("round", 0), "from": agent, "kind": "blocked", "comment": reason + keep, "ts": now_ms()}
    await boards.put(f"feedback.{sig['task']}", json.dumps(fb).encode())
    await js.publish(f"p.{ns}.board.general.inbox", json.dumps({"task": sig["task"], "from": agent, "kind": "task_blocked", "round": task.get("round", 0)}).encode())


def build_instructions(role, project):
    """Everything that does not change between wakes: tools, project notes, role. It goes into opencode's system prompt
    (the `instructions` setting), where the provider can cache it across sessions; in the user message it cannot be."""
    role_text = (HERE / "roles" / f"{role}.md").read_text()
    common = (
        (HERE / "roles" / "common.md").read_text()
        .replace("{{PROJECT}}", project["name"])
        .replace("{{REPO}}", project["repo"])
        .replace("{{BASE}}", project["base"])
        .replace("{{CONTEXT}}", project.get("context") or "(no extra project notes)")
    )
    return f"{common}\n\n{role_text}\n"


def write_instructions(cfg, ns, agent, role, project):
    path = workdir(cfg) / ns / agent / "instructions.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    text = build_instructions(role, project)
    if not path.exists() or path.read_text() != text:  # identical bytes between wakes, so the cache keeps matching
        path.write_text(text)
    return path


#Wake up
def build_wake_message(agent, signals, details="", retry=False, stopped=False):
    lines = "\n".join(
        f"- {json.dumps(s, ensure_ascii=False)}"
        + (" — The human marked this message Bug fix / Ad hoc." if s.get("kind") == "user_message" and s.get("bugfix") is True else "")
        for s in signals
    )
    text = (
        f"# This wake\nYou are `{agent}`. You were woken by these signals (oldest first):\n{lines}\n\n"
        "Follow your Agent Board instructions (your role and the `board` tool are in your system instructions). "
        "Do the work for these signals now, then stop."
    )
    if details:
        text += "\n\n" + details
    if stopped:
        text += ("\n\nNOTE: the human stopped you (kill switch) while you were working; your process was killed and your current task was set to blocked. "
                 "Your work so far is kept on your branch. The human has now sent new information: read it with `board history` (and the task/feedback boards), "
                 "then continue the task from where you were. When the task is finished, run `board done` as usual.")
    if retry:
        text += ("\n\nIMPORTANT: your previous attempt at this stopped before the task was finished (it ended with just a short message, "
                 "and the task was neither delivered nor reported as blocked). A one-line acknowledgement is NOT an answer. "
                 "Do the work now: change the code, commit, and finish with `board done`; or, if you truly cannot, run `board blocked` and say why.")
    return text


async def wake_details(js, ns, agent, signals):
    """For a bot's task wake: the task and the latest instructions, spelled out in the message itself, so there is nothing to overlook."""
    sig = next((x for x in signals if x.get("kind") in ("task_assigned", "changes_requested", "rebase_needed")), None)
    if not sig:
        return ""
    boards = await js.key_value(names(ns)["boards"])

    async def rec(key):
        try:
            return json.loads((await boards.get(key)).value)
        except Exception:
            return None
    tid = sig["task"]
    task, fb = await rec(f"task.{tid}"), await rec(f"feedback.{tid}")
    out = [f"## Your task: {tid}" + (f" - {task.get('title')}" if task else ""),
           f"Start with `board read task.{tid}` and `board read feedback.{tid}`, then work, commit, and run `board done {tid}`."]
    if fb and fb.get("comment") and sig.get("kind") != "task_assigned":
        out.append(f"## Latest instructions ({fb.get('kind')}, round {fb.get('round')}, from {fb.get('from')})\n{trim(fb['comment'], 3500)}")
    return "\n\n".join(out)


def seen_key(agent, s):
    """Key under which a handled signal is remembered. NATS KV keys may not start or end with a dot."""
    parts = [s.get(k, "") for k in ("task", "kind", "round", "from")]
    if s.get("n"):  # a deliberate re-send (for example the human deciding again) must not be skipped as a duplicate
        parts.append(s["n"])
    raw = ".".join(str(p) for p in parts)
    return agent + "." + re.sub(r"[^A-Za-z0-9._=-]", "_", raw).strip(".")


# ---------------------------------------------------------------- chat, status, activity

async def post_chat(js, ns, agent, kind, text, session=None):
    body = {"from": agent, "kind": kind, "text": text, "ts": now_ms()}
    if session:
        body["session"] = session
    await js.publish(f"p.{ns}.chat.{agent}", json.dumps(body).encode())


def trim(v, limit=2000):
    if isinstance(v, str):
        return v if len(v) <= limit else v[:limit] + f"… [{len(v) - limit} more chars]"
    if isinstance(v, dict):
        return {k: trim(x, limit) for k, x in v.items()}
    if isinstance(v, list):
        return [trim(x, limit) for x in v[:50]]
    return v


def activity_from_event(agent, session, ev):
    """Turn one `opencode run --format json` event into an ACTIVITY record (or None)."""
    part = ev.get("part", {})
    kind = ev.get("type")
    base = {"agent": agent, "session": session, "ts": ev.get("timestamp", now_ms())}
    if kind == "tool_use":
        st = part.get("state", {})
        t = st.get("time") or {}
        return {
            **base,
            "kind": "tool",
            "tool": part.get("tool"),
            "status": st.get("status"),
            "input": trim(st.get("input"), 4000),
            "output": trim(st.get("output"), 2000),
            "exit": ((st.get("metadata") or {}).get("metadata") or {}).get("exit"),
            "ms": (t["end"] - t["start"]) if "start" in t and "end" in t else None,
        }
    if kind == "text":
        return {**base, "kind": "text", "text": trim(part.get("text", ""), 4000)}
    if kind == "step_finish":
        return {**base, "kind": "step", "tokens": part.get("tokens"), "cost": part.get("cost"), "reason": part.get("reason")}
    return None


async def publish_activity(js, ns, agent, rec):
    await js.publish(f"p.{ns}.activity.{agent}", json.dumps(rec, ensure_ascii=False).encode())


def inline_config(instructions_path):
    """opencode reads this like a config file; it is merged with the user's own config (providers, models)."""
    try:
        cfg = json.loads(os.environ.get("OPENCODE_CONFIG_CONTENT", "") or "{}")
    except ValueError:
        cfg = {}
    cfg["instructions"] = list(cfg.get("instructions", [])) + [str(instructions_path)]
    return json.dumps(cfg)


RUNNING = {}  # agent -> the opencode subprocess it is running now


def new_state():
    return {"status": "idle", "stopped": False, "stopped_task": None, "task": None, "ns": None, "stopped_note": False}


async def put_agent_state(js, ns, agent, stopped, task=None):
    boards = await js.key_value(names(ns)["boards"])
    rec = {"agent": agent, "stopped": stopped, "task": task, "ts": now_ms()}
    await boards.put(f"agent.{agent}.state", json.dumps(rec).encode())


async def set_task_status(js, ns, agent, task_id, frm, to):
    """Set the agent's task to `to`, only when it is the agent's own and currently in one of `frm`."""
    if not task_id:
        return False
    boards = await js.key_value(names(ns)["boards"])
    try:
        task = json.loads((await boards.get(f"task.{task_id}")).value)
    except Exception:
        return False
    if task.get("assignee") != agent or task.get("status") not in frm:
        return False
    task["status"] = to
    await boards.put(f"task.{task_id}", json.dumps(task, ensure_ascii=False).encode())
    return True


async def apply_stop(js, ns, agent, state):
    """Kill the agent's opencode process, mark it stopped, block its current task."""
    was_busy = state["status"] == "working"
    state["stopped"] = True
    task = state.get("task") if was_busy else None
    proc = RUNNING.get(agent)
    if proc is not None and proc.returncode is None:
        try:
            proc.kill()
        except ProcessLookupError:
            pass
    if await set_task_status(js, ns, agent, task, ("assigned", "in_progress", "changes_requested", "needs_rebase"), "blocked"):
        state["stopped_task"] = task
    state["status"] = "stopped"
    await put_agent_state(js, ns, agent, True, state.get("stopped_task"))
    await register_status(js, agent, state)
    log(agent, "stopped by the human")


async def register_status(js, agent, state):
    cb = state.get("register")
    if cb:
        await cb("stopped" if state["stopped"] else state["status"])


async def apply_resume(js, ns, agent, state):
    """Clear the stopped flag; the task blocked by the stop goes back to in_progress."""
    if not state["stopped"]:
        return
    state["stopped"] = False
    state["stopped_note"] = True
    if await set_task_status(js, ns, agent, state.get("stopped_task"), ("blocked",), "in_progress"):
        pass
    state["stopped_task"] = None
    state["status"] = "idle"
    await put_agent_state(js, ns, agent, False)
    await register_status(js, agent, state)
    log(agent, "resumed by the human")


def defer_while_stopped(state, signals):
    """True when the wake must be left alone: the agent is stopped and no signal is from the human."""
    if not state["stopped"]:
        return False
    return not any(s.get("kind") == "user_message" for s in signals)


async def resume_signal(js, ns, agent, task):
    sig = {"task": task, "from": "user", "kind": "user_message", "round": now_ms()}
    await js.publish(f"p.{ns}.board.{agent}.inbox", json.dumps(sig).encode())


async def run_opencode(js, ns, agent, model, cwd, prompt, session, extra_env, project_name, wd, instructions_path, oc_session):
    env = dict(os.environ, BOARD_AGENT=agent, BOARD_NS=ns, BOARD_PROJECT=project_name, BOARD_WORKDIR=str(wd), PATH=f"{HERE / 'bin'}:{os.environ['PATH']}",
               OPENCODE_CONFIG_CONTENT=inline_config(instructions_path), **extra_env)
    if session:
        env["BOARD_SESSION"] = session
    logfile = HERE / "logs" / f"{agent}-{time.strftime('%Y%m%d-%H%M%S')}.log"
    logfile.parent.mkdir(exist_ok=True)
    cmd = ["opencode", "run", "--standalone", "-m", model, "--auto", "--archived", "--format", "json",
           "--title", f"{agent} {time.strftime('%H:%M:%S')}"]
    if oc_session:
        cmd += ["--session", oc_session]
    cmd.append(prompt)
    proc = await asyncio.create_subprocess_exec(
        *cmd, cwd=cwd, env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT, limit=2**24
    )
    RUNNING[agent] = proc

    tools = 0

    async def pump():
        nonlocal tools
        with open(logfile, "wb") as out:
            async for raw in proc.stdout:
                out.write(raw)
                try:
                    ev = json.loads(raw)
                    if isinstance(ev, dict) and ev.get("type") == "tool_use":
                        tools += 1
                    rec = activity_from_event(agent, session, ev)
                except ValueError:
                    text = raw.decode(errors="replace").strip()
                    rec = {"agent": agent, "session": session, "ts": now_ms(), "kind": "log", "text": trim(text, 1000)} if text else None
                if rec:
                    await publish_activity(js, ns, agent, rec)

    pump_task = asyncio.create_task(pump())
    try:
        code = await asyncio.wait_for(proc.wait(), MAX_RUN_SECONDS)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        code = -1
    finally:
        RUNNING.pop(agent, None)
    await pump_task
    return code, logfile, tools


# ---------------------------------------------------------------- operations service (project check, archive and reset)

def git(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True)


def check_project(repo, base):
    out = {"ok": False, "warnings": []}
    if not Path(repo).is_dir():
        out["error"] = f"{repo} is not a directory"
        return out
    if git(repo, "rev-parse", "--is-inside-work-tree").returncode != 0:
        out["error"] = f"{repo} is not a git repository"
        return out
    head = git(repo, "symbolic-ref", "--short", "HEAD").stdout.strip()
    out["current_branch"] = head
    if git(repo, "rev-parse", "--verify", "--quiet", base).returncode != 0:
        out["error"] = f"branch '{base}' does not exist (current branch is '{head}')"
        return out
    dirty = [l for l in git(repo, "status", "--porcelain").stdout.splitlines() if l.strip()]
    out["dirty_count"] = len(dirty)
    if dirty:
        out["warnings"].append(f"{len(dirty)} uncommitted change(s) in the working tree. Agents never touch it: each works in its own git clone.")
    if head != base:
        out["warnings"].append(f"The working tree is on '{head}', not '{base}'.")
    out["ok"] = True
    return out


async def export_stream(js, name, outdir):
    count = 0
    try:
        info = await js.stream_info(name)
    except NotFoundError:
        return 0
    if info.state.messages == 0:
        return 0
    with open(outdir / f"{name}.jsonl", "w") as f:
        for seq in range(info.state.first_seq, info.state.last_seq + 1):
            try:
                msg = await js.get_msg(name, seq)
            except NotFoundError:
                continue
            f.write(json.dumps({
                "seq": msg.seq, "subject": msg.subject, "time": msg.time.isoformat(),
                "headers": msg.headers, "data": (msg.data or b"").decode(errors="replace"),
            }, ensure_ascii=False) + "\n")
            count += 1
    return count


async def working_agents(js):
    reg = await js.key_value("registry")
    busy = []
    for key in await reg.keys():
        e = json.loads((await reg.get(key)).value)
        if e.get("online") and e.get("status", "").startswith(("working", "retrying")) and time.time() * 1000 - e.get("lastSeen", 0) < 60_000:
            busy.append(e["name"])
    return busy


async def archive_and_reset(js, cfg):
    busy = await working_agents(js)
    if busy:
        return {"ok": False, "error": f"{', '.join(busy)} is working right now. Wait until it is idle."}
    project = await get_project(js)
    if not project:
        return {"ok": False, "error": "There is no active project."}
    ns = await project_ns(js, project)
    n = names(ns)
    streams = [n["signals"], n["chat"], n["activity"], "KV_" + n["boards"], "KV_" + n["seen"]]
    stamp = time.strftime("%Y%m%d-%H%M%S")
    outdir = Path(os.environ.get("AGENTBOARD_ARCHIVE", HERE / "archive")) / f"{project['name']}-{stamp}"
    outdir.mkdir(parents=True)
    counts = {name: await export_stream(js, name, outdir) for name in streams}
    (outdir / "manifest.json").write_text(json.dumps({"project": project, "archivedAt": stamp, "counts": counts}, indent=2))
    for name in streams:
        try:
            await js.purge_stream(name)
        except NotFoundError:
            pass
    # the agents' working clones belong to the run that was just archived (the real repo is never touched)
    shutil.rmtree(workdir(cfg) / ns, ignore_errors=True)
    return {"ok": True, "dir": str(outdir), "counts": counts}


async def project_ns(js, project):
    return await features.active_ns(await js.key_value("projects"), project["name"])


async def feature_remove(js, cfg, projects, name, feature):
    act = await features.active(projects, name)
    rec = await features.remove(projects, name, feature, act["name"], await working_agents(js))
    ns = features.feature_ns(name, rec)
    try:
        await js.delete_key_value(f"boards_{ns}")
    except (BucketNotFoundError, NotFoundError):
        pass
    clone = workdir(cfg) / features.feature_ns(name, act) / "general" / "repo"
    if (clone / ".git").exists():
        run_git(clone, "branch", "-D", rec["branch"])  # a missing branch is not an error
    return {"ok": True, "removed": rec["name"]}


async def feature_op(js, op, req, cfg=None):
    projects = await js.key_value("projects")
    name = req.get("project")
    if not name:
        try:
            name = (await projects.get("_active")).value.decode()
        except Exception:
            return {"ok": False, "error": "There is no active project."}
    try:
        if op == "list":
            act = await features.active(projects, name)
            return {"ok": True, "active": act["name"], "features": await features.list_features(projects, name)}
        if op == "guard":
            return await features.guard(projects, name, await working_agents(js))
        if op == "add":
            return {"ok": True, "feature": await features.add(projects, name, req.get("feature", ""))}
        if op == "remove":
            return await feature_remove(js, cfg, projects, name, req.get("feature", ""))
        if op == "use":
            res = await features.switch(projects, name, req.get("feature", ""), await working_agents(js))
            if res["ok"]:
                await ensure_project_infra(js, res["ns"])
            return res
    except ValueError as e:
        return {"ok": False, "error": str(e)}
    return {"ok": False, "error": f"unknown feature op '{op}'"}


async def activate_project(js, name):
    busy = await working_agents(js)
    if busy:
        return {"ok": False, "error": f"{', '.join(busy)} is working right now. Wait until it is idle before switching project."}
    project = await get_project(js, name=name)
    if not project:
        return {"ok": False, "error": f"There is no project called '{name}'."}
    await ensure_project_infra(js, await features.active_ns(await js.key_value("projects"), name))
    projects = await js.key_value("projects")
    await projects.put("_active", name.encode())
    return {"ok": True, "active": name}


async def save_project(js, rec):
    """ops.project.save: accept a project record, return {ok, project} after preparing and saving it.

    In particular, work projects may omit repo; the returned record contains the resolved path.
    """
    rec = await asyncio.to_thread(project_support.prepare, rec)
    name = rec.get("name", "")
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", name):
        raise ValueError("project name must contain only letters, digits, dash and underscore")
    projects = await js.key_value("projects")
    await projects.put(f"project.{name}", json.dumps(rec).encode())
    return {"ok": True, "project": rec}


async def files_op(js, cfg, op, req):
    """Read-only file browsing (files.py) for the named project: the General's clone if it exists, else the real repo."""
    project = await get_project(js, name=req.get("project"))
    if not project:
        return {"ok": False, "error": f"There is no project called '{req.get('project')}'."}
    ns = await project_ns(js, project)
    clone = workdir(cfg) / ns / "general" / "repo"
    has_clone = (clone / ".git").exists()
    repo = clone if has_clone else Path(project["repo"])
    feature = None
    try:
        kv = await js.key_value(f"boards_{ns}")
        feature = json.loads((await kv.get("run")).value).get("feature")
    except Exception:
        pass
    return await asyncio.to_thread(files.dispatch, op, req, repo, has_clone, feature, (project.get("base"),))


async def setup_chat_op(js, cfg, req):
    project = await get_project(js, name=req.get("project"))
    if not project and not (req.get("repo") or "").strip():
        return {"ok": False, "error": f"There is no project called '{req.get('project')}'."}
    model = cfg["agents"]["general"]["model"]
    kv = await js.key_value("projects")
    others = []
    try:
        keys = [k for k in await kv.keys() if k.startswith("project.")]
    except Exception:
        keys = []
    for k in keys:
        if k == f"project.{req.get('project')}":
            continue
        try:
            rec = json.loads((await kv.get(k)).value)
        except Exception:
            continue
        rec.setdefault("name", k[len("project."):])
        others.append(rec)
    if project:
        ns = await project_ns(js, project)
    else:
        ns = "unsaved_" + re.sub(r"[^A-Za-z0-9_-]", "_", str(req.get("project") or "new"))
    return await setup_chat.handle(workdir(cfg), ns, project, req, model, others=others)


async def project_verify_op(js, cfg, req):
    project = await get_project(js, name=req.get("project"))
    if not project:
        return {"ok": False, "step": None, "output": f"There is no project called '{req.get('project')}'."}
    return await verify_op.handle(workdir(cfg), project)


async def user_op(js, cfg, op, req):
    """The human's own branch (userwork.py): edits made in the Files tab."""
    project = await get_project(js, name=req.get("project"))
    if not project:
        return {"ok": False, "error": f"There is no project called '{req.get('project')}'."}
    return await userwork.handle(js, workdir(cfg), await project_ns(js, project), project, op, req)


async def plot_export(js, cfg, req):
    """Save a plot's source and/or image into docs/plots/<id>/ on the feature branch (the General's clone)."""
    project = await get_project(js, name=req.get("project"))
    if not project:
        return {"ok": False, "error": f"There is no project called '{req.get('project')}'."}
    ns = await project_ns(js, project)
    clone = workdir(cfg) / ns / "general" / "repo"
    feature = None
    try:
        feature = json.loads((await (await js.key_value(f"boards_{ns}")).get("run")).value).get("feature")
    except Exception:
        pass
    return await asyncio.to_thread(plots.export, clone, feature, req)


async def ext_diff_op(js, cfg, op, req):
    """ops.tools.get/set (global external_diff_cmd) and ops.tools.review (launch the tool for a task)."""
    if op == "get":
        cfg_ = project_support.read_config()
        return {"ok": True, "external_diff_cmd": cfg_.get("external_diff_cmd") or "",
                "native_edit_cmd": cfg_.get("native_edit_cmd") or ""}
    if op == "set":
        if "native_edit_cmd" in req and "external_diff_cmd" not in req:
            key = "native_edit_cmd"
        else:
            key = "external_diff_cmd"
        cmd = req.get(key) or ""
        if not isinstance(cmd, str):
            return {"ok": False, "error": f"{key} must be a string"}
        project_support.set_config_key(key, cmd.strip())
        if key == "external_diff_cmd" and "native_edit_cmd" in req:
            ne = req.get("native_edit_cmd") or ""
            if not isinstance(ne, str):
                return {"ok": False, "error": "native_edit_cmd must be a string"}
            project_support.set_config_key("native_edit_cmd", ne.strip())
        return {"ok": True}
    if op == "edit":
        project = await get_project(js, name=req.get("project"))
        if not project:
            return {"ok": False, "error": f"There is no project called '{req.get('project')}'."}
        ns = await project_ns(js, project)
        clone = workdir(cfg) / ns / "general" / "repo"
        if not (clone / ".git").exists():
            return {"ok": False, "error": "The General's clone does not exist yet."}
        return await asyncio.to_thread(
            native_edit.edit_file, clone, req.get("branch"), req.get("path"),
            project_support.effective_edit_cmd(project))
    if op != "review":
        return {"ok": False, "error": f"unknown operation ops.tools.{op}"}
    project = await get_project(js, name=req.get("project"))
    if not project:
        return {"ok": False, "error": f"There is no project called '{req.get('project')}'."}
    ns = await project_ns(js, project)
    try:
        boards = await js.key_value(f"boards_{ns}")
        task = json.loads((await boards.get(f"task.{req.get('task')}")).value)
    except Exception:
        return {"ok": False, "error": f"There is no task '{req.get('task')}'."}
    clone = workdir(cfg) / ns / "general" / "repo"
    if not (clone / ".git").exists():
        return {"ok": False, "error": "The General's clone does not exist yet."}
    result = await asyncio.to_thread(
        ext_diff.review_task, clone, task.get("branch"), task.get("base"),
        project_support.effective_diff_cmd(project))
    if result.get("ok") and result.get("edited", 0) > 0:
        try:
            key = f"review.{req.get('task')}"
            review = json.loads((await boards.get(key)).value)
            review.update(await asyncio.to_thread(ext_diff.refresh_review, clone, task["branch"], review["feature"]))
            await boards.put(key, json.dumps(review, ensure_ascii=False).encode())
        except Exception as e:
            return {"ok": False, "error": f"Reviewer edits were committed, but refreshing the review failed: {e}"}
    return result


async def serve_ops(nc, js, cfg):
    async def handler(msg):
        try:
            req = json.loads(msg.data or b"{}")
            if msg.subject == "ops.project.check":
                res = await asyncio.to_thread(check_project, req["repo"], req["base"])
            elif msg.subject == "ops.project.save":
                res = await save_project(js, req)
            elif msg.subject == "ops.project.setup_chat":
                res = await setup_chat_op(js, cfg, req)
            elif msg.subject == "ops.project.verify":
                res = await project_verify_op(js, cfg, req)
            elif msg.subject == "ops.project.activate":
                res = await activate_project(js, req["name"])
            elif msg.subject.startswith("ops.feature."):
                res = await feature_op(js, msg.subject.rsplit(".", 1)[1], req, cfg)
            elif msg.subject == "ops.diagram.render":
                res = await diagrams.arender(req.get("source", ""))
            elif msg.subject == "ops.plot.render":
                res = await plots.arender(req.get("source", ""))
            elif msg.subject == "ops.plot.export":
                res = await plot_export(js, cfg, req)
            elif msg.subject == "ops.archive_reset":
                res = await archive_and_reset(js, cfg)
            elif msg.subject.startswith("ops.tools."):
                res = await ext_diff_op(js, cfg, msg.subject.split(".", 2)[2], req)
            elif msg.subject.startswith("ops.config."):
                res = await config_op(js, msg.subject.split(".", 2)[2], req)
            elif msg.subject.startswith("ops.locale."):
                res = await locale_op(js, msg.subject.split(".", 2)[2], req)
            elif msg.subject.startswith("ops.user."):
                res = await user_op(js, cfg, msg.subject.split(".", 2)[2], req)
            elif msg.subject.startswith("ops.files."):
                res = await files_op(js, cfg, msg.subject.split(".", 2)[2], req)
            else:
                res = {"ok": False, "error": f"unknown operation {msg.subject}"}
        except Exception as e:
            res = {"ok": False, "error": str(e)}
        await msg.respond(json.dumps(res).encode())

    running = set()

    async def spawn(msg):  # a slow search must not hold up the other operations
        task = asyncio.create_task(handler(msg))
        running.add(task)
        task.add_done_callback(running.discard)

    await nc.subscribe("ops.>", cb=spawn)


# ---------------------------------------------------------------- git graph for the viewer

def graph_signature(repo, feature):
    refs = run_git(repo, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads", "refs/remotes/origin").stdout
    return (feature or "") + "|" + refs + "|" + run_git(repo, "rev-parse", "HEAD").stdout


def topo_order(commits):
    """Oldest first; a commit always comes after its parents, commit time breaks ties."""
    import heapq
    by = {c["sha"]: c for c in commits}
    pending = {c["sha"]: sum(1 for p in c["parents"] if p in by) for c in commits}
    children = {}
    for c in commits:
        for p in c["parents"]:
            if p in by:
                children.setdefault(p, []).append(c["sha"])
    heap = [(c["ts"], i, c["sha"]) for i, c in enumerate(commits) if pending[c["sha"]] == 0]
    heapq.heapify(heap)
    order, n = [], len(commits)
    while heap:
        _, _, sha = heapq.heappop(heap)
        order.append(by[sha])
        for ch in children.get(sha, []):
            pending[ch] -= 1
            if pending[ch] == 0:
                heapq.heappush(heap, (by[ch]["ts"], n + len(order), ch))
    return order + [c for c in commits if c not in order]


def build_graph(repo, base, feature):
    """Lanes (main, feature, one per bot branch) and their commits, for the Branches tab.
    A commit belongs to the lane whose first-parent chain reaches it first; merges show as edges between lanes."""
    def G(*a):
        return run_git(repo, *a).stdout

    def has(ref):
        return run_git(repo, "rev-parse", "--verify", "--quiet", ref).returncode == 0

    base_ref = f"origin/{base}" if has(f"origin/{base}") else base
    feature = feature if feature and has(feature) else None
    lanes = [{"name": base, "ref": base_ref, "kind": "main"}]
    if feature:
        lanes.append({"name": feature, "ref": feature, "kind": "feature"})
    for b in sorted(G("for-each-ref", "--format=%(refname:short)", "refs/heads/bot/").split()):
        parts = b.split("/")
        lanes.append({"name": b, "ref": b, "kind": "bot", "bot": parts[1] if len(parts) > 2 else None})

    fork = G("merge-base", base_ref, feature).strip() if feature else ""
    assigned = {}
    for lane in lanes:
        if lane["kind"] == "bot":
            # no "--not feature": once merged, the bot commits are reachable from the feature and the lane would be empty;
            # the walk stops at the first commit already owned by main/feature (the fork point)
            chain = G("rev-list", "--first-parent", "--max-count=50", lane["ref"]).split()
        else:
            chain = G("rev-list", "--first-parent", "--max-count=400", lane["ref"]).split()
        lane["tip"] = chain[0] if chain else None
        taken = 0
        for sha in chain:
            if sha in assigned:
                break
            assigned[sha] = lane["name"]
            taken += 1
            if lane["kind"] == "main" and (sha == fork or (not fork and taken >= 3)):
                break

    commits = []
    if assigned:
        fmt = "%H%x1f%P%x1f%an%x1f%ct%x1f%s"
        out = G("log", "--no-walk", f"--format={fmt}", *assigned.keys())
        for line in out.splitlines():
            sha, parents, author, ts, subject = line.split("\x1f", 4)
            commits.append({"sha": sha, "short": sha[:7], "parents": parents.split(), "lane": assigned[sha],
                            "author": author, "ts": int(ts) * 1000, "subject": subject})
        commits = topo_order(commits)

    branches = []
    for lane in lanes[1:]:
        ahead_of = lanes[1]["ref"] if lane["kind"] == "bot" and feature else base_ref
        branches.append({
            "name": lane["name"], "kind": lane["kind"], "bot": lane.get("bot"), "tip": (lane["tip"] or "")[:7],
            "ahead": int((G("rev-list", "--count", f"{ahead_of}..{lane['ref']}") or "0").strip() or 0),
            "merged": bool(feature) and run_git(repo, "merge-base", "--is-ancestor", lane["ref"], feature).returncode == 0 and lane["kind"] == "bot",
        })
    delivered = bool(feature) and has(f"origin/{feature}") and G("rev-parse", f"origin/{feature}").strip() == G("rev-parse", feature).strip()
    return {"base": base, "feature": feature, "head": G("rev-parse", "--abbrev-ref", "HEAD").strip(), "delivered": delivered,
            "lanes": [{"name": l["name"], "kind": l["kind"], "bot": l.get("bot"), "tip": (l["tip"] or "")[:7]} for l in lanes],
            "commits": commits, "branches": branches}


async def graph_loop(js, cfg):
    """Publish the General's clone as a branch graph whenever any branch moves (bot pushes included)."""
    last = None
    while True:
        try:
            project = await get_project(js)
            if project:
                ns = await project_ns(js, project)
                repo = workdir(cfg) / ns / "general" / "repo"
                boards = await js.key_value(names(ns)["boards"])
                feature = None
                try:
                    feature = json.loads((await boards.get("run")).value).get("feature")
                except Exception:
                    pass
                if (repo / ".git").exists():
                    sig = (ns, await asyncio.to_thread(graph_signature, repo, feature))
                    if sig != last:
                        g = await asyncio.to_thread(build_graph, repo, project["base"], feature)
                        g["ts"] = now_ms()
                        await boards.put("git.graph", json.dumps(g, ensure_ascii=False).encode())
                        last = sig
                else:
                    last = None
        except Exception as e:
            print("graph loop:", e, flush=True)
        await asyncio.sleep(3)


# ---------------------------------------------------------------- main loop

async def heartbeat_loop(js, cfg, agent, state):
    while True:
        try:
            await register(js, cfg, agent, True, "stopped" if state.get("stopped") else state["status"])
        except Exception as e:
            log(agent, f"registry heartbeat failed: {e}")
        await asyncio.sleep(HEARTBEAT_SECONDS)


async def main(agent):
    cfg = load_config()
    acfg = cfg["agents"][agent]
    nc = await nats.connect(URL)
    js = nc.jetstream()
    await ensure_global_infra(js)
    await clean_registry(js, cfg)
    state = new_state()
    state["register"] = lambda st: register(js, cfg, agent, True, st)
    hb_task = asyncio.create_task(heartbeat_loop(js, cfg, agent, state))
    if acfg.get("ops"):
        await serve_ops(nc, js, cfg)
        log(agent, "serving ops.project.check, ops.project.activate and ops.archive_reset")
        graph_task = asyncio.create_task(graph_loop(js, cfg))

    loop = asyncio.get_running_loop()
    stop = asyncio.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)

    async def work():
        bound = None  # (ns, psub, seen)
        ctl_subs = []

        async def on_stop(msg):
            try:
                await apply_stop(js, state["ns"], agent, state)
            except Exception as e:
                log(agent, f"stop failed: {e}")

        async def on_resume(msg):
            try:
                if state["stopped"]:
                    await resume_signal(js, state["ns"], agent, state.get("stopped_task") or state.get("task"))
            except Exception as e:
                log(agent, f"resume failed: {e}")
        warned = False
        while True:
            project = await get_project(js)
            if not project:
                if not warned:
                    log(agent, "no active project: waiting")
                    warned = True
                await asyncio.sleep(5)
                continue
            warned = False
            ns = await project_ns(js, project)
            if not bound or bound[0] != ns:
                await ensure_project_infra(js, ns)
                n = names(ns)
                psub = await js.pull_subscribe(f"p.{ns}.board.{agent}.inbox", durable=agent, stream=n["signals"])
                bound = (ns, psub, await js.key_value(n["seen"]))
                state["ns"] = ns
                for sub in ctl_subs:
                    await sub.unsubscribe()
                ctl_subs[:] = [await nc.subscribe(f"p.{ns}.ctl.stop.{agent}", cb=on_stop),
                               await nc.subscribe(f"p.{ns}.ctl.stop.all", cb=on_stop),
                               await nc.subscribe(f"p.{ns}.ctl.resume.{agent}", cb=on_resume)]
                log(agent, f"project '{project['name']}': listening on p.{ns}.board.{agent}.inbox, model {acfg['model']}")
            _, psub, seen = bound

            try:
                msgs = await psub.fetch(1, timeout=5)
            except NatsTimeout:
                continue
            if acfg["role"] == "general":  # the General handles bursts of signals in one wake; bots do one task per wake
                try:
                    msgs += await psub.fetch(20, timeout=1)
                except NatsTimeout:
                    pass

            fresh, signals = [], []
            for m in msgs:
                try:
                    s = json.loads(m.data)
                except ValueError:
                    await m.ack()
                    continue
                try:
                    await seen.get(seen_key(agent, s))
                    log(agent, f"already handled, skipping {s}")
                    await m.ack()
                except Exception:
                    fresh.append(m)
                    signals.append(s)
            if not fresh:
                continue
            if defer_while_stopped(state, signals):
                log(agent, f"stopped: leaving {len(fresh)} signal(s) unprocessed")
                for m in fresh:
                    await m.nak(delay=10)
                continue
            if state["stopped"]:
                await apply_resume(js, ns, agent, state)

            session = next((s.get("task") for s in reversed(signals) if s.get("task")), None)
            log(agent, f"[{project['name']}] woken by {len(signals)} signal(s): " + ", ".join(f"{s.get('kind')} r{s.get('round')}" for s in signals))
            state["status"] = "working"
            state["task"] = session
            await register(js, cfg, agent, True, "working")
            await post_chat(js, ns, agent, "status", "working", session)
            await publish_activity(js, ns, agent, {"agent": agent, "session": session, "ts": now_ms(), "kind": "wake", "signals": signals, "model": acfg["model"], "project": project["name"]})

            async def beat():
                while True:
                    await asyncio.sleep(20)
                    for m in fresh:
                        await m.in_progress()

            beat_task = asyncio.create_task(beat())
            started = time.time()
            skipped = False
            try:
                cwd, extra_env, oc_session = await prepare_workspace(js, ns, cfg, project, acfg, agent, signals)
                instructions = write_instructions(cfg, ns, agent, acfg["role"], project)
                details = await wake_details(js, ns, agent, signals) if acfg["role"] == "developer" else ""
                if state["stopped"]:
                    raise SkipWake("stopped before start")
                note, state["stopped_note"] = state["stopped_note"], False
                prompt = build_wake_message(agent, signals, details, stopped=note)
                code, logfile, tools = await run_opencode(js, ns, agent, acfg["model"], str(cwd), prompt, session, extra_env, project["name"], workdir(cfg), instructions, oc_session)
                if code == 0 and acfg["role"] == "developer" and oc_session and await task_unfinished(js, ns, agent, signals):
                    # The model stopped (often with just "Acknowledged.") before the task was delivered or reported blocked.
                    # Start a fresh conversation and insist, once.
                    log(agent, f"the run ended with the task neither done nor blocked ({tools} tool call(s), log {logfile.name}); retrying in a fresh conversation")
                    await new_session_generation(js, ns, signals)
                    cwd, extra_env, oc_session = await prepare_workspace(js, ns, cfg, project, acfg, agent, signals)
                    prompt = build_wake_message(agent, signals, details, retry=True)
                    code, logfile, tools = await run_opencode(js, ns, agent, acfg["model"], str(cwd), prompt, session, extra_env, project["name"], workdir(cfg), instructions, oc_session)
            except SkipWake as e:
                skipped = True
                code, logfile = 0, Path(str(e))
                log(agent, f"skipping: {e}")
            except Exception as e:
                code, logfile = -2, Path(str(e))
            finally:
                beat_task.cancel()

            secs = int(time.time() - started)
            await publish_activity(js, ns, agent, {"agent": agent, "session": session, "ts": now_ms(), "kind": "end", "code": code, "secs": secs})
            if state["stopped"]:
                state["status"] = "stopped"
                for s in signals:
                    await seen.put(seen_key(agent, s), b"1")
                for m in fresh:
                    await m.ack()
                log(agent, f"run killed by stop after {secs}s")
                await post_chat(js, ns, agent, "status", "stopped", session)
                await register(js, cfg, agent, True, "stopped")
                continue
            state["status"] = "idle"
            if code == 0:
                for s in signals:
                    await seen.put(seen_key(agent, s), b"1")
                for m in fresh:
                    await m.ack()
                log(agent, f"done in {secs}s, log {logfile.name}")
                if acfg["role"] == "developer" and not skipped:
                    await bot_safety_net(js, ns, agent, signals, "I ended my run without finishing the task or reporting a problem.")
                await post_chat(js, ns, agent, "status", "idle", session)
            else:
                attempts = max(m.metadata.num_delivered for m in fresh)
                log(agent, f"FAILED (exit {code}, attempt {attempts}/{MAX_ATTEMPTS}), log {logfile}")
                if attempts >= MAX_ATTEMPTS:
                    for m in fresh:
                        await m.ack()
                    why = "timeout" if code == -1 else f"exit {code}"
                    if acfg["role"] == "developer":
                        await bot_safety_net(js, ns, agent, signals, f"My run failed three times ({why}). Details: runner/logs/{logfile.name}.")
                    else:
                        await post_chat(js, ns, agent, "message", f"I failed three times on this ({why}). Details: runner/logs/{logfile.name}. I gave up on these signals.", session)
                    await post_chat(js, ns, agent, "status", "idle", session)
                else:
                    for m in fresh:
                        await m.nak(delay=30)
                    await post_chat(js, ns, agent, "status", f"retrying (attempt {attempts + 1})", session)
            await register(js, cfg, agent, True, "idle")

    async def supervised():
        # a crash in the worker must never be silent: log it and carry on (unacked signals are redelivered)
        while True:
            try:
                await work()
            except asyncio.CancelledError:
                raise
            except Exception:
                import traceback
                print(time.strftime("%H:%M:%S"), f"[{agent}] WORKER CRASHED, restarting in 5s:\n{traceback.format_exc()}", flush=True)
                await asyncio.sleep(5)

    worker = asyncio.create_task(supervised())
    await stop.wait()
    worker.cancel()
    hb_task.cancel()
    if acfg.get("ops"):
        graph_task.cancel()
    try:
        await unregister(js, cfg, agent)
    finally:
        await nc.close()


async def register_all():
    cfg = load_config()
    nc = await nats.connect(URL)
    try:
        js = nc.jetstream()
        await ensure_global_infra(js)
        await clean_registry(js, cfg)
        for agent in cfg["agents"]:
            if cfg["agents"][agent].get("enabled", True):
                await register(js, cfg, agent, False, "offline")
                print("registered", agent, cfg["agents"][agent]["model"])
            else:
                print("disabled", agent)
    finally:
        await nc.close()


if __name__ == "__main__":
    if sys.argv[1:] == ["--register"]:
        asyncio.run(register_all())
    elif len(sys.argv) == 2:
        asyncio.run(main(sys.argv[1]))
    else:
        sys.exit(__doc__)
