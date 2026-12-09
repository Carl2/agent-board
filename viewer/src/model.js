export const TASK_PREFIX = "task.";

const RANK = { board: 0, chat: 1, signal: 2 };

function cmp(a, b) {
  if (a.t !== b.t) return a.t - b.t;
  // The protocol is "write content first (board, chat), then signal", so a tie means content first.
  if (a.type !== b.type) return RANK[a.type] - RANK[b.type];
  return (a.seq ?? a.rev) - (b.seq ?? b.rev);
}

export class Store {
  events = [];
  ids = new Set();
  version = 0;

  clear() {
    this.events = [];
    this.ids = new Set();
    this.version++;
  }

  add(ev) {
    if (this.ids.has(ev.id)) return -1;
    this.ids.add(ev.id);
    let i = this.events.length;
    while (i > 0 && cmp(this.events[i - 1], ev) > 0) i--;
    this.events.splice(i, 0, ev);
    this.annotate();
    this.version++;
    return i;
  }

  // A signal is a duplicate when the same (task, kind, round, from, to) was seen earlier.
  annotate() {
    const seen = new Set();
    for (const ev of this.events) {
      if (ev.type !== "signal") continue;
      const key = [ev.task, ev.kind, ev.round, ev.from, ev.to].join("|");
      ev.dup = seen.has(key);
      seen.add(key);
    }
  }
}

export function isTaskKey(key) {
  return key.startsWith(TASK_PREFIX);
}

// Board keys that are not an agent's own board.
const RESERVED = ["task.", "spec", "review.", "gate.", "decision.", "feedback.", "git.", "diagram.", "design.", "userwork"];

export function isAgentBoard(key) {
  return key !== "run" && !RESERVED.some((r) => key === r || key.startsWith(r.endsWith(".") ? r : r + "."));
}

export function agentsOf(events, extra = []) {
  const set = new Set(extra);
  for (const ev of events) {
    if (ev.type === "signal") {
      if (ev.from && ev.from !== "?") set.add(ev.from);
      if (ev.to && ev.to !== "?") set.add(ev.to);
    } else if (ev.type === "chat") {
      if (ev.from && ev.from !== "?") set.add(ev.from);
    } else if (isAgentBoard(ev.key)) {
      set.add(ev.key);
    }
  }
  // Gate records are build results, not agents, even if they appear in other events.
  const list = [...set].filter((name) => !name.startsWith("gate."));
  for (const name of ["general", "user"]) {
    const i = list.indexOf(name);
    if (i > 0) list.unshift(...list.splice(i, 1));
  }
  return list;
}

// Historical events remain available in the timeline, but not as live agent cards.
export function activeAgentsOf(events, registered) {
  const active = new Set(registered);
  return agentsOf(events, registered).filter((name) => name === "user" || active.has(name));
}

export function edgesOf(events) {
  const set = new Set();
  for (const ev of events) {
    if (ev.type === "signal" && ev.from !== "?" && ev.to !== "?" && ev.from !== ev.to) {
      set.add(ev.from + ">" + ev.to);
    }
  }
  return [...set].map((s) => s.split(">"));
}

export function stateAt(events, pos) {
  const boards = new Map();
  const tasks = new Map();
  for (let i = 0; i < pos && i < events.length; i++) {
    const ev = events[i];
    if (ev.type === "chat") {
      // The user has no board; their card shows the latest thing they said.
      if (ev.from === "user" && ev.kind === "message") boards.set("user", { value: ev.text, rev: ev.seq, t: ev.t, label: "msg" });
      continue;
    }
    if (ev.type !== "board") continue;
    if (isTaskKey(ev.key)) {
      if (ev.op !== "PUT") {
        tasks.delete(ev.key);
        continue;
      }
      let rec = {};
      try {
        rec = JSON.parse(ev.value);
      } catch {
        rec = { status: ev.value };
      }
      tasks.set(ev.key, { id: ev.key.slice(TASK_PREFIX.length), rev: ev.rev, t: ev.t, ...rec });
    } else if (ev.op !== "PUT") {
      boards.delete(ev.key);
    } else {
      boards.set(ev.key, { value: ev.value, rev: ev.rev, t: ev.t });
    }
  }
  return { boards, tasks };
}

const PALETTE = ["#38bdf8", "#f472b6", "#34d399", "#c084fc", "#fb923c", "#facc15", "#2dd4bf"];

export function agentColor(name, agents) {
  if (name === "general") return "#f59e0b";
  const others = agents.filter((a) => a !== "general");
  const i = others.indexOf(name);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
}

export function kindColor(ev) {
  if (ev.type === "chat") return "#e879f9";
  if (ev.type === "board") return isTaskKey(ev.key) ? "#22d3ee" : "#94a3b8";
  switch (ev.kind) {
    case "task_assigned":
      return "#38bdf8";
    case "review_request":
      return "#fbbf24";
    case "review_done":
      return ev.verdict === "approved" ? "#4ade80" : "#fb7185";
    case "user_message":
      return "#e879f9";
    case "execute":
      return "#34d399";
    case "diagram_edited":
      return "#e879f9";
    case "design_approved":
      return "#4ade80";
    case "task_done":
      return ev.verdict === "approved" ? "#4ade80" : "#fb923c";
    default:
      return "#94a3b8";
  }
}

export function signalLabel(ev) {
  const k = ev.kind.replaceAll("_", " ");
  return ev.round !== undefined ? `${k} r${ev.round}` : k;
}

export function fmtTime(t) {
  const d = new Date(t);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Tasks whose description and acceptance the human may still edit: not yet started, or sent back for rework.
export const TASK_EDITABLE = ["planned", "changes_requested"];
export function taskEditable(task) {
  return TASK_EDITABLE.includes(task.status ?? "planned");
}

// The prompt a bot gets for a task: mirrors wake_details() in runner/runner.py.
export function taskPrompt(task, fb) {
  const tid = task.id;
  const out = [
    `## Your task: ${tid}${task.title ? ` - ${task.title}` : ""}`,
    `Start with \`board read task.${tid}\` and \`board read feedback.${tid}\`, then work, commit, and run \`board done ${tid}\`.`,
  ];
  if (fb && fb.comment && task.status && task.status !== "planned") {
    out.push(`## Latest instructions (${fb.kind}, round ${fb.round}, from ${fb.from})\n${fb.comment.length > 3500 ? fb.comment.slice(0, 3500) + "…" : fb.comment}`);
  }
  return out.join("\n\n");
}
