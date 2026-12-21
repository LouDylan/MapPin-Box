<div align="center">

# MapPin-Box

**A \$6 standalone ESP32 hardware box written in Rust that simulates iPhone GPS over Bluetooth PAN or Wi-Fi — no jailbreak, no tethered computer.**

[![CI](https://github.com/LouDylan/MapPin-Box/actions/workflows/ci.yml/badge.svg)](https://github.com/LouDylan/MapPin-Box/actions/workflows/ci.yml)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0--only-blue.svg)](LICENSE)
[![Built with Rust](https://img.shields.io/badge/Firmware-Rust%20%2B%20ESP--IDF-orange.svg)](firmware/)
[![Web Flasher](https://img.shields.io/badge/Flash-Browser%201--Click-brightgreen.svg)](https://loudylan.github.io/MapPin-Box/)
[![Live Demo](https://img.shields.io/badge/UI-Try%20Live%20Demo-blueviolet.svg)](https://loudylan.github.io/MapPin-Box/demo/)

**English** | [简体中文](README.zh-CN.md)

<br />

<img src="docs/mappin-box-preview.jpg" alt="MapPin-Box web interface showing interactive map search and location control" width="840" />

</div>

---

## Why MapPin-Box?

Most iOS GPS simulation tools force you into one of three bad compromises: paying a monthly subscription for closed-source desktop apps, keeping a laptop tethered over USB, or jailbreaking your phone.

**MapPin-Box** runs Apple's modern CoreDevice / Remote Service Discovery (`RSD`) / `LocationSimulation` protocol directly inside a pocket-sized ESP32 microcontroller in Rust. Power it from any USB-C cable or power bank, open **[mappin.local](http://mappin.local/)** in iPhone Safari, pick any point on the map, and teleport.

| Feature | **MapPin-Box** | Paid Desktop Apps | Mac / PC CLI (`pymobiledevice3`) | Jailbreak Tweaks |
| --- | :---: | :---: | :---: | :---: |
| **No Jailbreak Required** | ✅ | ✅ | ✅ | ❌ |
| **Standalone (No Computer Running)** | ✅ | ❌ | ❌ | ✅ |
| **Works Over Bluetooth PAN** *(WROVER-E)* | ✅ | ❌ | ❌ | N/A |
| **Wireless iOS 27+ Developer Pairing** | ✅ | ❌ | ❌ | N/A |
| **Hardware Cost** | **~\$6–\$8** | \$10–\$30 / mo | Laptop | Old iOS device |
| **100% Open Source & Local Privacy** | ✅ GPL-3.0 | ❌ Closed | ✅ | Mixed |

---

## Key Features

- **Dual Connectivity**:
  - **Waveshare ESP32-WROVER-E (Recommended)**: Connects over **Classic Bluetooth PAN** so your iPhone keeps full cellular data while using the box — plus **on-device wireless Developer Pairing on iOS 27+**. Wi-Fi hotspot stays available as fallback.
  - **ESP32-S3 N16R8**: Dedicated local **Wi-Fi hotspot** (`MapPin-XXXX`) with optional upstream Wi-Fi forwarding (NAPT) for live map search.
- **Zero-App Safari Control (`http://mappin.local/`)**: Search addresses/POIs, drop pins on an interactive vector map, manage up to 20 favorites, replay recent locations, and switch between **English & Chinese** UI.
- **Multi-Provider Maps with Accurate Coordinate Math**: OpenStreetMap (MapLibre GL, zero API key needed) and Google Maps worldwide; AMap (with exact GCJ-02 ↔ WGS84 conversion) and Tianditu for Mainland China.
- **Physical `BOOT` Button & RGB LED**:
  - **Short press `BOOT`**: Immediately restore real GPS location.
  - **Long press `BOOT` (3s)**: Replay the last successful location (or start Bluetooth scan when unpaired).
  - **RGB Status LED**: Clear visual cues for idle, connected, simulating, pairing, backup confirmation, and errors.
- **Local-First Security**: All pairing keys and map credentials remain strictly on your device's NVS partition. Full encrypted-free backups (`.mappinbackup`) require a physical `BOOT` button hold to authorize export, and sensitive HTTP endpoints enforce `Host` / `Origin` + local interface checks.

---

## Hardware Requirements (BOM)

Any supported board needs **16 MB Flash** and **8 MB PSRAM**:

| Board | Connection Mode | Wireless iOS 27+ Pairing | Approx. Price | Target ID |
| --- | --- | :---: | :---: | --- |
| **Waveshare ESP32-WROVER-E (16MB/8MB)** *(Recommended)* | **Bluetooth PAN** (primary) + Wi-Fi fallback | ✅ Yes | ~\$8 | `wrover-e` |
| **ESP32-S3 N16R8 DevKit** | **Wi-Fi Hotspot** (with optional upstream NAPT) | Mac/PC USB setup | ~\$5–\$6 | `esp32-s3` |

> Need to try the interface before ordering hardware? Open the **[Live Interactive Demo](https://loudylan.github.io/MapPin-Box/demo/)** right in your browser.

---

## How It Works

```mermaid
flowchart LR
    Safari["iPhone Safari\nhttp://mappin.local/"] <-->|"Bluetooth PAN or Wi-Fi AP\n(mDNS + HTTP API)"| Box["ESP32 / ESP32-S3\nMapPin-Box Rust Firmware"]
    Box <-->|"CoreDevice RSD Tunnel\n+ DVT LocationSimulation"| iOS["iPhone iOS\n(Developer Mode)"]
    Btn["BOOT Button & RGB LED"] --> Box
    PC["One-time USB Setup\n(Only if iOS < 27 or ESP32-S3)"] -.->|"USB Serial Provisioning"| Box
```

---

## 60-Second Quick Start

### Option A: Browser 1-Click Web Flasher (Recommended)

No compiler, no Rust toolchain, no terminal required.

1. Plug your **Waveshare ESP32-WROVER-E** or **ESP32-S3 N16R8** into your computer via USB-C.
2. Open the **[MapPin-Box Web Flasher](https://loudylan.github.io/MapPin-Box/)** in **Chrome** or **Edge**.
3. Select your board model and click **Install**.
4. **Pair your iPhone**:
   - **WROVER-E + iOS 27+ (No computer needed after flashing)**:
     1. Enable iPhone **Cellular Data**, **Bluetooth**, and **Personal Hotspot → Allow Others to Join**.
     2. Stay on **Settings → Bluetooth**, hold the box's **`BOOT`** button for 3 seconds, and tap **Pair** when prompted.
     3. Open **[http://mappin.local/](http://mappin.local/)** in Safari → **Settings → Help → Pair New iPhone → Start Developer Pairing**, then confirm the 6-digit code under **Settings → Privacy & Security → Developer Mode**.
   - **ESP32-S3 or iOS 17.4–26**:
     Connect both your unlocked iPhone and the box via USB, install Python dependencies, and run the cross-platform setup helper once:
     ```sh
     python3 -m venv .venv
     .venv/bin/python -m pip install -r requirements.txt
     .venv/bin/python mappin.py setup
     ```
5. Open **[http://mappin.local/](http://mappin.local/)** in iPhone Safari (Wi-Fi fallback: `http://192.168.71.1/`), search any place, and tap **Set Location**.
6. Tap **Restore Real Location** (or short-press **`BOOT`**) before unplugging the box.

> **Note**: After an iPhone reboot or iOS update, if Developer Disk Image / location services need to be re-mounted, run `.venv/bin/python mappin.py prepare` once via USB.

---

### Option B: Build from Source

Requires **Python 3.11+**, **[Rustup](https://rustup.rs/)**, and standard C build tools (Xcode CLT on macOS / `build-essential` on Linux).

```sh
git clone https://github.com/LouDylan/MapPin-Box.git
cd MapPin-Box

python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt

cargo install --locked espup
espup install
cargo install --locked ldproxy
cargo install --locked espflash --version 4.7.0
```

Source `~/export-esp.sh` (or set `MAPPIN_ESP_ENV` to your espup script — see [Espressif Rust Toolchain docs](https://docs.espressif.com/projects/rust/book/getting-started/toolchain.html)), then build and flash:

```sh
# Waveshare ESP32-WROVER-E (Bluetooth PAN + Wi-Fi)
.venv/bin/python mappin.py build --board wrover-e
.venv/bin/python mappin.py flash --board wrover-e

# ESP32-S3 N16R8 (Wi-Fi)
.venv/bin/python mappin.py build --board esp32-s3
.venv/bin/python mappin.py flash --board esp32-s3
```

<details>
<summary><b>Optional: Cross-Platform CLI Commands & macOS Shortcuts</b></summary>

| Command | Purpose |
| --- | --- |
| `.venv/bin/python mappin.py setup` | Pair & provision a new iPhone over USB (macOS / Linux / Windows) |
| `.venv/bin/python mappin.py prepare` | Re-mount iPhone developer services after reboot / iOS update |
| `.venv/bin/python mappin.py provision` | Import existing local pairing record into the board |
| `.venv/bin/python mappin.py amap --save` | Save personal AMap Key + Security Code for auto-provisioning on flash |
| `.venv/bin/python mappin.py restore-backup <file>` | Restore a `.mappinbackup` device backup over USB |
| `.venv/bin/python mappin.py preview` | Start local browser UI preview at `http://127.0.0.1:8765/` |
| `.venv/bin/python mappin.py monitor` | Attach serial console logger (`board-runtime.log`) |

macOS users who prefer double-clicking `.command` files can find them under [`scripts/macos/`](scripts/macos/).

</details>

---

## Development & Testing

Preview the web UI locally with simulated device state (live map tiles & search):

```sh
.venv/bin/python mappin.py preview
# Open http://127.0.0.1:8765/
```

Run the full automated test suite (JS + Python + Rust model):

```sh
node --test tests/*.test.mjs
.venv/bin/python -m unittest discover -s tests
cargo +stable test --locked --manifest-path firmware/model/Cargo.toml
```

<details>
<summary><b>Cleaning Local Build Caches</b></summary>

ESP-IDF and Rust target directories can grow to several GiB. Preview cleanable caches first:

```sh
git clean -ndX -- firmware/target 'firmware/target-*' \
  tools/bluetooth-pan-probe/build tools/bluetooth-pan-probe/location/target \
  tools/usb-ncm-probe/build tools/usb-ncm-probe/location/target
```

Replace `-ndX` with `-fdX` to execute cleanup (`build-output/` and `.private/` are preserved).

</details>

---

## Project Structure

| Path | Description |
| --- | --- |
| [`firmware/`](firmware/) | Rust + ESP-IDF firmware for ESP32-S3 and ESP32-WROVER-E, embedded web UI, and pure Rust state model (`firmware/model/`) |
| [`mappin.py`](mappin.py) | Unified cross-platform CLI for setup, building, flashing, backup restore, and preview |
| [`site/`](site/) | GitHub Pages 1-Click Web Flasher (`esp-web-tools`) and zero-hardware interactive browser demo |
| [`scripts/macos/`](scripts/macos/) | Optional macOS `.command` double-click wrappers |
| [`tools/bluetooth-pan-probe/`](tools/bluetooth-pan-probe/) | Classic Bluetooth PAN, wireless pairing & location prototype experiments |
| [`tools/usb-ncm-probe/`](tools/usb-ncm-probe/) | Experimental USB-C NCM wired network & location prototype |
| [`vendor/enigma/`](vendor/enigma/UPSTREAM.md) | Pinned upstream Enigma embedded protocol & storage crates with license |

---

## Roadmap

- [x] Standalone ESP32-S3 Wi-Fi & Waveshare WROVER-E Bluetooth PAN firmware
- [x] On-device wireless Developer Pairing for iOS 27+
- [x] Cross-platform CLI (`mappin.py`), multi-bridge USB auto-detection, CI, and 1-Click Web Flasher
- [x] Bilingual Web UI (`English` / `简体中文`)
- [ ] GPX route playback & virtual joystick walking mode
- [ ] Official 3D-printable pocket enclosure (`.stl` / `.step`)
- [ ] Additional 16 MB / 8 MB ESP32-S3 board profiles

---

## Responsible Use & Legal Notice

MapPin-Box is built for **iOS application development, QA geofencing testing, navigation testing, and privacy research** on devices you own. It relies strictly on Apple's official Developer Mode and explicit user approval on the iPhone — no security checks or Apple approvals are bypassed. You are solely responsible for complying with applicable laws and terms of service.

## License & Acknowledgments

Licensed under **[GPL-3.0-only](LICENSE)**.
- Built on top of [`idevice`](https://github.com/jkcoxson/idevice), [`esp-idf-svc`](https://github.com/esp-rs/esp-idf-svc), [`pymobiledevice3`](https://github.com/doronz88/pymobiledevice3), and [`MapLibre GL JS`](https://maplibre.org/).
- Incorporates pinned embedded protocol and storage modules from [Enigma](vendor/enigma/UPSTREAM.md).
- Third-party web component licenses are listed in [`firmware/licenses/`](firmware/licenses/).
