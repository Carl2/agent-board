#!/usr/bin/env python3
"""board: the command-line tool agents use to talk to the Agent Board.

Identity comes from $BOARD_AGENT (default "general"), the current request from $BOARD_SESSION.
Content is written first, signals are sent second. Everything goes through NATS.
"""
import argparse
import asyncio
import json
import os
import re
import sys
import time

import nats
import flow
import diagrams
import features
import files
import projects as project_support
from nats.js.errors import KeyNotFoundError, NoKeysError, NotFoundError

URL = os.environ.get("NATS_URL", "nats://127.0.0.1:4222")
AGENT = os.environ.get("BOARD_AGENT", "general")
SESSION = os.environ.get("BOARD_SESSION")
NS = os.environ.get("BOARD_NS")  # project workspace; the runner sets it, by hand it defaults to the active project


def ns_of(name):
    return re.sub(r"[^A-Za-z0-9_-]", "_", name)


async def resolve_ns(js):
    if NS:
        return NS
    projects = await js.key_value("projects")
    try:
        name = (await projects.get("_active")).value.decode()
    except KeyNotFoundError:
        sys.exit("no active project: add and activate one first (board project add/use)")
    return await features.active_ns(projects, name)


async def publish_chat(js, ns, kind, text, agent=AGENT, session=SESSION):
    body = {"from": agent, "kind": kind, "text": text, "ts": int(time.time() * 1000)}
    if session:
        body["session"] = session
    await js.publish(f"p.{ns}.chat.{agent}", json.dumps(body).encode())


async def chat_history(js, ns):
    chat = f"CHAT_{ns}"
    info = await js.stream_info(chat)
    if info.state.messages == 0:
        return ""
    lines = []
    for seq in range(info.state.first_seq, info.state.last_seq + 1):
        try:
            msg = await js.get_msg(chat, seq)
        except NotFoundError:
            continue
        try:
            body = json.loads(msg.data)
        except ValueError:
            body = {"from": "?", "kind": "message", "text": msg.data.decode()}
        if body.get("kind") == "status":
            continue
        when = time.strftime("%H:%M:%S", time.localtime(msg.time.timestamp()))
        who = body.get("from", "?")
        if body.get("kind") == "execute":
            lines.append(f"[{when}] user pressed EXECUTE (request {body.get('session')})")
        else:
            tag = "" if body.get("kind") == "message" else f" ({body.get('kind')})"
            ref = body.get("ref")
            about = ""
            if ref and ref.get("file"):
                span = ref["line"] if not ref.get("end_line") or ref["end_line"] == ref["line"] else f"{ref['line']}-{ref['end_line']}"
                about = f" [about file '{ref['file']}' line {span}, branch {ref.get('ref')} at commit {ref.get('commit')}]"
            elif ref:
                about = f" [about diagram '{ref['diagram']}' revision {ref.get('rev')}, {ref.get('what', 'element')} '{ref.get('label') or ref.get('id')}']"
            lines.append(f"[{when}] {who}{tag}{about}: {body.get('text', '')}")
            if ref and ref.get("snippet"):
                lines.extend("      | " + l for l in ref["snippet"].splitlines())
    return "\n".join(lines)


