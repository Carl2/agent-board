// Agents panel: add/edit/remove bots and configs over ops.config.* (see diagram edit_flow).
import { esc } from "./model.js";

export const TIERS = ["trivial", "easy", "hard"];

export function formatCost(cost) {
  const t = Array.isArray(cost) ? cost[0] : cost;
  if (!t || typeof t !== "object") return "cost n/a";
  const f = (v) => (typeof v === "number" ? `$${v}` : "?");
  return `${f(t.input)} in / ${f(t.output)} out per M`;
}

export function modelField(models, value, name) {
  const v = value ?? "";
  if (!models?.length) return `<input name="${name}" value="${esc(v)}" placeholder="provider/model" class="ag-model rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono">`;
  const known = models.some((m) => m.id === v);
  return `<select name="${name}" class="ag-model rounded border border-slate-700 bg-slate-900 px-2 py-1">${known || !v ? "" : `<option value="${esc(v)}" selected>${esc(v)} (not in catalog)</option>`}${models
    .map((m) => `<option value="${esc(m.id)}" ${m.id === v ? "selected" : ""}>${esc(m.id)} - ${esc(formatCost(m.cost))}</option>`)
    .join("")}</select>`;
}

export class AgentsPanel {
  models = [];
  modelsError = "";
  msg = "";
  restartNeeded = false;
  editing = null; // {config, bot}

  constructor(call, onChange) {
    this.call = call; // (op, payload) => Promise<{ok, error?}>
    this.onChange = onChange || (() => {});
  }

  async loadModels() {
    const r = await this.call("models");
    this.models = r.ok ? r.models : r.models ?? [];
    this.modelsError = r.ok ? "" : r.error ?? "Model catalog unavailable";
  }

  async run(op, payload) {
    const r = await this.call(op, payload);
    if (r.ok) {
      this.msg = "Saved.";
      if (r.restart_needed) this.restartNeeded = true;
      this.editing = null;
    } else this.msg = r.error;
    this.onChange(r);
    return r;
  }

  createConfig(v) {
    return this.run("create_config", {
      name: v.name, workdir: v.workdir ?? "",
      providers: v.providers ?? {},
      general: { name: v.generalName || "general", model: v.generalModel },
    });
  }
  addBot(config, v) {
    return this.run("add_bot", { name: config, bot: v.bot, model: v.model, tier: v.tier, enabled: !!v.enabled });
  }
  editBot(config, bot, v) {
    const p = { name: config, bot, model: v.model, tier: v.tier, enabled: !!v.enabled };
    if (v.bot && v.bot !== bot) p.new_name = v.bot;
    return this.run("edit_bot", p);
  }
  editGeneral(config, v) {
    const p = { name: config, model: v.model };
    if (v.bot) p.new_name = v.bot;
    if (v.workdir !== undefined) p.workdir = v.workdir;
    return this.run("edit_general", p);
  }
  removeBot(config, bot) {
    return this.run("remove_bot", { name: config, bot });
  }
  deleteConfig(name) {
    return this.run("delete_config", { name });
  }

