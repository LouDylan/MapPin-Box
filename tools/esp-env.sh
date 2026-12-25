# Shared shell environment for the Xtensa Rust builds.
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
mapinbox_esp_env=${MAPINBOX_ESP_ENV:-$HOME/export-esp.sh}
if [ -r "$mapinbox_esp_env" ]; then
    . "$mapinbox_esp_env"
fi