async def run(args):
    nc = await nats.connect(URL)
    js = nc.jetstream()
    try:
        projects = await js.key_value("projects")
        if args.cmd == "feature":
            return await feature_cmd(nc, projects, args)
        if args.cmd == "project":
            return await project_cmd(nc, projects, args)
        ns = await resolve_ns(js)
        kv = await js.key_value(f"boards_{ns}")
        if args.cmd in FLOW_COMMANDS:
            return await flow_cmd(nc, js, projects, kv, ns, args)
        if args.cmd == "read":
            try:
                entry = await kv.get(args.key)
            except KeyNotFoundError:
                print(f"(no board '{args.key}')", file=sys.stderr)
                return 1
            sys.stdout.write(entry.value.decode())
            if not entry.value.endswith(b"\n"):
                print()
        elif args.cmd == "write":
            text = sys.stdin.read()
            rev = await kv.put(args.key, text.encode())
            if args.key == "spec":
                # Any change to the spec makes it a draft again until the General says it is ready.
                await kv.put("spec.state", json.dumps({"ready": False, "spec_rev": rev}).encode())
            print(f"wrote '{args.key}' revision {rev}")
        elif args.cmd == "diagram":
            return await diagram_cmd(kv, args)
        elif args.cmd == "plot":
            return await plot_cmd(kv, args)
        elif args.cmd == "ready":
            try:
                rev = (await kv.get("spec")).revision
            except KeyNotFoundError:
                print("no spec yet: write it first", file=sys.stderr)
                return 1
            unapproved = await unapproved_diagrams(kv)
            if unapproved:
                print("The design is not approved yet, so the plan cannot be marked ready.\n"
                      f"Waiting for the human to approve: {', '.join(unapproved)}.\n"
                      "Tell the human in the chat (with [[diagram:<id>]] links) and stop; you are woken when they approve.", file=sys.stderr)
                return 1
            await kv.put("spec.state", json.dumps({"ready": True, "spec_rev": rev}).encode())
            print(f"spec revision {rev} marked ready for Execute")
        elif args.cmd == "task-rm":
            await kv.delete(f"task.{args.id}")
            print(f"removed task '{args.id}'")
        elif args.cmd in ("chat", "ask"):
            text = args.text if args.text != "-" else sys.stdin.read()
            await publish_chat(js, ns, "question" if args.cmd == "ask" else "message", text.strip())
            print("posted")
        elif args.cmd == "history":
            print(await chat_history(js, ns) or "(no messages)")
        elif args.cmd == "signal":
            body = {"task": args.task, "from": AGENT, "kind": args.kind, "round": args.round}
            if args.verdict:
                body["verdict"] = args.verdict
            await js.publish(f"p.{ns}.board.{args.to}.inbox", json.dumps(body).encode())
            print(f"signalled {args.to}: {args.kind} r{args.round}")
        elif args.cmd == "task":
            rec = json.loads(args.json)
            await kv.put(f"task.{args.id}", json.dumps(rec).encode())
            print(f"wrote task '{args.id}'")
        elif args.cmd == "tasks":
            try:
                keys = [k for k in await kv.keys() if k.startswith("task.")]
            except NoKeysError:
                keys = []
            for key in sorted(keys):
                print(key[5:], (await kv.get(key)).value.decode())
    finally:
        await nc.close()
    return 0


async def all_diagrams(kv):
    try:
        keys = [k for k in await kv.keys() if k.startswith("diagram.")]
    except NoKeysError:
        return {}
    out = {}
    for k in sorted(keys):
        out[k[8:]] = json.loads((await kv.get(k)).value)
    return out


async def unapproved_diagrams(kv):
    """Ids of diagrams whose current revision the human has not approved (empty when there are no diagrams)."""
    diagrams_now = await all_diagrams(kv)
    if not diagrams_now:
        return []
    try:
        state = json.loads((await kv.get("design.state")).value)
    except KeyNotFoundError:
        state = {}
    approved = state.get("revs", {}) if state.get("approved") else {}
    return [i for i, d in diagrams_now.items() if approved.get(i) != d["rev"]]


async def diagram_cmd(kv, args):
    if args.action == "list":
        state = {}
        try:
            state = json.loads((await kv.get("design.state")).value)
        except KeyNotFoundError:
            pass
        approved = state.get("revs", {}) if state.get("approved") else {}
        found = await all_diagrams(kv)
        for i, d in found.items():
            mark = "approved" if approved.get(i) == d["rev"] else "NOT approved"
            print(f"{i}  {d['kind']}  rev {d['rev']} by {d['by']}  {mark}  {d['title']}")
        if not found:
            print("(no diagrams)")
        return 0
    if args.action == "read":
        try:
            d = json.loads((await kv.get(f"diagram.{args.id}")).value)
        except KeyNotFoundError:
            print(f"no diagram '{args.id}'", file=sys.stderr)
            return 1
        print(f"' {d['title']} ({d['kind']}, revision {d['rev']}, last changed by {d['by']})")
        print(d["source"])
        return 0
    # write
    source = sys.stdin.read().strip() + "\n"
    if not re.fullmatch(r"[A-Za-z0-9_-]+", args.id):
        print("the diagram id may only contain letters, digits, - and _", file=sys.stderr)
        return 1
    res = await asyncio.to_thread(diagrams.check, source, args.kind)
    if not res["ok"]:
        e = res["error"]
        where = f" on line {e['line']}" if e.get("line") else ""
        print(f"NOT SAVED: PlantUML error{where}: {e['message']}\nFix the diagram text and run the command again.", file=sys.stderr)
        return 1
    try:
        prev = json.loads((await kv.get(f"diagram.{args.id}")).value)
    except KeyNotFoundError:
        prev = None
    if prev and prev["source"].strip() == source.strip() and prev["title"] == args.title:
        print(f"diagram '{args.id}' is unchanged (revision {prev['rev']})")
        return 0
    rec = {"id": args.id, "title": args.title, "kind": args.kind, "source": source, "rev": (prev["rev"] + 1) if prev else 1,
           "by": AGENT, "ts": int(time.time() * 1000)}
    await kv.put(f"diagram.{args.id}", json.dumps(rec, ensure_ascii=False).encode())
    # a new picture has to be looked at again
    await kv.put("design.state", json.dumps({"approved": False, "revs": {}, "by": AGENT, "ts": rec["ts"]}).encode())
    print(f"saved diagram '{args.id}' revision {rec['rev']} ({res['type']}, {res['entities']} elements). Approval was reset: the human has to look at it again.")
    return 0


