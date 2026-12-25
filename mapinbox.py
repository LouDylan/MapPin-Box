#!/usr/bin/env python3
"""Unified cross-platform CLI for MapinBox (macOS, Linux, Windows)."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from tools.firmware_image import APP_OFFSET, OTADATA_OFFSET, app_partition, flash_segments

from usb_provision import board_port, list_board_ports

ROOT = Path(__file__).resolve().parent
BOARDS = {
    "esp32-s3": {"chip": "esp32s3", "mode": "qio", "subdir": ""},
    "wrover-e": {"chip": "esp32", "mode": "dio", "subdir": "wrover-e"},
}


def run_script(script: Path, extra_args: list[str], env: dict[str, str] | None = None) -> int:
    completed = subprocess.run([sys.executable, str(script), *extra_args], cwd=ROOT, env=env)
    return completed.returncode


def flash_board(args: argparse.Namespace) -> int:
    spec = BOARDS[args.board]
    port = args.port or board_port()
    if args.image:
        image = args.image.expanduser().resolve()
        if not image.is_file():
            raise SystemExit(f"Firmware image not found: {image}")
        cmd = [
            sys.executable, "-m", "esptool",
            "--chip", spec["chip"],
            "--port", port,
            "--baud", str(args.baud),
            "write-flash",
            "--flash-mode", spec["mode"],
            "--flash-freq", "40m",
            "--flash-size", "16MB",
        ]
        try:
            segments = flash_segments(image, args.board, allow_padded=True)
        except ValueError as error:
            raise SystemExit(f"Cannot flash this image: {error}") from error
        with tempfile.TemporaryDirectory(prefix="mapinbox-flash-") as tmp:
            for data, offset in zip(segments, (0, APP_OFFSET, OTADATA_OFFSET)):
                part = Path(tmp) / f"{offset:x}.bin"
                part.write_bytes(data)
                cmd.extend([hex(offset), str(part)])
            completed = subprocess.run(cmd, cwd=ROOT)
        if completed.returncode != 0:
            return completed.returncode
    else:
        espflash = shutil.which("espflash")
        if not espflash:
            raise SystemExit(
                "espflash not found in PATH. Install it with `cargo install --locked espflash --version 4.7.0`, "
                "or pass `--image <merged.bin>` to flash a release binary with esptool."
            )
        output = ROOT / "firmware" / "build-output"
        if spec["subdir"]:
            output = output / spec["subdir"]
        bootloader = output / "bootloader.bin"
        partition_table = output / "partition-table.bin"
        app = output / "mapinbox"
        missing = [p.name for p in (bootloader, partition_table, app) if not p.is_file()]
        if missing:
            raise SystemExit(
                f"Missing build artifacts in {output}: {', '.join(missing)}. "
                f"Run `python3 mapinbox.py build --board {args.board}` first, or use `--image <merged.bin>`."
            )
        try:
            target = app_partition(partition_table.read_bytes())
        except ValueError as error:
            raise SystemExit(f"Cannot flash this layout: {error}") from error
        cmd = [
            espflash, "flash",
            "--port", port,
            "--non-interactive",
            "--baud", str(args.baud),
            "--chip", spec["chip"],
            "--flash-size", "16mb",
            "--flash-mode", spec["mode"],
            "--flash-freq", "40mhz",
            "--bootloader", str(bootloader),
            "--partition-table", str(partition_table),
            "--target-app-partition", target,
            *(["--erase-parts", "otadata"] if target == "ota_0" else []),
            "--skip-update-check",
            str(app),
        ]
        completed = subprocess.run(cmd, cwd=ROOT)
        if completed.returncode != 0:
            return completed.returncode

    if args.skip_amap:
        return 0
    return run_script(ROOT / "provision_amap.py", ["--after-flash", "--port", port])


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="mapinbox.py",
        description="Unified cross-platform CLI for MapinBox.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("setup", help="Pair and provision a new iPhone over USB.")
    sub.add_parser("prepare", help="Prepare / re-mount iPhone developer location services only.")
    sub.add_parser("provision", help="Import existing local iPhone pairing record into the board.")
    sub.add_parser("amap", help="Save or apply personal AMap credentials.")
    sub.add_parser("restore-backup", help="Restore a .mapinboxbackup file to the board over USB.")
    sub.add_parser("preview", help="Start the local interactive web UI preview (127.0.0.1:8765).")
    sub.add_parser("monitor", help="Read and log the board serial console.")
    sub.add_parser("ports", help="List detected ESP32 serial ports.")
    sub.add_parser("package", help="Package merged firmware binaries and Web Flasher manifests.")

    build_p = sub.add_parser("build", help="Compile MapinBox firmware from source.")
    build_p.add_argument(
        "--board",
        choices=sorted(BOARDS),
        default=os.environ.get("MAPINBOX_BOARD", "esp32-s3"),
        help="Target board profile (default: esp32-s3 or $MAPINBOX_BOARD).",
    )

    flash_p = sub.add_parser("flash", help="Flash firmware (local build or merged release .bin).")
    flash_p.add_argument(
        "--board",
        choices=sorted(BOARDS),
        default=os.environ.get("MAPINBOX_BOARD", "esp32-s3"),
        help="Target board profile (default: esp32-s3 or $MAPINBOX_BOARD).",
    )
    flash_p.add_argument("--port", help="Serial port (auto-detected if omitted).")
    flash_p.add_argument("--image", type=Path, help="Merged release .bin image to flash via esptool.")
    flash_p.add_argument("--baud", type=int, default=460800, help="Flash baud rate (default: 460800).")
    flash_p.add_argument("--skip-amap", action="store_true", help="Skip auto-provisioning saved AMap credentials.")

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args, remainder = parser.parse_known_args(argv)
    cmd = args.command

    if cmd == "ports":
        ports = list_board_ports()
        if not ports:
            print("No supported ESP32 serial ports detected.")
            return 1
        for port in ports:
            print(port)
        return 0
    if cmd == "setup":
        return run_script(ROOT / "configure_iphone.py", remainder)
    if cmd == "prepare":
        return run_script(ROOT / "configure_iphone.py", ["--prepare-only", *remainder])
    if cmd == "provision":
        return run_script(ROOT / "provision_board.py", remainder)
    if cmd == "amap":
        return run_script(ROOT / "provision_amap.py", remainder)
    if cmd == "restore-backup":
        return run_script(ROOT / "restore_device_backup.py", remainder)
    if cmd == "preview":
        return run_script(ROOT / "tools" / "ux_preview.py", remainder)
    if cmd == "monitor":
        return run_script(ROOT / "board_monitor.py", remainder)
    if cmd == "package":
        return run_script(ROOT / "tools" / "package_release.py", remainder)
    if cmd == "build":
        env = dict(os.environ, MAPINBOX_BOARD=args.board)
        return run_script(ROOT / "tools" / "build_firmware.py", remainder, env=env)
    if cmd == "flash":
        if remainder:
            parser.error(f"unrecognized arguments: {' '.join(remainder)}")
        return flash_board(args)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
