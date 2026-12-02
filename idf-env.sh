# Source this to build an ESP-IDF project (a project's build command can be:  . /path/to/idf-env.sh && idf.py build).
# Settings come from the environment, then from local.env next to this file (see local.env.example), then from the defaults below.
# If your ESP-IDF tools were installed with an older Python, create a fresh Python env once:
#   IDF_TOOLS_PATH=$IDF_TOOLS_PATH IDF_PYTHON_ENV_PATH=$IDF_PYTHON_ENV_PATH $IDF_SRC/install.sh esp32c6
_idf_here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$_idf_here/localenv.sh"
load_local_env "$_idf_here/local.env"
_idf_home="$(real_home)"
export IDF_SRC="${IDF_SRC:-$_idf_home/esp/esp-idf}"
export IDF_TOOLS_PATH="${IDF_TOOLS_PATH:-$_idf_home/.espressif}"
[ -n "${IDF_PYTHON_ENV_PATH:-}" ] && export IDF_PYTHON_ENV_PATH
if [ ! -f "$IDF_SRC/export.sh" ]; then
  echo "idf-env.sh: ESP-IDF not found at IDF_SRC=$IDF_SRC. Set IDF_SRC in the environment or in $_idf_here/local.env (see local.env.example)." >&2
  unset _idf_here _idf_home
  return 1 2>/dev/null || exit 1
fi
unset _idf_here _idf_home
. "$IDF_SRC/export.sh"
