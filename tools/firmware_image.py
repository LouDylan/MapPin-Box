"""Validate both MapinBox layouts. Never pass a merged file to a flash writer."""

import hashlib
from pathlib import Path
import struct

PARTITION_OFFSET = 0x8000
NVS_OFFSET = 0x9000
APP_OFFSET = 0x20000
USERDATA_OFFSET = 0x820000
OTADATA_OFFSET = 0x840000
EMPTY_OTADATA = b"\xff" * 0x2000
OTA_LIMIT = 0x7B0000
FLASH_SIZE = 16 * 1024 * 1024
# Bootloader offset and ESP image chip ID.
CHIPS = {"esp32-s3": (0, 9), "wrover-e": (0x1000, 0)}


def _entries(ota: bool) -> bytes:
    entries = [
        (1, 2, NVS_OFFSET, 0x16000, b"nvs"),
        (1, 1, 0x1F000, 0x1000, b"phy_init"),
        (0, 16 if ota else 0, APP_OFFSET, 0x800000, b"ota_0" if ota else b"factory"),
        (1, 2, USERDATA_OFFSET, 0x20000, b"userdata"),
    ]
    if ota:
        entries.extend([
            (1, 0, OTADATA_OFFSET, len(EMPTY_OTADATA), b"otadata"),
            (0, 17, 0x850000, OTA_LIMIT, b"ota_1"),
        ])
    return b"".join(struct.pack("<HBBII16sI", 0x50AA, *entry, 0) for entry in entries)


def _table(entries: bytes) -> bytes:
    # ESP-IDF stores an MD5 record after the entries and fills the sector with 0xff.
    digest = hashlib.md5(entries, usedforsecurity=False).digest()
    return (entries + b"\xeb\xeb" + b"\xff" * 14 + digest).ljust(NVS_OFFSET - PARTITION_OFFSET, b"\xff")


PARTITIONS = _entries(True)
TABLE = _table(PARTITIONS)
LEGACY_TABLE = _table(_entries(False))


def app_partition(table: bytes) -> str:
    # IDF emits 0xc00 bytes, a merged image contains the whole 4 KiB sector.
    if len(table) in (0xC00, 0x1000):
        if table == TABLE[:len(table)]:
            return "ota_0"
        if table == LEGACY_TABLE[:len(table)]:
            return "factory"
    raise ValueError("Unexpected MapinBox partition layout")


def _image_end(data: bytes, start: int, limit: int, chip: int) -> int:
    # ESP image header, length-prefixed segments, aligned checksum and appended digest.
    limit = min(limit, len(data))
    if (start + 24 > limit or data[start] != 0xE9 or not 1 <= data[start + 1] <= 16
            or struct.unpack_from("<H", data, start + 12)[0] != chip or data[start + 23] != 1):
        raise ValueError(f"Invalid or wrong-board ESP image at {start:#x}")
    cursor = start + 24
    for _ in range(data[start + 1]):
        if cursor + 8 > limit:
            raise ValueError("Truncated ESP segment header")
        cursor += 8 + struct.unpack_from("<I", data, cursor + 4)[0]
    digest = (cursor + 16) & ~15
    if digest + 32 > limit or hashlib.sha256(data[start:digest]).digest() != data[digest:digest + 32]:
        raise ValueError(f"Truncated or damaged ESP image at {start:#x}")
    return digest + 32


def flash_segments(path: Path, board: str, *, allow_padded: bool = False) -> tuple[bytes, ...]:
    """Extract boot/table, app and (dual slot only) a fresh, empty otadata."""
    size = path.stat().st_size
    if size > FLASH_SIZE:
        raise ValueError("Merged image exceeds flash size")
    data = path.read_bytes()
    if len(data) != size:
        raise ValueError("Merged image changed while reading")
    ota = app_partition(data[PARTITION_OFFSET:NVS_OFFSET]) == "ota_0"
    # espflash can pad through the final otadata sector, even with --skip-padding.
    if (size > USERDATA_OFFSET and not (ota and size == OTADATA_OFFSET + len(EMPTY_OTADATA))
            and not (allow_padded and size == FLASH_SIZE)):
        raise ValueError("Merged image extends into userdata")
    boot, chip = CHIPS[board]
    _image_end(data, boot, PARTITION_OFFSET, chip)
    end = _image_end(data, APP_OFFSET, USERDATA_OFFSET, chip)
    # Never accept a flash dump, nonempty otadata, or any NVS, phy or userdata content.
    if data.count(b"\xff", end) != size - end or data.count(b"\xff", NVS_OFFSET, APP_OFFSET) != APP_OFFSET - NVS_OFFSET:
        raise ValueError("Unexpected data outside the firmware partitions")
    if ota and end - APP_OFFSET > OTA_LIMIT:
        raise ValueError("Application does not fit both OTA slots")
    parts = (data[:NVS_OFFSET], data[APP_OFFSET:end])
    return (*parts, EMPTY_OTADATA) if ota else parts


def web_parts(merged_name: str, *, ota: bool = True) -> list[dict]:
    base = merged_name.removesuffix("-merged.bin")
    parts = [
        {"path": f"{base}-boot.bin", "offset": 0},
        {"path": f"{base}-app.bin", "offset": APP_OFFSET},
    ]
    if ota:
        parts.append({"path": f"{base}-otadata.bin", "offset": OTADATA_OFFSET})
    return parts


def write_web_parts(merged: Path, board: str, output: Path, *, ota: bool) -> None:
    segments = flash_segments(merged, board)
    parts = web_parts(merged.name, ota=ota)
    if len(parts) != len(segments):
        raise ValueError("Manifest does not match the partition layout")
    for part, data in zip(parts, segments, strict=True):
        (output / part["path"]).write_bytes(data)
