#!/bin/zsh
set -eu
dir=${0:A:h:h:h}
cd "$dir"
source "$dir/tools/esp-env.sh"
args=(flash --board "${MAPINBOX_BOARD:-esp32-s3}")
if [[ -n "${1:-}" ]]; then
    args+=(--port "$1")
fi
exec "$dir/.venv/bin/python" "$dir/mapinbox.py" "${args[@]}"
