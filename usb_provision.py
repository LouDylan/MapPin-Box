"""Frame and verify local provisioning requests over the board's USB serial port."""

from contextlib import contextmanager
from dataclasses import dataclass
import hashlib
import re
import sys
import time

import serial
from serial.tools.list_ports import comports


USB_PREFIX = b"MAPINBOX"
# Older boards implement the same v1 frames with a different wire identifier.
LEGACY_USB_PREFIX = b"MAP" b"PIN"
LIMITS = {"pairing": 24 * 1024, "amap": 1024}
KNOWN_ESP_VIDS = frozenset({
    0x1A86,  # WCH CH340 / CH9102
    0x10C4,  # Silicon Labs CP210x
    0x0403,  # FTDI
    0x303A,  # Espressif native USB-Serial/JTAG
})


def _platform_port_match(device: str, platform: str) -> bool:
    if platform == "darwin":
        return device.startswith("/dev/cu.")
    if platform.startswith("linux"):
        return device.startswith(("/dev/ttyUSB", "/dev/ttyACM"))
    if platform == "win32":
        return device.upper().startswith("COM")
    return bool(device)


def list_board_ports(platform: str | None = None) -> list[str]:
    target = sys.platform if platform is None else platform
    ports = [
        p.device
        for p in comports()
        if p.vid in KNOWN_ESP_VIDS and _platform_port_match(p.device or "", target)
    ]
    return sorted(dict.fromkeys(ports))


def board_port(platform: str | None = None) -> str:
    ports = list_board_ports(platform=platform)
    if len(ports) == 1:
        return ports[0]
    if not ports:
        raise RuntimeError(
            "未检测到受支持的 ESP32 串口。请检查 USB 数据线连接，或通过 --port 手动指定串口。"
        )
    candidates = ", ".join(ports)
    raise RuntimeError(
        f"检测到多个候选串口（{candidates}），无法唯一确定开发板；请通过 --port 指定目标串口。"
    )


@dataclass(frozen=True)
class BoardInfo:
    prefix: bytes
    version: str
    system_amap: bool
    board: str | None = None
    paired: bool | None = None
    fingerprint: bytes | None = None


def read_info(connection):
    connection.write(USB_PREFIX + b"-INFO/1\n")
    connection.flush()
    deadline = time.monotonic() + 4
    received = b""
    prefixes = [USB_PREFIX]
    while (now := time.monotonic()) < deadline:
        if now >= deadline - 2 and len(prefixes) == 1:
            prefixes.append(LEGACY_USB_PREFIX)
            connection.write(LEGACY_USB_PREFIX + b"-INFO/1\n")
            connection.flush()
        received = (received + connection.read(1024))[-4096:]
        for prefix in prefixes:
            match = re.search(prefix + rb"_INFO/1 version=([0-9A-Za-z.+-]{1,64}) protocol=1\r?\n", received)
            if not match:
                continue
            before = received[:match.start()]
            system = bool(re.search(prefix + rb"_AMAP/1 system\r?\n", before))
            status = re.search(prefix + rb"_BOARD/1 board=(esp32-s3|wrover-e) paired=([01]) id=([0-9a-f]{32})\r?\n\Z", before)
            version = match[1].decode()
            if status:
                return BoardInfo(prefix, version, system, status[1].decode(), status[2] == b"1", status[3])
            return BoardInfo(prefix, version, system)
    raise RuntimeError("开发板没有返回 MapinBox 协议，请确认已烧录 v0.14.0 或更新固件。")


def negotiate(connection, kind=None):
    info = read_info(connection)
    return None if kind == "amap" and info.system_amap else info.prefix


def exchange(connection, kind, payload, digest, prefix):
    connection.write(prefix + f"-PROVISION/1 {kind} {len(payload)} {digest}\n".encode())
    connection.flush()
    time.sleep(0.05)
    for offset in range(0, len(payload), 256):
        connection.write(payload[offset:offset + 256])
        connection.flush()
    reply = re.compile(prefix + rb"_PROVISION_(OK|ERROR) " + f"{kind} {digest}".encode() + rb" ([a-z]+)\r?\n")
    deadline = time.monotonic() + 20
    received = b""
    while time.monotonic() < deadline:
        received = (received + connection.read(1024))[-4096:]
        match = reply.search(received)
        if match:
            return match[1], match[2].decode()
    raise RuntimeError("开发板没有确认写入，请检查 USB 连接。")


@contextmanager
def open_board(port):
    with serial.Serial(port=None, baudrate=115200, timeout=0.25, write_timeout=10) as connection:
        connection.port = port
        connection.dtr = False
        connection.rts = False
        connection.open()
        # Some USB-UART bridges reset the board when opening the port.
        time.sleep(3)
        connection.reset_input_buffer()
        yield connection


def provision(port, kind, payload):
    if kind not in LIMITS or not 1 <= len(payload) <= LIMITS[kind]:
        raise ValueError("写入数据的类型或大小不正确。")
    digest = hashlib.sha256(payload).hexdigest()
    with open_board(port) as connection:
        prefix = negotiate(connection, kind)
        if prefix is None:
            return "kept"
        code, result = exchange(connection, kind, payload, digest, prefix)
        if (code, result) == (b"ERROR", "busy"):
            print("盒子正在处理任务，等待空闲后重试。", flush=True)
            deadline = time.monotonic() + 35
            while (code, result) == (b"ERROR", "busy") and time.monotonic() < deadline:
                time.sleep(1.5)
                code, result = exchange(connection, kind, payload, digest, prefix)
        if (code, result) == (b"ERROR", "busy"):
            raise RuntimeError("盒子仍未空闲，请先恢复真实定位并等当前操作完成。")
        expected = {"pairing": {"saved"}, "amap": {"written", "kept"}}[kind]
        if code != b"OK" or result not in expected:
            raise RuntimeError("开发板拒绝了配置，请检查固件版本和配置格式。")
        return result
