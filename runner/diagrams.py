"""PlantUML for the design diagrams: check syntax and diagram type, render to SVG. Runs the local plantuml.jar.

Diagram text comes from LLMs and from the browser, so it is treated as untrusted: PlantUML runs in its SANDBOX security
profile (no !include of local files; this only works as an environment variable, not as a -D property), with a time and
size limit, and the SVG is sanitised again in the page.
"""
import asyncio
import os
import pwd
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def local_env(root=ROOT):
    """KEY=VALUE settings from local.env in the repo root (not tracked by git; see local.env.example)."""
    out = {}
    try:
        lines = (Path(root) / "local.env").read_text().splitlines()
    except OSError:
        return out
    for line in lines:
        key, sep, value = line.partition("=")
        key = key.strip()
        if sep and key and not key.startswith("#"):
            out[key] = value.strip().strip("\"'")
    return out


def real_home():
    """Your home folder from the user database. $HOME can point elsewhere (for example when started from a sandboxed tool)."""
    try:
        return Path(pwd.getpwuid(os.getuid()).pw_dir)
    except KeyError:
        return Path.home()


def resolve_jar(environ=None, root=ROOT):
    """PLANTUML_JAR from the environment, then local.env, then the usual places."""
    env = os.environ if environ is None else environ
    chosen = env.get("PLANTUML_JAR") or local_env(root).get("PLANTUML_JAR")
    if chosen:
        return str(real_home()) + chosen[1:] if chosen.startswith("~") else chosen
    places = [real_home() / ".local/bin/plantuml.jar", Path.home() / ".local/bin/plantuml.jar",
              Path("/usr/share/plantuml/plantuml.jar"), Path("/usr/share/java/plantuml.jar"), Path("/usr/local/share/plantuml.jar")]
    return str(next((p for p in places if p.exists()), places[0]))


JAR = resolve_jar()
TIMEOUT = 20
MAX_SOURCE = 60_000
MAX_SVG = 900_000  # a NATS message may be 1 MB

# what `plantuml -syntax` reports for each kind of diagram
EXPECTED = {
    "state": {"STATE"},
    "component": {"DESCRIPTION"},
    "sequence": {"SEQUENCE"},
    "usecase": {"DESCRIPTION"},
    "activity": {"ACTIVITY", "ACTIVITYDIAGRAM3"},
    "class": {"CLASS"},
    "gantt": {"GANTT"},
}

_gate = None


def _env():
    return {**os.environ, "PLANTUML_SECURITY_PROFILE": "SANDBOX"}


def _run(flags, source):
    cmd = ["java", "-Djava.awt.headless=true", "-jar", JAR, *flags, "-pipe"]
    return subprocess.run(cmd, input=source.encode(), capture_output=True, timeout=TIMEOUT, env=_env())


def _problem(message, line=None):
    return {"ok": False, "error": {"line": line, "message": message}}


def _precheck(source):
    if not os.path.exists(JAR):
        return _problem(f"PlantUML is not installed: {JAR} not found (set PLANTUML_JAR in the environment or in local.env).")
    if len(source) > MAX_SOURCE:
        return _problem(f"The diagram text is too long ({len(source)} characters, the limit is {MAX_SOURCE}).")
    text = source.strip()
    if not text.lower().startswith("@start") or "@end" not in text.lower():
        return _problem("The text must start with @startuml and end with @enduml.", 1)
    return None


def check(source, kind=None):
    """{"ok": True, "type": "STATE", "entities": 3} or {"ok": False, "error": {"line", "message"}}."""
    bad = _precheck(source)
    if bad:
        return bad
    try:
        p = _run(["-syntax"], source)
    except subprocess.TimeoutExpired:
        return _problem(f"PlantUML took longer than {TIMEOUT}s: the diagram is too complex.")
    except FileNotFoundError:
        return _problem("Java is not installed (needed for PlantUML).")
    lines = p.stdout.decode(errors="replace").strip().splitlines()
    if not lines:
        return _problem("PlantUML gave no answer: " + p.stderr.decode(errors="replace")[:200])
    if lines[0].strip() == "ERROR":
        line = int(lines[1]) if len(lines) > 1 and lines[1].strip().isdigit() else None
        if line is not None:
            # PlantUML counts from the line after @startuml; report the line as it appears in the text
            line += next((i + 1 for i, l in enumerate(source.splitlines()) if l.strip().lower().startswith("@start")), 0)
        return _problem(" ".join(x.strip() for x in lines[2:]) or "Syntax error", line)
    dtype = lines[0].split()[0]
    entities = int(next((w.strip("(") for w in lines[0].split() if w.strip("(").isdigit()), 0))
    if kind and kind in EXPECTED and dtype not in EXPECTED[kind]:
        return _problem(f"PlantUML reads this as a {dtype} diagram, but it is declared as a {kind} diagram. Check the syntax for a {kind} diagram.")
    return {"ok": True, "type": dtype, "entities": entities}


def render_svg(source):
    """{"ok": True, "svg": "<svg ...>"} or {"ok": False, "error": {...}}. One JVM on the normal path."""
    bad = _precheck(source)
    if bad:
        return bad
    try:
        p = _run(["-tsvg"], source)
    except subprocess.TimeoutExpired:
        return _problem(f"PlantUML took longer than {TIMEOUT}s: the diagram is too complex.")
    except FileNotFoundError:
        return _problem("Java is not installed (needed for PlantUML).")
    svg = p.stdout.decode(errors="replace")
    if p.returncode != 0 or "<svg" not in svg:
        return check(source)  # the exact line and message
    if len(svg) > MAX_SVG:
        return _problem("The picture is too large to show. Split the diagram into smaller ones.")
    return {"ok": True, "svg": svg}


async def arender(source):
    """Render without blocking the event loop, at most two JVMs at a time."""
    global _gate
    if _gate is None:
        _gate = asyncio.Semaphore(2)
    async with _gate:
        return await asyncio.to_thread(render_svg, source)
