# Agent runner

Wakes AI agents when signals arrive, runs them with `opencode`, and streams what they do to NATS.

## Run

```sh
cd runner
.venv/bin/python -u runner.py general      # one process per agent; "general" also serves project and archive operations
.venv/bin/python runner.py --register      # publish every configured agent (model, location) as offline
```

Create the venv once: `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`.
The runner needs the same `HOME` as your opencode setup (providers and the Mac Studio config live there).

## Files

- `agents/<name>.json`: configs (the active one is named in `agents.active`, git-ignored, default `default`; see `ops.config.*` below), each with one `general`, developer bots, a `workdir`, and provider labels shown in the viewer ("GitHub Copilot, cloud" / "Mac Studio, local llama.cpp").
- `locales/<name>.env`: named project/machine environment settings; `locale.active` selects the name, defaulting to `default`.
  Both are local, git-ignored settings. Copy `locales/default.env.example` to `locales/default.env` for manual setup.
- `roles/common.md` and `roles/<role>.md`: the prompts. `common.md` is filled in from the active project (repo, base branch, notes).
- `board.py` (`bin/board`): the tool the agents call. `board project add|use|list` manages projects from the shell.
- `logs/`: raw `opencode run --format json` output per wake. `archive/`: runs saved by "Archive and reset".

`../start.sh` reads the active locale at startup and exports its `KEY=VALUE` settings to the runner and agents; it never changes
the selection. Shell environment variables win over locale values. `WORKDIR` maps to `AGENTBOARD_WORKDIR` if that variable is
unset, overriding any `workdir` in the agent configuration. The first launch copies a legacy `../local.env` to
`locales/default.env` if the latter does not exist. Use the viewer's **Locales** settings to select, edit, add, copy or delete
locales, then **System → Restart** when agents are idle to apply changes. Direct invocations of `runner.py` or `team.sh` do not
load a locale themselves; export the desired variables first or use `../start.sh`.

## Features

Each project can have multiple features, with one active at a time. A feature has its own chat, boards, signals and tool calls;
its branch is `feature/<name>`. Feature names contain only lowercase letters, digits and dashes. Use `board feature list`,
`board feature add <name>`, and `board feature use <name>` for the active project. Switching is refused while an online bot
with a recent heartbeat is working or retrying, and allowed when the bots are idle. Switching changes the active namespace and
returns the feature's branch; each feature's workspace retains its history.

New features use `<ns> = <project>-<feature>`; in the project part, characters other than letters, digits, `_` and `-` become
`_`. On first use, an existing project's workspace is registered as feature `main`: it keeps its original `<ns>` (the sanitized
project name) and data, rather than copying it to `<project>-main`. The global KV `projects` stores feature records at
`feature.<project>.<feature>` and the selected name at `featureactive.<project>`.

| Per feature | Name |
|---|---|
| signals | stream `SIGNALS_<ns>`, subjects `p.<ns>.board.<agent>.inbox` |
| chat | stream `CHAT_<ns>`, subjects `p.<ns>.chat.<from>` (status pings `working` / `idle`, messages, questions) |
| tool calls | stream `ACTIVITY_<ns>`, subjects `p.<ns>.activity.<agent>`: `wake`, `tool` (input, output, exit, ms), `text`, `step` (tokens, cost), `end` |
| boards | KV `boards_<ns>`: `spec`, `spec.state` (`{"ready":true,"spec_rev":N}`), `task.<id>`, agent boards |
| handled signals | KV `seen_<ns>` |
| branch graph | KV `boards_<ns>` key `git.graph`: lanes, commits and branches of the General's clone, published by the General's runner within seconds of any branch change |

Global: KV `registry` (`agent.<name>`: model, provider, location, host, online, status, lastSeen, heartbeat every 15 s)
and KV `projects` (`project.<name>` records and `_active`, plus feature records and selections). The runner creates a feature's
workspace when activated and follows the active project and feature: after a switch every agent listens on the new inbox.

## Bug fix / Ad hoc

