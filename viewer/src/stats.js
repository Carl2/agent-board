// Activity timestamps are milliseconds. A wake's signals identify the task; its
// step records have the same session but no task field of their own.
const TASK_WAKE = new Set(["task_assigned", "changes_requested", "rebase_needed"]);
const zero = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0 });
const number = (n) => typeof n === "number" && Number.isFinite(n) ? n : 0;

function addStep(totals, step) {
  totals.input += number(step.tokens?.input);
  totals.output += number(step.tokens?.output);
  totals.cacheRead += number(step.tokens?.cache?.read);
  totals.cacheWrite += number(step.tokens?.cache?.write);
  totals.reasoning += number(step.tokens?.reasoning);
  totals.cost += number(step.cost);
}

// One point per wake, including running wakes and wakes without token records.
// Accepts a Map or object of agent -> activity records; never mutates input.
export function wakeSeries(activityByAgent) {
  const entries = typeof activityByAgent?.entries === "function" ? activityByAgent.entries() : Object.entries(activityByAgent ?? {});
  const result = [];
  for (const [agent, records] of entries) {
    let current = null;
    for (const record of records) {
      if (record.kind === "wake") {
        const signal = (record.signals ?? []).find((s) => TASK_WAKE.has(s.kind) && s.task);
        current = { t: record.ts, agent, task: signal?.task ?? null, ...zero() };
        result.push(current);
      } else if (record.kind === "end") {
        current = null;
      } else if (record.kind === "step" && current) {
        addStep(current, record);
      }
    }
  }
  return result.sort((a, b) => number(a.t) - number(b.t));
}

// First creation after the last deletion, not the latest update: merged tasks
// may belong to earlier runs and ids may be reused after a task is removed.
export function taskStartTimes(events) {
  const starts = new Map();
  for (const event of events) {
    if (event.type !== "board" || !event.key.startsWith("task.")) continue;
    const id = event.key.slice(5);
    if (event.op !== "PUT") starts.delete(id);
    else if (!starts.has(id)) starts.set(id, event.t);
  }
  return starts;
}

export function taskStats(tasks, activityByAgent, starts = new Map()) {
  const result = Object.create(null);
  for (const task of tasks) result[task.id] = { ...zero(), series: [] };
  for (const point of wakeSeries(activityByAgent)) {
    const stats = result[point.task];
    if (!stats || !Number.isFinite(point.t) || point.t < (starts.get(point.task) ?? 0)) continue;
    stats.series.push(point);
    for (const key of ["input", "output", "cacheRead", "cacheWrite", "reasoning", "cost"]) stats[key] += point[key];
  }
  return result;
}