  html(data, busy) {
    const dis = busy.length ? "disabled" : "";
    const why = busy.length ? `${busy.join(", ")} is working right now` : "";
    const b = "rounded border border-slate-600 px-2 py-0.5 hover:bg-slate-800 disabled:opacity-40";
    const inp = "rounded border border-slate-700 bg-slate-900 px-2 py-1";
    const cfgs = (data?.configs ?? [])
      .map((c) => {
        const rows = c.bots.map((x) => {
          const ed = this.editing?.config === c.name && this.editing.bot === x.name;
          const gen = x.role === "general";
          if (ed) {
            return `<tr class="ag-edit"><td colspan="5"><form data-ag="save" data-config="${esc(c.name)}" data-bot="${esc(x.name)}" data-general="${gen ? 1 : 0}" class="flex flex-wrap items-center gap-2">
              <input name="bot" value="${esc(x.name)}" class="${inp} w-32">${modelField(this.models, x.model, "model")}
              ${gen ? "" : `<select name="tier" class="${inp}">${TIERS.map((t) => `<option ${t === x.tier ? "selected" : ""}>${t}</option>`).join("")}</select><label><input type="checkbox" name="enabled" ${x.enabled ? "checked" : ""}> enabled</label>`}
              <button class="rounded bg-emerald-600 px-2 py-0.5 text-white">Save</button><button type="button" data-ag="cancel" class="${b}">Cancel</button></form></td></tr>`;
          }
          return `<tr><td class="pr-4">${esc(x.name)}${gen ? " (general)" : ""}</td><td class="pr-4">${esc(x.model)}</td><td class="pr-4">${esc(x.tier ?? "-")}</td><td class="pr-4">${x.enabled ? "yes" : "no"}</td>
            <td><button data-ag="edit" data-config="${esc(c.name)}" data-bot="${esc(x.name)}" ${dis} title="${esc(why)}" class="${b}">Edit</button>${gen ? "" : ` <button data-ag="remove" data-config="${esc(c.name)}" data-bot="${esc(x.name)}" ${dis} title="${esc(why)}" class="${b}">Remove</button>`}</td></tr>`;
        });
        const add = `<form data-ag="addbot" data-config="${esc(c.name)}" class="mt-2 flex flex-wrap items-center gap-2"><input name="bot" placeholder="bot name" class="${inp} w-32">${modelField(this.models, "", "model")}
          <select name="tier" class="${inp}">${TIERS.map((t) => `<option>${t}</option>`).join("")}</select><label><input type="checkbox" name="enabled" checked> enabled</label><button ${dis} title="${esc(why)}" class="${b}">Add bot</button></form>`;
        return `<div class="ag-config mb-3 rounded-lg border border-slate-700 bg-slate-900 p-3"><div class="flex justify-between"><b>${esc(c.name)}${c.name === data.active ? " (active)" : ""}</b>
          <button data-ag="delete" data-config="${esc(c.name)}" ${dis || c.name === data.active ? "disabled" : ""} title="${esc(why)}" class="${b}">Delete config</button></div>
          <table class="mt-1 text-xs text-slate-300">${rows.join("")}</table>${add}</div>`;
      })
      .join("");
    return `${this.restartNeeded ? '<div id="agRestartNeeded" class="mb-3 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-200">Restart needed for the changes to take effect (System tab).</div>' : ""}
      ${this.modelsError ? `<div id="agModelsErr" class="mb-2 text-xs text-amber-300">${esc(this.modelsError)} Type the model by hand.</div>` : ""}
      ${cfgs}
      <form data-ag="create" class="flex flex-wrap items-center gap-2"><input name="name" placeholder="new config name" class="${inp}"><input name="workdir" placeholder="workdir" class="${inp}"><input name="generalName" placeholder="general name" value="general" class="${inp} w-32">${modelField(this.models, "", "generalModel")}<button ${dis} title="${esc(why)}" class="${b}">Add config</button></form>
      ${this.msg ? `<div id="agMsg" class="mt-2 text-xs text-slate-300">${esc(this.msg)}</div>` : ""}`;
  }

  values(form) {
    const v = {};
    for (const el of form.elements ?? []) if (el.name) v[el.name] = el.type === "checkbox" ? el.checked : el.value;
    return v;
  }

  async handle(el, form) {
    const d = el.dataset;
    if (d.ag === "edit") this.editing = { config: d.config, bot: d.bot };
    else if (d.ag === "cancel") this.editing = null;
    else if (d.ag === "remove") await this.removeBot(d.config, d.bot);
    else if (d.ag === "delete") {
      if (globalThis.confirm && !globalThis.confirm(`Delete config ${d.config}?`)) return;
      await this.deleteConfig(d.config);
    } else if (d.ag === "save") {
      const v = this.values(form);
      await (d.general === "1" ? this.editGeneral(d.config, v) : this.editBot(d.config, d.bot, v));
    } else if (d.ag === "addbot") await this.addBot(d.config, this.values(form));
    else if (d.ag === "create") await this.createConfig(this.values(form));
    this.onChange();
  }
}
