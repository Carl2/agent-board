import { markdownToHtml } from "./markdown.js";
import { connect, nsOf } from "./data.js";
import { botRows, canConfigure, pinBot } from "./configure.js";
import { Store, activeAgentsOf, agentColor, agentsOf, edgesOf, esc, fmtTime, isTaskKey, kindColor, signalLabel, stateAt, taskEditable, taskPrompt } from "./model.js";
import { Graph } from "./graph.js";
import { Sequence } from "./sequence.js";
import { renderActivity, shortModel } from "./activity.js";
import { destroyGraph, renderTokenGraph } from "./tokengraph.js";
import { taskStartTimes, taskStats } from "./stats.js";
import { BranchGraph, describeCommit } from "./branches.js";
import { ConfigPanel } from "./config.js";
import { FilesPanel } from "./files.js";
import { PlotsPanel, plotsFromEvents } from "./plots.js";
import { DesignPanel, planToPlantUml, renderPlantUml, showSvg } from "./design.js";

const $ = (id) => document.getElementById(id);
const SETTINGS_KEY = "agentboard.viewer.settings";

const store = new Store();
let pos = 0;
let playing = false;
let playTimer = null;
let conn = null;
let loaded = false;
let loadTimer = null;
let status = { state: "idle" };
let selAgent = null;
let selEvent = null;
let logVersion = -1;
let tab = "chat";
let gitGraph = null;
let unread = 0;
let notice = "";
const agentStatus = new Map();
const registry = new Map();
const projects = new Map();
let activeProject = null;
let activity = [];
const openState = new Map();
let rightTab = "req";
let planMode = "list";
const seenDiagrams = new Set();
let planGraphSource = "";
let planGraphSvg = "";
let autoPlanRev = null;

function entryOnline(e) {
  return !!e && e.online && Date.now() - e.lastSeen < 45000;
}

// Who each agent is and where it runs, from the registry the runners keep up to date.
function infoMap() {
  const m = new Map();
  for (const e of registry.values()) {
    const online = entryOnline(e);
    m.set(e.name, {
      model: shortModel(e.model),
      fullModel: e.model,
      role: e.role,
      provider: e.provider,
      location: e.location,
      host: e.host,
      where: [e.provider, e.location].filter(Boolean).join(" · "),
      online,
      status: online ? e.status : "offline",
    });
  }
  m.set("user", { model: "human", fullModel: "human", role: "you", provider: "browser", location: "this web page", where: "browser · this web page", online: status.state === "connected", status: "idle" });
  return m;
}

function allAgents() {
  return agentsOf(store.events, [...registry.keys()]);
}

let softTimer = null;
function softRefresh() {
  clearTimeout(softTimer);
  softTimer = setTimeout(refresh, 120);
}

function onRegistry(entry, name) {
  if (entry) registry.set(entry.name, entry);
  else registry.delete(name);
  if (tab === "config") configPanel.render({ preserveEditor: true });
  softRefresh();
}

function onActivity(rec) {
  activity.push(rec);
  softRefresh();
}

// Each project has its own chat, boards, signals and tool calls: switching project switches the whole view.
function switchWorkspace() {
  stopPlay();
  store.clear();
  pos = 0;
  loaded = false;
  selAgent = null;
  selEvent = null;
  activity = [];
  gitGraph = null;
  agentStatus.clear();
  openState.clear();
  rightTab = "req";
  autoPlanRev = null;
  seenDiagrams.clear();
  planGraphSource = "";
  planGraphSvg = "";
  designPanel?.update(new Map(), null);
  plotsPanel?.update(new Map());
  filesPanel.loadedFor = null;
  filesPanel.reset();
  notice = "";
  clearTimeout(loadTimer);
  if (conn && activeProject) {
    attachedNs = currentNs();
    conn.attach(attachedNs, { onEvent, onActivity });
    loadTimer = setTimeout(finishLoad, 1500);
  } else if (conn) {
    conn.detach();
  }
  refresh();
}

let attachedNs = null;
const featureRecs = new Map(); // project -> Map(feature name -> record)
const featureActive = new Map(); // project -> active feature name

function currentNs() {
  const recs = featureRecs.get(activeProject);
  const rec = recs?.get(featureActive.get(activeProject)) ?? (recs?.size === 1 ? [...recs.values()][0] : null);
  if (!rec) return nsOf(activeProject);
  return rec.ns ?? `${nsOf(activeProject)}-${rec.name}`;
}

function onProject(key, value) {
  if (key === "_active") {
    if (value !== activeProject) {
      activeProject = value;
      switchWorkspace();
    }
  } else if (key.startsWith("project.")) {
    const name = key.slice(8);
    if (value === null) projects.delete(name);
    else projects.set(name, JSON.parse(value));
  } else if (key.startsWith("featureactive.")) {
    const p = key.slice(14);
    if (value === null) featureActive.delete(p);
    else featureActive.set(p, value);
  } else if (key.startsWith("feature.")) {
    const rest = key.slice(8);
    const [p, ...f] = rest.split(".");
    if (!featureRecs.has(p)) featureRecs.set(p, new Map());
    if (value === null) featureRecs.get(p).delete(f.join("."));
    else featureRecs.get(p).set(f.join("."), JSON.parse(value));
  }
  if (activeProject && attachedNs !== null && currentNs() !== attachedNs) switchWorkspace();
  renderProjects();
}

const graph = new Graph($("graph"), {
  onSelect: (agent) => {
    selAgent = agent;
    refresh();
  },
  onAction: (action, agent) => conn?.ctl(action, agent).catch((e) => {
    notice = `${action} failed: ${e.message}`;
    renderChat();
  }),
});

const tip = $("tip");
const seq = new Sequence($("seq"), {
  onJump: (i) => {
    stopPlay();
    selEvent = store.events[i];
    pos = i + 1;
    refresh();
  },
  onHover: (ev, x, y) => {
    tip.innerHTML = describe(ev, true);
    tip.classList.remove("hidden");
    const left = Math.min(x + 14, window.innerWidth - tip.offsetWidth - 8);
    tip.style.left = left + "px";
    tip.style.top = Math.max(8, y - tip.offsetHeight - 14) + "px";
  },
  onLeave: () => tip.classList.add("hidden"),
});

const branchTip = $("branchTip");
const branchGraph = new BranchGraph($("branchCanvas"), {
  onHover: (c, x, y) => {
    branchTip.innerHTML = describeCommit(c);
    branchTip.classList.remove("hidden");
    branchTip.style.left = Math.min(x + 14, window.innerWidth - branchTip.offsetWidth - 8) + "px";
    branchTip.style.top = Math.max(8, y - branchTip.offsetHeight - 14) + "px";
  },
  onLeave: () => branchTip.classList.add("hidden"),
});

function renderBranches() {
  branchGraph.update(gitGraph, allAgents(), infoMap());
  const g = gitGraph;
  const head = $("branchHeader");
  const table = $("branchTable");
  if (!g || !g.feature) {
    head.innerHTML = '<span class="text-slate-500">No run yet.</span>';
    table.innerHTML = "";
    return;
  }
  const merged = g.branches.filter((b) => b.kind === "bot" && b.merged).length;
  const bots = g.branches.filter((b) => b.kind === "bot").length;
  head.innerHTML = `Feature branch <span class="font-mono text-amber-300">${esc(g.feature)}</span> from <span class="font-mono text-slate-200">${esc(g.base)}</span> &middot; ${merged} of ${bots} bot branches merged${g.delivered ? ' &middot; <span class="rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">delivered to your repo</span>' : ""}
    <span class="ml-2 text-xs text-slate-500">updated ${fmtTime(g.ts).slice(0, 8)} &middot; bots appear here when they push a finished task</span>`;
  const info = infoMap();
  table.innerHTML = `<table class="w-full text-left"><thead class="text-[11px] uppercase tracking-wide text-slate-500"><tr><th class="pb-1 pr-3">Branch</th><th class="pb-1 pr-3">Who</th><th class="pb-1 pr-3">Tip</th><th class="pb-1 pr-3">Commits</th><th class="pb-1">State</th></tr></thead><tbody>${g.branches
    .map((b) => {
      const meta = b.bot ? info.get(b.bot) : null;
      const color = b.kind === "feature" ? "#f59e0b" : b.bot ? agentColor(b.bot, allAgents()) : "#94a3b8";
      const state =
        b.kind === "feature"
          ? `${b.ahead} commit${b.ahead === 1 ? "" : "s"} ahead of ${esc(g.base)}`
          : b.merged
          ? '<span class="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-emerald-300">merged into feature</span>'
          : `<span class="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-amber-300">open, ${b.ahead} commit${b.ahead === 1 ? "" : "s"} not merged</span>`;
      return `<tr class="border-t border-slate-800"><td class="py-1.5 pr-3 font-mono" style="color:${color}">${esc(b.name)}</td><td class="py-1.5 pr-3 text-slate-300">${b.bot ? esc(b.bot) + (meta ? ` <span class="text-slate-500">(${esc(meta.model)})</span>` : "") : "General"}</td><td class="py-1.5 pr-3 font-mono text-slate-400">${esc(b.tip)}</td><td class="py-1.5 pr-3 text-slate-300">${b.ahead}</td><td class="py-1.5">${state}</td></tr>`;
    })
    .join("")}</tbody></table>`;
}

function speed() {
  return Number($("speed").value);
}

function describe(ev, long = false) {
  if (ev.type === "chat") {
    return `<div class="font-semibold" style="color:${kindColor(ev)}">chat &middot; ${esc(ev.from)}${ev.kind !== "message" ? " &middot; " + esc(ev.kind) : ""}</div>
      <div class="text-slate-500">${fmtTime(ev.t)} &middot; chat seq ${ev.seq}</div>
      <div class="mt-1 whitespace-pre-wrap break-words text-slate-300">${esc(ev.text)}</div>`;
  }
  if (ev.type === "signal") {
    const c = kindColor(ev);
    return `<div class="font-semibold" style="color:${c}">${esc(signalLabel(ev))}${ev.verdict ? " &middot; " + esc(ev.verdict) : ""}${ev.dup ? ' <span class="text-amber-300">duplicate</span>' : ""}</div>
      <div class="text-slate-300">${esc(ev.from)} &rarr; ${esc(ev.to)}${ev.task ? " &middot; task " + esc(ev.task) : ""}</div>
      <div class="text-slate-500">${fmtTime(ev.t)} &middot; stream seq ${ev.seq}</div>${long ? `<pre class="mt-1 whitespace-pre-wrap break-all text-slate-400">${esc(ev.raw)}</pre>` : ""}`;
  }
  return `<div class="font-semibold" style="color:${kindColor(ev)}">board write &middot; ${esc(ev.key)}</div>
    <div class="text-slate-500">${fmtTime(ev.t)} &middot; revision ${ev.rev}${ev.op !== "PUT" ? " &middot; " + ev.op : ""}</div>
    <pre class="mt-1 whitespace-pre-wrap break-all text-slate-300">${esc(ev.value.length > 4000 ? ev.value.slice(0, 4000) + "\n… [" + (ev.value.length - 4000) + " more characters]" : ev.value)}</pre>`;
}

