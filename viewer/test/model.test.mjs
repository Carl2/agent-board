import { test } from "node:test";
import assert from "node:assert/strict";
import { agentsOf, isAgentBoard } from "../src/model.js";

test("gate records never become agent cards", () => {
  assert.equal(isAgentBoard("gate.T1"), false);
  assert.equal(isAgentBoard("gatekeeper"), true);
  assert.deepEqual(agentsOf([
    { type: "board", key: "gate.T1" },
    { type: "board", key: "homer" },
    { type: "signal", from: "gate.T2", to: "general" },
  ], ["gate.T3"]), ["general", "homer"]);
});
