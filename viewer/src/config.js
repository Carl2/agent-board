// Sprocket menu: "Agent configuration" (pick the agents file) and "System" (restart the runner).
import { esc } from "./model.js";
import { AgentsPanel } from "./agents.js";

export class ConfigPanel {
  sub = "agents";
  data = null;
  msg = "";
  drafts = new Map();
  rows = [];
  editorDirty = false;

  constructor(deps) {
    this.d = deps; // request(subject, payload, timeoutMs) or null, root element
    this.root = deps.root;
    this.agents = new AgentsPanel((op, p) => this.call(op, p), async (result) => {
      if (result?.ok) this.render();
      await this.show();
    });
    this.root.addEventListener("submit", (ev) => {
      const f = ev.target.closest?.("[data-ag]");
      if (!f) return;
      ev.preventDefault();
      this.agents.handle(f, f);
    });
    this.root.addEventListener("input", (ev) => {
      if (ev.target.matches(".loc-key, .loc-val")) this.readRows();
      if (ev.target.id === "toolsDiffCmd") { this.toolsCmd = ev.target.value; this.toolsDirty = true; }
      if (ev.target.id === "toolsEditCmd") { this.editCmd = ev.target.value; this.toolsDirty = true; }
      this.markEditorDirty(ev.target);
    });
    this.root.addEventListener("change", (ev) => this.markEditorDirty(ev.target));
    this.root.addEventListener("click", (ev) => {
      if (ev.target.closest?.("[data-tools-save]")) this.saveTools();
    });
    this.root.addEventListener("compositionstart", (ev) => {
      if (ev.target.matches(".loc-key, .loc-val")) this.composing = true;
    });
    this.root.addEventListener("compositionend", () => {
      if (this.composing) {
        this.composing = false;
        this.readRows();
        this.render();
      }
    });
    this.root.addEventListener("click", (ev) => {
      const ag = ev.target.closest("button[data-ag]");
      if (ag) {
        if (ag.disabled) return;
        this.agents.handle(ag, ag.closest("form"));
        if (["edit", "cancel"].includes(ag.dataset.ag)) this.render();
        return;
      }
      const l = ev.target.closest("[data-loc]");
      if (l?.dataset.loc === "restart") return void this.restart();
      if (l) {
        if (!l.disabled) this.locAction(l.dataset.loc, l.dataset.name, l.dataset.idx);
        return;
      }
      const t = ev.target.closest("[data-sub],[data-cfg],[data-restart]");
      if (!t || t.disabled) return;
      if (t.dataset.sub) {
        this.sub = t.dataset.sub;
        this.render();
        if (this.sub === "tools") this.loadTools();
      } else if (t.dataset.cfg) this.select(t.dataset.cfg);
      else this.restart();
    });
  }

  async call(op, payload) {
    const conn = this.d.conn();
    if (!conn) return { ok: false, error: "Not connected." };
    try {
      return await conn.request(`ops.config.${op}`, payload ?? {}, 20000);
    } catch (e) {
      return { ok: false, error: String(e.message ?? e) };
    }
  }

  async tcall(op, payload) {
    const conn = this.d.conn();
    if (!conn) return { ok: false, error: "Not connected." };
    try {
      return await conn.request(`ops.tools.${op}`, payload ?? {}, 20000);
    } catch (e) {
      return { ok: false, error: String(e.message ?? e) };
    }
  }

  async loadTools() {
    const r = await this.tcall("get");
    if (r.ok) {
      if (!this.toolsDirty) {
        this.toolsCmd = r.external_diff_cmd ?? "";
        this.editCmd = r.native_edit_cmd ?? "";
      }
    } else this.msg = r.error;
    this.render();
  }

  async saveTools() {
    const v = this.root.querySelector("#toolsDiffCmd")?.value ?? "";
    const e = this.root.querySelector("#toolsEditCmd")?.value ?? "";
    const r = await this.tcall("set", { external_diff_cmd: v, native_edit_cmd: e });
    if (r.ok) {
      this.toolsCmd = v.trim();
      this.editCmd = e.trim();
      this.toolsDirty = false;
    }
    this.msg = r.ok ? "Saved." : r.error;
    this.render();
  }

  async lcall(op, payload) {
    const conn = this.d.conn();
    if (!conn) return { ok: false, error: "Not connected." };
    try {
      return await conn.request(`ops.locale.${op}`, payload ?? {}, 20000);
    } catch (e) {
      return { ok: false, error: String(e.message ?? e) };
    }
  }

