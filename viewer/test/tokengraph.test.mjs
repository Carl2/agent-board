import { test } from "node:test";
import assert from "node:assert/strict";
import { botsOf, graphData } from "../src/tokengraphdata.js";

const p = (t, agent, task, input, output, cacheRead, cacheWrite, cost) => ({ t, agent, task, input, output, cacheRead, cacheWrite, reasoning: 0, cost });
const pts = [p(1000, "homer", "T1", 10, 5, 100, 20, 0.5), p(2000, "lisa", "T2", 0, 4, 0, 0, 0.25), p(3000, "homer", "T1", 1, 1, 1, 1, 0.25)];

test("columns, cumulative cost and totals", () => {
  const g = graphData(pts, new Map([["T1", 500]]));
  assert.deepEqual(g.cols.t, [1, 2, 3]);
  assert.deepEqual(g.cols.total, [135, 4, 4]);
  assert.deepEqual(g.cols.cost, [0.5, 0.75, 1]);
  assert.deepEqual(g.totals, { input: 11, output: 10, cache: 122, cost: 1 });
});

test("bot filter and log scale nulls zeros", () => {
  const g = graphData(pts, new Map(), { bot: "lisa", log: true });
  assert.deepEqual(g.cols.input, [null]);
  assert.deepEqual(g.cols.output, [4]);
  assert.deepEqual(botsOf(pts), ["homer", "lisa"]);
});

test("task markers use start time and last wake", () => {
  const g = graphData(pts, new Map([["T1", 500]]));
  assert.deepEqual(g.markers.filter((m) => m.label === "T1").map((m) => m.x), [0.5, 3]);
  assert.equal(g.perTask.find((t) => t.id === "T1").total, 139);
});
