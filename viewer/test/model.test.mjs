import { test } from "node:test";
import assert from "node:assert/strict";
import { activeAgentsOf, agentsOf, isAgentBoard } from "../src/model.js";
import { registryEvent } from "../src/data.js";

test("gate records never become agent cards", () => {
  assert.equal(isAgentBoard("gate.T1"), false);
  assert.equal(isAgentBoard("gatekeeper"), true);
  assert.deepEqual(agentsOf([
    { type: "board", key: "gate.T1" },
    { type: "board", key: "homer" },
    { type: "signal", from: "gate.T2", to: "general" },
  ], ["gate.T3"]), ["general", "homer"]);
});

test("live agent cards follow registry deletes, not historical events", () => {
  const registry = new Map();
  const apply = (entry, name) => entry ? registry.set(name, entry) : registry.delete(name);
  registryEvent(apply, { key: "agent.homer", operation: "PUT", string: () => '{"name":"homer"}' });
  registryEvent(apply, { key: "agent.lars", operation: "PUT", string: () => '{"name":"lars"}' });
  registryEvent(apply, { key: "agent.homer", operation: "DEL" });
  registryEvent(apply, { key: "other", operation: "PUT", string: () => '{}' });
  const events = [{ type: "signal", from: "homer", to: "user" }];
  assert.deepEqual(activeAgentsOf(events, [...registry.keys()]), ["user", "lars"]);
  assert.deepEqual(agentsOf(events), ["user", "homer"]); // history is retained
});

import { taskEditable, taskPrompt } from "../src/model.js";

test("task prompt mirrors the runner's wake message", () => {
  const p = taskPrompt({ id: "T3", title: "Do it", status: "planned" }, { comment: "x", kind: "changes_requested", round: 1, from: "general" });
  assert.equal(p, "## Your task: T3 - Do it\n\nStart with `board read task.T3` and `board read feedback.T3`, then work, commit, and run `board done T3`.");
  const r = taskPrompt({ id: "T3", title: "Do it", status: "changes_requested" }, { comment: "fix", kind: "changes_requested", round: 1, from: "general" });
  assert.ok(r.endsWith("## Latest instructions (changes_requested, round 1, from general)\nfix"));
});

test("only planned and rework tasks are editable", () => {
  assert.equal(taskEditable({ status: "planned" }), true);
  assert.equal(taskEditable({}), true);
  assert.equal(taskEditable({ status: "changes_requested" }), true);
  for (const s of ["in_progress", "in_review", "done", "merged", "needs_rebase"]) assert.equal(taskEditable({ status: s }), false);
});
