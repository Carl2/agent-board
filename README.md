# Agent Board

A small multi-agent coding team you can watch and steer from a web page.

You describe a change in a chat. A **General** agent interviews you, writes the requirements and a plan, and when you press
**Execute** it hands the tasks to **developer bots**. Each bot works in its own git clone on its own branch; the General merges
finished work into a feature branch (building and testing after every merge), optionally after **you** review the diff in the
browser. At the end the feature branch is pushed into your real repo as a new branch, and you merge it yourself.

Everything the agents say and do goes through [NATS](https://nats.io) (JetStream), so the web page can show it live:
chat, plan, per-bot tool calls, the model each bot runs on and where, and a git graph of how the branches merge.

> Status: a proof of concept. It has run real multi-task runs end to end, but expect rough edges.
> Read **Safety** before you run it.

## How it works

```
 browser (viewer/)  <-- WebSocket -->  NATS + JetStream  <-->  runners (runner/)  -->  opencode run  -->  LLM
   chat, plan, review,                 per-project streams:      one process per agent:        |
   branches, tool calls                chat, signals, boards,    General, homer, lisa, ...     v
                                       activity                                          git clones in a work dir
```

- **Boards and signals.** Content lives on *boards* (key/value documents: the spec, task records, review diffs). Agents wake on
  tiny content-free *signals* ("go look at your board"), so nothing important is lost if an agent is busy or restarted.
- **One workspace per project.** Chat, spec, plan and history are separate per project; switching project switches the whole view.
- **The `board` tool.** Agents call a small CLI (`runner/bin/board`) for everything that changes state. The git work (clone,
  branch, build/test gate, merge, rollback, delivery) is deterministic code in `runner/flow.py`; the LLMs only decide.
- **Git flow.** The General clones your repo and creates the feature branch. Each bot clones the General's clone, works on
  `bot/<name>/<task>`, runs the project's build and test commands, and pushes only its own branch. The General merges with
  `--no-ff`, builds again, and rolls back if it fails. A conflict sends the task back to the bot to rebase.
  Your real repo is not touched until the final step, which pushes the feature branch only.

## Requirements

- Python 3.12, Node 22, git
- [`nats-server`](https://github.com/nats-io/nats-server/releases) with JetStream (and optionally the `nats` CLI)
- For design diagrams: Java 17+, Graphviz (`dot`) and `plantuml.jar` (path in `PLANTUML_JAR`, default `~/.local/bin/plantuml.jar`).
  Without them everything else works; `board diagram write` just reports that it cannot check or draw.
- For plots: `python3` with `matplotlib`. Without it the Plots tab shows the error instead of a picture.
- [`opencode`](https://opencode.ai) with at least one working provider (for example GitHub Copilot). Agents are started with
  `opencode run -m <provider/model>`, so any model opencode can reach works; a local llama.cpp server works too (add it as an
  OpenAI-compatible provider in your opencode config).

## Quick start

Once the requirements above are installed, build the viewer in a new checkout:

```sh
cd viewer && npm install && npm run build
cd ..
```

The generated `viewer/dist/` files are not tracked. Rebuild after changing viewer source or dependencies. Then start the services:

```sh
./start.sh start      # NATS + viewer web server + General and developer runners, all detached from your terminal
./start.sh status     # what is up
./start.sh stop       # stop everything
```

NATS JetStream data is stored persistently at `~/.local/share/agent-board/nats`. `start.sh` creates the directory before starting NATS, so boards and chat survive a restart or reboot.

Open http://127.0.0.1:8090/. Closing the terminal or your editor does not stop it; logs and pids are in `.run/` and `runner/logs/`.
The steps below are what `start.sh` does, one by one.

### Locales

Locales hold project- or machine-specific environment variables such as `WORKDIR` and tool paths. Use **Settings → Locales** to
select, create, copy, edit or delete one. Selecting or editing a locale requires **System → Restart** to apply it; restart is
available when no agents are working. `start.sh` reads `runner/locale.active` (default: `default`) and exports variables from
`runner/locales/<name>.env` to the runner and its agents. It does not change the active selection.

For manual setup, copy `runner/locales/default.env.example` to `runner/locales/default.env` and edit the `KEY=VALUE` lines.
The locale files and active selection are not tracked by git. If `default.env` is missing, an existing `local.env` is copied
there once without replacing it. Variables already set in the shell take precedence; `WORKDIR` supplies `AGENTBOARD_WORKDIR`
unless that variable is already set. The locale workspace overrides the agent configuration's `workdir`.
`IDF_SRC` is the ESP-IDF path used by `idf-env.sh` (which also supports its legacy `local.env` fallback when used directly).

```sh
# 1. NATS (the persistent store dir is passed with -sd; it also opens a WebSocket on 8081 for the viewer)
nats-server -c nats.conf -sd ~/.local/share/agent-board/nats

# 2. Runner
cd runner
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
#    pick your models in runner/agents/default.json (role "general" or "developer"; "enabled": false switches an agent off)
.venv/bin/python runner.py --register          # shows the agents in the viewer
./team.sh start                                # General + all enabled developers (or: .venv/bin/python -u runner.py general)

# 3. Viewer
cd ../viewer
npm install && npm run build                   # required in a new checkout and after changing source or dependencies
npm run serve                                  # http://127.0.0.1:8090/
```

Then in the browser:

1. **Project** tab: add your repo (path, base branch, setup, build and test commands, notes for the agents) and activate it.
   Use the setup chat to test setup with the General in a scratch clone. General can put setup, build and test commands in the form.
   The setup command runs once in each developer clone. It runs before the build and test commands.
   Change setup when the project needs dependencies or environment setup. A setup change makes bots run it in their next task.
   The verify command runs setup, build and test in this order. It stops at the first error. Use verify in a clean clone.
   The build and test commands are part of the merge gate. They must exit 0 when everything is fine.

### External diff review

When a review command is configured, the review page shows an **External diff** checkbox. Open **Sprocket → Config → Tools** to set the global command in `~/.config/agent-board/config.json` under `external_diff_cmd`. The Edit-project dialog can set an optional project override; a project override takes precedence, and an empty override uses the global command.

The command is a template with `{old}` and `{new}` placeholders for temporary directories. The runner exports the task's base versions to `{old}` and the task branch versions to a writable `{new}` directory, then launches the tool once for the whole set of changed files. The runner runs on the human's machine, so the command should be available in that environment.

Examples:

```sh
# Emacs ediff over all changed files
emacsclient -c -s main -e '(ediff-directories "{old}" "{new}" nil)'

# kdiff3 directory comparison
kdiff3 {old} {new}

# Meld directory comparison
meld {old} {new}
```

Quote the command and any paths that may contain spaces according to your shell. If no external diff command is set, or the checkbox is unchecked, the review uses the built-in diff popup.

Save and exit the external tool after reviewing or editing files. The runner detects changes in `{new}`, commits them on the task branch as a **reviewer edit** commit, and reports how many files changed. The normal **Approve** and **Request changes** buttons remain in the page: Approve merges the task including those edits (after the build/test gate); Request changes sends your comment to the bot, whose next round continues from the edited commit. The external tool does not approve or reject the review itself.

2. **General chat**: describe what you want, answer the General's questions, and when it says the plan is ready press **Execute**
   (tick "review each task" if you want to approve every task yourself).
3. Watch the **Plan**, **Board** (live graph, who does what, tool calls) and **Branches** tabs. **Archive and reset** on the
   Project tab saves a run to `runner/archive/` and gives you a clean slate.

### Work projects

Use a **work project** for directories that are not normal software repositories, such as remote-server documentation,
configuration, or a Yocto setup whose build runs on another machine. Work projects keep their work in a git repository and
run tasks in normal bot clones, but they do not use a build/test gate by default. Instead, each task is reviewed and approved
by you before it is merged.

Create one from the CLI:

```sh
board project add matrix --work
```

This creates a work project named `matrix` with its repository at `<work_root>/matrix`. The work root is
`~/git/work` by default, and can be changed with the `work_dir` key in `~/.config/agent-board/config.json` or the
`AGENT_BOARD_WORK_DIR` environment variable. You can also provide a specific directory with `--repo DIR`.

If the directory does not exist or is not a git repository, it is created and initialized with an initial commit. Optional
`build_cmd` and `test_cmd` values are still run when configured; with no commands, no build/test gate is applied. In the
viewer, enable **Work project** in the project form; the repository field may be left empty to use the default directory.

More detail: [`runner/README.md`](runner/README.md) (agents, streams, operations) and [`viewer/README.md`](viewer/README.md) (the tabs).

## Layout

| Path | What |
|---|---|
| `runner/` | the agent runner, the `board` tool, role prompts (`roles/`), git workflow (`flow.py`), `agents/` |
| `viewer/` | the web page: plain JS modules + Tailwind, bundled with esbuild into `dist/`, talks to NATS over WebSocket |
| `nats.conf` | NATS server config (JetStream + WebSocket) |
| `idf-env.sh` | example build environment for an ESP-IDF project (the first test project) |
| `agent_board_idea.org`, `agent_board_test_plan.org`, `diagrams/` | the original idea and test plan; the implementation went further than the plan |

## Safety

The agents run with `opencode run --auto`, which **auto-approves tool permissions**: a model can run arbitrary shell commands
as your user. Agents work in clones under a work directory (`AGENTBOARD_WORKDIR`, default `/tmp/opencode/agentboard`) and the
tools never write to your real repo until delivery, but nothing technically stops a model from going outside that.
Use a throwaway VM, container or dedicated user for anything you care about, and review what you point it at.
The NATS WebSocket in `nats.conf` has no TLS and no authentication: keep it on localhost.

## Notes

- opencode sets `AGENT=1` in every shell it starts, so the board identity uses `BOARD_AGENT`.
- Environment overrides: `NATS_URL`, `AGENTBOARD_WORKDIR`, `AGENTBOARD_ARCHIVE`.
- Not shown yet: a bot's work in progress before it pushes. Archives are saved but cannot be replayed in the viewer yet.

## External diff test 2
This line was added by the test task T6 and should be removed by the reviewer in the external diff tool.
