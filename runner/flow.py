"""Deterministic git workflow behind the `board` tool: the agents decide, this code does the git.

Layout (per project namespace <ns>, under $BOARD_WORKDIR):
  <ns>/general/repo      the General's clone of the real repo; it holds the feature branch and does all merges
  <ns>/<bot>/repo        a bot's clone of the General's clone; it works on bot/<bot>/<task>

Bots push only their own branches into the General's clone (git refuses pushes to its checked-out
feature branch). Nothing touches the real repo until `deliver`, which pushes the feature branch only.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

from nats.js.errors import KeyNotFoundError, NoKeysError

ACTIVE = {"assigned", "in_progress", "changes_requested", "needs_rebase"}
# Untracked paths that are build or test by-products, not forgotten source files
ARTIFACT_PARTS = {"__pycache__", "build", "node_modules", ".pytest_cache", ".mypy_cache", ".venv", "venv", "dist", "target", ".cache", "managed_components"}


def is_artifact(path):
    parts = Path(path).parts
    return path.endswith((".pyc", ".o", ".obj", ".class")) or any(p in ARTIFACT_PARTS for p in parts)


def tracked_dirty(repo):
    """Modified or staged tracked files (untracked files are not counted)."""
    return git(repo, "status", "--porcelain", "--untracked-files=no").stdout.strip()


def forgotten_files(repo):
    """Untracked, non-ignored files that are not build by-products: probably files the bot forgot to add."""
    out = git(repo, "ls-files", "--others", "--exclude-standard").stdout.splitlines()
    return [p for p in out if not is_artifact(p)]
MAX_DIFF = 300_000


def workdir():
    return Path(os.environ.get("BOARD_WORKDIR", "/tmp/opencode/agentboard"))


def general_repo(ns):
    return workdir() / ns / "general" / "repo"


def bot_repo(ns, bot):
    return workdir() / ns / bot / "repo"


def git(repo, *args, check=False):
    p = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
    if check and p.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed: {(p.stderr or p.stdout).strip()}")
    return p


def sh(cmd, cwd, timeout=1500):
    try:
        p = subprocess.run(["bash", "-lc", cmd], cwd=cwd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout or "") + (p.stderr or "")
    except subprocess.TimeoutExpired:
        return 124, f"timed out after {timeout}s"


def tail(text, n=3500):
    return text if len(text) <= n else "…" + text[-n:]


def ensure_clone(src, dest, name):
    dest = Path(dest)
    if not (dest / ".git").exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "clone", "-q", str(src), str(dest)], check=True, capture_output=True, text=True)
    git(dest, "config", "user.name", name)
    git(dest, "config", "user.email", f"{name}@agentboard.local")
    return dest


FILE_ARG = re.compile(r":file\s+(\S+)")


def lint_org_files(repo, base_ref):
    """Org source blocks write their :file output relative to the .org file's own folder, and :mkdirp does not create
    that folder (it only applies to tangling). Check every :file line this branch added: the folder must be in the repo."""
    problems = []
    changed = git(repo, "diff", "--name-only", f"{base_ref}...HEAD").stdout.split()
    for path in changed:
        if not path.endswith(".org"):
            continue
        diff = git(repo, "diff", "-U0", f"{base_ref}...HEAD", "--", path).stdout
        org_dir = Path(path).parent
        for line in diff.splitlines():
            if not line.startswith("+") or line.startswith("+++") or "begin_src" not in line.lower():
                continue
            m = FILE_ARG.search(line)
            if not m or m.group(1).startswith(("/", "~", "http")):
                continue
            target = m.group(1)
            parent = (org_dir / target).parent
            if str(parent) == "." or git(repo, "ls-files", "--", f"{parent}/").stdout.strip():
                continue
            hint = target[len(org_dir.name) + 1:] if str(org_dir) != "." and target.startswith(org_dir.name + "/") else target
            problems.append(
                f"{path}: `:file {target}` is relative to the .org file's own folder, so it writes to {parent}/, which is not in the repo. "
                f"(Org's :mkdirp does not create folders for :file.) Use `:file {hint}` and commit the folder, for example "
                f"`mkdir -p {org_dir / Path(hint).parent} && touch {org_dir / Path(hint).parent}/.gitkeep`."
            )
    return problems


class Ctx:
    def __init__(self, js, nc, ns, agent, project, kv, registry):
        self.js, self.nc, self.ns, self.agent, self.project, self.kv, self.registry = js, nc, ns, agent, project, kv, registry

    async def get(self, key):
        try:
            return json.loads((await self.kv.get(key)).value)
        except (KeyNotFoundError, ValueError):
            return None

    async def put(self, key, obj):
        await self.kv.put(key, json.dumps(obj, ensure_ascii=False).encode())

    async def tasks(self):
        try:
            keys = [k for k in await self.kv.keys() if k.startswith("task.")]
        except NoKeysError:
            return {}
        out = {}
        for k in keys:
            rec = await self.get(k)
            if rec is not None:
                out[k[5:]] = rec
        return out

    async def update_task(self, tid, **fields):
        rec = await self.get(f"task.{tid}")
        if rec is None:
            raise RuntimeError(f"no task '{tid}'")
        rec.update(fields)
        await self.put(f"task.{tid}", rec)
        return rec

    async def signal(self, to, kind, task, round_=0, verdict=None, **extra):
        # "n" makes every send unique: the runner skips signals it has already handled, and a deliberate re-send
        # (for example the same task assigned again after a reset) must never be mistaken for a duplicate.
        body = {"task": task, "from": self.agent, "kind": kind, "round": round_, "n": int(time.time() * 1000), **extra}
        if verdict:
            body["verdict"] = verdict
        await self.js.publish(f"p.{self.ns}.board.{to}.inbox", json.dumps(body).encode())

    async def chat(self, text, kind="message"):
        body = {"from": self.agent, "kind": kind, "text": text, "ts": int(time.time() * 1000)}
        await self.js.publish(f"p.{self.ns}.chat.{self.agent}", json.dumps(body).encode())

    async def run_rec(self):
        rec = await self.get("run")
        if not rec:
            raise RuntimeError("no run started: the General must run `board run start` first")
        return rec

    async def bots(self):
        out = []
        try:
            keys = await self.registry.keys()
        except NoKeysError:
            return out
        for key in keys:
            if not key.startswith("agent."):
                continue
            try:
                e = json.loads((await self.registry.get(key)).value)
            except KeyNotFoundError:  # removed after listing
                continue
            if e.get("role") == "developer":
                e["online"] = bool(e.get("online")) and time.time() * 1000 - e.get("lastSeen", 0) < 45_000
                out.append(e)
        return sorted(out, key=lambda e: e["name"])


def _setup_stamp(cwd):
    r = subprocess.run(["git", "rev-parse", "--absolute-git-dir"], cwd=cwd, capture_output=True, text=True)
    return Path(r.stdout.strip()) / "agent-board-setup-hash" if r.returncode == 0 and r.stdout.strip() else None


def verify(clone, project):
    """Run the project's setup, build and test commands in order in the clone."""
    results = []
    for label, key in (("setup", "setup_cmd"), ("build", "build_cmd"), ("tests", "test_cmd")):
        cmd = (project or {}).get(key)
        if not cmd:
            continue
        stamp = None
        if label == "setup":
            stamp = _setup_stamp(clone)
            digest = hashlib.sha256(cmd.encode()).hexdigest()
            if stamp is not None and stamp.exists() and stamp.read_text().strip() == digest:
                continue
        code, out = sh(cmd, clone)
        results.append({"step": label, "cmd": cmd, "ok": code == 0, "output": out, "tail": tail(out)})
        if code != 0:
            break
        if stamp is not None:
            stamp.write_text(digest)
    return all(r["ok"] for r in results), results


