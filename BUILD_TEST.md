# Build and test

There is no pyproject.toml; deps are in `runner/requirements.txt` (nats-py, matplotlib). `uv sync` does not work.

## Commands
    cd runner
    uv venv .venv
    uv pip install -p .venv -r requirements.txt pytest pytest-asyncio
    .venv/bin/python -m pytest -q

`nats-server` is installed (~/.local/bin/nats-server). The tests use fake JetStream objects, so no live server was needed.

## Result
All 116 tests pass (`python -m unittest discover -s tests -p "test_*.py"` also works) after two small test fixes:
- `test_diagrams`: newer PlantUML (1.2026.6) uses `data-qualified-name` and ids like `Idle-to-Counting` instead of `id="Idle"`/`link_...`/`elem_...`; the test accepts both.
- `test_features.RemoveFeature`: failed when `AGENTBOARD_WORKDIR` is set in the environment; the test now clears it.

## Viewer build
The `board done` gate runs `cd viewer && npm run build`, which needs `cd viewer && npm install` first (otherwise `esbuild: command not found`). It then succeeds.
