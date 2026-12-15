"""Kill switch: Idle -> Busy -> Stopped, ignored wakes while stopped, resume."""
import asyncio
import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import runner  # noqa: E402
from nats.js.errors import KeyNotFoundError  # noqa: E402


class KV:
    def __init__(self):
        self.data = {}

    async def get(self, key):
        if key not in self.data:
            raise KeyNotFoundError()
        return SimpleNamespace(value=self.data[key])

    async def put(self, key, value):
        self.data[key] = value


class JS:
    def __init__(self):
        self.kv = KV()
        self.published = []

    async def key_value(self, name):
        return self.kv

    async def publish(self, subject, data):
        self.published.append((subject, json.loads(data)))


class Proc:
    def __init__(self):
        self.returncode = None
        self.killed = False

    def kill(self):
        self.killed = True
        self.returncode = -9


def task(status="in_progress", assignee="lisa"):
    return json.dumps({"assignee": assignee, "status": status}).encode()


def run(coro):
    return asyncio.run(coro)


class StopTests(unittest.TestCase):
    def setUp(self):
        self.js = JS()
        self.state = runner.new_state()
        self.seen = []
        self.state["register"] = self._reg
        runner.RUNNING.clear()

    async def _reg(self, st):
        self.seen.append(st)

    def busy(self):
        self.state["status"] = "working"
        self.state["task"] = "T1"
        self.js.kv.data["task.T1"] = task()

    def test_idle_to_busy_to_stopped(self):
        self.assertEqual(self.state["status"], "idle")
        self.busy()
        proc = Proc()
        runner.RUNNING["lisa"] = proc
        run(runner.apply_stop(self.js, "ns", "lisa", self.state))
        self.assertTrue(proc.killed)
        self.assertTrue(self.state["stopped"])
        self.assertEqual(self.state["status"], "stopped")
        self.assertEqual(json.loads(self.js.kv.data["task.T1"])["status"], "blocked")
        self.assertTrue(json.loads(self.js.kv.data["agent.lisa.state"])["stopped"])
        self.assertEqual(self.seen[-1], "stopped")

    def test_stop_idle_agent_touches_no_task(self):
        self.js.kv.data["task.T1"] = task()
        self.state["task"] = "T1"
        run(runner.apply_stop(self.js, "ns", "lisa", self.state))
        self.assertTrue(self.state["stopped"])
        self.assertEqual(json.loads(self.js.kv.data["task.T1"])["status"], "in_progress")

    def test_other_agents_task_not_blocked(self):
        self.busy()
        self.js.kv.data["task.T1"] = task(assignee="bob")
        run(runner.apply_stop(self.js, "ns", "lisa", self.state))
        self.assertEqual(json.loads(self.js.kv.data["task.T1"])["status"], "in_progress")

    def test_wakes_ignored_while_stopped(self):
        self.state["stopped"] = True
        self.assertTrue(runner.defer_while_stopped(self.state, [{"kind": "task_done"}, {"kind": "task_assigned"}]))
        self.assertFalse(runner.defer_while_stopped(self.state, [{"kind": "task_done"}, {"kind": "user_message"}]))
        self.state["stopped"] = False
        self.assertFalse(runner.defer_while_stopped(self.state, [{"kind": "task_done"}]))

    def test_resume_clears_flag_and_unblocks(self):
        self.busy()
        run(runner.apply_stop(self.js, "ns", "lisa", self.state))
        run(runner.apply_resume(self.js, "ns", "lisa", self.state))
        self.assertFalse(self.state["stopped"])
        self.assertTrue(self.state["stopped_note"])
        self.assertEqual(self.state["status"], "idle")
        self.assertEqual(json.loads(self.js.kv.data["task.T1"])["status"], "in_progress")
        self.assertFalse(json.loads(self.js.kv.data["agent.lisa.state"])["stopped"])

    def test_resume_signal_is_user_message(self):
        run(runner.resume_signal(self.js, "ns", "lisa", "T1"))
        subject, sig = self.js.published[0]
        self.assertEqual(subject, "p.ns.board.lisa.inbox")
        self.assertEqual((sig["kind"], sig["from"], sig["task"]), ("user_message", "user", "T1"))

    def test_wake_message_has_stop_note(self):
        sigs = [{"kind": "user_message"}]
        self.assertIn("stopped you", runner.build_wake_message("lisa", sigs, stopped=True))
        self.assertNotIn("stopped you", runner.build_wake_message("lisa", sigs))


if __name__ == "__main__":
    unittest.main()
