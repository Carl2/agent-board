import { wsconnect } from "@nats-io/nats-core";
import { jetstream, jetstreamManager } from "@nats-io/jetstream";
import { Kvm, KvWatchInclude } from "@nats-io/kv";

// Each project has its own workspace in NATS: streams SIGNALS_<ns>, CHAT_<ns>, ACTIVITY_<ns>,
// bucket boards_<ns>, subjects p.<ns>.*. Only the registry and the project list are global.
export const nsOf = (name) => name.replace(/[^A-Za-z0-9_-]/g, "_");

function signalEvent(m) {
  const raw = m.string();
  let body = null;
  try {
    body = JSON.parse(raw);
  } catch {
    /* not JSON, shown raw */
  }
  return {
    type: "signal",
    id: "s" + m.seq,
    seq: m.seq,
    t: m.time.getTime(),
    subject: m.subject,
    to: m.subject.split(".")[3] ?? "?", // p.<ns>.board.<to>.inbox
    from: body?.from ?? "?",
    kind: body?.kind ?? "signal",
    task: body?.task,
    round: body?.round,
    verdict: body?.verdict,
    raw,
  };
}

function boardEvent(e) {
  return {
    type: "board",
    id: "b" + e.revision,
    rev: e.revision,
    t: e.created.getTime(),
    key: e.key,
    op: e.operation,
    value: e.operation === "PUT" ? e.string() : "",
  };
}

export function chatEvent(m) {
  let body;
  try {
    body = JSON.parse(m.string());
  } catch {
    body = { text: m.string() };
  }
  return {
    type: "chat",
    id: "c" + m.seq,
    seq: m.seq,
    t: m.time.getTime(),
    from: body.from ?? m.subject.split(".")[3] ?? "?",
    kind: body.kind ?? "message",
    text: body.text ?? "",
    session: body.session,
    ref: body.ref,
    bugfix: body.bugfix === true,
  };
}

// Publish content first; the signal carries only the mode and message identifiers.
export async function publishUserMessage(js, ns, { text, session, round, ref, bugfix }, ts) {
  const flag = bugfix ? { bugfix: true } : {};
  await js.publish(`p.${ns}.chat.user`, JSON.stringify({ from: "user", kind: "message", text, session, ref, ts, ...flag }));
  await js.publish(`p.${ns}.board.general.inbox`, JSON.stringify({ task: session, from: "user", kind: "user_message", round, ...flag }));
}

export function registryEvent(onRegistry, e) {
  if (!e.key.startsWith("agent.")) return;
  onRegistry(e.operation === "PUT" ? JSON.parse(e.string()) : null, e.key.slice(6));
}

