# Changelog

All notable changes to **MapPin-Box** are documented in this file.

## [0.15.0] - 2026-12-21

### Added
- Bilingual English (`README.md`) and Simplified Chinese (`README.zh-CN.md`) documentation, architecture diagram, comparison matrix, and hardware BOM.
- Unified cross-platform CLI (`mappin.py`) supporting macOS, Linux, and Windows.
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
- Local mDNS hostname `http://mappin.local/`.
- Documented local build cache cleanup workflow.
