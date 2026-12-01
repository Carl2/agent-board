# Example: source this to build an ESP-IDF project (used by the link-counter project's build command).
# Every path can be overridden from the environment; the defaults are the author's machine.
# If your ESP-IDF tools were installed with an older Python, create a fresh Python env once:
#   IDF_TOOLS_PATH=$IDF_TOOLS_PATH IDF_PYTHON_ENV_PATH=$IDF_PYTHON_ENV_PATH $IDF_SRC/install.sh esp32c6
export IDF_SRC="${IDF_SRC:-/home/calle/git/personal/espressif/esp-idf}"
export IDF_TOOLS_PATH="${IDF_TOOLS_PATH:-/home/calle/.espressif}"
export IDF_PYTHON_ENV_PATH="${IDF_PYTHON_ENV_PATH:-/tmp/opencode/idf-py-env}"
. "$IDF_SRC/export.sh"
