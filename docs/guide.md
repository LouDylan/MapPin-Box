# MapinBox guide

[Project home](../README.md) · [Hardware test results](compatibility.md) · [简体中文](guide.zh-CN.md)

## Installation and updates

For first use, have a computer with internet access and two USB data cables ready. On your phone, tap **Copy setup link** in the web flasher and open it on the computer.

Older firmware needs one USB upgrade from a computer. After that, open **Settings → System → Firmware update** and tap **Check for updates**. Restore real GPS and back up before downloading. When a signed release is available, tap **Download to phone**, stay on the page and choose **Install and restart** when ready. Keep the board powered. Reconnect and check the running version. Updates preserve pairing, network settings and saved places.

[Firmware update and recovery details](ota.md)

### Flash from a computer

1. If you're upgrading, [save a full backup](#back-up-and-restore) first. Keep the old firmware image too.
2. Connect the board to your computer with a USB **data** cable. Open the [web flasher](https://loudylan.github.io/MapinBox/#flasher) in desktop **Chrome or Edge**.
3. Select the exact board, click **Install MapinBox Firmware**, then choose the serial port.
4. **When upgrading, leave “Erase device” unchecked and click “Next”.** Erasing the chip deletes your settings and Bluetooth pairing. Keep the board powered after it restarts.

If the installer has no image for your board, check [Releases](https://github.com/LouDylan/MapinBox/releases) or [build from source](#build-from-source). Each board uses its own image.

## Pair iPhone

1. Close the installation dialog after **Installation complete!**. Already flashed? Go straight to [Pair iPhone](https://loudylan.github.io/MapinBox/#pairing).
2. Choose your platform, download the assistant, unzip it and open **MapinBox Pairing**. Check **Apple menu → About This Mac** for the chip. Windows needs the USB driver from Apple Devices. Extract the whole ZIP before opening the app.
3. Connect only the board and your unlocked iPhone over USB. Click **Check board** and verify the model, firmware and pairing status. Update the firmware first if the board cannot be identified.
4. Choose **Continue with this board**. On iPhone, trust the computer and open **Settings → Privacy & Security → Developer Mode**. If missing, choose **Show missing switch on iPhone** in the assistant. Enable it on the phone, restart when prompted, unlock and confirm. Choose **Check again**.
5. The first run may download a developer image. If switching phones, restore real GPS on the old phone. Authorize the write and wait for **iPhone paired**.

The assistant runs in a local browser session. It keeps trust and pairing records on your computer and does not send them to the web flasher or map services. Use a computer you own. Reopen the app for a new session. The Windows package is unsigned and the Mac app is not notarized. If blocked, check the [release information](https://github.com/LouDylan/MapinBox/releases) and leave system protections enabled.

After setup, unplug the phone and keep the board powered. Join **`MapinBox-XXXX`** in Wi-Fi settings with the initial password **`88888888`**. Use your saved name and password if you customized them. Change the default password under **Settings → Wi-Fi**.

<details>
<summary>Optional wireless pairing for WROVER-E on iOS 27 or later</summary>

Bluetooth connects the two devices. Developer pairing then lets the board use the iPhone’s location simulation service.

1. Enable **Settings → Privacy & Security → Developer Mode** on the iPhone. Complete any restart and confirmation prompts. Turn on cellular data, Bluetooth and **Personal Hotspot → Allow Others to Join**.
2. Stay on **Settings → Bluetooth**. While the board has no connected phone or hotspot client, hold **BOOT** for about **3 seconds**. Accept the pairing request on the iPhone.
3. Open [http://mapinbox.local/](http://mapinbox.local/) in Safari **over Bluetooth**. Go to **Settings → Help → 接入新 iPhone** and tap **开始开发者配对** (Start Developer Pairing). Some setup controls are in Chinese.
4. On the iPhone’s **Developer Mode** screen, select the device name shown in Safari and tap **Pair**. Return to Safari for the six-digit code, then enter it in the iPhone pairing dialog. Wait for **配对已完成**.

If you see **打开蓝牙页面** (Open Bluetooth Page), use that link to switch from Wi-Fi. The developer pairing button only appears on the Bluetooth connection.

</details>

## Set and restore location

1. Keep your phone unlocked. Open [http://mapinbox.local/](http://mapinbox.local/) in Safari. Over the board’s Wi-Fi, you can also use [http://192.168.71.1/](http://192.168.71.1/).
2. Search by name, tap the map or choose a place from **Favorites** or **Recent**. The hollow pin marks your preview. Check the name and address, then tap **Set Location**. Without internet, tap **Pick offline**.
3. Wait for the filled pin, **Location set** and the place name. Check the blue dot in **Apple Maps**, then test your app.
4. Tap **Restore Real GPS** or briefly press **BOOT**. Wait for **Restored** and confirm your real position in Apple Maps **before disconnecting power**. Resetting the board does not send a restore command.

**No internet?** Stay connected to MapinBox and tap **Pick offline**. Preview a favorite, recent place or example by name. Tap **Set Location** to apply it. Previewing leaves your location and favorites unchanged. When online, search by name or tap the map and choose **Save** for next time. Google places require internet. **Back to map** reopens your selected map.

Save up to **20 favorites** and revisit **6 recent places**. While connected, hold **BOOT** for **3 seconds** to replay the last successful location. For Google places, the board can reuse a point for 10 minutes. After that or after a restart, select the place online again.

**Using AMap in mainland China?** If **Settings → Maps** shows **系统高德**, you can start without a key. Initialization and searches go through a [Cloudflare Worker](../worker/README.md). A saved personal key takes priority and bypasses the Worker. To remove it, choose **改用系统高德** and confirm. If AMap is unavailable but you have internet, **Global → OpenStreetMap** works without a key.

## Common questions

| What happened? | What to try |
| --- | --- |
| Safari can’t find the board | Check the Bluetooth or hotspot connection and type the full `http://` URL. On Wi-Fi, try the numeric address above. |
| Wi-Fi says “No Internet” | The board’s hotspot handles local control. Keep cellular data on for maps and search. An optional 2.4 GHz upstream network connects the board itself. |
| The map asks for a key | Under **Settings → Maps**, choose OpenStreetMap or configure Google Maps for Global. On builds without shared AMap, configure a personal AMap JS API key and security code or choose Tianditu. |
| Location commands fail after an iPhone restart or update | Connect just your unlocked phone by USB and choose **Only repair iPhone services** in the assistant. This preserves the board’s pairing. |
| No serial port appears | Close the installer and serial monitors. Check the data cable and UART port. Leave just one board connected. |
| What do the lights mean? | Blue indicates connection status, purple indicates a command in progress, solid green means simulation is active and two white flashes indicate a restore. Check **Settings → Help** for the full list. |

## Back up and restore

For favorites alone, use the JSON export in **Settings → Maps**. For a full backup, open **Settings → Help → 完整备份**, tap **导出完整备份**, hold **BOOT** for at least **6 seconds** within the **45-second** window, then tap **保存备份文件**.

The `.mapinboxbackup` file covers the `userdata` partition. It contains **unencrypted** developer pairing records, Wi-Fi credentials, map keys and places. Keep it private. System Bluetooth bonds live in a separate partition and are excluded.

Use the web flasher or `mapinbox.py flash --image` to update or roll back. With **Erase device** unchecked, both methods skip the board’s data partitions. Writing a merged image directly at address zero with another tool can erase Bluetooth bonds and, with older full-size images, the entire user configuration.

To replace the target board’s user data, prepare the [command-line tools](#command-line), connect the board by USB and run the command below with your file path. Check the serial port before confirming. The restore tool also accepts earlier backup formats.

```sh
.venv/bin/python mapinbox.py restore-backup /path/to/board.mapinboxbackup
```

## Command line

Use these tools for development, backup recovery or optional pairing from source. Use Python 3.11 or later. If you already have the source, start at the third line in the project root. Run the final setup command only for command-line pairing.

```sh
git clone https://github.com/LouDylan/MapinBox.git
cd MapinBox
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python mapinbox.py setup
```

On Windows use `py -3` for `python3` and `.venv\Scripts\python.exe` for `.venv/bin/python`. On macOS, after installing the dependencies, you can also double-click [接入新iPhone.command](../scripts/macos/接入新iPhone.command).

Trust the computer when prompted, enable Developer Mode and confirm the selected phone. At the final prompt, **Enter** replaces the pairing on the board. Type `q` to cancel. If you're switching phones, restore the previous phone’s real location first.

## Build from source

On macOS or Linux, install [rustup](https://rustup.rs/) and C build tools (Xcode Command Line Tools or `build-essential`). Use the [command-line environment](#command-line). The S3 build uses ESP-IDF v5.5.3. The WROVER-E build pins an ESP-IDF revision with Classic Bluetooth PAN.

```sh
cargo install --locked espup
espup install
cargo install --locked ldproxy
cargo install --locked espflash --version 4.7.0
source tools/esp-env.sh
```

The script loads `~/export-esp.sh`. Set `MAPINBOX_ESP_ENV` for a different path. Run only the pair of commands for your board.

```sh
# ESP32-S3
.venv/bin/python mapinbox.py build --board esp32-s3
.venv/bin/python mapinbox.py flash --board esp32-s3

# WROVER-E
.venv/bin/python mapinbox.py build --board wrover-e
.venv/bin/python mapinbox.py flash --board wrover-e
```

<details>
<summary>More commands and macOS shortcuts</summary>

Run `.venv/bin/python mapinbox.py` followed by a command below. The [macOS shortcuts](../scripts/macos/) use the same project environment.

| Command | Purpose |
| --- | --- |
| `setup --check` | Check USB device detection without opening the board’s serial port |
| `provision` | Import an existing local iPhone pairing |
| `amap --save` | Save a personal profile for standalone builds. Shared AMap builds skip USB import automatically. Use `flash --skip-amap` to skip it on any build |
| `flash --board esp32-s3 --image <file>` | Flash a matching merged release image with esptool |
| `monitor` | Record the serial console to `board-runtime.log` |
| `package` | Create merged images, manifests and SHA-256 checksums |

</details>

## Contribute

The [firmware](../firmware/) serves the Safari UI and opens a CoreDevice tunnel to the iPhone. Remote Service Discovery (RSD) locates the developer service used by DVT LocationSimulation. The [Rust model](../firmware/model/) runs on a desktop. The [web installer and demo](../site/) share the board’s UI files. Experimental [Bluetooth PAN](../tools/bluetooth-pan-probe/) and [USB NCM](../tools/usb-ncm-probe/) builds live separately.

```sh
.venv/bin/python mapinbox.py preview
# Open http://127.0.0.1:8765/ and stop the preview with Ctrl+C before testing.
node --test tests/*.test.mjs
.venv/bin/python -m unittest discover -s tests
cargo +stable test --locked --manifest-path firmware/model/Cargo.toml
```

See the [hardware checklist](../CONTRIBUTING.md#hardware-checks-before-release) and [security reporting guide](../SECURITY.md). For a bug report, include your board, iOS version and reproducible steps. Remove private information from logs. Ideas for future work include GPX route playback, a virtual joystick, a printable case and additional board profiles.

<details>
<summary>Preview removable build caches</summary>

```sh
git clean -ndX -- firmware/target 'firmware/target-*' \
  tools/bluetooth-pan-probe/build tools/bluetooth-pan-probe/location/target \
  tools/usb-ncm-probe/build tools/usb-ncm-probe/location/target
```

Review the list first. Replacing `-ndX` with `-fdX` deletes the listed caches. These paths exclude `build-output/` and `.private/`.

</details>

## Use and license

Use MapinBox on your own devices for app development, geofencing, navigation tests or privacy research. It relies on Developer Mode and your iPhone’s approval. Map providers receive requests for tiles and searches.

MapinBox code in this version is available under the [MIT License](../LICENSE). Earlier releases retain the terms distributed with them. Thanks to past contributors and the maintainers of [idevice](https://github.com/jkcoxson/idevice), [esp-idf-svc](https://github.com/esp-rs/esp-idf), [pymobiledevice3](https://github.com/doronz88/pymobiledevice3) and [MapLibre GL JS](https://maplibre.org/). Third-party components keep their own licenses. See the [bundled notices](../firmware/src/assets/licenses.txt) and [frontend licenses](../firmware/licenses/).

The packaged desktop assistant includes pymobiledevice3 and is distributed under GPL-3.0-or-later. See [third-party notices, sources and build instructions](../pairing/THIRD-PARTY.md).
