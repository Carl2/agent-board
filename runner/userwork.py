"""The human as a developer. Edits made in the viewer's Files tab go to the human's own clone and branch, like a bot's work:

    <workdir>/<ns>/user/repo        the human's clone (its origin is the General's clone, like the bots' clones)
    branch user/<n>                 made on the first save from the branch being viewed, pushed to the General's clone after every save

Bots keep working meanwhile. The branch only gets behind; "update" merges the branch it was based on into it (conflicts are
resolved in the browser), and "merge" asks the General (a `user_merge` signal) to do what it does for a bot's branch: merge it into the
run's feature branch behind the build and test gate, or, when the branch is not based on the run's feature branch, to
deliver it to the real repo as its own branch. The real repo's working tree is never touched.
The state lives in the board key `userwork`.
"""
import asyncio
import json
import os
import re
import time
from pathlib import Path

import files
import flow

MAX_FILE = files.MAX_FILE
MARKER = re.compile(r"^(<{7}|>{7})( |$)", re.M)
_locks = {}


class UserError(Exception):
    pass


def git(repo, *args, check=False):
    p = flow.git(repo, *args)
    if check and p.returncode != 0:
        raise UserError((p.stderr or p.stdout).strip() or f"git {args[0]} failed")
    return p


def paths(wd, ns):
    return Path(wd) / ns / "general" / "repo", Path(wd) / ns / "user" / "repo"


def identity(project):
    def cfg(key):
        p = flow.git(project["repo"], "config", key)
        return p.stdout.strip() if p.returncode == 0 else ""
    return cfg("user.name") or "user", cfg("user.email") or "user@agentboard.local"


def prepare(wd, ns, project):
    """The two clones, created if needed, and the user's clone brought up to date with everything the General's clone has."""
    general, user = paths(wd, ns)
    flow.ensure_clone(project["repo"], general, "general")
    flow.ensure_clone(general, user, "user")
    name, email = identity(project)
    git(user, "config", "user.name", name)
    git(user, "config", "user.email", email)
    files.refresh(general, force=True)
    merging = (user / ".git" / "MERGE_HEAD").exists()
    if not merging:
        git(user, "fetch", "-q", "--prune", "origin", "+refs/heads/*:refs/remotes/origin/*", "+refs/remotes/origin/*:refs/remotes/real/*")
    return general, user


def next_branch(general):
    out = git(general, "for-each-ref", "--format=%(refname:short)", "refs/heads/user").stdout.split()
    nums = [int(m.group(1)) for r in out if (m := re.fullmatch(r"user/(\d+)", r))]
    return f"user/{max(nums, default=0) + 1}"


def safe_target(user, path):
    """The file to write, guaranteed to be inside the clone (no .git, no path tricks, no writing through a symlink)."""
    rel = files.clean_path(path)
    if not rel:
        raise UserError("bad path")
    if rel == ".git" or rel.startswith(".git/") or "/.git/" in rel:
        raise UserError("the .git folder cannot be edited")
    root = user.resolve()
    target = (user / rel)
    parent = target.parent.resolve()
    if root != parent and root not in parent.parents:
        raise UserError("that path leaves the repo")
    if target.is_symlink():
        raise UserError("that path is a symbolic link; it cannot be edited here")
    return rel, target


def counts(general, user, branch, base):
    """(ahead, behind) of the branch compared with the tip its base branch has now, or (None, None)."""
    tip = files.resolve(general, base)
    if not tip:
        return None, None, None
    p = git(user, "rev-list", "--left-right", "--count", f"{tip}...{branch}")
    if p.returncode != 0:
        return None, None, tip
    behind, ahead = p.stdout.split()
    return int(ahead), int(behind), tip


def unmerged(user):
    return git(user, "diff", "--name-only", "--diff-filter=U").stdout.split()