def gate(project, cwd):
    """Build and test the tree in `cwd` with the project's commands."""
    ok, results = verify(cwd, project)
    return ok, [{k: v for k, v in result.items() if k != "output"} for result in results]


def gate_text(results):
    return "\n".join(f"[{r['step']}] {'OK' if r['ok'] else 'FAILED'}: {r['cmd']}" + ("" if r["ok"] else "\n" + r["tail"]) for r in results) or "(no setup, build or test commands configured for this project)"


# ------------------------------------------------------------------ General

async def run_start(ctx, feature, review):
    review = bool(review or ctx.project.get("kind") == "work")
    repo = general_repo(ctx.ns)
    if not (repo / ".git").exists():
        print("The General's clone is missing; the runner creates it before each wake.", file=sys.stderr)
        return 1
    base = ctx.project["base"]
    git(repo, "fetch", "-q", "origin")
    if git(repo, "rev-parse", "--verify", "--quiet", feature).returncode == 0:
        git(repo, "checkout", "-q", feature, check=True)
    else:
        git(repo, "checkout", "-q", "-B", feature, f"origin/{base}", check=True)
    git(repo, "config", "receive.denyCurrentBranch", "refuse")
    await ctx.put("run", {"feature": feature, "base": base, "review": review, "status": "running", "started": int(time.time() * 1000), "repo": str(repo)})
    head = git(repo, "rev-parse", "--short", "HEAD").stdout.strip()
    print(f"run started: feature branch '{feature}' (from {base}, at {head}) in {repo}; review each task: {'yes' if review else 'no'}")
    return 0


