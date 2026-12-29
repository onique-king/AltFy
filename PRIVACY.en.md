[Русский](PRIVACY.md) · [English](PRIVACY.en.md) · [简体中文](PRIVACY.zh.md)

# How AltFy 2.0.1 handles data

You choose your providers. VPN operators, subscription servers, DNS providers and other services can see request IPs, times and other network data. Their retention policies vary. A system proxy covers only apps that use it.

## Device identifier

By default, subscription downloads and refreshes send X-HWID, a SHA-256 hash of the Windows MachineGuid. If unavailable, AltFy uses the local app directory path or computer name as the input. This stable identifier can link requests. AltFy omits it on cross-origin redirects. User-Agent depends on the selected client profile.

Before importing, open Settings → Security and disable device HWID sharing. Some providers require it. Keep identifiers, subscription URLs, QR codes and keys out of public issues.

## On this computer

The usual data folder is `%LOCALAPPDATA%\com.altfy.app`.

- vpn-state.json holds subscription URLs, server settings and keys. telegram.dpapi holds the Telegram secret. Both use Windows DPAPI for the current user. Legacy plaintext VPN files migrate on read. Programs running as you may access this information.
- settings.json, DPI state, DNS backups and WebView2 storage can contain preferences, apps, domains and selected server names and parameters in plain text. The current user's registry temporarily stores previous proxy settings.
- DPAPI-protected .altfy exports contain general settings, routes and startup preferences. Restore requires the same Windows profile. Exports exclude subscriptions, server keys and the Telegram secret.
- Copied reports put test names, status and timings on the clipboard. Engine logs can include addresses. Review them before sharing.

## Network requests

- Imports and refreshes use entered URLs, redirects and server addresses. Prefer HTTPS. DNS varies with mode and routing, including local DNS and Cloudflare 1.1.1.1.
- IP and country checks use www.cloudflare.com and one.one.one.one, potentially directly without VPN. VPN speed testing uses speed.cloudflare.com and is enabled by default. Auto-reconnect probes the IP check endpoints through the proxy roughly once a minute and on network changes.
- On-demand diagnostics contact Cloudflare, Telegram API, YouTube and Discord. DPI tests also use Google, YouTube, Discord and Cloudflare domains. Reachability varies by network.
- Components, lists and version information come from GitHub, Wintun, python.org and files.pythonhosted.org. Automatic AltFy update checks are off by default. When enabled they contact GitHub on startup and daily. Installation requires consent. Flags load locally.
- Flowseal's third-party component handles TG-WS connections. Enabling LAN exposes local proxies to other devices on the network.

## Removal

Delete the subscription in the VPN list. For a full local reset, restore network settings, disable startup, exit from the tray and remove the data directory including the WebView2 profile and any separate backups. External service logs are unaffected.
