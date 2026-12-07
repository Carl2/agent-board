import { test } from "node:test";
import assert from "node:assert/strict";
import { botRows, canConfigure, pinBot, tierWarning } from "../src/configure.js";

const bots = [
  { name: "lisa", model: "m1", tier: "hard", state: "free" },
  { name: "bart", model: "m<2>", tier: "easy", state: "offline" },
];

test("button only for unmerged developer tasks", () => {
  for (const s of ["planned", "running", "blocked", "failed", "in_review"]) assert.ok(canConfigure({ owner: "developer", status: s }));
  assert.ok(!canConfigure({ owner: "developer", status: "merged" }));
  assert.ok(!canConfigure({ owner: "human", status: "planned" }));
});

test("rows show model, state, current and pinned", () => {
  const html = botRows({ assignee: "lisa", pinned_bot: "bart" }, bots);
  assert.match(html, /data-bot="lisa"/);
  assert.match(html, /lisa \(current\)/);
  assert.match(html, /bart \(pinned\)/);
  assert.match(html, /m&lt;2&gt;/);
  assert.match(html, /offline/);
});

test("tier warning", () => {
  assert.match(tierWarning({ id: "T1", difficulty: "hard" }, bots[1]), /may struggle/);
  assert.equal(tierWarning({ id: "T1", difficulty: "easy" }, bots[1]), "");
});

test("pinBot calls the API and reports result", async () => {
  const calls = [];
  const conn = { request: async (s, p) => (calls.push([s, p]), { ok: true, message: "pinned" }) };
  const r = await pinBot(conn, "proj", { id: "T1", difficulty: "hard" }, bots, "bart");
  assert.deepEqual(calls[0], ["ops.user.pin", { project: "proj", task: "T1", bot: "bart" }]);
  assert.ok(r.ok && r.warning);
  const bad = await pinBot({ request: async () => ({ ok: false, error: "busy" }) }, "p", { id: "T1" }, bots, "lisa");
  assert.deepEqual([bad.ok, bad.text], [false, "busy"]);
  const down = await pinBot({ request: async () => { throw new Error("timeout"); } }, "p", { id: "T1" }, bots, "lisa");
  assert.match(down.text, /timeout/);
});
