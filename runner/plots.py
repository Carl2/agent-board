"""Matplotlib plots for the Plots tab: render a script to SVG and export it into the project repo.

Script convention: a self-contained Python script (data inline or generated in code) that builds a figure with
matplotlib.pyplot. Do not call plt.show(). The runner runs it headless (Agg backend) in an empty temp folder and, when the
script ends, saves the current figure (the last one if several are open) as SVG. Calling plt.savefig() yourself is harmless.

The script comes from LLMs and the browser, so it runs in a subprocess with a time limit, source and output size limits,
and the SVG is sanitised (no script, foreignObject, event handlers or external links) before it is returned.
"""
import asyncio
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

TIMEOUT = 30
MAX_SOURCE = 60_000
MAX_SVG = 900_000  # a NATS message may be 1 MB

_WRAPPER = r"""
import os, runpy, sys
os.environ["MPLBACKEND"] = "Agg"
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
runpy.run_path(sys.argv[1], run_name="__main__")
nums = plt.get_fignums()
if nums:
    plt.figure(nums[-1]).savefig("_plot_out.svg", format="svg")
"""

_gate = None


def _problem(message, **extra):
    return {"ok": False, "error": {"message": message, **extra}}


def sanitise(svg):
    svg = re.sub(r"<script\b.*?</script\s*>", "", svg, flags=re.S | re.I)
    svg = re.sub(r"<script\b[^>]*/>", "", svg, flags=re.I)
    svg = re.sub(r"<foreignObject\b.*?</foreignObject\s*>", "", svg, flags=re.S | re.I)
    svg = re.sub(r"\son\w+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", "", svg, flags=re.I)
    svg = re.sub(r"""\s(xlink:href|href)\s*=\s*("\s*(?!#)[^"]*"|'\s*(?!#)[^']*')""", "", svg, flags=re.I)
    return svg


def render(source):
    """{"ok": True, "svg": ...} or {"ok": False, "error": {"message", ...}}."""
    if not isinstance(source, str) or not source.strip():
        return _problem("The script is empty.")
    if len(source) > MAX_SOURCE:
        return _problem(f"The script is too long ({len(source)} characters, the limit is {MAX_SOURCE}).")
    with tempfile.TemporaryDirectory(prefix="plot_") as tmp:
        tmp = Path(tmp)
        (tmp / "script.py").write_text(source)
        (tmp / "_wrap.py").write_text(_WRAPPER)
        env = {"PATH": os.environ.get("PATH", ""), "HOME": str(tmp), "MPLBACKEND": "Agg", "MPLCONFIGDIR": str(tmp / "mpl")}
        try:
            p = subprocess.run([sys.executable, "_wrap.py", "script.py"], cwd=tmp, env=env, capture_output=True, text=True, timeout=TIMEOUT)
        except subprocess.TimeoutExpired:
            return _problem(f"The script took longer than {TIMEOUT}s and was stopped.", timeout=True)
        if p.returncode != 0:
            err = p.stderr.strip().splitlines()
            line = None
            for l in reversed(err):
                m = re.search(r'File "[^"]*script\.py", line (\d+)', l)
                if m:
                    line = int(m.group(1))
                    break
            return _problem(err[-1] if err else "The script failed.", line=line, traceback=p.stderr[-2000:])
        out = tmp / "_plot_out.svg"
        if not out.exists():
            return _problem("The script made no figure. Build one with matplotlib.pyplot (do not call plt.show()).")
        if out.stat().st_size > MAX_SVG:
            return _problem("The picture is too large to show. Plot fewer points or simplify it.", too_large=True)
        svg = sanitise(out.read_text(errors="replace"))
        return {"ok": True, "svg": svg}


async def arender(source):
    global _gate
    if _gate is None:
        _gate = asyncio.Semaphore(2)
    async with _gate:
        return await asyncio.to_thread(render, source)


def _git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)


def export(repo, feature, req):
    """Write docs/plots/<id>/<id>.py and/or <id>.svg in the clone and commit on the feature branch.
    Returns {"ok": True, "paths": [...]} or {"ok": False, "error": "..."}."""
    pid = str(req.get("id", ""))
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", pid) or ".." in pid:
        return {"ok": False, "error": f"Invalid plot id '{pid}'."}
    choice = req.get("choice")
    if choice not in ("source", "image", "both"):
        return {"ok": False, "error": "choice must be source, image or both."}
    source, svg = req.get("source"), req.get("svg")
    want_src, want_img = choice in ("source", "both"), choice in ("image", "both")
    if want_src and not isinstance(source, str):
        return {"ok": False, "error": "There is no source to save."}
    if want_img and not isinstance(svg, str):
        return {"ok": False, "error": "There is no image to save."}
    if want_src and len(source) > MAX_SOURCE:
        return {"ok": False, "error": "The source is too long."}
    if want_img:
        svg = sanitise(svg)
        if len(svg) > MAX_SVG:
            return {"ok": False, "error": "The image is too large."}
    repo = Path(repo)
    if not (repo / ".git").exists():
        return {"ok": False, "error": "There is no project clone to save into yet."}
    if feature:
        head = _git(repo, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
        if head != feature:
            return {"ok": False, "error": f"The clone is on '{head}', not on the feature branch '{feature}'."}
    rel = Path("docs") / "plots" / pid
    (repo / rel).mkdir(parents=True, exist_ok=True)
    paths = []
    if want_src:
        (repo / rel / f"{pid}.py").write_text(source)
        paths.append(str(rel / f"{pid}.py"))
    if want_img:
        (repo / rel / f"{pid}.svg").write_text(svg)
        paths.append(str(rel / f"{pid}.svg"))
    rev = req.get("rev")
    (repo / rel / "revision.json").write_text(json.dumps({"id": pid, "rev": rev, "saved": choice}, indent=2) + "\n")
    paths.append(str(rel / "revision.json"))
    a = _git(repo, "add", "--", str(rel))
    if a.returncode:
        return {"ok": False, "error": "git add failed: " + a.stderr.strip()}
    if not _git(repo, "status", "--porcelain", "--", str(rel)).stdout.strip():
        return {"ok": True, "paths": paths, "unchanged": True}
    msg = f"Export plot {pid}" + (f" rev {rev}" if rev else "") + f" ({choice})"
    c = _git(repo, "-c", "user.name=agent-board", "-c", "user.email=agent-board@localhost", "commit", "-q", "-m", msg, "--", str(rel))
    if c.returncode:
        return {"ok": False, "error": "git commit failed: " + (c.stderr or c.stdout).strip()}
    return {"ok": True, "paths": paths}