# Keep in sync with MAX_SOURCE in plots.py (not imported here: board.py should start fast without matplotlib).
PLOT_MAX_SOURCE = 60_000


async def all_plots(kv):
    try:
        keys = [k for k in await kv.keys() if k.startswith("plot.")]
    except NoKeysError:
        return {}
    out = {}
    for k in sorted(keys):
        out[k[5:]] = json.loads((await kv.get(k)).value)
    return out


async def plot_cmd(kv, args):
    if args.action == "list":
        found = await all_plots(kv)
        for i, d in found.items():
            extra = d.get("title") or d.get("label") or ""
            print(f"{i}  rev {d['rev']} by {d.get('by', '')}  {extra}".rstrip())
        if not found:
            print("(no plots)")
        return 0
    if not args.id:
        print("a plot id is required", file=sys.stderr)
        return 1
    if not re.fullmatch(r"[A-Za-z0-9_-]+", args.id):
        print("the plot id may only contain letters, digits, - and _", file=sys.stderr)
        return 1
    if args.action == "read":
        try:
            rec = json.loads((await kv.get(f"plot.{args.id}")).value)
        except KeyNotFoundError:
            print(f"no plot '{args.id}'", file=sys.stderr)
            return 1
        entry = rec
        if args.rev is not None:
            history = rec.get("revs") or [{"rev": rec["rev"], "source": rec["source"], "by": rec.get("by", ""), "ts": rec.get("ts", 0)}]
            entry = next((r for r in history if r.get("rev") == args.rev), None)
            if entry is None:
                print(f"no plot '{args.id}' revision {args.rev}", file=sys.stderr)
                return 1
        print(f"' {rec.get('title') or rec['id']} (revision {entry['rev']}, last changed by {entry.get('by', '')})")
        print(entry["source"])
        return 0
    if args.action == "delete":
        try:
            await kv.get(f"plot.{args.id}")
        except KeyNotFoundError:
            print(f"no plot '{args.id}'", file=sys.stderr)
            return 1
        await kv.delete(f"plot.{args.id}")
        print(f"deleted plot '{args.id}'")
        return 0
    # write
    raw = sys.stdin.read()
    if not raw.strip():
        print("NOT SAVED: the plot source is empty", file=sys.stderr)
        return 1
    source = raw.strip() + "\n"
    if len(source) > PLOT_MAX_SOURCE:
        print(f"NOT SAVED: the plot source is too long ({len(source)} characters, the limit is {PLOT_MAX_SOURCE}).", file=sys.stderr)
        return 1
    try:
        prev = json.loads((await kv.get(f"plot.{args.id}")).value)
    except KeyNotFoundError:
        prev = None
    title = args.title if args.title is not None else (prev or {}).get("title", "")
    label = args.label if args.label is not None else (prev or {}).get("label", "")
    if prev and prev["source"].strip() == source.strip():
        old_title = (prev or {}).get("title", "")
        old_label = (prev or {}).get("label", "")
        if title == old_title and label == old_label:
            print(f"plot '{args.id}' is unchanged (revision {prev['rev']})")
            return 0
        rec = dict(prev)
        for key, value in (("title", title), ("label", label)):
            if value:
                rec[key] = value
            else:
                rec.pop(key, None)
        rec["ts"] = int(time.time() * 1000)
        await kv.put(f"plot.{args.id}", json.dumps(rec, ensure_ascii=False).encode())
        print(f"saved plot '{args.id}' revision {rec['rev']} (source unchanged)")
        return 0
    ts = int(time.time() * 1000)
    rev = (prev["rev"] + 1) if prev else 1
    history = list((prev or {}).get("revs", []))
    if prev and not history:
        history = [{"rev": prev["rev"], "source": prev["source"], "by": prev.get("by", ""), "ts": prev.get("ts", 0)}]
    history.append({"rev": rev, "source": source, "by": AGENT, "ts": ts})
    rec = {"id": args.id, "source": source, "rev": rev, "revs": history, "by": AGENT, "ts": ts}
    if title:
        rec["title"] = title
    if label:
        rec["label"] = label
    await kv.put(f"plot.{args.id}", json.dumps(rec, ensure_ascii=False).encode())
    print(f"saved plot '{args.id}' revision {rec['rev']}")
    return 0


