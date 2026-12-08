import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { esc } from "./model.js";
import { SERIES, botsOf, graphData, totalsHtml } from "./tokengraphdata.js";
import { dailySeries, groupByFeature, onDisk, stackTops, tableRows } from "./allfeatures.js";
import { taskStartTimes, wakeSeries } from "./stats.js";

// Mutable view state kept across popup redraws.
const state = { bot: "", log: false, hideCache: false, bars: false, tab: "this", feature: "", onlyDisk: false };
const COLORS = ["#38bdf8", "#a78bfa", "#34d399", "#fbbf24", "#fb7185", "#22d3ee", "#f97316", "#a3e635", "#e879f9", "#94a3b8"];
let plot = null;

export function destroyGraph() {
  plot?.destroy();
  plot = null;
}

const tabBtn = (id, label) => `<button data-tgtab="${id}" class="rounded-md border px-3 py-1 text-xs ${state.tab === id ? "border-emerald-500 bg-emerald-500/15 text-emerald-300" : "border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"}">${label}</button>`;

export function renderTokenGraph(root, data) {
  destroyGraph();
  const redraw = () => renderTokenGraph(root, data);
  root.innerHTML = `<div class="mb-2 flex gap-1">${tabBtn("this", "This feature")}${tabBtn("all", "All features")}</div><div id="tgBody"></div>`;
  root.querySelectorAll("[data-tgtab]").forEach((b) => (b.onclick = () => { state.tab = b.dataset.tgtab; redraw(); }));
  const body = root.querySelector("#tgBody");
  if (state.tab === "all") return renderAll(body, data);
  if (!data.loadFeature || !state.feature || state.feature === data.current) return renderThis(body, data, redraw);
  body.innerHTML = '<div class="text-xs text-slate-500">Loading...</div>';
  const want = state.feature;
  Promise.all([data.loadFeature(want), data.features()]).then(([act, names]) => {
    if (state.tab !== "this" || state.feature !== want || !body.isConnected) return;
    renderThis(body, { ...data, activityByAgent: act, events: [], names }, redraw);
  }).catch((e) => { body.innerHTML = `<div class="text-xs text-rose-300">${esc(e.message)}</div>`; });
}

async function renderAll(body, data) {
  body.innerHTML = '<div class="text-xs text-slate-500">Loading...</div>';
  let res;
  try {
    res = await data.loadAll();
  } catch (e) {
    body.innerHTML = `<div class="text-xs text-rose-300">${esc(e.message)}</div>`;
    return;
  }
  if (state.tab !== "all" || !body.isConnected) return;
  const all = groupByFeature(res.byFeature);
  const groups = state.onlyDisk ? onDisk(all, res.onDisk) : all;
  body.innerHTML = `<div class="mb-2 text-xs text-slate-300"><label><input type="checkbox" id="tgDisk" ${state.onlyDisk ? "checked" : ""}> Only features still on disk</label></div>
    <div id="tgPlot" class="rounded border border-slate-700 bg-slate-950 p-2"></div><div id="tgTable" class="mt-2"></div>`;
  body.querySelector("#tgDisk").onchange = (e) => { state.onlyDisk = e.target.checked; renderAll(body, data); };
  const rows = tableRows(groups);
  const fmt = (n) => n.toLocaleString("en-US");
  body.querySelector("#tgTable").innerHTML = rows.length
    ? `<table class="w-full text-xs text-slate-300"><tr class="text-left text-slate-500"><th>Feature</th><th class="text-right">Tokens</th><th class="text-right">Cost</th><th class="text-right">Share</th></tr>${rows.map((r) => `<tr><td>${esc(r.feature)}${r.na ? ' <span class="rounded bg-slate-800 px-1 text-[10px] text-amber-300" title="no cost recorded">n/a</span>' : ""}</td><td class="text-right">${fmt(r.tokens)}</td><td class="text-right">$${r.cost.toFixed(4)}</td><td class="text-right">${r.sharePct.toFixed(1)}%</td></tr>`).join("")}</table>`
    : "";
  const host = body.querySelector("#tgPlot");
  const s = dailySeries(groups);
  if (!s.days.length) {
    host.innerHTML = '<div class="text-xs text-slate-500">No activity recorded yet.</div>';
    return;
  }
  const tops = stackTops(s);
  const bars = uPlot.paths.bars({ size: [0.7, 60] });
  const usd = (u, v) => (v == null ? "--" : "$" + v.toFixed(4));
  // draw top-most stack first so lower layers paint over it
  const order = s.features.map((_, i) => i).reverse();
  plot = new uPlot({
    width: Math.max(300, host.clientWidth - 16 || 640),
    height: 320,
    scales: { x: { time: true }, y: { auto: true }, cum: { auto: true } },
    axes: [
      { stroke: "#94a3b8", grid: { stroke: "#1e293b" } },
      { stroke: "#94a3b8", grid: { stroke: "#1e293b" }, size: 70, values: (u, v) => v.map((x) => "$" + x.toFixed(2)) },
      { scale: "cum", side: 1, stroke: "#f472b6", grid: { show: false }, values: (u, v) => v.map((x) => "$" + x.toFixed(2)) },
    ],
    series: [
      {},
      ...order.map((i) => ({ label: s.features[i], stroke: COLORS[i % COLORS.length], fill: COLORS[i % COLORS.length] + "99", paths: bars, points: { show: false }, value: (u, v, si, idx) => (idx == null ? "--" : "$" + s.values[s.features[i]][idx].toFixed(4)) })),
      { label: "cumulative $", scale: "cum", stroke: "#f472b6", width: 2, value: usd },
    ],
  }, [s.days, ...order.map((i) => tops[i]), s.cumulative], host);
}

