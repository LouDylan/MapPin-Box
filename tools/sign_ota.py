#!/usr/bin/env python3
"""Sign validated, same-version MapinBox app images for both supported boards."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import tomllib

if __package__:
    from .firmware_image import OTA_LIMIT, flash_segments, web_parts
else:
    from firmware_image import OTA_LIMIT, flash_segments, web_parts

FIRMWARE = Path(__file__).resolve().parents[1] / "firmware"
PUBLIC_KEY = bytes.fromhex((FIRMWARE / "model" / "ota-public.hex").read_text(encoding="ascii").strip())
LAYOUT = "dual-16m-v1"
BOARDS = {"esp32-s3": "ESP32-S3", "wrover-e": "ESP32"}


def metadata(board: str, version: str, app: bytes) -> dict:
    if (board not in BOARDS or not re.fullmatch(r"(?:0|[1-9][0-9]{0,9})(?:\.(?:0|[1-9][0-9]{0,9})){2}", version)
            or any(int(part) > 0xFFFFFFFF for part in version.split("."))):
        raise ValueError("OTA requires a known board and a stable release version")
    if not 112 <= len(app) <= OTA_LIMIT:
        raise ValueError("Application does not fit both OTA slots")
    if (app[32:36] != b"\x32\x54\xcd\xab" or not app[80:112].startswith(b"mapinbox\0")
            or not app[48:80].startswith(version.encode("ascii") + b"\0")):
        raise ValueError("Application descriptor does not match the MapinBox release version")
    return dict(board=board, layout=LAYOUT, version=version, size=len(app), sha256=hashlib.sha256(app).hexdigest())


def signed_bytes(info: dict) -> bytes:
    return ("mapinbox-ota-v1\n{board}\n{layout}\n{version}\n{size}\n{sha256}\n".format_map(info)).encode("ascii")


def verified_metadata(path: Path, board: str, version: str, app: bytes) -> dict | None:
    """Pages only publishes a valid signature for the app extracted from the USB image."""
    if not path.is_file() or path.stat().st_size > 512:
        return None
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    try:
        info = json.loads(path.read_text(encoding="ascii"))
        if not isinstance(info, dict):
            return None
        sig = info.pop("signature", None)
        if (not isinstance(sig, str) or not re.fullmatch("[a-f0-9]{128}", sig)
                or type(info.get("size")) is not int or info != metadata(board, version, app)):
            return None
        Ed25519PublicKey.from_public_bytes(PUBLIC_KEY).verify(bytes.fromhex(sig), signed_bytes(info))
        return dict(info, signature=sig)
    except (ValueError, InvalidSignature):
        return None


def sign_release(release: Path, pem: bytes) -> None:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat, load_pem_private_key

    if not pem.startswith(b"-----BEGIN PRIVATE KEY-----"):
        raise ValueError("Expected a PKCS#8 Ed25519 PEM")
    key = load_pem_private_key(pem, password=None)
    if not isinstance(key, Ed25519PrivateKey) or key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw) != PUBLIC_KEY:
        raise ValueError("Signing key does not match the firmware trust root")
    version = tomllib.loads((FIRMWARE / "Cargo.toml").read_text(encoding="utf-8"))["package"]["version"]
    outputs = {}
    for board, chip in BOARDS.items():
        manifest = json.loads((release / f"manifest-{board}.json").read_text(encoding="utf-8"))
        merged = release / f"mapinbox-{board}-v{version}-merged.bin"
        parts = web_parts(merged.name)
        if (not isinstance(manifest, dict) or manifest.get("version") != version
                or manifest.get("builds") != [{"chipFamily": chip, "parts": parts}]):
            raise ValueError("Release manifest does not match the dual-slot layout or firmware version")
        segments = flash_segments(merged, board)
        for part, data in zip(parts, segments, strict=True):
            if (release / part["path"]).read_bytes() != data:
                raise ValueError("USB parts and merged image differ")
        info = metadata(board, version, segments[1])
        info["signature"] = key.sign(signed_bytes(info)).hex()
        outputs[release / f"ota-{board}.json"] = info
    # Validate both targets before writing either manifest.
    for path, info in outputs.items():
        path.write_text(json.dumps(info, indent=2) + "\n", encoding="ascii")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", type=Path, required=True)
    parser.add_argument("--key-file", type=Path, help="PKCS#8 Ed25519 PEM outside the release directory")
    args = parser.parse_args()
    if args.key_file and args.key_file.resolve().is_relative_to(args.release.resolve()):
        raise SystemExit("The signing key must be outside the release directory")
    if not args.key_file and not os.environ.get("MAPINBOX_OTA_SIGNING_KEY"):
        raise SystemExit("Missing OTA signing key")
    try:
        pem = args.key_file.read_bytes() if args.key_file else os.environ.pop("MAPINBOX_OTA_SIGNING_KEY").encode("ascii")
        sign_release(args.release, pem)
    except (ValueError, OSError, TypeError) as error:
        # Never include parser details, secret material or key paths in CI logs.
        raise SystemExit(f"Cannot sign OTA release ({type(error).__name__}). Check the key and release assets.") from None


if __name__ == "__main__":
    main()
