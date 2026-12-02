"""Integration test for the human's own branch (userwork.py): saving, safety, update with conflicts, the merge into the feature branch,
delivery as its own branch, failures and discard. The runner's operations run in this process; `board` plays the General.
No LLM involved. Starts its own NATS server.   Run: .venv/bin/python tests/integration_userwork.py
"""
import asyncio
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
PORT = 4342
URL = f"nats://127.0.0.1:{PORT}"
TMP = tempfile.mkdtemp()
WD = os.path.join(TMP, "work")
ORIGIN = os.path.join(TMP, "origin")
os.environ.update(NATS_URL=URL, AGENTBOARD_WORKDIR=WD, BOARD_WORKDIR=WD)
import nats  # noqa: E402
import runner  # noqa: E402

BOARD = os.path.join(HERE, "..", "bin", "board")
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS  " if ok else "FAIL  ") + name + (f"   {detail}" if detail and not ok else ""), flush=True)


def git(repo, *args):
    p = subprocess.run(["git", "-C", repo, "-c", "user.email=t@t", "-c", "user.name=Tester", *args], capture_output=True, text=True)
    return (p.stdout + p.stderr).strip()


def board(*args):
    env = {**os.environ, "BOARD_NS": "t", "BOARD_PROJECT": "t", "BOARD_AGENT": "general"}
    p = subprocess.run([BOARD, *args], capture_output=True, text=True, env=env, timeout=120)
    return (p.stdout + p.stderr).strip()


def write(path, text, mode="w"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, mode) as f:
        f.write(text)