function renderThis(root, { activityByAgent, events, current, features, names }, redraw) {
  const points = wakeSeries(activityByAgent);
  const bots = botsOf(points);
  if (state.bot && !bots.includes(state.bot)) state.bot = "";
  const input = "rounded border border-slate-700 bg-slate-900 px-2 py-1";
  const opts0 = names ?? (current ? [current] : []);
  root.innerHTML = `<div class="mb-2 flex flex-wrap items-center gap-3 text-xs text-slate-300">
      ${features ? `<select id="tgFeature" class="${input}">${opts0.map((f) => `<option value="${esc(f)}" ${f === (state.feature || current) ? "selected" : ""}>${esc(f)}</option>`).join("")}</select>` : ""}
      <select id="tgBot" class="${input}"><option value="">All bots</option>${bots.map((b) => `<option value="${esc(b)}" ${b === state.bot ? "selected" : ""}>${esc(b)}</option>`).join("")}</select>
      <label><input type="checkbox" id="tgCache" ${state.hideCache ? "checked" : ""}> hide cache</label>
      <label><input type="checkbox" id="tgLog" ${state.log ? "checked" : ""}> log scale</label>
      <label><input type="checkbox" id="tgBars" ${state.bars ? "checked" : ""}> per-task bars</label></div>
    <div id="tgTotals" class="mb-2 rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300"></div>
    <div id="tgPlot" class="rounded border border-slate-700 bg-slate-950 p-2"></div>`;
  const redo = redraw;
  const fsel = root.querySelector("#tgFeature");
  if (fsel) {
    if (!names) features().then((l) => {
      if (!fsel.isConnected) return;
      fsel.innerHTML = l.map((f) => `<option value="${esc(f)}" ${f === (state.feature || current) ? "selected" : ""}>${esc(f)}</option>`).join("");
    });
    fsel.onchange = (e) => { state.feature = e.target.value; state.bot = ""; redraw(); };
  }
  root.querySelector("#tgBot").onchange = (e) => { state.bot = e.target.value; redo(); };
  root.querySelector("#tgCache").onchange = (e) => { state.hideCache = e.target.checked; redo(); };
  root.querySelector("#tgLog").onchange = (e) => { state.log = e.target.checked; redo(); };
  root.querySelector("#tgBars").onchange = (e) => { state.bars = e.target.checked; redo(); };

  const g = graphData(points, taskStartTimes(events ?? []), state);
  root.querySelector("#tgTotals").innerHTML = totalsHtml(g.totals);
  const host = root.querySelector("#tgPlot");
  if (!g.cols.t.length) {
    host.innerHTML = '<div class="text-xs text-slate-500">No bot activity yet.</div>';
    return;
  }
  const shown = SERIES.filter((s) => !(state.hideCache && s.cache));
  const markerPlugin = {
    hooks: {
      draw: (u) => {
        const { ctx } = u;
        const { top, height } = u.bbox;
        ctx.save();
        ctx.font = `${10 * devicePixelRatio}px sans-serif`;
        ctx.fillStyle = "#94a3b8";
        ctx.strokeStyle = "rgba(148,163,184,0.5)";
        ctx.setLineDash([4, 4]);
        for (const m of g.markers) {
          const x = Math.round(u.valToPos(m.x, "x", true));
          ctx.beginPath();
          ctx.moveTo(x, top);
          ctx.lineTo(x, top + height);
          ctx.stroke();
          ctx.fillText(m.label + (m.end ? " end" : ""), x + 3, top + 10 * devicePixelRatio);
        }
        ctx.restore();
      },
    },
  };
  const barsPath = uPlot.paths.bars({ size: [0.6, 40] });
  const opts = {
    width: Math.max(300, host.clientWidth - 16 || 640),
    height: 320,
    plugins: [markerPlugin],
    scales: { x: { time: true }, y: { distr: state.log ? 3 : 1 }, cost: { auto: true } },
    axes: [
      { stroke: "#94a3b8", grid: { stroke: "#1e293b" } },
      { stroke: "#94a3b8", grid: { stroke: "#1e293b" }, size: 70 },
      { scale: "cost", side: 1, stroke: "#f472b6", grid: { show: false }, values: (u, v) => v.map((x) => "$" + x.toFixed(2)) },
    ],
    series: [
      {},
      ...shown.map((s) => ({ label: s.label, stroke: s.stroke, width: 1.5, spanGaps: false, ...(state.bars ? { fill: s.stroke + "55", paths: barsPath, points: { show: false } } : {}) })),
      { label: "cost $ (cum.)", scale: "cost", stroke: "#f472b6", width: 2, dash: [6, 3], value: (u, v) => (v == null ? "--" : "$" + v.toFixed(4)) },
    ],
  };
  plot = new uPlot(opts, [g.cols.t, ...shown.map((s) => g.cols[s.key]), g.cols.cost], host);
}