  async show() {
    const r = await this.call("list");
    if (r.ok) this.data = r;
    else this.msg = r.error;
    if (!this.agents.models.length) await this.agents.loadModels();
    const l = await this.lcall("list");
    if (l.ok) {
      this.loc = l;
      if (!this.locSel || !l.locales.some((x) => x.name === this.locSel)) this.locLoad(l.active);
    } else this.msg = l.error;
    this.render({ preserveEditor: true });
  }

  markEditorDirty(target) {
    if (this.sub === "editor" && target.matches("input, select, textarea") && target.closest("form[data-ag]")) {
      this.editorDirty = true;
    }
  }

  refreshEditorState() {
    const busy = this.busy();
    const why = busy.length ? `${busy.join(", ")} is working right now` : "";
    for (const button of this.root.querySelectorAll("button[data-ag], form[data-ag] button")) {
      const action = button.dataset.ag || button.closest("form[data-ag]")?.dataset.ag;
      if (!["edit", "remove", "delete", "save", "addbot", "create"].includes(action)) continue;
      button.disabled = !!busy.length || (action === "delete" && button.dataset.config === this.data?.active);
      button.title = why;
    }
    let message = this.root.querySelector("#agMsg");
    if (!message && this.agents.msg) {
      message = this.root.ownerDocument.createElement("div");
      message.id = "agMsg";
      message.className = "mt-2 text-xs text-slate-300";
      this.root.querySelector('form[data-ag="create"]')?.insertAdjacentElement("afterend", message);
    }
    if (message) message.textContent = this.agents.msg;
  }

  locLoad(name, reset = false) {
    if (this.locSel && (this.locSel !== name || reset)) this.drafts.delete(this.locSel);
    this.locSel = name;
    const x = this.loc?.locales.find((y) => y.name === name);
    this.rows = this.drafts.get(name) ?? Object.entries(x?.vars ?? {});
  }

  readRows() {
    const out = [];
    this.root.querySelectorAll(".loc-row").forEach((r) => {
      out.push([r.querySelector(".loc-key").value, r.querySelector(".loc-val").value]);
    });
    if (out.length || this.root.querySelector("#locRows")) {
      this.rows = out;
      this.drafts.set(this.locSel, this.rows);
    }
  }

  async locAction(act, name, idx) {
    this.readRows();
    let r = { ok: true };
    if (act === "pick") this.locLoad(name);
    else if (act === "cancel") this.locLoad(this.locSel, true);
    else if (act === "addrow") {
      this.rows.push(["", ""]);
      this.drafts.set(this.locSel, this.rows);
    } else if (act === "delrow") {
      this.rows.splice(Number(idx), 1);
      this.drafts.set(this.locSel, this.rows);
    } else if (act === "save") {
      const vars = {};
      for (const [k, v] of this.rows) if (k.trim()) vars[k.trim()] = v;
      r = await this.lcall("save", { name: this.locSel, vars });
      this.msg = r.ok ? `Saved ${this.locSel}.` : r.error;
      if (r.ok) {
        this.drafts.delete(this.locSel);
        const x = this.loc?.locales.find((y) => y.name === this.locSel);
        if (x) x.vars = vars;
        this.rows = Object.entries(vars);
      }
    } else if (act === "select") {
      r = await this.lcall("select", { name: this.locSel });
      this.msg = r.ok ? "" : r.error;
    } else if (act === "new" || act === "copy") {
      const n = (window.prompt(act === "new" ? "Name of the new locale" : `Name of the copy of ${this.locSel}`) ?? "").trim();
      if (!n) return;
      r = act === "new" ? await this.lcall("save", { name: n, vars: { WORKDIR: "" } }) : await this.lcall("copy", { src: this.locSel, dst: n });
      this.msg = r.ok ? "" : r.error;
      if (r.ok) {
        this.drafts.delete(this.locSel);
        this.locSel = n;
      }
    } else if (act === "delete") {
      if (!window.confirm(`Delete locale ${this.locSel}?`)) return;
      r = await this.lcall("delete", { name: this.locSel });
      this.msg = r.ok ? "" : r.error;
      if (r.ok) {
        this.drafts.delete(this.locSel);
        this.locSel = null;
      }
    }
    if (["save", "select", "new", "copy", "delete"].includes(act)) {
      const keep = this.locSel;
      const l = await this.lcall("list");
      if (l.ok) {
        this.loc = l;
        this.locLoad(keep && l.locales.some((x) => x.name === keep) ? keep : l.active);
      }
    }
    this.render();
  }

