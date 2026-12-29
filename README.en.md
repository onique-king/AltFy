[Русский](README.md) · [English](README.en.md) · [简体中文](README.zh.md)

<div align="center">
  <img src="logo.png" width="100" alt="AltFy">

# AltFy

**VPN, DPI circumvention and a Telegram proxy for Windows**

[Download for Windows x64](https://github.com/onique-king/AltFy/releases/latest) · [Telegram](https://t.me/AltFyProject) · [Release notes](https://github.com/onique-king/AltFy/releases) · [Report an issue](https://github.com/onique-king/AltFy/issues)

</div>

![AltFy home screen](docs/screenshots/home.png)

| Server selection and latency | Appearance and startup |
| :---: | :---: |
| [![Servers](docs/screenshots/vpn.png)](docs/screenshots/vpn.png) | [![Settings](docs/screenshots/settings.png)](docs/screenshots/settings.png) |

*Servers and latency values are examples. Bring your own VPN subscription or key.*

## Choose a mode

| Mode | Features |
| --- | --- |
| VPN | TUN or Windows proxy, per-app routing, Kill Switch and automatic reconnection. |
| DPI | Automatic strategy selection for Zapret and ByeDPI. This alone does not hide your IP. |
| Telegram | Local TG-WS proxy for Telegram without a system-wide VPN. |

## Get started

1. Choose the EXE for a standard installation or the MSI for Windows Installer. You only need one.
2. Launch AltFy. The client downloads networking components on first use.
3. Open VPN → Add subscription or key. After importing, ping all servers, select one and connect.

Launching AltFy again brings back the existing window, even from the tray. For TUN and Zapret, approve the administrator restart and repeat the action. End the session under **Settings → Security**.

The subscription provider receives your HWID by default. Disable sharing under Settings → Security before importing if needed. [Privacy](PRIVACY.en.md)

## FAQ

### TUN or Proxy?

TUN routes traffic through a virtual adapter and requires administrator access. Use it for Kill Switch or apps that ignore the Windows proxy. Proxy runs without elevation. Apps that ignore system proxy settings can connect directly.

### Lost connectivity after a crash?

Open Settings → Connection check → Connection diagnostics. If Kill Switch is blocking traffic, reconnect the VPN. Network recovery restores previous proxy and DNS settings, disconnects VPN and DPI and releases Kill Switch. Traffic can then go directly to the internet.

### How do I back up settings?

Go to Settings → Device and reset → Settings backup → Export. Import the file under the same Windows profile. Save subscriptions, VPN keys and the Telegram secret separately.

### How do I verify installer 2.0.1?

Check Windows Authenticode in file properties and compare the publisher with the release notes. The SignPath application is pending. Compare the hash of your download with SHA256SUMS.txt from the same release.

```powershell
Get-FileHash .\AltFy-x64-setup.exe -Algorithm SHA256
Get-FileHash .\AltFy-x64.msi -Algorithm SHA256
```

In-app updates use a separate Ed25519 signature.

## Author and support

[onique-king](https://github.com/onique-king) develops and maintains AltFy. Follow [@AltFyProject](https://t.me/AltFyProject) for tips and updates.

[Open an issue](https://github.com/onique-king/AltFy/issues/new) with your Windows and AltFy versions, connection mode and steps to reproduce. Remove keys, QR codes, subscription links and HWID.

[Code signing policy](RELEASING.en.md#code-signing-policy) · [Build](BUILD.en.md) · [Roadmap](ROADMAP.en.md) · [MIT license](LICENSE) · [Third-party components](THIRD_PARTY.en.md)
