// Sprocket menu: "Agent configuration" (pick the agents file) and "System" (restart the runner).
import { esc } from "./model.js";

export class ConfigPanel {
  sub = "agents";
  data = null;
  msg = "";

  constructor(deps) {
    this.d = deps; // request(subject, payload, timeoutMs) or null, root element
    this.root = deps.root;
    this.root.addEventListener("click", (ev) => {
      const t = ev.target.closest("[data-sub],[data-cfg],[data-restart]");
      if (!t || t.disabled) return;
      if (t.dataset.sub) {
        this.sub = t.dataset.sub;
        this.render();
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

  async show() {
    const r = await this.call("list");
    if (r.ok) this.data = r;
    else this.msg = r.error;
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

  render() {
    const busy = this.busy();
    const dis = busy.length ? "disabled" : "";
    const why = busy.length ? `${busy.join(", ")} is working right now` : "";
    const tab = (id, label) =>
      `<button data-sub="${id}" class="rounded-md px-3 py-1 font-medium ${this.sub === id ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800"}">${label}</button>`;
    let body = "";
    if (this.sub === "agents") {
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
    } else {
      body = `<button data-restart="1" ${dis} title="${esc(why)}" id="cfgRestart" class="rounded-md bg-rose-600 px-4 py-1.5 font-medium text-white hover:bg-rose-500 disabled:opacity-40">Restart</button>
        <div class="mt-2 text-xs text-slate-400">Restarts the runner and the bots. ${esc(why)}</div>`;
    }
    this.root.innerHTML = `<div class="mx-auto max-w-3xl p-4 text-sm"><div class="mb-3 flex gap-1">${tab("agents", "Agent configuration")}${tab("system", "System")}</div>
      ${body}${this.msg ? `<div id="cfgMsg" class="mt-3 text-xs text-slate-300">${esc(this.msg)}</div>` : ""}</div>`;
  }
}
