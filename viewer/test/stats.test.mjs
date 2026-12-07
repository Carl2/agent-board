import { test } from "node:test";
import assert from "node:assert/strict";
import { taskStartTimes, taskStats, wakeSeries } from "../src/stats.js";

const wake = (ts, task, kind = "task_assigned") => ({ kind: "wake", ts, signals: [{ kind, task }] });
const step = (input, output, read, write, reasoning, cost) => ({ kind: "step", tokens: { input, output, cache: { read, write }, reasoning }, cost });

test("sums each task's wakes, including rework, reassignment, and a running wake", () => {
  const activity = new Map([
    ["homer", [wake(100, "T1"), step(100, 10, 40, 5, 2, 0.1), step(50, 5, 30, 2, 3, 0.02), { kind: "end" },
      wake(200, "T2"), step(8, 1, 0, 0, 0, 0), { kind: "end" }, wake(300, "T1", "changes_requested"), step(7, 2, 1, 3, 1, 0.01)]],
    ["lisa", [wake(400, "T1"), step(1, 1, 2, 0, 0, 0.03), { kind: "end" }]],
  ]);
  const stats = taskStats([{ id: "T1", assignee: "lisa" }, { id: "T2" }, { id: "T3" }], activity);
  assert.deepEqual({ ...stats.T1, series: undefined }, { input: 158, output: 18, cacheRead: 73, cacheWrite: 10, reasoning: 6, cost: 0.16, series: undefined });
  assert.deepEqual(stats.T1.series.map((p) => [p.t, p.agent]), [[100, "homer"], [300, "homer"], [400, "lisa"]]);
  assert.equal(stats.T2.input, 8);
  assert.equal(stats.T3.input, 0);
  assert.deepEqual(stats.T3.series, []);
});

test("ignores unrelated wakes, orphan steps and previous tasks; tolerates missing values", () => {
  const activity = { homer: [step(999, 0, 0, 0, 0, 0), wake(1, "T1"), step(9, 0, 0, 0, 0, 0), { kind: "end" },
    wake(10, "T1", "user_message"), step(500, 0, 0, 0, 0, 0), { kind: "end" },
    wake(11, "T1", "rebase_needed"), { kind: "step", tokens: { input: 2, cache: { read: 4 } }, cost: null },
    { kind: "step", tokens: null }, { kind: "end" }, step(100, 0, 0, 0, 0, 0)] };
  const points = wakeSeries(activity);
  assert.deepEqual(points.map((p) => [p.t, p.task]), [[1, "T1"], [10, null], [11, "T1"]]);
  const stats = taskStats([{ id: "T1" }], activity, new Map([["T1", 10]])).T1;
  assert.equal(stats.input, 2);
  assert.equal(stats.cacheRead, 4);
  assert.equal(stats.cost, 0);
  assert.equal(stats.series.length, 1);
});

test("task start survives updates and resets only on deletion", () => {
  const event = (t, op) => ({ type: "board", key: "task.T1", t, op });
  const starts = taskStartTimes([event(1, "PUT"), event(2, "PUT"), event(3, "DEL"), event(10, "PUT"), event(20, "PUT")]);
  assert.equal(starts.get("T1"), 10);
  const stats = taskStats([{ id: "T1" }], { homer: [wake(2, "T1"), step(100, 0, 0, 0, 0, 0), wake(11, "T1"), step(3, 0, 0, 0, 0, 0)] }, starts);
  assert.equal(stats.T1.input, 3);
});
