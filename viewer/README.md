# Agent Board viewer

Read-only web viewer for the Agent Board NATS proof of concept. It shows the
signals (JetStream stream `SIGNALS`) and the boards (KV bucket `boards`) as a
live graph, a sequence timeline, a task panel and an event log. It can replay a
finished run and follows new events live.

The page talks to NATS directly over WebSocket, so there is no backend.

## Run

First build the viewer from this directory: `npm install && npm run build`.
The generated `dist/` files are not tracked. Rebuild after changing source or dependencies.

1. Start NATS with the WebSocket listener (config in `../nats.conf`):
   ```sh
   nats-server -c ../nats.conf
   ```
2. Serve this folder and open it:
   ```sh
   python3 -m http.server 8090 --bind 127.0.0.1     # or: npm run serve
   # http://127.0.0.1:8090/
   ```
3. The WebSocket URL is in the header and is remembered in the browser. The viewer follows the active
   project: it shows that project's chat, boards, signals and tool calls and switches when the project changes.

Streams and buckets are created per project by the runner (see `../runner/README.md`).

## Use

- Graph: one card per agent with its current board; dots are signals in flight.
  Click a card to inspect the board and its revisions.
- Timeline: one lane per agent plus a `tasks` lane. Arrows are signals, diamonds
  are board writes, dashed arrows are duplicate signals. Click to jump there.
- Controls: play, pause, step, scrub, speed. Keyboard: space, left and right arrows.
- `LIVE` means the view is at the newest event, so new events animate as they arrive.

## General chat tab (the first tab, and the one you land on)

- You write what you want (for example the task list for a repo) in the box and
  press Enter. The text goes to the project's chat stream on `p.<ns>.chat.user`, then a content-free
  `user_message` signal (round = your message number in this request) wakes the General
  on `p.<ns>.board.general.inbox`.
- The General answers on `p.<ns>.chat.general` (`"kind":"question"` makes the bubble purple
  and shows "The General is waiting for your answer") and keeps the agreed requirements
  in the `spec` board key, shown on the right.
- Execute (asks for confirmation) posts an `execute` signal with `task` = the request id
  and `spec_rev` = the spec revision you saw. After that the next message starts a new request.
- The `user` shows as a card and a lane in the Board tab, so you can see your own
  messages and Execute as signals in the graph and the timeline.
- Message shapes: chat `{"from","kind":"message|question|execute","text","session"}`;
  signal `{"task":"<request id>","from":"user","kind":"user_message|execute","round":N}`.

## Branches tab

A subway-style map of the General's git clone: one lane for your base branch, one for the feature branch and one per
bot branch, commits left to right in the order they were made. A bot branch forks off the feature branch, and its
finished work comes back through a merge commit labelled with the task id. The table below lists every branch, who owns it,
how many commits are not merged yet and whether it is merged. After delivery the feature branch is marked "delivered to
your repo". The graph updates a few seconds after any branch moves (a bot pushing a finished task, a merge).
Bots only appear when they push, so work in progress inside a bot's own clone is not shown. Hover a commit for details.

## Who is who: models and where they run

Every bot card (and timeline lane) shows its model, provider and location, plus a light:
green = online and idle, amber = working, grey = its runner is not running. This comes from the
KV bucket `registry`, which each runner keeps up to date. Click a card for the full picture.

## Tool calls (the Details panel)

Click a bot to see its board, then **Activity**: one group per wake (signals, tokens, cost, how long),
and inside it every tool call as a collapsible row (shell commands with output, reads, searches).
**Changes** lists the files it edited or wrote, with diffs. Rows stay open or closed as you left them.
Needs the `ACTIVITY` stream (created by the runner).

## Design tab (chat tab, right side)

Opens by itself when the General draws a diagram; `[[diagram:id]]` in a General message is a button that opens it.
- **Click an element** (state, component, arrow) to comment on it: the comment goes to the General as a chat message that remembers which element it is about.
- **Source and revisions**: edit the PlantUML text (live preview, errors with line numbers, Save only when valid), or look at older revisions.
  Your edit is a new revision by you; the General treats it as a decision.
- **Expand** shows the picture large. **Approve design** unlocks the plan; any later change resets it.
- The Plan tab has a **List / Graph** toggle; the graph shows task dependencies coloured by status.
- Pictures are rendered on the server and the SVG is sanitised again in the page (no links, scripts or handlers).
- Browser test: `test/run-design-test.sh` (throwaway NATS, headless Chrome, no LLM).

## Plots tab (chat tab, right side, next to Design)

Matplotlib plots made by the bots or by you. Same pattern as Design: pill list, Python source editor, revision list.
There is no Approve: plots never block Execute.
- Edit the source and **Save** for a new revision by you; the picture is drawn by the runner (`ops.plot.render`, 30 s limit), errors are shown under the picture.
- **Re-render** asks the runner to draw the current source again, bypassing the viewer's render cache (useful when the picture looks stale).
- **Delete** removes the plot and its revisions from the board after a confirmation prompt. This cannot be undone.
- **Click a picture** (plot or design diagram) to open it large in an overlay; **Expand** does the same.
- **Export** (or right-click the picture): download the SVG, download the `.py` source, or **Save to repo** (source, image or both) into `docs/plots/<id>/` on the feature branch.
- Comments go to the General as chat messages that name the plot and revision.

