import { wakeSeries } from "./stats.js";

const DAY = 86400000;
const total = (p) => p.input + p.output + p.cacheRead + p.cacheWrite;
const hasCost = (r) => r.kind === "step" && typeof r.cost === "number" && Number.isFinite(r.cost);

// byFeature: Map or object of feature -> activity records ([{agent, kind, ...}]).
// Every agent counts (developers, general chat, human edits). A feature is n/a
// when none of its step records carries a cost field.
export function groupByFeature(byFeature) {
  const entries = typeof byFeature?.entries === "function" ? byFeature.entries() : Object.entries(byFeature ?? {});
  const groups = [];
  for (const [feature, records] of entries) {
    const byAgent = new Map();
    for (const r of records ?? []) {
      if (!byAgent.has(r.agent)) byAgent.set(r.agent, []);
      byAgent.get(r.agent).push(r);
    }
    const points = wakeSeries(byAgent).filter((p) => Number.isFinite(p.t));
    const na = !(records ?? []).some(hasCost);
    groups.push({ feature, points, na });
  }
  return groups.sort((a, b) => a.feature.localeCompare(b.feature));
}

export const onDisk = (groups, names) => {
  const keep = new Set(names);
  return groups.filter((g) => keep.has(g.feature));
};

// Per UTC day cost per feature (stacked bars) and the running total (line).
// days are seconds at 00:00 UTC; every day between first and last is present.
export function dailySeries(groups) {
  const all = groups.flatMap((g) => g.points.map((p) => p.t));
  if (!all.length) return { days: [], features: groups.map((g) => g.feature), values: Object.fromEntries(groups.map((g) => [g.feature, []])), cumulative: [] };
  const first = Math.floor(Math.min(...all) / DAY);
  const last = Math.floor(Math.max(...all) / DAY);
  const n = last - first + 1;
  const days = Array.from({ length: n }, (_, i) => (first + i) * DAY / 1000);
  const values = {};
  for (const g of groups) {
    const col = new Array(n).fill(0);
    for (const p of g.points) col[Math.floor(p.t / DAY) - first] += p.cost;
    values[g.feature] = col;
  }
  return { days, features: groups.map((g) => g.feature), values, cumulative: cumulative(days.map((_, i) => groups.reduce((s, g) => s + values[g.feature][i], 0))) };
}

export function cumulative(xs) {
  let c = 0;
  return xs.map((x) => (c += x));
}

// Cumulative stack tops for uPlot-style stacked bars (first feature at the bottom).
export function stackTops(series) {
  const run = new Array(series.days.length).fill(0);
  return series.features.map((f) => series.values[f].map((v, i) => (run[i] += v)));
}

// Share % has one decimal and sums to exactly 100 (largest remainder); by cost,
// or by tokens when no feature has any cost.
export function tableRows(groups) {
  const rows = groups.map((g) => ({
    feature: g.feature,
    tokens: g.points.reduce((s, p) => s + total(p), 0),
    cost: g.points.reduce((s, p) => s + p.cost, 0),
    sharePct: 0,
    na: g.na,
  }));
  const key = rows.some((r) => r.cost > 0) ? "cost" : "tokens";
  const sum = rows.reduce((s, r) => s + r[key], 0);
  if (sum > 0) {
    const raw = rows.map((r) => (r[key] / sum) * 1000);
    const floor = raw.map(Math.floor);
    let left = 1000 - floor.reduce((a, b) => a + b, 0);
    raw.map((v, i) => [v - floor[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => {
      if (left-- > 0) floor[i]++;
    });
    rows.forEach((r, i) => (r.sharePct = floor[i] / 10));
  }
  return rows.sort((a, b) => b.cost - a.cost || b.tokens - a.tokens || a.feature.localeCompare(b.feature));
}
