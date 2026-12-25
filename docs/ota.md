# MapinBox 固件更新 · Firmware updates

## 使用

旧单槽设备需先用 USB 安装一次双槽版。先恢复真实定位并导出完整备份。在电脑上打开[网页烧录器](https://loudylan.github.io/MapinBox/#flasher)，升级时不要勾选 **Erase device**。

之后在 Safari 打开盒子控制页，进入「设置 → 系统信息 → 固件更新」。手机需要同时能访问盒子和互联网。先恢复真实定位并导出备份。再点「检查更新」，有新版时下载到手机。下载后请留在当前页，等其他操作完成，再确认安装。保持页面打开和盒子供电，重启后按需重新连接盒子热点或蓝牙。只有启动标识改变、板型和目标版本匹配且新版通过启动检查，页面才显示成功。若连接中断且结果未确认，重新连接并检查实际版本。

## Updating from iPhone

For an older board, restore real GPS, [back up](guide.md#back-up-and-restore) and install the dual-slot firmware once with the [web flasher](https://loudylan.github.io/MapinBox/#flasher). Leave **Erase device** unchecked.

On iPhone, stay connected to the board with internet access. Open **Settings → System → Firmware update** in Safari. Restore real GPS and back up first. Check for updates and download the signed release to your phone. Stay on this page and let other operations finish before choosing **Install and restart**. Leave the page open and keep the board powered. Reconnect to the hotspot or Bluetooth after restart. If the result is unclear, check the running version. Use the web flasher with a known working release for recovery.

## 发布与维护

- 如需命令行烧录，请用项目的 `mapinbox.py flash` 校验镜像并按分区写入。不要直接将 merged 文件写到 Flash 起始位置。
- 两板使用相同的 16 MiB 布局。保留原有 nvs、phy_init 和 userdata。原 factory 改为 ota_0，另加 otadata 和 ota_1。应用最大为较小槽的 `0x7b0000` 字节。新版 USB 清单独立写入引导区、ota_0 和 8192 字节全 FF 的 otadata。旧镜像仍使用原来两个写入段。USB 恢复默认核验设备实际分区表。
- 在 `firmware/Cargo.toml` 更新正式版号，按项目常规流程构建、打包两个板型。使用对应版本标签。签名脚本核对两份清单、镜像、拆分文件和内嵌应用描述符，再同时生成两份签名清单。CI 只在发布签名步骤使用 `MAPINBOX_OTA_SIGNING_KEY`。未配置时会警告，并保留 USB 发布。错误密钥会导致签名失败。
- 离线签名需要 Python 3.11+ 和 cryptography。使用 `python tools/sign_ota.py --release dist/release --key-file "$KEY_FILE"`，密钥格式为 PKCS#8 Ed25519 PEM，存放在仓库和发布目录之外。固件与 Pages 共用 `firmware/model/ota-public.hex`。更换信任公钥会影响已经安装的设备，需提前安排旧密钥签名的过渡版本或通过 USB 迁移。
- Pages 从发布的 merged 镜像提取应用，再核对签名、型号、布局、版本、长度和 SHA-256。只有匹配的 `ota-{board}.json` 才会发布。浏览器按固定路径 `https://loudylan.github.io/MapinBox/firmware/` 获取清单和 `mapinbox-{board}-v{version}-app.bin`。无有效清单时无法判断线上版本，不显示“已是最新”。
- 签名原文为 ASCII 行序列 `mapinbox-ota-v1\n{board}\n{layout}\n{version}\n{size}\n{sha256}\n`。布局为 `dual-16m-v1`，版本为三段十进制正式版，大小为十进制字节数，摘要和签名用小写十六进制。两个本地 POST 接口均要求受信控制连接。设备先验签，再于安装时独立复核签名、递增版本、镜像头和分区，流式写备用槽并计算摘要。写入失败、超时或校验失败不会切换启动槽。
- 启动后应用状态、无线网络和网页服务就绪，才确认待验证的镜像。启动报错会请求回退，待确认时重启也会触发引导程序回退。遇到无法恢复的启动故障可用 USB 回刷已知良好版本。实机发布前应在两种板型上检查首次迁移、断连与重试、失败启动回退、连续两次升级和配置留存。
