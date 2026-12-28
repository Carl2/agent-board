# Build and test

No pyproject.toml; runner deps are in `runner/requirements.txt`. `nats-server` is on PATH but the tests use fake JetStream objects and do not need it.

## Commands
    cd runner && uv venv && uv pip install -r requirements.txt
    .venv/bin/python -m unittest discover -s tests -p 'test_*.py'
    cd ../viewer && npm install && npm run build
    node --test test/*.test.mjs

## Results
- Viewer build: OK. (`npm run build` rewrites `viewer/dist/*`; not committed.)
- Runner tests: 116 run, all pass after two small test fixes:
  - `test_diagrams`: installed PlantUML 1.2026.6 emits `data-qualified-name` and ids like `Idle-to-Counting` instead of `id="Idle"` / `link_*` / `elem_*`; the test now accepts both forms.
  - `test_features.RemoveFeature`: failed when `AGENTBOARD_WORKDIR` is set (as in the agent runner); the test now clears it.