async def team(ctx):
    tasks = await ctx.tasks()
    for b in await ctx.bots():
        active = [t for t, r in tasks.items() if r.get("assignee") == b["name"] and r.get("status") in ACTIVE]
        state = "OFFLINE" if not b["online"] else ("busy with " + ",".join(active) if active or b.get("status") != "idle" else "free")
        print(f"{b['name']:8} {b.get('model', '?'):40} takes {b.get('tier', 'hard'):7} tasks  {state}")
    return 0


async def dispatch(ctx):
    """Give every ready task to a free bot. A task is ready when it is planned, owned by a developer and all its dependencies are merged."""
    run = await ctx.run_rec()
    tasks = await ctx.tasks()
    bots = await ctx.bots()
    busy = {r.get("assignee") for r in tasks.values() if r.get("status") in ACTIVE}
    free = [b for b in bots if b["online"] and b["name"] not in busy and b.get("status") == "idle"]
    ready = sorted(
        (t for t, r in tasks.items() if r.get("owner") == "developer" and r.get("status") == "planned"
         and all(tasks.get(d, {}).get("status") == "merged" for d in r.get("depends_on", []))),
        # hardest first: they have the fewest bots to choose from
        key=lambda t: (-rank(tasks[t].get("difficulty")), len(t), t),
    )
    assigned = []
    for tid in [t for t in ready if tasks[t].get("pinned_bot")]:
        bot = tasks[tid]["pinned_bot"]
        if not any(b["name"] == bot for b in free):
            continue  # the human chose this bot: the task waits for it, it is not given to another one
        free = [b for b in free if b["name"] != bot]
        await ctx.update_task(tid, assignee=bot, branch=f"bot/{bot}/{tid}", status="assigned", base=run["feature"], round=0)
        await ctx.signal(bot, "task_assigned", tid, 0)
        assigned.append(f"{tid}->{bot}")
    for tid in ready:
        if tasks[tid].get("pinned_bot"):
            continue
        need = rank(tasks[tid].get("difficulty"))
        # the lowest tier that is good enough goes first: trivial work to the cheapest bot, a stronger one helps out when it is busy
        able = sorted((b for b in free if rank(b.get("tier", "hard")) >= need), key=lambda b: (rank(b.get("tier", "hard")), b["name"]))
        if not able:
            continue
        bot = able[0]["name"]
        free = [b for b in free if b["name"] != bot]
        r = await ctx.update_task(tid, assignee=bot, branch=f"bot/{bot}/{tid}", status="assigned", base=run["feature"], round=0)
        await ctx.signal(bot, "task_assigned", tid, 0)
        assigned.append(f"{tid}->{bot}")
    waiting = [t for t, r in tasks.items() if r.get("owner") == "developer" and r.get("status") == "planned" and t not in ready]
    print("assigned:", ", ".join(assigned) or "nothing")
    print("ready but no free bot of the right kind (a task needs a bot of its tier or stronger):", ", ".join(t for t in ready if not any(a.startswith(t + "->") for a in assigned)) or "none")
    print("waiting for dependencies:", ", ".join(sorted(waiting)) or "none")
    print("free bots left:", ", ".join(b["name"] for b in free) or "none")
    return 0


# Bots take tasks up to their tier, tasks are given to the lowest adequate tier first. A task without a difficulty counts as hard.
RANK = {"trivial": 0, "easy": 1, "hard": 2}


def rank(value):
    return RANK.get(value, RANK["hard"])


AUTO_ROUND_CAP = 10  # whatever max_rounds says: an automatic back-and-forth must end