function setStatus(s) {
  status = s;
  const dot = $("dot");
  const label = $("status");
  const map = {
    idle: ["bg-slate-600", "not connected", "text-slate-400"],
    connecting: ["bg-amber-400", "connecting…", "text-amber-300"],
    connected: ["bg-emerald-400", "connected", "text-emerald-300"],
    disconnected: ["bg-amber-400", "reconnecting…", "text-amber-300"],
    closed: ["bg-rose-500", "closed", "text-rose-300"],
    error: ["bg-rose-500", "error", "text-rose-300"],
  };
  const [bg, text, fg] = map[s.state] ?? map.idle;
  dot.className = "inline-block size-2 rounded-full " + bg;
  label.className = fg;
  label.textContent = s.error ? `${text}: ${s.error}` : text;
  label.title = s.error ?? "";
  updateLive();
}

function updateLive() {
  const live = status.state === "connected" && pos === store.events.length && loaded;
  $("live").classList.toggle("hidden", !live);
}

function renderTasks(tasks) {
  const el = $("tasks");
  if (!tasks.size) {
    el.innerHTML = '<div class="text-slate-500 text-xs">No task records at this point.</div>';
    return;
  }
  const badge = {
    assigned: "bg-sky-500/15 text-sky-300 border-sky-500/40",
    in_review: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    approved: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    done: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    unresolved: "bg-orange-500/15 text-orange-300 border-orange-500/40",
  };
  el.innerHTML = [...tasks.values()]
    .map((t) => {
      const max = Number(t.max_rounds) || 0;
      const round = Number(t.round) || 0;
      // one pill per automatic round, never more than 12 (max_rounds can be set to anything, so it must not decide the size of the page)
      const used = Number.isFinite(Number(t.auto_rounds)) && t.auto_rounds !== undefined ? Number(t.auto_rounds) : round;
      const pips = Array.from({ length: Math.min(max, 12) }, (_, i) =>
        `<span class="inline-block h-1.5 w-5 rounded-full ${i < used ? (t.status === "unresolved" ? "bg-orange-400" : "bg-sky-400") : "bg-slate-700"}"></span>`).join("");
      return `<div class="rounded-md border border-slate-800 bg-slate-950/60 px-3 py-2">
        <div class="flex items-center justify-between">
          <span class="font-semibold text-sm">${esc(t.id)}</span>
          <span class="rounded-full border px-2 py-0.5 text-[11px] ${badge[t.status] ?? "bg-slate-700/40 text-slate-300 border-slate-600"}">${esc(t.status ?? "?")}</span>
        </div>
        <div class="mt-1.5 flex items-center gap-2 text-[11px] text-slate-400">${pips}<span>round ${round}${max && max <= 12 ? " (automatic " + used + " / " + max + ")" : ""}</span>${diffChip(t)}</div>
      </div>`;
    })
    .join("");
}

function latestBoard(key) {
  for (let i = store.events.length - 1; i >= 0; i--) {
    const e = store.events[i];
    if (e.type === "board" && e.key === key && e.op === "PUT") {
      try {
        return JSON.parse(e.value);
      } catch {
        return null;
      }
    }
  }
  return null;
}

const TASK_BADGE = {
  planned: "bg-slate-700/40 text-slate-300 border-slate-600",
  assigned: "bg-sky-500/15 text-sky-300 border-sky-500/40",
  in_progress: "bg-sky-500/15 text-sky-300 border-sky-500/40",
  done: "bg-violet-500/15 text-violet-300 border-violet-500/40",
  in_review: "bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-500/60",
  changes_requested: "bg-rose-500/15 text-rose-300 border-rose-500/40",
  needs_rebase: "bg-orange-500/15 text-orange-300 border-orange-500/40",
  merged: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  blocked: "bg-red-500/15 text-red-300 border-red-500/40",
  failed: "bg-red-500/15 text-red-300 border-red-500/40",
};
const TASK_LABEL = { done: "done, awaiting merge", in_review: "waiting for your review", needs_rebase: "conflict, rebasing", changes_requested: "changes requested", in_progress: "working" };

// A decision the human already sent for the current round of a task that the General has not acted on yet.
function pendingDecision(task) {
  if (task.status !== "in_review") return null;
  const dec = latestBoard("decision." + task.id);
  if (!dec || dec.round !== (Number(task.round) || 0)) return null;
  return dec;
}

function reviewCount(tasks) {
  return [...tasks.values()].filter((t) => t.status === "in_review" && !pendingDecision(t)).length;
}

// The latest delivery attempt of each unmerged task whose build or tests failed.
function gateFailures(tasks) {
  const out = [];
  for (const t of tasks.values()) {
    if (t.status === "merged") continue;
    const g = latestBoard("gate." + t.id);
    if (g && !g.ok) out.push({ task: t, gate: g });
  }
  return out;
}

function gateDetails(g) {
  return (g.results ?? [])
    .map((r) => `<details ${r.ok ? "" : "open"} class="mb-1 rounded border border-slate-800 bg-slate-950/60"><summary class="cursor-pointer px-2 py-1.5 ${r.ok ? "text-emerald-300" : "text-rose-300"}">${r.ok ? "&#10003;" : "&#10007;"} ${esc(r.step)} <span class="font-mono text-slate-500">${esc(r.cmd)}</span></summary><pre class="max-h-48 overflow-auto whitespace-pre-wrap px-2 pb-2 font-mono text-[11px] text-slate-400">${esc(r.tail)}</pre></details>`)
    .join("");
}

const GATE_HINT = "Either the code is broken, or the command is wrong for this project (wrong folder, a tool that is not on PATH, a missing environment setup). Commands run from the root of the developer's clone. Fix the build command and the test command in the Project tab if they are wrong; the developer then delivers again.";

const gateSeenKey = "agentboard.viewer.gateSeen";
function gateSeen() {
  try {
    return new Set(JSON.parse(localStorage.getItem(gateSeenKey) ?? "[]"));
  } catch {
    return new Set();
  }
}

function showGatePopup(tasks) {
  const fails = gateFailures(tasks);
  const seen = gateSeen();
  const fresh = fails.filter(({ task, gate }) => !seen.has(`${activeProject}:${task.id}:${gate.ts}`));
  if (!fresh.length || !$("gateModal").classList.contains("hidden")) return;
  $("gmTitle").textContent = "⚠ Build or tests failed: nothing to review yet";
  $("gmProject").classList.remove("hidden");
  $("gmBody").innerHTML =
    `<p class="mb-3 text-slate-300">${GATE_HINT}</p>` +
    fresh
      .map(({ task, gate }) => `<div class="mb-3"><div class="mb-1 font-semibold text-slate-200">${esc(task.id)} &middot; ${esc(task.title ?? "")} <span class="font-normal text-slate-500">(${esc(gate.bot)}, ${fmtTime(gate.ts).slice(0, 8)})</span></div>${gateDetails(gate)}</div>`)
      .join("");
  for (const { task, gate } of fresh) seen.add(`${activeProject}:${task.id}:${gate.ts}`);
  localStorage.setItem(gateSeenKey, JSON.stringify([...seen].slice(-200)));
  $("gateModal").classList.remove("hidden");
}

let editingTask = null;
function openTask(task) {
  editingTask = task.id;
  const ok = taskEditable(task);
  $("tmTitle").textContent = `${task.id} · ${task.title ?? ""}`;
  $("tmDesc").value = task.description ?? "";
  $("tmAcc").value = task.acceptance ?? "";
  for (const id of ["tmDesc", "tmAcc", "tmSave"]) $(id).disabled = !ok;
  $("tmLock").classList.toggle("hidden", ok);
  $("tmLock").textContent = `Read-only: the task is "${TASK_LABEL[task.status] ?? task.status}". Editing is only possible while it is planned or sent back for changes.`;
  $("tmPrompt").textContent = taskPrompt(task, latestBoard("feedback." + task.id));
  $("tmErr").classList.add("hidden");
  $("taskModal").classList.remove("hidden");
}

async function saveTask() {
  const task = [...stateAt(store.events, store.events.length).tasks.values()].find((t) => t.id === editingTask);
  if (!task || !taskEditable(task)) return;
  try {
    await conn.saveTask(task.id, { description: $("tmDesc").value, acceptance: $("tmAcc").value });
    $("taskModal").classList.add("hidden");
    editingTask = null;
  } catch (e) {
    $("tmErr").textContent = "Could not save: " + (e.message ?? e);
    $("tmErr").classList.remove("hidden");
  }
}

let cfgState = null;
const currentTask = (id) => stateAt(store.events, store.events.length).tasks.get("task." + id);

function cfgMsg(text, kind) {
  const el = $("cfgMsg");
  el.textContent = text;
  el.className = "mt-2 rounded border p-2 text-xs " + (kind === "ok" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : kind === "warn" ? "border-amber-500/40 bg-amber-500/10 text-amber-200" : "border-rose-500/40 bg-rose-500/10 text-rose-200");
}

async function openConfigure(id) {
  const task = currentTask(id);
  if (!task || !canConfigure(task)) return;
  cfgState = { id, bots: [] };
  $("cfgTitle").textContent = `Configure ${id} · ${task.title ?? ""}`;
  $("cfgBots").innerHTML = '<div class="text-xs text-slate-500">Loading bots…</div>';
  $("cfgMsg").className = "hidden";
  $("cfgModal").classList.remove("hidden");
  try {
    const res = await conn.request("ops.user.bots", { project: activeProject }, 10000);
    if (!res.ok) throw new Error(res.error ?? "refused");
    cfgState.bots = res.bots;
    $("cfgBots").innerHTML = botRows(task, res.bots);
  } catch (e) {
    $("cfgBots").innerHTML = "";
    cfgMsg(`Could not load the bots: ${e.message ?? e}`, "err");
  }
}

async function choosePinBot(name) {
  const task = cfgState && currentTask(cfgState.id);
  if (!task) return;
  cfgMsg("Sending…", "warn");
  const r = await pinBot(conn, activeProject, task, cfgState.bots, name);
  cfgMsg(r.text + (r.warning ? "\n" + r.warning : ""), r.ok ? (r.warning ? "warn" : "ok") : "err");
}

function showTaskGate(task) {
  const gate = latestBoard("gate." + task.id);
  $("gmTitle").textContent = `${task.id} · ${task.title ?? ""} — ${!gate ? "No gate result yet" : gate.ok ? "Build and tests passed" : "Build or tests failed"}`;
  $("gmBody").innerHTML = gate ? gateDetails(gate) || '<p class="text-slate-400">No output was recorded.</p>' : '<p class="text-slate-400">No gate result yet.</p>';
  $("gmProject").classList.toggle("hidden", !gate || !!gate.ok);
  $("gateModal").classList.remove("hidden");
}


// ---- design diagrams

