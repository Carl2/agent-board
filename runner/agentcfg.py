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


TIERS = ("trivial", "easy", "hard")


def _err(msg):
    return {"ok": False, "error": msg}


def _done(**extra):
    return {"ok": True, "restart_needed": True, **extra}


def validate(cfg):
    """Strict check for what we write: one general, valid tiers, enabled bool."""
    check(cfg)
    generals = [n for n, a in cfg["agents"].items() if a.get("role") == "general"]
    if len(generals) != 1:
        raise ValueError(f"need exactly one general, found {len(generals)}")
    for n, a in cfg["agents"].items():
        if not valid_name(n):
            raise ValueError(f"bad bot name '{n}'")
        if not isinstance(a["model"], str) or not a["model"].strip():
            raise ValueError(f"agent '{n}' needs a model")
        if "enabled" in a and not isinstance(a["enabled"], bool):
            raise ValueError(f"enabled of '{n}' must be true or false")
        if a["role"] == "developer" and a.get("tier") not in TIERS:
            raise ValueError(f"tier of '{n}' must be one of {', '.join(TIERS)}")
        if a["role"] not in ("general", "developer"):
            raise ValueError(f"role of '{n}' must be general or developer")


def _path(here, name):
    return Path(here) / "agents" / f"{name}.json"


def _write(here, name, cfg):
    validate(cfg)
    p = _path(here, name)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(cfg, indent=2) + "\n")


def _busy_err(busy):
    return _err(f"{', '.join(busy)} is working right now. Wait until it is idle.")


def _bot_fields(req, base):
    a = dict(base)
    for k in ("model", "tier", "enabled", "ops"):
        if k in req:
            a[k] = req[k]
    return a


def _modify(here, busy, name, fn):
    if busy:
        return _busy_err(busy)
    if not valid_name(name):
        return _err(f"Bad config name '{name}'.")
    try:
        cfg = load(here, name)
    except FileNotFoundError:
        return _err(f"There is no config called '{name}'.")
    except (ValueError, OSError) as e:
        return _err(f"Config '{name}' is invalid: {e}")
    try:
        res = fn(cfg)
        _write(here, name, cfg)
    except ValueError as e:
        return _err(str(e))
    return _done(config=name, **(res or {}))


def create_config(here, busy, req):
    if busy:
        return _busy_err(busy)
    name = req.get("name")
    if not valid_name(name):
        return _err(f"Bad config name '{name}'.")
    if _path(here, name).exists():
        return _err(f"A config called '{name}' already exists.")
    gen = req.get("general") or {}
    gname = gen.get("name", "general")
    agents = {gname: {"role": "general", "model": gen.get("model", ""), "ops": gen.get("ops", True)}}
    for b in req.get("bots") or []:
        if not isinstance(b, dict) or b.get("name") in agents:
            return _err(f"Duplicate or bad bot '{b.get('name') if isinstance(b, dict) else b}'.")
        agents[b["name"]] = _bot_fields(b, {"role": "developer"})
    cfg = {"workdir": req.get("workdir", ""), "providers": req.get("providers") or {}, "agents": agents}
    try:
        _write(here, name, cfg)
    except ValueError as e:
        return _err(str(e))
    return _done(config=name)


def add_bot(here, busy, req):
    def fn(cfg):
        n = req.get("bot")
        if n in cfg["agents"]:
            raise ValueError(f"There is already an agent called '{n}'.")
        cfg["agents"][n] = _bot_fields(req, {"role": "developer", "enabled": True})
    return _modify(here, busy, req.get("name"), fn)


def edit_bot(here, busy, req):
    def fn(cfg):
        n = req.get("bot")
        if n not in cfg["agents"]:
            raise ValueError(f"There is no agent called '{n}'.")
        new = req.get("new_name", n)
        if new != n:
            if not valid_name(new):
                raise ValueError(f"bad bot name '{new}'")
            if new in cfg["agents"]:
                raise ValueError(f"There is already an agent called '{new}'.")
        a = cfg["agents"][n]
        if "role" in req and req["role"] != a["role"]:
            raise ValueError("The role cannot be changed.")
        cfg["agents"] = {(new if k == n else k): (_bot_fields(req, a) if k == n else v)
                         for k, v in cfg["agents"].items()}
    return _modify(here, busy, req.get("name"), fn)


def edit_general(here, busy, req):
    def fn(cfg):
        g = [n for n, a in cfg["agents"].items() if a["role"] == "general"]
        if len(g) != 1:
            raise ValueError("config has no single general")
        r = dict(req, bot=g[0])
        r.pop("role", None)
        for k in ("workdir",):
            if k in req:
                cfg[k] = req[k]
        if "providers" in req:
            cfg["providers"] = req["providers"]
        new = r.get("new_name", g[0])
        if new != g[0]:
            if not valid_name(new) or new in cfg["agents"]:
                raise ValueError(f"bad or duplicate name '{new}'")
        cfg["agents"] = {(new if k == g[0] else k): (_bot_fields(r, v) if k == g[0] else v)
                         for k, v in cfg["agents"].items()}
    return _modify(here, busy, req.get("name"), fn)


def remove_bot(here, busy, req):
    def fn(cfg):
        n = req.get("bot")
        if n not in cfg["agents"]:
            raise ValueError(f"There is no agent called '{n}'.")
        if cfg["agents"][n]["role"] == "general":
            raise ValueError("The general cannot be removed.")
        del cfg["agents"][n]
    return _modify(here, busy, req.get("name"), fn)


def delete_config(here, busy, req):
    if busy:
        return _busy_err(busy)
    name = req.get("name")
    if not valid_name(name):
        return _err(f"Bad config name '{name}'.")
    if name == active_name(here):
        return _err("The active config cannot be deleted.")
    p = _path(here, name)
    if not p.exists():
        return _err(f"There is no config called '{name}'.")
    p.unlink()
    return _done(deleted=name, restart_needed=False)
WRITE_OPS = ("create_config", "add_bot", "edit_bot", "edit_general", "remove_bot", "delete_config")