def view(general, user, state, run):
    """What the browser needs to draw the branch bar."""
    feature = run.get("feature") if run and run.get("status") == "running" else None
    out = {"ok": True, "active": False, "run_feature": feature}
    if not state or state.get("status") in ("merged", "delivered"):
        out["last"] = state
        return out
    ahead, behind, _ = counts(general, user, state["branch"], state["base"])
    merging = (user / ".git" / "MERGE_HEAD").exists()
    out.update(active=True, state=state, ahead=ahead, behind=behind, merging=merging, conflicts=unmerged(user) if merging else [],
               target=feature if feature and state["base"] == feature else None)
    return out


async def get(kv, key):
    try:
        return json.loads((await kv.get(key)).value)
    except Exception:
        return None


async def handle(js, wd, ns, project, op, req):
    lock = _locks.setdefault(ns, asyncio.Lock())
    async with lock:
        kv = await js.key_value(f"boards_{ns}")
        state, run = await get(kv, "userwork"), await get(kv, "run")
        try:
            fn = {"status": op_status, "save": op_save, "update": op_update, "conflicts": op_conflicts, "resolve": op_resolve,
                  "finish": op_finish, "abort": op_abort, "discard": op_discard, "merge": op_merge, "bots": op_bots, "pin": op_pin}.get(op)
            if not fn:
                return {"ok": False, "error": f"unknown operation user.{op}"}
            return await fn(Env(js, kv, wd, ns, project, state, run), req)
        except UserError as e:
            return {"ok": False, "error": str(e)}


class Env:
    def __init__(self, js, kv, wd, ns, project, state, run):
        self.js, self.kv, self.wd, self.ns, self.project, self.state, self.run = js, kv, wd, ns, project, state, run

    def feature(self):
        return self.run.get("feature") if self.run and self.run.get("status") == "running" else None

    def live(self):
        return bool(self.state) and self.state.get("status") not in ("merged", "delivered")

    async def save_state(self, **fields):
        self.state.update(fields)
        await self.kv.put("userwork", json.dumps(self.state, ensure_ascii=False).encode())

    async def chat(self, text, kind="decision"):
        await self.js.publish(f"p.{self.ns}.chat.user", json.dumps({"from": "user", "kind": kind, "text": text, "ts": int(time.time() * 1000)}).encode())


async def op_status(env, req):
    def work():
        general, user = prepare(env.wd, env.ns, env.project)
        return view(general, user, env.state, env.run)
    return await asyncio.to_thread(work)


async def start_branch(env, base):
    """A new branch for the human's edits, from `base` (a branch of this run or of the repo)."""
    def work():
        general, user = prepare(env.wd, env.ns, env.project)
        sha = files.resolve(general, base)
        if not sha:
            raise UserError(f"cannot start from '{base}': unknown branch or commit")
        if (user / ".git" / "MERGE_HEAD").exists():
            git(user, "merge", "--abort")
        branch = next_branch(general)
        git(user, "checkout", "-q", "-f", "-B", branch, sha, check=True)
        git(user, "clean", "-fdq")
        return branch, sha
    branch, sha = await asyncio.to_thread(work)
    feature = env.feature()
    n = branch.split("/")[1]
    task = f"U{n}" if feature and base == feature else None
    env.state = {"branch": branch, "base": base, "base_sha": sha[:10], "task": task, "status": "editing", "started": int(time.time() * 1000)}
    await env.kv.put("userwork", json.dumps(env.state).encode())
    if task:
        rec = {"title": f"Your own edits ({branch})", "owner": "user", "assignee": "user", "branch": branch, "base": feature,
               "status": "in_progress", "depends_on": [], "round": 0, "description": "Edits made by the human in the Files tab."}
        await env.kv.put(f"task.{task}", json.dumps(rec).encode())