async def rework(ctx, tid, comment, kind="changes_requested", human=False):
    """Send a task back to its bot. Rounds the human asked for (human=True) are not limited: the cap only stops
    automatic ping-pong (failed builds, conflicts, a bot that keeps stopping)."""
    task = await ctx.get(f"task.{tid}")
    if not task:
        print(f"no task '{tid}'", file=sys.stderr)
        return 1
    rnd = int(task.get("round", 0)) + 1
    auto = int(task.get("auto_rounds", 0)) + (0 if human else 1)
    cap = min(int(task.get("max_rounds", 3)), AUTO_ROUND_CAP)
    if not human and auto > cap:
        await ctx.update_task(tid, status="failed")
        print(f"task {tid} hit its limit of {cap} automatic rounds: marked failed. Ask the human how to proceed (for example give it to another bot with `board reassign`).")
        return 3
    await ctx.put(f"feedback.{tid}", {"round": rnd, "from": ctx.agent, "kind": kind, "comment": comment, "human": human, "ts": int(time.time() * 1000)})
    status = "needs_rebase" if kind == "rebase_needed" else "changes_requested"
    await ctx.update_task(tid, status=status, round=rnd, auto_rounds=auto, blocked_streak=0)
    await ctx.signal(task["assignee"], kind, tid, rnd)
    print(f"sent {tid} back to {task['assignee']} (round {rnd}; {auto}/{cap} automatic rounds used, {kind})")
    return 0


async def reassign(ctx, tid, bot):
    """Give a task that is not merged yet to another bot. The new bot continues on the old bot's commits."""
    run = await ctx.run_rec()
    task = await ctx.get(f"task.{tid}")
    if not task or task.get("owner") != "developer":
        print(f"no developer task '{tid}'", file=sys.stderr)
        return 1
    if task.get("status") == "merged":
        print(f"{tid} is already merged", file=sys.stderr)
        return 1
    bots = {b["name"]: b for b in await ctx.bots()}
    if bot not in bots:
        print(f"'{bot}' is not a developer bot. Bots: {', '.join(sorted(bots)) or 'none'}", file=sys.stderr)
        return 1
    if task.get("assignee") == bot:
        print(f"{tid} is already assigned to {bot}", file=sys.stderr)
        return 1
    tasks = await ctx.tasks()
    busy = [t for t, r in tasks.items() if r.get("assignee") == bot and r.get("status") in ACTIVE and t != tid]
    if busy or not bots[bot]["online"]:
        print(f"{bot} cannot take it now: {'offline' if not bots[bot]['online'] else 'busy with ' + ', '.join(busy)}", file=sys.stderr)
        return 1
    repo = general_repo(ctx.ns)
    old_branch, new_branch = task.get("branch"), f"bot/{bot}/{tid}"
    if old_branch and old_branch != new_branch and git(repo, "rev-parse", "--verify", "--quiet", old_branch).returncode == 0:
        git(repo, "branch", "-f", new_branch, old_branch, check=True)  # the new bot continues from the old bot's commits
    old = await ctx.get(f"feedback.{tid}") or {}
    note = f"Reassigned from {task.get('assignee')} to you. Continue on this branch: it already has {task.get('assignee')}'s commits (see `git log`).\nThe latest instructions were:\n{old.get('comment', '(none)')}"
    await ctx.put(f"feedback.{tid}", {"round": int(task.get("round", 0)), "from": ctx.agent, "kind": "reassigned", "comment": note, "ts": int(time.time() * 1000)})
    await ctx.update_task(tid, assignee=bot, branch=new_branch, status="assigned", base=run["feature"], blocked_streak=0, session_gen=int(task.get("session_gen", 0)) + 1)
    await ctx.signal(bot, "task_assigned", tid, int(task.get("round", 0)))
    print(f"{tid} now belongs to {bot} (branch {new_branch}, continuing from {task.get('assignee')}'s work)")
    return 0


async def pin(ctx, tid, bot):
    """The human picks the bot for a task. A planned task waits for that bot (dispatch honours `pinned_bot`); a started one is
    reassigned (refused if the bot is busy or offline). Picking a bot below the task's tier is allowed, with a warning."""
    task = await ctx.get(f"task.{tid}")
    if not task or task.get("owner") != "developer":
        print(f"no developer task '{tid}'", file=sys.stderr)
        return 1
    if task.get("status") == "merged":
        print(f"{tid} is already merged", file=sys.stderr)
        return 1
    bots = {b["name"]: b for b in await ctx.bots()}
    if bot not in bots:
        print(f"'{bot}' is not a developer bot. Bots: {', '.join(sorted(bots)) or 'none'}", file=sys.stderr)
        return 1
    if task.get("status") != "planned" and task.get("assignee") != bot:
        if await reassign(ctx, tid, bot) != 0:
            return 1
    await ctx.update_task(tid, pinned_bot=bot)
    if task.get("status") == "planned":
        print(f"{tid} is pinned to {bot}: it starts when {bot} is free")
    else:
        print(f"{tid} is pinned to {bot}")
    if rank(bots[bot].get("tier", "hard")) < rank(task.get("difficulty")):
        print(f"WARNING: {tid} is '{task.get('difficulty') or 'hard'}' but {bot} is a '{bots[bot].get('tier', 'hard')}' bot: it may struggle", file=sys.stderr)
    return 0