function diagramsFromEvents() {
  const map = new Map();
  let state = null;
  for (const ev of store.events) {
    if (ev.type !== "board" || ev.op !== "PUT") continue;
    if (ev.key.startsWith("diagram.")) {
      try {
        const rec = JSON.parse(ev.value);
        const d = map.get(rec.id) ?? { latest: rec, revs: [] };
        d.revs.push(rec);
        d.latest = rec;
        map.set(rec.id, d);
      } catch {
        /* ignore */
      }
    } else if (ev.key === "design.state") {
      try {
        state = JSON.parse(ev.value);
      } catch {
        /* ignore */
      }
    }
  }
  return { map, state };
}

let currentDiagrams = new Map();

function diagramTitle(id) {
  return currentDiagrams.get(id)?.latest.title || id;
}

// [[diagram:id]] in a message becomes a button that opens that diagram
function withDiagramLinks(escaped) {
  escaped = escaped.replace(/cd \/\S+ (?:&amp;&amp;|&&) git [a-z]+(?: [^\s<]+)+/g, (cmd) => `${cmd}<button data-copy="${cmd.replace(/&amp;/g, "&").replace(/"/g, "&quot;")}" class="ml-1 rounded border border-slate-500/50 px-1.5 py-0.5 text-[11px] text-slate-200 hover:bg-slate-500/20">Copy</button>`);
  return escaped.replace(/\[\[diagram:([A-Za-z0-9_-]+)\]\]/g, (_, id) => `<button data-open-diagram="${id}" class="mx-0.5 rounded-full border border-fuchsia-500/50 bg-fuchsia-500/10 px-2 py-0.5 text-[11px] text-fuchsia-200 hover:bg-fuchsia-500/20">&#128208; ${esc(diagramTitle(id))}</button>`);
}

const designPanel = new DesignPanel({
  conn: () => conn,
  onComment: (text, ref) => sendText(text, ref),
  onSave: (rec) => conn.saveDiagram(rec).catch((e) => { notice = "could not save the diagram: " + e.message; renderChat(); }),
  onApprove: (revs) => conn.approveDesign({ revs }).catch((e) => { notice = "could not approve: " + e.message; renderChat(); }),
});

const plotsPanel = new PlotsPanel({
  conn: () => conn,
  onComment: (text, ref) => sendText(text, ref),
  onSave: (rec) => conn.savePlot(rec).catch((e) => { notice = "could not save the plot: " + e.message; renderChat(); }),
  notify: (text) => { notice = text; renderChat(); },
});

const configPanel = new ConfigPanel({
  root: document.getElementById("viewConfig"),
  conn: () => conn,
  renderGraph: renderTokenGraph,
  destroyGraph,
  graphData: () => {
    const activityByAgent = new Map();
    for (const rec of activity) {
      if (!activityByAgent.has(rec.agent)) activityByAgent.set(rec.agent, []);
      activityByAgent.get(rec.agent).push(rec);
    }
    const byAgent = (recs) => {
      const m = new Map();
      for (const r of recs) m.set(r.agent, [...(m.get(r.agent) ?? []), r]);
      return m;
    };
    const base = nsOf(activeProject);
    const recs = [...(featureRecs.get(activeProject)?.values() ?? [])];
    const nsFor = (r) => r.ns ?? `${base}-${r.name}`;
    const ns = currentNs();
    const cur = recs.find((r) => nsFor(r) === ns)?.name ?? "";
    const entries = async () => {
      const disk = new Map(recs.map((r) => [nsFor(r), r.name]));
      const all = new Map(disk);
      try {
        for (const n of await conn.listActivityNs()) if (n.startsWith(base + "-") && !all.has(n)) all.set(n, n.slice(base.length + 1));
      } catch (err) {
        console.error("listActivityNs", err);
        throw new Error(`Cannot list features: ${err.message}`);
      }
      return [...all].map(([n, name]) => ({ ns: n, name, onDisk: disk.has(n) }));
    };
    return {
      activityByAgent,
      events: store.events,
      current: cur,
      features: async () => (await entries()).map((e) => e.name).sort(),
      loadFeature: async (name) => {
        const e = (await entries()).find((x) => x.name === name);
        return e ? byAgent(await conn.loadActivity(e.ns)) : new Map();
      },
      loadAll: async () => {
        const es = await entries();
        const res = await Promise.all(es.map(async (e) => [e.name, await conn.loadActivity(e.ns).catch((err) => { console.error("loadActivity", e.ns, err); throw new Error(`Failed to load ${e.name}: ${err.message}`); })]));
        return { byFeature: new Map(res), onDisk: es.filter((e) => e.onDisk).map((e) => e.name) };
      },
    };
  },
  busy: () => [...registry.values()].filter((e) => entryOnline(e) && e.status && e.status !== "idle").map((e) => e.name),
});

const filesPanel = new FilesPanel({
  conn: () => conn,
  project: () => activeProject,
  defaultRef: () => projects.get(activeProject)?.base,
  onComment: (text, ref) => sendText(text, ref),
});

function diffChip(t) {
  if (t.owner !== "developer") return "";
  const level = ["trivial", "easy"].includes(t.difficulty) ? t.difficulty : "hard";
  const style = { trivial: "bg-slate-500/25 text-slate-300", easy: "bg-teal-500/20 text-teal-300", hard: "bg-violet-500/20 text-violet-300" }[level];
  const hint = { trivial: "trivial: the cheapest bot takes it", easy: "easy: the cheaper bots take it", hard: "hard: only the strongest bot takes it" }[level];
  return ` <span title="${hint}" class="rounded px-1.5 py-0.5 text-[10px] ${style}">${level}</span>`;
}

function refChip(ref, mine) {
  const cls = "rounded-full border border-fuchsia-500/50 bg-fuchsia-500/10 px-2 py-0.5 text-[11px] text-fuchsia-200 hover:bg-fuchsia-500/20";
  if (ref.file) {
    const where = ref.end_line && ref.end_line !== ref.line ? `${ref.line}-${ref.end_line}` : ref.line;
    return `<div class="mb-1 ${mine ? "text-right" : ""}"><button data-open-file="${esc(JSON.stringify(ref))}" class="${cls}">&#128196; ${esc(ref.file.split("/").pop())}:${esc(where)} <span class="text-fuchsia-300/60">${esc((ref.commit || "").slice(0, 7))}</span></button></div>`;
  }
  if (ref.plot) return `<div class="mb-1 ${mine ? "text-right" : ""}"><button data-open-plot="${esc(ref.plot)}" class="${cls}">&#128202; ${esc(ref.label ?? ref.plot)} <span class="text-fuchsia-300/60">r${esc(ref.rev)}</span></button></div>`;
  return `<div class="mb-1 ${mine ? "text-right" : ""}"><button data-open-diagram="${esc(ref.diagram)}" class="${cls}">&#128208; ${esc(diagramTitle(ref.diagram))} &rsaquo; ${esc(ref.label ?? ref.id)} <span class="text-fuchsia-300/60">r${esc(ref.rev)}</span></button></div>`;
}

function openFileRef(ref) {
  setTab("files");
  filesPanel.openAt(ref);
}

function openDiagram(id) {
  rightTab = "design";
  designPanel.select(id);
  renderChat();
}

function openPlot(id) {
  rightTab = "plots";
  plotsPanel.select(id);
  renderChat();
}

async function drawPlanGraph(list) {
  const host = document.getElementById("planGraphHost");
  if (!host) return;
  const source = planToPlantUml(list);
  if (source === planGraphSource && planGraphSvg) {
    showSvg(host, planGraphSvg, null);
    return;
  }
  const res = await renderPlantUml(conn, source);
  if (!res.ok) {
    host.textContent = res.error.message;
    return;
  }
  planGraphSource = source;
  planGraphSvg = res.svg;
  const now = document.getElementById("planGraphHost");
  if (now) showSvg(now, res.svg, null);
}

let globalDiffCmd = null;
const extDiff = new Map(); // task id -> { running } | { edited, error }
const extDiffOn = () => localStorage.getItem("agentboard.viewer.extdiff") !== "0";
const effectiveDiffCmd = () => (projects.get(activeProject)?.external_diff_cmd ?? "").trim() || (globalDiffCmd ?? "");

async function loadGlobalDiffCmd() {
  if (!conn) return;
  try {
    const r = await conn.request("ops.tools.get", {}, 10000);
    if (r.ok) globalDiffCmd = (r.external_diff_cmd ?? "").trim();
  } catch {}
  refresh();
}

async function startExternalReview(id) {
  extDiff.set(id, { running: true });
  refresh();
  let r;
  try {
    r = await conn.request("ops.tools.review", { project: activeProject, task: id }, 24 * 3600 * 1000);
  } catch (e) {
    r = { ok: false, error: String(e.message ?? e) };
  }
  extDiff.set(id, r.ok ? { edited: r.edited ?? 0 } : { error: r.error ?? "failed" });
  refresh();
  if (r.ok) openReview(id);
}