FLOW_COMMANDS = {"file", "merge-user", "reassign", "pin", "run", "team", "dispatch", "status", "merge", "rework", "deliver", "done", "blocked", "fix"}


async def file_cmd(ctx, args):
    """Print a file as it is on a branch or commit (default: the run's feature branch), with line numbers. Read-only."""
    clone = flow.general_repo(ctx.ns)
    has_clone = (clone / ".git").exists()
    repo = clone if has_clone else flow.Path(ctx.project["repo"])
    ref = args.ref
    if not ref:
        run = await ctx.get("run")
        ref = (run or {}).get("feature") or ctx.project.get("base", "main")
    if has_clone:
        files.refresh(repo)
    res = await asyncio.to_thread(files.read, repo, ref, args.path)
    if not res.get("ok") and has_clone and not ref.startswith(("origin/", "bot/", "user/")):
        alt = await asyncio.to_thread(files.read, repo, f"origin/{ref}", args.path)  # a branch of the real repo
        if alt.get("ok"):
            res = alt
    if not res.get("ok"):
        print(res["error"], file=sys.stderr)
        return 1
    if res.get("binary") or res.get("too_big"):
        print(f"{args.path}: {'binary file' if res.get('binary') else 'too large to print'} ({res['size']} bytes)", file=sys.stderr)
        return 1
    lines = res["text"].split("\n")
    lo, hi = 1, len(lines)
    if args.lines:
        m = re.match(r"^(\d+)(?:-(\d+))?$", args.lines)
        if not m:
            print("--lines needs a number or a range like 10-40", file=sys.stderr)
            return 1
        lo = int(m.group(1))
        hi = int(m.group(2) or m.group(1))
    print(f"# {args.path} on {ref} at {res['commit']}, lines {lo}-{min(hi, len(lines))} of {len(lines)}")
    for n in range(max(lo, 1), min(hi, len(lines)) + 1):
        print(f"{n:5d}  {lines[n - 1]}")
    return 0


async def flow_cmd(nc, js, projects, kv, ns, args):
    name = os.environ.get("BOARD_PROJECT")
    if not name:
        name = (await projects.get("_active")).value.decode()
    project = json.loads((await projects.get(f"project.{name}")).value)
    ctx = flow.Ctx(js, nc, ns, AGENT, project, kv, await js.key_value("registry"))
    try:
        if args.cmd == "file":
            return await file_cmd(ctx, args)
        if args.cmd == "merge-user":
            return await flow.merge_user(ctx)
        if args.cmd == "run":
            return await flow.run_start(ctx, args.feature, args.review == "yes")
        if args.cmd == "team":
            return await flow.team(ctx)
        if args.cmd == "dispatch":
            return await flow.dispatch(ctx)
        if args.cmd == "status":
            rec = await ctx.update_task(args.id, status=args.status)
            print(f"task {args.id} is now {rec['status']}")
            return 0
        if args.cmd == "merge":
            return await flow.merge(ctx, args.id)
        if args.cmd == "rework":
            comment = args.comment
            if args.from_decision:
                dec = await ctx.get(f"decision.{args.id}")
                comment = (dec or {}).get("comment") or "The human asked for changes without a comment."
            return await flow.rework(ctx, args.id, comment, human=args.human or args.from_decision)
        if args.cmd == "reassign":
            return await flow.reassign(ctx, args.id, args.bot)
        if args.cmd == "pin":
            return await flow.pin(ctx, args.id, args.bot)
        if args.cmd == "fix":
            if args.action == "start":
                return await flow.fix_start(ctx, args.name)
            if args.action == "commit":
                return await flow.fix_commit(ctx, args.name, args.message or f"Fix {args.name}")
            return await flow.fix_merge(ctx, args.name)
        if args.cmd == "deliver":
            return await flow.deliver(ctx)
        if args.cmd == "done":
            return await flow.done(ctx, args.id)
        if args.cmd == "blocked":
            return await flow.blocked(ctx, args.id, args.reason)
    except RuntimeError as e:
        print(str(e), file=sys.stderr)
        return 1
    return 0


