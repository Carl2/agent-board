#!/usr/bin/env bash
# Starts a throwaway NATS server, the diagram render service and a web server, then runs the browser test.
# No LLM is involved.   Usage: viewer/test/run-design-test.sh
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../.." && pwd)"
for asset in app.js app.css tailwind.css; do
  [ -f "$root/viewer/dist/$asset" ] || { echo "viewer build missing; run: cd viewer && npm install && npm run build" >&2; exit 1; }
done
tmp="$(mktemp -d)"
cat > "$tmp/nats.conf" <<EOF
port: 4340
jetstream { store_dir: "$tmp/data" }
websocket { port: 8390, no_tls: true }
EOF
pids=()
cleanup() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null; done; rm -rf "$tmp"; }
trap cleanup EXIT

nats-server -c "$tmp/nats.conf" > "$tmp/nats.log" 2>&1 & pids+=($!)
sleep 1.5
export NATS_URL=nats://127.0.0.1:4340
"$root/runner/.venv/bin/python" "$root/runner/tests/ops_only.py" > "$tmp/ops.log" 2>&1 & pids+=($!)
python3 -m http.server 8091 --bind 127.0.0.1 --directory "$root/viewer" > "$tmp/web.log" 2>&1 & pids+=($!)
for _ in $(seq 1 40); do grep -q "ops ready" "$tmp/ops.log" && break; sleep 0.5; done
grep -q "ops ready" "$tmp/ops.log" || { echo "the render service did not start:"; cat "$tmp/ops.log"; exit 1; }

WS_URL=ws://127.0.0.1:8390 PAGE_URL=http://127.0.0.1:8091/ BOARD="$root/runner/bin/board" node "$here/design.mjs"
