import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const data = readFileSync(new URL("../src/data.js", import.meta.url), "utf8");

test("ctl uses core NATS publish, not JetStream", () => {
  const body = data.slice(data.indexOf("ctl: async"), data.indexOf("request: async"));
  assert.match(body, /nc\.publish\(`p\.\$\{current\(\)\}\.ctl\.\$\{action\}\.\$\{agent\}`/);
  assert.match(body, /nc\.flush\(\)/);
  assert.doesNotMatch(body, /js\.publish/);
});

test("a notice does not disable Send/Execute", () => {
  const line = main.split("\n").find((l) => l.includes("const ready = status.state"));
  assert.ok(line);
  assert.doesNotMatch(line, /notice/);
});

test("Stop all handles errors", () => {
  const i = main.indexOf('$("stopAll").addEventListener');
  assert.match(main.slice(i, i + 250), /\.catch\(/);
});
