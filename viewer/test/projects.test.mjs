import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function viewer(request) {
  const ids = ["projMsg", "projFormTitle", "projName", "projWork", "projRepo", "projBase", "projBuild", "projTest", "projContext", "projCancel"];
  const elements = Object.fromEntries(ids.map((id) => [id, { value: "", classList: { toggle() {} } }]));
  const writes = [];
  const activations = [];
  const ctx = {
    $: (id) => elements[id], projects: new Map(), activeProject: "existing", editingProject: null,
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
  await ctx.saveProject({ preventDefault() {} });
  assert.equal(calls[0][0], "ops.project.check");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].repo, "/repo");
  assert.equal(writes[0].kind, undefined);
});
