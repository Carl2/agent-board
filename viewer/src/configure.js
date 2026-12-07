import { esc } from "./model.js";

const RANK = { trivial: 0, easy: 1, hard: 2 };
const rank = (v) => RANK[v] ?? RANK.hard;

export const canConfigure = (task) => !!task && task.owner === "developer" && task.status !== "merged";

export function tierWarning(task, bot) {
  if (!task || !bot || rank(bot.tier) >= rank(task.difficulty)) return "";
  return `${task.id} is "${task.difficulty ?? "hard"}" but ${bot.name} is a "${bot.tier ?? "hard"}" bot: it may struggle.`;
}

const STATE_COLOR = { free: "text-emerald-300", busy: "text-amber-300", offline: "text-slate-500" };

export function botRows(task, bots) {
  if (!bots.length) return '<div class="text-xs text-slate-500">No developer bots found.</div>';
  return bots
    .map((b) => {
      const mark = task.pinned_bot === b.name ? " (pinned)" : task.assignee === b.name ? " (current)" : "";
      return `<button type="button" data-bot="${esc(b.name)}" class="mb-1 flex w-full items-center gap-3 rounded border border-slate-700 bg-slate-950/60 px-3 py-2 text-left text-sm hover:border-slate-500">
        <span class="font-semibold text-slate-100">${esc(b.name)}${mark}</span>
        <span class="flex-1 truncate font-mono text-[11px] text-slate-400">${esc(b.model ?? "?")}</span>
        <span class="text-[11px] text-slate-400">${esc(b.tier ?? "hard")}</span>
        <span class="text-[11px] ${STATE_COLOR[b.state] ?? ""}">${esc(b.state)}</span>
      </button>`;
    })
    .join("");
}

// Sends the pin request; resolves to { ok, text, warning }.
export async function pinBot(conn, project, task, bots, botName) {
  let res;
  try {
    res = await conn.request("ops.user.pin", { project, task: task.id, bot: botName }, 60000);
  } catch (e) {
    return { ok: false, text: `Request failed: ${e.message ?? e}`, warning: "" };
  }
  const warning = res.warning || tierWarning(task, bots.find((b) => b.name === botName));
  return res.ok ? { ok: true, text: res.message ?? "Done", warning } : { ok: false, text: res.error ?? "Refused", warning: "" };
}