async def bot_list(ctx):
    """Developer bots with model, tier and state (free, busy or offline), for the viewer."""
    tasks = await ctx.tasks()
    out = []
    for b in await ctx.bots():
        busy = [t for t, r in tasks.items() if r.get("assignee") == b["name"] and r.get("status") in ACTIVE]
        state = "offline" if not b["online"] else "busy" if busy else "free"
        out.append({"name": b["name"], "model": b.get("model"), "tier": b.get("tier", "hard"), "state": state, "tasks": busy})
    return out


async def merge(ctx, tid):
    run = await ctx.run_rec()
    task = await ctx.get(f"task.{tid}")
    if not task or not task.get("branch"):
        print(f"no assigned task '{tid}'", file=sys.stderr)
        return 1
    if task.get("status") not in ("done", "in_review"):
        print(f"task {tid} is '{task.get('status')}', not done: nothing to merge", file=sys.stderr)
        return 1
    repo = general_repo(ctx.ns)
    feature, branch = run["feature"], task["branch"]
    if git(repo, "rev-parse", "--verify", "--quiet", branch).returncode != 0:
        print(f"branch {branch} is not in the General's clone: the bot did not push it", file=sys.stderr)
        return 1
    git(repo, "checkout", "-q", feature, check=True)
    # The General never keeps files of its own: anything modified here is a by-product of the last gate run
    # (for example a .pyc a bot committed by mistake, rewritten by the build), so it is discarded.
    git(repo, "reset", "-q", "--hard", "HEAD", check=True)
    git(repo, "clean", "-fdq")
    pre = git(repo, "rev-parse", "HEAD").stdout.strip()
    msg = f"Merge {tid}: {task.get('title', '')} (by {task['assignee']})"
    p = git(repo, "merge", "--no-ff", "-m", msg, branch)
    if p.returncode != 0:
        files = git(repo, "diff", "--name-only", "--diff-filter=U").stdout.split()
        git(repo, "merge", "--abort")
        text = f"Merging {branch} into {feature} conflicts in: {', '.join(files) or '(unknown)'}.\nFetch the latest {feature} (`git fetch origin`), rebase or merge it into your branch, resolve the conflicts, then run `board done {tid}` again."
        print(f"CONFLICT merging {tid}: {', '.join(files)}")
        if task.get("assignee") == "user":
            return await user_blocked(ctx, tid, f"Merging your branch {branch} into {feature} conflicts in: {', '.join(files) or '(unknown)'}. Someone merged changes to the same code in the meantime. Press 'Update from {feature}' in the Files tab, resolve the conflicts, then press Merge again.")
        return await rework(ctx, tid, text, "rebase_needed")
    ok, results = gate(ctx.project, repo)
    if not ok:
        git(repo, "reset", "-q", "--hard", pre)
        print(f"BUILD/TEST FAILED after merging {tid}; merge rolled back\n{gate_text(results)}")
        if task.get("assignee") == "user":
            return await user_blocked(ctx, tid, f"After merging your branch {branch} with the latest {feature}, the build or tests failed, so nothing was merged:\n{gate_text(results)}\nFix it on your branch in the Files tab and press Merge again.")
        text = f"After merging your branch with the latest {feature}, the build or tests failed. Fix this on your branch (fetch and rebase onto origin/{feature} first), then run `board done {tid}` again.\n\n{gate_text(results)}"
        return await rework(ctx, tid, text, "changes_requested")
    sha = git(repo, "rev-parse", "--short", "HEAD").stdout.strip()
    await ctx.update_task(tid, status="merged", merged=sha)
    print(f"merged {tid} ({branch}) into {feature} at {sha}; build and tests OK")
    return 0


# ------------------------------------------------------------------ fixes (small ad-hoc changes made by the General)

MAX_FIX_FILES = 5


def fix_name(name):
    clean = re.sub(r"[^A-Za-z0-9._-]+", "-", name).strip("-.")
    if not clean:
        raise RuntimeError(f"bad fix name '{name}'")
    return clean


