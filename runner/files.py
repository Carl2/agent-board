"""Read-only access to a project's files for the viewer's Files tab: refs, folder listing, file content, search, history.

Everything goes through `git ls-tree`, `git show`-style object reads and `git grep`, so nothing here touches a working tree.
Where the files come from: the General's clone when the project has one (it has the run's feature branch, the bots'
branches and a fresh copy of the real repo's branches as origin/*), otherwise the real repo itself.
The ref and path arrive from the browser, so both are validated before they reach git.
"""
import re
import subprocess
import time

MAX_FILE = 500_000
MAX_RESULTS = 300
MAX_LINE = 240
TIMEOUT = 20
FETCH_EVERY = 15  # seconds

_fetched = {}
_REF_OK = re.compile(r"^[A-Za-z0-9._@/+-]+$")


def _git(repo, *args, timeout=TIMEOUT):
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, timeout=timeout)


def _text(p):
    return p.stdout.decode("utf-8", "replace")


def fail(message):
    return {"ok": False, "error": message}


def clean_path(path):
    """A repo-relative path with no way out of the repo, or None."""
    if path in ("", "."):
        return ""
    if path.startswith(("/", "-")) or "\0" in path or "\\" in path:
        return None
    parts = path.rstrip("/").split("/")
    if any(p in ("", ".", "..") for p in parts):
        return None
    return "/".join(parts)


def resolve(repo, ref):
    """The commit a ref name (or a commit id) points to, or None."""
    if not ref or ref.startswith("-") or ".." in ref or not _REF_OK.match(ref):
        return None
    p = _git(repo, "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}")
    return _text(p).strip() if p.returncode == 0 else None


def refresh(repo, force=False):
    """Bring the General's clone up to date with the real repo (at most every FETCH_EVERY seconds unless forced)."""
    key = str(repo)
    if not force and time.time() - _fetched.get(key, 0) < FETCH_EVERY:
        return
    _fetched[key] = time.time()
    try:
        _git(repo, "fetch", "-q", "--prune", "origin", timeout=30)
    except subprocess.TimeoutExpired:
        pass


def refs(repo, clone, feature=None):
    """[{name, group, sha, subject, ts}]. group "run" = this run's branches, "repo" = the real repo's branches."""
    if clone:
        refresh(repo)
        patterns = ["refs/heads/bot", "refs/heads/user", "refs/remotes/origin"]
        if feature:
            patterns.append(f"refs/heads/{feature}")
    else:
        patterns = ["refs/heads"]
    fmt = "%(refname)%1f%(objectname)%1f%(committerdate:unix)%1f%(subject)"
    out = _text(_git(repo, "for-each-ref", f"--format={fmt}", *patterns))
    items = []
    for line in out.splitlines():
        ref, sha, ts, subject = (line.split("\x1f") + ["", "", "", ""])[:4]
        if ref.endswith("/HEAD"):
            continue
        if ref.startswith("refs/remotes/"):
            name, group = ref[len("refs/remotes/"):], "repo"
        else:
            name = ref[len("refs/heads/"):]
            group = "run" if clone else "repo"
        if clone and group == "run" and name != feature and not name.startswith(("bot/", "user/")):
            continue
        items.append({"name": name, "group": group, "sha": sha[:10], "subject": subject, "ts": int(ts or 0)})
    order = {"run": 0, "repo": 1}
    items.sort(key=lambda r: (order[r["group"]], r["name"] != feature, -r["ts"]))
    return {"ok": True, "refs": items, "feature": feature, "source": "the General's clone" if clone else "the repo"}


def tree(repo, ref, path=""):
    sha = resolve(repo, ref)
    if not sha:
        return fail(f"unknown branch or commit '{ref}'")
    path = clean_path(path)
    if path is None:
        return fail("bad path")
    args = ["ls-tree", "-l", "-z", sha] + ([path + "/"] if path else [])
    p = _git(repo, *args)
    if p.returncode != 0:
        return fail(_text(p).strip() or "could not list the folder")
    entries = []
    for rec in p.stdout.split(b"\0"):
        if not rec:
            continue
        meta, _, name = rec.decode("utf-8", "replace").partition("\t")
        mode, kind, _sha, size = meta.split(None, 3)
        entries.append({"name": name.rsplit("/", 1)[-1], "type": {"tree": "dir", "commit": "sub"}.get(kind, "link" if mode == "120000" else "file"),
                        "size": int(size) if size.strip().isdigit() else 0})
    entries.sort(key=lambda e: (e["type"] != "dir", e["name"].lower()))
    return {"ok": True, "commit": sha[:10], "path": path, "entries": entries}


