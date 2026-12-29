[Русский](README.md) · [English](README.en.md) · [简体中文](README.zh.md)

<div align="center">
  <img src="logo.png" width="100" alt="AltFy">

# AltFy

**在 Windows 上管理 VPN、DPI 绕过和 Telegram 代理**

[下载 Windows x64 版](https://github.com/onique-king/AltFy/releases/latest) · [Telegram](https://t.me/AltFyProject) · [更新日志](https://github.com/onique-king/AltFy/releases) · [报告问题](https://github.com/onique-king/AltFy/issues)

</div>

![AltFy 主界面](docs/screenshots/home.png)

| 选择服务器并测试延迟 | 外观和启动设置 |
| :---: | :---: |
| [![服务器列表](docs/screenshots/vpn.png)](docs/screenshots/vpn.png) | [![设置](docs/screenshots/settings.png)](docs/screenshots/settings.png) |

*截图中的服务器和延迟仅供参考。使用 VPN 需自备订阅或密钥。*

## 选择模式

| 模式 | 功能 |
| --- | --- |
| VPN | TUN 或系统代理、按应用分流、断网保护及自动重连。 |
| DPI | 自动选择 Zapret 和 ByeDPI 策略。单独使用此模式不会隐藏 IP。 |
| Telegram | 为 Telegram 提供本地 TG-WS 代理，无需启用全局 VPN。 |

## 快速入门

1. 普通安装请选择 EXE，使用 Windows Installer 请选择 MSI。只需下载一个文件。
2. 启动 AltFy。首次使用时客户端会下载所需的网络组件。
3. 打开「VPN → 添加订阅或密钥」。导入后测试所有服务器的延迟，选择服务器并连接。

再次启动 AltFy 会显示已有窗口，即使窗口已最小化到托盘。使用 TUN 和 Zapret 时，请确认以管理员身份重启，然后再次执行操作。可在「设置 → 安全」中结束管理员会话。

默认情况下，订阅服务商会收到设备 HWID。可在导入前前往「设置 → 安全」关闭发送功能。[隐私政策](PRIVACY.zh.md)

## 常见问题

### 选择 TUN 还是 Proxy？

TUN 通过虚拟网卡转发流量，需要管理员权限。需要断网保护或应用忽略系统代理时，请选择 TUN。Proxy 无需管理员权限。忽略 Windows 代理设置的程序可能直接联网。

### 程序崩溃后无法联网怎么办？

打开「设置 → 连接检查 → 连接诊断」。如果断网保护阻止了流量，请重新连接 VPN。使用「恢复网络」可以恢复原有代理和 DNS 设置，同时关闭 VPN、DPI 和断网保护。此后流量可能直接访问互联网。

### 如何在重新安装前备份设置？

打开「设置 → 设备与重置 → 设置备份 → 导出」。请在同一 Windows 用户配置文件中导入备份。订阅链接、VPN 密钥和 Telegram 密钥须另行保存。

### 如何验证 2.0.1 安装包？

在文件属性中查看 Windows Authenticode 签名，并与发布说明中的发布者核对。SignPath 申请仍在审核中。请将下载文件的哈希值与同一版本的 SHA256SUMS.txt 进行比较。

```powershell
Get-FileHash .\AltFy-x64-setup.exe -Algorithm SHA256
Get-FileHash .\AltFy-x64.msi -Algorithm SHA256
```

应用内更新还会单独验证 Ed25519 签名。

## 作者与支持

[onique-king](https://github.com/onique-king) 负责开发和维护 AltFy。关注 [@AltFyProject](https://t.me/AltFyProject) 获取更新和配置建议。

[提交问题](https://github.com/onique-king/AltFy/issues/new)时请注明 Windows 和 AltFy 版本、连接模式和复现步骤。请隐藏密钥、二维码、订阅链接和 HWID。

[Code signing policy](RELEASING.zh.md#code-signing-policy) · [构建](BUILD.zh.md) · [开发计划](ROADMAP.zh.md) · [MIT 许可证](LICENSE.zh.md) · [第三方组件](THIRD_PARTY.zh.md)
