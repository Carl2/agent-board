import { taskStartTimes, wakeSeries } from "./stats.js";

export const SERIES = [
  { key: "input", label: "input", stroke: "#38bdf8", cache: false },
  { key: "output", label: "output", stroke: "#34d399", cache: false },
  { key: "cacheRead", label: "cache read", stroke: "#fbbf24", cache: true },
  { key: "cacheWrite", label: "cache write", stroke: "#fb7185", cache: true },
  { key: "total", label: "total", stroke: "#e2e8f0", cache: false },
];

export const botsOf = (points) => [...new Set(points.map((p) => p.agent))].sort();

// Pure data prep. points: wakeSeries output; starts: taskStartTimes map.
// Returns uPlot columns (seconds), totals, task markers and per-task sums.
export function graphData(points, starts = new Map(), { bot = "", log = false } = {}) {
  const pts = points.filter((p) => Number.isFinite(p.t) && (!bot || p.agent === bot));
  const totals = { input: 0, output: 0, cache: 0, cost: 0 };
  let cum = 0;
  const cols = { t: [], cost: [] };
  for (const s of SERIES) cols[s.key] = [];
  const spans = new Map();
  const perTask = new Map();
  for (const p of pts) {
    cum += p.cost;
    totals.input += p.input;
    totals.output += p.output;
    totals.cache += p.cacheRead + p.cacheWrite;
    cols.t.push(p.t / 1000);
    cols.cost.push(cum);
    const v = { ...p, total: p.input + p.output + p.cacheRead + p.cacheWrite };
    for (const s of SERIES) cols[s.key].push(log && v[s.key] <= 0 ? null : v[s.key]);
    if (p.task) {
      const sp = spans.get(p.task) ?? { id: p.task, start: starts.get(p.task) ?? p.t, end: p.t };
      sp.end = Math.max(sp.end, p.t);
      spans.set(p.task, sp);
      perTask.set(p.task, (perTask.get(p.task) ?? 0) + v.total);
    }
  }
  totals.cost = cum;
  const markers = [];
  for (const sp of spans.values()) {
    markers.push({ x: sp.start / 1000, label: sp.id }, { x: sp.end / 1000, label: sp.id, end: true });
  }
  markers.sort((a, b) => a.x - b.x);
  return { cols, totals, markers, perTask: [...perTask].map(([id, total]) => ({ id, total })) };
}

const fmt = (n) => Math.round(n).toLocaleString("en-US");

export function totalsHtml(t) {
  return `in <b>${fmt(t.input)}</b> / out <b>${fmt(t.output)}</b> / cache <b>${fmt(t.cache)}</b> / <b>$${t.cost.toFixed(2)}</b>`;
}