async def feature_cmd(nc, projects, args):
    name = os.environ.get("BOARD_PROJECT")
    if not name:
        try:
            name = (await projects.get("_active")).value.decode()
        except KeyNotFoundError:
            sys.exit("no active project")
    if args.action == "list":
        act = await features.active(projects, name)
        for r in await features.list_features(projects, name):
            print(("* " if r["name"] == act["name"] else "  ") + f"{r['name']}  {r['branch']}  (boards_{features.feature_ns(name, r)})")
        return 0
    if not args.name:
        sys.exit(f"feature {args.action} needs a name")
    if args.action == "add":
        try:
            await features.add(projects, name, args.name)
        except ValueError as e:
            print(e, file=sys.stderr)
            return 1
        print(f"saved feature '{args.name}' (branch feature/{args.name})")
        return 0
    try:
        reply = await nc.request("ops.feature.use", json.dumps({"project": name, "feature": args.name}).encode(), timeout=10)
    except Exception:
        print("could not reach the General's runner (is it running?): the feature was not switched", file=sys.stderr)
        return 1
    res = json.loads(reply.data)
    print(f"active feature is now '{args.name}' (branch {res['branch']})" if res.get("ok") else res.get("error"), file=None if res.get("ok") else sys.stderr)
    return 0 if res.get("ok") else 1


async def project_cmd(nc, projects, args):
    try:
        active = (await projects.get("_active")).value.decode()
    except KeyNotFoundError:
        active = None
    if args.action == "list":
        for key in sorted(k for k in await projects.keys() if k.startswith("project.")):
            rec = json.loads((await projects.get(key)).value)
            print(("* " if rec["name"] == active else "  ") + f"{rec['name']}  {rec['repo']} ({rec['base']})")
        return 0
    if args.action == "add":
        context = open(args.context_file).read() if args.context_file else ""
        rec = {"name": args.name, "repo": args.repo, "base": args.base, "context": context, "setup_cmd": args.setup_cmd or "", "build_cmd": args.build_cmd or "", "test_cmd": args.test_cmd or "", "created": int(time.time() * 1000)}
        if args.work:
            rec["kind"] = "work"
            try:
                rec = project_support.prepare(rec)
            except (OSError, ValueError, RuntimeError) as e:
                print(f"could not prepare work project: {e}", file=sys.stderr)
                return 1
        elif not args.repo:
            print("--repo is required unless --work is set", file=sys.stderr)
            return 1
        await projects.put(f"project.{args.name}", json.dumps(rec).encode())
        print(f"saved project '{args.name}'")
        if active is None:
            args.action = "use"
        else:
            return 0
    # "use" goes through the General's runner, which creates the project workspace and refuses while an agent is working
    try:
        reply = await nc.request("ops.project.activate", json.dumps({"name": args.name}).encode(), timeout=10)
    except Exception:
        print("could not reach the General's runner (is it running?): the project was not activated", file=sys.stderr)
        return 1
    res = json.loads(reply.data)
    print(f"active project is now '{args.name}'" if res.get("ok") else res.get("error"), file=None if res.get("ok") else sys.stderr)
    return 0 if res.get("ok") else 1


