import { esc, fmtTime } from "./model.js";

// ---------------------------------------------------------------- SVG from PlantUML, made safe and clickable

// The picture comes from a renderer fed with LLM and browser text, so it is cleaned again here: no scripts, no event
// handlers, no external links. Internal #fragment refs stay because matplotlib draws its text as <use xlink:href="#glyph">.
export function sanitizeSvg(text) {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) return null;
  for (const el of [...root.querySelectorAll("script, foreignObject, iframe, object, embed")]) el.remove();
  for (const el of root.querySelectorAll("*")) {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      const localRef = (n === "href" || n === "xlink:href") && a.value.trim().startsWith("#");
      if (n.startsWith("on") || ((n === "href" || n === "xlink:href") && !localRef)) el.removeAttribute(a.name);
    }
  }
  for (const st of root.querySelectorAll("style")) st.textContent = st.textContent.replace(/@import[^;]*;?/gi, "").replace(/url\([^)]*\)/gi, "");
  return root;
}

// Shown at its natural size (scaled up at most maxScale times), and shrunk when wider than the space it has.
function fit(svg, maxScale) {
  const w = parseFloat(svg.getAttribute("width"));
  const h = parseFloat(svg.getAttribute("height"));
  if (w && h && !svg.getAttribute("viewBox")) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.style.width = "100%";
  svg.style.height = "auto";
  svg.style.maxWidth = w ? `${Math.round(w * maxScale)}px` : "100%";
  svg.style.display = "block";
  svg.style.margin = "0 auto";
}

// What a click landed on. PlantUML names its groups: states "Idle", components "elem_x", groups "cluster_x", arrows "link_a_b".
export function pickInfo(target, root) {
  const g = target.closest?.("g[id]");
  if (!g || !root.contains(g)) return null;
  const id = g.id;
  const text = [...g.querySelectorAll("text")].map((t) => t.textContent.trim()).filter(Boolean).join(" ");
  if (id.startsWith("link_")) return { g, what: "arrow", id, label: text || id.slice(5).replaceAll("_", " ") };
  if (id.startsWith("cluster_")) return { g, what: "group", id, label: id.slice(8) };
  if (id.startsWith("elem_")) return { g, what: "component", id, label: id.slice(5) };
  return { g, what: "state", id, label: id };
}

// Shared click-to-enlarge overlay for any picture. Esc or a click outside the picture closes it; the wheel zooms, drag pans.
export function openOverlay(svgText, title, opts = {}) {
  const svg = svgText ? sanitizeSvg(svgText) : null;
  if (!svg) return null;
  document.getElementById("picOverlay")?.remove();
  const ov = document.createElement("div");
  ov.id = "picOverlay";
  ov.className = "fixed inset-0 z-40 flex flex-col bg-black/85";
  ov.innerHTML = '<div class="flex items-center gap-3 px-5 py-2 text-sm text-slate-200"><span class="min-w-0 flex-1 truncate font-semibold"></span><span class="text-xs text-slate-400">wheel zooms, drag pans, Esc closes</span><button data-close class="rounded px-2 py-1 text-slate-300 hover:bg-slate-800">&#10005;</button></div><div data-stage class="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4"></div>';
  ov.querySelector("span").textContent = title ?? "";
  const stage = ov.querySelector("[data-stage]");
  const host = document.createElement("div");
  host.className = "rounded-md bg-white p-3";
  host.style.cssText = "width:min(96vw,1800px);max-height:100%;overflow:hidden;cursor:grab;transform-origin:center";
  stage.appendChild(host);
  document.body.appendChild(ov);
  showSvg(host, svgText, null, 10);
  let k = 1, x = 0, y = 0;
  const apply = () => (host.style.transform = `translate(${x}px,${y}px) scale(${k})`);
  const close = () => { ov.remove(); document.removeEventListener("keydown", onKey, true); };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target === stage || e.target.closest("[data-close]")) close(); });
  stage.addEventListener("wheel", (e) => { e.preventDefault(); k = Math.min(20, Math.max(0.2, k * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); apply(); }, { passive: false });
  let drag = null;
  host.addEventListener("mousedown", (e) => { drag = { x: e.clientX - x, y: e.clientY - y }; e.preventDefault(); });
  window.addEventListener("mousemove", (e) => { if (drag) { x = e.clientX - drag.x; y = e.clientY - drag.y; apply(); } });
  window.addEventListener("mouseup", () => (drag = null));
  if (opts.menu) host.addEventListener("contextmenu", (e) => { e.preventDefault(); opts.menu(e.clientX, e.clientY); });
  return ov;
}