async def main():
    srv = subprocess.Popen(["nats-server", "-p", str(PORT), "-js", "-sd", os.path.join(TMP, "nats")], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        await asyncio.sleep(1.5)
        os.makedirs(ORIGIN)
        git(ORIGIN, "init", "-q", "-b", "main")
        write(os.path.join(ORIGIN, "README.md"), "# demo\n")
        write(os.path.join(ORIGIN, "src", "a.txt"), "line one\nline two\nline three\n")
        write(os.path.join(ORIGIN, "crlf.txt"), b"one\r\ntwo\r\n".decode(), "w") if False else write(os.path.join(ORIGIN, "crlf.txt"), "x", "w")
        with open(os.path.join(ORIGIN, "crlf.txt"), "wb") as f:
            f.write(b"one\r\ntwo\r\n")
        os.symlink("/tmp", os.path.join(ORIGIN, "tmplink"))
        git(ORIGIN, "add", "-A")
        git(ORIGIN, "commit", "-qm", "first")
        write(os.path.join(ORIGIN, "uncommitted.txt"), "the human's own work in progress\n")  # must never be touched
        origin_status = git(ORIGIN, "status", "--porcelain")
        origin_head = git(ORIGIN, "rev-parse", "HEAD")

        nc = await nats.connect(URL)
        js = nc.jetstream()
        await runner.ensure_global_infra(js)
        await runner.ensure_project_infra(js, "t")
        projects = await js.key_value("projects")
        await projects.put("project.t", json.dumps({"name": "t", "repo": ORIGIN, "base": "main", "context": "", "build_cmd": "", "test_cmd": "[ ! -f FAIL ]"}).encode())
        await projects.put("_active", b"t")
        boards = await js.key_value("boards_t")
        await runner.serve_ops(nc, js, runner.load_config())

        async def op(name, **kw):
            r = await nc.request(f"ops.user.{name}", json.dumps({"project": "t", **kw}).encode(), timeout=60)
            return json.loads(r.data)

        async def get(key):
            try:
                return json.loads((await boards.get(key)).value)
            except Exception:
                return None

        async def chat_texts():
            info = await js.stream_info("CHAT_t")
            out = []
            for seq in range(info.state.first_seq, info.state.last_seq + 1):
                try:
                    out.append(json.loads((await js.get_msg("CHAT_t", seq)).data).get("text", ""))
                except Exception:
                    pass
            return out

        general = os.path.join(WD, "t", "general", "repo")
        user = os.path.join(WD, "t", "user", "repo")

        # ---------------------------------------------------------------- no run: a branch of main, delivered as its own branch
        st = await op("status")
        check("with no branch the status says so", st["ok"] and not st["active"] and st["run_feature"] is None, str(st))
        r = await op("save", path="README.md", content="# demo\nmore text\n", base="origin/main")
        check("the first save makes branch user/1 from the viewed branch", r["ok"] and r["branch"] == "user/1" and r["base"] == "origin/main", str(r))
        check("the branch is pushed to the General's clone (so the Files tab sees it)", "user/1" in git(general, "branch", "--list", "user/1"))
        check("saving the same text again changes nothing", (await op("save", path="README.md", content="# demo\nmore text\n"))["unchanged"])
        r = await op("save", path="src/new/b.txt", content="brand new\n", message="Add b")
        check("a new file in a new folder can be saved with its own message", r["ok"] and "Add b" in git(user, "log", "-1", "--format=%s"), str(r))
        await op("save", path="crlf.txt", content="one\ntwo\nthree\n")
        with open(os.path.join(user, "crlf.txt"), "rb") as f:
            check("a file with Windows line endings keeps them", f.read() == b"one\r\ntwo\r\nthree\r\n")
        for bad in ["../x", ".git/config", "tmplink/pwned", "/etc/passwd", "src/../../y"]:
            r = await op("save", path=bad, content="x")
            check(f"saving to '{bad}' is refused", not r["ok"], str(r))
        check("nothing was written outside the clone", not os.path.exists("/tmp/pwned") and not os.path.exists(os.path.join(TMP, "x")))
        r = await op("save", path="big.txt", content="x" * 600_000)
        check("a huge file is refused", not r["ok"])
        st = await op("status")
        check("status shows 3 commits ahead and 0 behind", st["active"] and st["ahead"] == 3 and st["behind"] == 0 and st["target"] is None, str(st))
        check("your real repo's working tree and branch were not touched", git(ORIGIN, "status", "--porcelain") == origin_status and git(ORIGIN, "rev-parse", "HEAD") == origin_head and "user/1" not in git(ORIGIN, "branch"))
        r = await op("merge")
        check("merge is requested for delivery as its own branch", r["ok"] and r["mode"] == "deliver", str(r))
        check("and cannot be edited while it waits", not (await op("save", path="README.md", content="again"))["ok"])
        out = board("merge-user")
        check("the General's tool delivers it after build and tests", "delivered user/1" in out, out)
        check("the real repo now has the branch, and still your own uncommitted file", "user/1" in git(ORIGIN, "branch") and git(ORIGIN, "status", "--porcelain") == origin_status and git(ORIGIN, "rev-parse", "HEAD") == origin_head)
        check("the branch in the real repo has the edits", "more text" in git(ORIGIN, "show", "user/1:README.md"))
        st = await get("userwork")
        check("the state says delivered", st["status"] == "delivered" and st["delivered_as"] == "user/1", str(st))
        check("the human is told in the chat", any("Delivered your branch as 'user/1'" in t for t in await chat_texts()))

        # ---------------------------------------------------------------- a run: branch of the feature branch, bots move on
        out = board("run", "start", "--feature", "feature/x")
        check("(a run starts)", "run started" in out, out)
        r = await op("save", path="src/a.txt", content="line one\nline TWO by human\nline three\n", base="feature/x")
        check("an edit based on the feature branch makes user/2 and a task U2", r["ok"] and r["branch"] == "user/2", str(r))
        task = await get("task.U2")
        check("the task record belongs to the human, not a bot", task and task["owner"] == "user" and task["assignee"] == "user" and task["status"] == "in_progress" and task["branch"] == "user/2", str(task))
        # a bot merges into the feature branch meanwhile: another file, and the same line
        write(os.path.join(general, "other.txt"), "from a bot\n")
        git(general, "add", "-A")
        git(general, "commit", "-qm", "Merge T1 (by homer)")
        st = await op("status")
        check("status shows the branch is 1 behind now", st["behind"] == 1 and st["ahead"] == 1 and st["target"] == "feature/x", str(st))
        r = await op("merge")
        check("merge is refused while behind, telling the human to update first", not r["ok"] and "behind" in r["error"], str(r))
        r = await op("update")
        check("update merges the feature branch in cleanly", r["ok"] and r["merged"] == 1 and not r["conflicts"], str(r))
        check("and the update is pushed", "from a bot" in git(general, "show", "user/2:other.txt"))
        write(os.path.join(general, "src", "a.txt"), "line one\nline two by bot\nline three\n")
        git(general, "add", "-A")
        git(general, "commit", "-qm", "Merge T2 (by lisa)")
        r = await op("update")
        check("a clash on the same line is reported as a conflict in that file", r["ok"] and r["conflicts"] == ["src/a.txt"], str(r))
        st = await op("status")
        check("status shows the update in progress", st["merging"] and st["conflicts"] == ["src/a.txt"], str(st))
        check("editing is refused until it is resolved", not (await op("save", path="README.md", content="x"))["ok"])
        files_ = (await op("conflicts"))["files"]
        check("the conflicting file comes with its conflict markers", files_ and "<<<<<<<" in files_[0]["text"] and "by human" in files_[0]["text"] and "by bot" in files_[0]["text"], str(files_))
        r = await op("resolve", path="src/a.txt", content=files_[0]["text"])
        check("resolving with the markers still in the text is refused", not r["ok"] and "markers" in r["error"], str(r))
        r = await op("finish")
        check("finishing before everything is resolved is refused", not r["ok"], str(r))
        r = await op("resolve", path="src/a.txt", content="line one\nline two by human and bot\nline three\n")
        check("a clean resolution is accepted", r["ok"] and r["remaining"] == [], str(r))
        r = await op("finish")
        st = await op("status")
        check("finishing commits the merge and the branch is up to date again", r["ok"] and not st["merging"] and st["behind"] == 0 and st["ahead"] >= 2, str(st))
        check("the resolution is on the branch in the General's clone", "human and bot" in git(general, "show", "user/2:src/a.txt"))

        # ---------------------------------------------------------------- merge into the feature branch; failure first
        await op("save", path="FAIL", content="make the tests fail\n")
        r = await op("merge")
        check("merge into the feature branch is requested", r["ok"] and r["mode"] == "feature", str(r))
        check("the task is now waiting to be merged", (await get("task.U2"))["status"] == "done")
        out = board("merge-user")
        check("a failing build/test gate stops the merge, rolled back", "BUILD/TEST FAILED" in out and "told the human" in out, out)
        check("the feature branch did not get the broken change", not git(general, "ls-tree", "feature/x", "FAIL"))
        st = await get("userwork")
        check("the human's branch is open for edits again, with the reason", st["status"] == "editing" and "tests failed" in st["message"], str(st))
        check("the human is told what failed", any("tests failed" in t and "user/2" in t for t in await chat_texts()))
        check("the task is back in progress", (await get("task.U2"))["status"] == "in_progress")
        await op("save", path="FAIL", content="")  # still exists: remove by writing then deleting through git below
        git(user, "rm", "-q", "-f", "FAIL")
        git(user, "commit", "-qm", "Remove FAIL")
        git(user, "push", "-q", "origin", "user/2:refs/heads/user/2")
        r = await op("merge")
        out = board("merge-user")
        check("after the fix the General merges it into the feature branch", r["ok"] and "merged U2" in out and "human and bot" in git(general, "show", "feature/x:src/a.txt"), out)
        check("the task and state say merged", (await get("task.U2"))["status"] == "merged" and (await get("userwork"))["status"] == "merged")
        check("the human is told", any("Merged your branch user/2 into feature/x" in t for t in await chat_texts()))
        st = await op("status")
        check("the next status shows no active branch", not st["active"], str(st))

        # ---------------------------------------------------------------- the next edit starts a fresh branch; discard
        r = await op("save", path="README.md", content="# demo\nthird\n", base="feature/x")
        check("the next edit starts user/3 from the new feature tip", r["ok"] and r["branch"] == "user/3" and "from a bot" in git(user, "show", "HEAD:other.txt"), str(r))
        r = await op("discard")
        check("discard removes the branch, the task and the state", r["ok"] and not git(general, "branch", "--list", "user/3") and not git(user, "branch", "--list", "user/3") and await get("userwork") is None and await get("task.U3") is None, str(r))
        check("the real repo's own work was never touched", git(ORIGIN, "status", "--porcelain") == origin_status and git(ORIGIN, "rev-parse", "HEAD") == origin_head)
        await nc.close()
    finally:
        srv.terminate()
        shutil.rmtree(TMP, ignore_errors=True)
        print(f"\n{sum(results)}/{len(results)} passed")
        sys.exit(0 if results and all(results) else 1)


asyncio.run(main())