  async select(name) {
    const r = await this.call("select", { name });
    this.msg = r.ok ? "" : r.error;
    await this.show();
  }

  async restart() {
    const r = await this.call("restart");
    this.msg = r.ok ? "Restarting the runner, the bots come back in a few seconds." : r.error;
    this.render();
  }

  busy() {
    return [...new Set([...(this.data?.busy ?? []), ...this.d.busy()])];
  }

  render({ preserveEditor = false } = {}) {
    const active = this.root.ownerDocument.activeElement;
    const focusedEditorControl = active?.matches?.("input, select, textarea") && active.closest("form[data-ag]") && this.root.contains(active);
    if (preserveEditor && this.sub === "editor" && this.renderedSub === "editor" && (this.editorDirty || focusedEditorControl)) {
      this.refreshEditorState();
      return;
    }
    if (preserveEditor && this.sub === "tools" && this.renderedSub === "tools"
      && active?.matches?.("#toolsDiffCmd, #toolsEditCmd") && this.root.contains(active)) return;
    this.editorDirty = false;
    // Replacing an input during IME composition cancels the in-progress text.
    if (this.composing && this.sub === "locales" && this.renderedLocale === this.locSel) return;
    // Preserve the editing position across heartbeat redraws as well as the draft text.
    const row = active?.closest(".loc-row");
    const rows = [...this.root.querySelectorAll(".loc-row")];
    const focus = this.sub === "locales" && this.renderedLocale === this.locSel && row && rows.includes(row)
      && active.matches(".loc-key, .loc-val")
      ? { index: rows.indexOf(row), key: active.matches(".loc-key"), start: active.selectionStart, end: active.selectionEnd, direction: active.selectionDirection }
      : null;
    const busy = this.busy();
    const dis = busy.length ? "disabled" : "";
    const why = busy.length ? `${busy.join(", ")} is working right now` : "";
    const tab = (id, label) =>
      `<button data-sub="${id}" class="rounded-md px-3 py-1 font-medium ${this.sub === id ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800"}">${label}</button>`;
    let body = "";
    if (this.sub === "locales") {
      const L = this.loc;
      if (!L) body = '<div class="text-slate-500">Loading...</div>';
      else {
        const sel = this.locSel;
        const isAct = sel === L.active;
        const b = "rounded-md border border-slate-600 px-3 py-1 hover:bg-slate-800 disabled:opacity-40";
        body = `${L.restart_needed ? `<div id="locRestartNeeded" class="mb-3 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-200">Restart needed: the runner still uses locale <b>${esc(L.loaded)}</b>. Open System and press Restart to use <b>${esc(L.active)}</b>. <button data-loc="restart" class="ml-2 rounded bg-rose-600 px-2 py-0.5 text-white hover:bg-rose-500">Restart</button></div>` : ""}
          <div class="mb-3 flex flex-wrap gap-2">${L.locales
            .map((x) => `<button data-loc="pick" data-name="${esc(x.name)}" class="loc-entry rounded-lg border px-3 py-1.5 ${x.active ? "loc-active border-emerald-500 bg-emerald-500/15 text-emerald-300" : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"} ${x.name === sel ? "ring-2 ring-sky-500" : ""}">${esc(x.name)}${x.active ? " (active)" : ""}</button>`)
            .join("")}</div>
          <div class="mb-3 flex flex-wrap gap-2"><button data-loc="new" class="${b}">New</button><button data-loc="copy" class="${b}">Copy</button>
            <button data-loc="select" ${dis} ${isAct ? "disabled" : ""} title="${esc(why)}" class="${b}">Select</button><button data-loc="delete" ${isAct ? "disabled" : ""} class="${b}">Delete</button></div>
          <div id="locRows" class="flex flex-col gap-1">${this.rows
            .map(([k, v], i) => `<div class="loc-row flex gap-2"><input class="loc-key w-48 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" value="${esc(k)}" placeholder="KEY"><input class="loc-val flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" value="${esc(v)}" placeholder="value"><button data-loc="delrow" data-idx="${i}" class="${b}">Remove</button></div>`)
            .join("")}</div>
          <div class="mt-2 flex gap-2"><button data-loc="addrow" class="${b}">Add variable</button><button data-loc="save" class="rounded-md bg-emerald-600 px-3 py-1 text-white hover:bg-emerald-500">Save</button><button data-loc="cancel" class="${b}">Cancel</button></div>`;
      }
    } else if (this.sub === "agents") {
      const dd = this.data;
      body = dd
        ? `${dd.restart_needed ? `<div id="cfgRestartNeeded" class="mb-3 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-200">Restart needed: the runner still uses <b>${esc(dd.loaded)}</b>. Open System and press Restart to use <b>${esc(dd.active)}</b>.</div>` : ""}
          <div class="flex flex-col gap-2">${dd.configs
            .map((c) => {
              const act = c.name === dd.active;
              return `<button data-cfg="${esc(c.name)}" ${dis} title="${esc(why)}" class="cfg-entry rounded-lg border p-3 text-left disabled:opacity-40 ${act ? "cfg-active border-emerald-500 bg-emerald-500/15" : "border-slate-700 bg-slate-900 hover:bg-slate-800"}">
                <div class="font-semibold ${act ? "text-emerald-300" : "text-slate-200"}">${esc(c.name)}${act ? " (active)" : ""}</div>
                <table class="mt-1 text-xs text-slate-300"><tr class="text-slate-500"><td class="pr-4">name</td><td class="pr-4">model</td><td class="pr-4">tier</td><td>enabled</td></tr>
                ${c.bots.map((b) => `<tr><td class="pr-4">${esc(b.name)}</td><td class="pr-4">${esc(b.model)}</td><td class="pr-4">${esc(b.tier ?? "-")}</td><td>${b.enabled ? "yes" : "no"}</td></tr>`).join("")}</table></button>`;
            })
            .join("")}</div>
          ${(dd.invalid ?? []).length ? `<div class="mt-2 text-xs text-rose-300">Invalid: ${esc(JSON.stringify(dd.invalid))}</div>` : ""}`
        : '<div class="text-slate-500">Loading...</div>';
    } else if (this.sub === "editor") {
      body = this.agents.html(this.data, busy);
    } else if (this.sub === "tools") {
      body = `<label class="block text-slate-300">External diff command (global default)</label>
        <input id="toolsDiffCmd" class="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" value="${esc(this.toolsCmd ?? "")}" placeholder="empty = built-in popup only">
        <div class="mt-1 text-xs text-slate-400">{old} is replaced by the directory with the base versions, {new} by a writable directory with the task branch versions. Edits saved in {new} are committed to the task branch. A project can override this in Edit project.</div>
        <div class="mt-1 text-xs text-slate-400">Example: <code class="font-mono">emacsclient -c -s main -e '(ediff-directories "{old}" "{new}" nil)'</code></div>
        <label class="mt-3 block text-slate-300">Native editor command (global default)</label>
        <input id="toolsEditCmd" class="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" value="${esc(this.editCmd ?? "")}" placeholder="empty = native edit disabled">
        <div class="mt-1 text-xs text-slate-400">{file} is replaced by the path of the exported file (appended if missing). Right-click a file in Files and choose Native edit. Saved edits are committed to the shown branch. A project can override this in Edit project.</div>
        <button data-tools-save="1" class="mt-2 rounded-md bg-emerald-600 px-3 py-1 text-white hover:bg-emerald-500">Save</button>`;
    } else if (this.sub === "tokens") {
      body = '<div id="tokenGraph"></div>';
    } else {
      body = `<button data-restart="1" ${dis} title="${esc(why)}" id="cfgRestart" class="rounded-md bg-rose-600 px-4 py-1.5 font-medium text-white hover:bg-rose-500 disabled:opacity-40">Restart</button>
        <div class="mt-2 text-xs text-slate-400">Restarts the runner and the bots. ${esc(why)}</div>`;
    }
    this.root.innerHTML = `<div class="mx-auto max-w-3xl p-4 text-sm"><div class="mb-3 flex gap-1">${tab("agents", "Agent configuration")}${tab("editor", "Agents")}${tab("locales", "Locales")}${tab("tools", "Tools")}${tab("tokens", "Token graph")}${tab("system", "System")}</div>
      ${body}${this.msg ? `<div id="cfgMsg" class="mt-3 text-xs text-slate-300">${esc(this.msg)}</div>` : ""}</div>`;
    if (this.sub === "tokens" && this.d.graphData) this.d.renderGraph(this.root.querySelector("#tokenGraph"), this.d.graphData());
    else this.d.destroyGraph?.();
    this.renderedLocale = this.sub === "locales" ? this.locSel : null;
    this.renderedSub = this.sub;
    if (this.sub === "editor") this.refreshEditorState();
    if (focus) {
      const input = this.root.querySelectorAll(".loc-row")[focus.index]?.querySelector(focus.key ? ".loc-key" : ".loc-val");
      if (input) {
        input.focus();
        input.setSelectionRange(focus.start, focus.end, focus.direction);
      }
    }
  }
}
