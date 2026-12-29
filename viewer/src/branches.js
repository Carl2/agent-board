import { agentColor, fmtTime } from "./model.js";

const FONT = "ui-sans-serif, system-ui, sans-serif";
const LABEL_W = 178;
const COL_W = 60;
const TOP = 46;

function laneColor(lane, agents) {
  if (lane.kind === "main") return "#94a3b8";
  if (lane.kind === "feature") return "#f59e0b";
  return lane.bot ? agentColor(lane.bot, agents) : "#38bdf8";
}

// Subway-style map of the General's clone: one lane per branch, commits left to right in the order they were made.
export class BranchGraph {
  graph = null;
  agents = [];
  info = new Map();
  scroll = 0;
  manual = false;
  hover = -1;
  pos = [];
  scheduled = false;

  constructor(canvas, { onHover, onLeave }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    new ResizeObserver(() => this.request()).observe(canvas);
    let drag = null;
    canvas.addEventListener("mousedown", (e) => {
      drag = { x: e.clientX, s: this.scroll };
      canvas.style.cursor = "grabbing";
    });
    window.addEventListener("mouseup", () => {
      drag = null;
      canvas.style.cursor = "";
    });
    window.addEventListener("mousemove", (e) => {
      if (!drag) return;
      this.scroll = this.clamp(drag.s - (e.clientX - drag.x));
      this.manual = true;
      this.request();
    });
    canvas.addEventListener("mousemove", (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      let best = -1;
      let bestD = 14;
      this.pos.forEach((p, i) => {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      if (best !== this.hover) {
        this.hover = best;
        this.request();
      }
      if (best >= 0) onHover(this.graph.commits[best], e.clientX, e.clientY);
      else onLeave();
    });
    canvas.addEventListener("mouseleave", () => {
      this.hover = -1;
      onLeave();
      this.request();
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.scroll = this.clamp(this.scroll + e.deltaY + e.deltaX);
        this.manual = true;
        this.request();
      },
      { passive: false },
    );
  }

  clamp(s) {
    const n = this.graph?.commits.length ?? 0;
    const avail = this.canvas.clientWidth - LABEL_W - 24;
    return Math.max(0, Math.min(s, Math.max(0, n * COL_W - avail)));
  }

  update(graph, agents, info) {
    this.graph = graph;
    this.agents = agents;
    this.info = info ?? new Map();
    this.manual = false;
    this.request();
  }

  request() {
    if (this.scheduled) return;
    this.scheduled = true;
    requestAnimationFrame(() => {
      this.scheduled = false;
      this.draw();
    });
  }

  draw() {
    const canvas = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.pos = [];

    const g = this.graph;
    if (!g || !g.feature) {
      ctx.fillStyle = "#64748b";
      ctx.font = `14px ${FONT}`;
      ctx.textAlign = "center";
      ctx.fillText("No branches yet.", w / 2, h / 2 - 8);
      ctx.font = `12px ${FONT}`;
      ctx.fillText("When the run starts, the General creates the feature branch and every bot branch shows up here.", w / 2, h / 2 + 14);
      ctx.textAlign = "left";
      return;
    }

    const lanes = g.lanes;
    const gap = Math.max(34, Math.min(70, (h - TOP - 30) / Math.max(1, lanes.length - 1)));
    const laneY = new Map(lanes.map((l, i) => [l.name, TOP + i * gap]));
    const colors = new Map(lanes.map((l) => [l.name, laneColor(l, this.agents)]));
    const avail = w - LABEL_W - 24;
    const total = g.commits.length * COL_W;
    if (!this.manual) this.scroll = this.clamp(total - avail);
    const index = new Map(g.commits.map((c, i) => [c.sha, i]));
    const px = (i) => LABEL_W + (i + 0.5) * COL_W - this.scroll;

    ctx.save();
    ctx.beginPath();
    ctx.rect(LABEL_W, 0, w - LABEL_W, h);
    ctx.clip();

    // lane guides
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 6]);
    for (const l of lanes) {
      ctx.strokeStyle = "#1e293b";
      ctx.beginPath();
      ctx.moveTo(LABEL_W, laneY.get(l.name));
      ctx.lineTo(w, laneY.get(l.name));
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // edges
    g.commits.forEach((c, i) => {
      const x = px(i);
      const y = laneY.get(c.lane);
      c.parents.forEach((p, k) => {
        const pi = index.get(p);
        if (pi === undefined) return;
        const parent = g.commits[pi];
        const x0 = px(pi);
        const y0 = laneY.get(parent.lane);
        const merge = k > 0;
        ctx.strokeStyle = merge ? colors.get(parent.lane) : colors.get(parent.lane === c.lane ? c.lane : c.lane);
        ctx.lineWidth = merge ? 3 : 2.5;
        ctx.globalAlpha = merge ? 0.95 : 0.8;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        if (y0 === y) ctx.lineTo(x, y);
        else ctx.bezierCurveTo(x0 + (x - x0) * 0.55, y0, x0 + (x - x0) * 0.45, y, x, y);
        ctx.stroke();
      });
    });
    ctx.globalAlpha = 1;

    // commits
    g.commits.forEach((c, i) => {
      const x = px(i);
      const y = laneY.get(c.lane);
      this.pos.push({ x, y });
      const isMerge = c.parents.filter((p) => index.has(p)).length > 1;
      const color = colors.get(c.lane);
      const r = isMerge ? 8 : 6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = isMerge ? color : "#0f172a";
      ctx.fill();
      ctx.lineWidth = this.hover === i ? 3.5 : 2.5;
      ctx.strokeStyle = this.hover === i ? "#ffffff" : isMerge ? "#0f172a" : color;
      ctx.stroke();
      const m = c.subject.match(/^Merge (\S+?):/);
      if (m) {
        ctx.font = `700 11px ${FONT}`;
        const tw = ctx.measureText(m[1]).width;
        ctx.fillStyle = "#020617dd";
        ctx.beginPath();
        ctx.roundRect(x - tw / 2 - 5, y - 30, tw + 10, 17, 5);
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.fillText(m[1], x, y - 17.5);
        ctx.textAlign = "left";
      }
    });

    // tip markers
    ctx.font = `600 10px ${FONT}`;
    for (const l of lanes) {
      const tip = g.commits.findIndex((c) => c.sha.startsWith(l.tip ?? "#"));
      if (tip < 0) continue;
      const x = px(tip) + 12;
      const y = laneY.get(l.name);
      const label = (g.head === l.name ? "HEAD → " : "") + (l.kind === "bot" ? l.name.split("/").slice(2).join("/") || l.name : l.name);
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = "#020617cc";
      ctx.beginPath();
      ctx.roundRect(x - 3, y - 8, tw + 10, 16, 5);
      ctx.fill();
      ctx.fillStyle = colors.get(l.name);
      ctx.fillText(label, x + 2, y + 3);
      if (l.kind === "feature" && g.delivered) {
        ctx.fillStyle = "#34d399";
        const t = "delivered to your repo";
        const tw2 = ctx.measureText(t).width;
        ctx.fillStyle = "#064e3bcc";
        ctx.beginPath();
        ctx.roundRect(x - 3, y + 10, tw2 + 10, 16, 5);
        ctx.fill();
        ctx.fillStyle = "#6ee7b7";
        ctx.fillText(t, x + 2, y + 22);
      }
    }
    ctx.restore();

    // lane labels (fixed on the left)
    for (const l of lanes) {
      const y = laneY.get(l.name);
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, y - 20, LABEL_W - 6, 40);
      ctx.fillStyle = colors.get(l.name);
      ctx.beginPath();
      ctx.arc(14, y - 3, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `600 12px ${FONT}`;
      ctx.fillStyle = "#e2e8f0";
      let name = l.name;
      while (name.length > 3 && ctx.measureText(name).width > LABEL_W - 40) name = name.slice(0, -2);
      ctx.fillText(name === l.name ? name : name + "…", 26, y);
      ctx.font = `10px ${FONT}`;
      ctx.fillStyle = "#64748b";
      const meta = l.kind === "main" ? "your base branch" : l.kind === "feature" ? "the General's branch" : (this.info.get(l.bot)?.model ?? l.bot ?? "");
      ctx.fillText(meta, 26, y + 13);
    }
    ctx.font = `10px ${FONT}`;
    ctx.fillStyle = "#475569";
    ctx.fillText("time →", LABEL_W + 6, 14);
  }
}

export function describeCommit(c) {
  return `<div class="font-mono text-amber-300">${c.short}</div><div class="text-slate-100">${c.subject.replace(/</g, "&lt;")}</div>
    <div class="text-slate-400">${c.author.replace(/</g, "&lt;")} &middot; ${fmtTime(c.ts).slice(0, 8)} &middot; on ${c.lane.replace(/</g, "&lt;")}</div>`;
}