// One NATS connection. Global feeds (registry, projects) run for the whole connection;
// attach(ns) starts the per-project feeds and detach() stops them again.
export async function connect({ url, onStatus, onNotice, onRegistry, onProject }) {
  onStatus({ state: "connecting" });
  const nc = await wsconnect({ servers: url });
  onStatus({ state: "connected" });
  let closing = false;

  (async () => {
    for await (const s of nc.status()) {
      if (s.type === "disconnect") onStatus({ state: "disconnected" });
      if (s.type === "reconnect") onStatus({ state: "connected" });
    }
  })().catch(() => {});
  nc.closed().then((err) => {
    if (!closing) onStatus({ state: "closed", error: err?.message });
  });

  const js = jetstream(nc);
  const kvm = new Kvm(js);
  let jsmP;
  const jsm = () => (jsmP ??= jetstreamManager(nc));

  const watchGlobal = async (bucketName, handler) => {
    const kv = await kvm.open(bucketName);
    const w = await kv.watch();
    for await (const e of w) handler(e);
  };
  watchGlobal("registry", (e) => registryEvent(onRegistry, e)).catch((e) => onNotice(`registry unavailable: ${e.message}`));
  watchGlobal("projects", (e) => onProject(e.key, e.operation === "PUT" ? e.string() : null)).catch((e) =>
    onNotice(`projects unavailable: ${e.message}`),
  );

  let feed = null;

  const detach = () => {
    if (!feed) return;
    feed.stopped = true;
    for (const stop of feed.stops) {
      try {
        stop();
      } catch {
        /* already stopped */
      }
    }
    feed = null;
  };

  const attach = (ns, { onEvent, onActivity }) => {
    detach();
    const f = { ns, stopped: false, stops: [] };
    feed = f;
    const fail = (what) => (e) => {
      if (!f.stopped) onNotice(`${what} for project workspace '${ns}': ${e.message}`);
    };

    const consume = async (stream, handle) => {
      const consumer = await js.consumers.get(stream);
      const msgs = await consumer.consume();
      f.stops.push(() => msgs.stop());
      for await (const m of msgs) {
        if (f.stopped) break;
        handle(m);
      }
    };

    consume(`SIGNALS_${ns}`, (m) => onEvent(signalEvent(m))).catch(fail("signals unavailable"));
    consume(`CHAT_${ns}`, (m) => onEvent(chatEvent(m))).catch(fail("chat unavailable"));
    consume(`ACTIVITY_${ns}`, (m) => {
      try {
        onActivity({ ...JSON.parse(m.string()), seq: m.seq });
      } catch {
        /* ignore malformed */
      }
    }).catch(() => {});
    (async () => {
      const kv = await kvm.open(`boards_${ns}`);
      const watch = await kv.watch({ include: KvWatchInclude.AllHistory });
      f.stops.push(() => watch.stop());
      for await (const e of watch) {
        if (f.stopped) break;
        onEvent(boardEvent(e));
      }
    })().catch(fail("boards unavailable"));
  };

  // One-shot read of a whole ACTIVITY stream (any feature's ns), for the all-features cost view.
  const loadActivity = async (ns) => {
    const info = await (await jsm()).streams.info(`ACTIVITY_${ns}`);
    const total = info.state.messages;
    const out = [];
    if (!total) return out;
    const consumer = await js.consumers.get(`ACTIVITY_${ns}`);
    const msgs = await consumer.consume();
    for await (const m of msgs) {
      try {
        out.push({ ...JSON.parse(m.string()), seq: m.seq });
      } catch {
        /* ignore malformed */
      }
      if (m.info.pending === 0) {
        msgs.stop();
        break;
      }
    }
    return out;
  };

  const listActivityNs = async () => {
    const out = [];
    for await (const i of (await jsm()).streams.list()) if (i.config.name.startsWith("ACTIVITY_")) out.push(i.config.name.slice(9));
    return out;
  };

  const now = () => Date.now();
  const current = () => {
    if (!feed) throw new Error("no active project");
    return feed.ns;
  };

  return {
    attach,
    detach,
    loadActivity,
    listActivityNs,
    close: async () => {
      closing = true;
      detach();
      await nc.close().catch(() => {});
    },
    sendMessage: async (message) => publishUserMessage(js, current(), message, now()),
    execute: async ({ session, specRev, review, round = 0 }) => {
      const ns = current();
      await js.publish(`p.${ns}.chat.user`, JSON.stringify({ from: "user", kind: "execute", text: review ? "Execute (review each task)" : "Execute", session, ts: now() }));
      await js.publish(`p.${ns}.board.general.inbox`, JSON.stringify({ task: session, from: "user", kind: "execute", round, spec_rev: specRev ?? null, review: !!review }));
    },
    // The human's review of a task: the decision and comment go to a board, a note goes to the chat, then the General is woken.
    decide: async ({ task, decision, comment, round }) => {
      const ns = current();
      const kv = await kvm.open(`boards_${ns}`);
      await kv.put(`decision.${task}`, JSON.stringify({ task, decision, comment, round, by: "user", ts: now() }));
      const text = decision === "approved" ? `Approved ${task}` : `Changes requested on ${task}: ${comment || "(no comment)"}`;
      await js.publish(`p.${ns}.chat.user`, JSON.stringify({ from: "user", kind: "decision", text, ts: now() }));
      await js.publish(`p.${ns}.board.general.inbox`, JSON.stringify({ task, from: "user", kind: decision === "approved" ? "task_approved" : "changes_requested", round, n: now() }));
    },
    // The human edits a task's description and acceptance: the same task record, every other field kept.
    saveTask: async (id, fields) => {
      const kv = await kvm.open(`boards_${current()}`);
      const e = await kv.get(`task.${id}`);
      if (!e || !e.value || !e.value.length) throw new Error(`task.${id} not found`);
      const rec = { ...JSON.parse(new TextDecoder().decode(e.value)), ...fields };
      await kv.put(`task.${id}`, JSON.stringify(rec));
    },
    // The human edits a diagram: a new revision (by "user"), the approval resets, the General is woken.
    saveDiagram: async ({ id, title, kind, source, baseRev }) => {
      const ns = current();
      const kv = await kvm.open(`boards_${ns}`);
      let rev = (baseRev ?? 0) + 1;
      try {
        rev = JSON.parse((await kv.get(`diagram.${id}`)).string()).rev + 1;
      } catch {
        /* first revision */
      }
      const ts = now();
      await kv.put(`diagram.${id}`, JSON.stringify({ id, title, kind, source, rev, by: "user", ts }));
      await kv.put("design.state", JSON.stringify({ approved: false, revs: {}, by: "user", ts }));
      await js.publish(`p.${ns}.chat.user`, JSON.stringify({ from: "user", kind: "decision", text: `Edited diagram ${title || id} (revision ${rev})`, ts }));
      await js.publish(`p.${ns}.board.general.inbox`, JSON.stringify({ task: id, from: "user", kind: "diagram_edited", round: rev, n: ts }));
    },
    // The human edits a plot: a new revision (by "user"), same record shape as `board plot write`. No approval, no wake-up.
    deletePlot: async ({ id }) => {
      const kv = await (await kvm.open(`boards_${current()}`));
      await kv.delete(`plot.${id}`);
    },
    savePlot: async ({ id, title, label, source, baseRev }) => {
      const kv = await (await kvm.open(`boards_${current()}`));
      let prev = null;
      try {
        prev = JSON.parse((await kv.get(`plot.${id}`)).string());
      } catch {
        /* first revision */
      }
      const ts = now();
      const rev = (prev?.rev ?? baseRev ?? 0) + 1;
      const revs = [...(prev?.revs?.length ? prev.revs : prev ? [{ rev: prev.rev, source: prev.source, by: prev.by ?? "", ts: prev.ts ?? 0 }] : []), { rev, source, by: "user", ts }];
      const rec = { id, source, rev, revs, by: "user", ts };
      if (title) rec.title = title;
      if (label) rec.label = label;
      await kv.put(`plot.${id}`, JSON.stringify(rec));
    },
    approveDesign: async ({ revs }) => {
      const ns = current();
      const kv = await kvm.open(`boards_${ns}`);
      const ts = now();
      await kv.put("design.state", JSON.stringify({ approved: true, revs, by: "user", ts }));
      await js.publish(`p.${ns}.chat.user`, JSON.stringify({ from: "user", kind: "decision", text: `Approved the design (${Object.keys(revs).length} diagram${Object.keys(revs).length === 1 ? "" : "s"})`, ts }));
      await js.publish(`p.${ns}.board.general.inbox`, JSON.stringify({ task: "design", from: "user", kind: "design_approved", round: 0, n: ts }));
    },
    // Kill switch: agent is a name or "all"; action is "stop" or "resume".
    ctl: async (action, agent) => {
      nc.publish(`p.${current()}.ctl.${action}.${agent}`, JSON.stringify({ from: "user", n: now() }));
      await nc.flush();
    },
    request: async (subject, payload, timeoutMs = 10000) => {
      const reply = await nc.request(subject, JSON.stringify(payload ?? {}), { timeout: timeoutMs });
      return JSON.parse(reply.string());
    },
    saveProject: async (rec) => {
      const kv = await kvm.open("projects");
      await kv.put(`project.${rec.name}`, JSON.stringify(rec));
    },
  };
}
