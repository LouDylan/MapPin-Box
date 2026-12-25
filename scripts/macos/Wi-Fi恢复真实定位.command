#!/bin/zsh
set -eu
dir=${0:A:h:h:h}
cd "$dir"
options=()
if [[ -n ${MAPINBOX_WIFI_HOST:-} ]]; then
  options=(--wifi-host "$MAPINBOX_WIFI_HOST")
fi
exec "$dir/.venv/bin/python" "$dir/location.py" clear --transport wifi "${options[@]}"
