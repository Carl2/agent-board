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

// Model the elements whose identity must survive a redraw; setting innerHTML
// creates new controls, just as it does in the browser.
class EditorRoot extends Root {
  constructor() {
    super();
    this.ownerDocument.createElement = () => ({});
  }
  contains(element) { return element === this.select; }
  querySelector(selector) {
    if (selector === "#agMsg" && this.html?.includes('id="agMsg"')) return {};
    if (selector === 'form[data-ag="create"]') return { insertAdjacentElement: () => {} };
    return super.querySelector(selector);
  }
  querySelectorAll(selector) {
    if (selector === "button[data-ag], form[data-ag] button") return this.buttons ?? [];
    return super.querySelectorAll(selector);
  }
  set innerHTML(html) {
    super.innerHTML = html;
    if (!html.includes('data-ag="create"')) return;
    const form = { dataset: { ag: "save" } };
    this.select = {
      value: "p/one",
      matches: (selector) => selector === "input, select, textarea",
      closest: (selector) => selector === "form[data-ag]" ? form : null,
      focus: () => { this.ownerDocument.activeElement = this.select; },
    };
    this.buttons = [
      { dataset: {}, closest: () => form },
      { dataset: { ag: "cancel" }, closest: () => form },
      { dataset: { ag: "delete", config: "a" }, closest: () => null },
    ];
  }
}

function editorFixture(bot = "general") {
  const root = new EditorRoot();
  let busy = [];
  const panel = new ConfigPanel({ root, busy: () => busy, conn: () => null });
  panel.data = { active: "a", configs: [{ name: "a", bots: [
    { name: "general", role: "general", model: "p/one", enabled: true },
    { name: "bot", role: "developer", model: "p/one", tier: "easy", enabled: true },
  ] }] };
  panel.agents.models = [{ id: "p/one" }, { id: "p/two" }];
  panel.agents.editing = { config: "a", bot };
  panel.sub = "editor";
  panel.render();
  return { root, panel, setBusy: (value) => { busy = value; } };
}

for (const bot of ["general", "bot"]) {
  test(`heartbeat preserves ${bot} model select while focused and after a change`, () => {
    const { root, panel, setBusy } = editorFixture(bot);
    const select = root.select;
    select.focus();
    panel.render({ preserveEditor: true });
    assert.equal(root.select, select); // an open select is not replaced
    assert.equal(root.ownerDocument.activeElement, select);
    select.value = "p/two";
    root.fire("change", select);
    root.ownerDocument.activeElement = null;
    setBusy(["worker"]);
    panel.render({ preserveEditor: true });
    assert.equal(root.select, select);
    assert.equal(root.select.value, "p/two");
    assert.equal(root.buttons[0].disabled, true); // save is disabled while busy
    assert.equal(root.buttons[1].disabled, undefined); // cancel remains available
    setBusy([]);
    panel.render({ preserveEditor: true });
    assert.equal(root.buttons[0].disabled, false);
    assert.equal(root.buttons[2].disabled, true); // active config remains undeletable
    panel.render(); // an explicit cancel/save redraw discards the draft
    assert.notEqual(root.select, select);
  });
}

test("focused unchanged form redraws after it loses focus on the next heartbeat", () => {
  const { root, panel } = editorFixture();
  const select = root.select;
  select.focus();
  panel.render({ preserveEditor: true });
  assert.equal(root.select, select);
  root.ownerDocument.activeElement = null;
  panel.render({ preserveEditor: true });
  assert.notEqual(root.select, select);
});

test("background show retains dirty agent form", async () => {
  const { root, panel } = editorFixture();
  const select = root.select;
  select.value = "p/two";
  root.fire("input", select);
  panel.call = async () => ({ ok: true, ...panel.data });
  panel.lcall = async () => ({ ok: true, active: "one", locales: [{ name: "one", vars: {} }] });
  await panel.show();
  assert.equal(root.select, select);
  assert.equal(select.value, "p/two");
});

test("text and checkbox edits in add and create forms survive heartbeats", () => {
  for (const action of ["addbot", "create"]) {
    const { root, panel } = editorFixture();
    for (const event of ["input", "change"]) {
      const field = {
        matches: (selector) => selector === "input, select, textarea",
        closest: (selector) => selector === "form[data-ag]" ? { dataset: { ag: action } } : null,
      };
      root.fire(event, field);
      const select = root.select;
      panel.render({ preserveEditor: true });
      assert.equal(root.select, select);
    }
  }
});

test("cancel and successful save release the editor for redraw", async () => {
  const { root, panel } = editorFixture();
  panel.show = async () => {};
  let select = root.select;
  root.fire("change", select);
  const cancel = { dataset: { ag: "cancel" }, closest: (selector) => selector === "button[data-ag]" ? cancel : null };
  root.fire("click", cancel);
  assert.notEqual(root.select, select);
  assert.equal(panel.agents.editing, null);
  panel.agents.editing = { config: "a", bot: "general" };
  panel.render();
  select = root.select;
  root.fire("change", select);
  panel.call = async () => ({ ok: true, restart_needed: true });
  await panel.agents.editGeneral("a", { bot: "general", model: "p/two" });
  assert.notEqual(root.select, select);
  assert.equal(panel.editorDirty, false);
});

test("failed save retains the form and displays the error", async () => {
  const { root, panel } = editorFixture();
  const select = root.select;
  select.value = "p/two";
  root.fire("change", select);
  const message = {};
  root.ownerDocument.createElement = () => message;
  root.querySelector = (selector) => selector === 'form[data-ag="create"]' ? { insertAdjacentElement: () => {} } : null;
  panel.call = async (op) => op === "list" ? { ok: true, ...panel.data } : { ok: false, error: "Save failed" };
  panel.lcall = async () => ({ ok: true, active: "one", locales: [{ name: "one", vars: {} }] });
  await panel.agents.editGeneral("a", { bot: "general", model: "p/two" });
  // AgentsPanel starts its refresh without awaiting it.
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(root.select, select);
  assert.equal(select.value, "p/two");
  assert.equal(message.textContent, "Save failed");
});
