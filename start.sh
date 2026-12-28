#!/usr/bin/env bash
# One command for everything:   ./start.sh [start|stop|restart|status]
# Starts NATS, the viewer's web server and the agent runners, detached from your terminal
# (closing the terminal or the editor does not stop them). Logs and pids are in .run/.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/localenv.sh"
# Migrate the old settings once without replacing an existing default locale.
locales="$here/runner/locales"
if [ -f "$here/local.env" ] && [ ! -e "$locales/default.env" ]; then
  mkdir -p "$locales"
  cp -n "$here/local.env" "$locales/default.env"
fi
locale_name="$(cat "$here/runner/locale.active" 2>/dev/null)"
locale_name="${locale_name:-default}"
# Do not allow an active name to escape the locales directory.
case "$locale_name" in
  *[!A-Za-z0-9_-]*) echo "Invalid locale name; using default" >&2; locale_name=default ;;
esac
load_local_env "$locales/$locale_name.env"
if [ -z "${AGENTBOARD_WORKDIR+x}" ] && [ -n "${WORKDIR+x}" ]; then
  export AGENTBOARD_WORKDIR="$WORKDIR"
fi
run="$here/.run"
nats_store="$(real_home)/.local/share/agent-board/nats"
mkdir -p "$run" "$nats_store"

nats_bin="$(command -v nats-server || echo "$(real_home)/.local/bin/nats-server")"
port_open() { (timeout 1 bash -c "echo > /dev/tcp/127.0.0.1/$1") 2>/dev/null; }
alive() { [ -f "$run/$1.pid" ] && kill -0 "$(cat "$run/$1.pid")" 2>/dev/null; }

wait_port() {
  for _ in $(seq 1 30); do port_open "$1" && return 0; sleep 0.3; done
  echo "  $2 did not come up on port $1; see $run/$3.log" >&2
  return 1
}

start() {
  for asset in app.js app.css tailwind.css; do
    if [ ! -f "$here/viewer/dist/$asset" ]; then
      echo "viewer build missing; run: cd viewer && npm install && npm run build" >&2
      return 1
    fi
  done
  if port_open 4222; then
    echo "NATS: already running"
  else
    [ -x "$nats_bin" ] || { echo "nats-server not found: install it or put it on PATH" >&2; exit 1; }
    cd "$here"
    setsid nohup "$nats_bin" -c nats.conf -sd "$nats_store" -l "$run/nats-server.log" > /dev/null 2>&1 < /dev/null &
    echo $! > "$run/nats.pid"
    wait_port 4222 NATS nats-server && echo "NATS: started (pid $(cat "$run/nats.pid"))"
  fi

  if port_open 8090; then
    echo "viewer: already running"
  else
    setsid nohup python3 -m http.server 8090 --bind 127.0.0.1 --directory "$here/viewer" > "$run/viewer.log" 2>&1 < /dev/null &
    echo $! > "$run/viewer.pid"
    wait_port 8090 "viewer web server" viewer && echo "viewer: started (pid $(cat "$run/viewer.pid"))"
  fi

  if [ ! -x "$here/runner/.venv/bin/python" ]; then
    echo "creating the runner's Python environment..."
    python3 -m venv "$here/runner/.venv" && "$here/runner/.venv/bin/pip" install -q -r "$here/runner/requirements.txt"
  fi
  "$here/runner/.venv/bin/python" "$here/runner/runner.py" --register > /dev/null
  "$here/runner/team.sh" start
  echo
  echo "Open http://127.0.0.1:8090/"
}

stop() {
  "$here/runner/team.sh" stop
  for n in viewer nats; do
    if alive "$n"; then kill "$(cat "$run/$n.pid")" && echo "stopped $n"; fi
    rm -f "$run/$n.pid"
  done
}

status() {
  for p in "4222 NATS" "8081 NATS-websocket" "8090 viewer"; do set -- $p; port_open "$1" && echo "$2: up (port $1)" || echo "$2: DOWN (port $1)"; done
  "$here/runner/team.sh" status
}

case "${1:-status}" in
  start) start ;;
  stop) stop ;;
  restart) stop; sleep 1; start ;;
  status) status ;;
  *) echo "usage: start.sh [start|stop|restart|status]"; exit 1 ;;
esac
