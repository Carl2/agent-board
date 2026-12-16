import test from "node:test";
import assert from "node:assert/strict";
import { plotsFromEvents, exportFilename, exportRequest, exportMessage } from "../src/plots.js";

const ev = (key, rec) => ({ type: "board", op: "PUT", key, value: JSON.stringify(rec) });

test("plotsFromEvents keeps the latest record and its history", () => {
  const m = plotsFromEvents([
    ev("plot.a", { id: "a", rev: 1, source: "x", by: "bot", ts: 1 }),
    ev("plot.a", { id: "a", rev: 2, source: "y", by: "user", ts: 2, revs: [{ rev: 1, source: "x", by: "bot", ts: 1 }, { rev: 2, source: "y", by: "user", ts: 2 }] }),
    ev("diagram.d", { id: "d", rev: 1 }),
    { type: "board", op: "PUT", key: "plot.bad", value: "{" },
  ]);
  assert.deepEqual([...m.keys()], ["a"]);
  assert.equal(m.get("a").latest.rev, 2);
  assert.equal(m.get("a").revs.length, 2);
});

test("exportFilename", () => {
  assert.equal(exportFilename("my plot", 3, "source"), "my_plot-r3.py");
  assert.equal(exportFilename("p", 1, "image"), "p-r1.svg");
});

test("exportRequest and message", () => {
  assert.deepEqual(exportRequest("p", 2, "src", "<svg/>", "source"), { id: "p", rev: 2, source: "src", svg: "", choice: "source" });
  assert.equal(exportRequest("p", 2, "src", "<svg/>", "both").svg, "<svg/>");
  assert.throws(() => exportRequest("p", 1, "s", "v", "nope"));
  assert.match(exportMessage({ ok: true, paths: ["docs/plots/p/plot.py"] }), /docs\/plots\/p\/plot.py/);
  assert.match(exportMessage({ ok: false, error: "bad" }), /bad/);
  assert.match(exportMessage({ ok: false, error: { message: "worse" } }), /worse/);
});
