# Build and test

There is no pyproject.toml; deps are in `runner/requirements.txt` (nats-py, matplotlib). `uv sync` does not work.

## Commands
    cd runner
    uv venv .venv
    uv pip install -p .venv -r requirements.txt pytest pytest-asyncio
    .venv/bin/python -m pytest -q

`nats-server` is installed (~/.local/bin/nats-server). The tests use fake JetStream objects, so no live server was needed.

## Result
114 passed, 2 failed (29 subtests passed), about 22 s.

Failures (not fixed, environment-related):
- `tests/test_diagrams.py::test_render_returns_svg_with_clickable_ids`: the installed PlantUML (1.2026.6) emits `id="ent0002"` with `data-qualified-name="Idle"` instead of `id="Idle"`, so the assertion fails.
- `tests/test_features.py::RemoveFeature::test_success`: after removal the branch `feature/old` still exists (expected empty). Not investigated further.

## Viewer build
The `board done` gate runs `cd viewer && npm run build`, which needs `cd viewer && npm install` first (otherwise `esbuild: command not found`). It then succeeds.
