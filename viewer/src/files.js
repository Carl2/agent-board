import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, lineNumbers, highlightActiveLine, keymap, drawSelection } from "@codemirror/view";
import { StreamLanguage, bracketMatching, foldGutter, foldKeymap } from "@codemirror/language";
import { search, searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { oneDark } from "@codemirror/theme-one-dark";
import { cpp } from "@codemirror/lang-cpp";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { yaml } from "@codemirror/lang-yaml";
import { rust } from "@codemirror/lang-rust";
import { cmake } from "@codemirror/legacy-modes/mode/cmake";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { diff } from "@codemirror/legacy-modes/mode/diff";
import { esc, fmtTime } from "./model.js";

const stream = (mode) => () => StreamLanguage.define(mode);
const BY_EXT = {
  c: cpp, h: cpp, cc: cpp, cpp: cpp, cxx: cpp, hpp: cpp, hh: cpp, ino: cpp,
  py: python,
  js: javascript, mjs: javascript, cjs: javascript, jsx: () => javascript({ jsx: true }),
  ts: () => javascript({ typescript: true }), tsx: () => javascript({ typescript: true, jsx: true }),
  json: json, md: markdown, markdown: markdown, html: html, htm: html, css: css,
  yml: yaml, yaml: yaml, rs: rust,
  cmake: stream(cmake), sh: stream(shell), bash: stream(shell), toml: stream(toml),
  ini: stream(properties), cfg: stream(properties), conf: stream(properties), defaults: stream(properties), diff: stream(diff), patch: stream(diff),
};
const BY_NAME = { "CMakeLists.txt": stream(cmake), Kconfig: stream(properties), "Kconfig.projbuild": stream(properties), sdkconfig: stream(properties), Makefile: stream(shell), Dockerfile: stream(shell), ".gitignore": stream(properties) };

export function languageFor(path) {
  const name = path.split("/").pop();
  const make = BY_NAME[name] ?? BY_EXT[(name.includes(".") ? name.split(".").pop() : "").toLowerCase()];
  return make ? make() : [];
}

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "12.5px" },
  ".cm-scroller": { overflow: "auto", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" },
  ".cm-gutters": { cursor: "pointer" },
});

const ICON = { dir: "&#128193;", file: "&#128196;", link: "&#128279;", sub: "&#128230;" };

export class FilesPanel {
  refs = [];
  ref = null;
  commit = "";
  feature = null;
  cache = new Map(); // folder path -> entries
  open = new Set(); // expanded folders
  file = null; // { path, text }
  view = null;
  gotoLine = null;
  loadedFor = null;
  loadedAt = 0;
  queryTimer = null;
  comment = null;
  editing = false;
  dirty = false;
  fresh = null; // a new file that does not exist yet: its path
  conflict = null; // a conflicting file being resolved: its path
  nav = 0; // bumped by every file navigation, so a slow answer for an older one is dropped
  user = null; // the answer of ops.user.status
  userTimer = null;
  readOnly = new Compartment();

  constructor(deps) {
    this.d = deps; // request(subject, payload), project(), defaultRef(), onComment(text, ref)
    const $ = (id) => document.getElementById(id);
    this.el = Object.fromEntries(
      ["Ref", "DelBranch", "Commit", "Reload", "Source", "NewBtn", "UserBar", "Toast", "Msg", "SaveBtn", "StopBtn", "EditBtn", "Mode", "Query", "Tree", "Results", "Path", "HistoryBtn", "CommentBtn", "Comment", "CommentTitle", "CommentCode", "CommentText", "CommentCancel", "CommentSend", "Editor", "Note", "Side"].map((k) => [k, $("files" + k)]),
    );
    this.el.Ref.addEventListener("change", () => this.switchRef(this.el.Ref.value));
    this.el.Reload.addEventListener("click", () => this.reload());
    this.el.DelBranch.addEventListener("click", () => this.deleteBranch());
    this.el.Query.addEventListener("keydown", (e) => {
      if (e.key === "Enter") this.runSearch();
      if (e.key === "Escape") this.clearSearch();
    });
    this.el.Query.addEventListener("input", () => {
      clearTimeout(this.queryTimer);
      if (!this.el.Query.value.trim()) return this.clearSearch();
      if (this.el.Mode.value === "name") this.queryTimer = setTimeout(() => this.runSearch(), 250);
    });
    this.el.Mode.addEventListener("change", () => this.el.Query.value.trim() && this.runSearch());
    this.el.Tree.addEventListener("click", (e) => this.treeClick(e));
    this.el.Tree.addEventListener("contextmenu", (e) => this.treeContext(e));
    this.el.Results.addEventListener("click", (e) => this.jumpClick(e));
    this.el.Side.addEventListener("click", (e) => this.sideClick(e));
    this.el.HistoryBtn.addEventListener("click", () => this.showHistory());
    this.el.CommentBtn.addEventListener("click", () => this.openComment());
    this.el.CommentCancel.addEventListener("click", () => this.closeComment());
    this.el.CommentSend.addEventListener("click", () => this.sendComment());
    this.el.EditBtn.addEventListener("click", () => this.startEditing());
    this.el.StopBtn.addEventListener("click", () => this.stopEditing());
    this.el.SaveBtn.addEventListener("click", () => this.save());
    this.el.NewBtn.addEventListener("click", () => this.newFile());
    this.el.UserBar.addEventListener("click", (e) => this.userBarClick(e));
    this.userTimer = setInterval(() => {
      if (!document.getElementById("viewFiles").classList.contains("hidden") && this.d.project()) this.refreshUser();
    }, 4000);
  }

