"""Integration test for the loop protections (no LLM): unique signals, the automatic round limit versus human-requested rework,
`board reassign`, instructions kept when a bot is blocked, the empty-run retry in a fresh conversation (a fake `opencode` stands in
for the model), and the stop after three empty runs in a row. Starts its own NATS server.   .venv/bin/python tests/integration_flow.py"""
import asyncio
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
PORT = 4343
URL = f"nats://127.0.0.1:{PORT}"
TMP = tempfile.mkdtemp()
WD = os.path.join(TMP, "work")
ORIGIN = os.path.join(TMP, "origin")
os.environ.update(NATS_URL=URL, AGENTBOARD_WORKDIR=WD, BOARD_WORKDIR=WD, AGENTBOARD_ARCHIVE=os.path.join(TMP, "archive"))
import nats  # noqa: E402
import runner  # noqa: E402
import flow  # noqa: E402

BOARD = os.path.join(HERE, "..", "bin", "board")
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS  " if ok else "FAIL  ") + name + (f"   {detail}" if detail and not ok else ""), flush=True)


def git(repo, *args):
    p = subprocess.run(["git", "-C", repo, "-c", "user.email=t@t", "-c", "user.name=T", *args], capture_output=True, text=True)
    return (p.stdout + p.stderr).strip()


def board(*args, agent="general"):
    env = {**os.environ, "BOARD_NS": "t", "BOARD_PROJECT": "t", "BOARD_AGENT": agent}
    p = subprocess.run([BOARD, *args], capture_output=True, text=True, env=env, timeout=120)
    return (p.stdout + p.stderr).strip()