async def fix_start(ctx, name):
    name = fix_name(name)
    run = await ctx.run_rec()
    repo = general_repo(ctx.ns)
    feature, branch, tid = run["feature"], f"fix/{name}", f"F{name}"
    if not (repo / ".git").exists():
        print("The General's clone is missing; the runner creates it before each wake.", file=sys.stderr)
        return 1
    if git(repo, "rev-parse", "--verify", "--quiet", feature).returncode != 0:
        print(f"feature branch {feature} is not in the General's clone", file=sys.stderr)
        return 1
    if git(repo, "rev-parse", "--verify", "--quiet", branch).returncode == 0:
        print(f"branch {branch} already exists", file=sys.stderr)
        return 1
    if tracked_dirty(repo):
        git(repo, "reset", "-q", "--hard", "HEAD")
    git(repo, "checkout", "-q", "-b", branch, feature, check=True)
    title = name.replace("-", " ").replace("_", " ")
    await ctx.put(f"task.{tid}", {"title": f"Fix: {title}", "description": f"Small fix on {branch}, made by the General.", "acceptance": "Build and tests pass; the human approves.", "owner": "general", "assignee": "general", "branch": branch, "base": feature, "status": "in_progress", "round": 0, "depends_on": [], "owns": []})
    print(f"fix {tid} started: branch {branch} (from {feature}) checked out in {repo}\nEdit files there, then run `board fix commit {name} -m MSG`.")
    return 0


