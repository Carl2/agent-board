import { test } from "node:test";
import assert from "node:assert/strict";
import { ConfigPanel } from "../src/config.js";

// Small DOM fixture for exercising the panel without adding a browser dependency.
class Root {
  listeners = {};
  rows = [];
  ownerDocument = { activeElement: null };
  addEventListener(type, cb) { this.listeners[type] = cb; }
  querySelectorAll(selector) { return selector === ".loc-row" ? this.rows : []; }
  querySelector(selector) { return selector === "#locRows" && this.hasRows ? {} : null; }
  set innerHTML(html) {
    this.html = html;
    this.hasRows = html.includes('id="locRows"');
    this.ownerDocument.activeElement = null;
    const decode = (s) => s.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
    this.rows = [...html.matchAll(/<div class="loc-row[^>]*><input class="loc-key[^>]* value="([^"]*)"[^>]*><input class="loc-val[^>]* value="([^"]*)"/g)].map((match) => {
      const row = { querySelector: (selector) => selector === ".loc-key" ? row.key : row.val };
      const input = (key, value) => ({
        value: decode(value), selectionStart: 0, selectionEnd: 0, selectionDirection: "none",
        matches: (selector) => selector === ".loc-key, .loc-val" || selector === (key ? ".loc-key" : ".loc-val"),
        closest: () => row,
        focus: () => { this.ownerDocument.activeElement = key ? row.key : row.val; },
        setSelectionRange(start, end, direction) { this.selectionStart = start; this.selectionEnd = end; this.selectionDirection = direction; },
      });
      row.key = input(true, match[1]);
      row.val = input(false, match[2]);
      return row;
    });
  }
  fire(type, target) { this.listeners[type]({ target }); }
}

function fixture() {
  const root = new Root();
  const panel = new ConfigPanel({ root, busy: () => [], conn: () => null });
  panel.loc = { active: "one", locales: [{ name: "one", vars: { WORKDIR: "/old" } }, { name: "two", vars: { OTHER: "x" } }] };
  panel.locLoad("one");
  panel.sub = "locales";
  panel.render();
  return { root, panel };
}

test("heartbeat preserves the draft, focus and selection", () => {
  const { root, panel } = fixture();
  const input = root.rows[0].val;
  input.value = '/home/a & "b"';
  input.focus();
  input.setSelectionRange(3, 7, "backward");
  root.fire("input", input);
  panel.render();
  assert.equal(root.rows[0].val.value, '/home/a & "b"');
  assert.equal(root.ownerDocument.activeElement, root.rows[0].val);
  assert.deepEqual([root.rows[0].val.selectionStart, root.rows[0].val.selectionEnd, root.rows[0].val.selectionDirection], [3, 7, "backward"]);
  panel.sub = "system";
  panel.render();
  panel.sub = "locales";
  panel.render();
  assert.equal(root.rows[0].val.value, '/home/a & "b"');
});

test("composition is not interrupted by redraw", () => {
  const { root, panel } = fixture();
  const input = root.rows[0].val;
  root.fire("compositionstart", input);
  input.value = "composing";
  panel.render();
  assert.equal(root.rows[0].val, input);
  root.fire("compositionend", input);
  assert.equal(root.rows[0].val.value, "composing");
});

test("cancel and switching locales discard the draft", async () => {
  const { root, panel } = fixture();
  root.rows[0].val.value = "draft";
  root.fire("input", root.rows[0].val);
  await panel.locAction("cancel");
  assert.equal(root.rows[0].val.value, "/old");
  root.rows[0].val.value = "draft again";
  root.fire("input", root.rows[0].val);
  await panel.locAction("pick", "two");
  await panel.locAction("pick", "one");
  assert.equal(root.rows[0].val.value, "/old");
  assert.equal(panel.drafts.has("one"), false);
});

test("failed save retains draft; successful save clears it", async () => {
  const { root, panel } = fixture();
  root.rows[0].val.value = "/new";
  root.fire("input", root.rows[0].val);
  let success = false;
  panel.lcall = async (op, payload) => {
    if (op === "save") {
      assert.deepEqual(payload, { name: "one", vars: { WORKDIR: "/new" } });
      return success ? { ok: true } : { ok: false, error: "failure" };
    }
    return { ok: true, ...panel.loc };
  };
  await panel.locAction("save");
  assert.equal(root.rows[0].val.value, "/new");
  assert.equal(panel.drafts.has("one"), true);
  success = true;
  await panel.locAction("save");
  assert.equal(root.rows[0].val.value, "/new");
  assert.equal(panel.drafts.has("one"), false);
});
