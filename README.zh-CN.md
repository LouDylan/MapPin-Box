<div align="center">

# MapPin-Box

**基于 Rust + ESP-IDF 的约 ¥40 独立 ESP32 硬件盒：通过经典蓝牙或 Wi-Fi 控制 iPhone 模拟定位——免越狱、无需常连电脑。**

[![CI](https://github.com/LouDylan/MapPin-Box/actions/workflows/ci.yml/badge.svg)](https://github.com/LouDylan/MapPin-Box/actions/workflows/ci.yml)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0--only-blue.svg)](LICENSE)
[![Built with Rust](https://img.shields.io/badge/Firmware-Rust%20%2B%20ESP--IDF-orange.svg)](firmware/)
[![Web Flasher](https://img.shields.io/badge/刷机-浏览器一键烧录-brightgreen.svg)](https://loudylan.github.io/MapPin-Box/)
[![Live Demo](https://img.shields.io/badge/界面-在线交互体验-blueviolet.svg)](https://loudylan.github.io/MapPin-Box/demo/)

[English](README.md) | **简体中文**

<br />

<img src="docs/mappin-box-preview.jpg" alt="MapPin-Box 网页预览，地图显示示例地点伦敦大本钟" width="840" />

</div>

---

## 为什么选择 MapPin-Box？

用一块 **微雪 ESP32-WROVER-E** 或 **ESP32-S3 N16R8**，在 iPhone 的 Safari 中打开 **[mappin.local](http://mappin.local/)**，搜索地点、地图确认并一键改位。WROVER-E 优先使用经典蓝牙 PAN（不占用手机蜂窝网络，且支持 iOS 27+ 免电脑无线开发者配对），Wi-Fi 热点保留为备用；ESP32-S3 使用 Wi-Fi 热点。

| 特性 | **MapPin-Box** | 付费桌面改位软件 | 电脑命令行 (`pymobiledevice3`) | 越狱插件 |
| --- | :---: | :---: | :---: | :---: |
| **免越狱** | ✅ | ✅ | ✅ | ❌ |
| **脱离电脑独立供电运行** | ✅ | ❌ | ❌ | ✅ |
| **经典蓝牙 PAN 连接** *(WROVER-E)* | ✅ | ❌ | ❌ | 不适用 |
| **iOS 27+ 免电脑无线开发者配对** | ✅ | ❌ | ❌ | 不适用 |
| **成本** | **约 ¥35–¥55** | 按月订阅 | 需要常连电脑 | 需特定旧系统 |
| **完全开源、密钥纯本地存储** | ✅ GPL-3.0 | ❌ 闭源 | ✅ | 参差不齐 |

---

## 硬件清单（BOM）

开发板需具备 **16 MB Flash + 8 MB PSRAM**：

| 开发板型号 | 连接方式 | iOS 27+ 无线配对 | 参考价 | 目标板型 |
| --- | --- | :---: | :---: | --- |
| **微雪 ESP32-WROVER-E (16MB/8MB)** *（推荐）* | **经典蓝牙 PAN**（主）+ Wi-Fi 热点（备） | ✅ 支持 | ~¥55 | `wrover-e` |
| **ESP32-S3 N16R8 开发板** | **Wi-Fi 热点**（支持配置上游 Wi-Fi 转发联网） | 需电脑 USB 首次接入 | ~¥35 | `esp32-s3` |

> 还没买板子？可以直接在浏览器体验 **[在线交互预览](https://loudylan.github.io/MapPin-Box/demo/)**。

---

## 60 秒快速上手

### 方式一：浏览器一键刷机（推荐，免装编译环境）

1. 用数据线将 **微雪 ESP32-WROVER-E** 或 **ESP32-S3 N16R8** 接入电脑（支持 macOS / Windows / Linux）。
2. 用 **Chrome** 或 **Edge** 打开 **[MapPin-Box 网页烧录器](https://loudylan.github.io/MapPin-Box/)**，选择板型并点击 **Install** 完成烧录。
3. **接入 iPhone**：
   - **WROVER-E + iOS 27 或更新版本（全程免电脑）**：
     1. 打开 iPhone 蜂窝数据、蓝牙和 **个人热点 → 允许其他人加入**，停留在 **设置 → 蓝牙**。
     2. 盒子未连接时长按板载 **`BOOT`** 约 3 秒开始扫描，在 iPhone 弹窗点击 **配对**。
     3. 开启 iPhone **开发者模式**，在 Safari 打开 **[http://mappin.local/](http://mappin.local/)** → **设置 → 使用帮助 → 接入新 iPhone → 开始开发者配对**，在 **设置 → 隐私与安全性 → 开发者模式** 下方选择盒子并输入六位码即可完成。
   - **ESP32-S3 或 iOS 17.4–26**：
     将解锁的 iPhone 和盒子同时用数据线接入电脑，运行一次跨平台接入助手：
     ```sh
     python3 -m venv .venv
     .venv/bin/python -m pip install -r requirements.txt
     .venv/bin/python mappin.py setup
     ```
4. 使用 Wi-Fi 模式时连接 **`MapPin-XXXX`**（初始密码 **`88888888`**）；蓝牙与 Wi-Fi 均在 Safari 打开 **[http://mappin.local/](http://mappin.local/)**（Wi-Fi 备用地址 `http://192.168.71.1/`）。网页支持 **中/英双语切换**。
5. 断开设备前，在网页点击 **恢复真实定位** 或短按板载 **`BOOT`**，并在苹果地图确认已恢复。长按 **`BOOT`** 约 3 秒可重用最近一次成功的地点。

> 手机重启或系统升级后若定位服务未就绪，把 iPhone 接电脑运行一次 `.venv/bin/python mappin.py prepare` 即可。

### 地图服务配置

国内可配置**高德地图**（自动精确转换 GCJ-02 / WGS84）或**天地图**，国外默认提供免 Key 的 **OpenStreetMap** 并支持配置 **Google 地图**。可在网页 **设置 → 地图服务** 修改；高德也支持在本机运行 `.venv/bin/python mappin.py amap --save` 保存一次后烧录时自动写入。

---

### 方式二：从源码编译

支持 macOS / Linux（需 Python 3.11+、[Rustup](https://rustup.rs/) 及 C 编译工具链）。ESP32-S3 使用 ESP-IDF v5.5.3；WROVER-E 的构建脚本固定到含经典蓝牙 PAN 的 ESP-IDF 提交。

```sh
git clone https://github.com/LouDylan/MapPin-Box.git
cd MapPin-Box

python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt

cargo install --locked espup
espup install
cargo install --locked ldproxy
cargo install --locked espflash --version 4.7.0
```

加载 `~/export-esp.sh`（或通过 `MAPPIN_ESP_ENV` 指定环境脚本，见 [Espressif 工具链说明](https://docs.espressif.com/projects/rust/book/getting-started/toolchain.html)）后执行：

```sh
# 编译并烧录微雪 ESP32-WROVER-E
.venv/bin/python mappin.py build --board wrover-e
.venv/bin/python mappin.py flash --board wrover-e

# 编译并烧录 ESP32-S3 N16R8
.venv/bin/python mappin.py build --board esp32-s3
.venv/bin/python mappin.py flash --board esp32-s3
```

macOS 用户仍可在 [`scripts/macos/`](scripts/macos/) 中直接双击对应的 `.command` 快捷入口。

---

## 本地预览、备份与测试

```sh
# 启动本地网页交互预览（访问 http://127.0.0.1:8765/）
.venv/bin/python mappin.py preview

# 运行全部单元测试（JS + Python + Rust）
node --test tests/*.test.mjs
.venv/bin/python -m unittest discover -s tests
cargo +stable test --locked --manifest-path firmware/model/Cargo.toml
```

完整备份（`.mappinbackup`，含 iPhone 配对资料、Wi-Fi 与地图凭证）可在 **设置 → 使用帮助** 导出（需长按板载 `BOOT` 物理确认），并通过 `.venv/bin/python mappin.py restore-backup <备份文件>` 恢复。

### 清理本地编译缓存

```sh
git clean -ndX -- firmware/target 'firmware/target-*' \
  tools/bluetooth-pan-probe/build tools/bluetooth-pan-probe/location/target \
  tools/usb-ncm-probe/build tools/usb-ncm-probe/location/target
```

确认路径后把 `-ndX` 改为 `-fdX` 执行清理。`build-output/` 中的固件和 `.private/` 中的本地资料会保留。

---

## 合规声明与许可证

本项目仅用于**本人设备的 iOS 应用开发、地理围栏/导航 QA 测试与隐私研究**，严格遵守 Apple 官方开发者模式与设备授权流程。

项目采用 **[GPL-3.0-only](LICENSE)** 开源协议。上游 Enigma 依赖说明见 [UPSTREAM.md](vendor/enigma/UPSTREAM.md)，前端第三方组件许可证见 [`firmware/licenses/`](firmware/licenses/)。
