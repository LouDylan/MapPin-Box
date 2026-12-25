#!/usr/bin/env python3
"""Keep the iOS location service and its userspace tunnel on a live event loop."""

import argparse
import asyncio
import logging
import signal

from pymobiledevice3.remote.userspace_tunnel import UserspaceRsdTunnel
from pymobiledevice3.services.dvt.instruments.dvt_provider import DvtProvider
from pymobiledevice3.services.dvt.instruments.location_simulation import LocationSimulation

from wifi_transport import wifi_rsd

from phones import ensure_developer_image, resolve_udid


EXAMPLES = {
    "上海市中心": (31.2304, 121.4737),
    "上海虹桥站": (31.1961169, 121.3161097),
    "伦敦大本钟": (51.5007, -0.1246),
    "东京涩谷": (35.6595, 139.7004),
}
ALIASES = {
    "上海": "上海市中心", "shanghai": "上海市中心",
    "虹桥": "上海虹桥站", "hongqiao": "上海虹桥站",
    "伦敦": "伦敦大本钟", "london": "伦敦大本钟",
    "东京": "东京涩谷", "tokyo": "东京涩谷",
}


async def run(args):
    args.udid = await resolve_udid(args.udid, args.transport)
    if getattr(args, 'prepare', False) and args.transport == 'usb':
        # Discover developer services on a fresh connection after mounting the image.
        async with UserspaceRsdTunnel(serial=args.udid) as rsd:
            await ensure_developer_image(rsd)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)
    if args.seconds is not None:
        loop.call_later(args.seconds, stop.set)

    tunnel = (
        wifi_rsd(args.udid, args.wifi_host, args.wifi_port)
        if args.transport == "wifi"
        else UserspaceRsdTunnel(serial=args.udid)
    )
    async with (
        tunnel as rsd,
        DvtProvider(rsd) as dvt,
        LocationSimulation(dvt) as location,
    ):
        if args.action == "check":
            print("定位服务已就绪；未发送修改定位指令。", flush=True)
            return
        if args.action == "clear":
            await location.clear()
            print("已发送恢复真实定位指令。", flush=True)
            return

        try:
            await location.set(args.latitude, args.longitude)
            print("已发送模拟定位指令。", flush=True)
            print("连接保持中，请在苹果地图查看当前位置。按 Control+C 停止并恢复真实定位。", flush=True)
            await stop.wait()
        finally:
            await location.clear()
            print("已发送恢复真实定位指令。", flush=True)


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("set", "clear", "check"))
    parser.add_argument("place", nargs="?", metavar="地点",
                        help="set 后选择上海市中心、上海虹桥站、伦敦大本钟或东京涩谷")
    parser.add_argument("--udid")
    parser.add_argument("--prepare", action="store_true", help="通过 USB 操作前检查开发者镜像")
    parser.add_argument("--transport", choices=("usb", "wifi"), default="usb")
    parser.add_argument("--wifi-host", help="手机的局域网 IPv4 地址；省略时自动发现")
    parser.add_argument("--wifi-port", type=int, default=49152)
    parser.add_argument("--seconds", type=float, help="设定自动停止并恢复真实定位的秒数")
    args = parser.parse_intermixed_args(argv)
    if args.action == "set":
        name = (args.place or "").strip()
        args.place = ALIASES.get(name.casefold(), name)
        if args.place not in EXAMPLES:
            parser.error("请在 set 后指定地点，可选 " + "、".join(EXAMPLES))
        args.latitude, args.longitude = EXAMPLES[args.place]
    elif args.place is not None:
        parser.error("只有 set 需要指定地点")
    if args.seconds is not None and args.seconds <= 0:
        parser.error("自动停止秒数必须大于 0")
    if not 1 <= args.wifi_port <= 65535:
        parser.error("端口超出范围")
    if args.wifi_host and args.transport != "wifi":
        parser.error("--wifi-host 只能用于 Wi-Fi 模式")
    return args


def main():
    args = parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
