import { test } from "node:test";
import assert from "node:assert/strict";
import { groupByFeature, onDisk, dailySeries, cumulative, stackTops, tableRows } from "../src/allfeatures.js";

const D = 86400000;
const wake = (agent, ts) => ({ agent, kind: "wake", ts, signals: [] });
const step = (agent, ts, cost, input = 10) => ({ agent, kind: "step", ts, cost, tokens: { input, output: 1, cache: { read: 0, write: 0 } } });
const data = new Map([
  ["a", [wake("lisa", 0), step("lisa", 1, 1), wake("general", D + 5), step("general", D + 6, 2)]],
  ["b", [wake("user", D + 10), step("user", D + 11, 1)]],
  ["old", [wake("homer", 0), { agent: "homer", kind: "step", ts: 1, tokens: { input: 5 } }]],
]);

test("group by feature includes all agents, na when no cost field", () => {
  const g = groupByFeature(data);
  assert.deepEqual(g.map((x) => x.feature), ["a", "b", "old"]);
  assert.equal(g[0].points.length, 2);
  assert.deepEqual(g.map((x) => x.na), [false, false, true]);
});

test("daily stacking and cumulative", () => {
  const s = dailySeries(groupByFeature(data));
  assert.deepEqual(s.days, [0, 86400]);
  assert.deepEqual(s.values, { a: [1, 2], b: [0, 1], old: [0, 0] });
  assert.deepEqual(s.cumulative, [1, 4]);
  assert.deepEqual(stackTops(s), [[1, 2], [1, 3], [1, 3]]);
  assert.deepEqual(cumulative([1, 2, 3]), [1, 3, 6]);
  assert.deepEqual(dailySeries([]).days, []);
});

test("table rows: share sums to 100, n/a shows 0", () => {
  const rows = tableRows(groupByFeature(data));
  assert.equal(rows[0].feature, "a");
  assert.equal(rows[0].cost, 3);
  assert.equal(rows.find((r) => r.feature === "old").cost, 0);
  assert.equal(rows.find((r) => r.feature === "old").na, true);
  assert.equal(rows.find((r) => r.feature === "old").tokens, 5);
  assert.equal(Math.round(rows.reduce((s, r) => s + r.sharePct, 0) * 10), 1000);
  const thirds = tableRows(["x", "y", "z"].map((f) => ({ feature: f, na: false, points: [{ t: 0, input: 1, output: 0, cacheRead: 0, cacheWrite: 0, cost: 1 }] })));
  assert.equal(Math.round(thirds.reduce((s, r) => s + r.sharePct, 0) * 10), 1000);
});

test("on-disk filter", () => {
  assert.deepEqual(onDisk(groupByFeature(data), ["b", "zzz"]).map((g) => g.feature), ["b"]);
});
