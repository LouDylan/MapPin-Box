# MapinBox Pairing

MapinBox's own source files are available under the MIT license in LICENSE.
The distributed desktop assistant includes pymobiledevice3 (GPL-3.0-or-later)
and is distributed under GPL-3.0-or-later. Its dependencies retain their
respective notices. See licenses/pymobiledevice3 for the GNU GPL text.
The website and board firmware do not embed the assistant.

- Assistant source and build script are in source/ and in the matching
  [MapinBox release](https://github.com/LouDylan/MapinBox/releases).
- [pymobiledevice3](https://github.com/doronz88/pymobiledevice3) is included
  unmodified. Its Python sources are in third-party/pymobiledevice3/.
  Other GPL Python packages, including pmd-pytcp and developer_disk_image,
  are also included there under third-party/.
- See packages.txt for build versions and links to upstream distributions
  and sources. Python is available at https://www.python.org/downloads/.
- PyInstaller's bootloader is distributed under the terms of its licensing
  exception. See https://pyinstaller.org/en/stable/license.html.

## Rebuilding the desktop assistant

For maintainers, use a clean Python 3.12 virtual environment on the target
platform, with the Python architecture matching the target. From the source
root run the following commands.

```sh
python -m pip install -r pairing/requirements.txt
python tools/build_pairing_assistant.py --output build/pairing
```

The build runs a device-free self-test of the packaged program. Open the
extracted application to use it. The archive does not include an Apple
driver, developer disk images or any pairing records. Windows needs Apple
Devices and its USB driver. The local interface uses the default browser.