def parse():
    p = argparse.ArgumentParser(prog="board", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("read", help="print a board (e.g. spec, general, task.T1)")
    s.add_argument("key")
    s = sub.add_parser("write", help="replace a board with stdin")
    s.add_argument("key")
    s = sub.add_parser("chat", help="tell the user something ('-' reads stdin)")
    s.add_argument("text")
    s = sub.add_parser("ask", help="ask the user a question ('-' reads stdin)")
    s.add_argument("text")
    sub.add_parser("history", help="print the chat transcript")
    s = sub.add_parser("signal", help="send a content-free signal to an agent's inbox")
    s.add_argument("to")
    s.add_argument("kind")
    s.add_argument("--task", required=True)
    s.add_argument("--round", type=int, default=0)
    s.add_argument("--verdict")
    s = sub.add_parser("task", help="write a task record (JSON)")
    s.add_argument("id")
    s.add_argument("json")
    sub.add_parser("tasks", help="list task records")
    s = sub.add_parser("run", help="General: start the run: create the feature branch in your clone")
    s.add_argument("action", choices=["start"])
    s.add_argument("--feature", required=True)
    s.add_argument("--review", choices=["yes", "no"], default="no")
    sub.add_parser("team", help="show the developer bots and whether they are free")
    sub.add_parser("dispatch", help="General: give every ready task to a free bot")
    s = sub.add_parser("status", help="set a task's status")
    s.add_argument("id")
    s.add_argument("status")
    s = sub.add_parser("merge", help="General: merge a finished task branch into the feature branch, then build and test")
    s.add_argument("id")
    s = sub.add_parser("rework", help="General: send a task back to its bot with a comment")
    s.add_argument("id")
    s.add_argument("--comment", default="")
    s.add_argument("--from-decision", action="store_true", help="use the human's comment from decision.<id>")
    s.add_argument("--human", action="store_true", help="the HUMAN asked for this change: it does not count against the automatic round limit")
    s = sub.add_parser("reassign", help="General: give a task that is not merged yet to another free bot (it continues on the old bot's commits)")
    s.add_argument("id")
    s.add_argument("bot")
    s = sub.add_parser("pin", help="pin a task to a developer bot (human choice): planned tasks wait for it, started ones are reassigned")
    s.add_argument("id")
    s.add_argument("bot")
    s = sub.add_parser("fix", help="General: small fix on branch fix/<name>: start, commit (-m MSG), merge")
    s.add_argument("action", choices=["start", "commit", "merge"])
    s.add_argument("name")
    s.add_argument("-m", "--message", default="")
    sub.add_parser("deliver", help="General: push the finished feature branch into the real repo (the branch only)")
    s = sub.add_parser("done", help="bot: build, test, push your branch and tell the General the task is done")
    s.add_argument("id")
    s = sub.add_parser("blocked", help="bot: tell the General you cannot finish a task")
    s.add_argument("id")
    s.add_argument("reason")
    sub.add_parser("merge-user", help="General: the human asked to merge their own branch (user_merge): merge it into the feature branch, or deliver it as its own branch")
    s = sub.add_parser("file", help="print a file from the repo (read-only, numbered lines): board file <path> [--ref BRANCH_OR_COMMIT] [--lines 10-40]")
    s.add_argument("path")
    s.add_argument("--ref", default="")
    s.add_argument("--lines", default="")
    s = sub.add_parser("diagram", help="design diagrams (PlantUML): write (text on stdin), read, list")
    s.add_argument("action", choices=["write", "read", "list"])
    s.add_argument("id", nargs="?")
    s.add_argument("--title", default="")
    s.add_argument("--kind", choices=sorted(diagrams.EXPECTED), default="component")
    s = sub.add_parser("plot", help="plots (Python/matplotlib): write (source on stdin), read, list, delete")
    s.add_argument("action", choices=["write", "read", "list", "delete"])
    s.add_argument("id", nargs="?")
    s.add_argument("--title", default=None)
    s.add_argument("--label", default=None)
    s.add_argument("--rev", type=int)
    sub.add_parser("ready", help="mark the current spec (and plan) as ready for the human to Execute")
    s = sub.add_parser("task-rm", help="remove a task record")
    s.add_argument("id")
    s = sub.add_parser("feature", help="manage features of the active project (list, add, use)")
    s.add_argument("action", choices=["list", "add", "use"])
    s.add_argument("name", nargs="?")
    s = sub.add_parser("project", help="manage projects (list, add, use)")
    s.add_argument("action", choices=["list", "add", "use"])
    s.add_argument("name", nargs="?")
    s.add_argument("--repo")
    s.add_argument("--work", action="store_true", help="create a work project (repo defaults to work_dir/name)")
    s.add_argument("--base", default="main")
    s.add_argument("--context-file")
    s.add_argument("--setup-cmd")
    s.add_argument("--build-cmd")
    s.add_argument("--test-cmd")
    return p.parse_args()


if __name__ == "__main__":
    sys.exit(asyncio.run(run(parse())))
