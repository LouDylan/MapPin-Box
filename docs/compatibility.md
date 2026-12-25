# 兼容性与实测记录 · Hardware test results

[支持型号](../README.zh-CN.md#支持型号) · [Supported hardware](../README.md#supported-hardware)

USB 配对设计支持 iOS 17.4 起的 iPhone。WROVER-E 另支持 iOS 27 起的无线配对。需要开启开发者模式。下表只记录实际验证过的项目。

USB pairing targets iPhones running iOS 17.4 or later. The WROVER-E also supports wireless pairing on iOS 27 or later. Both require Developer Mode. Each result below applies only to the build and operation listed.

| 开发板与版本 · Board and build | iPhone / iOS | 实测结果 · Observed result | 来源 · Source |
| --- | --- | --- | --- |
| ESP32-S3 · 双槽版 · Dual-slot v0.16.0 · 2026-12-25 | iPhone 14 Pro Max · iOS 27.2.1 | USB 烧录的三个分段均通过校验。首次启动前，原有 NVS 和用户数据区的校验值均未改变。盒子启动成功。<br>All three USB flash segments passed verification. The original NVS and user data checksums matched before first boot. The board booted successfully. | 维护者实测 · Maintainer test |
| ESP32-S3 · v0.14.5 · 2026-11-28 | [iPhone 14 Pro Max](https://everymac.com/ultimate-mac-lookup/?identify=iPhone15%2C3) · 27.2.1 | 旧版 USB 脚本通过开发者定位服务检查，配对资料写入成功。未执行定位和恢复。<br>The legacy USB script verified the developer location service and saved pairing to the board. Set and restore were not run. | 维护者实测 · Maintainer test |
| WROVER-E · 蓝牙原型 · Bluetooth prototype · 2026-11-12 | 机型未记录 · Model unrecorded · 27.2 | 通过蓝牙 PAN 首次完成开发者配对，设置和恢复定位均成功。<br>First developer pairing, location simulation and restoration succeeded over Bluetooth PAN. | [蓝牙记录 · Bluetooth notes](../tools/bluetooth-pan-probe/README.md) |
| ESP32-S3 · USB NCM 原型 · USB NCM prototype | iPhone 17 Pro · 系统版本未记录 · iOS unrecorded | 仅验证 USB-C 打开网页。未验证 USB 定位、恢复或正式版 Wi-Fi 定位。<br>The page opened over USB-C. This did not test USB location changes, restoration or Wi-Fi positioning on release firmware. | [USB 记录 · USB notes](../tools/usb-ncm-probe/README.md) |

## Mac 配对助手 · Mac pairing assistant

2026-12-25 · Apple Silicon · ESP32-S3 v0.16.0 · iPhone 14 Pro Max · iOS 27.2.1

| 项目 · Check | 实测结果 · Observed result |
| --- | --- |
| 设备识别 · Detection | 独立应用识别出板型、固件版本、未配对状态、iPhone 和开发者模式。<br>The standalone app identified the board, firmware version, unpaired state, iPhone and Developer Mode status. |
| 仅修复重启后的手机服务 · Only repair iPhone services | DVT 定位服务检查通过，手机位置未改变。<br>The DVT location service check passed without changing the phone’s location. |
| 完整配对 · Full pairing | 用户提供的助手截图确认配对成功。iPhone 已通过 Wi-Fi 打开盒子控制页。<br>The user’s assistant screenshot confirmed successful pairing. The iPhone opened the board’s control page over Wi-Fi. |
| 地图与搜索 · Maps and search | 用户确认，配对后在 iPhone 上可以打开开源地图和高德地图，也能搜索地点。<br>The user confirmed that OpenStreetMap, AMap and place search worked on the paired iPhone. |

本版尚未在真机上单独验证通过 Wi-Fi 设置与恢复定位、在线升级或备份恢复。

Setting and restoring location over Wi-Fi, online firmware updates and backup recovery have yet to be tested separately on hardware with this build.