async def op_save(env, req):
    path, content = req.get("path", ""), req.get("content")
    if not isinstance(content, str):
        raise UserError("no content")
    if len(content.encode()) > MAX_FILE:
        raise UserError(f"the file is larger than {MAX_FILE // 1000} KB")
    if env.live():
        if env.state.get("status") == "merge_requested":
            raise UserError("A merge is waiting for the General. Wait for it to finish before editing.")
        if (paths(env.wd, env.ns)[1] / ".git" / "MERGE_HEAD").exists():
            raise UserError("An update from the base branch is in progress. Resolve the conflicts or abort the update first.")
    else:
        base = req.get("base") or env.feature() or f"origin/{env.project.get('base', 'main')}"
        await start_branch(env, base)
    state = env.state

    def work():
        general, user = paths(env.wd, env.ns)
        git(user, "checkout", "-q", "-f", state["branch"], check=True)
        rel, target = safe_target(user, path)
        data = content
        if target.exists() and b"\r\n" in target.read_bytes():
            data = content.replace("\r\n", "\n").replace("\n", "\r\n")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data.encode())
        git(user, "add", "--", rel, check=True)
        if git(user, "diff", "--cached", "--quiet").returncode == 0:
            return {"ok": True, "unchanged": True}
        msg = (req.get("message") or "").strip() or f"Edit {rel}"
        git(user, "commit", "-q", "-m", msg, check=True)
        git(user, "push", "-q", "origin", f"{state['branch']}:refs/heads/{state['branch']}", check=True)
        return {"ok": True, "commit": git(user, "rev-parse", "--short", "HEAD").stdout.strip()}
    res = await asyncio.to_thread(work)
    res.update(branch=state["branch"], base=state["base"])
    return res


async def op_update(env, req):
    if not env.live():
        raise UserError("You have no branch of your own yet.")
    state = env.state

    def work():
        general, user = prepare(env.wd, env.ns, env.project)
        if (user / ".git" / "MERGE_HEAD").exists():
            raise UserError("An update is already in progress.")
        git(user, "checkout", "-q", "-f", state["branch"], check=True)
        ahead, behind, tip = counts(general, user, state["branch"], state["base"])
        if tip is None:
            raise UserError(f"The base branch '{state['base']}' no longer exists.")
        if not behind:
            return {"ok": True, "uptodate": True, "conflicts": []}
        p = git(user, "merge", "--no-edit", "-m", f"Merge {state['base']} into {state['branch']}", tip)
        if p.returncode == 0:
            git(user, "push", "-q", "origin", f"{state['branch']}:refs/heads/{state['branch']}", check=True)
            return {"ok": True, "merged": behind, "conflicts": []}
        conflicts = unmerged(user)
        if not conflicts:
            git(user, "merge", "--abort")
            raise UserError("The update failed: " + ((p.stderr or p.stdout).strip()[:400]))
        return {"ok": True, "conflicts": conflicts}
    return await asyncio.to_thread(work)


async def op_conflicts(env, req):
    if not env.live():
        return {"ok": True, "files": []}

    def work():
        general, user = paths(env.wd, env.ns)
        out = []
        for p in unmerged(user):
            try:
                raw = (user / p).read_bytes()
            except OSError:
                raw = b""
            out.append({"path": p, "text": raw.decode("utf-8", "replace")[:MAX_FILE], "binary": b"\0" in raw[:8000]})
        return {"ok": True, "files": out}
    return await asyncio.to_thread(work)


async def op_resolve(env, req):
    path, content = req.get("path", ""), req.get("content")
    if not env.live() or not isinstance(content, str):
        raise UserError("nothing to resolve")
    if MARKER.search(content):
        raise UserError("The text still contains conflict markers (<<<<<<< or >>>>>>>). Remove them and keep the code you want.")

    def work():
        general, user = paths(env.wd, env.ns)
        rel, target = safe_target(user, path)
        if rel not in unmerged(user):
            raise UserError(f"{rel} is not a conflicting file")
        data = content
        if b"\r\n" in target.read_bytes():
            data = content.replace("\r\n", "\n").replace("\n", "\r\n")
        target.write_bytes(data.encode())
        git(user, "add", "--", rel, check=True)
        return {"ok": True, "remaining": unmerged(user)}
    return await asyncio.to_thread(work)


