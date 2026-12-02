"""Real-model check of the General's side of the Files tab: a comment on code and a Merge request. Needs a sandbox with a running
General (see the commands in the final report); the human's side is played here through the same operations the page uses.
Usage: NATS_URL=nats://127.0.0.1:4333 AGENTBOARD_WORKDIR=... BOARD_WORKDIR=... .venv/bin/python tests/e2e_userwork.py"""
import asyncio
import json
import os
import subprocess
import sys
import time

import nats

URL = os.environ.get("NATS_URL", "nats://127.0.0.1:4333")
NS = "demo"
BOARD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "bin", "board")
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS  " if ok else "FAIL  ") + name + (f"   {detail}" if detail and not ok else ""), flush=True)


def board(*args):
    env = {**os.environ, "NATS_URL": URL, "BOARD_NS": NS, "BOARD_PROJECT": NS, "BOARD_AGENT": "general"}
    p = subprocess.run([BOARD, *args], capture_output=True, text=True, env=env, timeout=120)
    return (p.stdout + p.stderr).strip()


async def main():
    nc = await nats.connect(URL)
    js = nc.jetstream()
    boards = await js.key_value(f"boards_{NS}")
    now = lambda: int(time.time() * 1000)

    async def op(name, **kw):
        r = await nc.request(f"ops.user.{name}", json.dumps({"project": NS, **kw}).encode(), timeout=90)
        return json.loads(r.data)

    async def get(key):
        try:
            return json.loads((await boards.get(key)).value)
        except Exception:
            return None

    async def general_chat():
        info = await js.stream_info(f"CHAT_{NS}")
        out = []
        for seq in range(info.state.first_seq, info.state.last_seq + 1):
            try:
                m = json.loads((await js.get_msg(f"CHAT_{NS}", seq)).data)
            except Exception:
                continue
            if m.get("from") == "general" and m.get("kind") != "status":
                out.append(m["text"])
        return out

    async def until(fn, secs, label):
        t0 = time.time()
        while time.time() - t0 < secs:
            v = await fn()
            if v:
                return v
            await asyncio.sleep(3)
        check(f"(timed out) {label}", False)
        print(f"\n{sum(results)}/{len(results)} passed")
        sys.exit(2)

    print(await op("status"))  # creates the General's clone
    print(board("run", "start", "--feature", "feature/x"))
    base_commit = (await op("status"))
    print("  run feature:", base_commit.get("run_feature"))

    # ---- a comment on code (a question)
    before = len(await general_chat())
    ref = {"file": "trafficlight.py", "line": 12, "end_line": 12, "commit": "", "ref": "feature/x", "snippet": "        self.index = (self.index + count) % len(self.ORDER)"}
    ref["commit"] = subprocess.run(["git", "-C", os.environ["BOARD_WORKDIR"] + "/demo/general/repo", "rev-parse", "--short", "feature/x"], capture_output=True, text=True).stdout.strip()
    await js.publish(f"p.{NS}.chat.user", json.dumps({"from": "user", "kind": "message", "text": "Why does step() take a count argument? Is that used anywhere?", "session": "req-files1", "ref": ref, "ts": now()}).encode())
    await js.publish(f"p.{NS}.board.general.inbox", json.dumps({"task": "req-files1", "from": "user", "kind": "user_message", "round": 1}).encode())
    print("user: commented on trafficlight.py line 12")
    while len(await general_chat()) <= before:
        await asyncio.sleep(3)
    answer = (await general_chat())[-1]
    print("  general:", answer[:400].replace("\n", " "))
    check("the General answered the code comment in the chat", True)
    check("and mentions the file or the function it was asked about", "step" in answer or "count" in answer or "trafficlight" in answer.lower(), answer[:200])
    check("without changing anything (no branch of its own, feature branch untouched)", (await get("userwork")) is None and subprocess.run(["git", "-C", os.environ["BOARD_WORKDIR"] + "/demo/general/repo", "rev-list", "--count", "main..feature/x"], capture_output=True, text=True).stdout.strip() == "0")

    # ---- the human edits and asks for a merge
    r = await op("save", path="trafficlight.py", content=open("/tmp/opencode/sandbox2/demo-repo/trafficlight.py").read().replace("Return", "Return").replace('"""A tiny traffic light."""', '"""A tiny traffic light, edited by the human."""'), base="feature/x", message="Docstring")
    check("the human's edit is saved on user/1 (task U1 exists)", r["ok"] and r["branch"] == "user/1" and (await get("task.U1")) is not None, str(r))
    r = await op("merge")
    check("Merge is requested", r["ok"] and r["mode"] == "feature", str(r))
    before = len(await general_chat())

    async def merged():
        s = await get("userwork")
        return s if s and s.get("status") in ("merged", "editing") else None
    st = await until(merged, 300, "the General to merge the human's branch")
    check("the General ran its merge tool and the branch is merged into the feature branch", st["status"] == "merged", json.dumps(st)[:300])
    text = subprocess.run(["git", "-C", os.environ["BOARD_WORKDIR"] + "/demo/general/repo", "show", "feature/x:trafficlight.py"], capture_output=True, text=True).stdout
    check("the feature branch has the human's edit", "edited by the human" in text)
    check("the task says merged", (await get("task.U1") or {}).get("status") == "merged")
    await asyncio.sleep(20)
    msgs = await general_chat()
    check("the human was told in the chat", any("Merged your branch user/1" in m for m in msgs))
    print("  chat after the merge:", [m[:120] for m in msgs[before:]])
    print(f"\n{sum(results)}/{len(results)} passed")
    await nc.close()
    sys.exit(0 if all(results) else 1)


asyncio.run(main())
