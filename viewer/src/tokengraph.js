import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { esc } from "./model.js";
import { SERIES, botsOf, graphData, totalsHtml } from "./tokengraphdata.js";
import { taskStartTimes, wakeSeries } from "./stats.js";

// Mutable view state kept across popup redraws.
const state = { bot: "", log: false, hideCache: false, bars: false };
let plot = null;

export function destroyGraph() {
  plot?.destroy();
  plot = null;
}

export function renderTokenGraph(root, { activityByAgent, events }) {
  destroyGraph();
  const points = wakeSeries(activityByAgent);
  const bots = botsOf(points);
  if (state.bot && !bots.includes(state.bot)) state.bot = "";
  const input = "rounded border border-slate-700 bg-slate-900 px-2 py-1";
  root.innerHTML = `<div class="mb-2 flex flex-wrap items-center gap-3 text-xs text-slate-300">
      <select id="tgBot" class="${input}"><option value="">All bots</option>${bots.map((b) => `<option value="${esc(b)}" ${b === state.bot ? "selected" : ""}>${esc(b)}</option>`).join("")}</select>
      <label><input type="checkbox" id="tgCache" ${state.hideCache ? "checked" : ""}> hide cache</label>
      <label><input type="checkbox" id="tgLog" ${state.log ? "checked" : ""}> log scale</label>
      <label><input type="checkbox" id="tgBars" ${state.bars ? "checked" : ""}> per-task bars</label></div>
    <div id="tgTotals" class="mb-2 rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300"></div>
    <div id="tgPlot" class="rounded border border-slate-700 bg-slate-950 p-2"></div>`;
  const redo = () => renderTokenGraph(root, { activityByAgent, events });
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