  async userCall(op, extra = {}) {
    const conn = this.d.conn();
    if (!conn) return { ok: false, error: "not connected" };
    try {
      return await conn.request(`ops.user.${op}`, { project: this.d.project(), ...extra }, 120000);
    } catch (e) {
      return { ok: false, error: e.message.includes("timeout") || e.message.includes("503") ? "The General's runner did not answer (is it running?)" : e.message };
    }
  }

  // Asks before throwing away typed-in changes.
  guard() {
    if (!this.dirty) return true;
    if (!confirm("You have unsaved changes in this file. Discard them?")) return false;
    this.dirty = false;
    return true;
  }

  // ---- talking to the runner

  async call(op, extra = {}) {
    const conn = this.d.conn();
    if (!conn) return { ok: false, error: "not connected" };
    try {
      return await conn.request(`ops.files.${op}`, { project: this.d.project(), ref: this.ref, ...extra }, 25000);
    } catch (e) {
      return { ok: false, error: e.message.includes("timeout") || e.message.includes("503") ? "The General's runner did not answer (is it running?)" : e.message };
    }
  }

  reset() {
    this.refs = [];
    this.ref = null;
    this.commit = "";
    this.cache.clear();
    this.open.clear();
    this.file = null;
    this.loadedFor = null;
    this.closeComment();
    this.editing = false;
    this.dirty = false;
    this.fresh = null;
    this.conflict = null;
    this.user = null;
    this.renderUserBar();
    this.updateEditButtons();
    this.el.Side.classList.add("hidden");
    this.clearSearch(true);
    this.el.Path.textContent = "Pick a file on the left.";
    this.el.HistoryBtn.classList.add("hidden");
    this.el.CommentBtn.classList.add("hidden");
    this.el.Tree.textContent = "";
    this.destroyEditor();
    this.el.Note.classList.add("hidden");
  }

  // Called when the tab opens. Reloads when the project changed or the data is older than a few seconds.
  async show() {
    const project = this.d.project();
    if (!project) {
      this.el.Tree.innerHTML = '<div class="p-2 text-slate-500">No active project.</div>';
      return;
    }
    if (this.loadedFor !== project) {
      this.reset();
      this.loadedFor = project;
      await this.loadRefs();
      await this.loadRoot();
      this.refreshUser();
      return;
    }
    if (Date.now() - this.loadedAt > 8000) await this.refreshRefs();
    this.refreshUser();
  }

  async loadRefs() {
    const res = await this.call("refs", { ref: undefined });
    this.loadedAt = Date.now();
    if (!res.ok) {
      this.el.Tree.innerHTML = `<div class="p-2 text-rose-300">${esc(res.error)}</div>`;
      return false;
    }
    this.refs = res.refs;
    this.feature = res.feature;
    this.el.Source.textContent = res.source ? `from ${res.source}` : "";
    if (!this.ref || (!this.refs.some((r) => r.name === this.ref) && !this.customRef)) this.ref = this.pickDefault();
    this.renderRefs();
    return true;
  }

  pickDefault() {
    const names = new Set(this.refs.map((r) => r.name));
    const want = this.d.defaultRef?.();
    for (const c of [this.feature, want && `origin/${want}`, want, "origin/main", "main"]) if (c && names.has(c)) return c;
    return this.refs[0]?.name ?? null;
  }

  async refreshRefs() {
    const before = new Map(this.refs.map((r) => [r.name, r.sha]));
    if (!(await this.loadRefs())) return;
    if (this.ref && before.get(this.ref) !== this.refs.find((r) => r.name === this.ref)?.sha) await this.reload(true);
  }

  renderRefs() {
    const opt = (r) => `<option value="${esc(r.name)}" ${r.name === this.ref ? "selected" : ""}>${esc(r.name)}  ·  ${esc(r.sha)}</option>`;
    const run = this.refs.filter((r) => r.group === "run");
    const repo = this.refs.filter((r) => r.group === "repo");
    const custom = this.ref && !this.refs.some((r) => r.name === this.ref) ? `<option value="${esc(this.ref)}" selected>commit ${esc(this.ref.slice(0, 10))}</option>` : "";
    this.el.Ref.innerHTML = custom + (run.length ? `<optgroup label="This run">${run.map(opt).join("")}</optgroup>` : "") + (repo.length ? `<optgroup label="Repository">${repo.map(opt).join("")}</optgroup>` : "");
    this.el.DelBranch.disabled = !this.ref || this.ref.startsWith("origin/") || !this.refs.some((r) => r.name === this.ref);
    this.el.Commit.textContent = this.commit ? `at ${this.commit}` : "";
  }

