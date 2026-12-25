# MapinBox

用一块 ESP32-S3，在 iPhone 的 Safari 里模拟定位，无需越狱。配对后，给板子供电就能用。

**[在线演示](https://loudylan.github.io/MapinBox/demo/?lang=zh) · [网页烧录器](https://loudylan.github.io/MapinBox/#flasher) · [使用指南](docs/guide.zh-CN.md) · [English](README.md)**

<a href="https://loudylan.github.io/MapinBox/demo/?lang=zh">
  <picture>
    <source media="(max-width: 600px)" srcset="site/iphone-zh.jpg">
    <img src="site/iphone-pair-zh.jpg" alt="iPhone 上的 MapinBox 演示，显示伦敦大本钟的模拟定位和恢复真实定位按钮">
  </picture>
</a>

还没买板子也能试用演示，手机的实际定位不会改变。

## 支持型号

| 开发板 | 参考价（仅板子） | iPhone 配对 | 日常连接 |
| --- | --- | --- | --- |
| **ESP32-S3 N16R8**（推荐） | 约 35 元 | iOS 17.4 起，USB | Wi-Fi |
| **微雪 ESP32-WROVER-E** | 约 55 元 | iOS 17.4 起，USB。iOS 27 起也可无线配对 | 蓝牙 PAN 或 Wi-Fi |

两款都需要 16 MB Flash 和 8 MB PSRAM。[查看 iPhone 和 iOS 实测记录](docs/compatibility.md)

## 快速开始

用电脑上的 Chrome 或 Edge 打开[网页烧录器](https://loudylan.github.io/MapinBox/#flasher)，插上 ESP32-S3，选好板型后烧录。完成后点「配对 iPhone」，下载并打开配对助手。用另一根 USB 数据线接上 iPhone，按提示信任电脑、开启开发者模式并完成配对。

拔下手机数据线，保持板子供电。iPhone 连接 **MapinBox-XXXX**（初始密码 **88888888**），在 Safari 打开 [mapinbox.local](http://mapinbox.local/)，选好地点后点「定位到这里」。用完点「恢复真实定位」，在苹果地图确认后再断电。