def read(repo, ref, path):
    sha = resolve(repo, ref)
    if not sha:
        return fail(f"unknown branch or commit '{ref}'")
    path = clean_path(path)
    if not path:
        return fail("bad path")
    spec = f"{sha}:{path}"
    kind = _text(_git(repo, "cat-file", "-t", spec)).strip()
    if kind != "blob":
        return fail(f"'{path}' is not a file in {ref}" if kind else f"'{path}' does not exist in {ref}")
    size = int(_text(_git(repo, "cat-file", "-s", spec)).strip() or 0)
    base = {"ok": True, "path": path, "commit": sha[:10], "size": size}
    if size > MAX_FILE:
        return {**base, "text": "", "too_big": True, "limit": MAX_FILE}
    data = _git(repo, "cat-file", "blob", spec).stdout
    if b"\0" in data[:8000]:
        return {**base, "text": "", "binary": True}
    return {**base, "text": data.decode("utf-8", "replace")}


def find(repo, ref, query, limit=100):
    sha = resolve(repo, ref)
    if not sha:
        return fail(f"unknown branch or commit '{ref}'")
    words = query.lower().split()
    if not words:
        return {"ok": True, "paths": []}
    out = _git(repo, "ls-tree", "-r", "--name-only", "-z", sha).stdout.decode("utf-8", "replace").split("\0")
    hits = [p for p in out if p and all(w in p.lower() for w in words)]
    hits.sort(key=lambda p: (words[0] not in p.rsplit("/", 1)[-1].lower(), len(p)))
    return {"ok": True, "paths": hits[:limit], "more": max(0, len(hits) - limit)}


def _grep(repo, sha, pattern, flags, path=""):
    cmd = ["grep", "-n", "-I", "--no-color", *flags, "-e", pattern, sha, "--"] + ([path] if path else [])
    p = _git(repo, *cmd)
    rx = re.compile(rf"^{re.escape(sha)}:(.+?):(\d+):(.*)$")
    for line in _text(p).splitlines():
        m = rx.match(line)
        if m:
            yield m.group(1), int(m.group(2)), m.group(3)


def search(repo, ref, query, ignore_case=True, whole_word=False, path=""):
    sha = resolve(repo, ref)
    if not sha:
        return fail(f"unknown branch or commit '{ref}'")
    if not query.strip():
        return {"ok": True, "hits": [], "more": 0}
    path = clean_path(path)
    if path is None:
        return fail("bad path")
    flags = ["--fixed-strings"] + (["-i"] if ignore_case else []) + (["-w"] if whole_word else [])
    hits, more = [], 0
    try:
        for f, n, text in _grep(repo, sha, query, flags, path):
            if len(hits) >= MAX_RESULTS:
                more += 1
                continue
            hits.append({"path": f, "line": n, "text": text.strip()[:MAX_LINE]})
    except subprocess.TimeoutExpired:
        return fail("the search took too long")
    return {"ok": True, "commit": sha[:10], "hits": hits, "more": more}


_DEF_KEYWORD = r"\b(class|struct|enum|union|interface|trait|def|fn|func|function|typedef|namespace|type|define|macro)\s+(?:\w+\s+)?WORD\b"


def _definition_score(line, word):
    """Higher means more likely to be where `word` is defined rather than used."""
    w = re.escape(word)
    s = 0
    if re.search(_DEF_KEYWORD.replace("WORD", w), line):
        s += 6
    if re.search(rf"(^|[\s*&>:]){w}\s*\([^;]*\)\s*(const\b|override\b|final\b|noexcept\b|\s)*\s*(\{{|;|=\s*0|=\s*default|=\s*delete|$)", line):
        s += 3
        if re.match(r"^\s*(virtual|static|inline|constexpr|explicit|extern|void|bool|int|unsigned|char|float|double|auto|size_t|[A-Za-z_][\w:<>,*&\s]*\s)", line):
            s += 2
    if re.search(rf"\b(virtual|override|abstract)\b", line) and re.search(rf"\b{w}\b", line):
        s += 1
    if re.search(rf"(\.|->){w}\b", line):
        s -= 4
    if re.match(r"^\s*(return|if|while|for|switch|else|case)\b", line):
        s -= 3
    if re.match(r"^\s*(//|#\s|/\*|\*)", line) and not re.match(r"^\s*#\s*define", line):
        s -= 3
    if re.search(rf"^\s*{w}\s*\(", line) and not line.rstrip().endswith(("{", ";")):
        s += 1
    return s


