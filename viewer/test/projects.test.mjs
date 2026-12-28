import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function viewer(request) {
  const ids = ["projMsg", "projFormTitle", "projName", "projWork", "projRepo", "projBase", "projSetup", "projBuild", "projTest", "projContext", "projCancel", "setupChat", "setupChatLog", "setupChatInput", "setupChatSend", "setupChatStatus"];
  const elements = Object.fromEntries(ids.map((id) => [id, {
    value: "", classList: { toggle(name, hidden) { this[name] = hidden; } },
    children: [], replaceChildren() { this.children = []; }, append(child) { this.children.push(child); },
  }]));
  const writes = [];
  const activations = [];
  const ctx = {
    $: (id) => elements[id], projects: new Map(), activeProject: "existing",
    document: { createElement: () => ({}) },
    conn: { request, saveProject: async (rec) => writes.push(rec) },
    activateProject: async (name) => activations.push(name),
  };
  runInNewContext(source.slice(source.indexOf("function projMsg("), source.indexOf("const FEATURE_RE")), ctx);
  ctx.fillProjectForm(null);
  return { ctx, elements, writes, activations };
}

test("work checkbox allows an empty repo and restores its state when editing", async () => {
  const calls = [];
  const { ctx, elements } = viewer(async (...args) => { calls.push(args); return { ok: true }; });
  assert.match(html, /id="projWork" type="checkbox"/);
  assert.match(source, /\$\("projWork"\)\.addEventListener\("change", updateProjectRepoRequirement\)/);
  assert.equal(elements.projRepo.required, true);
  elements.projWork.checked = true;
  ctx.updateProjectRepoRequirement();
  assert.equal(elements.projRepo.required, false);
  elements.projName.value = "matrix";
  await ctx.saveProject({ preventDefault() {} });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "ops.project.save");
  assert.equal(calls[0][1].kind, "work");
  assert.equal(calls[0][1].repo, "");
  assert.equal(elements.projWork.checked, false);
  assert.equal(elements.projRepo.required, true);
  ctx.fillProjectForm({ name: "matrix", kind: "work", repo: "/work/matrix" });
  assert.equal(elements.projWork.checked, true);
  assert.equal(elements.projRepo.required, false);
  assert.equal(elements.projRepo.value, "/work/matrix");
  ctx.fillProjectForm({ name: "legacy", repo: "/repo" });
  assert.equal(elements.projWork.checked, false);
  assert.equal(elements.projRepo.required, true);
});

test("work save failure does not save or activate and leaves the form intact", async () => {
  for (const request of [async () => ({ ok: false, error: "init failed" }), async () => { throw new Error("offline"); }]) {
    const { ctx, elements, writes, activations } = viewer(request);
    ctx.activeProject = null;
    elements.projName.value = "matrix";
    elements.projWork.checked = true;
    await ctx.saveProject({ preventDefault() {} });
    assert.match(elements.projMsg.textContent, /init failed|runner did not answer/);
    assert.equal(elements.projName.value, "matrix");
    assert.equal(writes.length, 0);
    assert.equal(activations.length, 0);
  }
});

test("normal projects retain the existing check and save path", async () => {
  const calls = [];
  const { ctx, elements, writes } = viewer(async (...args) => { calls.push(args); return { ok: true, warnings: [] }; });
  elements.projName.value = "code";
  elements.projRepo.value = "/repo";
  elements.projSetup.value = "  npm install  ";
  await ctx.saveProject({ preventDefault() {} });
  assert.equal(calls[0][0], "ops.project.check");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].repo, "/repo");
  assert.equal(writes[0].setup_cmd, "npm install");
  assert.equal(writes[0].kind, undefined);
});