async def op_finish(env, req):
    if not env.live():
        raise UserError("no update in progress")
    state = env.state

    def work():
        general, user = paths(env.wd, env.ns)
        if not (user / ".git" / "MERGE_HEAD").exists():
            raise UserError("no update in progress")
        left = unmerged(user)
        if left:
            raise UserError("Still conflicting: " + ", ".join(left))
        git(user, "commit", "-q", "--no-edit", check=True)
        git(user, "push", "-q", "origin", f"{state['branch']}:refs/heads/{state['branch']}", check=True)
        return {"ok": True}
    return await asyncio.to_thread(work)


async def op_abort(env, req):
    def work():
        general, user = paths(env.wd, env.ns)
        if (user / ".git" / "MERGE_HEAD").exists():
            git(user, "merge", "--abort")
        return {"ok": True}
    return await asyncio.to_thread(work)


async def op_discard(env, req):
    if not env.live():
        raise UserError("You have no branch of your own.")
    state = env.state
    if state.get("status") == "merge_requested":
        raise UserError("A merge is waiting for the General. Wait for it to finish.")

    def work():
        general, user = paths(env.wd, env.ns)
        if (user / ".git" / "MERGE_HEAD").exists():
            git(user, "merge", "--abort")
        tip = files.resolve(general, state["base"])
        git(user, "checkout", "-q", "-f", "--detach", *([tip] if tip else []))
        git(user, "branch", "-D", state["branch"])
        git(general, "branch", "-D", state["branch"])
    await asyncio.to_thread(work)
    if state.get("task"):
        try:
            await env.kv.delete(f"task.{state['task']}")
        except Exception:
            pass
    await env.kv.delete("userwork")
    return {"ok": True}


async def _ctx(env):
    return flow.Ctx(env.js, None, env.ns, "user", env.project, env.kv, await env.js.key_value("registry"))


async def op_bots(env, req):
    return {"ok": True, "bots": await flow.bot_list(await _ctx(env))}


async def op_pin(env, req):
    import contextlib
    import io
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = await flow.pin(await _ctx(env), req.get("task"), req.get("bot"))
    if code != 0:
        return {"ok": False, "error": err.getvalue().strip() or out.getvalue().strip()}
    return {"ok": True, "message": out.getvalue().strip(), "warning": err.getvalue().strip() or None}


async def op_merge(env, req):
    if not env.live():
        raise UserError("You have no branch of your own.")
    state = env.state
    if state.get("status") == "merge_requested":
        raise UserError("A merge is already waiting for the General.")

    def work():
        general, user = prepare(env.wd, env.ns, env.project)
        if (user / ".git" / "MERGE_HEAD").exists():
            raise UserError("An update is in progress. Finish or abort it first.")
        ahead, behind, _ = counts(general, user, state["branch"], state["base"])
        if not ahead:
            raise UserError("Your branch has no changes to merge.")
        if behind:
            raise UserError(f"Your branch is {behind} commit(s) behind {state['base']}. Press 'Update from {state['base']}' first, so you can see the result.")
    await asyncio.to_thread(work)
    feature = env.feature()
    into_feature = bool(feature and state["base"] == feature and state.get("task"))
    if into_feature:
        rec = await get(env.kv, f"task.{state['task']}") or {}
        rec.update(status="done", branch=state["branch"], assignee="user", owner="user")
        await env.kv.put(f"task.{state['task']}", json.dumps(rec).encode())
    await env.save_state(status="merge_requested", message="", mode="feature" if into_feature else "deliver")
    where = f"into {feature}" if into_feature else f"to the repo as its own branch (from {state['base']})"
    await env.chat(f"Asked the General to merge {state['branch']} {where}")
    await env.js.publish(f"p.{env.ns}.board.general.inbox", json.dumps({"task": state.get("task") or state["branch"], "from": "user", "kind": "user_merge", "round": 0, "n": int(time.time() * 1000)}).encode())
    return {"ok": True, "mode": "feature" if into_feature else "deliver"}
