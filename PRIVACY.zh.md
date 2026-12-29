[Русский](PRIVACY.md) · [English](PRIVACY.en.md) · [简体中文](PRIVACY.zh.md)

# AltFy 2.0.1 如何处理数据

服务商由你选择。VPN、订阅、DNS 和其他服务的运营方可能看到请求的 IP 地址、时间及其他网络数据。各方的数据保留规则可能不同。系统代理只对使用它的应用生效。

## 设备标识符

默认情况下，下载或刷新订阅时，AltFy 通过 X-HWID 请求头发送 Windows MachineGuid 的 SHA-256 哈希值。如果无法读取该值，则以本地应用目录路径或计算机名作为哈希输入。这个稳定的标识符可以关联多次请求。跨源重定向时不会转发该请求头。User-Agent 取决于所选客户端配置。

导入订阅前，可在「设置 → 安全」中关闭设备 HWID 发送功能。部分服务商要求提供 HWID。请勿在公开问题中发布 HWID、订阅链接、二维码或密钥。

## 本地存储

数据通常保存在 `%LOCALAPPDATA%\com.altfy.app`。

- vpn-state.json 保存订阅地址、服务器参数及密钥。telegram.dpapi 保存 Telegram 密钥。两者均使用当前用户的 Windows DPAPI 保护。读取旧版明文 VPN 文件时会自动迁移。以你的权限运行的程序仍可能访问这些数据。
- settings.json、DPI 状态、DNS 备份及 WebView2 存储可能以明文保存设置、应用、域名、所选服务器名称及参数。原系统代理设置暂存在当前用户的注册表中。
- .altfy 导出文件由 DPAPI 保护，包含常规设置、路由和自启动配置。恢复时必须使用同一个 Windows 用户配置文件。导出文件不包含 VPN 订阅、服务器密钥或 Telegram 密钥。
- 复制报告时，测试名称、状态和耗时会进入剪贴板。引擎日志可能含有地址，分享前请手动检查。

## 网络请求

- 导入和更新订阅时会使用输入的网址、重定向地址及服务器地址。建议使用 HTTPS。DNS 取决于模式和路由，可能使用本地 DNS 或 Cloudflare 1.1.1.1。
- 通过 www.cloudflare.com 和 one.one.one.one 查询 IP 和国家。未连接 VPN 时可能直连。VPN 测速默认开启，使用 speed.cloudflare.com。开启自动重连后，应用约每分钟及网络变更时通过代理访问上述 IP 查询地址，检测连接。
- 手动诊断会访问 Cloudflare、Telegram API、YouTube 和 Discord。DPI 策略测试还会使用 Google、YouTube、Discord 和 Cloudflare 的域名。可用性取决于网络。
- 组件、列表及版本信息来自 GitHub、Wintun、python.org 和 files.pythonhosted.org。AltFy 默认关闭自动检查更新。启用后会在启动时及每天访问 GitHub，安装前需征得同意。旗帜图标从本地加载。
- TG-WS 连接由 Flowseal 的第三方组件处理。启用局域网访问后，同一网络的其他设备可以使用本地代理。

## 删除数据

在 VPN 列表中删除订阅。若要彻底重置本地数据，请恢复网络设置、关闭自启动、从托盘退出程序，然后删除包含 WebView2 配置文件的数据目录和单独保存的备份。此操作不会删除第三方服务的日志。
