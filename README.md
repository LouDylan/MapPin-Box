# MapinBox

Simulate your iPhone’s GPS location in Safari with an ESP32-S3. No jailbreak required. Once paired, the board only needs power.

**[Live demo](https://loudylan.github.io/MapinBox/demo/?lang=en) · [Web flasher](https://loudylan.github.io/MapinBox/#flasher) · [User guide](docs/guide.md) · [简体中文](README.zh-CN.md)**

<a href="https://loudylan.github.io/MapinBox/demo/?lang=en">
  <picture>
    <source media="(max-width: 600px)" srcset="site/iphone-en.jpg">
    <img src="site/iphone-pair-en.jpg" alt="MapinBox on iPhone showing the simulated location at Big Ben and the Restore Real GPS button">
  </picture>
</a>

Try the demo without a board. Your iPhone’s location stays unchanged.

## Supported hardware

| Board | Approx. board price | iPhone pairing | Daily connection |
| --- | --- | --- | --- |
| **ESP32-S3 N16R8** (recommended) | US$5–6 | USB on iOS 17.4+ | Wi-Fi |
| **Waveshare ESP32-WROVER-E** | US$8 | USB on iOS 17.4+ or wireless on iOS 27+ | Bluetooth PAN or Wi-Fi |

Both boards need 16 MB flash and 8 MB PSRAM. [See tested iPhone models and iOS versions](docs/compatibility.md)

## Quick start

Open the [web flasher](https://loudylan.github.io/MapinBox/#flasher) in desktop Chrome or Edge. Plug in the ESP32-S3, select your board and install the firmware. Click **Pair iPhone**, download and open the assistant, then connect your iPhone with a second USB data cable. Follow the prompts to trust the computer, enable Developer Mode and finish pairing.

Unplug your iPhone and keep the board powered. Join **MapinBox-XXXX** (default password **88888888**). Open [mapinbox.local](http://mapinbox.local/) in Safari, choose a place and tap **Set Location**. When done, tap **Restore Real GPS** and confirm in Apple Maps before disconnecting power.