function renderPlan(tasks) {
  if (globalDiffCmd === null && conn) { globalDiffCmd = ""; loadGlobalDiffCmd(); }
  const list = [...tasks.values()].sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  const toReview = reviewCount(tasks);
  $("planCount").innerHTML = list.length ? `(${list.length})${toReview ? ` <span class="rounded-full bg-fuchsia-500 px-1.5 text-[10px] font-bold text-white">${toReview} to review</span>` : ""}` : "";
  const box = $("planBox");
  if (!list.length) {
    box.innerHTML = '<div class="p-1 text-xs text-slate-500">No plan yet. The General writes the plan here when the requirements are complete.</div>';
    return;
  }
  const info = infoMap();
  const run = latestBoard("run");
  const activityByAgent = new Map();
  for (const rec of activity) {
    if (!activityByAgent.has(rec.agent)) activityByAgent.set(rec.agent, []);
    activityByAgent.get(rec.agent).push(rec);
  }
  const stats = taskStats(list, activityByAgent, taskStartTimes(store.events));
  // The plan is redrawn on streamed activity; preserve expanded breakdowns.
  for (const details of box.querySelectorAll("details[data-task-stats]")) {
    openState.set("task-stats:" + details.dataset.taskStats, details.open);
  }
  const toggle = `<div class="mb-2 flex gap-1 text-[11px]"><button data-planmode="list" class="rounded px-2 py-1 ${planMode === "list" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800"}">List</button><button data-planmode="graph" class="rounded px-2 py-1 ${planMode === "graph" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800"}">Graph</button></div>`;
  const proj = projects.get(activeProject);
  const ownerColor = { developer: "text-sky-300", reviewer: "text-rose-300", general: "text-amber-300" };
  const runBox = run
    ? `<div class="mb-2 rounded-md border ${run.status === "delivered" ? "border-emerald-500/50 bg-emerald-500/10" : "border-slate-700 bg-slate-950/60"} p-2.5 text-[11px]">
        <div class="text-slate-300">Feature branch <span class="font-mono text-slate-100">${esc(run.feature)}</span> &middot; review each task: <b>${run.review ? "yes" : "no"}</b> &middot; ${esc(run.status)}</div>
        ${run.status === "delivered" ? `<div class="mt-1 text-emerald-200">Delivered into your repo. Your working tree was not touched. To merge it yourself:</div><pre class="mt-1 rounded bg-slate-950 px-2 py-1 font-mono text-slate-200">cd ${esc(proj?.repo ?? "<repo>")} &amp;&amp; git merge ${esc(run.feature)}</pre><button data-copy="${esc(`cd ${proj?.repo ?? "<repo>"} && git merge ${run.feature}`)}" class="mt-1 rounded border border-slate-500/50 px-1.5 py-0.5 text-[11px] text-slate-200 hover:bg-slate-500/20">Copy</button>` : ""}
      </div>`
    : "";
  const gateBox = gateFailures(tasks)
    .map(({ task, gate }) => `<div class="mb-2 rounded-md border border-rose-500/50 bg-rose-500/10 p-2.5 text-[11px]">
        <div class="font-semibold text-rose-300">&#9888; ${esc(task.id)}: build or tests failed, so it cannot be reviewed yet</div>
        <div class="mt-1 text-slate-300">${GATE_HINT}</div>
        <div class="mt-2">${gateDetails(gate)}</div>
        <button data-gate-project class="mt-1 rounded bg-sky-600 px-2.5 py-1 font-semibold text-white hover:bg-sky-500">Open the Project tab</button>
      </div>`)
    .join("");
  if (planMode === "graph") {
    box.innerHTML = runBox + gateBox + toggle + '<div id="planGraphHost" class="rounded-md bg-white p-2 text-xs text-slate-500">drawing…</div>';
    drawPlanGraph(list);
    return;
  }
  box.innerHTML =
    runBox +
    gateBox +
    toggle +
    list
      .map((t) => {
        const deps = Array.isArray(t.depends_on) && t.depends_on.length ? `after ${t.depends_on.map(esc).join(", ")}` : "can start right away";
        const pinnedName = t.pinned_bot && String(t.pinned_bot);
        const pin = pinnedName && t.status !== "merged" ? ` <span class="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-300">[pinned bot ${esc(pinnedName[0].toUpperCase() + pinnedName.slice(1))}]</span>` : "";
        const owns = Array.isArray(t.owns) && t.owns.length ? t.owns.map((o) => `<span class="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">${esc(o)}</span>`).join(" ") : "";
        const bot = t.assignee ? info.get(t.assignee) : null;
        const assignee = t.assignee ? ` &middot; <span class="text-slate-200">${esc(t.assignee)}</span>${bot ? ` <span class="text-slate-500">(${esc(bot.model)})</span>` : ""}` : "";
        const max = Number(t.max_rounds) || 0;
        const round = Number(t.round) || 0;
        const hasReview = !!latestBoard("review." + t.id);
        const gate = latestBoard("gate." + t.id);
        const gateLabel = !gate ? "No gate result yet" : gate.ok ? "Build and tests passed" : "Build or tests failed";
        const gateColor = !gate ? "bg-slate-500" : gate.ok ? "bg-emerald-500" : "bg-rose-500";
        const pending = pendingDecision(t);
        const tokens = stats[t.id];
        const fmt = (n) => n.toLocaleString("en-US");
        const cost = "$" + tokens.cost.toFixed(4);
        const stale = pending && Date.now() - pending.ts > 60000;
        const ext = extDiff.get(t.id);
        const extBox = t.status === "in_review" && effectiveDiffCmd() ? `<label class="flex items-center gap-1 text-[11px] text-slate-300"><input type="checkbox" data-extdiff ${extDiffOn() ? "checked" : ""}>External diff</label>` : "";
        const extNote = ext?.running ? `<span class="text-[11px] text-amber-300">Waiting for the external diff tool to exit…</span>` : ext?.error ? `<span class="text-[11px] text-rose-300">${esc(ext.error)}</span>` : ext ? `<span class="text-[11px] text-emerald-300">${ext.edited ? `${ext.edited} file${ext.edited === 1 ? "" : "s"} edited by you` : "no edits"}</span>` : "";
        const reviewBtn = pending && !stale
          ? `<span class="text-[11px] text-slate-400">${pending.decision === "approved" ? "Approved: the General is merging…" : "Changes requested: sent to the developer…"}</span>`
          : t.status === "in_review"
          ? `<button data-review="${esc(t.id)}" class="rounded bg-fuchsia-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-fuchsia-500">${stale ? "Send decision again" : "Review"}</button>`
          : hasReview
          ? `<button data-review="${esc(t.id)}" class="rounded px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800">View diff</button>`
          : "";
        return `<div class="mb-2 rounded-md border ${t.status === "in_review" && !pending ? "border-fuchsia-500/60" : "border-slate-800"} bg-slate-950/60 p-2.5">
          <div class="flex items-start gap-2">
            <span class="rounded bg-slate-800 px-1.5 py-0.5 text-xs font-semibold">${esc(t.id)}</span>
            <button type="button" data-task="${esc(t.id)}" class="flex-1 text-left text-sm leading-snug hover:underline">${esc(t.title ?? "")}</button>
            <button type="button" data-gate="${esc(t.id)}" title="${gateLabel}" aria-label="${esc(t.id)}: ${gateLabel}" class="mt-1 size-4 shrink-0 rounded-sm ${gateColor} hover:ring-2 hover:ring-white focus-visible:ring-2 focus-visible:ring-white"></button>
            <span class="shrink-0 rounded-full border px-2 py-0.5 text-[11px] ${TASK_BADGE[t.status] ?? TASK_BADGE.planned}">${esc(pending ? "decision sent" : TASK_LABEL[t.status] ?? t.status ?? "planned")}</span>
          </div>
          <div class="mt-1 text-[11px] text-slate-500"><span class="${ownerColor[t.owner] ?? "text-slate-300"}">${esc(t.owner ?? "?")}</span>${diffChip(t)}${assignee} &middot; ${deps}${pin}${t.branch ? ` &middot; <span class="font-mono text-slate-400">${esc(t.branch)}</span>` : ""}${t.merged ? ` &middot; merged <span class="font-mono text-emerald-300">${esc(t.merged)}</span>` : ""}${round > 0 ? ` &middot; round ${round}${max && max <= 12 ? "/" + max : ""}` : ""}</div>
          <details data-task-stats="${esc(t.id)}"${openState.get("task-stats:" + t.id) ? " open" : ""} class="mt-1 text-[11px] text-slate-400">
            <summary class="cursor-pointer">${fmt(tokens.input)} in / ${fmt(tokens.output)} out / ${fmt(tokens.cacheRead + tokens.cacheWrite)} cache &middot; ${cost}</summary>
            <div class="mt-1 text-slate-500">Input: ${fmt(tokens.input)} &middot; Output: ${fmt(tokens.output)} &middot; Cache read: ${fmt(tokens.cacheRead)} &middot; Cache write: ${fmt(tokens.cacheWrite)} &middot; Reasoning: ${fmt(tokens.reasoning)} &middot; Cost: ${cost}</div>
          </details>
          ${owns ? `<div class="mt-1.5 flex flex-wrap gap-1">${owns}</div>` : ""}
          ${reviewBtn || canConfigure(t) ? `<div class="mt-2 flex items-center justify-end gap-2">${t.status === "in_review" && !pending ? extNote + extBox : ""}${canConfigure(t) ? `<button type="button" data-configure="${esc(t.id)}" class="rounded px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800">Configure</button>` : ""}${reviewBtn}</div>` : ""}
        </div>`;
      })
      .join("");
}

function renderDetail() {
  const el = $("detail");
  const parts = [];
  if (selEvent) {
    parts.push(`<div class="rounded-md border border-slate-800 bg-slate-950/60 p-2">${describe(selEvent, true)}</div>`);
  }
  if (selAgent) {
    const state = stateAt(store.events, pos);
    const board = state.boards.get(selAgent);
    const meta = infoMap().get(selAgent);
    const color = agentColor(selAgent, allAgents());
    const revs = store.events.map((ev, i) => ({ ev, i })).filter((x) => x.ev.type === "board" && x.ev.key === selAgent);
    const light = !meta?.online ? "bg-slate-600" : meta.status !== "idle" ? "bg-amber-400" : "bg-emerald-400";
    const statusText = !meta ? "" : !meta.online ? "offline (its runner is not running)" : meta.status === "idle" ? "online, idle" : meta.status;
    const header = meta
      ? `<div class="mb-2 rounded-md border border-slate-800 bg-slate-950/60 p-2">
          <div class="flex items-center gap-2"><span class="inline-block size-2.5 rounded-full" style="background:${color}"></span><b class="text-sm">${esc(selAgent)}</b>
            <span class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">${esc(meta.role)}</span>
            <span class="ml-auto flex items-center gap-1.5 text-[11px] text-slate-400"><i class="inline-block size-2 rounded-full ${light}"></i>${esc(statusText)}</span></div>
          <div class="mt-1 font-mono text-[11px]" style="color:${color}">${esc(meta.fullModel)}</div>
          <div class="text-[11px] text-slate-400">${esc(meta.where)}${meta.host ? " &middot; host " + esc(meta.host) : ""}</div>
        </div>`
      : `<div class="mb-1 font-semibold" style="color:${color}">${esc(selAgent)}</div>`;
    const recs = activity.filter((x) => x.agent === selAgent);
    const isBot = meta && selAgent !== "user";
    parts.push(`<div class="${selEvent ? "mt-2" : ""}">
      ${header}
      <details data-id="board:${esc(selAgent)}"${openState.get("board:" + selAgent) === false ? "" : " open"} class="mb-2 rounded-md border border-slate-800 bg-slate-950/60">
        <summary class="cursor-pointer px-2 py-1.5 font-medium text-slate-200">Board <span class="text-slate-500">${board ? `${board.label ?? "rev"} ${board.rev}` : "empty"}</span></summary>
        <pre class="whitespace-pre-wrap break-words px-2 pb-2 text-slate-300">${board ? esc(board.value) : "(empty at this point)"}</pre>
        ${revs.length ? `<div class="border-t border-slate-800 px-1 py-1">${revs.map(({ ev, i }) => `<button data-jump="${i}" class="block w-full truncate rounded px-1.5 py-0.5 text-left hover:bg-slate-800 ${i < pos ? "text-slate-300" : "text-slate-600"}">${fmtTime(ev.t)} &nbsp;rev ${ev.rev}&nbsp; ${esc(ev.value.replaceAll("\n", " "))}</button>`).join("")}</div>` : ""}
      </details>
      ${isBot ? `<div class="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Activity <span class="font-normal normal-case text-slate-500">(${recs.filter((r) => r.kind === "tool").length} tool calls)</span></div>${renderActivity(recs, openState)}` : ""}
    </div>`);
  }
  el.innerHTML = parts.join("") || '<div class="text-slate-500">Click an agent card, a marker in the timeline, or a log row.</div>';
}

function renderLog() {
  const el = $("log");
  if (logVersion !== store.version) {
    logVersion = store.version;
    el.innerHTML = store.events
      .map((ev, i) => {
        const c = kindColor(ev);
        const text =
          ev.type === "chat"
            ? `<span class="font-medium">&#128172; ${esc(ev.from)}</span> <span class="text-slate-400">${esc(ev.text.replaceAll("\n", " ").slice(0, 60))}</span>`
            : ev.type === "signal"
            ? `<span class="font-medium">${esc(ev.from)} &rarr; ${esc(ev.to)}</span> <span style="color:${c}">${esc(signalLabel(ev))}</span>${ev.verdict ? ` <span class="text-slate-400">${esc(ev.verdict)}</span>` : ""}${ev.dup ? ' <span class="rounded bg-amber-500/20 px-1 text-amber-300">dup</span>' : ""}`
            : ev.key === "run"
            ? `<span class="font-medium">&#9670; run</span> <span class="text-slate-400">${esc((() => { try { const r = JSON.parse(ev.value); return `${r.status} on ${r.feature}`; } catch { return ""; } })())}</span>`
            : ev.key.startsWith("diagram.")
            ? `<span class="font-medium">&#9670; diagram</span> <span class="text-slate-400">${esc(ev.key.slice(8))} ${esc((() => { try { const r = JSON.parse(ev.value); return `rev ${r.rev} by ${r.by === "user" ? "you" : r.by}`; } catch { return ""; } })())}</span>`
            : ev.key === "design.state"
            ? `<span class="font-medium">&#9670; design</span> <span class="text-slate-400">${ev.value.includes('"approved": true') || ev.value.includes('"approved":true') ? "approved" : "needs a look"}</span>`
            : ev.key.startsWith("review.") || ev.key.startsWith("gate.") || ev.key.startsWith("feedback.") || ev.key.startsWith("decision.")
            ? `<span class="font-medium">&#9670; ${esc(ev.key.split(".")[0])}</span> <span class="text-slate-400">${esc(ev.key.split(".")[1])}</span>`
            : ev.key === "spec.state"
            ? `<span class="font-medium">&#9670; spec</span> <span class="text-slate-400">${ev.value.includes('"ready": true') || ev.value.includes('"ready":true') ? "marked ready" : "back to draft"}</span>`
            : `<span class="font-medium">&#9670; ${esc(ev.key)}</span> <span class="text-slate-500">rev ${ev.rev}</span> <span class="text-slate-400">${esc(ev.value.replaceAll("\n", " ").slice(0, 48))}</span>`;
        return `<div data-jump="${i}" data-row="${i}" class="flex cursor-pointer items-baseline gap-2 truncate rounded px-2 py-1 hover:bg-slate-800">
          <span class="text-slate-500 tabular-nums">${fmtTime(ev.t).slice(0, 8)}</span>${text}</div>`;
      })
      .join("");
  }
  let current = null;
  for (const row of el.children) {
    const i = Number(row.dataset.row);
    row.classList.toggle("opacity-35", i >= pos);
    row.classList.toggle("bg-slate-800", i === pos - 1);
    if (i === pos - 1) current = row;
  }
  if (current) {
    const top = current.offsetTop - el.offsetTop;
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - el.clientHeight / 2;
  }
}