def definitions(repo, ref, word):
    """Whole-word hits for `word`, the ones that look like a definition first (a heuristic, not a language server)."""
    sha = resolve(repo, ref)
    if not sha:
        return fail(f"unknown branch or commit '{ref}'")
    if not re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", word or ""):
        return fail("not an identifier")
    try:
        rows = [(f, n, t) for f, n, t in _grep(repo, sha, word, ["--fixed-strings", "-w"])]
    except subprocess.TimeoutExpired:
        return fail("the search took too long")
    scored = sorted(((_definition_score(t, word), f, n, t) for f, n, t in rows), key=lambda r: (-r[0], r[1], r[2]))
    hits = [{"path": f, "line": n, "text": t.strip()[:MAX_LINE], "definition": s >= 3} for s, f, n, t in scored[:MAX_RESULTS]]
    return {"ok": True, "commit": sha[:10], "hits": hits, "more": max(0, len(rows) - len(hits))}


def history(repo, ref, path, limit=30):
    sha = resolve(repo, ref)
    if not sha:
        return fail(f"unknown branch or commit '{ref}'")
    path = clean_path(path)
    if path is None:
        return fail("bad path")
    args = ["log", f"-n{limit}", "--format=%h%x1f%an%x1f%at%x1f%s", sha] + (["--follow", "--", path] if path else ["--"])
    out = _text(_git(repo, *args))
    items = []
    for line in out.splitlines():
        h, who, ts, subject = (line.split("\x1f") + ["", "", "", ""])[:4]
        items.append({"sha": h, "author": who, "ts": int(ts or 0) * 1000, "subject": subject})
    return {"ok": True, "commits": items}


def show_commit(repo, ref, sha, path):
    """The diff one commit made to one file (for the history list)."""
    base = resolve(repo, ref)
    commit = resolve(repo, sha)
    path = clean_path(path)
    if not base or not commit or not path:
        return fail("bad request")
    p = _git(repo, "show", "--format=%h %an: %s", "--no-color", commit, "--", path)
    text = _text(p)
    return {"ok": True, "text": text[:MAX_FILE], "truncated": len(text) > MAX_FILE}


def delete_branch(repo, ref, feature, protected=()):
    """`git branch -D` of one local branch of the General's clone. Never origin/* refs, the base branch, the checked-out or the run's branch."""
    if not ref or ref.startswith("-") or ".." in ref or not _REF_OK.match(ref):
        return fail(f"'{ref}' is not a valid branch name")
    if ref.startswith(("origin/", "refs/")):
        return fail(f"'{ref}' is not a local branch; only local branches can be deleted")
    if ref in protected:
        return fail(f"'{ref}' is the base branch and cannot be deleted")
    if ref == feature:
        return fail(f"'{ref}' is the run's feature branch and cannot be deleted")
    if _git(repo, "show-ref", "--verify", "--quiet", f"refs/heads/{ref}").returncode != 0:
        return fail(f"there is no local branch '{ref}'")
    head = _text(_git(repo, "symbolic-ref", "--quiet", "--short", "HEAD")).strip()
    if ref == head:
        return fail(f"'{ref}' is currently checked out and cannot be deleted")
    p = _git(repo, "branch", "-D", ref)
    if p.returncode != 0:
        return fail(_text(p).strip() or p.stderr.decode("utf-8", "replace").strip() or "git branch -D failed")
    return {"ok": True, "deleted": ref}


def dispatch(op, req, repo, clone, feature, protected=()):
    if op == "delete_branch":
        if not clone:
            return fail("branches can only be deleted in the General's clone")
        return delete_branch(repo, req.get("ref", ""), feature, protected)
    if op == "refs":
        return refs(repo, clone, feature)
    ref = req.get("ref", "")
    if op == "tree":
        return tree(repo, ref, req.get("path", ""))
    if op == "read":
        return read(repo, ref, req.get("path", ""))
    if op == "find":
        return find(repo, ref, req.get("q", ""))
    if op == "search":
        return search(repo, ref, req.get("q", ""), bool(req.get("ignore_case", True)), bool(req.get("whole_word", False)), req.get("path", ""))
    if op == "define":
        return definitions(repo, ref, req.get("word", ""))
    if op == "history":
        return history(repo, ref, req.get("path", ""))
    if op == "show":
        return show_commit(repo, ref, req.get("sha", ""), req.get("path", ""))
    return fail(f"unknown files operation '{op}'")