  async loadRoot() {
    if (!this.ref) {
      this.el.Tree.innerHTML = '<div class="p-2 text-slate-500">No branches found.</div>';
      return;
    }
    this.cache.clear();
    const res = await this.loadDir("");
    if (!res) return;
    this.renderTree();
    // Opened again on another branch: keep the folders and the file where they were.
    for (const p of [...this.open]) if (!(await this.loadDir(p))) this.open.delete(p);
    this.renderTree();
  }

  async loadDir(path) {
    if (this.cache.has(path)) return this.cache.get(path);
    const res = await this.call("tree", { path });
    if (!res.ok) {
      if (path === "") this.el.Tree.innerHTML = `<div class="p-2 text-rose-300">${esc(res.error)}</div>`;
      return null;
    }
    this.commit = res.commit;
    this.el.Commit.textContent = `at ${res.commit}`;
    this.cache.set(path, res.entries);
    return res.entries;
  }

  async reload(keepFile = true) {
    await this.loadRefs();
    await this.loadRoot();
    if (keepFile && this.file) await this.openFile(this.file.path, this.gotoLine, undefined, true);
  }

  async switchRef(name) {
    if (!this.guard()) {
      this.renderRefs();
      return;
    }
    this.stopEditing(true);
    this.ref = name;
    this.customRef = !this.refs.some((r) => r.name === name);
    this.closeComment();
    await this.loadRoot();
    if (this.file) await this.openFile(this.file.path, undefined, undefined, true);
    if (this.el.Query.value.trim()) this.runSearch();
  }

  // ---- the tree

  renderTree() {
    const walk = (path, depth) => {
      const entries = this.cache.get(path);
      if (!entries) return "";
      return entries
        .map((e) => {
          const p = path ? `${path}/${e.name}` : e.name;
          const pad = `style="padding-left:${depth * 14 + 6}px"`;
          if (e.type === "dir") {
            const isOpen = this.open.has(p);
            return `<div data-dir="${esc(p)}" ${pad} class="cursor-pointer truncate rounded py-0.5 pr-1 hover:bg-slate-800"><span class="inline-block w-3 text-slate-500">${isOpen ? "&#9662;" : "&#9656;"}</span>${esc(e.name)}</div>${isOpen ? walk(p, depth + 1) : ""}`;
          }
          const sel = this.file?.path === p ? "bg-slate-700 text-white" : "hover:bg-slate-800";
          return `<div data-file="${esc(p)}" ${pad} class="cursor-pointer truncate rounded py-0.5 pr-1 ${sel}" title="${esc(p)}"><span class="inline-block w-3"></span>${ICON[e.type] ?? ""} ${esc(e.name)}</div>`;
        })
        .join("");
    };
    this.el.Tree.innerHTML = walk("", 0) || '<div class="p-2 text-slate-500">Empty.</div>';
  }

  async treeClick(e) {
    const d = e.target.closest("[data-dir]");
    if (d) {
      const p = d.dataset.dir;
      if (this.open.has(p)) this.open.delete(p);
      else {
        this.open.add(p);
        if (!(await this.loadDir(p))) this.open.delete(p);
      }
      this.renderTree();
      return;
    }
    const f = e.target.closest("[data-file]");
    if (f) this.openFile(f.dataset.file);
  }

  treeContext(e) {
    const f = e.target.closest("[data-file]");
    if (!f) return;
    e.preventDefault();
    document.getElementById("nativeEditMenu")?.remove();
    const path = f.dataset.file;
    const m = document.createElement("div");
    m.id = "nativeEditMenu";
    m.className = "fixed z-50 rounded border border-slate-600 bg-slate-800 py-1 text-xs shadow-lg";
    m.style.left = `${e.clientX}px`;
    m.style.top = `${e.clientY}px`;
    m.innerHTML = `<div class="px-3 py-0.5 font-mono text-slate-400">${esc(this.ref ?? "")}</div><button class="block w-full px-3 py-1 text-left text-slate-100 hover:bg-slate-700">Native edit</button>`;
    const close = () => {
      m.remove();
      document.removeEventListener("click", close, true);
    };
    m.querySelector("button").addEventListener("click", () => {
      close();
      this.nativeEdit(path);
    });
    document.body.appendChild(m);
    setTimeout(() => document.addEventListener("click", close, true), 0);
  }

  async nativeEdit(path) {
    const conn = this.d.conn();
    if (!conn) return this.toast("not connected", true);
    this.toast(`Native edit of ${path} on ${this.ref}: waiting for the editor to close...`);
    let r;
    try {
      r = await conn.request("ops.tools.edit", { project: this.d.project(), branch: this.ref, path }, 24 * 3600 * 1000);
    } catch (err) {
      r = { ok: false, error: String(err.message ?? err) };
    }
    if (!r.ok) return this.toast(r.error ?? "failed", true);
    this.toast(r.unchanged || r.edited === 0 ? "Native edit: no change." : `Native edit saved on ${this.ref}.`);
    this.reload?.();
  }

