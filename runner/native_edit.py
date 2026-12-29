"""Native edit: export one file from a branch, launch the editor, commit the edit back to the branch."""
import subprocess
import tempfile
from pathlib import Path

from ext_diff import _git, _q


def build_command(template, file):
    if "{file}" in template:
        return template.replace("{file}", _q(file))
    return f"{template} '{_q(file)}'"


def edit_file(repo, branch, path, cmd, runner=None):
    """Returns {ok, edited} or {ok: False, error}. The branch must not be checked out in `repo` with local changes."""
    cmd = (cmd or "").strip()
    if not cmd:
        return {"ok": False, "error": "No native editor command is set."}
    if not branch or not path:
        return {"ok": False, "error": "A branch and a file path are required."}
    p = subprocess.run(["git", "-C", str(repo), "show", f"{branch}:{path}"], capture_output=True)
    if p.returncode:
        return {"ok": False, "error": f"'{path}' does not exist on branch '{branch}'."}
    with tempfile.TemporaryDirectory(prefix="nativeedit-") as tmp:
        wt = Path(tmp) / "worktree"
        _git(repo, "worktree", "add", "--detach", str(wt), branch)
        try:
            target = wt / path
            run = runner or (lambda c: subprocess.run(c, shell=True).returncode)
            run(build_command(cmd, target))
            if not target.exists() or target.read_bytes() == p.stdout:
                return {"ok": True, "edited": 0}
            _git(wt, "add", "--all")
            _git(wt, "-c", "user.name=Editor", "-c", "user.email=editor@localhost",
                 "commit", "-m", f"native edit: {path}")
            sha = _git(wt, "rev-parse", "HEAD").stdout.strip()
            _git(repo, "update-ref", f"refs/heads/{branch}", sha)
        finally:
            _git(repo, "worktree", "remove", "--force", str(wt), check=False)
    if _git(repo, "remote", check=False).stdout.strip():
        _git(repo, "push", "origin", f"{branch}:{branch}", check=False)
    return {"ok": True, "edited": 1}
