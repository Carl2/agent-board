import { esc, fmtTime } from "./model.js";

const ICON = { read: "&#128196;", edit: "&#9998;", write: "&#128221;", shell: "$", bash: "$", grep: "&#128269;", glob: "&#128269;" };

export function shortModel(model) {
  return (model ?? "").split("/").slice(1).join("/") || model || "";
}

function lines(s) {
  return s ? String(s).split("\n").length : 0;
}

function firstLine(s, n = 110) {
  const l = String(s ?? "").split("\n")[0];
  return l.length > n ? l.slice(0, n) + "…" : l;
}

export function summarize(a) {
  const i = a.input ?? {};
  const path = i.path ?? i.filePath ?? i.file ?? "";
  switch (a.tool) {
    case "shell":
    case "bash":
      return `<span class="text-slate-400">$</span> ${esc(firstLine(i.command))}`;
    case "read":
      return `read ${esc(path)}`;
    case "edit":
      return `edit ${esc(path)} <span class="text-emerald-400">+${lines(i.newString)}</span> <span class="text-rose-400">&minus;${lines(i.oldString)}</span>`;
    case "write":
      return `write ${esc(path)} <span class="text-emerald-400">+${lines(i.content)}</span>`;
    case "grep":
    case "glob":
      return `${esc(a.tool)} ${esc(i.pattern ?? "")}`;
    default:
      return `${esc(a.tool ?? "tool")} ${esc(firstLine(JSON.stringify(i), 80))}`;
  }
}

function diffHtml(oldS, newS) {
  const del = String(oldS ?? "").split("\n").filter((_, k, arr) => !(k === arr.length - 1 && arr[k] === ""));
  const add = String(newS ?? "").split("\n").filter((_, k, arr) => !(k === arr.length - 1 && arr[k] === ""));
  return (
    del.map((l) => `<div class="bg-rose-500/10 text-rose-300">&minus; ${esc(l)}</div>`).join("") +
    add.map((l) => `<div class="bg-emerald-500/10 text-emerald-300">+ ${esc(l)}</div>`).join("")
  );
}

function toolBody(a) {
  const i = a.input ?? {};
  if (a.tool === "edit") {
    return `<div class="font-mono text-[11px] leading-snug">${diffHtml(i.oldString, i.newString)}</div>`;
  }
  if (a.tool === "write") {
    const body = String(i.content ?? "");
    const preview = body.split("\n").slice(0, 60).join("\n");
    return `<pre class="whitespace-pre-wrap break-all font-mono text-[11px] text-emerald-300/90">${esc(preview)}${lines(body) > 60 ? "\n…" : ""}</pre>`;
  }
  const inp = a.tool === "shell" || a.tool === "bash" ? i.command : JSON.stringify(i, null, 1);
  return `<pre class="whitespace-pre-wrap break-all font-mono text-[11px] text-slate-300">${esc(inp ?? "")}</pre>
    ${a.output ? `<div class="mt-1 text-[10px] uppercase tracking-wide text-slate-500">output${a.exit !== undefined && a.exit !== null ? ` &middot; exit ${a.exit}` : ""}</div><pre class="max-h-60 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-slate-400">${esc(a.output)}</pre>` : ""}`;
}

function fmtTokens(n) {
  return n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n ?? 0);
}

// Group an agent's records by wake: [{wake, items, tokens, cost, end}]
export function groupWakes(recs) {
  const groups = [];
  let cur = null;
  for (const a of recs) {
    if (a.kind === "wake" || !cur) {
      cur = { wake: a.kind === "wake" ? a : null, items: [], input: 0, output: 0, cost: 0, end: null };
      groups.push(cur);
    }
    if (a.kind === "wake") continue;
    if (a.kind === "end") cur.end = a;
    else if (a.kind === "step") {
      cur.input += (a.tokens?.input ?? 0) + (a.tokens?.cache?.read ?? 0);
      cur.output += (a.tokens?.output ?? 0) + (a.tokens?.reasoning ?? 0);
      cur.cost += a.cost ?? 0;
    } else cur.items.push(a);
  }
  return groups;
}

export function changesOf(recs) {
  const files = new Map();
  for (const a of recs) {
    if (a.kind !== "tool" || (a.tool !== "edit" && a.tool !== "write") || a.status === "error") continue;
    const path = a.input?.path ?? a.input?.filePath ?? a.input?.file ?? "?";
    if (!files.has(path)) files.set(path, []);
    files.get(path).push(a);
  }
  return files;
}