## Sprocket menu (settings)

The sprocket button next to the tabs opens the Config panel. It has tabs for:
- **Agent configuration**: lists the configs in `runner/agents/` (via `ops.config.list`) and marks the active one. Click another config to make it active (`ops.config.select`). Selection is greyed out while any bot is working. A **Restart needed** notice means the runner is still using the old config; use **System → Restart** (`ops.config.restart`) when the bots are idle.
- **Agents**: the **Agents panel** for editing `runner/agents/<name>.json`. Add a config with a name, workdir, providers and exactly one general. Add, edit or remove developer bots, including rename, model, tier (`trivial`, `easy`, `hard`) and enabled state; edit the general or its workdir/providers; rename the general; and delete a non-active config. The general cannot be removed or a second one added. Model names come from `ops.config.models` with cost and an edited/free-text fallback. Create and edit controls are disabled while an agent is busy, and successful writes show **Restart needed** because a runner restart is required to load them.
- **Locales**: named environment settings (`ops.locale.*`).
- **Token graph**: per-feature and all-feature cost views.
- **System**: restarts the runner and bots (`ops.config.restart`), also greyed out while any bot is working.

## Files tab

Browse the code of any branch (this run's feature branch and the bots' branches first, then the real repo's branches). Nothing here
touches your working tree: files are read with git from the General's clone (or from the repo itself when there is no clone).
- **Tree, colouring, search**: folders open on click; syntax colouring by file type (CodeMirror: C/C++, Python, JS/TS, JSON, Markdown, HTML/CSS, YAML, Rust, CMake, shell, TOML, ...). Search by file name or by text; Ctrl-F searches inside the file.
- **Double-click a name** to see where it is defined (a ranked text search: declarations and definitions first, calls last; not a language server). Click a hit to jump there.
- **History** lists the commits that touched the file; click one to see its change.
- **Comment on code**: click a line number (shift-click for a range), press Comment and write. The General gets the file, lines, branch and commit and the quoted code; a chip in the chat opens the same lines again.
- **Edit on your own branch**: press Edit, change the file, press Save (or Ctrl-S). The first save starts your branch `user/<n>` from the branch you were looking at; every save is a commit. The bots keep working meanwhile, your branch only gets behind.
  - *Update from <base>* merges the base branch into yours; a conflict opens in the editor with its markers and you press Mark resolved, then Finish update.
  - *Merge into <feature>* asks the General (build and test first, same gate as for a bot). If your branch is not based on the run's feature branch, *Deliver as its own branch* builds, tests and pushes it to the repo as a branch of its own; your working tree is never touched.
  - *Discard branch* throws it away. New files: **+ New file**.
- Your clone is `<workdir>/<project>/user/repo`: a normal git repository you can also open in your own editor.

## Plan and READY (chat tab, right side)

Requirements and Plan are two tabs. When the General calls `board ready` the badge turns green
("READY for Execute"), the Plan tab opens and the Execute button lights up. Any later change to the
spec makes it a DRAFT again. The request id comes from the chat itself, so any browser can press Execute.

## Project tab

Projects (repo path, base branch, notes for the agents) live in the KV bucket `projects`; the General's runner
checks the repo when you save. Activating one switches the whole view and the agents to that project's own
workspace (chat, spec, plan, tool calls); each project keeps its own history. It is refused while an agent is working. **Archive and reset** saves
the whole run to `runner/archive/` and clears NATS (git is not touched).

## Task prompt popup

In the Plan tab, click a task's title to open its popup: editable description and acceptance, and a read-only preview of the
prompt the bot gets (as built by `wake_details()` in `runner/runner.py`, plus the latest feedback on a rework). The bot reads
description and acceptance from the task record. Save rewrites `task.<id>` with all other fields kept. Editing is only possible
while the task is planned or sent back for changes; otherwise the popup is read-only.

## Build

```sh
npm install
npm run build     # dist/app.js and dist/app.css (esbuild), dist/tailwind.css (Tailwind CLI)
```

`dist/` is generated locally and ignored by git. The NATS client
libraries and Tailwind are bundled locally, so nothing loads from a CDN.

## Token graph tabs

Config > Token graph has two tabs. "This feature" is the per-bot graph, with a dropdown to show any
recorded feature (its history is read from the NATS `ACTIVITY_*` streams, so deleted features stay
selectable; task markers are only shown for the active feature). "All features" shows stacked cost
bars per feature and day with a cumulative line, and a table of feature, tokens, cost and share %.
"Only features still on disk" hides features whose record was removed. `n/a` marks features whose
runs recorded no cost.