  async revealPath(path) {
    const parts = path.split("/");
    parts.pop();
    let acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      this.open.add(acc);
      await this.loadDir(acc);
    }
    this.renderTree();
    this.el.Tree.querySelector(`[data-file="${CSS.escape(path)}"]`)?.scrollIntoView({ block: "nearest" });
  }

  // ---- one file

  destroyEditor() {
    this.view?.destroy();
    this.view = null;
  }

  async openFile(path, line, endLine, quiet = false) {
    const same = path === this.file?.path;
    if (same && this.editing && this.dirty) return false; // never replace what is being typed
    if (!same && !this.guard()) return false;
    if (!same) this.stopEditing(true);
    this.conflict = null;
    this.fresh = null;
    this.closeComment();
    const token = ++this.nav;
    const res = await this.call("read", { path });
    if (token !== this.nav || (same && this.editing && this.dirty)) return false;
    if (!res.ok) {
      this.file = null;
      this.destroyEditor();
      this.el.Path.textContent = path;
      this.el.HistoryBtn.classList.add("hidden");
      this.el.CommentBtn.classList.add("hidden");
      this.note(res.error);
      return false;
    }
    this.file = { path, text: res.text, size: res.size };
    this.gotoLine = line ?? null;
    this.commit = res.commit;
    this.el.Commit.textContent = `at ${res.commit}`;
    this.el.Path.innerHTML = `${esc(path)} <span class="text-slate-500">&middot; ${res.size.toLocaleString()} bytes</span>`;
    this.el.HistoryBtn.classList.remove("hidden");
    if (res.binary || res.too_big) {
      this.destroyEditor();
      this.el.CommentBtn.classList.add("hidden");
      this.note(res.binary ? "This is a binary file, so it is not shown." : `This file is larger than ${Math.round(res.limit / 1000)} KB, so it is not shown here.`);
    } else {
      this.el.Note.classList.add("hidden");
      this.el.CommentBtn.classList.remove("hidden");
      this.mount(path, res.text, this.editing);
      if (line) this.selectLines(line, endLine ?? line);
    }
    if (!quiet) await this.revealPath(path);
    else this.renderTree();
    this.updateEditButtons();
    return true;
  }

  note(text) {
    this.destroyEditor();
    this.el.Note.textContent = text;
    this.el.Note.classList.remove("hidden");
  }

  mount(path, text, editable = false) {
    const self = this;
    const state = EditorState.create({
      doc: text,
      extensions: [
        lineNumbers({
          domEventHandlers: {
            mousedown(view, block, event) {
              const line = view.state.doc.lineAt(block.from);
              const anchor = event.shiftKey ? view.state.selection.main.anchor : line.from;
              view.dispatch({ selection: { anchor, head: event.shiftKey && anchor < line.from ? line.to : event.shiftKey ? line.from : line.to } });
              return true;
            },
          },
        }),
        foldGutter(),
        highlightActiveLine(),
        drawSelection(),
        bracketMatching(),
        highlightSelectionMatches(),
        search({ top: true }),
        keymap.of([...searchKeymap, ...foldKeymap, ...defaultKeymap]),
        languageFor(path),
        oneDark,
        theme,
        history(),
        keymap.of([{ key: "Mod-s", preventDefault: true, run: () => (self.save(), true) }, ...historyKeymap]),
        this.readOnly.of(EditorState.readOnly.of(!editable)),
        EditorView.domEventHandlers({
          dblclick() {
            setTimeout(() => {
              const sel = self.view?.state.selection.main;
              if (!sel || sel.empty) return;
              const word = self.view.state.sliceDoc(sel.from, sel.to);
              if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(word)) self.showDefinitions(word);
            }, 0);
          },
        }),
        EditorView.updateListener.of((u) => {
          if (u.selectionSet || u.docChanged) self.updateCommentButton();
          if (u.docChanged && self.editing) {
            self.dirty = u.state.doc.toString() !== self.baseText;
            self.updateEditButtons();
          }
        }),
      ],
    });
    this.destroyEditor();
    this.baseText = text;
    this.view = new EditorView({ state, parent: this.el.Editor });
    this.updateCommentButton();
  }

  // ---- editing: your own branch

  userBranch() {
    return this.user?.active ? this.user.state.branch : null;
  }

  updateEditButtons() {
    const canEdit = !!this.file && !!this.view && !this.editing && !this.conflict;
    this.el.EditBtn.classList.toggle("hidden", !canEdit);
    for (const k of ["SaveBtn", "StopBtn", "Msg"]) this.el[k].classList.toggle("hidden", !this.editing);
    this.el.SaveBtn.textContent = this.conflict ? "Mark resolved" : "Save";
    this.el.Msg.classList.toggle("hidden", !this.editing || !!this.conflict);
    this.el.SaveBtn.disabled = !this.dirty && !this.fresh && !this.conflict;
    this.el.SaveBtn.classList.toggle("opacity-50", this.el.SaveBtn.disabled);
    this.el.NewBtn.classList.toggle("hidden", !this.d.project());
  }

  setEditable(on) {
    this.view?.dispatch({ effects: this.readOnly.reconfigure(EditorState.readOnly.of(!on)) });
  }

  async startEditing() {
    if (!this.file || !this.view) return;
    const mine = this.userBranch();
    if (mine && this.ref !== mine) {
      if (!confirm(`You have your own branch ${mine} (based on ${this.user.state.base}). Edits go there, so I will switch to it. Continue?`)) return;
      this.ref = mine;
      this.renderRefs();
      await this.loadRoot();
      if (!(await this.openFile(this.file.path, undefined, undefined, true))) return;
    }
    this.editing = true;
    this.dirty = false;
    this.setEditable(true);
    this.toast("");
    this.updateEditButtons();
    this.view.focus();
  }

  stopEditing(silent = false) {
    if (!silent && !this.guard()) return;
    this.editing = false;
    this.dirty = false;
    this.fresh = null;
    if (this.conflict) {
      this.conflict = null;
      if (!silent && this.file) this.openFile(this.file.path, undefined, undefined, true);
    }
    this.setEditable(false);
    this.updateEditButtons();
  }

  toast(text, bad = false) {
    this.el.Toast.textContent = text;
    this.el.Toast.className = `${text ? "" : "hidden "}${bad ? "text-rose-300" : "text-emerald-300"}`;
  }

  async deleteBranch() {
    const name = this.ref;
    if (!name || name.startsWith("origin/")) return;
    if (!confirm(`Delete the branch "${name}" from the General's clone? This cannot be undone.`)) return;
    const res = await this.call("delete_branch", { ref: name });
    if (!res.ok) return this.toast(res.error, true);
    this.dirty = false;
    this.ref = null;
    this.customRef = false;
    this.file = null;
    await this.loadRefs();
    await this.loadRoot();
    this.toast(`Deleted ${name}.`);
  }

  async newFile() {
    if (!this.guard()) return;
    const path = prompt("Path of the new file (for example src/helper.cpp):", this.file ? this.file.path.replace(/[^/]*$/, "") : "");
    if (!path?.trim()) return;
    const clean = path.trim().replace(/^\/+/, "");
    this.stopEditing(true);
    this.file = { path: clean, text: "", size: 0 };
    this.fresh = clean;
    this.el.Note.classList.add("hidden");
    this.el.Path.innerHTML = `${esc(clean)} <span class="rounded bg-sky-500/20 px-1 text-[10px] text-sky-300">new file</span>`;
    this.mount(clean, "", true);
    this.editing = true;
    this.dirty = false;
    this.el.HistoryBtn.classList.add("hidden");
    this.el.CommentBtn.classList.add("hidden");
    this.updateEditButtons();
    this.view.focus();
  }

  async save() {
    if (!this.editing || !this.view) return;
    const content = this.view.state.doc.toString();
    this.el.SaveBtn.disabled = true;
    if (this.conflict) {
      const res = await this.userCall("resolve", { path: this.conflict, content });
      if (!res.ok) {
        this.toast(res.error, true);
        this.updateEditButtons();
        return;
      }
      this.toast(res.remaining.length ? `Resolved. Still conflicting: ${res.remaining.join(", ")}` : "All conflicts resolved. Press Finish update.");
      this.conflict = null;
      this.dirty = false;
      this.stopEditing(true);
      await this.refreshUser();
      return;
    }
    const res = await this.userCall("save", { path: this.file.path, content, message: this.el.Msg.value.trim(), base: this.ref });
    if (!res.ok) {
      this.toast(res.error, true);
      this.updateEditButtons();
      return;
    }
    this.dirty = false;
    this.el.Msg.value = "";
    this.toast(res.unchanged ? "No change to save." : `Saved on ${res.branch} (${res.commit}).`);
    const path = this.file.path;
    this.fresh = null;
    await this.refreshUser();
    this.ref = res.branch;
    await this.loadRefs();
    await this.loadRoot();
    this.renderRefs();
    await this.openFile(path, undefined, undefined, false);
    if (this.view) {
      this.editing = true;
      this.setEditable(true);
      this.updateEditButtons();
    }
  }

  // ---- the bar for your own branch

  async refreshUser() {
    if (!this.d.project()) return;
    const was = JSON.stringify(this.user?.state ?? this.user?.last ?? null) + (this.user?.ahead ?? "") + (this.user?.behind ?? "") + (this.user?.merging ?? "");
    const res = await this.userCall("status");
    if (!res.ok) return;
    this.user = res;
    const now = JSON.stringify(res.state ?? res.last ?? null) + (res.ahead ?? "") + (res.behind ?? "") + (res.merging ?? "");
    this.renderUserBar();
    this.updateEditButtons();
    const seen = this.userSeen;
    this.userSeen = true;
    if (now !== was && seen && !this.editing) {
      await this.loadRefs();
      if (this.ref && this.ref === this.userBranch()) await this.loadRoot();
    }
  }

  renderUserBar() {
    const bar = this.el.UserBar;
    const u = this.user;
    if (!u || (!u.active && !u.last)) {
      bar.classList.add("hidden");
      return;
    }
    bar.classList.remove("hidden");
    bar.classList.add("flex");
    const btn = (action, label, cls = "bg-slate-700 text-white hover:bg-slate-600") => `<button data-user="${action}" class="rounded px-2 py-1 font-medium ${cls}">${label}</button>`;
    if (!u.active) {
      const l = u.last;
      bar.innerHTML = l.status === "delivered"
        ? `<span class="text-emerald-300">&#10003; Your branch ${esc(l.branch)} was delivered to the repo as <span class="font-mono">${esc(l.delivered_as)}</span>.</span><span class="text-slate-400">Your working tree was not touched. Merge it yourself with <span class="font-mono">git merge ${esc(l.delivered_as)}</span>.</span>`
        : `<span class="text-emerald-300">&#10003; Your branch ${esc(l.branch)} was merged into ${esc(l.base)}.</span><span class="text-slate-400">Your next edit starts a new branch.</span>`;
      return;
    }
    const s = u.state;
    const base = esc(s.base);
    const into = u.target ? `Merge into ${esc(u.target)}` : "Deliver as its own branch";
    const parts = [`<span class="font-semibold text-sky-300">Your branch <span class="font-mono">${esc(s.branch)}</span></span>`, `<span class="text-slate-400">based on <span class="font-mono">${base}</span> &middot; ${u.ahead ?? "?"} ahead, ${u.behind ?? "?"} behind</span>`];
    if (s.status === "merge_requested") {
      parts.push('<span class="rounded bg-amber-500/20 px-2 py-1 text-amber-200">Waiting for the General to merge it...</span>');
    } else if (u.merging) {
      parts.push(`<span class="rounded bg-amber-500/20 px-2 py-1 text-amber-200">Update in progress. Conflicts in: ${u.conflicts.length ? u.conflicts.map((p) => `<button data-user="resolve" data-path="${esc(p)}" class="mx-0.5 rounded bg-amber-500/30 px-1.5 font-mono text-amber-100 hover:bg-amber-500/50">${esc(p)}</button>`).join("") : "none left"}</span>`);
      parts.push(btn("finish", "Finish update", u.conflicts.length ? "bg-slate-700 text-slate-400" : "bg-emerald-600 text-white hover:bg-emerald-500"), btn("abort", "Abort update", "text-slate-300 hover:bg-slate-800"));
    } else {
      if (u.behind) parts.push(btn("update", `Update from ${base}`, "bg-amber-600 text-white hover:bg-amber-500"));
      if (u.ahead && !u.behind) parts.push(btn("merge", into, "bg-emerald-600 text-white hover:bg-emerald-500"));
      if (u.ahead && u.behind) parts.push(`<span class="text-slate-500">(update first, then you can merge)</span>`);
      if (this.ref !== s.branch) parts.push(btn("view", "Show my branch", "text-slate-300 hover:bg-slate-800"));
      parts.push(btn("discard", "Discard branch", "text-rose-300 hover:bg-slate-800"));
    }
    if (s.message) parts.push(`<div class="basis-full whitespace-pre-wrap rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-rose-200">${esc(s.message)}</div>`);
    bar.innerHTML = parts.join("");
  }

  async userBarClick(e) {
    const b = e.target.closest("[data-user]");
    if (!b) return;
    const action = b.dataset.user;
    if (action === "view") {
      if (!this.guard()) return;
      await this.switchRef(this.userBranch());
      return;
    }
    if (action === "resolve") return this.openConflict(b.dataset.path);
    const s = this.user?.state;
    if (action === "discard" && !confirm(`Throw away your branch ${s.branch} and everything you changed on it? This cannot be undone.`)) return;
    if (action === "merge" && !confirm(this.user.target ? `Ask the General to merge ${s.branch} into ${this.user.target}? It builds and tests first.` : `Deliver ${s.branch} to the repo as its own branch? It is built and tested first. Your working tree is not touched.`)) return;
    if (!this.guard()) return;
    b.disabled = true;
    const label = b.textContent;
    b.textContent = "...";
    const res = await this.userCall(action === "merge" ? "merge" : action, {});
    b.textContent = label;
    b.disabled = false;
    if (!res.ok) this.toast(res.error, true);
    else if (action === "update") this.toast(res.uptodate ? "Already up to date." : res.conflicts.length ? `Conflicts in ${res.conflicts.join(", ")}. Open each one in the bar above and resolve it.` : "Updated.", res.conflicts?.length > 0);
    else if (action === "merge") this.toast("Asked the General. You can follow it in the chat.");
    else if (action === "discard") {
      this.ref = null;
      this.toast("Branch discarded.");
    }
    await this.refreshUser();
    await this.loadRefs();
    if (!this.ref) this.ref = this.pickDefault();
    this.renderRefs();
    await this.loadRoot();
    if (this.file) await this.openFile(this.file.path, undefined, undefined, true);
  }

  async openConflict(path) {
    if (!this.guard()) return;
    const res = await this.userCall("conflicts");
    const f = res.ok ? res.files.find((x) => x.path === path) : null;
    if (!f) return this.toast(res.error || "That file is not conflicting any more.", true);
    if (f.binary) return this.toast("A binary file cannot be resolved here.", true);
    if (this.ref !== this.userBranch()) {
      this.ref = this.userBranch();
      this.renderRefs();
      await this.loadRoot();
    }
    this.file = { path, text: f.text, size: f.text.length };
    this.conflict = path;
    this.el.Note.classList.add("hidden");
    this.el.Path.innerHTML = `${esc(path)} <span class="rounded bg-amber-500/20 px-1 text-[10px] text-amber-200">resolving a conflict: keep the code you want, delete the &lt;&lt;&lt;&lt;&lt;&lt;&lt; ======= &gt;&gt;&gt;&gt;&gt;&gt;&gt; lines</span>`;
    this.mount(path, f.text, true);
    this.editing = true;
    this.dirty = true;
    this.el.HistoryBtn.classList.add("hidden");
    this.el.CommentBtn.classList.add("hidden");
    this.updateEditButtons();
    const idx = f.text.indexOf("<<<<<<<");
    if (idx >= 0) this.selectLines(f.text.slice(0, idx).split("\n").length, f.text.slice(0, idx).split("\n").length);
  }

  selectLines(a, b) {
    if (!this.view) return;
    const doc = this.view.state.doc;
    const first = doc.line(Math.min(Math.max(a, 1), doc.lines));
    const last = doc.line(Math.min(Math.max(b, a, 1), doc.lines));
    this.view.dispatch({ selection: { anchor: first.from, head: last.to }, effects: EditorView.scrollIntoView(first.from, { y: "center" }) });
  }

  selectedLines() {
    const st = this.view.state;
    const sel = st.selection.main;
    const a = st.doc.lineAt(sel.from).number;
    let b = st.doc.lineAt(sel.to).number;
    if (!sel.empty && sel.to === st.doc.line(b).from && b > a) b -= 1;
    return { a, b, text: st.doc.sliceString(st.doc.line(a).from, st.doc.line(b).to) };
  }

  updateCommentButton() {
    if (!this.view) return;
    const { a, b } = this.selectedLines();
    this.el.CommentBtn.innerHTML = `&#128172; Comment on ${a === b ? "line " + a : "lines " + a + "&ndash;" + b}`;
  }

  // ---- comments on code

  openComment() {
    if (!this.view || !this.file) return;
    const { a, b, text } = this.selectedLines();
    const lines = text.split("\n");
    const snippet = lines.slice(0, 12).join("\n").slice(0, 600);
    this.comment = { file: this.file.path, line: a, end_line: b, commit: this.commit, ref: this.ref, snippet };
    this.el.CommentTitle.innerHTML = `Comment on <span class="font-mono text-fuchsia-200">${esc(this.file.path)}</span> ${a === b ? "line " + a : "lines " + a + "&ndash;" + b} <span class="text-slate-500">(${esc(this.ref)} at ${esc(this.commit)})</span>`;
    this.el.CommentCode.textContent = lines.length > 12 ? snippet + "\n..." : snippet;
    this.el.CommentText.value = "";
    this.el.Comment.classList.remove("hidden");
    this.el.CommentText.focus();
  }

  closeComment() {
    this.comment = null;
    this.el.Comment.classList.add("hidden");
  }

  async sendComment() {
    const text = this.el.CommentText.value.trim();
    if (!text || !this.comment) return;
    const ref = this.comment;
    this.closeComment();
    await this.d.onComment(text, ref);
  }

  // ---- search

  async runSearch() {
    const q = this.el.Query.value.trim();
    if (!q || !this.ref) return;
    const byName = this.el.Mode.value === "name";
    this.el.Results.classList.remove("hidden");
    this.el.Tree.classList.add("hidden");
    this.el.Results.innerHTML = '<div class="p-2 text-slate-500">Searching...</div>';
    const res = await this.call(byName ? "find" : "search", { q });
    if (this.el.Query.value.trim() !== q) return;
    if (!res.ok) {
      this.el.Results.innerHTML = `<div class="p-2 text-rose-300">${esc(res.error)}</div>`;
      return;
    }
    this.el.Results.innerHTML = this.resultsHtml(byName ? res.paths.map((p) => ({ path: p })) : res.hits, res.more, `${byName ? "files" : "matches"} for <span class="text-slate-200">${esc(q)}</span>`);
  }

  resultsHtml(items, more, title, withHead = true) {
    const head = !withHead ? "" : `<div class="mb-1 flex items-center justify-between px-1 text-[11px] text-slate-400"><span>${items.length}${more ? "+" : ""} ${title}</span><button data-clear class="rounded px-1 hover:bg-slate-800">&#10005; clear</button></div>`;
    if (!items.length) return head + '<div class="p-2 text-slate-500">Nothing found.</div>';
    return (
      head +
      items
        .map(
          (h) => `<div data-jump="${esc(h.path)}" data-line="${h.line ?? ""}" class="cursor-pointer rounded px-1 py-1 hover:bg-slate-800">
            <div class="truncate font-mono text-[11px] ${h.definition ? "text-emerald-300" : "text-sky-300"}">${esc(h.path)}${h.line ? `<span class="text-slate-500">:${h.line}</span>` : ""}${h.definition ? ' <span class="rounded bg-emerald-500/20 px-1 text-[10px] text-emerald-300">definition?</span>' : ""}</div>
            ${h.text ? `<div class="truncate font-mono text-[11px] text-slate-400">${esc(h.text)}</div>` : ""}</div>`,
        )
        .join("") + (more ? `<div class="px-1 py-1 text-slate-500">${more} more not shown. Narrow the search.</div>` : "")
    );
  }

  clearSearch(silent = false) {
    this.el.Results.classList.add("hidden");
    this.el.Tree.classList.remove("hidden");
    if (!silent) this.el.Query.value = "";
  }

  async jumpClick(e) {
    if (e.target.closest("[data-clear]")) return this.clearSearch();
    const j = e.target.closest("[data-jump]");
    if (j) await this.openFile(j.dataset.jump, j.dataset.line ? Number(j.dataset.line) : undefined);
  }

  // ---- jump to definition (a ranked text search, not a language server)

  async showDefinitions(word) {
    const side = this.el.Side;
    side.classList.remove("hidden");
    side.innerHTML = `<div class="text-slate-500">Looking for <span class="font-mono">${esc(word)}</span>...</div>`;
    const res = await this.call("define", { word });
    if (!res.ok) {
      side.innerHTML = `<div class="text-rose-300">${esc(res.error)}</div>`;
      return;
    }
    const defs = res.hits.filter((h) => h.definition).length;
    side.innerHTML = `<div class="mb-1 flex items-center justify-between"><span class="text-slate-300"><span class="font-mono text-slate-100">${esc(word)}</span> &middot; ${res.hits.length}${res.more ? "+" : ""} places, ${defs} that look like a definition or declaration</span><button data-close class="rounded px-1 text-slate-400 hover:bg-slate-800">&#10005;</button></div>
      <div data-defs>${this.resultsHtml(res.hits, res.more, "places", false)}</div>`;
  }

  async sideClick(e) {
    if (e.target.closest("[data-close]")) return this.el.Side.classList.add("hidden");
    const j = e.target.closest("[data-jump]");
    if (j) return void (await this.openFile(j.dataset.jump, j.dataset.line ? Number(j.dataset.line) : undefined));
    const c = e.target.closest("[data-sha]");
    if (c) {
      const box = this.el.Side.querySelector("[data-diff]");
      box.textContent = "Loading...";
      const res = await this.call("show", { sha: c.dataset.sha, path: this.file.path });
      box.innerHTML = res.ok ? res.text.split("\n").map((l) => `<div class="${l.startsWith("+") ? "text-emerald-300" : l.startsWith("-") ? "text-rose-300" : l.startsWith("@@") ? "text-sky-300" : "text-slate-400"}">${esc(l) || "&nbsp;"}</div>`).join("") : esc(res.error);
    }
  }

  async showHistory() {
    if (!this.file) return;
    const side = this.el.Side;
    side.classList.remove("hidden");
    side.innerHTML = '<div class="text-slate-500">Loading history...</div>';
    const res = await this.call("history", { path: this.file.path });
    if (!res.ok) {
      side.innerHTML = `<div class="text-rose-300">${esc(res.error)}</div>`;
      return;
    }
    side.innerHTML = `<div class="mb-1 flex items-center justify-between"><span class="text-slate-300">History of <span class="font-mono text-slate-100">${esc(this.file.path)}</span> on ${esc(this.ref)} (click a commit to see its change)</span><button data-close class="rounded px-1 text-slate-400 hover:bg-slate-800">&#10005;</button></div>
      ${res.commits.map((c) => `<div data-sha="${esc(c.sha)}" class="cursor-pointer truncate rounded px-1 py-0.5 hover:bg-slate-800"><span class="font-mono text-amber-300">${esc(c.sha)}</span> <span class="text-slate-500">${esc(c.author)} &middot; ${fmtTime(c.ts).slice(0, 8)}</span> ${esc(c.subject)}</div>`).join("") || '<div class="text-slate-500">No history.</div>'}
      <div data-diff class="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 font-mono text-[11px]"></div>`;
  }

  // Open from a chat chip: a file at a given commit and line.
  async openAt({ ref, commit, file, line, end_line }) {
    const target = commit || ref;
    if (!this.refs.length || this.loadedFor !== this.d.project()) await this.show();
    if (target && target !== this.ref) {
      this.ref = target;
      this.customRef = !this.refs.some((r) => r.name === target);
      this.renderRefs();
      await this.loadRoot();
    }
    await this.openFile(file, line, end_line);
  }
}
