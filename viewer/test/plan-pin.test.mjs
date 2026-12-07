import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { canConfigure } from "../src/configure.js";
import { esc, stateAt, Store } from "../src/model.js";
import { taskStartTimes, taskStats } from "../src/stats.js";

// Exercise the actual plan renderer and board-event handler without booting the browser UI.
const source = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const section = (start, end) => {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `missing ${start}`);
  return source.slice(first, last);
};

function viewer() {
  const elements = { planBox: { querySelectorAll: () => [] }, planCount: {} };
  const store = new Store();
  const ctx = {
    $: (id) => elements[id], esc, canConfigure, store, taskStartTimes, taskStats, activity: [], openState: new Map(),
    reviewCount: () => 0, infoMap: () => new Map(), latestBoard: () => null,
    gateFailures: () => [], pendingDecision: () => null,
    projects: new Map(), activeProject: "test", planMode: "list",
    TASK_BADGE: { planned: "" }, TASK_LABEL: {},
    loaded: true, pos: 0, playing: false, animate: () => {},
  };
  runInNewContext(section("function diffChip(", "function refChip(") +
    section("function renderPlan(", "function renderDetail(") +
    section("function onEvent(", "function finishLoad("), ctx);
  ctx.refresh = () => ctx.renderPlan(stateAt(store.events, store.events.length).tasks);
  return { ctx, elements };
}

function taskEvent(task, rev) {
  return { id: `task.T1:${rev}`, type: "board", key: "task.T1", op: "PUT", rev, t: rev, value: JSON.stringify(task) };
}

test("plan cards display pinned bots for every unmerged status and escape their names", () => {
  const { ctx, elements } = viewer();
  for (const status of ["planned", "assigned", "in_progress", "blocked", "failed", "in_review", "changes_requested", "needs_rebase", "done"]) {
    const task = { id: "T1", owner: "developer", difficulty: "hard", status, pinned_bot: "homer" };
    ctx.renderPlan(new Map([["task.T1", task]]));
    assert.match(elements.planBox.innerHTML, /developer<\/span>.*hard<\/span>.*can start right away <span[^>]*>\[pinned bot Homer\]<\/span>/);
  }
  ctx.renderPlan(new Map([["task.T1", { owner: "developer", status: "planned", depends_on: ["T2"], pinned_bot: "<bot>" }]]));
  assert.match(elements.planBox.innerHTML, /after T2 <span[^>]*>\[pinned bot &lt;bot&gt;\]/);
  for (const task of [{ status: "planned" }, { status: "merged", pinned_bot: "homer" }]) {
    ctx.renderPlan(new Map([["task.T1", { id: "T1", owner: "developer", ...task }]]));
    assert.doesNotMatch(elements.planBox.innerHTML, /\[pinned bot/);
  }
});

test("a new task board event refreshes the card after a pin without a reload", () => {
  const { ctx, elements } = viewer();
  const task = { title: "Review", owner: "developer", difficulty: "hard", status: "planned" };
  ctx.onEvent(taskEvent(task, 1));
  assert.doesNotMatch(elements.planBox.innerHTML, /\[pinned bot/);
  ctx.onEvent(taskEvent({ ...task, pinned_bot: "homer" }, 2));
  assert.match(elements.planBox.innerHTML, /\[pinned bot Homer\]/);
  ctx.onEvent(taskEvent({ ...task, pinned_bot: "lisa" }, 3));
  assert.match(elements.planBox.innerHTML, /\[pinned bot Lisa\]/);
  assert.doesNotMatch(elements.planBox.innerHTML, /\[pinned bot Homer\]/);
});

test("plan cards show and preserve expandable task totals, including merged tasks", () => {
  const { ctx, elements } = viewer();
  ctx.activity.push(
    { agent: "homer", kind: "wake", ts: 1, signals: [{ kind: "task_assigned", task: "T1" }] },
    { agent: "homer", kind: "step", tokens: { input: 1200, output: 4, reasoning: 2, cache: { read: 20, write: 3 } }, cost: 0.125 },
  );
  for (const status of ["in_progress", "merged"]) {
    ctx.renderPlan(new Map([["task.T1", { id: "T1", status, assignee: "homer" }]]));
    assert.match(elements.planBox.innerHTML, /1,200 in \/ 4 out \/ 23 cache &middot; \$0\.1250/);
    assert.match(elements.planBox.innerHTML, /Cache read: 20 &middot; Cache write: 3 &middot; Reasoning: 2/);
  }
  elements.planBox.querySelectorAll = () => [{ dataset: { taskStats: "T1" }, open: true }];
  ctx.renderPlan(new Map([["task.T1", { id: "T1", status: "merged" }]]));
  assert.match(elements.planBox.innerHTML, /data-task-stats="T1" open/);
});