async def fix_commit(ctx, name, message):
    name = fix_name(name)
    run = await ctx.run_rec()
    repo = general_repo(ctx.ns)
    branch, tid = f"fix/{name}", f"F{name}"
    cur = git(repo, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    if cur != branch:
        print(f"the General's clone is on '{cur}', not {branch}: run `board fix start {name}` first", file=sys.stderr)
        return 1
    if not await ctx.get(f"task.{tid}"):
        print(f"no task {tid}: run `board fix start {name}` first", file=sys.stderr)
        return 1
    git(repo, "add", "-A", check=True)
    files = git(repo, "diff", "--cached", "--name-only", run["feature"]).stdout.split()
    if len(files) > MAX_FIX_FILES:
        git(repo, "reset", "-q")
        print(f"this fix touches {len(files)} files (limit {MAX_FIX_FILES}): too big for a fix. Use the full flow (spec, plan, tasks) or delegate it to a bot.", file=sys.stderr)
        return 1
    if git(repo, "diff", "--cached", "--quiet").returncode != 0:
        git(repo, "commit", "-q", "-m", message, check=True)
    elif not files:
        print("nothing to commit and no changes against the feature branch", file=sys.stderr)
        return 1
    log = git(repo, "log", "--format=%h\t%an\t%s", f"{run['feature']}..HEAD").stdout.strip().splitlines()
    diff = git(repo, "diff", f"{run['feature']}...HEAD").stdout
    await ctx.put(f"review.{tid}", {
        "task": tid, "bot": "general", "branch": branch, "feature": run["feature"], "round": 0,
        "commits": [dict(zip(("sha", "author", "subject"), line.split("\t", 2))) for line in log],
        "stat": git(repo, "diff", "--stat", f"{run['feature']}...HEAD").stdout,
        "diff": diff if len(diff) <= MAX_DIFF else diff[:MAX_DIFF] + "\n… [diff cut]",
        "gate": [], "ts": int(time.time() * 1000),
    })
    await ctx.update_task(tid, status="in_review")
    sha = git(repo, "rev-parse", "--short", "HEAD").stdout.strip()
    print(f"fix {tid} committed at {sha} ({len(files)} files); waiting for the human to approve it in the Plan tab")
    return 0


async def fix_merge(ctx, name):
    name = fix_name(name)
    run = await ctx.run_rec()
    tid, branch, feature = f"F{name}", f"fix/{name}", run["feature"]
    task = await ctx.get(f"task.{tid}")
    if not task:
        print(f"no task {tid}", file=sys.stderr)
        return 1
    if task.get("status") not in ("done", "in_review"):
        print(f"task {tid} is '{task.get('status')}', not in review: nothing to merge", file=sys.stderr)
        return 1
    repo = general_repo(ctx.ns)
    if git(repo, "rev-parse", "--verify", "--quiet", branch).returncode != 0:
        print(f"branch {branch} is not in the General's clone", file=sys.stderr)
        return 1
    git(repo, "checkout", "-q", "-f", feature, check=True)
    git(repo, "clean", "-fdq")
    pre = git(repo, "rev-parse", "HEAD").stdout.strip()
    p = git(repo, "merge", "--no-ff", "-m", f"Merge {tid}: {task.get('title', '')}", branch)
    if p.returncode != 0:
        files = git(repo, "diff", "--name-only", "--diff-filter=U").stdout.split()
        git(repo, "merge", "--abort")
        print(f"CONFLICT merging {branch} into {feature}: {', '.join(files) or '(unknown)'}; nothing merged", file=sys.stderr)
        return 1
    ok, results = gate(ctx.project, repo)
    if not ok:
        git(repo, "reset", "-q", "--hard", pre)
        print(f"BUILD/TEST FAILED after merging {tid}; merge rolled back\n{gate_text(results)}")
        return 1
    sha = git(repo, "rev-parse", "--short", "HEAD").stdout.strip()
    await ctx.update_task(tid, status="merged", merged=sha)
    print(f"merged {tid} ({branch}) into {feature} at {sha}; build and tests OK")
    return 0


# ------------------------------------------------------------------ the human's own branch (see userwork.py)

async def user_blocked(ctx, tid, text):
    """The human's merge did not go through: tell the human, and give the branch back for more edits."""
    if tid:
        await ctx.update_task(tid, status="in_progress")
    state = await ctx.get("userwork") or {}
    state.update(status="editing", message=text[:3000])
    await ctx.put("userwork", state)
    await ctx.chat(text)
    print("told the human; their branch stays open for more edits")
    return 0


async def merge_user(ctx):
    state = await ctx.get("userwork")
    if not state or state.get("status") != "merge_requested":
        print("the human has not asked for a merge", file=sys.stderr)
        return 1
    run = await ctx.get("run")
    branch, tid = state["branch"], state.get("task")
    if state.get("mode") == "feature" and tid and run and run.get("status") == "running":
        rc = await merge(ctx, tid)
        task = await ctx.get(f"task.{tid}")
        if task and task.get("status") == "merged":
            state.update(status="merged", message="")
            await ctx.put("userwork", state)
            await ctx.chat(f"Merged your branch {branch} into {run['feature']} at {task.get('merged')}. Your next edit starts a new branch.")
        elif rc != 0:
            await user_blocked(ctx, tid, f"I could not merge your branch {branch} into {run['feature']}; nothing was changed. See the General's log for the reason.")
        return rc
    return await deliver_user(ctx, state)


async def deliver_user(ctx, state):
    """A branch that is not based on the run's feature branch: build and test it in the human's clone, then push it to the real repo as its own branch."""
    branch = state["branch"]
    general, user = general_repo(ctx.ns), bot_repo(ctx.ns, "user")
    if git(user, "checkout", "-q", "-f", branch).returncode != 0:
        return await user_blocked(ctx, None, f"Your branch {branch} is missing in your clone.")
    git(user, "clean", "-fdq")
    ok, results = gate(ctx.project, user)
    if not ok:
        return await user_blocked(ctx, None, f"The build or tests failed on your branch {branch}, so it was not delivered:\n{gate_text(results)}\nFix it in the Files tab and press Merge again.")
    name = branch
    taken = git(general, "ls-remote", "--heads", "origin", f"refs/heads/{name}").stdout.split()
    if taken and git(general, "merge-base", "--is-ancestor", taken[0], branch).returncode != 0:
        name = f"{branch}-{time.strftime('%Y%m%d%H%M')}"
    p = git(general, "push", "origin", f"{branch}:refs/heads/{name}")
    if p.returncode != 0:
        return await user_blocked(ctx, None, f"Could not push {branch} into the real repo: {(p.stderr or p.stdout).strip()[:500]}")
    state.update(status="delivered", delivered_as=name, message="")
    await ctx.put("userwork", state)
    await ctx.chat(f"Delivered your branch as '{name}' in {ctx.project['repo']} (build and tests OK). Your working tree was not touched. To merge it yourself: cd {ctx.project['repo']} && git merge {name}")
    print(f"delivered {branch} as {name}")
    return 0


async def deliver(ctx):
    run = await ctx.run_rec()
    tasks = await ctx.tasks()
    open_ = [t for t, r in tasks.items() if r.get("owner") == "developer" and r.get("status") != "merged"]
    if open_:
        print(f"not everything is merged yet: {', '.join(sorted(open_))}", file=sys.stderr)
        return 1
    repo = general_repo(ctx.ns)
    feature = run["feature"]
    git(repo, "checkout", "-q", feature, check=True)
    p = git(repo, "push", "origin", f"{feature}:{feature}")
    if p.returncode != 0:
        print(f"could not push {feature} into the real repo: {(p.stderr or p.stdout).strip()}", file=sys.stderr)
        return 1
    commits = git(repo, "rev-list", "--count", f"origin/{run['base']}..{feature}").stdout.strip()
    run.update(status="delivered", delivered=int(time.time() * 1000))
    await ctx.put("run", run)
    print(f"delivered: branch '{feature}' ({commits} commits ahead of {run['base']}) is now in {ctx.project['repo']}. Your working tree was not touched.")
    print(f"To merge it yourself: cd {ctx.project['repo']} && git merge {feature}")
    return 0


# ------------------------------------------------------------------ bots

def own_repo():
    top = git(Path.cwd(), "rev-parse", "--show-toplevel")
    return Path(top.stdout.strip()) if top.returncode == 0 else None


async def done(ctx, tid):
    run = await ctx.run_rec()
    task = await ctx.get(f"task.{tid}")
    if not task or task.get("assignee") != ctx.agent:
        print(f"task {tid} is not assigned to {ctx.agent}", file=sys.stderr)
        return 1
    repo = own_repo()
    if repo is None or repo.resolve() != bot_repo(ctx.ns, ctx.agent).resolve():
        print(f"run this inside your own clone: {bot_repo(ctx.ns, ctx.agent)}", file=sys.stderr)
        return 1
    feature, branch = run["feature"], task["branch"]
    if git(repo, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip() != branch:
        print(f"you must be on branch {branch}", file=sys.stderr)
        return 1
    if tracked_dirty(repo):
        print("you have uncommitted changes: commit them (git add -A && git commit) and run `board done` again:\n" + tracked_dirty(repo), file=sys.stderr)
        return 1
    forgotten = forgotten_files(repo)
    if forgotten:
        print("these new files are not committed (git add them, or delete them if they are not needed), then run `board done` again:\n" + "\n".join(forgotten), file=sys.stderr)
        return 1
    git(repo, "fetch", "-q", "origin")
    ahead = git(repo, "rev-list", "--count", f"origin/{feature}..HEAD").stdout.strip()
    if ahead in ("", "0"):
        print("your branch has no commits beyond the feature branch: nothing to deliver", file=sys.stderr)
        return 1
    problems = lint_org_files(repo, f"origin/{feature}")
    if problems:
        print("DOCUMENT CHECK FAILED. Fix this, commit, and run `board done` again:\n- " + "\n- ".join(problems), file=sys.stderr)
        return 1
    ok, results = gate(ctx.project, repo)
    await ctx.put(f"gate.{tid}", {"task": tid, "bot": ctx.agent, "round": task.get("round", 0), "ok": ok, "results": results, "ts": int(time.time() * 1000)})
    if not ok:
        print("BUILD/TEST GATE FAILED. Fix it, commit, and run `board done` again.\n" + gate_text(results), file=sys.stderr)
        return 1
    p = git(repo, "push", "--force", "origin", branch)
    if p.returncode != 0:
        print(f"push failed: {(p.stderr or p.stdout).strip()}", file=sys.stderr)
        return 1
    log = git(repo, "log", "--format=%h\t%an\t%s", f"origin/{feature}..HEAD").stdout.strip().splitlines()
    diff = git(repo, "diff", f"origin/{feature}...HEAD").stdout
    review = {
        "task": tid, "bot": ctx.agent, "branch": branch, "feature": feature, "round": task.get("round", 0),
        "commits": [dict(zip(("sha", "author", "subject"), line.split("\t", 2))) for line in log],
        "stat": git(repo, "diff", "--stat", f"origin/{feature}...HEAD").stdout,
        "diff": diff if len(diff) <= MAX_DIFF else diff[:MAX_DIFF] + "\n… [diff cut]",
        "gate": results, "ts": int(time.time() * 1000),
    }
    await ctx.put(f"review.{tid}", review)
    await ctx.update_task(tid, status="done", blocked_streak=0)
    await ctx.signal("general", "task_done", tid, task.get("round", 0))
    print(f"delivered {tid}: {len(log)} commit(s) pushed as {branch}; build and tests OK. The General has been told. Stop now.")
    return 0


async def blocked(ctx, tid, reason):
    task = await ctx.get(f"task.{tid}")
    if not task:
        print(f"no task '{tid}'", file=sys.stderr)
        return 1
    old = await ctx.get(f"feedback.{tid}") or {}
    keep = f"\n\nThe instructions it was working on:\n{old['comment']}" if old.get("comment") and old.get("kind") != "blocked" else ""
    await ctx.put(f"feedback.{tid}", {"round": task.get("round", 0), "from": ctx.agent, "kind": "blocked", "comment": reason + keep, "ts": int(time.time() * 1000)})
    await ctx.update_task(tid, status="blocked")
    await ctx.signal("general", "task_blocked", tid, task.get("round", 0))
    print(f"told the General that {tid} is blocked")
    return 0
