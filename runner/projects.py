"""Shared preparation of work projects for the CLI and viewer."""
import json
import os
import re
import subprocess
from pathlib import Path


def work_root():
    root = os.environ.get("AGENT_BOARD_WORK_DIR")
    if not root:
        config = Path.home() / ".config/agent-board/config.json"
        try:
            data = json.loads(config.read_text())
        except FileNotFoundError:
            data = {}
        if not isinstance(data, dict):
            raise ValueError(f"{config} must contain a JSON object")
        root = data.get("work_dir") or "~/git/work"
    if not isinstance(root, str):
        raise ValueError("work_dir must be a path string")
    return Path(root).expanduser().resolve()


def config_file():
    return Path.home() / ".config/agent-board/config.json"


def read_config():
    try:
        data = json.loads(config_file().read_text())
    except FileNotFoundError:
        data = {}
    if not isinstance(data, dict):
        raise ValueError(f"{config_file()} must contain a JSON object")
    return data


def set_config_key(key, value):
    data = read_config()
    data[key] = value
    path = config_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n")


def effective_diff_cmd(project=None):
    """Project override, else the global external_diff_cmd, else empty."""
    own = ((project or {}).get("external_diff_cmd") or "").strip()
    if own:
        return own
    return (read_config().get("external_diff_cmd") or "").strip()


def effective_edit_cmd(project=None):
    """Project override, else the global native_edit_cmd, else empty."""
    own = ((project or {}).get("native_edit_cmd") or "").strip()
    if own:
        return own
    return (read_config().get("native_edit_cmd") or "").strip()


def prepare(rec):
    """Resolve and initialize a work repo without modifying an existing repository."""
    rec = dict(rec)
    if rec.get("kind") != "work":
        return rec
    name = rec.get("name", "")
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", name):
        raise ValueError("project name must contain only letters, digits, dash and underscore")
    repo = Path(rec.get("repo") or work_root() / name).expanduser().resolve()
    base = rec.get("base") or "main"
    repo.mkdir(parents=True, exist_ok=True)
    # A nested directory belongs to its parent's repository, but is not itself a
    # cloneable repository. Initialize it separately rather than commit the parent.
    if not (repo / ".git").exists():
        def git(*args):
            p = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
            if p.returncode:
                raise RuntimeError(f"git {' '.join(args)} failed: {(p.stderr or p.stdout).strip()}")

        git("init", "--initial-branch", base)
        git("add", "--all")
        git("-c", "user.name=Agent Board", "-c", "user.email=agentboard@localhost",
            "commit", "--allow-empty", "-m", "Initial commit")
    if rec.get("external_diff_cmd") is not None and not isinstance(rec["external_diff_cmd"], str):
        raise ValueError("external_diff_cmd must be a string")
    if rec.get("native_edit_cmd") is not None and not isinstance(rec["native_edit_cmd"], str):
        raise ValueError("native_edit_cmd must be a string")
    rec["repo"] = str(repo)
    rec["base"] = base
    return rec