export function showSvg(container, svgText, onPick, maxScale = 1.6, onEnlarge = null) {
  const svg = svgText ? sanitizeSvg(svgText) : null;
  container.replaceChildren();
  if (!svg) {
    container.textContent = "The picture could not be shown.";
    return null;
  }
  fit(svg, maxScale);
  const node = document.importNode(svg, true);
  container.appendChild(node);
  let picked = null;
  if (onPick) {
    node.style.cursor = "pointer";
    node.addEventListener("click", (e) => {
      const info = pickInfo(e.target, node);
      if (!info) return onEnlarge?.();
      if (picked) picked.style.filter = "";
      picked = info.g;
      picked.style.filter = "drop-shadow(0 0 5px #d946ef)";
      onPick(info);
    });
  }
  return node;
}

// ---------------------------------------------------------------- rendering through the General's runner

const cache = new Map();

export async function renderPlantUml(conn, source) {
  if (cache.has(source)) return cache.get(source);
  if (!conn) return { ok: false, error: { message: "Not connected." } };
  let res;
  try {
    res = await conn.request("ops.diagram.render", { source }, 25000);
  } catch {
    return { ok: false, error: { message: "The General's runner did not answer, and it does the rendering. Is it running?" }, transient: true };
  }
  if (cache.size > 80) cache.delete(cache.keys().next().value);
  cache.set(source, res);
  return res;
}

// ---------------------------------------------------------------- the plan as a dependency graph

const STATUS_COLOR = {
  planned: "#E2E8F0",
  assigned: "#BAE6FD",
  in_progress: "#BAE6FD",
  done: "#DDD6FE",
  in_review: "#F5D0FE",
  changes_requested: "#FECDD3",
  needs_rebase: "#FED7AA",
  merged: "#BBF7D0",
  blocked: "#FCA5A5",
  failed: "#FCA5A5",
};
const STATUS_LABEL = { planned: "planned", in_progress: "working", done: "done, awaiting merge", in_review: "waiting for review", changes_requested: "changes requested", needs_rebase: "conflict", merged: "merged", blocked: "blocked", failed: "failed" };

function wrap(text, width) {
  const words = String(text ?? "").replaceAll('"', "'").split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > width && line) {
      lines.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  return lines.join("\\n");
}

