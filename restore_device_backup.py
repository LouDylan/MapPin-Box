#!/usr/bin/env python3
"""Restore a MapinBox device backup to the matching userdata partition over USB."""

import argparse
import hashlib
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile

from tools.firmware_image import app_partition
from usb_provision import board_port


MAGIC = b"MAPBKUP1"
LEGACY_MAGIC = b"I4BKUP01"
USERDATA_OFFSET = 0x820000
USERDATA_SIZE = 0x20000
PARTITION_TABLE_OFFSET = 0x8000
PARTITION_TABLE_SIZE = 0xC00
DIGEST_SIZE = 32


def read_backup(path: Path) -> bytes:
    if path.stat().st_size != len(MAGIC) + USERDATA_SIZE + DIGEST_SIZE:
        raise ValueError("备份大小不正确，请选择MapinBox的完整备份")
    file = path.read_bytes()
    payload, digest = file[:-DIGEST_SIZE], file[-DIGEST_SIZE:]
    if not payload.startswith((MAGIC, LEGACY_MAGIC)) or hashlib.sha256(payload).digest() != digest:
        raise ValueError("备份格式或校验值不正确")
    return payload[len(MAGIC):]


def validate_partition_table_bytes(data: bytes) -> None:
    try:
        app_partition(data)
    except ValueError as error:
        raise ValueError("此固件的用户数据分区与备份格式不匹配") from error


def local_partition_table(explicit: Path | None = None) -> Path | None:
    # A stale local build can use the other supported layout. Read the board by default.
    if explicit is None:
        return None
    if not explicit.is_file():
        raise ValueError(f"未找到指定的分区表文件：{explicit}")
    validate_partition_table_bytes(explicit.read_bytes())
    return explicit


def restore(port: str, userdata: bytes, table: Path | None = None) -> None:
    if len(userdata) != USERDATA_SIZE:
        raise ValueError("备份大小不正确")
    if table is not None:
        validate_partition_table_bytes(table.read_bytes())
    base = [sys.executable, "-m", "esptool", "--port", port,
            "--baud", "115200", "--before", "default-reset"]
    with tempfile.TemporaryDirectory(prefix="mapinbox-restore-") as directory:
        if table is not None:
            subprocess.run(
                base + ["--after", "no-reset", "verify-flash", hex(PARTITION_TABLE_OFFSET), str(table)],
                check=True,
                timeout=45,
            )
        else:
            live_table = Path(directory) / "live-partition-table.bin"
            subprocess.run(
                base + [
                    "--after", "no-reset", "read-flash",
                    hex(PARTITION_TABLE_OFFSET), hex(PARTITION_TABLE_SIZE), str(live_table),
                ],
                check=True,
                timeout=45,
            )
            validate_partition_table_bytes(live_table.read_bytes())
        raw = Path(directory) / "userdata.bin"
        raw.write_bytes(userdata)
        subprocess.run(
            base + ["--after", "hard-reset", "write-flash", hex(USERDATA_OFFSET), str(raw)],
            check=True,
            timeout=120,
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="通过 USB 恢复 MapinBox 的完整设备备份")
    parser.add_argument("backup", type=Path, nargs="?")
    parser.add_argument("--port", help="连接多块板时，明确指定目标串口")
    parser.add_argument("--partition-table", type=Path, help="可选：指定本地 partition-table.bin 进行校验")
    parser.add_argument("--yes", action="store_true", help="确认覆盖目标盒子的用户数据")
    args = parser.parse_args()
    if args.backup is None:
        path = input("把MapinBox的完整备份文件拖到此处，按回车\n").strip()
        parts = [path] if Path(path).is_file() else shlex.split(path)
        if len(parts) != 1:
            raise ValueError("请选择一个完整备份文件")
        args.backup = Path(parts[0])
    data = read_backup(args.backup.expanduser())
    table = local_partition_table(args.partition_table.expanduser() if args.partition_table else None)
    port = args.port or board_port()
    if not args.yes:
        print(f"目标串口 {port}")
        if input("请先恢复目标盒子的真实定位。输入「恢复」以用备份替换其配置\n").strip() != "恢复":
            return
    os.umask(0o077)
    restore(port, data, table)
    print("完整备份已写入并通过校验，盒子正在重启。")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        raise SystemExit(f"恢复失败：{error}") from None