async def main():
    srv = subprocess.Popen(["nats-server", "-p", str(PORT), "-js", "-sd", os.path.join(TMP, "nats")], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    homer = None
    try:
        await asyncio.sleep(1.5)
        os.makedirs(ORIGIN)
        git(ORIGIN, "init", "-q", "-b", "main")
        with open(os.path.join(ORIGIN, "a.txt"), "w") as f:
            f.write("a\n")
        git(ORIGIN, "add", "-A")
        git(ORIGIN, "commit", "-qm", "init")
        nc = await nats.connect(URL)
        js = nc.jetstream()
        await runner.ensure_global_infra(js)
        await runner.ensure_project_infra(js, "t")
        projects = await js.key_value("projects")
        await projects.put("project.t", json.dumps({"name": "t", "repo": ORIGIN, "base": "main", "context": "", "build_cmd": "", "test_cmd": ""}).encode())
        await projects.put("_active", b"t")
        boards = await js.key_value("boards_t")
        registry = await js.key_value("registry")
        general = os.path.join(WD, "t", "general", "repo")
        flow.ensure_clone(ORIGIN, general, "general")

        async def put(key, obj):
            await boards.put(key, json.dumps(obj).encode())

        async def get(key):
            try:
                return json.loads((await boards.get(key)).value)
            except Exception:
                return None

        async def bot(name, online=True, status="idle"):
            tier = {"homer": "easy", "maggie": "trivial"}.get(name, "hard")
            await registry.put(f"agent.{name}", json.dumps({"name": name, "role": "developer", "online": online, "lastSeen": int(time.time() * 1000), "status": status, "model": "x/y", "tier": tier}).encode())

        async def inbox_kinds(who):
            try:
                info = await js.stream_info("SIGNALS_t")
            except Exception:
                return []
            out = []
            for seq in range(info.state.first_seq, info.state.last_seq + 1):
                try:
                    m = await js.get_msg("SIGNALS_t", seq)
                    if m.subject.endswith(f".{who}.inbox"):
                        out.append(json.loads(m.data))
                except Exception:
                    pass
            return out

        # ---------------------------------------------------------------- signals are never mistaken for duplicates
        print(board("run", "start", "--feature", "feature/x"))
        await put("task.T1", {"title": "t1", "owner": "developer", "status": "done", "assignee": "homer", "branch": "bot/homer/T1", "base": "feature/x", "round": 0, "max_rounds": 1000000, "depends_on": []})
        await bot("homer"); await bot("lisa")
        git(general, "checkout", "-q", "-b", "bot/homer/T1", "feature/x")
        with open(os.path.join(general, "work.txt"), "w") as f:
            f.write("homer's commit\n")
        git(general, "add", "-A"); git(general, "commit", "-qm", "homer work"); git(general, "checkout", "-q", "feature/x")
        ctx = flow.Ctx(js, nc, "t", "general", {"name": "t", "repo": ORIGIN, "base": "main"}, boards, registry)
        await ctx.signal("homer", "task_assigned", "T1", 0)
        await asyncio.sleep(0.05)
        await ctx.signal("homer", "task_assigned", "T1", 0)
        sigs = [s for s in await inbox_kinds("homer") if s["kind"] == "task_assigned"]
        check("the same signal sent twice is two different signals for the runner", len(sigs) == 2 and runner.seen_key("homer", sigs[0]) != runner.seen_key("homer", sigs[1]), str(sigs))
        check("but redelivery of one message keeps its key (crash safety)", runner.seen_key("homer", sigs[0]) == runner.seen_key("homer", dict(sigs[0])))

        # ---------------------------------------------------------------- the round limit
        await ctx.update_task("T1", status="done")
        out = [await flow.rework(ctx, "T1", f"auto {i}") for i in range(10)]
        t = await get("task.T1")
        check("ten automatic rounds are allowed even though max_rounds says a million (it is capped at 10)", out == [0] * 10 and t["auto_rounds"] == 10, str(t))
        rc = await flow.rework(ctx, "T1", "auto 11")
        check("the eleventh automatic round marks the task failed", rc == 3 and (await get("task.T1"))["status"] == "failed")
        for i in range(15):
            await flow.rework(ctx, "T1", f"the human wants change {i}", human=True)
        t = await get("task.T1")
        check("rounds the human asked for are never limited and do not use up the automatic ones", t["status"] == "changes_requested" and t["round"] == 25 and t["auto_rounds"] == 10, str(t))
        fb = await get("feedback.T1")
        check("the feedback says it came from the human", fb["human"] is True and "change 14" in fb["comment"])
        check("`board rework --human` is accepted by the tool", "sent T1 back" in board("rework", "T1", "--human", "--comment", "one more"))

        # ---------------------------------------------------------------- a blocked bot does not erase the instructions
        await put("feedback.T1", {"round": 3, "from": "general", "kind": "changes_requested", "comment": "USE std::array please", "ts": 1})
        await flow.blocked(ctx, "T1", "I cannot continue")
        fb = await get("feedback.T1")
        check("a bot reporting blocked keeps the instructions it was working on", fb["kind"] == "blocked" and "USE std::array please" in fb["comment"], str(fb))

        # ---------------------------------------------------------------- reassign
        await put("feedback.T1", {"round": 3, "from": "general", "kind": "changes_requested", "comment": "USE std::array please", "ts": 1})
        out = board("reassign", "T1", "nobody")
        check("reassigning to an unknown bot is refused, listing the bots", "not a developer bot" in out and "homer" in out and "lisa" in out, out)
        check("reassigning to the bot that has it is refused", "already assigned" in board("reassign", "T1", "homer"))
        await bot("lisa", online=False)
        check("reassigning to an offline bot is refused", "offline" in board("reassign", "T1", "lisa"))
        await bot("lisa")
        await put("task.T9", {"title": "other", "owner": "developer", "status": "in_progress", "assignee": "lisa", "branch": "bot/lisa/T9", "depends_on": []})
        check("reassigning to a busy bot is refused", "busy with T9" in board("reassign", "T1", "lisa"))
        await put("task.T9", {"title": "other", "owner": "developer", "status": "merged", "assignee": "lisa", "branch": "bot/lisa/T9", "depends_on": []})
        out = board("reassign", "T1", "lisa")
        t = await get("task.T1")
        check("reassigning to a free bot works", "now belongs to lisa" in out and t["assignee"] == "lisa" and t["branch"] == "bot/lisa/T1" and t["status"] == "assigned", out)
        check("the new bot's branch starts from the old bot's commits", "homer work" in git(general, "log", "--format=%s", "bot/lisa/T1"))
        fb = await get("feedback.T1")
        check("the new bot is told what the last instructions were", fb["kind"] == "reassigned" and "USE std::array please" in fb["comment"] and "homer" in fb["comment"])
        sig = [s for s in await inbox_kinds("lisa") if s["kind"] == "task_assigned"]
        check("and lisa is woken", len(sig) == 1 and sig[0]["task"] == "T1")
        check("her conversation for the task is a new one (session generation)", t["session_gen"] == 1 and runner.task_session_id("lisa", "t", 1, "T1", 0) != runner.task_session_id("lisa", "t", 1, "T1", 1))

        # ---------------------------------------------------------------- dispatch: easy tasks to the easy bot, hard ones to the hard bot
        await put("task.T1", {**await get("task.T1"), "status": "merged"})
        await bot("maggie")

        async def planned(tid, **kw):
            await put(f"task.{tid}", {"title": tid, "owner": "developer", "status": "planned", "round": 0, "depends_on": [], **kw})

        async def owners(*ids):
            return {i: (await get(f"task.{i}")).get("assignee") for i in ids}

        async def finish(*ids):
            for i in ids:
                await put(f"task.{i}", {**await get(f"task.{i}"), "status": "merged"})
        await planned("D0", difficulty="trivial"); await planned("D1", difficulty="easy"); await planned("D2", difficulty="hard")
        board("dispatch")
        o = await owners("D0", "D1", "D2")
        check("each task goes to the lowest bot that is good enough: trivial, easy and hard to three different bots", o == {"D0": "maggie", "D1": "homer", "D2": "lisa"}, str(o))
        await finish("D0", "D1", "D2")
        await planned("D3", difficulty="easy"); await planned("D4", difficulty="easy"); await planned("D7", difficulty="easy")
        board("dispatch")
        o = await owners("D3", "D4", "D7")
        check("easy tasks never go to the trivial bot: the easy bot and the hard bot take them, the third waits", sorted(v for v in o.values() if v) == ["homer", "lisa"] and None in o.values() and "maggie" not in o.values(), str(o))
        await finish("D3", "D4", "D7")
        await planned("D9", difficulty="trivial"); await planned("D10", difficulty="trivial"); await planned("D11", difficulty="trivial")
        board("dispatch")
        o = await owners("D9", "D10", "D11")
        check("trivial tasks fill the cheapest bot first, then help from stronger ones", o == {"D9": "maggie", "D10": "homer", "D11": "lisa"}, str(o))
        await finish("D9", "D10", "D11")
        await planned("D5", difficulty="hard"); await planned("D6", difficulty="hard")
        out = board("dispatch")
        o = await owners("D5", "D6")
        check("two hard tasks: only the hard bot takes one; the easy bot is not given the other", o == {"D5": "lisa", "D6": None} and "D6" in out, f"{o} {out}")
        board("dispatch")
        check("a hard task keeps waiting while the hard bot is busy, even though the easy bot is free", (await owners("D6"))["D6"] is None)
        await finish("D5")
        await planned("D8")  # no difficulty given
        board("dispatch")
        o = await owners("D6", "D8")
        check("a task without a difficulty counts as hard (never goes to the easy bot)", o == {"D6": "lisa", "D8": None}, str(o))
        await finish("D6")
        board("dispatch")
        check("and gets the hard bot when it is free", (await owners("D8"))["D8"] == "lisa")
        await finish("D8")
        t = board("team")
        check("`board team` shows what each bot takes", "takes easy" in t and "takes hard" in t and "takes trivial" in t, t)

        # ---------------------------------------------------------------- the wake message carries the instructions
        await put("feedback.T1", {"round": 4, "from": "general", "kind": "changes_requested", "comment": "drop the len parameter", "human": True, "ts": 2})
        d = await runner.wake_details(js, "t", "lisa", [{"task": "T1", "kind": "changes_requested", "round": 4}])
        check("a rework wake message spells out the latest instructions", "drop the len parameter" in d and "board read feedback.T1" in d and "board done T1" in d, d)
        msg = runner.build_wake_message("lisa", [{"task": "T1", "kind": "changes_requested"}], d, retry=True)
        check("and the retry message says an acknowledgement is not enough", "IMPORTANT" in msg and "NOT an answer" in msg)

        # ---------------------------------------------------------------- the real runner loop with a fake opencode
        fakebin = os.path.join(TMP, "bin")
        os.makedirs(fakebin)
        calls = os.path.join(TMP, "calls.jsonl")
        with open(os.path.join(fakebin, "opencode"), "w") as f:
            f.write(f"""#!/usr/bin/env python3
import json, sys, os
args = sys.argv[1:]
n = sum(1 for _ in open({calls!r})) if os.path.exists({calls!r}) else 0
mode = open({os.path.join(TMP, "mode.txt")!r}).read().strip() if os.path.exists({os.path.join(TMP, "mode.txt")!r}) else "empty_then_work"
with open({calls!r}, "a") as f:
    f.write(json.dumps({{"args": args, "n": n}}) + "\\n")
print(json.dumps({{"type": "step_start", "part": {{}}}}))
if (mode == "empty_then_work" and n >= 1) or mode == "work":
    print(json.dumps({{"type": "tool_use", "timestamp": 1, "part": {{"tool": "bash", "state": {{"input": {{"command": "true"}}, "output": "ok"}}}}}}))
print(json.dumps({{"type": "step_finish", "part": {{"reason": "stop"}}}}))
""")
        os.chmod(os.path.join(fakebin, "opencode"), os.stat(os.path.join(fakebin, "opencode")).st_mode | stat.S_IEXEC)
        for i in ("D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "T9"):
            await boards.delete(f"task.{i}")  # earlier assignments must not wake the runner again
        # a task for homer that is ready to be picked up
        await put("task.T2", {"title": "second", "owner": "developer", "status": "assigned", "assignee": "homer", "branch": "bot/homer/T2", "base": "feature/x", "round": 0, "depends_on": []})
        await put("feedback.T2", {"round": 0, "from": "general", "kind": "changes_requested", "comment": "x", "ts": 3})
        env = {**os.environ, "PATH": fakebin + ":" + os.environ["PATH"]}
        homer = subprocess.Popen([sys.executable, "-u", os.path.join(HERE, "..", "runner.py"), "homer"], env=env, stdout=open(os.path.join(TMP, "homer.log"), "w"), stderr=subprocess.STDOUT)
        await asyncio.sleep(6)
        await js.publish("p.t.board.homer.inbox", json.dumps({"task": "T2", "from": "general", "kind": "changes_requested", "round": 1, "n": 1}).encode())
        for _ in range(60):
            await asyncio.sleep(1)
            if os.path.exists(calls) and len(open(calls).read().splitlines()) >= 2 and (await get("task.T2")).get("status") == "blocked":
                break
        rows = [json.loads(l) for l in open(calls).read().splitlines()] if os.path.exists(calls) else []
        check("a run that ends with the task still open is run again", len(rows) == 2, str(len(rows)))
        if len(rows) == 2:
            sess = [r["args"][r["args"].index("--session") + 1] for r in rows]
            check("the second run is a fresh conversation", sess[0] != sess[1] and sess[1].endswith("_g1"), str(sess))
            check("and its message insists on actually doing the work", "IMPORTANT" in rows[1]["args"][-1] and "IMPORTANT" not in rows[0]["args"][-1])
            check("both messages carry the task and the instructions", all("board read task.T2" in r["args"][-1] for r in rows))
        t = await get("task.T2")
        check("the bot did something on the retry, but not the task: it is reported blocked with a streak of 1", t["status"] == "blocked" and t["blocked_streak"] == 1 and t["session_gen"] == 1, str(t))
        check("the General is told", any(s["kind"] == "task_blocked" and s["task"] == "T2" for s in await inbox_kinds("general")))
        check("and the instructions survive in the feedback", "x" in (await get("feedback.T2"))["comment"] and "without" in (await get("feedback.T2"))["comment"])

        # three runs in a row that end without a result stop the loop
        for i in range(2):
            await put("task.T2", {**await get("task.T2"), "status": "assigned"})
            await js.publish("p.t.board.homer.inbox", json.dumps({"task": "T2", "from": "general", "kind": "changes_requested", "round": 2 + i, "n": 10 + i}).encode())
            for _ in range(40):
                await asyncio.sleep(1)
                if (await get("task.T2")).get("status") in ("blocked", "failed"):
                    break
            await asyncio.sleep(1)
        t = await get("task.T2")
        check("after three such runs in a row the task is failed and the General is told how to continue", t["status"] == "failed" and t["blocked_streak"] == 3 and "reassign" in (await get("feedback.T2"))["comment"], str(t))

        # ---------------------------------------------------------------- pin
        await planned("P1", difficulty="hard")
        out = board("pin", "P1", "maggie")
        t = await get("task.P1")
        check("pinning a planned task stores the bot, with a below-tier warning", t["pinned_bot"] == "maggie" and t["status"] == "planned" and "WARNING" in out, out)
        check("pinning to an unknown bot is refused", "not a developer bot" in board("pin", "P1", "nobody"))
        await put("task.B1", {"title": "b", "owner": "developer", "status": "in_progress", "assignee": "maggie", "branch": "bot/maggie/B1", "depends_on": []})
        await planned("P2", difficulty="trivial", pinned_bot="maggie")
        board("dispatch")
        o = await owners("P1", "P2")
        check("a pinned task waits for its busy bot and is not given to another", o == {"P1": None, "P2": None}, str(o))
        await put("task.B1", {**await get("task.B1"), "status": "merged"})
        board("dispatch")
        o = await owners("P1", "P2")
        check("when the bot is free it gets one pinned task", sorted(v or "" for v in o.values()) == ["", "maggie"], str(o))
        await finish("P1", "P2")
        await put("task.S1", {"title": "s", "owner": "developer", "status": "in_progress", "assignee": "homer", "branch": "bot/homer/S1", "base": "feature/x", "round": 0, "depends_on": []})
        await put("task.S2", {"title": "s", "owner": "developer", "status": "in_progress", "assignee": "maggie", "branch": "bot/maggie/S2", "depends_on": []})
        check("pinning a started task to a busy bot is refused", "busy with S2" in board("pin", "S1", "maggie"))
        await put("task.S2", {**await get("task.S2"), "status": "merged"})
        out = board("pin", "S1", "maggie")
        t = await get("task.S1")
        check("pinning a started task reassigns it and pins", t["assignee"] == "maggie" and t["pinned_bot"] == "maggie", out)

        # a model that reads some code and then stops with "Acknowledged." (tool calls were made, the task is still open)
        with open(os.path.join(TMP, "mode.txt"), "w") as f:
            f.write("work")
        before = len(open(calls).read().splitlines())
        await put("task.T5", {"title": "fifth", "owner": "developer", "status": "assigned", "assignee": "homer", "branch": "bot/homer/T5", "base": "feature/x", "round": 0, "depends_on": []})
        await put("feedback.T5", {"round": 0, "from": "general", "kind": "changes_requested", "comment": "y", "ts": 3})
        await js.publish("p.t.board.homer.inbox", json.dumps({"task": "T5", "from": "general", "kind": "changes_requested", "round": 1, "n": 99}).encode())
        for _ in range(60):
            await asyncio.sleep(1)
            if (await get("task.T5")).get("status") == "blocked":
                break
        rows = [json.loads(l) for l in open(calls).read().splitlines()][before:]
        check("a run that used tools but left the task open is also run again, in a fresh conversation", len(rows) == 2 and "IMPORTANT" in rows[1]["args"][-1] and rows[0]["args"][rows[0]["args"].index("--session") + 1] != rows[1]["args"][rows[1]["args"].index("--session") + 1], str(len(rows)))
        check("and if it still does not finish, the task is reported blocked", (await get("task.T5"))["status"] == "blocked")
        await nc.close()
    finally:
        if homer:
            homer.terminate()
        srv.terminate()
        shutil.rmtree(TMP, ignore_errors=True)
        print(f"\n{sum(results)}/{len(results)} passed")
        sys.exit(0 if results and all(results) else 1)


asyncio.run(main())
