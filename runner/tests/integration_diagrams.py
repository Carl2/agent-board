"""Integration test for the design tooling: `board diagram`, the approval gate on `board ready`, chat references and the
render operation. Starts its own temporary NATS server, no LLM is involved.   Run: .venv/bin/python tests/integration_diagrams.py
"""
import asyncio
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import nats  # noqa: E402
import runner  # noqa: E402

PORT = 4339
URL = f"nats://127.0.0.1:{PORT}"
HERE = os.path.dirname(os.path.abspath(__file__))
BOARD = os.path.join(HERE, "..", "bin", "board")
STATE = "@startuml\n[*] --> Idle\nIdle --> Counting : EvAngle\n@enduml\n"
SEQ = "@startuml\nA -> B : hi\n@enduml\n"
BAD = "@startuml\n[*] --> Idle\nIdle -> -> Counting\n@enduml\n"
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS  " if ok else "FAIL  ") + name + (f"   {detail}" if detail and not ok else ""))


def board(*args, stdin="", agent="general"):
    env = {**os.environ, "NATS_URL": URL, "BOARD_NS": "t", "BOARD_PROJECT": "t", "BOARD_AGENT": agent}
    p = subprocess.run([BOARD, *args], input=stdin, capture_output=True, text=True, env=env, timeout=60)
    return p.returncode, (p.stdout + p.stderr).strip()


async def main():
    tmp = tempfile.mkdtemp()
    srv = subprocess.Popen(["nats-server", "-p", str(PORT), "-js", "-sd", tmp], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        await asyncio.sleep(1.5)
        nc = await nats.connect(URL)
        js = nc.jetstream()
        await runner.ensure_global_infra(js)
        await runner.ensure_project_infra(js, "t")
        projects = await js.key_value("projects")
        await projects.put("project.t", json.dumps({"name": "t", "repo": "/x", "base": "main", "context": ""}).encode())
        await projects.put("_active", b"t")
        boards = await js.key_value("boards_t")

        # --- writing diagrams
        rc, out = board("diagram", "write", "behaviour", "--title", "Counter behaviour", "--kind", "state", stdin=STATE)
        check("a valid state diagram is saved as revision 1", rc == 0 and "revision 1" in out, out)
        rc, out = board("diagram", "write", "behaviour", "--title", "Counter behaviour", "--kind", "state", stdin=BAD)
        check("a syntax error is refused with the line number", rc == 1 and "line 3" in out and "NOT SAVED" in out, out)
        rc, out = board("diagram", "write", "behaviour", "--title", "x", "--kind", "state", stdin=SEQ)
        check("a sequence diagram declared as state is refused", rc == 1 and "SEQUENCE" in out, out)
        rc, out = board("diagram", "write", "bad id!", "--title", "x", "--kind", "state", stdin=STATE)
        check("a bad id is refused", rc == 1, out)
        rc, out = board("diagram", "write", "behaviour", "--title", "Counter behaviour", "--kind", "state", stdin=STATE)
        check("writing the same text again changes nothing", rc == 0 and "unchanged" in out, out)
        rec = json.loads((await boards.get("diagram.behaviour")).value)
        check("the stored record has source, kind, rev and author", rec["rev"] == 1 and rec["kind"] == "state" and rec["by"] == "general" and "Idle" in rec["source"])
        rc, out = board("diagram", "read", "behaviour")
        check("read prints the PlantUML text", rc == 0 and "Idle --> Counting" in out, out)
        rc, out = board("diagram", "list")
        check("list shows it as not approved", "NOT approved" in out and "behaviour" in out, out)

        # --- the approval gate on `board ready`
        board("write", "spec", stdin="GOAL: test\n")
        rc, out = board("ready")
        check("ready is refused while the design is not approved", rc == 1 and "not approved" in out and "behaviour" in out, out)
        await boards.put("design.state", json.dumps({"approved": True, "revs": {"behaviour": 1}, "by": "user", "ts": int(time.time() * 1000)}).encode())
        rc, out = board("ready")
        check("ready works once the human approved this revision", rc == 0 and "marked ready" in out, out)
        rc, out = board("diagram", "write", "behaviour", "--title", "Counter behaviour", "--kind", "state", stdin=STATE.replace("EvAngle", "EvStop"))
        st = json.loads((await boards.get("design.state")).value)
        check("changing a diagram resets the approval", rc == 0 and "revision 2" in out and st["approved"] is False, out)
        board("write", "spec", stdin="GOAL: test again\n")
        rc, out = board("ready")
        check("ready is refused again after the change", rc == 1, out)
        await boards.put("design.state", json.dumps({"approved": True, "revs": {"behaviour": 1}}).encode())
        rc, out = board("ready")
        check("an approval of an OLD revision does not count", rc == 1, out)

        # --- no diagrams at all: no gate
        for k in ("diagram.behaviour", "design.state"):
            await boards.purge(k)
        board("write", "spec", stdin="GOAL: no design\n")
        rc, out = board("ready")
        check("without any diagram there is no gate", rc == 0, out)

        # --- chat references
        await js.publish("p.t.chat.user", json.dumps({"from": "user", "kind": "message", "text": "should this wait for a timeout?", "session": "req-1",
                         "ref": {"diagram": "behaviour", "rev": 2, "what": "link", "id": "link_Idle_Counting", "label": "EvAngle"}}).encode())
        rc, out = board("history")
        check("the chat history says which diagram element a comment is about", "[about diagram 'behaviour' revision 2, link 'EvAngle']" in out, out)

        # --- the render operation
        await runner.serve_ops(nc, js, runner.load_config())
        r = json.loads((await nc.request("ops.diagram.render", json.dumps({"source": STATE}).encode(), timeout=30)).data)
        check("ops.diagram.render returns an SVG", r["ok"] and r["svg"].lstrip().startswith("<?xml") or "<svg" in r.get("svg", ""), str(r)[:120])
        r = json.loads((await nc.request("ops.diagram.render", json.dumps({"source": BAD}).encode(), timeout=30)).data)
        check("ops.diagram.render explains an error with its line", r["ok"] is False and r["error"]["line"] == 3, str(r)[:160])
        await nc.close()
    finally:
        srv.terminate()
        srv.wait(timeout=10)
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{sum(results)}/{len(results)} passed")
    sys.exit(0 if all(results) else 1)


asyncio.run(main())
