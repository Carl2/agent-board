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
        return ns_of((await projects.get("_active")).value.decode())
    except KeyNotFoundError:
        sys.exit("no active project: add and activate one first (board project add/use)")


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
            lines.append(f"[{when}] {who}{tag}: {body.get('text', '')}")
    return "\n".join(lines)


async def run(args):
    nc = await nats.connect(URL)
    js = nc.jetstream()
    try:
        projects = await js.key_value("projects")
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
        elif args.cmd == "ready":
            try:
                rev = (await kv.get("spec")).revision
            except KeyNotFoundError:
                print("no spec yet: write it first", file=sys.stderr)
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


FLOW_COMMANDS = {"run", "team", "dispatch", "status", "merge", "rework", "deliver", "done", "blocked"}


async def flow_cmd(nc, js, projects, kv, ns, args):
    name = os.environ.get("BOARD_PROJECT")
    if not name:
        name = (await projects.get("_active")).value.decode()
    project = json.loads((await projects.get(f"project.{name}")).value)
    ctx = flow.Ctx(js, nc, ns, AGENT, project, kv, await js.key_value("registry"))
    try:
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
            return await flow.rework(ctx, args.id, comment)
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
        rec = {"name": args.name, "repo": args.repo, "base": args.base, "context": context, "build_cmd": args.build_cmd or "", "test_cmd": args.test_cmd or "", "created": int(time.time() * 1000)}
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
    sub.add_parser("deliver", help="General: push the finished feature branch into the real repo (the branch only)")
    s = sub.add_parser("done", help="bot: build, test, push your branch and tell the General the task is done")
    s.add_argument("id")
    s = sub.add_parser("blocked", help="bot: tell the General you cannot finish a task")
    s.add_argument("id")
    s.add_argument("reason")
    sub.add_parser("ready", help="mark the current spec (and plan) as ready for the human to Execute")
    s = sub.add_parser("task-rm", help="remove a task record")
    s.add_argument("id")
    s = sub.add_parser("project", help="manage projects (list, add, use)")
    s.add_argument("action", choices=["list", "add", "use"])
    s.add_argument("name", nargs="?")
    s.add_argument("--repo")
    s.add_argument("--base", default="main")
    s.add_argument("--context-file")
    s.add_argument("--build-cmd")
    s.add_argument("--test-cmd")
    return p.parse_args()


if __name__ == "__main__":
    sys.exit(asyncio.run(run(parse())))