test("setup chat sends history and form commands, then fills suggestions", async () => {
  const calls = [];
  const { ctx, elements } = viewer(async (...args) => {
    calls.push(args);
    return { ok: true, reply: "Try these commands.", commands: { setup_cmd: "npm ci", build_cmd: "npm run build" } };
  });
  assert.match(html, /id="projSetup"/);
  assert.match(html, /id="setupChatSend"/);
  ctx.fillProjectForm({ name: "code", repo: "/code", setup_cmd: "old setup", build_cmd: "old build", test_cmd: "old test" });
  assert.equal(elements.projSetup.value, "old setup");
  elements.setupChatInput.value = "Help me";
  await ctx.sendSetupChat();
  assert.equal(calls[0][0], "ops.project.setup_chat");
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0][1])), {
    project: "code", repo: "/code", message: "Help me", history: [],
    current: { setup_cmd: "old setup", build_cmd: "old build", test_cmd: "old test" },
  });
  assert.equal(calls[0][2], 600000);
  assert.equal(elements.projSetup.value, "npm ci");
  assert.equal(elements.projBuild.value, "npm run build");
  assert.equal(elements.projTest.value, "old test");
  assert.equal(elements.setupChatLog.children[1].textContent, "General: Try these commands.");
  elements.setupChatInput.value = "Why?";
  await ctx.sendSetupChat();
  assert.deepEqual(JSON.parse(JSON.stringify(calls[1][1].history)), [
    { role: "user", content: "Help me" }, { role: "assistant", content: "Try these commands." },
  ]);
});

test("setup chat is beside the form and visible in all modes", () => {
  assert.match(html, /class="grid grid-cols-1 items-start gap-4 md:grid-cols-2"\s*>\s*<form id="projForm"[\s\S]*?<\/form>\s*<section id="setupChat" class="(?![^\"]*\bhidden\b)/);
  assert.match(html, /You can also ask about other projects\./);
  const { ctx } = viewer(async () => ({ ok: true }));
  ctx.fillProjectForm({ name: "code" });
  ctx.fillProjectForm(null);
  assert.doesNotMatch(source, /\$\("setupChat"\)\.classList\.toggle\("hidden"/);
});

test("setup chat sends unsaved names and repo paths or URLs", async () => {
  const calls = [];
  const { ctx, elements } = viewer(async (...args) => {
    calls.push(args);
    return { ok: true, reply: "Try this.", commands: { test_cmd: "npm test" } };
  });
  // An import can start before the user has chosen a name.
  elements.projRepo.value = "  https://example.com/code.git  ";
  elements.setupChatInput.value = "Help with this repo";
  await ctx.sendSetupChat();
  assert.equal(calls[0][1].project, "");
  assert.equal(calls[0][1].repo, "https://example.com/code.git");
  assert.equal(elements.projTest.value, "npm test");

  // A new work project can be discussed before it has a repo path.
  ctx.fillProjectForm(null);
  elements.projName.value = "  new-project  ";
  elements.projWork.checked = true;
  elements.setupChatInput.value = "Help with a new project";
  await ctx.sendSetupChat();
  assert.equal(calls[1][1].project, "new-project");
  assert.equal(calls[1][1].repo, "");
  assert.deepEqual(JSON.parse(JSON.stringify(calls[1][1].history)), []);
});

test("setup chat keeps failed messages and ignores stale responses", async () => {
  let resolve;
  const { ctx, elements } = viewer(() => new Promise((r) => { resolve = r; }));
  ctx.fillProjectForm({ name: "one" });
  elements.setupChatInput.value = "Help";
  let pending = ctx.sendSetupChat();
  assert.equal(elements.setupChatSend.disabled, true);
  resolve({ ok: false, error: "No runner" });
  await pending;
  assert.match(elements.setupChatStatus.textContent, /No runner/);
  assert.equal(elements.setupChatInput.value, "Help");
  assert.equal(elements.setupChatSend.disabled, false);
  pending = ctx.sendSetupChat();
  ctx.fillProjectForm({ name: "two", setup_cmd: "keep" });
  resolve({ ok: true, reply: "wrong project", commands: { setup_cmd: "wrong" } });
  await pending;
  assert.equal(elements.projSetup.value, "keep");
  assert.equal(elements.setupChatLog.children.length, 0);
});

test("setup chat does not overwrite commands edited while waiting", async () => {
  let resolve;
  const { ctx, elements } = viewer(() => new Promise((r) => { resolve = r; }));
  ctx.fillProjectForm({ name: "code", setup_cmd: "old" });
  elements.setupChatInput.value = "Help";
  const pending = ctx.sendSetupChat();
  elements.projSetup.value = "my edit";
  resolve({ ok: true, reply: "Try this", commands: { setup_cmd: "suggested", test_cmd: "npm test" } });
  await pending;
  assert.equal(elements.projSetup.value, "my edit");
  assert.equal(elements.projTest.value, "npm test");
});