The chat's **Bug fix / Ad hoc** toggle marks the `user_message` signal with `bugfix: true` and the General's wake identifies the marked message. The General skips the spec, design, plan and Execute flow for that request and chooses among:

- **Ad hoc:** run a build or test, find a file, answer a question or make a plot such as LOC over time. No code change means no branch, task or approval.
- **Small fix (normally 1–2 files):** the General makes the fix itself on `fix/<name>` using the commands below. The human approves in the Plan tab before it is merged and gated.
- **Larger fix that is still one task:** the General creates one normal developer task and prefers the bot that built the related task (`board reassign <id> <bot>` or `board dispatch`). This existing flow uses `bot/<bot>/<id>`, based on the feature branch, rather than `fix/<name>`; it requires human approval before `board merge <id>`, even if ordinary task review is off. The merge runs the build/test gate.
- **Big change or new design:** the General suggests the full flow instead.

For a General-made fix, a run with a feature branch must already exist, including a delivered run. The commands operate in the General's clone, never directly in the real repo:

```sh
board fix start <name>                # create fix/<name> from the run's feature branch; print the clone path
# Edit the fix in that clone.
board fix commit <name> -m "message"  # commit and put F<name> in review
# Wait for the human's approval in the Plan tab.
board fix merge <name>                # merge into the feature branch, then run the configured gate
```

`start` refuses an existing fix branch and discards tracked dirty changes in the General's clone. `commit` requires that branch to be checked out and refuses more than five changed files. `merge` accepts a task in review or done; the caller must wait for human approval, since the command does not check the decision itself. A conflict or failed gate leaves the fix unmerged; a failed gate rolls back the merge. After a previously delivered feature is updated and all developer tasks are merged, `board deliver` pushes the updated feature branch to the real repo. The existing normal developer-task delegation flow does not create `fix/<name>` branches.

## Kill switch

Use **Stop** on an agent square to kill that agent's running opencode process and leave it stopped. For a developer, the current task is marked `blocked` and remains on its branch. Use **Stop all** in the header to stop every agent, including the General; other agents continue independently. A stopped agent ignores task and other wake signals until the human sends it a chat message or presses **Resume** on its square. Resume clears the stopped state and makes the previously blocked task `in_progress` again.

The NATS control subjects are `p.<ns>.ctl.stop.<agent>` for one agent, `p.<ns>.ctl.stop.all` for every agent, and `p.<ns>.ctl.resume.<agent>` to resume one agent.

## Prompts, sessions and caching

Providers bill cached input (the same text at the start of a request) at a fraction of the price, so the runner keeps what
never changes at the start and what changes at the end:

- **Static instructions in the system prompt.** The role text, the `board` tool description and the project notes are written to
  `<workdir>/<ns>/<agent>/instructions.md` and passed to opencode with the `instructions` setting, injected per run through the
  `OPENCODE_CONFIG_CONTENT` environment variable (nothing is written into the agent's clone). The file is byte-identical between
  wakes, so the cache keeps matching, also across sessions. The user message of a wake is only the signals.
- **One opencode session per developer task.** A developer's first wake of a task starts a session; rework and rebase wakes of the
  same task continue it (`--session ses_agentboard_<agent>_<project>_<run start>_<task>`), so the bot still has the code and the
  feedback in context. A new task starts a new, clean session, and the run start is part of the id, so an archived and restarted run
  never resumes an old session. The General is stateless and starts a fresh session every wake (it reads the boards).
- **Measured** (Claude via Copilot, a fresh session each time): role text in the user message 4,286 new tokens and $0.0118 for the
  first request; the same text in `instructions` 924 new tokens and $0.0037. The cache lives for a few minutes (about 5 for Claude by
  default), so a long pause means the next wake pays full price once.

## Operations (request/reply on NATS, served by the `general` runner)

- `ops.project.check` `{repo, base}`: is it a git repo, does the branch exist, how many uncommitted changes.
- `ops.project.activate` `{name}`: creates the project's workspace if needed and makes it active. Refuses while an agent is working.
- `ops.archive_reset`: for the active project; refuses while an agent is working, writes `archive/<project>-<time>/` (one `.jsonl` per stream plus `manifest.json`), then clears that project's streams and buckets. Git is never touched.

- `ops.config.list` `{}`: lists configs, the active and loaded names, busy agents and invalid files.
- `ops.config.select` `{name}`: selects the active config. Refuses while an agent is working.
- `ops.config.restart` `{}`: restarts the runner and bots. Refuses while an agent is working.
- `ops.config.models` `{}`: lists the model catalog for the viewer's dropdown.
- `ops.config.create_config` `{name, workdir, providers, general, bots?}`: creates a config with exactly one general.
- `ops.config.add_bot` `{name, bot, model, tier, enabled}`: adds a developer bot.
- `ops.config.edit_bot` `{name, bot, new_name?, model?, tier?, enabled?}`: edits or renames a developer bot.
- `ops.config.edit_general` `{name, bot?, new_name?, model?, workdir?, providers?}`: edits or renames the general and config-level general fields.
- `ops.config.remove_bot` `{name, bot}`: removes a developer bot; refuses to remove the general.
- `ops.config.delete_config` `{name}`: deletes a config. Refuses the active config.

  All config writes are validated server-side and refused while any agent is busy. Successful writes return `restart_needed: true` (deleting a config is the exception and is not loaded by the runners); the changes take effect after **System → Restart**.

- External diff review: `external_diff_cmd` is stored in `~/.config/agent-board/config.json` and can be set from **Sprocket → Config → Tools**. An Edit-project `external_diff_cmd` value is an optional project override. The runner resolves project first, then global; an empty project value and an empty global value disable external diff.

  The command is a shell template with `{old}` and `{new}` directory placeholders. During review the runner exports the task's base and branch versions, launches the command once against the complete changed-file set, and waits for it to exit. It commits edits found in `{new}` to the task branch as a `reviewer edit` commit. The viewer then reports the edited-file count (or no edits) and keeps the normal Approve / Request changes decisions. Approve merges the edited branch through the build/test gate; Request changes sends the comment to the bot while retaining the reviewer commit.

  Example commands:

  ```sh
  emacsclient -c -s main -e '(ediff-directories "{old}" "{new}" nil)'
  kdiff3 {old} {new}
  meld {old} {new}
  ```

  The runner launches the tool locally on the machine running it. The external tool handles viewing and editing only; approval remains in the viewer.

- `ops.diagram.render` `{source}`: PlantUML to SVG (or a syntax error with its line). Used by the viewer's Design tab.

Environment overrides for testing: `NATS_URL`, `AGENTBOARD_WORKDIR`, `AGENTBOARD_ARCHIVE`, `PLANTUML_JAR`.

## Models and difficulty

`agents/default.json` gives each developer a `model` and a `tier`: `trivial` (maggie, MAI Code 2 Flash), `easy` (homer, GPT-6.1 Terra) or `hard` (lisa, Claude Sonnet 5.5; also the default). The General gives every task a `difficulty` (`trivial`, `easy`, `hard`; missing counts as hard). `board dispatch` gives a task to the lowest tier that is good enough and never to a bot below the task's difficulty; a stronger bot helps out when the cheaper ones are busy. A small benchmark (12 runs: a rename, a state machine, a thread-safe rate limiter, all with hidden tests) had all four models pass; it did not test rework rounds or large codebases.

## Loop protection

- **Round limit:** `board rework` counts only *automatic* rounds (failed builds, conflicts, a bot that stopped); the limit is the task's `max_rounds` but never more than 10. Changes the human asked for (`--human`, or `--from-decision`) are unlimited and do not use up the automatic rounds. The viewer draws at most 12 pills per task, so a huge `max_rounds` cannot slow the page.
- **Empty runs:** if a bot's run executes no tool call at all (a resumed conversation can answer "Acknowledged." and stop), the runner starts the task's conversation afresh (`session_gen` in the task record) and retries once with a message that insists on doing the work. The wake message itself contains the task and the latest instructions.
- **Three empty runs in a row** (`blocked_streak`) mark the task `failed`; the General is told to `board reassign <task> <bot>` (the new bot continues on the old bot's commits) or ask the human.
- **Signals** carry a unique `n`, so a deliberate re-send (the same task assigned again) is never skipped as "already handled".
- Test: `tests/integration_flow.py` (own NATS on 4343; a fake `opencode` stands in for the model).

## Files tab operations

- `ops.feature.remove` `{project, feature}`: deletes the feature record, its `boards_<ns>` bucket and the local branch `feature/<name>` in the General's clone (never the real repo). Refuses unknown, only, active features and while bots work.
- `ops.files.refs|tree|read|find|search|define|history|show` `{project, ref, ...}`: read-only git access (`files.py`). `ops.files.delete_branch` `{project, ref}`: `git branch -D` of a local branch in the General's clone only; refuses origin/*, the base branch, the checked-out branch, the run's feature branch and unknown names. Refs and paths are validated; files over 500 KB and binary files are not returned.
- `ops.user.status|save|update|conflicts|resolve|finish|abort|discard|merge` `{project, ...}`: the human's own branch (`userwork.py`, state in the board key `userwork`).
  The human's clone is `<workdir>/<ns>/user/repo` (origin = the General's clone), the branch `user/<n>` is pushed to the General's clone after every save.
  `merge` sends the General a `user_merge` signal; the General runs `board merge-user` (merge into the feature branch behind the gate, tasks `U<n>`, or deliver as its own branch).
- `board file <path> [--ref R] [--lines a-b]` prints a file with line numbers; chat messages from the Files tab carry a `ref` `{file,line,end_line,commit,ref,snippet}`.
- Tests: `tests/test_files.py`, `tests/integration_userwork.py` (own NATS on 4342), `viewer/test/run-files-test.sh` (headless Chrome).

## Design diagrams

The General draws 1 to 3 PlantUML diagrams (component, state, sequence) before the plan and the human approves them.
- `board diagram write <id> --title T --kind component|state|sequence` (text on stdin), `board diagram read <id>`, `board diagram list`.
  Stored as board keys `diagram.<id>` = `{id,title,kind,source,rev,by,ts}`; the approval is `design.state` = `{approved,revs}`.
  A new revision (by anyone) resets the approval, and `board ready` is refused while a diagram is unapproved. No diagrams, no gate.
- `diagrams.py` checks the text with `plantuml -syntax` (kind must match, error line as written) and renders with
  `PLANTUML_SECURITY_PROFILE=SANDBOX` (set as an environment variable: the `-D` property does not work).
- A chat message may carry `ref` `{diagram,rev,what,id,label}` (a click on a diagram element); `board history` prints it.
- Signals: `diagram_edited` (the human edited a diagram) and `design_approved`.
- Tests: `tests/test_diagrams.py`, `tests/integration_diagrams.py` (own NATS on 4339), `tests/e2e_design.py` (real models, needs a sandbox).

## Plots

Matplotlib plots (for example measurements) are artifacts, not design: there is no approval and `board ready` ignores them.
- `board plot write <id> [--title T] [--label L]` (Python source on stdin), `board plot read <id> [--rev N]`, `board plot list`, `board plot delete <id>`.
  Stored as board keys `plot.<id>` with revision history; the source stays on the board, not in the project repo.
  `delete` removes the `plot.<id>` key and its revisions permanently (no undo).
- `plots.py` runs the script with `python3` + matplotlib (Agg backend, no `plt.show()`) in a subprocess in an empty temp folder
  and returns sanitised SVG. Limits: 30 s timeout, source at most 60 000 characters, SVG at most 900 000 bytes.
- `ops.plot.render` `{source}` returns the SVG or an error message. `ops.plot.export` writes the chosen source and/or image
  to `docs/plots/<id>/` in the General's clone and commits it on the feature branch.
- Tests: `tests/test_plots.py`.

Gotcha: opencode sets `AGENT=1` in every shell it starts, so the board identity uses `BOARD_AGENT`.
