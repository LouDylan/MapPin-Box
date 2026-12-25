# MapinBox · 系统高德 / Shared AMap

启用后，新板打开国内地图就能用高德。已经保存个人 Key 的盒子继续直连高德。要改用系统服务，在「设置 → 地图服务」选择高德，点「改用系统高德」并确认清除个人凭证。若服务不可用，可切到「国外 → 开源地图」。

On enabled builds, a fresh board can use AMap immediately. A saved personal key takes priority and bypasses the Worker. To remove it, select AMap under **Settings → Maps**, tap **改用系统高德**, and confirm. You can always switch to **Global → OpenStreetMap**.

## 本地测试 / Local test

在仓库根目录运行。测试用的是模拟响应，不需要高德账户。要本地试接口，可在 `worker/.dev.vars` 中分别写入 `AMAP_JS_KEY` 和 `AMAP_SECURITY_CODE`，各用一个不同的 32 位假值。文件已加入忽略列表。

Run from the repository root. The tests use mocked responses. For a local smoke test, put two different dummy 32-character alphanumeric values in the ignored `worker/.dev.vars` file, one per line in `NAME=value` format. Use the names below.

```sh
node --test tests/amap-*.test.mjs
cd worker
npx wrangler@4 dev --local
```

在另一个终端验证公开 Key。去掉 Origin 应返回 403。假值只能验证接口，不能加载真实地图。

In another terminal, check that the response contains just the public key. Omitting Origin should return 403. Fake keys cannot load a real map.

```sh
curl -i -H 'Origin: http://mapinbox.local' http://localhost:8787/config
```

## 部署 / Deploy

在高德控制台创建专用的 Web 端（JS API）应用，核对可用范围和额度。建议单独申请新凭证，避免沿用曾写入旧固件或备份的密钥。进入 `worker/`，按提示登录并输入两项 [Cloudflare Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)。两个值都设好前，服务返回 503。

Create a dedicated AMap Web (JS API) application. Check its allowed use and quotas. Prefer fresh credentials if a previous key was saved on a board or in backups. Run the following from `worker/` and enter both [secrets](https://developers.cloudflare.com/workers/configuration/secrets/) at the prompts. The Worker returns 503 until both are set.

```sh
npx wrangler@4 login
npx wrangler@4 deploy
npx wrangler@4 secret put AMAP_JS_KEY
npx wrangler@4 secret put AMAP_SECURITY_CODE
```

回到项目根目录，按[编译说明](../docs/guide.zh-CN.md#从源码编译)准备环境，将示例域名换成部署输出的 HTTPS 地址，不带路径、端口或末尾斜杠。GitHub Actions 发版时设置同名仓库变量。固件构建只需要公开地址。

Back at the project root, follow the [build instructions](../docs/guide.md#build-from-source). Replace the placeholder with your deployed HTTPS origin, without a path, port or trailing slash. For GitHub releases, set the same repository variable. The build needs only this public origin.

```sh
export MAPINBOX_AMAP_ORIGIN=https://worker.example.test
.venv/bin/python mapinbox.py build --board esp32-s3
```

只有当盒子返回的地址完全匹配 `https://mapinbox.zapbird.com` 或 `https://mapinbox.zapbird.workers.dev` 时，网页才会使用两个官方入口。首次加载先访问前者。只有网络失败或 6 秒超时才尝试另一个入口一次。自建服务只在原地址重试。收到 HTTP 错误或无效配置时不重试。

The page uses both official endpoints only if the board returns exactly `https://mapinbox.zapbird.com` or `https://mapinbox.zapbird.workers.dev`. It starts with the first one and tries the other once on a network failure or a six-second timeout. Self-hosted deployments retry only their own origin. HTTP errors and invalid responses stop the request immediately.

高德 SDK 使用返回 Key 的同一入口作为 `serviceHost`。同页再次打开地图时优先沿用已绑定的入口。入口或 Key 变化时，请刷新页面。

The AMap SDK uses the origin that supplied the key for `serviceHost`. Reopening the map on the same page tries that origin first. Refresh the page if the origin or key changes.

停用时清空仓库变量或运行 `unset MAPINBOX_AMAP_ORIGIN`，再编译、刷机。想保留已存数据，请勿整片擦除。未启用服务的固件可自动导入本机高德配置，用 `flash --skip-amap` 跳过。已启用的固件会拒绝 USB 自动导入，仍可在网页保存独立个人 Key。

To disable the service, clear the repository variable or run `unset MAPINBOX_AMAP_ORIGIN`, rebuild and flash without erasing the device. Standalone builds can import a saved CLI profile unless you pass `flash --skip-amap`. Enabled builds skip automatic USB imports. You can still enter separate personal credentials on the local settings page.

## 请求和额度 / Requests and quotas

- `GET /config` 只返回公开 JS Key。浏览器按[高德安全密钥指南](https://lbs.amap.com/api/javascript-api-v2/guide/abc/jscode)设置 `serviceHost`。只转发 `GET /_AMapService/v3/log/init` 和 `GET /_AMapService/v3/place/text`，Worker 到高德时才加安全密钥。Cloudflare 和高德会处理初始化参数、搜索词及网络请求信息。Worker 不会收到配对记录或个人地图凭证。
- `GET /config` returns only the public JS key. The browser sets `serviceHost` before loading the SDK, following [AMap’s guide](https://lbs.amap.com/api/javascript-api-v2/guide/abc/jscode). Only the two GET routes above proxy initialization and place search to AMap. Cloudflare and AMap process request metadata and search terms. The Worker adds the security code upstream and receives no pairing records or personal map credentials.
- 只允许来自盒子本地网页的 Origin 或 JSONP Referer。请求头可以伪造。[限流](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)按 Cloudflare 节点近似计算，每分钟每 IP 60 次、每节点总计 600 次。请在高德控制台监控消耗、设置可用的额度和告警。
- Local Origin and JSONP Referer checks can be spoofed. [Rate limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) are approximate per Cloudflare location, at 60 requests per IP and 600 total per minute. They cannot cap worldwide usage or cost. Monitor usage and configure available quotas and alerts with AMap.
