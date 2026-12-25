# Contributing to MapinBox

Thanks for considering contributing to **MapinBox**! Whether you are fixing a bug, adding support for a new ESP32 board, improving translations, or refining documentation, pull requests are welcome.

## Development Philosophy

- **Keep it simple and direct**: Solve real hardware/iOS usability problems without unnecessary abstractions or build-step bloat.
- **No regressions**: Never break existing `.mapinboxbackup` compatibility (the `userdata` partition offset `0x820000` in `firmware/partitions.csv` is fixed) or existing HTTP/serial protocols without explicit migration.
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
python3 mapinbox.py preview
# Open http://127.0.0.1:8765/ and verify both EN and 中文 modes
```

## Hardware checks before release

Use a test phone and record the board, firmware commit and iOS version. Report any steps you could not run.

- [ ] On each supported board, export a full backup on the previous release. Keep its matching firmware image. Flash the candidate without erasing the board and check the partition table, custom hotspot, favorites, map settings and phone pairing.
- [ ] Join the board over Wi-Fi. Verify `mapinbox.local` and `192.168.71.1`, map loading over cellular data, and reconnection after an AP rename and a power cycle. Try an incorrect upstream password and confirm the control page remains reachable.
- [ ] On WROVER-E, reconnect the existing Bluetooth PAN peer and test a fresh iOS 27+ pairing. On ESP32-S3, test USB setup. Reboot the board and verify each phone reconnects.
- [ ] On each link, set a test point, confirm it in Apple Maps, restore from Safari, then repeat with the BOOT button. Confirm real location before unplugging.
- [ ] Reinstall the previous image without erasing `userdata`. Verify the original settings, reconnect and repeat the restore check. If recovery is needed, use the matching pre-upgrade backup after confirming the destination board and partition layout.

## Adding Support for a New Board

1. Verify the board has at least **16 MB Flash** and **8 MB PSRAM** (required by the TLS/CoreDevice stack and embedded MapLibre assets).
2. Document the exact GPIO pins (`BOOT` button, RGB status LED, UART TX/RX) and flash mode (`qio` vs `dio`, PSRAM `oct` vs `quad`).
3. Keep board-specific overrides isolated in `firmware/sdkconfig.defaults.<target>` and `tools/build_firmware.py`.

## Pull Request Checklist

- [ ] All unit tests (`node --test`, `unittest`, `cargo test`) pass.
- [ ] New UI strings exist in both `en` and `zh-CN` in `firmware/src/i18n.mjs`.
- [ ] No personal credentials, `.mapinboxbackup` files, pairing records, or API keys are committed.
- [ ] Commits are concise and describe *why* the change was made.
