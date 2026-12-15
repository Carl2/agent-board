import { agentColor, kindColor, signalLabel } from "./model.js";

const FONT = "ui-sans-serif, system-ui, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";
const FLASH_MS = 1200;

function ease(p) {
  return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
}

function fit(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxWidth) t = t.slice(0, -1);
  return t + "…";
}

function wrap(ctx, text, maxWidth, maxLines) {
  const lines = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? line + " " + word : word;
      if (ctx.measureText(next).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, "…");
  }
  return lines;
}

export class Graph {
  agents = [];
  edges = [];
  boards = new Map();
  info = new Map();
  selected = null;
  dots = [];
  flashes = new Map();
  rects = new Map();
  scheduled = false;

  constructor(canvas, { onSelect, onAction }) {
    this.onAction = onAction || (() => {});
    this.stopped = new Set();
    this.btns = [];
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onSelect = onSelect;
    new ResizeObserver(() => this.draw()).observe(canvas);
    canvas.addEventListener("click", (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const b = this.btns.find((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
      if (b) return this.onAction(b.action, b.agent);
      let hit = null;
      for (const [name, c] of this.rects) {
        if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) hit = name;
      }
      this.onSelect(hit);
    });
  }

  update({ agents, edges, boards, selected, info, stopped }) {
    this.stopped = stopped ?? new Set();
    this.info = info ?? new Map();
    this.agents = agents;
    this.edges = edges;
    this.boards = boards;
    this.selected = selected;
    this.request();
  }

  launch(ev, duration) {
    if (!this.rects.has(ev.from) || !this.rects.has(ev.to)) return;
    this.dots.push({
      from: ev.from,
      to: ev.to,
      color: kindColor(ev),
      label: signalLabel(ev) + (ev.dup ? " (dup)" : ""),
      t0: performance.now(),
      dur: duration,
    });
    this.request();
  }

  flash(agent, color) {
    this.flashes.set(agent, { t0: performance.now(), color });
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

  layout(w, h) {
    const rects = new Map();
    const cardH = Math.max(140, Math.min(200, (h - 70) / 2));
    const hasGeneral = this.agents.includes("general");
    const hasUser = hasGeneral && this.agents.includes("user");
    const bottom = this.agents.filter((a) => !(hasGeneral && a === "general") && !(hasUser && a === "user"));
    const cardW = Math.max(150, Math.min(260, w / (bottom.length + 1) - 16));
    const place = (name, cx, cy) => rects.set(name, { x: cx - cardW / 2, y: cy - cardH / 2, w: cardW, h: cardH });
    if (hasGeneral) place("general", w / 2, cardH / 2 + 18);
    if (hasUser) place("user", Math.max(cardW / 2 + 8, Math.min(cardW / 2 + 24, w / 2 - cardW - 24)), cardH / 2 + 18);
    const by = hasGeneral ? h - cardH / 2 - 18 : h / 2;
    bottom.forEach((name, i) => place(name, (w * (i + 1)) / (bottom.length + 1), by));
    return { rects, cardH };
  }

  edgePoints(a, b, side) {
    const ra = this.rects.get(a);
    const rb = this.rects.get(b);
    const ca = { x: ra.x + ra.w / 2, y: ra.y + ra.h / 2 };
    const cb = { x: rb.x + rb.w / 2, y: rb.y + rb.h / 2 };
    const dx = cb.x - ca.x;
    const dy = cb.y - ca.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * side;
    const ny = (dx / len) * side;
    const clip = (r, c, sx, sy) => {
      const tx = sx === 0 ? Infinity : r.w / 2 / Math.abs(sx);
      const ty = sy === 0 ? Infinity : r.h / 2 / Math.abs(sy);
      const t = Math.min(tx, ty);
      return { x: c.x + sx * t + nx, y: c.y + sy * t + ny };
    };
    const m = 8;
    return {
      p: clip(ra, ca, dx / len, dy / len),
      q: clip(rb, cb, -dx / len, -dy / len),
      m,
      dir: { x: dx / len, y: dy / len },
    };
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
    const now = performance.now();

    if (!this.agents.length) {
      ctx.fillStyle = "#64748b";
      ctx.font = `14px ${FONT}`;
      ctx.textAlign = "center";
      ctx.fillText("No agents yet. Connect to a NATS server with boards or signals.", w / 2, h / 2);
      ctx.textAlign = "left";
      return;
    }

    const { rects, cardH } = this.layout(w, h);
    this.rects = rects;

    // edges
    for (const [a, b] of this.edges) {
      if (!rects.has(a) || !rects.has(b)) continue;
      const { p, q, dir } = this.edgePoints(a, b, 9);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
      ctx.fillStyle = "#475569";
      ctx.beginPath();
      ctx.moveTo(q.x, q.y);
      ctx.lineTo(q.x - dir.x * 9 - dir.y * 4.5, q.y - dir.y * 9 + dir.x * 4.5);
      ctx.lineTo(q.x - dir.x * 9 + dir.y * 4.5, q.y - dir.y * 9 - dir.x * 4.5);
      ctx.closePath();
      ctx.fill();
    }

    // cards
    this.btns = [];
    let active = false;
    for (const [name, r] of rects) {
      const color = agentColor(name, this.agents);
      const f = this.flashes.get(name);
      let glow = 0;
      if (f) {
        glow = 1 - (now - f.t0) / FLASH_MS;
        if (glow <= 0) this.flashes.delete(name);
        else active = true;
      }
      ctx.save();
      if (glow > 0) {
        ctx.shadowColor = f.color;
        ctx.shadowBlur = 28 * glow;
      }
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, 10);
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = this.selected === name ? 2.5 : 1.5;
      ctx.strokeStyle = glow > 0 ? f.color : this.selected === name ? color : color + "88";
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, 10);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(r.x + 16, r.y + 19, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `600 14px ${FONT}`;
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(name, r.x + 28, r.y + 24);

      const board = this.boards.get(name);
      const meta = this.info.get(name);
      ctx.font = `11px ${FONT}`;
      ctx.fillStyle = "#64748b";
      ctx.textAlign = "right";
      ctx.fillText(board ? `${board.label ?? "rev"} ${board.rev}` : "no board", r.x + r.w - 10, r.y + 23);
      ctx.textAlign = "left";

      // who and where: model, provider and location, plus an online light
      if (meta) {
        const light = !meta.online ? "#475569" : meta.status && meta.status !== "idle" ? "#fbbf24" : "#34d399";
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.arc(r.x + r.w - 14, r.y + 41, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `600 11px ${MONO}`;
        ctx.fillStyle = color;
        ctx.fillText(fit(ctx, meta.model, r.w - 44), r.x + 12, r.y + 44);
        ctx.font = `10px ${FONT}`;
        ctx.fillStyle = "#94a3b8";
        ctx.fillText(fit(ctx, meta.where, r.w - 24), r.x + 12, r.y + 58);
      }

      if (this.stopped.has(name) || (meta && meta.online && meta.status && meta.status !== "idle" && name !== "user")) {
        const stopped = this.stopped.has(name);
        const bw = 56;
        const bx = r.x + r.w - bw - 10;
        const by = r.y + r.h - 26;
        if (stopped) {
          ctx.font = `600 11px ${FONT}`;
          ctx.fillStyle = "#f87171";
          ctx.fillText("stopped", r.x + 12, by + 15);
        }
        ctx.fillStyle = stopped ? "#059669" : "#dc2626";
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, 20, 4);
        ctx.fill();
        ctx.font = `600 11px ${FONT}`;
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.fillText(stopped ? "Resume" : "Stop", bx + bw / 2, by + 14);
        ctx.textAlign = "left";
        this.btns.push({ x: bx, y: by, w: bw, h: 20, action: stopped ? "resume" : "stop", agent: name });
      }

      const lineY = r.y + (meta ? 66 : 34);
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(r.x + 10, lineY);
      ctx.lineTo(r.x + r.w - 10, lineY);
      ctx.stroke();

      ctx.font = `12px ${MONO}`;
      const bodyY = lineY + 20;
      const maxLines = Math.max(2, Math.floor((r.y + r.h - bodyY - 4) / 15) + 1);
      if (board && board.value) {
        ctx.fillStyle = "#cbd5e1";
        wrap(ctx, board.value, r.w - 24, maxLines).forEach((line, i) => ctx.fillText(line, r.x + 12, bodyY + i * 15));
      } else {
        ctx.fillStyle = "#475569";
        ctx.fillText(name === "user" ? "(nothing said yet)" : "(empty)", r.x + 12, bodyY);
      }
    }

    // signal dots
    this.dots = this.dots.filter((d) => {
      const p = (now - d.t0) / d.dur;
      if (p >= 1) {
        this.flashes.set(d.to, { t0: now, color: d.color });
        return false;
      }
      if (!rects.has(d.from) || !rects.has(d.to)) return false;
      const { p: a, q: b } = this.edgePoints(d.from, d.to, 9);
      const e = ease(Math.max(0, p));
      const x = a.x + (b.x - a.x) * e;
      const y = a.y + (b.y - a.y) * e;
      ctx.save();
      ctx.shadowColor = d.color;
      ctx.shadowBlur = 16;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.font = `600 11px ${FONT}`;
      const tw = ctx.measureText(d.label).width;
      ctx.fillStyle = "#020617dd";
      ctx.beginPath();
      ctx.roundRect(x - tw / 2 - 6, y - 30, tw + 12, 18, 6);
      ctx.fill();
      ctx.strokeStyle = d.color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = d.color;
      ctx.textAlign = "center";
      ctx.fillText(d.label, x, y - 17);
      ctx.textAlign = "left";
      return true;
    });

    if (this.dots.length || active || this.flashes.size) this.request();
  }
}
