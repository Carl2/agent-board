"""Agents configs: runner/agents/<name>.json, the active name in runner/agents.active (default `default`).
.venv/bin/python -m unittest tests.test_agentcfg"""
import json
import os
import re
from pathlib import Path

DEFAULT = "default"
NAME_RE = re.compile(r"^[A-Za-z0-9_-]+$")


def valid_name(name):
    return isinstance(name, str) and bool(NAME_RE.match(name))


def active_name(here):
    try:
        name = (Path(here) / "agents.active").read_text().strip()
    except OSError:
        return DEFAULT
    return name if valid_name(name) else DEFAULT


def load(here, name=None):
    name = name or active_name(here)
    if not valid_name(name):
        raise ValueError(f"bad config name '{name}'")
    cfg = json.loads((Path(here) / "agents" / f"{name}.json").read_text())
    check(cfg)
    return cfg


def check(cfg):
    if not isinstance(cfg, dict) or not isinstance(cfg.get("agents"), dict) or not cfg["agents"]:
        raise ValueError("no agents")
    if "workdir" in cfg and not isinstance(cfg["workdir"], str):
        raise ValueError("workdir must be text")
    if not isinstance(cfg.get("providers"), dict):
        raise ValueError("providers missing")
    for n, a in cfg["agents"].items():
        if not isinstance(a, dict) or "role" not in a or "model" not in a:
            raise ValueError(f"agent '{n}' needs role and model")


def summary(name, cfg):
    return {
        "name": name,
        "workdir": os.environ.get("AGENTBOARD_WORKDIR") or cfg.get("workdir", ""),
        "providers": {k: v.get("label", k) for k, v in cfg["providers"].items()},
        "bots": [{"name": n, "model": a["model"], "tier": a.get("tier"), "enabled": a.get("enabled", True), "role": a["role"]}
                 for n, a in cfg["agents"].items()],
    }


def listing(here, loaded, busy):
    configs, errors = [], {}
    for f in sorted((Path(here) / "agents").glob("*.json")):
        if not valid_name(f.stem):
            continue
        try:
            configs.append(summary(f.stem, load(here, f.stem)))
        except (ValueError, OSError) as e:
            errors[f.stem] = str(e)
    active = active_name(here)
    return {"ok": True, "configs": configs, "invalid": errors, "active": active, "loaded": loaded,
            "busy": list(busy), "restart_needed": active != loaded}


def select(here, loaded, busy, name):
    if busy:
        return {"ok": False, "error": f"{', '.join(busy)} is working right now. Wait until it is idle."}
    if not valid_name(name):
        return {"ok": False, "error": f"Bad config name '{name}'."}
    try:
        load(here, name)
    except FileNotFoundError:
        return {"ok": False, "error": f"There is no config called '{name}'."}
    except (ValueError, OSError) as e:
        return {"ok": False, "error": f"Config '{name}' is invalid: {e}"}
    (Path(here) / "agents.active").write_text(name + "\n")
    return {"ok": True, "active": name, "loaded": loaded, "restart_needed": name != loaded}
