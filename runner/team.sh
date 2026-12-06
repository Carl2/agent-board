#!/usr/bin/env bash
# Start, stop or show the agent runners.   team.sh start [agent ...]   team.sh stop   team.sh status
# With no agent names, "start" runs every agent in the active agents config (agents/<name>.json) that is not marked "enabled": false.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
pids="$here/.pids"
mkdir -p "$pids" "$here/logs"
agents() { "$here/.venv/bin/python" -c "
import json
c = json.load(open('$here/agents/$(cat "$here/agents.active" 2>/dev/null || echo default).json'))
print(' '.join(n for n, a in c['agents'].items() if a.get('enabled', True) and a['role'] in ('general', 'developer')))"; }
case "${1:-status}" in
  start)
    shift
    list="${*:-$(agents)}"
    for a in $list; do
      if [ -f "$pids/$a" ] && kill -0 "$(cat "$pids/$a")" 2>/dev/null; then echo "$a already running (pid $(cat "$pids/$a"))"; continue; fi
      setsid nohup "$here/.venv/bin/python" -u "$here/runner.py" "$a" >> "$here/logs/runner-$a.log" 2>&1 < /dev/null &
      echo $! > "$pids/$a"; echo "started $a (pid $!), log logs/runner-$a.log"
    done ;;
  stop)
    for f in "$pids"/*; do [ -e "$f" ] || continue; a="$(basename "$f")"
      if kill -0 "$(cat "$f")" 2>/dev/null; then kill "$(cat "$f")"; echo "stopped $a"; fi; rm -f "$f"; done ;;
  status)
    for f in "$pids"/*; do [ -e "$f" ] || continue; a="$(basename "$f")"
      if kill -0 "$(cat "$f")" 2>/dev/null; then echo "$a running (pid $(cat "$f"))"; else echo "$a not running"; fi; done ;;
  *) echo "usage: team.sh start [agent ...] | stop | status"; exit 1 ;;
esac
