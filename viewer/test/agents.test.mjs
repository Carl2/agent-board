import { test } from "node:test";
import assert from "node:assert/strict";
import { AgentsPanel, formatCost, modelField } from "../src/agents.js";

const data = { active: "a", configs: [{ name: "a", bots: [{ name: "g", role: "general", model: "p/m", enabled: true }, { name: "b", role: "developer", model: "p/m", tier: "easy", enabled: true }] }] };
const models = [{ id: "p/m", cost: [{ input: 1, output: 2 }] }];

function make(reply = { ok: true, restart_needed: true }) {
  const calls = [];
  const p = new AgentsPanel(async (op, pl) => (calls.push([op, pl]), reply));
  return { p, calls };
}

test("model dropdown shows cost, falls back to text", () => {
  assert.match(modelField(models, "p/m", "model"), /<select[\s\S]*\$1 in \/ \$2 out/);
  assert.match(modelField([], "x", "model"), /<input/);
  assert.equal(formatCost(null), "cost n/a");
});

test("edit_bot sends rename and restart notice", async () => {
  const { p, calls } = make();
  await p.editBot("a", "b", { bot: "c", model: "p/m", tier: "hard", enabled: true });
  assert.deepEqual(calls[0], ["edit_bot", { name: "a", bot: "b", model: "p/m", tier: "hard", enabled: true, new_name: "c" }]);
  assert.match(p.html(data, []), /agRestartNeeded/);
});

test("other ops payloads", async () => {
  const { p, calls } = make();
  await p.addBot("a", { bot: "x", model: "m", tier: "easy", enabled: true });
  await p.removeBot("a", "b");
  await p.deleteConfig("z");
  await p.createConfig({ name: "n", generalModel: "m" });
  await p.editGeneral("a", { bot: "g", model: "m" });
  assert.deepEqual(calls.map((c) => c[0]), ["add_bot", "remove_bot", "delete_config", "create_config", "edit_general"]);
  assert.equal(calls[3][1].general.name, "general");
});

test("errors are shown and busy disables", async () => {
  const { p } = make({ ok: false, error: "bot1 is working right now." });
  await p.removeBot("a", "b");
  assert.equal(p.restartNeeded, false);
  const h = p.html(data, ["bot1"]);
  assert.match(h, /bot1 is working right now/);
  assert.match(h, /data-ag="remove"[^>]*disabled/);
});
