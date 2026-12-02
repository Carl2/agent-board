# Source this file, then call:  load_local_env /path/to/local.env
# Reads KEY=VALUE lines (blank lines and # comments are ignored, quotes are removed, a leading ~ means your real home folder)
# and exports every key that is NOT already set in the environment, so a variable you set yourself always wins.
real_home() {
  local h
  h="$(getent passwd "$(id -u)" 2>/dev/null | cut -d: -f6)"
  printf '%s' "${h:-$HOME}"
}

load_local_env() {
  local file="$1" key value home
  [ -f "$file" ] || return 0
  home="$(real_home)"
  while IFS='=' read -r key value || [ -n "$key" ]; do
    case "$key" in ''|\#*|*[!A-Za-z0-9_]*) continue ;; esac
    value="${value%\"}"; value="${value#\"}"; value="${value%\'}"; value="${value#\'}"
    value="${value/#\~/$home}"
    if [ -z "${!key+x}" ]; then export "$key=$value"; fi
  done < "$file"
}