function stoppedAgents(events) {
  const latest = new Map();
  for (const e of events) {
    const m = e.type === "board" && /^agent\.(.+)\.state$/.exec(e.key);
    if (m) latest.set(m[1], e.op === "PUT" ? e.value : "");
  }
  const out = new Set();
  for (const [n, v] of latest) {
    let stopped = v.trim() === "stopped";
    try {
      stopped = stopped || JSON.parse(v)?.stopped === true || JSON.parse(v) === "stopped";
    } catch {
      /* plain text */
    }
    if (stopped) out.add(n);
  }
  return out;
}

function refresh() {
  const events = store.events;
  pos = Math.max(0, Math.min(pos, events.length));
  const agents = allAgents();
  const state = stateAt(events, pos);
  const info = infoMap();
  // The General keeps its requirements in the "spec" board; show that on its card when it has no board of its own.
  const cardBoards = new Map(state.boards);
  if (!cardBoards.has("general") && cardBoards.has("spec")) cardBoards.set("general", { ...cardBoards.get("spec"), label: "spec" });
  graph.update({ agents: activeAgentsOf(events, [...registry.keys()]), edges: edgesOf(events), boards: cardBoards, selected: selAgent, info, stopped: stoppedAgents(events) });
  seq.update({ events, agents, pos, info });
  renderTasks(state.tasks);
  const planTasks = stateAt(events, events.length).tasks;
  renderPlan(planTasks);
  showGatePopup(planTasks);
  renderProjects();
  renderBranches();
  const dg = diagramsFromEvents();
  currentDiagrams = dg.map;
  for (const id of dg.map.keys()) {
    if (!seenDiagrams.has(id)) {
      seenDiagrams.add(id);
      if (loaded) {
        rightTab = "design";
        designPanel.selected = id;
      }
    }
  }
  designPanel.update(dg.map, dg.state);
  const pl = plotsFromEvents(store.events);
  plotsPanel.update(pl);
  $("plotsCount").textContent = pl.size ? `(${pl.size})` : "";
  $("designCount").textContent = dg.map.size ? `(${dg.map.size})` : "";
  renderDetail();
  renderLog();
  renderChat();
  const slider = $("slider");
  slider.max = events.length;
  slider.value = pos;
  $("posLabel").textContent = `${pos} / ${events.length}`;
  $("play").textContent = playing ? "Pause" : "Play";
  updateLive();
}

function animate(ev) {
  if (!ev) return;
  const dur = Math.max(300, 900 / speed());
  if (ev.type === "signal") graph.launch(ev, dur);
  else if (ev.type === "chat") graph.flash(ev.from, kindColor(ev));
  else if (!isTaskKey(ev.key)) graph.flash(ev.key, kindColor(ev));
}

function stopPlay() {
  playing = false;
  clearTimeout(playTimer);
}

function tick() {
  if (!playing) return;
  if (pos >= store.events.length) {
    stopPlay();
    refresh();
    return;
  }
  pos++;
  const ev = store.events[pos - 1];
  refresh();
  animate(ev);
  playTimer = setTimeout(tick, (ev.type === "signal" ? 1100 : 600) / speed());
}

function startPlay() {
  if (pos >= store.events.length) pos = 0;
  playing = true;
  tick();
}

function onEvent(ev) {
  if (ev.type === "board" && ev.key === "git.graph") {
    // The branch graph is a live view of the General's clone, not part of the replayable history.
    try {
      gitGraph = ev.op === "PUT" ? JSON.parse(ev.value) : null;
    } catch {
      gitGraph = null;
    }
    renderBranches();
    return;
  }
  if (ev.type === "chat" && ev.kind === "status") {
    // Activity pings from the runner; shown as an indicator, not part of the replayable history.
    agentStatus.set(ev.from, ev);
    renderChat();
    return;
  }
  const idx = store.add(ev);
  if (idx < 0) return;
  if (loaded && ev.type === "chat" && ev.from !== "user" && tab !== "chat") {
    unread++;
    updateBadge();
  }
  if (!loaded) {
    pos = store.events.length;
    clearTimeout(loadTimer);
    loadTimer = setTimeout(finishLoad, 600);
    refresh();
    return;
  }
  const wasTail = pos === store.events.length - 1;
  if (wasTail && !playing) {
    pos = store.events.length;
    refresh();
    if (idx === store.events.length - 1) animate(ev);
  } else {
    if (idx < pos) pos++;
    refresh();
  }
}

function finishLoad() {
  loaded = true;
  pos = store.events.length;
  refresh();
}

async function doConnect() {
  const cfg = { url: $("url").value.trim() };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg));
  stopPlay();
  if (conn) await conn.close();
  conn = null;
  activeProject = null;
  registry.clear();
  projects.clear();
  featureRecs.clear();
  featureActive.clear();
  switchWorkspace();
  try {
    conn = await connect({ ...cfg, onStatus: setStatus, onNotice: (t) => { notice = t; renderChat(); }, onRegistry, onProject });
  } catch (e) {
    setStatus({ state: "error", error: e.message });
  }
}

// The right-hand panel (Requirements, Design, Plan) is 40% of the page by default; drag the bar to change it. The choice is remembered.
const PANE_KEY = "agentboard.viewer.rightPercent";
function setupSplitter() {
  const pane = $("rightPane");
  const bar = $("splitter");
  const apply = (percent) => {
    pane.style.width = `${Math.max(20, Math.min(75, percent))}%`;
  };
  const saved = Number(localStorage.getItem(PANE_KEY));
  if (saved) apply(saved);
  const total = () => pane.parentElement.clientWidth;
  bar.addEventListener("pointerdown", (e) => {
    bar.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const right = pane.parentElement.getBoundingClientRect().right - 12;
      apply(((right - ev.clientX) / total()) * 100);
    };
    const up = () => {
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", up);
      localStorage.setItem(PANE_KEY, String(Math.round(Number.parseFloat(pane.style.width))));
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", up);
  });
  bar.addEventListener("dblclick", () => {
    apply(40);
    localStorage.removeItem(PANE_KEY);
  });
}

function setTab(next) {
  tab = next;
  $("viewBoard").classList.toggle("hidden", tab !== "board");
  $("viewChat").classList.toggle("hidden", tab !== "chat");
  $("viewProject").classList.toggle("hidden", tab !== "project");
  $("viewBranches").classList.toggle("hidden", tab !== "branches");
  $("viewFiles").classList.toggle("hidden", tab !== "files");
  $("viewConfig").classList.toggle("hidden", tab !== "config");
  const on = "rounded-md bg-slate-700 px-3 py-1 font-medium text-white";
  const off = "rounded-md px-3 py-1 font-medium text-slate-300 hover:bg-slate-800";
  $("tabBoard").className = tab === "board" ? on : off;
  $("tabChat").className = "relative " + (tab === "chat" ? on : off);
  $("tabProject").className = tab === "project" ? on : off;
  $("tabBranches").className = tab === "branches" ? on : off;
  $("tabFiles").className = tab === "files" ? on : off;
  $("tabConfig").className = tab === "config" ? on : off;
  if (tab === "config") configPanel.show();
  if (tab === "files") filesPanel.show();
  if (tab === "chat") {
    unread = 0;
    $("chatInput").focus();
    const log = $("chatLog");
    log.scrollTop = log.scrollHeight;
  }
  updateBadge();
  refresh();
}

function updateBadge() {
  const b = $("chatBadge");
  b.textContent = unread;
  b.classList.toggle("hidden", unread === 0);
}

function chatState() {
  const msgs = store.events.filter((e) => e.type === "chat");
  // The current request is the session of the user's latest message, unless Execute was already pressed for it.
  const lastUser = [...msgs].reverse().find((m) => m.from === "user" && m.kind === "message");
  // Once the run has actually started, the request is finished and the next message starts a new one.
  // If Execute was pressed but no run started (for example the runner was broken), Execute can be pressed again.
  const runStarted = store.events.some((e) => e.type === "board" && e.key === "run" && e.op === "PUT");
  const executes = lastUser ? msgs.filter((m) => m.kind === "execute" && m.session === lastUser.session && m.t >= lastUser.t) : [];
  const executed = executes.length > 0 && runStarted;
  const current = lastUser && !executed ? lastUser.session : null;
  const mine = msgs.filter((m) => m.from === "user" && m.kind === "message" && current && m.session === current);
  const last = msgs[msgs.length - 1];
  let spec = null;
  let specState = null;
  for (const ev of store.events) {
    if (ev.type !== "board" || ev.op !== "PUT") continue;
    if (ev.key === "spec") spec = ev;
    else if (ev.key === "spec.state") {
      try {
        specState = JSON.parse(ev.value);
      } catch {
        /* ignore */
      }
    }
  }
  const ready = !!(spec && specState && specState.ready && specState.spec_rev === spec.rev);
  return { msgs, mine, current, executes: executes.length, last, spec, ready, waiting: last && last.from !== "user" && last.kind === "question" };
}

