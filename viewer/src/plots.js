import { EditorState } from "@codemirror/state";
import { EditorView, lineNumbers, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { oneDark } from "@codemirror/theme-one-dark";
import { python } from "@codemirror/lang-python";
import { esc, fmtTime } from "./model.js";
import { showSvg, openOverlay } from "./design.js";

// ---------------------------------------------------------------- pure helpers (tested without a browser)

// plot.<id> records from the board events: id -> { latest, revs: [] }
export function plotsFromEvents(events) {
  const map = new Map();
  for (const ev of events) {
    if (ev.type !== "board" || !ev.key?.startsWith("plot.")) continue;
    if (ev.op !== "PUT") {
      map.delete(ev.key.slice(5));
      continue;
    }
    try {
      const rec = JSON.parse(ev.value);
      if (!rec?.id) continue;
      const revs = Array.isArray(rec.revs) && rec.revs.length ? rec.revs.map((r) => ({ id: rec.id, title: rec.title, ...r })) : [{ id: rec.id, title: rec.title, rev: rec.rev, source: rec.source, by: rec.by, ts: rec.ts }];
      map.set(rec.id, { latest: rec, revs });
    } catch {
      /* ignore */
    }
  }
  return map;
}

export function exportFilename(id, rev, kind) {
  const base = `${String(id).replace(/[^A-Za-z0-9_-]/g, "_")}-r${rev}`;
  return kind === "source" ? `${base}.py` : `${base}.svg`;
}

export const EXPORT_CHOICES = ["source", "image", "both"];

export function exportRequest(id, rev, source, svg, choice) {
  if (!EXPORT_CHOICES.includes(choice)) throw new Error("choice must be source, image or both");
  return { id, rev, source, svg: choice === "source" ? "" : svg ?? "", choice };
}

export function exportMessage(res) {
  if (res?.ok) return `Saved ${(res.paths ?? []).join(", ")}${res.unchanged ? " (unchanged)" : ""}`;
  const e = res?.error;
  return "Could not save: " + (typeof e === "string" ? e : e?.message ?? "unknown error");
}

export function downloadText(name, text, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const cache = new Map();

export async function renderPlot(conn, source, force = false) {
  if (force) cache.delete(source);
  else if (cache.has(source)) return cache.get(source);
  if (!conn) return { ok: false, error: { message: "Not connected." } };
  let res;
  try {
    res = await conn.request("ops.plot.render", { source }, 40000);
  } catch {
    return { ok: false, error: { message: "The General's runner did not answer, and it does the rendering. Is it running?" }, transient: true };
  }
  if (res?.ok) {
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    cache.set(source, res);
  }
  return res;
}

// ---------------------------------------------------------------- the Plots panel

export class PlotsPanel {
  plots = new Map();
  selected = null;
  viewRev = null;
  loadedRev = null;
  dirty = false;
  svg = null; // last good picture
  svgFor = ""; // "<id>:<rev>" it belongs to
  timer = null;
  shownKey = "";

  constructor(deps) {
    this.d = deps; // conn(), onComment(text, ref), onSave(rec), notify(text)
    const $ = (id) => document.getElementById(id);
    this.el = {
      bar: $("plotsBar"), view: $("plotsView"), err: $("plotsErr"), save: $("plotsSave"), revs: $("plotsRevs"), src: $("plotsSrc"), editor: $("plotsEditor"),
      banner: $("plotsBanner"), comment: $("plotsComment"), cText: $("plotsCommentText"), cTitle: $("plotsCommentTitle"), menu: $("plotsMenu"), status: $("plotsStatus"),
    };
    this.makeEditor();
    $("plotsCommentSend").addEventListener("click", () => this.sendComment());
    $("plotsCommentCancel").addEventListener("click", () => this.el.comment.classList.add("hidden"));
    $("plotsCommentOpen").addEventListener("click", () => this.openComment());
    $("plotsRerender").addEventListener("click", () => this.rerender());
    $("plotsDelete").addEventListener("click", () => this.remove());
    $("plotsExpand").addEventListener("click", () => this.enlarge());
    $("plotsExport").addEventListener("click", (e) => { e.stopPropagation(); this.toggleMenu(); });
    this.el.save.addEventListener("click", () => this.save());
    this.el.revs.addEventListener("change", () => {
      const v = this.el.revs.value;
      this.viewRev = v === "latest" ? null : Number(v);
      this.dirty = false;
      this.loadedRev = null;
      this.draw(true);
    });
    this.el.bar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-plot]");
      if (b) this.select(b.dataset.plot);
    });
    this.el.view.addEventListener("contextmenu", (e) => {
      if (!this.svg) return;
      e.preventDefault();
      this.toggleMenu(e.clientX, e.clientY);
    });
    this.el.menu.addEventListener("click", (e) => {
      const b = e.target.closest("[data-export]");
      if (b) this.doExport(b.dataset.export);
    });
    document.addEventListener("click", () => this.el.menu.classList.add("hidden"));
  }

  makeEditor() {
    const self = this;
    this.view = new EditorView({
      parent: this.el.editor,
      state: EditorState.create({
        doc: "",
        extensions: [
          lineNumbers(), history(), python(), oneDark,
          keymap.of([{ key: "Mod-s", preventDefault: true, run: () => (self.save(), true) }, ...historyKeymap, ...defaultKeymap]),
          EditorView.theme({ "&": { fontSize: "11px", maxHeight: "320px" }, ".cm-scroller": { overflow: "auto" } }),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged || self.setting) return;
            self.dirty = self.text().trim() !== (self.currentRecord()?.source ?? "").trim();
            clearTimeout(self.timer);
            self.timer = setTimeout(() => self.preview(), 800);
          }),
        ],
      }),
    });
  }

  text() {
    return this.view.state.doc.toString();
  }

  setText(t) {
    this.setting = true;
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: t } });
    this.setting = false;
  }

  currentRecord() {
    const p = this.plots.get(this.selected);
    if (!p) return null;
    return this.viewRev == null ? p.latest : p.revs.find((r) => r.rev === this.viewRev) ?? p.latest;
  }

  select(id) {
    if (!this.plots.has(id)) return;
    this.selected = id;
    this.viewRev = null;
    this.dirty = false;
    this.loadedRev = null;
    this.svg = null;
    this.el.comment.classList.add("hidden");
    this.draw(true);
  }

  update(plots) {
    this.plots = plots;
    if (!this.selected || !plots.has(this.selected)) {
      const gone = this.selected !== null;
      this.selected = [...plots.keys()][0] ?? null;
      if (gone) this.resetView();
    }
    this.draw(false);
  }

  resetView() {
    this.viewRev = null;
    this.loadedRev = null;
    this.dirty = false;
    this.svg = null;
    this.svgFor = "";
    this.shownKey = "";
    this.el.err.classList.add("hidden");
    this.el.err.textContent = "";
    this.el.status.textContent = "";
    this.el.comment.classList.add("hidden");
    this.setText("");
  }

  async draw(force) {
    const rec = this.currentRecord();
    const items = [...this.plots.values()].map((p) => p.latest);
    this.el.bar.innerHTML = `<div class="flex flex-wrap items-center gap-1.5">${items.map((r) => `<button data-plot="${esc(r.id)}" class="rounded-full border px-2.5 py-1 text-[11px] ${r.id === this.selected ? "border-fuchsia-400 bg-fuchsia-500/20 text-fuchsia-100" : "border-slate-700 text-slate-300 hover:bg-slate-800"}">${esc(r.title || r.id)} <span class="text-slate-500">r${r.rev}${r.by === "user" ? " you" : ""}</span></button>`).join("") || '<span class="text-slate-500">no plots</span>'}</div>`;
    if (!rec) {
      this.el.view.innerHTML = '<div class="p-4 text-xs text-slate-500">No plots yet. An agent can add one with <code>board plot write</code>, a Python/matplotlib script with its data inline.</div>';
      this.el.src.classList.add("hidden");
      if (this.selected !== null) this.selected = null;
      return;
    }
    this.el.src.classList.remove("hidden");
    const p = this.plots.get(this.selected);
    const behind = this.loadedRev !== null && this.loadedRev !== rec.rev;
    if (this.loadedRev === null || (behind && !this.dirty)) {
      this.setText(rec.source);
      this.loadedRev = rec.rev;
      this.dirty = false;
    }
    this.el.banner.classList.toggle("hidden", !(this.dirty && behind));
    this.el.banner.innerHTML = `${esc(p.latest.by === "user" ? "You" : p.latest.by)} saved revision ${p.latest.rev} while you were editing. <button id="plotsReload" class="underline">Discard my edits and load it</button>`;
    const reload = document.getElementById("plotsReload");
    if (reload) reload.onclick = () => { this.dirty = false; this.loadedRev = null; this.draw(true); };
    this.el.revs.innerHTML = [...p.revs].reverse().map((r, i) => `<option value="${i === 0 ? "latest" : r.rev}" ${(this.viewRev == null ? i === 0 : r.rev === this.viewRev) ? "selected" : ""}>rev ${r.rev} · ${r.by === "user" ? "you" : esc(r.by)} · ${fmtTime(r.ts).slice(0, 8)}</option>`).join("");
    const key = `${this.selected}:${rec.rev}:${this.dirty ? this.text() : ""}`;
    if (force || key !== this.shownKey) {
      this.shownKey = key;
      await this.preview(rec);
    }
  }

  async rerender() {
    if (!this.currentRecord() && !this.text().trim()) return;
    await this.preview(undefined, true);
  }

  async remove() {
    const rec = this.plots.get(this.selected)?.latest;
    if (!rec) return;
    if (!confirm(`Delete plot ${rec.title || rec.id}? This cannot be undone.`)) return;
    try {
      await this.d.conn().deletePlot({ id: rec.id });
      this.el.status.textContent = "deleted";
    } catch (e) {
      this.d.notify("Could not delete the plot: " + e.message);
    }
  }

  async preview(rec, force = false) {
    const r = rec ?? this.currentRecord();
    const source = this.dirty ? this.text() : r?.source;
    if (!source) return;
    this.el.status.textContent = "drawing…";
    const res = await renderPlot(this.d.conn(), source, force);
    if (source !== (this.dirty ? this.text() : this.currentRecord()?.source)) return;
    this.el.status.textContent = "";
    this.el.save.disabled = !(this.dirty && res.ok);
    if (!res.ok) {
      const e = res.error ?? {};
      this.el.err.textContent = e.line ? `Line ${e.line}: ${e.message}` : e.message ?? String(e);
      this.el.err.classList.remove("hidden");
      if (!this.svg) this.el.view.innerHTML = '<div class="p-4 text-xs text-slate-500">No picture yet, see the error below the editor.</div>';
      return;
    }
    this.el.err.classList.add("hidden");
    this.svg = res.svg;
    this.svgFor = `${this.selected}:${this.currentRecord()?.rev}`;
    const host = document.createElement("div");
    host.className = "rounded-md bg-white p-2";
    this.el.view.replaceChildren(host);
    const node = showSvg(host, res.svg, null);
    if (node) {
      node.style.cursor = "zoom-in";
      node.addEventListener("click", () => this.enlarge());
    }
  }

  enlarge() {
    const rec = this.currentRecord();
    if (!rec || !this.svg) return;
    openOverlay(this.svg, `${rec.title || rec.id} · revision ${rec.rev}`, { menu: (x, y) => this.toggleMenu(x, y, true) });
  }

  toggleMenu(x, y, force) {
    const m = this.el.menu;
    if (!force && !m.classList.contains("hidden")) return m.classList.add("hidden");
    m.classList.remove("hidden");
    m.style.left = `${x ?? this.el.view.getBoundingClientRect().left + 20}px`;
    m.style.top = `${y ?? this.el.view.getBoundingClientRect().top + 20}px`;
  }

  async doExport(what) {
    const rec = this.currentRecord();
    this.el.menu.classList.add("hidden");
    if (!rec || !this.svg) return;
    const source = this.dirty ? this.text() : rec.source;
    if (what === "dl-svg") return downloadText(exportFilename(rec.id, rec.rev, "image"), this.svg, "image/svg+xml");
    if (what === "dl-py") return downloadText(exportFilename(rec.id, rec.rev, "source"), source, "text/x-python");
    let res;
    try {
      res = await this.d.conn().request("ops.plot.export", exportRequest(rec.id, rec.rev, source, this.svg, what), 20000);
    } catch {
      res = { ok: false, error: "The General's runner did not answer." };
    }
    this.d.notify(exportMessage(res));
    this.el.status.textContent = exportMessage(res);
  }

  openComment() {
    const rec = this.currentRecord();
    if (!rec) return;
    this.pick = { plot: rec.id, rev: rec.rev, what: "plot", id: rec.id, label: rec.title || rec.id };
    this.el.cTitle.innerHTML = `Comment on plot <b class="text-fuchsia-200">${esc(rec.title || rec.id)}</b> <span class="text-slate-500">revision ${rec.rev}</span>`;
    this.el.comment.classList.remove("hidden");
    this.el.cText.value = "";
    this.el.cText.focus();
  }

  sendComment() {
    const text = this.el.cText.value.trim();
    if (!text || !this.pick) return;
    this.d.onComment(text, this.pick);
    this.el.comment.classList.add("hidden");
  }

  async save() {
    const rec = this.plots.get(this.selected)?.latest;
    if (!rec || !this.dirty) return;
    const source = this.text().trim() + "\n";
    const p = this.d.onSave({ id: rec.id, title: rec.title, label: rec.label, source, baseRev: rec.rev });
    this.dirty = false;
    this.loadedRev = null;
    this.viewRev = null;
    try {
      await p;
    } catch {
      return;
    }
    const res = await renderPlot(this.d.conn(), source, true);
    if (res?.ok && this.currentRecord()?.source?.trim() === source.trim()) await this.preview(undefined, false);
  }
}
