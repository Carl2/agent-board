"""Features under a project: one feature = one branch (feature/<name>) and one set of boards.

KV `projects`:  feature.<project>.<feature>  record; featureactive.<project>  name of the active feature.
Namespace of a feature is <project>-<feature> (bucket boards_<project>-<feature>). The project's
pre-feature namespace (just <project>) becomes feature "main" and keeps its old ns, so no data moves.
"""
import json
import re
import time

NAME_RE = re.compile(r"^[a-z0-9-]+$")
DEFAULT = "main"


def ns_part(name):
    return re.sub(r"[^A-Za-z0-9_-]", "_", name)


def valid(name):
    return bool(name and NAME_RE.fullmatch(name))


def feature_ns(project, rec):
    return rec.get("ns") or f"{ns_part(project)}-{rec['name']}"


async def _get(projects, key):
    try:
        return (await projects.get(key)).value.decode()
    except Exception:
        return None


async def list_features(projects, project):
    """Feature records of a project; creates the legacy 'main' feature on first use (migration)."""
    prefix = f"feature.{project}."
    try:
        keys = [k for k in await projects.keys() if k.startswith(prefix)]
    except Exception:
        keys = []
    if not keys:
        rec = {"name": DEFAULT, "branch": f"feature/{DEFAULT}", "ns": ns_part(project), "created": int(time.time() * 1000)}
        await projects.put(prefix + DEFAULT, json.dumps(rec).encode())
        await projects.put(f"featureactive.{project}", DEFAULT.encode())
        return [rec]
    return sorted([json.loads((await projects.get(k)).value) for k in keys], key=lambda r: r["name"])


async def active(projects, project):
    recs = await list_features(projects, project)
    name = await _get(projects, f"featureactive.{project}")
    for r in recs:
        if r["name"] == name:
            return r
    return recs[0]


async def active_ns(projects, project):
    return feature_ns(project, await active(projects, project))


async def add(projects, project, name):
    if not valid(name):
        raise ValueError(f"'{name}' is not a valid feature name: use lowercase a-z, 0-9 and dashes only")
    recs = await list_features(projects, project)
    if any(r["name"] == name for r in recs):
        raise ValueError(f"feature '{name}' already exists in project '{project}'")
    rec = {"name": name, "branch": f"feature/{name}", "created": int(time.time() * 1000)}
    await projects.put(f"feature.{project}.{name}", json.dumps(rec).encode())
    return rec


async def guard(projects, project, busy):
    """Switch guard: {'ok': bool, 'error': str|None}. `busy` is the list of bots working right now."""
    if busy:
        return {"ok": False, "error": f"{', '.join(busy)} is working on a task in the active feature. Wait until it is idle before switching feature."}
    return {"ok": True, "error": None}


async def switch(projects, project, name, busy):
    recs = await list_features(projects, project)
    rec = next((r for r in recs if r["name"] == name), None)
    if not rec:
        return {"ok": False, "error": f"There is no feature '{name}' in project '{project}'."}
    g = await guard(projects, project, busy)
    if not g["ok"]:
        return g
    await projects.put(f"featureactive.{project}", name.encode())
    return {"ok": True, "active": name, "branch": rec["branch"], "ns": feature_ns(project, rec)}


async def remove(projects, project, name, active_name, busy=()):
    """Delete the feature record after the refusals; returns the removed record (caller cleans boards and branch)."""
    recs = await list_features(projects, project)
    rec = next((r for r in recs if r["name"] == name), None)
    if not rec:
        raise ValueError(f"There is no feature '{name}' in project '{project}'.")
    if len(recs) <= 1:
        raise ValueError(f"'{name}' is the only feature of project '{project}' and cannot be deleted.")
    if name == active_name:
        raise ValueError(f"'{name}' is the active feature: switch to another feature first.")
    g = await guard(projects, project, busy)
    if not g["ok"]:
        raise ValueError(g["error"])
    await projects.delete(f"feature.{project}.{name}")
    return rec
