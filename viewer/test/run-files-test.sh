#!/usr/bin/env bash
# Starts a throwaway NATS server, a fixture git repo (with a General's clone, a feature branch and a bot branch),
# the runner's operations service and a web server, then runs the Files-tab browser test. No LLM involved.
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../.." && pwd)"
for asset in app.js app.css tailwind.css; do
  [ -f "$root/viewer/dist/$asset" ] || { echo "viewer build missing; run: cd viewer && npm install && npm run build" >&2; exit 1; }
done
tmp="$(mktemp -d)"
cat > "$tmp/nats.conf" <<CONF
port: 4341
jetstream { store_dir: "$tmp/data" }
websocket { port: 8391, no_tls: true }
CONF
pids=()
cleanup() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null; done; rm -rf "$tmp"; }
trap cleanup EXIT

g() { git -c user.email=t@t -c user.name=Tester "$@"; }
o="$tmp/origin"; mkdir -p "$o/src"
cat > "$o/src/store.h" <<'SRC'
#pragma once
class Store {
public:
    virtual ~Store() = default;
    virtual bool load(int *code, int max_len, int *out_len) = 0;
    int size() const;
};
SRC
cat > "$o/src/store.cpp" <<'SRC'
#include "store.h"
class NvsStore : public Store {
public:
    bool load(int *code, int max_len, int *out_len) override {
        return true;
    }
};
bool Store::load(int *code, int max_len, int *out_len) { return false; }
void user(Store &s) { int n; s.load(0, 1, &n); }
SRC
printf 'cmake_minimum_required(VERSION 3.16)\nproject(demo)\n' > "$o/CMakeLists.txt"
printf '# Demo\n' > "$o/README.md"
printf 'def go():\n    return 1\n' > "$o/tool.py"
head -c 64 /dev/urandom > "$o/blob.bin"; printf '\0\0\0' >> "$o/blob.bin"
( cd "$o" && g init -q -b main && g add -A && g commit -qm "first commit" )
wd="$tmp/work/t/general"; mkdir -p "$wd"
g clone -q "$o" "$wd/repo"
( cd "$wd/repo" && g checkout -qb feature/x && printf 'void web() {}\n' > src/web.cpp && g add -A && g commit -qm "add web" && g checkout -qb bot/homer/T1 feature/x -q && g checkout -q feature/x )

nats-server -c "$tmp/nats.conf" > "$tmp/nats.log" 2>&1 & pids+=($!)
sleep 1.5
export NATS_URL=nats://127.0.0.1:4341
AGENTBOARD_WORKDIR="$tmp/work" FILES_REPO="$o" FILES_FEATURE="feature/x" "$root/runner/.venv/bin/python" "$root/runner/tests/ops_only.py" > "$tmp/ops.log" 2>&1 & pids+=($!)
python3 -m http.server 8092 --bind 127.0.0.1 --directory "$root/viewer" > "$tmp/web.log" 2>&1 & pids+=($!)
for _ in $(seq 1 40); do grep -q "ops ready" "$tmp/ops.log" && break; sleep 0.5; done
grep -q "ops ready" "$tmp/ops.log" || { echo "the operations service did not start:"; cat "$tmp/ops.log"; exit 1; }

GENERAL_CLONE="$wd/repo" BOARD_WORKDIR="$tmp/work" WS_URL=ws://127.0.0.1:8391 PAGE_URL=http://127.0.0.1:8092/ BOARD="$root/runner/bin/board" ORIGIN_REPO="$o" node "$here/files.mjs"
