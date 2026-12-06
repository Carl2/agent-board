"""Locales: runner/locales/<name>.env (KEY=VALUE), the active name in runner/locale.active (default `default`).
.venv/bin/python -m unittest tests.test_locales"""
import re
from pathlib import Path

DEFAULT = "default"
NAME_RE = re.compile(r"^[A-Za-z0-9_-]+$")
KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def valid_name(name):
    return isinstance(name, str) and bool(NAME_RE.match(name))


def valid_key(key):
    return isinstance(key, str) and bool(KEY_RE.match(key))


def _dir(here):
    return Path(here) / "locales"


def active_name(here):
    try:
        name = (Path(here) / "locale.active").read_text().strip()
    except OSError:
        return DEFAULT
    return name if valid_name(name) else DEFAULT


def parse(text):
    out = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        key, sep, val = line.partition("=")
        key, val = key.strip(), val.strip()
        if not sep or not valid_key(key):
            continue
        if len(val) >= 2 and val[0] == val[-1] and val[0] in "\"'":
            val = val[1:-1]
        out[key] = val
    return out


def _fmt(val):
    if "\n" in val or "\r" in val:
        raise ValueError("values cannot contain newlines")
    if val != val.strip() or (val[:1] in "\"'" and val[-1:] == val[:1] and len(val) >= 2):
        q = "'" if '"' in val else '"'
        if q in val:
            raise ValueError("cannot quote value")
        return q + val + q
    return val


def dump(vars_):
    return "".join(f"{k}={_fmt(v)}\n" for k, v in vars_.items())


def _names(here):
    return [f.stem for f in sorted(_dir(here).glob("*.env")) if valid_name(f.stem)]


def _read(here, name):
    return parse((_dir(here) / f"{name}.env").read_text())


def listing(here, loaded, busy):
    active = active_name(here)
    locales = []
    for n in _names(here):
        try:
            v = _read(here, n)
        except OSError:
            continue
        locales.append({"name": n, "vars": v, "active": n == active, "loaded": n == loaded})
    return {"ok": True, "locales": locales, "active": active, "loaded": loaded,
            "busy": list(busy), "restart_needed": active != loaded}


def get(here, name):
    if not valid_name(name):
        return {"ok": False, "error": f"Bad locale name '{name}'."}
    try:
        return {"ok": True, "name": name, "vars": _read(here, name)}
    except OSError:
        return {"ok": False, "error": f"There is no locale called '{name}'."}


def select(here, loaded, busy, name):
    if busy:
        return {"ok": False, "error": f"{', '.join(busy)} is working right now. Wait until it is idle."}
    r = get(here, name)
    if not r["ok"]:
        return r
    (Path(here) / "locale.active").write_text(name + "\n")
    return {"ok": True, "active": name, "loaded": loaded, "restart_needed": name != loaded}


def save(here, name, vars_):
    if not valid_name(name):
        return {"ok": False, "error": f"Bad locale name '{name}'."}
    if not isinstance(vars_, dict):
        return {"ok": False, "error": "Variables must be a KEY=VALUE map."}
    clean = {}
    for k, v in vars_.items():
        if not valid_key(k):
            return {"ok": False, "error": f"Bad variable name '{k}'."}
        if not isinstance(v, str):
            return {"ok": False, "error": f"Value of '{k}' must be text."}
        clean[k] = v
    try:
        text = dump(clean)
    except ValueError as e:
        return {"ok": False, "error": str(e)}
    _dir(here).mkdir(parents=True, exist_ok=True)
    (_dir(here) / f"{name}.env").write_text(text)
    return {"ok": True, "name": name, "vars": clean}


def copy(here, src, dst):
    if not valid_name(dst):
        return {"ok": False, "error": f"Bad locale name '{dst}'."}
    r = get(here, src)
    if not r["ok"]:
        return r
    if (_dir(here) / f"{dst}.env").exists():
        return {"ok": False, "error": f"Locale '{dst}' already exists."}
    return save(here, dst, r["vars"])


def delete(here, name):
    r = get(here, name)
    if not r["ok"]:
        return r
    if name == active_name(here):
        return {"ok": False, "error": f"'{name}' is the active locale. Select another one first."}
    if len(_names(here)) <= 1:
        return {"ok": False, "error": "Cannot delete the last locale."}
    (_dir(here) / f"{name}.env").unlink()
    return {"ok": True, "name": name}
