"""External diff review: export old/new trees, launch the tool once, commit the reviewer's edits."""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from flow import MAX_DIFF


def _git(repo, *args, check=True):
    p = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
    if check and p.returncode:
        raise RuntimeError(f"git {' '.join(args)} failed: {(p.stderr or p.stdout).strip()}")
    return p


def build_command(template, old, new):
    return template.replace("{old}", _q(old)).replace("{new}", _q(new))


def _q(path):
    # Paths we create contain no quotes; quote anyway so a template with or without quotes works.
    return str(path).replace("'", "'\\''")


def changed_files(repo, base, branch):
    out = _git(repo, "diff", "--name-status", "--no-renames", "-z", f"{base}...{branch}").stdout
    parts = out.split("\0")
    files = []
    for i in range(0, len(parts) - 1, 2):
        files.append((parts[i][0], parts[i + 1]))
    return files


def refresh_review(repo, branch, feature):
    """Recompute the git-derived fields of a delivered review in the General's clone."""
    log = _git(repo, "log", "--format=%h\t%an\t%s", f"{feature}..{branch}").stdout.strip().splitlines()
    diff = _git(repo, "diff", f"{feature}...{branch}").stdout
    return {
        "commits": [dict(zip(("sha", "author", "subject"), line.split("\t", 2))) for line in log],
        "stat": _git(repo, "diff", "--stat", f"{feature}...{branch}").stdout,
        "diff": diff if len(diff) <= MAX_DIFF else diff[:MAX_DIFF] + "\n… [diff cut]",
    }


def _export(repo, ref, path, dest):
    p = subprocess.run(["git", "-C", str(repo), "show", f"{ref}:{path}"], capture_output=True)
    if p.returncode:
        return
    target = Path(dest) / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(p.stdout)


def review_task(repo, branch, base, cmd, runner=None):
    """Returns {ok, edited, files} or {ok: False, error}. `repo` holds both refs; the branch must not be checked out there."""
    cmd = (cmd or "").strip()
    if not cmd:
        return {"ok": False, "error": "No external diff command is set."}
    if not branch or not base:
        return {"ok": False, "error": "The task has no branch."}
    files = changed_files(repo, base, branch)
    if not files:
        return {"ok": True, "edited": 0, "files": []}
    with tempfile.TemporaryDirectory(prefix="extdiff-") as tmp:
        old, new, wt = Path(tmp) / "old", Path(tmp) / "new", Path(tmp) / "worktree"
        old.mkdir()
        new.mkdir()
        mb = _git(repo, "merge-base", base, branch).stdout.strip() or base
        for _, path in files:
            _export(repo, mb, path, old)
            _export(repo, branch, path, new)
        before = {p: (new / p).read_bytes() if (new / p).exists() else None for _, p in files}
        run = (runner or (lambda c: subprocess.run(c, shell=True).returncode))
        run(build_command(cmd, old, new))
        edited = []
        for _, path in files:
            f = new / path
            now = f.read_bytes() if f.exists() else None
            if now != before[path]:
                edited.append(path)
        extra = [str(p.relative_to(new)) for p in new.rglob("*") if p.is_file()
                 and str(p.relative_to(new)) not in before]
        edited += extra
        if not edited:
            return {"ok": True, "edited": 0, "files": []}
        _git(repo, "worktree", "add", "--detach", str(wt), branch)
        try:
            for path in edited:
                f, target = new / path, wt / path
                if f.exists():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(f, target)
                elif target.exists():
                    target.unlink()
            _git(wt, "add", "--all")
            _git(wt, "-c", "user.name=Reviewer", "-c", "user.email=reviewer@localhost",
                 "commit", "-m", f"reviewer edit: {len(edited)} file(s)")
            sha = _git(wt, "rev-parse", "HEAD").stdout.strip()
            _git(repo, "update-ref", f"refs/heads/{branch}", sha)
        finally:
            _git(repo, "worktree", "remove", "--force", str(wt), check=False)
        if _git(repo, "remote", check=False).stdout.strip():
            _git(repo, "push", "origin", f"{branch}:{branch}", check=False)
    return {"ok": True, "edited": len(edited), "files": edited}
