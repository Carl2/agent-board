import { agentColor, isTaskKey, kindColor } from "./model.js";

const FONT = "ui-sans-serif, system-ui, sans-serif";
const LABEL_W = 92;
const COL_W = 42;

export class Sequence {
  events = [];
  agents = [];
  pos = 0;
  scroll = 0;
  hover = -1;
  info = new Map();
  scheduled = false;

  constructor(canvas, { onJump, onHover, onLeave }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    new ResizeObserver(() => this.request()).observe(canvas);
    const indexAt = (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      if (x < LABEL_W) return -1;
      const i = Math.floor((x - LABEL_W + this.scroll) / COL_W);
      return i >= 0 && i < this.events.length ? i : -1;
    };
    canvas.addEventListener("click", (e) => {
      const i = indexAt(e);
      if (i >= 0) onJump(i);
    });
    canvas.addEventListener("mousemove", (e) => {
      const i = indexAt(e);
      if (i !== this.hover) {
        this.hover = i;
        this.request();
      }
      if (i >= 0) onHover(this.events[i], e.clientX, e.clientY);
      else onLeave();
    });
    canvas.addEventListener("mouseleave", () => {
      this.hover = -1;
      onLeave();
      this.request();
    });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.scroll = this.clampScroll(this.scroll + e.deltaY + e.deltaX);
      this.manual = true;
      this.request();
    }, { passive: false });
  }

  clampScroll(s) {
    const avail = this.canvas.clientWidth - LABEL_W - 16;
    return Math.max(0, Math.min(s, Math.max(0, this.events.length * COL_W - avail)));
  }

  update({ events, agents, pos, info }) {
    this.info = info ?? new Map();
    this.events = events;
    this.agents = agents;
    this.pos = pos;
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

  lanes() {
    const lanes = [...this.agents];
    if (this.events.some((e) => e.type === "board" && isTaskKey(e.key))) lanes.push("tasks");
    return lanes;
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

    const lanes = this.lanes();
    if (!lanes.length) return;
    const top = 30;
    const gap = Math.min(64, (h - top - 22) / Math.max(1, lanes.length - 1));
    const laneY = new Map(lanes.map((l, i) => [l, top + i * gap]));

    const avail = w - LABEL_W - 16;
    const total = this.events.length * COL_W;
    let target = 0;
    if (total > avail) target = this.clampScroll((this.pos - 0.5) * COL_W - avail * 0.6);
    if (!this.manual) {
      const diff = target - this.scroll;
      if (Math.abs(diff) > 0.5) {
        this.scroll += diff * 0.25;
        this.request();
      } else {
        this.scroll = target;
      }
    }
    const colX = (i) => LABEL_W + (i + 0.5) * COL_W - this.scroll;

    ctx.save();
    ctx.beginPath();
    ctx.rect(LABEL_W, 0, w - LABEL_W, h);
    ctx.clip();

    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 5]);
    for (const [lane, y] of laneY) {
      ctx.beginPath();
      ctx.moveTo(LABEL_W, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    const current = this.pos - 1;
    if (current >= 0) {
      ctx.fillStyle = "#ffffff0d";
      ctx.fillRect(colX(current) - COL_W / 2, 8, COL_W, h - 16);
    }
    if (this.hover >= 0) {
      ctx.fillStyle = "#ffffff08";
      ctx.fillRect(colX(this.hover) - COL_W / 2, 8, COL_W, h - 16);
    }

    this.events.forEach((ev, i) => {
      const x = colX(i);
      if (x < LABEL_W - COL_W || x > w + COL_W) return;
      const color = kindColor(ev);
      ctx.globalAlpha = i < this.pos ? 1 : 0.28;
      if (ev.type === "signal") {
        const y1 = laneY.get(ev.from);
        const y2 = laneY.get(ev.to);
        if (y2 === undefined) return;
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = i === current ? 3 : 2;
        if (y1 !== undefined && y1 !== y2) {
          ctx.setLineDash(ev.dup ? [3, 3] : []);
          ctx.beginPath();
          ctx.moveTo(x, y1);
          ctx.lineTo(x, y2);
          ctx.stroke();
          ctx.setLineDash([]);
          const s = y2 > y1 ? 1 : -1;
          ctx.beginPath();
          ctx.moveTo(x, y2);
          ctx.lineTo(x - 5, y2 - s * 9);
          ctx.lineTo(x + 5, y2 - s * 9);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, y1, 3, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(x, y2, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.font = `600 10px ${FONT}`;
        ctx.textAlign = "center";
        const my = y1 !== undefined ? (y1 + y2) / 2 : y2 - 12;
        const txt = (ev.round !== undefined ? "r" + ev.round : "") + (ev.dup ? " dup" : "");
        ctx.fillStyle = "#020617cc";
        const tw = ctx.measureText(txt).width;
        if (txt) ctx.fillRect(x - tw / 2 - 2, my - 7, tw + 4, 13);
        ctx.fillStyle = color;
        ctx.fillText(txt, x, my + 3);
        ctx.textAlign = "left";
      } else if (ev.type === "chat") {
        const y = laneY.get(ev.from);
        if (y === undefined) return;
        ctx.fillStyle = "#0f172a";
        ctx.strokeStyle = color;
        ctx.lineWidth = i === current ? 3 : 2;
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const lane = isTaskKey(ev.key) ? "tasks" : ev.key;
        const y = laneY.get(lane);
        if (y === undefined) return;
        const r = i === current ? 7 : 5.5;
        ctx.fillStyle = "#0f172a";
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, y - r);
        ctx.lineTo(x + r, y);
        ctx.lineTo(x, y + r);
        ctx.lineTo(x - r, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    });
    ctx.globalAlpha = 1;

    const cx = LABEL_W + this.pos * COL_W - this.scroll;
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, 6);
    ctx.lineTo(cx, h - 6);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    ctx.font = `600 12px ${FONT}`;
    for (const [lane, y] of laneY) {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, y - 11, LABEL_W - 4, 22);
      const color = lane === "tasks" ? "#22d3ee" : agentColor(lane, this.agents);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(14, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#cbd5e1";
      const meta = this.info.get(lane);
      ctx.fillText(lane, 26, meta && gap >= 34 ? y - 1 : y + 4);
      if (meta && gap >= 34) {
        ctx.font = `9px ${FONT}`;
        ctx.fillStyle = "#64748b";
        ctx.fillText(meta.model.length > 15 ? meta.model.slice(0, 14) + "…" : meta.model, 26, y + 11);
        ctx.font = `600 12px ${FONT}`;
      }
    }
    ctx.fillStyle = "#475569";
    ctx.font = `10px ${FONT}`;
    ctx.fillText("event order →", LABEL_W + 4, 14);
  }
}
