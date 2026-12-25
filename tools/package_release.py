#!/usr/bin/env python3
"""Package merged flashable firmware images and ESP Web Tools manifests."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tomllib

if __package__:
    from .firmware_image import app_partition, web_parts, write_web_parts
else:
    from firmware_image import app_partition, web_parts, write_web_parts

ROOT = Path(__file__).resolve().parents[1]
FIRMWARE = ROOT / "firmware"
BUILD_OUTPUT = FIRMWARE / "build-output"

BOARDS = {
    "esp32-s3": {
        "chip": "esp32s3",
        "chip_family": "ESP32-S3",
        "flash_mode": "qio",
        "subdir": "",
        "label": "MapinBox (ESP32-S3)",
    },
    "wrover-e": {
        "chip": "esp32",
        "chip_family": "ESP32",
        "flash_mode": "dio",
        "subdir": "wrover-e",
        "label": "MapinBox (Waveshare ESP32-WROVER-E)",
    },
}


def firmware_version() -> str:
    cargo = tomllib.loads((FIRMWARE / "Cargo.toml").read_text(encoding="utf-8"))
    return cargo["package"]["version"]


def build_manifest(board: str, version: str, binary_name: str, *, ota: bool = True) -> dict:
    spec = BOARDS[board]
    return {
        "name": spec["label"],
        "version": version,
        "home_assistant_domain": "mapinbox",
        # Without Improv Serial, ESP Web Tools 10.5.2 erases the entire chip
        # when this is false. Prompt so owners can leave "Erase device" unchecked.
        "new_install_prompt_erase": True,
        "builds": [
            {
                "chipFamily": spec["chip_family"],
                "parts": web_parts(binary_name, ota=ota),
            }
        ],
    }


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def package_board(board: str, version: str, out_dir: Path) -> tuple[Path, Path]:
    spec = BOARDS[board]
    espflash = shutil.which("espflash")
    if not espflash:
        raise SystemExit(
            "espflash not found in PATH. Install it with `cargo install --locked espflash --version 4.7.0`."
        )
    src = BUILD_OUTPUT / spec["subdir"] if spec["subdir"] else BUILD_OUTPUT
    bootloader = src / "bootloader.bin"
    partition_table = src / "partition-table.bin"
    app = src / "mapinbox"
    for required in (bootloader, partition_table, app):
        if not required.is_file():
            raise SystemExit(f"Missing build artifact for {board}: {required}")

    out_dir.mkdir(parents=True, exist_ok=True)
    binary_name = f"mapinbox-{board}-v{version}-merged.bin"
    binary_path = out_dir / binary_name
    target = app_partition(partition_table.read_bytes())
    cmd = [
        espflash, "save-image",
        "--chip", spec["chip"],
        "--merge", "--skip-padding",
        "--flash-size", "16mb",
        "--flash-mode", spec["flash_mode"],
        "--flash-freq", "40mhz",
        "--bootloader", str(bootloader),
        "--partition-table", str(partition_table),
        "--target-app-partition", target,
        str(app),
        str(binary_path),
    ]
    subprocess.run(cmd, check=True)
    try:
        write_web_parts(binary_path, board, out_dir, ota=target == "ota_0")
    except ValueError as error:
        binary_path.unlink()
        raise SystemExit(f"Refusing unsafe {board} release image: {error}") from error

    manifest = build_manifest(board, version, binary_name, ota=target == "ota_0")
    manifest_path = out_dir / f"manifest-{board}.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return binary_path, manifest_path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--board",
        action="append",
        choices=sorted(BOARDS),
        help="Board(s) to package (defaults to all boards present in firmware/build-output).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=ROOT / "dist" / "release",
        help="Output directory for merged binaries, manifests, and checksums.",
    )
    args = parser.parse_args(argv)
    version = firmware_version()
    selected = args.board or [
        name for name, spec in BOARDS.items()
        if ((BUILD_OUTPUT / spec["subdir"] if spec["subdir"] else BUILD_OUTPUT) / "mapinbox").is_file()
    ]
    if not selected:
        raise SystemExit("No built firmware found under firmware/build-output/. Build a board first.")

    checksums = []
    for board in selected:
        binary_path, manifest_path = package_board(board, version, args.output)
        parts = json.loads(manifest_path.read_text())["builds"][0]["parts"]
        segments = [args.output / part["path"] for part in parts]
        for asset in [binary_path, *segments]:
            checksums.append(f"{sha256_file(asset)}  {asset.name}")
        print(f"Packaged {board}: {binary_path.name} ({binary_path.stat().st_size:,} bytes), {manifest_path.name}")

    sums_path = args.output / "SHA256SUMS.txt"
    sums_path.write_text("\n".join(checksums) + "\n", encoding="utf-8")
    print(f"Wrote {sums_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
