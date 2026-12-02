"""Plays the human through the whole design conversation against a sandbox NATS (real General and a real bot are needed).
Usage: NATS_URL=nats://127.0.0.1:4333 .venv/bin/python tests/e2e_design.py   (project "demo" must be active, runners running)
"""
import asyncio
import json
import os
import re
import subprocess
import sys
import time

import nats

URL = os.environ.get("NATS_URL", "nats://127.0.0.1:4333")
NS = "demo"
HERE = os.path.dirname(os.path.abspath(__file__))
BOARD = os.path.join(HERE, "..", "bin", "board")
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS  " if ok else "FAIL  ") + name + (f"   {detail}" if detail and not ok else ""), flush=True)


def board(*args, agent="general"):
    env = {**os.environ, "NATS_URL": URL, "BOARD_NS": NS, "BOARD_PROJECT": NS, "BOARD_AGENT": agent}
    p = subprocess.run([BOARD, *args], capture_output=True, text=True, env=env, timeout=60)
    return (p.stdout + p.stderr).strip()


async def main():
    nc = await nats.connect(URL)
    js = nc.jetstream()
    boards = await js.key_value(f"boards_{NS}")
    session = "req-" + time.strftime("%Y%m%d%H%M%S")
    sent = {"n": 0}
    now = lambda: int(time.time() * 1000)
    log = lambda m: print(time.strftime("%H:%M:%S"), m, flush=True)

    async def get(key):
        try:
            return json.loads((await boards.get(key)).value)
        except Exception:
            return None

    async def keys(prefix):
        try:
            return sorted(k for k in await boards.keys() if k.startswith(prefix))
        except Exception:
            return []

    async def chat():
        info = await js.stream_info(f"CHAT_{NS}")
        out = []
        for seq in range(info.state.first_seq, info.state.last_seq + 1):
            try:
                m = json.loads((await js.get_msg(f"CHAT_{NS}", seq)).data)
            except Exception:
                continue
            if m.get("kind") != "status":
                out.append(m)
        return out

    async def general_msgs():
        return [m for m in await chat() if m.get("from") == "general"]

    async def say(text, ref=None):
        sent["n"] += 1
        body = {"from": "user", "kind": "message", "text": text, "session": session, "ts": now()}
        if ref:
            body["ref"] = ref
        await js.publish(f"p.{NS}.chat.user", json.dumps(body).encode())
        await js.publish(f"p.{NS}.board.general.inbox", json.dumps({"task": session, "from": "user", "kind": "user_message", "round": sent["n"]}).encode())
        log(f"user: {text[:100]}")

    async def until(fn, secs, label):
        t0 = time.time()
        while time.time() - t0 < secs:
            v = await fn()
            if v:
                return v
            await asyncio.sleep(3)
        log(f"TIMEOUT waiting for {label}")
        check(f"(timed out) {label}", False)
        print(f"\n{sum(results)}/{len(results)} passed")
        sys.exit(2)

    # 1. the request; the General asks questions; the human accepts the defaults
    n0 = len(await general_msgs())
    await say("Design and build a small traffic light controller in Python: a TrafficLight class with states Red, Green and Yellow and a step() method that moves to the next state, "
              "and a command line `python3 trafficlight.py 5` that prints the next 5 states. Unit tests too. Feature branch feature/traffic. Any questions before we start?")
    while len(await general_msgs()) <= n0:
        await asyncio.sleep(3)
    log("the General answered")
    n1 = len(await general_msgs())
    await say("ok, accept all defaults. No more questions. Keep the plan to at most TWO tasks.")

    # 2. the General draws the design instead of going straight to a plan
    async def have_diagrams():
        k = await keys("diagram.")
        return k or None
    ids = [k[8:] for k in await until(have_diagrams, 400, "the General's diagrams")]
    await asyncio.sleep(25)  # let it finish its chat message
    ids = [k[8:] for k in await keys("diagram.")]
    log(f"diagrams drawn: {ids}")
    check("the General drew at least one diagram before planning", len(ids) >= 1)
    recs = {i: await get(f"diagram.{i}") for i in ids}
    check("every diagram is valid PlantUML of the declared kind (the tool refuses otherwise)", all(r and r["source"].startswith("@start") for r in recs.values()))
    msgs = await general_msgs()
    check("its chat message links the diagrams with [[diagram:id]]", any("[[diagram:" in m["text"] for m in msgs[n1:]), msgs[-1]["text"][:200] if msgs else "")
    st = await get("spec.state")
    check("the plan is NOT marked ready yet (waiting for the design to be approved)", not (st and st.get("ready")))
    check("the tool refuses `board ready` while the design is not approved", "not approved" in board("ready"))
    print("   diagram list:\n   " + board("diagram", "list").replace("\n", "\n   "))

    # 3. the human clicks an element and comments: the General should revise the diagram
    state_id = next((i for i, r in recs.items() if r["kind"] == "state"), ids[0])
    rec = recs[state_id]
    m = re.search(r"-->\s*([A-Za-z_]\w*)", rec["source"]) or re.search(r"\[(\w+)\]", rec["source"])
    label = m.group(1) if m else "element"
    n2 = len(await general_msgs())
    rev_before = rec["rev"]
    await say("Pedestrians need to cross: please add a 'Walk' state to the design that sits between Red and Green, with the event 'button pressed'.",
              ref={"diagram": state_id, "rev": rev_before, "what": "state", "id": label, "label": label})

    async def revised():
        r = await get(f"diagram.{state_id}")
        return r if r and r["rev"] > rev_before else None
    r2 = await until(revised, 300, "the General to revise the diagram after the comment")
    check("the General revised the diagram after the click-comment (new revision by general)", r2["by"] == "general" and "Walk" in r2["source"], r2["source"][:200])
    await asyncio.sleep(15)
    check("and answered in the chat", len(await general_msgs()) > n2)

    # 4. the human edits a diagram directly: the General must accept it, not overwrite it
    n3 = len(await general_msgs())
    r3 = await get(f"diagram.{state_id}")
    edited = r3["source"].replace("@enduml", "' edited by the human\n@enduml")
    ts = now()
    rev_h = r3["rev"] + 1
    await boards.put(f"diagram.{state_id}", json.dumps({**r3, "source": edited, "rev": rev_h, "by": "user", "ts": ts}).encode())
    await boards.put("design.state", json.dumps({"approved": False, "revs": {}, "by": "user", "ts": ts}).encode())
    await js.publish(f"p.{NS}.board.general.inbox", json.dumps({"task": state_id, "from": "user", "kind": "diagram_edited", "round": rev_h, "n": ts}).encode())
    log(f"user edited diagram {state_id} (revision {rev_h})")
    while len(await general_msgs()) <= n3:
        await asyncio.sleep(3)
    await asyncio.sleep(10)
    after = await get(f"diagram.{state_id}")
    check("the General reacted to the human's edit in the chat", True)
    check("and did NOT overwrite the human's version", after["by"] == "user" and after["rev"] == rev_h and "edited by the human" in after["source"], f"rev {after['rev']} by {after['by']}")

    # 5. approve: the General makes the plan from the diagrams and marks it ready
    final = {k[8:]: (await get(k))["rev"] for k in await keys("diagram.")}
    ts = now()
    await boards.put("design.state", json.dumps({"approved": True, "revs": final, "by": "user", "ts": ts}).encode())
    await js.publish(f"p.{NS}.board.general.inbox", json.dumps({"task": "design", "from": "user", "kind": "design_approved", "round": 0, "n": ts}).encode())
    log("user approved the design")

    async def ready():
        s = await get("spec.state")
        return s and s.get("ready")
    await until(ready, 400, "the plan to be marked ready")
    check("after approval the General wrote the plan and marked it ready", True)
    tasks = {k[5:]: await get(k) for k in await keys("task.")}
    check("the plan has 1 to 3 tasks", 1 <= len(tasks) <= 3, str(list(tasks)))
    mention = [t for t, r in tasks.items() if "diagram" in json.dumps(r).lower()]
    check("the task descriptions refer to the diagrams", len(mention) >= 1, json.dumps({t: r.get('description', '')[:80] for t, r in tasks.items()}))
    spec = (await boards.get("spec")).value.decode()
    print("   tasks: " + "; ".join(f"{t}: {r.get('title')}" for t, r in tasks.items()))

    # 6. execute: a bot builds it from the design
    await js.publish(f"p.{NS}.chat.user", json.dumps({"from": "user", "kind": "execute", "text": "Execute", "session": session, "ts": now()}).encode())
    await js.publish(f"p.{NS}.board.general.inbox", json.dumps({"task": session, "from": "user", "kind": "execute", "round": 0, "spec_rev": None, "review": False}).encode())
    log("user pressed Execute (no review)")

    async def delivered():
        r = await get("run")
        return r and r.get("status") == "delivered"
    await until(delivered, 900, "the run to be delivered")
    check("the run was built, merged and delivered", True)
    files = subprocess.run(["git", "-C", "/tmp/opencode/sandbox/demo-repo", "grep", "-l", "-i", "walk", "feature/traffic"], capture_output=True, text=True).stdout.split()
    check("the finished code follows the approved design (the Walk state exists)", len(files) >= 1, "no 'walk' in the delivered branch")
    print("   files mentioning Walk: " + ", ".join(f.split(':', 1)[-1] for f in files))
    await nc.close()
    print(f"\n{sum(results)}/{len(results)} passed")
    sys.exit(0 if all(results) else 1)


asyncio.run(main())