// openState (id -> boolean) keeps rows expanded or collapsed as the user left them while new activity streams in.
export function renderActivity(recs, openState) {
  if (!recs.length) return '<div class="text-slate-500">No tool calls recorded for this agent yet.</div>';
  const isOpen = (id, def = false) => (openState.has(id) ? openState.get(id) : def);
  const open = (id, def = false) => (isOpen(id, def) ? " open" : "");

  const files = changesOf(recs);
  const changes = files.size
    ? `<details data-id="changes"${open("changes")} class="mb-2 rounded-md border border-slate-800 bg-slate-950/60">
        <summary class="cursor-pointer px-2 py-1.5 font-medium text-slate-200">Changes <span class="text-slate-500">(${files.size} file${files.size === 1 ? "" : "s"})</span></summary>
        <div class="px-2 pb-2">${[...files.entries()]
          .map(
            ([path, list]) => `<details data-id="f:${esc(path)}"${open("f:" + path)} class="mt-1">
              <summary class="cursor-pointer truncate font-mono text-[11px] text-slate-300">${esc(path)} <span class="text-slate-500">&times;${list.length}</span></summary>
              <div class="mt-1 space-y-1.5 border-l border-slate-700 pl-2">${list.map((a) => `<div>${toolBody(a)}</div>`).join("")}</div>
            </details>`,
          )
          .join("")}</div>
      </details>`
    : "";

  const groups = groupWakes(recs);
  const wakeCount = groups.length;
  const wakes = groups
    .map((g, gi) => {
      const head = g.wake
        ? `${fmtTime(g.wake.ts).slice(0, 8)} &middot; ${g.wake.signals.length} signal${g.wake.signals.length === 1 ? "" : "s"} (${esc(g.wake.signals.map((s) => s.kind).join(", "))})`
        : "earlier activity";
      const tokens = g.input || g.output ? ` &middot; ${fmtTokens(g.input)} in / ${fmtTokens(g.output)} out${g.cost ? " &middot; $" + g.cost.toFixed(4) : ""}` : "";
      const done = g.end ? ` &middot; ${g.end.code === 0 ? "done" : "failed (exit " + g.end.code + ")"} in ${g.end.secs}s` : ' &middot; <span class="text-amber-300">running</span>';
      const rows = g.items
        .map((a, k) => {
          const id = `t:${a.seq ?? gi + "." + k}`;
          if (a.kind === "text") {
            return `<details data-id="${id}"${open(id)} class="py-0.5"><summary class="cursor-pointer truncate text-slate-300">&#128172; ${esc(firstLine(a.text, 90))}</summary><div class="mt-1 whitespace-pre-wrap break-words pl-4 text-slate-300">${esc(a.text)}</div></details>`;
          }
          if (a.kind === "log") {
            return `<div class="truncate py-0.5 text-slate-500">${esc(a.text)}</div>`;
          }
          const bad = a.status === "error" || (a.exit !== undefined && a.exit !== null && a.exit !== 0);
          return `<details data-id="${id}"${open(id)} class="py-0.5">
            <summary class="flex cursor-pointer items-baseline gap-2 ${bad ? "text-rose-300" : "text-slate-300"}">
              <span class="w-4 shrink-0 text-center text-slate-500">${ICON[a.tool] ?? "&#9881;"}</span>
              <span class="min-w-0 flex-1 truncate">${summarize(a)}</span>
              <span class="shrink-0 text-[10px] text-slate-600">${a.ms != null ? a.ms + "ms" : ""}</span>
            </summary>
            <div class="mt-1 rounded border border-slate-800 bg-slate-950/70 p-2">${toolBody(a)}</div>
          </details>`;
        })
        .join("");
      return `<details data-id="w:${gi}"${open("w:" + gi, gi === wakeCount - 1)} class="mb-1">
        <summary class="cursor-pointer rounded bg-slate-800/60 px-2 py-1 text-[11px] text-slate-400">${head}${tokens}${done}</summary>
        <div class="mt-1 space-y-0.5 border-l border-slate-800 pl-2">${rows || '<div class="text-slate-600">no tool calls</div>'}</div>
      </details>`;
    })
    .join("");

  return changes + wakes;
}
