# Contributing to MapPin-Box

Thanks for considering contributing to **MapPin-Box**! Whether you are fixing a bug, adding support for a new ESP32 board, improving translations, or refining documentation, pull requests are welcome.

## Development Philosophy

- **Keep it simple and direct**: Solve real hardware/iOS usability problems without unnecessary abstractions or build-step bloat.
- **No regressions**: Never break existing `.mappinbackup` compatibility (the `userdata` partition offset `0x820000` in `firmware/partitions.csv` is fixed) or existing HTTP/serial protocols without explicit migration.
- **Zero-bundler Web UI**: Frontend files in `firmware/src/` are plain HTML, CSS, and native ES modules (`.mjs`) embedded directly into flash. Keep assets small and dependency-free.

## Running Tests Locally

Before opening a pull request, make sure all three test suites pass from the repository root:

```sh
node --test tests/*.test.mjs
python3 -m unittest discover -s tests
cargo +stable test --locked --manifest-path firmware/model/Cargo.toml
```

If you modified frontend UI files, also inspect the live preview locally:

```sh
python3 mappin.py preview
# Open http://127.0.0.1:8765/ and verify both EN and 中文 modes
```

## Adding Support for a New Board

1. Verify the board has at least **16 MB Flash** and **8 MB PSRAM** (required by the TLS/CoreDevice stack and embedded MapLibre assets).
2. Document the exact GPIO pins (`BOOT` button, RGB status LED, UART TX/RX) and flash mode (`qio` vs `dio`, PSRAM `oct` vs `quad`).
3. Keep board-specific overrides isolated in `firmware/sdkconfig.defaults.<target>` and `tools/build_firmware.py`.

## Pull Request Checklist

- [ ] All unit tests (`node --test`, `unittest`, `cargo test`) pass.
- [ ] New UI strings exist in both `en` and `zh-CN` in `firmware/src/i18n.mjs`.
- [ ] No personal credentials, `.mappinbackup` files, pairing records, or API keys are committed.
- [ ] Commits are concise and describe *why* the change was made.
