#!/bin/zsh
set -eu
dir=${0:A:h:h:h}
exec "$dir/.venv/bin/python" "$dir/restore_device_backup.py" "$@"
