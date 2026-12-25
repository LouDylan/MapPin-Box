# Changelog

All notable changes to **MapinBox** are documented in this file.

## [0.16.0] - 2026-12-25

- After flashing, choose **Pair iPhone** in the [web installer](https://loudylan.github.io/MapinBox/#pairing). The Mac and Windows assistant detects your board and iPhone, guides you through Developer Mode and saves the pairing locally. It can also restore iPhone developer services after a restart.
- Older boards need [one USB upgrade](docs/ota.md) to the new dual-slot layout. Restore real GPS, make a full backup and leave **Erase device** unchecked. For later releases, open **Settings → System → Firmware update** on iPhone. The board checks the signature and image before switching slots.
- Fixed a Wi-Fi issue that could keep iPhones from loading online maps on ESP32-S3. Shared AMap can retry through a second official endpoint if the first is unreachable. Personal keys still connect directly to AMap.
- Use **MapinBox** across firmware, the browser installer, the demo and the command line. Run `mapinbox.py` and use `MAPINBOX_BOARD`, `MAPINBOX_ESP_ENV` or `MAPINBOX_WIFI_HOST` in local scripts.
- Open [http://mapinbox.local/](http://mapinbox.local/) after upgrading. Join `MapinBox-XXXX` if you used the default hotspot. Custom hotspot names and passwords are preserved when the user data partition is retained.
- Back up the board before flashing. The `userdata` partition remains at `0x820000`. The restore tool reads earlier backup formats. New exports use `.mapinboxbackup`.
- Replaced the embedded protocol and storage dependency with project-owned code. The [MIT license](LICENSE) applies to MapinBox code in this release. Earlier releases and third-party components keep their original terms.
- The optional [AMap Worker](worker/README.md) lets new boards load maps and search for places without entering a key. Enabled builds skip automatic USB key imports.
- **Pick offline** lets you preview favorites, recent places and named examples without loading a map. Your location changes only after you confirm. The standalone `location.py set` tool now requires a named example.
- The browser installer only offers boards with a matching release manifest and image. The demo also works without firmware downloads.

## [0.15.0] - 2026-12-21

### Added
- Bilingual English (`README.md`) and Simplified Chinese (`README.zh-CN.md`) documentation, architecture diagram, comparison matrix, and hardware BOM.
- Unified cross-platform CLI (`mapinbox.py`) supporting macOS, Linux, and Windows.
- Multi-bridge USB serial auto-detection (`usb_provision.py`) supporting CH340/CH9102, CP210x, FTDI, and Espressif native USB-Serial/JTAG across macOS, Linux, and Windows.
- Automated GitHub Actions CI running JS, Python, and Rust unit tests.
- Release firmware packager (`tools/package_release.py`) generating merged `.bin` images, SHA256 checksums, and ESP Web Tools manifests.
- GitHub Pages 1-Click Web Flasher and zero-hardware interactive browser demo (`site/`).
- Built-in English & Simplified Chinese (`EN` / `中文`) language toggle in the embedded Web UI (`firmware/src/i18n.mjs`).

### Changed
- Added `.gitattributes` to mark vendored MapLibre bundles and upstream crates so GitHub displays accurate repository language breakdown.
- Decoupled `restore_device_backup.py` from requiring a local firmware build before verifying the board partition table.
- Organized macOS `.command` wrappers under `scripts/macos/` and removed hardcoded demo coordinate shortcuts.

## [0.14.5]

### Added
- Waveshare ESP32-WROVER-E Classic Bluetooth PAN support alongside Wi-Fi fallback.
- On-device wireless Developer Pairing flow for iOS 27+.
- Local mDNS hostname `http://mapinbox.local/`.
- Documented local build cache cleanup workflow.