$("chatBugfix").addEventListener("change", renderChat);

function setChatTint() {
  const on = $("chatBugfix").checked;
  for (const id of ["chatLog", "chatForm", "chatStatus"]) $(id).classList.toggle("chat-bugfix", on);
}

function renderChat() {
  const { msgs, mine, last, spec, ready: specReady, waiting } = chatState();
  const info = infoMap();
  const log = $("chatLog");
  setChatTint();
  const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.innerHTML = msgs.length
    ? msgs
        .map((m) => {
          if (m.kind === "decision") {
            return `<div class="self-center rounded-full border ${m.text.startsWith("Approved") ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : m.text.startsWith("Edited diagram") ? "border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-300" : "border-rose-500/40 bg-rose-500/10 text-rose-300"} px-3 py-1 text-xs">${esc(m.text)}</div>`;
          }
          if (m.kind === "execute") {
            return `<div class="self-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">&#9654; ${esc(m.text)} pressed &middot; ${fmtTime(m.t).slice(0, 8)}</div>`;
          }
          const mineMsg = m.from === "user";
          const q = m.kind === "question";
          return `<div class="max-w-[78%] ${mineMsg ? "self-end" : "self-start"}">
            <div class="mb-0.5 flex items-center gap-2 text-[11px] text-slate-500 ${mineMsg ? "justify-end" : ""}">
              <span class="font-semibold" style="color:${agentColor(m.from, allAgents())}">${esc(m.from)}</span>
              ${info.get(m.from) && m.from !== "user" ? `<span class="font-mono text-slate-500">${esc(info.get(m.from).model)}</span>` : ""}
              ${q ? '<span class="rounded bg-fuchsia-500/20 px-1.5 text-fuchsia-300">question</span>' : ""}
              ${m.bugfix ? '<span class="rounded bg-sky-500/20 px-1.5 text-sky-300">Bug fix / Ad hoc</span>' : ""}
              <span>${fmtTime(m.t).slice(0, 8)}</span>
            </div>
            ${m.ref ? refChip(m.ref, mineMsg) : ""}
            <div class="md break-words rounded-xl border px-3 py-2 text-sm ${mineMsg ? "border-sky-500/40 bg-sky-500/15 text-sky-50" : q ? "border-fuchsia-500/50 bg-fuchsia-500/10 text-fuchsia-50" : "border-slate-700 bg-slate-800 text-slate-100"}">${withDiagramLinks(markdownToHtml(m.text))}</div>
          </div>`;
        })
        .join("")
    : '<div class="m-auto max-w-md text-center text-sm text-slate-500">Describe what you want done. The General will ask questions here and keep the requirements on the right up to date. When it looks right, press Execute.</div>';
  if (nearBottom || tab === "chat") log.scrollTop = log.scrollHeight;

  const banner = $("chatBanner");
  const toReview = reviewCount(stateAt(store.events, store.events.length).tasks);
  const text = notice || (!activeProject ? "No active project. Pick one in the Project tab." : toReview ? `${toReview} task${toReview === 1 ? " is" : "s are"} waiting for your review. Open the Plan tab.` : waiting ? "The General is waiting for your answer." : "");
  banner.textContent = text;
  banner.classList.toggle("hidden", !text);

  $("specMeta").textContent = spec ? `revision ${spec.rev} · ${fmtTime(spec.t).slice(0, 8)}` : "";
  const st = $("specState");
  st.classList.toggle("hidden", !spec);
  st.textContent = specReady ? "READY for Execute" : "DRAFT";
  st.className = "ml-auto rounded-full border px-2 py-0.5 text-[11px] " + (specReady ? "border-emerald-500/60 bg-emerald-500/15 font-semibold text-emerald-300" : "border-slate-600 text-slate-400");
  if (specReady && autoPlanRev !== spec.rev) {
    autoPlanRev = spec.rev;
    rightTab = "plan";
  }
  $("rtReq").className = "rounded-md px-3 py-1 font-medium " + (rightTab === "req" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800");
  $("rtDesign").className = "rounded-md px-3 py-1 font-medium " + (rightTab === "design" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800");
  $("designBox").classList.toggle("hidden", rightTab !== "design");
  $("designBox").classList.toggle("flex", rightTab === "design");
  $("rtPlots").className = "rounded-md px-3 py-1 font-medium " + (rightTab === "plots" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800");
  $("plotsBox").classList.toggle("hidden", rightTab !== "plots");
  $("plotsBox").classList.toggle("flex", rightTab === "plots");
  $("rtPlan").className = "rounded-md px-3 py-1 font-medium " + (rightTab === "plan" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800");
  $("specBox").classList.toggle("hidden", rightTab !== "req");
  $("specMeta").classList.toggle("hidden", rightTab !== "req");
  $("planBox").classList.toggle("hidden", rightTab !== "plan");
  $("specBox").textContent = spec
    ? spec.value
    : "Nothing yet. Once you describe the task, the General writes the agreed requirements here (board key \"spec\").";

  const ready = status.state === "connected" && !!activeProject;
  const working = [...agentStatus.values()].filter((s) => s.text.startsWith("working") || s.text.startsWith("retrying"));
  const stale = (s) => Date.now() - s.t > 25 * 60 * 1000;
  const live = working.filter((s) => !stale(s));
  const bar = $("chatStatus");
  bar.classList.toggle("hidden", live.length === 0);
  bar.classList.toggle("flex", live.length > 0);
  bar.innerHTML = live
    .map((s) => `<span class="inline-flex gap-0.5"><i class="size-1.5 animate-pulse rounded-full bg-amber-400"></i><i class="size-1.5 animate-pulse rounded-full bg-amber-400 [animation-delay:200ms]"></i><i class="size-1.5 animate-pulse rounded-full bg-amber-400 [animation-delay:400ms]"></i></span><span><b class="text-slate-300">${esc(s.from)}</b>${info.get(s.from) ? ` <span class="font-mono text-slate-500">(${esc(info.get(s.from).model)}, ${esc(info.get(s.from).provider)})</span>` : ""} is ${esc(s.text)} since ${fmtTime(s.t).slice(0, 8)} &middot; <button data-activity="${esc(s.from)}" class="text-sky-400 underline hover:text-sky-300">view activity</button></span>`)
    .join("");
  $("chatSend").disabled = !ready || !$("chatInput").value.trim();
  $("chatExecute").disabled = !ready || mine.length === 0;
  $("chatExecute").classList.toggle("ring-2", specReady && ready);
  $("chatExecute").classList.toggle("ring-emerald-300", specReady && ready);
  void last;
}

async function sendText(text, ref, bugfix = false) {
  if (!text || !conn) return false;
  const cs = chatState();
  const session = cs.current ?? "req-" + new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
  const round = cs.mine.length + 1;
  notice = "";
  try {
    await conn.sendMessage({ text, session, round, ref, bugfix });
    return true;
  } catch (e) {
    notice = "send failed: " + e.message;
    renderChat();
    return false;
  }
}

async function sendChat() {
  const input = $("chatInput");
  const text = input.value.trim();
  if (!text || !conn) return;
  input.value = "";
  renderChat();
  if (!(await sendText(text, undefined, $("chatBugfix").checked))) input.value = text;
}

function executeChat() {
  const { mine, spec, ready } = chatState();
  if (!conn || !mine.length) return;
  $("execText").textContent = spec ? `The team will start working on the General's requirements (revision ${spec.rev}).` : "The General has not written a spec yet; it will work from your messages.";
  const warn = $("execWarn");
  warn.textContent = "Note: the General has not marked the plan ready yet.";
  warn.classList.toggle("hidden", ready);
  $("execReview").checked = localStorage.getItem("agentboard.viewer.review") === "1";
  $("execModal").classList.remove("hidden");
}

async function confirmExecute() {
  const { mine, spec, current: session, executes } = chatState();
  const review = $("execReview").checked;
  localStorage.setItem("agentboard.viewer.review", review ? "1" : "0");
  $("execModal").classList.add("hidden");
  if (!conn || !mine.length) return;
  try {
    await conn.execute({ session, specRev: spec?.rev, review, round: executes });
  } catch (e) {
    notice = "execute failed: " + e.message;
    renderChat();
  }
}

// ---- reviewing a task

let reviewing = null;

function diffFiles(diff) {
  return diff
    .split(/^diff --git /m)
    .filter(Boolean)
    .map((chunk) => {
      const lines = chunk.split("\n");
      const name = (lines[0].match(/ b\/(.*)$/) ?? [])[1] ?? lines[0];
      return { name, lines: lines.slice(1) };
    });
}

function openReview(id) {
  const tasks = stateAt(store.events, store.events.length).tasks;
  const task = tasks.get("task." + id) ?? [...tasks.values()].find((t) => t.id === id);
  const rv = latestBoard("review." + id);
  if (!task) return;
  if (!rv) {
    reviewing = null;
    const fb = latestBoard("feedback." + id);
    const gt = latestBoard("gate." + id);
    $("revTitle").textContent = `${id} · ${task.title ?? ""}`;
    $("revMeta").textContent = `status: ${task.status ?? "?"}`;
    $("revBody").innerHTML = `<div class="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">The developer has not delivered this task yet, so there is no diff to review here. Delivery pushes the branch only after the build and tests pass; if they fail, the work stays committed in the developer\'s own clone.</div>${gt && !gt.ok ? `<div class="mb-1 mt-3 font-semibold text-rose-300">Build or tests failed</div><div class="mb-2 text-slate-400">${GATE_HINT}</div>${gateDetails(gt)}` : ""}${fb ? `<div class="mb-1 mt-3 font-semibold text-slate-300">Last message from ${esc(fb.from ?? "the bot")} (${esc(fb.kind ?? "feedback")})</div><pre class="whitespace-pre-wrap rounded border border-slate-800 bg-slate-950/60 p-2 font-mono text-[11px] text-slate-300">${esc(fb.comment ?? "")}</pre>` : ""}`;
    $("revApprove").disabled = true;
    $("revChanges").disabled = true;
    $("revComment").disabled = true;
    $("revComment").value = "";
    $("revMsg").textContent = "Ask the General in the chat to get this task delivered again.";
    $("reviewModal").classList.remove("hidden");
    return;
  }
  reviewing = { id, task };
  const meta = infoMap().get(rv.bot);
  $("revTitle").textContent = `${id} · ${task.title ?? ""}`;
  $("revMeta").textContent = `by ${rv.bot}${meta ? " (" + meta.model + ")" : ""} · branch ${rv.branch} · round ${rv.round} · ${rv.commits.length} commit${rv.commits.length === 1 ? "" : "s"} · ${fmtTime(rv.ts).slice(0, 8)}`;
  const gate = (rv.gate ?? [])
    .map((g) => `<details class="mb-1 rounded border border-slate-800 bg-slate-950/60"><summary class="cursor-pointer px-2 py-1.5 ${g.ok ? "text-emerald-300" : "text-rose-300"}">${g.ok ? "&#10003;" : "&#10007;"} ${esc(g.step)} <span class="font-mono text-slate-500">${esc(g.cmd)}</span></summary><pre class="max-h-48 overflow-auto whitespace-pre-wrap px-2 pb-2 font-mono text-[11px] text-slate-400">${esc(g.tail)}</pre></details>`)
    .join("");
  const commits = rv.commits.map((c) => `<div class="truncate"><span class="font-mono text-amber-300">${esc(c.sha)}</span> ${esc(c.subject)} <span class="text-slate-500">${esc(c.author)}</span></div>`).join("");
  const files = diffFiles(rv.diff)
    .map((f) => `<details open class="mb-2 rounded border border-slate-800"><summary class="cursor-pointer bg-slate-800/60 px-2 py-1 font-mono text-slate-200">${esc(f.name)}</summary><div class="overflow-x-auto font-mono text-[11px] leading-snug">${f.lines
      .map((l) => `<div class="whitespace-pre px-2 ${l.startsWith("+") && !l.startsWith("+++") ? "bg-emerald-500/10 text-emerald-300" : l.startsWith("-") && !l.startsWith("---") ? "bg-rose-500/10 text-rose-300" : l.startsWith("@@") ? "text-sky-300" : "text-slate-400"}">${esc(l) || " "}</div>`)
      .join("")}</div></details>`)
    .join("");
  $("revBody").innerHTML = `<div class="mb-1 font-semibold text-slate-300">Build and tests</div>${gate || '<div class="mb-2 text-slate-500">No build or test commands are configured for this project.</div>'}
    <div class="mb-1 mt-3 font-semibold text-slate-300">Commits</div><div class="mb-2">${commits}</div>
    <div class="mb-1 font-semibold text-slate-300">Files changed</div><pre class="mb-2 whitespace-pre-wrap font-mono text-[11px] text-slate-400">${esc(rv.stat)}</pre>
    <div class="mb-1 font-semibold text-slate-300">Diff</div>${files}`;
  const pend = pendingDecision(task);
  const waiting = task.status === "in_review" && (!pend || Date.now() - pend.ts > 60000);
  $("revApprove").disabled = !waiting;
  $("revChanges").disabled = !waiting;
  $("revComment").disabled = !waiting;
  $("revComment").value = "";
  $("revMsg").textContent = waiting ? "" : pend ? "Your decision was sent; the General is acting on it." : `This task is ${task.status}: nothing to decide.`;
  $("reviewModal").classList.remove("hidden");
}

async function decide(decision) {
  if (!reviewing || !conn) return;
  const comment = $("revComment").value.trim();
  if (decision === "changes_requested" && !comment) {
    $("revMsg").textContent = "Write a comment so the developer knows what to change.";
    return;
  }
  try {
    await conn.decide({ task: reviewing.id, decision, comment, round: Number(reviewing.task.round) || 0 });
    $("reviewModal").classList.add("hidden");
    reviewing = null;
  } catch (e) {
    $("revMsg").textContent = "Could not send: " + e.message;
  }
}

// ---- projects and archive/reset

function renderProjects() {
  const pill = $("projectPill");
  pill.classList.toggle("hidden", !activeProject);
  const psel = $("projectSel");
  const pnames = [...projects.keys()].sort();
  psel.innerHTML = pnames.map((n) => `<option value="${esc(n)}"${n === activeProject ? " selected" : ""}>${esc(n)}</option>`).join("");
  const fsel = $("featureSel");
  const recs = [...(featureRecs.get(activeProject)?.values() ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const cur = featureActive.get(activeProject) ?? recs[0]?.name;
  fsel.innerHTML =
    recs.map((r) => `<option value="${esc(r.name)}"${r.name === cur ? " selected" : ""}>${esc(r.name)}</option>`).join("") +
    '<option value="__new__">+ New feature…</option>' +
    '<option value="__del__">− Delete feature…</option>';

  const list = $("projectList");
  const names = [...projects.keys()].sort();
  list.innerHTML = names.length
    ? names
        .map((name) => {
          const p = projects.get(name);
          const active = name === activeProject;
          const firstNote = (p.context ?? "").split("\n")[0].slice(0, 140);
          return `<div class="rounded-md border p-3 ${active ? "border-emerald-500/50 bg-emerald-500/5" : "border-slate-700 bg-slate-950/40"}">
            <div class="flex items-center gap-2">
              <b>${esc(name)}</b>
              ${p.kind === "work" ? '<span class="rounded-full border border-sky-500/50 px-2 py-0.5 text-[11px] text-sky-300">WORK</span>' : ""}
              ${active ? '<span class="rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">ACTIVE</span>' : ""}
              <span class="ml-auto flex gap-2 text-xs">
                ${active ? "" : `<button data-proj="use" data-name="${esc(name)}" class="rounded bg-slate-700 px-2 py-1 hover:bg-slate-600">Activate</button>`}
                <button data-proj="edit" data-name="${esc(name)}" class="rounded px-2 py-1 text-slate-300 hover:bg-slate-800">Edit</button>
              </span>
            </div>
            <div class="mt-1 font-mono text-xs text-slate-400">${esc(p.repo)} <span class="text-slate-500">(${esc(p.base)})</span></div>
            ${firstNote ? `<div class="mt-1 truncate text-xs text-slate-500">${esc(firstNote)}</div>` : ""}
          </div>`;
        })
        .join("")
    : '<div class="text-sm text-slate-500">No projects yet. Add one below: the agents work on the active project.</div>';

  const busy = [...registry.values()].filter((e) => entryOnline(e) && e.status && e.status !== "idle");
  const btn = $("resetBtn");
  btn.disabled = !conn || busy.length > 0;
  btn.title = busy.length ? `${busy.map((e) => e.name).join(", ")} is working` : "";
}

function projMsg(text, bad = false) {
  const el = $("projMsg");
  el.textContent = text;
  el.className = "text-xs " + (bad ? "text-rose-300" : "text-slate-400");
}

function updateProjectRepoRequirement() {
  $("projRepo").required = !$("projWork").checked;
}

let setupChatHistory = [];
let setupChatGeneration = 0;
let setupChatBusy = false;

function renderSetupChat(pending = "") {
  const log = $("setupChatLog");
  log.replaceChildren();
  for (const entry of [...setupChatHistory, ...(pending ? [{ role: "user", content: pending }] : [])]) {
    const row = document.createElement("p");
    row.className = "mb-2";
    row.textContent = `${entry.role === "user" ? "You" : "General"}: ${entry.content}`;
    log.append(row);
  }
  log.scrollTop = log.scrollHeight;
}

async function sendSetupChat() {
  const message = $("setupChatInput").value.trim();
  if (!message || !conn || setupChatBusy) return;
  const generation = setupChatGeneration;
  const project = $("projName").value.trim();
  const repo = $("projRepo").value.trim();
  const current = {
    setup_cmd: $("projSetup").value,
    build_cmd: $("projBuild").value,
    test_cmd: $("projTest").value,
  };
  setupChatBusy = true;
  $("setupChatSend").disabled = true;
  $("setupChatStatus").textContent = "The General is working…";
  renderSetupChat(message);
  try {
    const result = await conn.request("ops.project.setup_chat", {
      project, repo, message, history: setupChatHistory.slice(), current,
    }, 600000);
    if (generation !== setupChatGeneration) return;
    if (!result?.ok) throw new Error(result?.error || "The General could not answer.");
    setupChatHistory.push({ role: "user", content: message }, { role: "assistant", content: result.reply ?? "" });
    if ($("setupChatInput").value.trim() === message) $("setupChatInput").value = "";
    for (const [key, id] of [["setup_cmd", "projSetup"], ["build_cmd", "projBuild"], ["test_cmd", "projTest"]]) {
      if (typeof result.commands?.[key] === "string" && $(id).value === current[key]) $(id).value = result.commands[key];
    }
    $("setupChatStatus").textContent = "";
  } catch (e) {
    if (generation !== setupChatGeneration) return;
    $("setupChatStatus").textContent = `Could not send: ${e.message}`;
  } finally {
    if (generation === setupChatGeneration) {
      setupChatBusy = false;
      $("setupChatSend").disabled = false;
      renderSetupChat();
    }
  }
}

function fillProjectForm(p) {
  setupChatGeneration++;
  setupChatHistory = [];
  setupChatBusy = false;
  $("setupChatInput").value = "";
  $("setupChatSend").disabled = false;
  $("setupChatStatus").textContent = "";
  renderSetupChat();
  $("projFormTitle").textContent = p ? `Edit ${p.name}` : "Add a project";
  $("projName").value = p?.name ?? "";
  $("projName").readOnly = !!p;
  $("projWork").checked = p?.kind === "work";
  updateProjectRepoRequirement();
  $("projRepo").value = p?.repo ?? "";
  $("projBase").value = p?.base ?? "main";
  $("projSetup").value = p?.setup_cmd ?? "";
  $("projBuild").value = p?.build_cmd ?? "";
  $("projTest").value = p?.test_cmd ?? "";
  $("projContext").value = p?.context ?? "";
  $("projExtDiff").value = p?.external_diff_cmd ?? "";
  $("projNativeEdit").value = p?.native_edit_cmd ?? "";
  $("projCancel").classList.toggle("hidden", !p);
  projMsg("");
}

async function saveProject(e) {
  e.preventDefault();
  if (!conn) return;
  const rec = {
    name: $("projName").value.trim(),
    repo: $("projRepo").value.trim(),
    base: $("projBase").value.trim(),
    context: $("projContext").value,
    setup_cmd: $("projSetup").value.trim(),
    build_cmd: $("projBuild").value.trim(),
    test_cmd: $("projTest").value.trim(),
    external_diff_cmd: $("projExtDiff").value.trim(),
    native_edit_cmd: $("projNativeEdit").value.trim(),
    created: projects.get($("projName").value.trim())?.created ?? Date.now(),
  };
  if ($("projWork").checked) rec.kind = "work";
  if (!/^[A-Za-z0-9_-]+$/.test(rec.name)) return projMsg("Name: letters, digits, dash and underscore only.", true);
  if (rec.kind === "work") {
    projMsg("preparing the work repo…");
    let result;
    try {
      result = await conn.request("ops.project.save", rec, 15000);
    } catch {
      return projMsg("Could not save: the General's runner did not answer.", true);
    }
    if (!result.ok) return projMsg(result.error || "Could not save the work project.", true);
    if (!activeProject) await activateProject(rec.name);
    fillProjectForm(null);
    return projMsg(`Saved ${rec.name}.`);
  }
  projMsg("checking the repo…");
  let check = null;
  try {
    check = await conn.request("ops.project.check", { repo: rec.repo, base: rec.base }, 8000);
  } catch {
    /* runner not answering */
  }
  if (check && !check.ok) return projMsg(check.error, true);
  await conn.saveProject(rec);
  if (!activeProject) await activateProject(rec.name);
  const notes = check ? (check.warnings ?? []).join(" ") : "Saved, but the repo could not be verified because the General's runner did not answer.";
  fillProjectForm(null);
  projMsg(`Saved ${rec.name}. ${notes}`);
}

const FEATURE_RE = /^[a-z0-9-]+$/;

function featureMsg(text) {
  $("featureMsg").textContent = text;
}

async function featureOp(op, extra) {
  try {
    return await conn.request(`ops.feature.${op}`, { project: activeProject, ...extra }, 15000);
  } catch {
    return { ok: false, error: "The General's runner did not answer. Is it running?" };
  }
}

async function useFeature(name) {
  featureMsg("");
  const res = await featureOp("use", { feature: name });
  if (!res.ok) featureMsg(res.error);
  renderProjects();
}

async function deleteFeature() {
  renderProjects();
  const cur = featureActive.get(activeProject);
  const names = [...(featureRecs.get(activeProject)?.keys() ?? [])].filter((n) => n !== cur).sort();
  if (!names.length) return featureMsg("No other feature to delete: switch to another feature first.");
  const name = (prompt(`Delete which feature?\n${names.join("\n")}`) ?? "").trim();
  if (!name) return;
  if (!names.includes(name)) return featureMsg(`Cannot delete '${name}': pick one of the listed non-active features.`);
  if (!confirm(`Delete feature '${name}'? Its boards and local branch feature/${name} are removed.`)) return;
  featureMsg("");
  const res = await featureOp("remove", { feature: name });
  if (!res.ok) featureMsg(res.error);
  renderProjects();
}

async function activateProject(name) {
  projMsg(`switching to ${name}…`);
  try {
    const res = await conn.request("ops.project.activate", { name }, 15000);
    projMsg(res.ok ? `Active project is now ${name}. It has its own chat, spec and plan.` : res.error, !res.ok);
  } catch {
    projMsg("The General's runner did not answer. Is it running? (It switches projects.)", true);
  }
}

async function archiveReset() {
  if (!conn) return;
  const name = activeProject ?? "project";
  if (!confirm(`Archive the current run of "${name}" and clear everything in NATS?\n\nChat, boards, tasks, signals and tool calls are saved first. Git branches and worktrees are not touched.`)) return;
  const msg = $("resetMsg");
  msg.className = "text-xs text-slate-400";
  msg.textContent = "archiving…";
  try {
    const res = await conn.request("ops.archive_reset", { project: name }, 120000);
    if (!res.ok) {
      msg.className = "text-xs text-rose-300";
      msg.textContent = res.error;
      return;
    }
    const total = Object.values(res.counts).reduce((a, b) => a + b, 0);
    switchWorkspace();
    msg.className = "text-xs text-emerald-300";
    msg.textContent = `Archived ${total} records to ${res.dir}. Clean slate.`;
  } catch {
    msg.className = "text-xs text-rose-300";
    msg.textContent = "The General's runner did not answer. Is it running?";
  }
}

function initControls() {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
  $("url").value = saved.url ?? `ws://${location.hostname || "localhost"}:8081`;

  $("tabBoard").addEventListener("click", () => setTab("board"));
  $("tabProject").addEventListener("click", () => setTab("project"));
  $("tabBranches").addEventListener("click", () => setTab("branches"));
  $("tabFiles").addEventListener("click", () => setTab("files"));
  $("tabConfig").addEventListener("click", () => setTab("config"));
  setupSplitter();
  $("rtReq").addEventListener("click", () => {
    rightTab = "req";
    renderChat();
  });
  $("rtPlots").addEventListener("click", () => {
    rightTab = "plots";
    renderChat();
  });
  $("rtDesign").addEventListener("click", () => {
    rightTab = "design";
    renderChat();
  });
  $("chatLog").addEventListener("click", (e) => {
    const cp = e.target.closest("[data-copy]");
    if (cp) {
      navigator.clipboard.writeText(cp.dataset.copy);
      cp.textContent = "Copied";
    }
    const b = e.target.closest("[data-open-diagram]");
    if (b) openDiagram(b.dataset.openDiagram);
    const pb = e.target.closest("[data-open-plot]");
    if (pb) openPlot(pb.dataset.openPlot);
    const f = e.target.closest("[data-open-file]");
    if (f) openFileRef(JSON.parse(f.dataset.openFile));
  });
  $("planBox").addEventListener("click", (e) => {
    const cfg = e.target.closest("[data-configure]");
    if (cfg) openConfigure(cfg.dataset.configure);
    const b = e.target.closest("[data-planmode]");
    if (!b) return;
    planMode = b.dataset.planmode;
    refresh();
  });
  $("rtPlan").addEventListener("click", () => {
    rightTab = "plan";
    renderChat();
  });
  $("projForm").addEventListener("submit", saveProject);
  $("setupChatSend").addEventListener("click", sendSetupChat);
  $("projWork").addEventListener("change", updateProjectRepoRequirement);
  $("projCancel").addEventListener("click", () => fillProjectForm(null));
  $("resetBtn").addEventListener("click", archiveReset);
  $("stopAll").addEventListener("click", () => conn?.ctl("stop", "all").catch((e) => {
    notice = `stop failed: ${e.message}`;
    renderChat();
  }));
  $("projectList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-proj]");
    if (!b) return;
    if (b.dataset.proj === "use") await activateProject(b.dataset.name);
    else fillProjectForm(projects.get(b.dataset.name));
  });
  $("projectSel").addEventListener("change", async (e) => {
    featureMsg("");
    await activateProject(e.target.value);
    renderProjects();
  });
  $("featureSel").addEventListener("change", async (e) => {
    const sel = e.target.value;
    if (sel === "__del__") return deleteFeature();
    if (sel !== "__new__") return useFeature(sel);
    const name = (prompt("New feature name (lowercase a-z, 0-9 and dashes):") ?? "").trim();
    renderProjects();
    if (!name) return;
    if (!FEATURE_RE.test(name)) return featureMsg("Invalid name: use lowercase a-z, 0-9 and dashes only.");
    const add = await featureOp("add", { feature: name });
    if (!add.ok) return featureMsg(add.error);
    await useFeature(name);
  });
  $("chatStatus").addEventListener("click", (e) => {
    const b = e.target.closest("[data-activity]");
    if (!b) return;
    selAgent = b.dataset.activity;
    setTab("board");
  });
  // Remember which rows the user expanded or collapsed, so streaming activity does not reset them.
  $("detail").addEventListener("click", (e) => {
    const summary = e.target.closest("summary");
    const d = summary?.parentElement;
    if (d?.tagName === "DETAILS" && d.dataset.id) openState.set(d.dataset.id, !d.open);
  }, true);
  setInterval(refresh, 10000);
  $("tabChat").addEventListener("click", () => setTab("chat"));
  $("chatForm").addEventListener("submit", (e) => {
    e.preventDefault();
    sendChat();
  });
  $("chatInput").addEventListener("input", renderChat);
  $("chatInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
  });
  $("chatExecute").addEventListener("click", executeChat);
  $("execCancel").addEventListener("click", () => $("execModal").classList.add("hidden"));
  $("execGo").addEventListener("click", confirmExecute);
  const closeGate = () => $("gateModal").classList.add("hidden");
  $("gmClose").addEventListener("click", closeGate);
  $("gmClose2").addEventListener("click", closeGate);
  $("gmProject").addEventListener("click", () => {
    closeGate();
    setTab("project");
  });
  $("tmClose").addEventListener("click", () => $("taskModal").classList.add("hidden"));
  $("tmCancel").addEventListener("click", () => $("taskModal").classList.add("hidden"));
  $("tmSave").addEventListener("click", saveTask);
  $("cfgClose").addEventListener("click", () => $("cfgModal").classList.add("hidden"));
  $("cfgBots").addEventListener("click", (e) => {
    const b = e.target.closest("[data-bot]");
    if (b) choosePinBot(b.dataset.bot);
  });
  $("revClose").addEventListener("click", () => $("reviewModal").classList.add("hidden"));
  $("revApprove").addEventListener("click", () => decide("approved"));
  $("revChanges").addEventListener("click", () => decide("changes_requested"));
  $("planBox").addEventListener("click", (e) => {
    if (e.target.closest("[data-gate-project]")) setTab("project");
    const gate = e.target.closest("[data-gate]");
    if (gate) {
      const task = stateAt(store.events, store.events.length).tasks.get("task." + gate.dataset.gate);
      if (task) showTaskGate(task);
    }
    const tk = e.target.closest("[data-task]");
    if (tk) {
      const task = stateAt(store.events, store.events.length).tasks.get("task." + tk.dataset.task);
      if (task) openTask(task);
    }
    const b = e.target.closest("[data-review]");
    if (b) {
      const t = stateAt(store.events, store.events.length).tasks.get("task." + b.dataset.review);
      if (t?.status === "in_review" && effectiveDiffCmd() && extDiffOn() && conn) {
        if (!extDiff.get(t.id)?.running) startExternalReview(t.id);
      } else openReview(b.dataset.review);
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.matches?.("[data-extdiff]")) localStorage.setItem("agentboard.viewer.extdiff", e.target.checked ? "1" : "0");
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      $("execModal").classList.add("hidden");
      $("reviewModal").classList.add("hidden");
      $("gateModal").classList.add("hidden");
      $("taskModal").classList.add("hidden");
    }
  });
  $("conn").addEventListener("submit", (e) => {
    e.preventDefault();
    doConnect();
  });
  $("play").addEventListener("click", () => {
    if (playing) {
      stopPlay();
      refresh();
    } else {
      startPlay();
    }
  });
  $("first").addEventListener("click", () => {
    stopPlay();
    pos = 0;
    refresh();
  });
  $("last").addEventListener("click", () => {
    stopPlay();
    pos = store.events.length;
    refresh();
  });
  $("prev").addEventListener("click", () => {
    stopPlay();
    pos--;
    refresh();
  });
  $("next").addEventListener("click", () => {
    stopPlay();
    if (pos < store.events.length) {
      pos++;
      refresh();
      animate(store.events[pos - 1]);
    }
  });
  $("slider").addEventListener("input", (e) => {
    stopPlay();
    pos = Number(e.target.value);
    refresh();
  });
  for (const id of ["log", "detail"]) {
    $(id).addEventListener("click", (e) => {
      const row = e.target.closest("[data-jump]");
      if (!row) return;
      stopPlay();
      const i = Number(row.dataset.jump);
      selEvent = store.events[i];
      pos = i + 1;
      refresh();
    });
  }
  window.addEventListener("keydown", (e) => {
    if (tab !== "board") return;
    if ((e.target.tagName === "INPUT" && e.target.type !== "range") || e.target.tagName === "TEXTAREA") return;
    if (e.key === " ") {
      e.preventDefault();
      $("play").click();
    } else if (e.key === "ArrowRight") $("next").click();
    else if (e.key === "ArrowLeft") $("prev").click();
  });
}

initControls();
setStatus({ state: "idle" });
setTab("chat");
doConnect();
