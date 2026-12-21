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

ROOT = Path(__file__).resolve().parents[1]
FIRMWARE = ROOT / "firmware"
BUILD_OUTPUT = FIRMWARE / "build-output"

BOARDS = {
    "esp32-s3": {
        "chip": "esp32s3",
        "chip_family": "ESP32-S3",
        "flash_mode": "qio",
        "subdir": "",
        "label": "MapPin-Box (ESP32-S3 N16R8)",
    },
    "wrover-e": {
        "chip": "esp32",
        "chip_family": "ESP32",
        "flash_mode": "dio",
        "subdir": "wrover-e",
        "label": "MapPin-Box (Waveshare ESP32-WROVER-E)",
    },
}


def firmware_version() -> str:
    cargo = tomllib.loads((FIRMWARE / "Cargo.toml").read_text(encoding="utf-8"))
    return cargo["package"]["version"]


def build_manifest(board: str, version: str, binary_name: str) -> dict:
    spec = BOARDS[board]
    return {
        "name": spec["label"],
        "version": version,
        "home_assistant_domain": "mappin_box",
        "new_install_prompt_erase": False,
        "builds": [
            {
                "chipFamily": spec["chip_family"],
                "parts": [{"path": binary_name, "offset": 0}],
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
    app = src / "mappin-box"
    for required in (bootloader, partition_table, app):
        if not required.is_file():
            raise SystemExit(f"Missing build artifact for {board}: {required}")

    out_dir.mkdir(parents=True, exist_ok=True)
    binary_name = f"mappin-box-{board}-v{version}-merged.bin"
    binary_path = out_dir / binary_name
    cmd = [
        espflash, "save-image",
        "--chip", spec["chip"],
        "--merge",
        "--flash-size", "16mb",
        "--flash-mode", spec["flash_mode"],
        "--flash-freq", "40mhz",
        "--bootloader", str(bootloader),
        "--partition-table", str(partition_table),
        "--target-app-partition", "factory",
        str(app),
        str(binary_path),
    ]
    subprocess.run(cmd, check=True)

    manifest = build_manifest(board, version, binary_name)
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
        if ((BUILD_OUTPUT / spec["subdir"] if spec["subdir"] else BUILD_OUTPUT) / "mappin-box").is_file()
    ]
    if not selected:
        raise SystemExit("No built firmware found under firmware/build-output/. Build a board first.")

    checksums = []
    for board in selected:
        binary_path, manifest_path = package_board(board, version, args.output)
        checksums.append(f"{sha256_file(binary_path)}  {binary_path.name}")
        print(f"Packaged {board}: {binary_path.name} ({binary_path.stat().st_size:,} bytes), {manifest_path.name}")

    sums_path = args.output / "SHA256SUMS.txt"
    sums_path.write_text("\n".join(checksums) + "\n", encoding="utf-8")
    print(f"Wrote {sums_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
