import { test } from "node:test";
import assert from "node:assert/strict";
import { markdownToHtml } from "../src/markdown.js";

const id = (h) => h;
test("lists render one li per item", () => {
  const h = markdownToHtml("- a\n- b\n- c", id);
  assert.equal((h.match(/<li>/g) || []).length, 3);
});
test("fenced and inline code", () => {
  const h = markdownToHtml("run `x`\n\n```\nls -la\n```", id);
  assert.match(h, /<pre><code>ls -la/);
  assert.match(h, /<code>x<\/code>/);
});
test("raw html is escaped and diagram token survives", () => {
  const h = markdownToHtml("<script>alert(1)</script> [[diagram:d1]]", id);
  assert.ok(!h.includes("<script>"));
  assert.ok(h.includes("[[diagram:d1]]"));
});
