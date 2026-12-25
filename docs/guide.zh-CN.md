# MapinBox 使用指南

[项目首页](../README.zh-CN.md) · [支持与实测](compatibility.md) · [English](guide.md)

## 烧录与升级

首次使用需要一台联网的电脑和两根 USB 数据线。用手机打开网页烧录器时，点「复制刷机链接」，再到电脑上打开。

旧固件需要先用电脑通过 USB 升级一次。以后在盒子的「设置 → 系统信息 → 固件更新」点「检查更新」。更新前先恢复真实定位并备份。有适用的签名版本时，点「下载到手机」，留在当前页面，下载完成后点「确认安装并重启」。请保持供电，重启后重新连接盒子并核对版本。更新会保留配对、网络设置和常用地点。

[固件更新与恢复说明](ota.md)

### 用电脑烧录

1. 如果是升级，先[导出完整备份](#备份与恢复)，留好原来的固件。
2. 用能传数据的 USB 线把开发板接到电脑，在桌面版 **Chrome 或 Edge** 打开[网页烧录器](https://loudylan.github.io/MapinBox/#flasher)。
3. 选对板型，点「一键烧录 MapinBox 固件」，选择开发板的串口。
4. **升级时不要勾选「Erase device」，直接点「Next」。** 整片擦除会删除设置和蓝牙配对。板子重启后保持供电。

如果页面还没有对应板型的镜像，可以去[发布页](https://github.com/LouDylan/MapinBox/releases)下载，或[从源码编译](#从源码编译)。两种板子的固件不能混用。

## 配对 iPhone

1. 看到 **Installation complete!** 后，关闭烧录弹窗。已经刷好固件的用户可以直接打开[配对 iPhone](https://loudylan.github.io/MapinBox/#pairing)。
2. 选电脑系统，下载配对助手，解压后打开 **MapinBox Pairing**。Mac 可在苹果菜单 →「关于本机」查看芯片。Windows 需要「Apple 设备」提供的 USB 驱动，请完整解压再双击应用。
3. 用 USB 连接盒子和解锁的 iPhone。只保留要配对的两台设备。点「开始检查盒子」，核对板型、固件和配对状态。若助手无法确认盒子身份，请先升级固件。
4. 点「确认盒子，准备手机」。在 iPhone 上信任电脑，按提示打开「设置 → 隐私与安全性 → 开发者模式」。如果找不到开关，点助手里的「看不到开关？在手机上显示」。重启后解锁并确认开启，再点「重新检查」。
5. 首次准备可能需要联网下载开发者镜像。换手机前先让旧手机恢复真实定位。确认无误后授权写入，等助手显示「iPhone 已配对」。

配对助手只在本机浏览器中运行，不会把配对资料传给网页烧录器或地图服务。电脑保留本地信任和配对记录。请使用自己的电脑。关闭页面后，重新打开应用即可开始新会话。Windows 包未签名，Mac 包未公证，如系统拦截，请先核对[发布信息](https://github.com/LouDylan/MapinBox/releases)，保留系统安全保护。

助手显示「iPhone 已配对」后，拔掉 iPhone 的数据线，保持盒子供电。手机加入 **`MapinBox-XXXX`**，初始密码是 **`88888888`**。改过热点名称或密码的，继续用自己的设置。首次连接后，建议在「设置 → Wi-Fi 连接」里修改默认密码。

<details>
<summary>WROVER-E 无线配对（仅限 iOS 27 及以上版本）</summary>

先让手机和盒子通过蓝牙连上，再授权盒子使用 iPhone 的开发者定位服务。

1. 在 iPhone 的「设置 → 隐私与安全性 → 开发者模式」中开启开发者模式。按提示重启并确认。打开蜂窝数据、蓝牙和「个人热点 → 允许其他人加入」。
2. 让 iPhone 停在「设置 → 蓝牙」。盒子没有蓝牙连接、也没有设备连着它的 Wi-Fi 热点时，长按 **BOOT 约 3 秒**，在 iPhone 上接受配对请求。
3. 通过蓝牙连接，在 Safari 打开 [http://mapinbox.local/](http://mapinbox.local/)，进入「设置 → 使用帮助 → 接入新 iPhone」，点「开始开发者配对」。
4. 回到 iPhone 的「开发者模式」页面，在下方找到网页显示的盒子名称，点「配对」。切回 Safari 查看六位验证码，填到 iPhone 的配对窗口里。等网页显示「配对已完成」。

如果看到「打开蓝牙页面」，点它切换到蓝牙连接。只有通过蓝牙打开网页，才会显示开发者配对按钮。

</details>

## 设置与恢复定位

1. 保持手机解锁，在 Safari 打开 [http://mapinbox.local/](http://mapinbox.local/)。连着盒子热点时，也可以直接打开 [http://192.168.71.1/](http://192.168.71.1/)。
2. 搜地名、点地图，或从「常用地点」「最近使用」里选一个。空心图钉表示「待确认」。核对地点后，点「定位到这里」。没网时点「离线选点」。
3. 等图钉变成实心，页面显示「已设置」和地点名称，打开**苹果地图**核对定位蓝点，再测试自己的应用。
4. 测完点「恢复真实定位」，或短按 **BOOT**。等页面显示「已恢复」，**在苹果地图确认回到实际位置后再断电**。按 RST 重启盒子不会发送恢复指令。

**没有网络怎么办？** 保持手机与盒子连接，点「离线选点」。从常用地点、最近地点或示例里选一个，核对地名后点「定位到这里」。预览不会修改定位，也不会自动收藏。联网时，搜索地名或在地图上选点，点「收藏」就能留到下次离线使用。Google 地点需要联网。点「返回在线地图」会回到原先选的地图。

常用地点最多收藏 **20 个**，「最近使用」保留 **6 个**。连接期间长按 **BOOT 约 3 秒**，可以重用上次成功设置的地点。Google 地点只能在本次设置后 10 分钟内重用，超时或重启后需要在网页上联网重新选择。

**想用高德地图？** 在「设置 → 地图服务」看到「系统高德」，就可以直接使用。地图初始化和搜索会经过 [Cloudflare Worker](../worker/README.md)。盒子里已有的个人 Key 优先使用，直接连接高德。想清除个人凭证，点「改用系统高德」并确认。如果手机能上网但高德不可用，可以切到「国外 → 开源地图」，无需 Key。

## 常见问题

| 遇到的情况 | 可以这样处理 |
| --- | --- |
| Safari 打不开网页 | 检查蓝牙或热点连接，输入含 `http://` 的完整地址。连着盒子热点时试试上面的数字地址。 |
| 热点显示「无互联网连接」 | 热点用于本地控制。手机保留蜂窝数据来加载地图和搜索结果。可选的 2.4 GHz 上游 Wi-Fi 供盒子自己联网。 |
| 地图提示缺少 Key | 在「设置 → 地图服务」中，国内可选高德地图或天地图，国外可选开源地图或 Google 地图。未启用系统高德的固件需要个人 Web 端 JS API Key 和安全密钥。 |
| iPhone 重启或升级后无法定位 | 用 USB 连接解锁的手机，在配对助手里选择「仅修复重启后的手机服务」。无需连接盒子，原有配对会保留。 |
| 找不到开发板串口 | 关闭烧录弹窗和串口工具，检查数据线和 UART 接口，只连接一块板子。 |
| 状态灯是什么意思 | 蓝灯提示连接状态，紫灯表示正在执行，绿灯常亮表示已设置模拟定位，白灯闪两次表示已恢复。完整说明在「设置 → 使用帮助」。 |

## 备份与恢复

只想保存常用地点，可以到「设置 → 地图服务」导出收藏 JSON。要备份整个盒子，打开「设置 → 使用帮助 → 完整备份」，点「导出完整备份」。在 **45 秒**内按住 **BOOT 至少 6 秒**，等网页提示后再点「保存备份文件」。

`.mapinboxbackup` 只备份 `userdata` 分区，包含**未加密**的开发者配对资料、Wi-Fi 密码、地图密钥和地点记录。请妥善保管。系统蓝牙绑定保存在另一个分区，备份里没有这部分数据。

升级或回退时，请用网页烧录器或 `mapinbox.py flash --image`。网页烧录时保持「Erase device」未勾选，和命令行工具一样跳过数据分区。用第三方工具从地址 0 直接写入合并镜像可能清掉蓝牙绑定。旧版整片镜像还可能覆盖全部用户配置。

恢复时先准备[命令行工具](#命令行工具)，把目标板接到电脑，把下面的示例路径换成自己的文件路径。确认串口后再按提示覆盖用户数据。恢复工具也能读取早期格式的备份。

```sh
.venv/bin/python mapinbox.py restore-backup /path/to/board.mapinboxbackup
```

## 命令行工具

以下步骤仅供从源码运行、开发或恢复备份时使用。请准备 Python 3.11 或更新版本。已下载源码的用户可在项目根目录从第三行开始。最后的 setup 命令只在需要通过命令行配对时运行。

```sh
git clone https://github.com/LouDylan/MapinBox.git
cd MapinBox
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python mapinbox.py setup
```

Windows 下把 `python3` 换成 `py -3`，把 `.venv/bin/python` 换成 `.venv\Scripts\python.exe`。macOS 装完依赖后，也可以双击[接入新iPhone.command](../scripts/macos/接入新iPhone.command)。

按提示在 iPhone 上点「信任此电脑」，开启开发者模式，核对助手显示的手机。最后一步按回车会替换盒子里的配对资料，输入 `q` 可以退出。换手机前，先让旧手机恢复真实定位。

## 从源码编译

在 macOS 或 Linux 上安装 [rustup](https://rustup.rs/) 和 C 编译工具（Xcode 命令行工具或 `build-essential`），再按[命令行工具](#命令行工具)准备环境。S3 使用 ESP-IDF v5.5.3，WROVER-E 使用固定版本的 ESP-IDF 来支持经典蓝牙 PAN。

```sh
cargo install --locked espup
espup install
cargo install --locked ldproxy
cargo install --locked espflash --version 4.7.0
source tools/esp-env.sh
```

脚本默认加载 `~/export-esp.sh`，也可以用 `MAPINBOX_ESP_ENV` 指定路径。下面两组命令只执行自己板型对应的那一组。

```sh
# ESP32-S3
.venv/bin/python mapinbox.py build --board esp32-s3
.venv/bin/python mapinbox.py flash --board esp32-s3

# WROVER-E
.venv/bin/python mapinbox.py build --board wrover-e
.venv/bin/python mapinbox.py flash --board wrover-e
```

<details>
<summary>更多命令和 macOS 快捷入口</summary>

在 `.venv/bin/python mapinbox.py` 后面加以下命令即可。[macOS 快捷脚本](../scripts/macos/)使用同一套项目环境。

| 命令 | 用途 |
| --- | --- |
| `setup --check` | 检查 USB 设备识别情况，不打开盒子串口 |
| `provision` | 将已有的本机 iPhone 配对资料导入盒子 |
| `amap --save` | 在电脑上保存个人高德配置。只有未启用系统高德的固件会自动导入，使用 `flash --skip-amap` 可跳过 |
| `flash --board esp32-s3 --image <文件>` | 用 esptool 写入对应的合并镜像 |
| `monitor` | 将串口输出记录到 `board-runtime.log` |
| `package` | 生成合并镜像、网页烧录清单和 SHA-256 校验值 |

</details>

## 参与开发

[固件](../firmware/)提供 Safari 控制页面，在开发板与 iPhone 之间建立 CoreDevice 隧道，通过 RSD 发现开发者服务，再调用 DVT LocationSimulation。[Rust 数据模型](../firmware/model/)可以在电脑上直接测试。[网页烧录器与演示](../site/)复用固件页面。[经典蓝牙 PAN](../tools/bluetooth-pan-probe/) 和 [USB NCM](../tools/usb-ncm-probe/) 的实验版本单独存放。

```sh
.venv/bin/python mapinbox.py preview
# 打开 http://127.0.0.1:8765/，预览结束后按 Ctrl+C，再运行测试
node --test tests/*.test.mjs
.venv/bin/python -m unittest discover -s tests
cargo +stable test --locked --manifest-path firmware/model/Cargo.toml
```

提交修改前可以对照[实机检查清单](../CONTRIBUTING.md#hardware-checks-before-release)。报告问题时请附上板型、iOS 版本和复现步骤，先清理日志里的个人信息。安全问题请参考[安全报告指南](../SECURITY.md)。后续计划包括 GPX 路线回放、虚拟摇杆、可打印外壳和更多开发板配置。

<details>
<summary>查看可清理的编译缓存</summary>

```sh
git clean -ndX -- firmware/target 'firmware/target-*' \
  tools/bluetooth-pan-probe/build tools/bluetooth-pan-probe/location/target \
  tools/usb-ncm-probe/build tools/usb-ncm-probe/location/target
```

先核对清单，把 `-ndX` 改为 `-fdX` 后才会删除所列缓存。这些路径不会覆盖 `build-output/` 或 `.private/`。

</details>

## 使用范围与许可证

请在自己的设备上用于 iOS 应用开发、地理围栏与导航测试或隐私研究。使用时需要开启开发者模式并在手机上确认授权。地图服务商会收到地图加载和地点搜索请求。

本版本的 MapinBox 项目代码采用 [MIT 许可证](../LICENSE)。历史版本沿用各自发布时附带的许可条款。感谢历次贡献者，以及 [idevice](https://github.com/jkcoxson/idevice)、[esp-idf-svc](https://github.com/esp-rs/esp-idf)、[pymobiledevice3](https://github.com/doronz88/pymobiledevice3) 和 [MapLibre GL JS](https://maplibre.org/) 的维护者。第三方组件保留各自的许可，详见[固件内置声明](../firmware/src/assets/licenses.txt)和[前端组件许可证](../firmware/licenses/)。

桌面配对助手包含 GPL-3.0-or-later 的 pymobiledevice3，分发包按 GPL-3.0-or-later 提供。详见[第三方许可、源码和打包说明](../pairing/THIRD-PARTY.md)。