export function planToPlantUml(tasks) {
  const list = [...tasks].sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  const safe = (id) => "t_" + String(id).replace(/[^A-Za-z0-9]/g, "_");
  const ids = new Set(list.map((t) => t.id));
  const out = ["@startuml", "left to right direction", "skinparam shadowing false", "skinparam defaultFontName sans-serif", "skinparam rectangle {", "  RoundCorner 14", "  FontSize 12", "}"];
  for (const t of list) {
    const who = t.assignee ? `\\n(${t.assignee})` : "";
    out.push(`rectangle "<b>${t.id}</b>\\n${wrap(t.title, 22)}${who}" as ${safe(t.id)} ${STATUS_COLOR[t.status] ?? STATUS_COLOR.planned}`);
  }
  for (const t of list) for (const d of t.depends_on ?? []) if (ids.has(d)) out.push(`${safe(d)} --> ${safe(t.id)}`);
  const used = [...new Set(list.map((t) => t.status ?? "planned"))];
  out.push("legend right");
  for (const s of used) out.push(`  |<${STATUS_COLOR[s] ?? STATUS_COLOR.planned}> ${STATUS_LABEL[s] ?? s} |`);
  out.push("endlegend", "@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- the Design panel

export class DesignPanel {
  diagrams = new Map(); // id -> { latest, revs: [] }
  state = null;
  selected = null;
  viewRev = null; // an older revision being looked at
  loadedRev = null; // the revision the editor text is based on
  dirty = false;
  shownKey = "";
  pick = null;
  timer = null;

  constructor(deps) {
    this.d = deps; // conn(), onComment(text, ref), onSave(rec), onApprove(revs)
    const $ = (id) => document.getElementById(id);
    this.el = {
      bar: $("designBar"), view: $("designView"), comment: $("designComment"), cText: $("designCommentText"), cTitle: $("designCommentTitle"),
      src: $("designSrc"), text: $("designText"), err: $("designErr"), save: $("designSave"), revs: $("designRevs"), banner: $("designBanner"),
      modal: $("diagramModal"), mBody: $("dmBody"), mTitle: $("dmTitle"),
    };
    $("designCommentSend").addEventListener("click", () => this.sendComment());
    $("designCommentCancel").addEventListener("click", () => this.closeComment());
    this.el.text.addEventListener("input", () => {
      this.dirty = this.el.text.value.trim() !== (this.currentRecord()?.source ?? "").trim();
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.preview(), 600);
    });
    this.el.save.addEventListener("click", () => this.save());
    this.el.revs.addEventListener("change", () => {
      const v = this.el.revs.value;
      this.viewRev = v === "latest" ? null : Number(v);
      this.dirty = false;
      this.loadedRev = null;
      this.draw(true);
    });
    $("dmClose").addEventListener("click", () => this.el.modal.classList.add("hidden"));
    $("designExpand").addEventListener("click", () => this.expand());
    this.el.bar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-diagram]");
      if (b) this.select(b.dataset.diagram);
      if (e.target.closest("#designApprove")) this.approve();
    });
  }

  currentRecord() {
    const d = this.diagrams.get(this.selected);
    if (!d) return null;
    return this.viewRev == null ? d.latest : d.revs.find((r) => r.rev === this.viewRev) ?? d.latest;
  }

  isApproved() {
    if (!this.state?.approved || !this.diagrams.size) return false;
    return [...this.diagrams.values()].every((d) => this.state.revs?.[d.latest.id] === d.latest.rev);
  }

  select(id) {
    if (!this.diagrams.has(id)) return;
    this.selected = id;
    this.viewRev = null;
    this.dirty = false;
    this.loadedRev = null;
    this.closeComment();
    this.draw(true);
  }

  update(diagrams, state) {
    this.diagrams = diagrams;
    this.state = state;
    if (!this.selected || !diagrams.has(this.selected)) this.selected = [...diagrams.keys()][0] ?? null;
    this.draw(false);
  }

  async draw(force) {
    const rec = this.currentRecord();
    this.drawBar();
    if (!rec) {
      this.el.view.innerHTML = '<div class="p-4 text-xs text-slate-500">No diagrams yet. When the requirements are clear the General draws the design here (component, state, sequence), and you can click any element to comment on it.</div>';
      this.el.src.classList.add("hidden");
      this.el.revs.innerHTML = "";
      return;
    }
    this.el.src.classList.remove("hidden");
    const d = this.diagrams.get(this.selected);
    // editor text: follow the latest revision unless the human has unsaved edits
    const behind = this.loadedRev !== null && this.loadedRev !== rec.rev;
    if (this.loadedRev === null || (behind && !this.dirty)) {
      this.el.text.value = rec.source;
      this.loadedRev = rec.rev;
      this.dirty = false;
    }
    this.el.banner.classList.toggle("hidden", !(this.dirty && behind));
    this.el.banner.innerHTML = `${esc(d.latest.by === "user" ? "You" : d.latest.by)} saved revision ${d.latest.rev} while you were editing. <button id="designReload" class="underline">Discard my edits and load it</button>`;
    const reload = document.getElementById("designReload");
    if (reload) reload.onclick = () => { this.dirty = false; this.loadedRev = null; this.draw(true); };
    this.el.revs.innerHTML = [...d.revs].reverse().map((r, i) => `<option value="${i === 0 ? "latest" : r.rev}" ${(this.viewRev == null ? i === 0 : r.rev === this.viewRev) ? "selected" : ""}>rev ${r.rev} · ${r.by === "user" ? "you" : esc(r.by)} · ${fmtTime(r.ts).slice(0, 8)}</option>`).join("");
    const key = `${this.selected}:${rec.rev}:${this.dirty ? this.el.text.value : ""}`;
    if (force || key !== this.shownKey) {
      this.shownKey = key;
      await this.preview(rec);
    }
  }

  drawBar() {
    const items = [...this.diagrams.values()].map((d) => d.latest);
    const approved = this.isApproved();
    const pills = items
      .map((r) => {
        const ok = this.state?.approved && this.state.revs?.[r.id] === r.rev;
        return `<button data-diagram="${esc(r.id)}" class="rounded-full border px-2.5 py-1 text-[11px] ${r.id === this.selected ? "border-fuchsia-400 bg-fuchsia-500/20 text-fuchsia-100" : "border-slate-700 text-slate-300 hover:bg-slate-800"}">${esc(r.title || r.id)} <span class="text-slate-500">r${r.rev}${r.by === "user" ? " you" : ""}</span>${ok ? ' <span class="text-emerald-300">&#10003;</span>' : ""}</button>`;
      })
      .join("");
    this.el.bar.innerHTML = `<div class="flex flex-wrap items-center gap-1.5">${pills || '<span class="text-slate-500">no diagrams</span>'}</div>
      <div class="ml-auto flex items-center gap-2">
        ${items.length ? (approved ? '<span class="rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">design approved</span>' : '<button id="designApprove" class="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500">Approve design</button>') : ""}
      </div>`;
  }

  async preview(rec) {
    const r = rec ?? this.currentRecord();
    const source = this.dirty ? this.el.text.value : r?.source;
    if (!source) return;
    this.el.view.innerHTML = '<div class="p-4 text-xs text-slate-500">drawing…</div>';
    const res = await renderPlantUml(this.d.conn(), source);
    if (source !== (this.dirty ? this.el.text.value : this.currentRecord()?.source)) return; // outdated answer
    this.el.save.disabled = !(this.dirty && res.ok);
    if (!res.ok) {
      const e = res.error;
      this.el.err.textContent = e.line ? `Line ${e.line}: ${e.message}` : e.message;
      this.el.err.classList.remove("hidden");
      this.el.view.innerHTML = `<div class="p-4 text-xs text-rose-300">${esc(e.line ? `Line ${e.line}: ${e.message}` : e.message)}</div>`;
      return;
    }
    this.el.err.classList.add("hidden");
    const host = document.createElement("div");
    host.className = "rounded-md bg-white p-2";
    this.el.view.replaceChildren(host);
    showSvg(host, res.svg, (info) => this.openComment(info), 1.6, () => this.overlay());
    this.lastSvg = res.svg;
  }

  openComment(info) {
    const rec = this.currentRecord();
    this.pick = { diagram: rec.id, rev: rec.rev, what: info.what, id: info.id, label: info.label };
    this.el.cTitle.innerHTML = `Comment on ${esc(info.what)} <b class="text-fuchsia-200">${esc(info.label)}</b> <span class="text-slate-500">in ${esc(rec.title || rec.id)}, revision ${rec.rev}</span>`;
    this.el.comment.classList.remove("hidden");
    this.el.cText.value = "";
    this.el.cText.focus();
  }

  closeComment() {
    this.pick = null;
    this.el.comment.classList.add("hidden");
  }

  sendComment() {
    const text = this.el.cText.value.trim();
    if (!text || !this.pick) return;
    this.d.onComment(text, this.pick);
    this.closeComment();
  }

  save() {
    const rec = this.diagrams.get(this.selected)?.latest;
    if (!rec) return;
    this.d.onSave({ id: rec.id, title: rec.title, kind: rec.kind, source: this.el.text.value.trim() + "\n", baseRev: rec.rev });
    this.dirty = false;
    this.loadedRev = null;
    this.viewRev = null;
  }

  approve() {
    const revs = Object.fromEntries([...this.diagrams.values()].map((d) => [d.latest.id, d.latest.rev]));
    this.d.onApprove(revs);
  }

  overlay() {
    const rec = this.currentRecord();
    if (rec && this.lastSvg) openOverlay(this.lastSvg, `${rec.title || rec.id} · revision ${rec.rev}`);
  }

  async expand() {
    const rec = this.currentRecord();
    if (!rec || !this.lastSvg) return;
    this.el.mTitle.textContent = `${rec.title || rec.id} · revision ${rec.rev}`;
    const host = document.createElement("div");
    host.className = "rounded-md bg-white p-3";
    this.el.mBody.replaceChildren(host);
    showSvg(host, this.lastSvg, (info) => {
      this.el.modal.classList.add("hidden");
      this.openComment(info);
    }, 2);
    this.el.modal.classList.remove("hidden");
  }
}
