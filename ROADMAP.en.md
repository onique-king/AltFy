[Русский](ROADMAP.md) · [English](ROADMAP.en.md) · [简体中文](ROADMAP.zh.md)

# AltFy roadmap

## 2.0.1 · Connections and processes

- [x] Ask for elevation on manual TUN and Zapret starts. Keep Proxy connected if switching to TUN is cancelled.
- [x] Show current privileges under Security. End an elevated session by exiting AltFy.
- [x] Reopen the existing window on a second launch. Keep startup in the tray quiet.
- [x] Reuse the active ByeDPI process and stop it when AltFy exits.
- [x] Run DPAPI, local TCP, subscription redirect and process lifecycle tests on Windows.
- [ ] Verify UAC, cancellation, startup and connection recovery on a standard Windows account.

## Windows service

- [ ] Isolate privileged operations and restrict commands and components to a protected location.
- [ ] Install the service and revoke access without restarting the interface.

## 2.0.1 · Windows installers

- [x] Add a graphite NSIS header, AltFy artwork, a planet and accent styling for installation and removal.
- [x] Offer Russian, English and Simplified Chinese, destination selection, a shortcut and launch after setup.
- [x] Keep the standard MSI pages with an AltFy icon and banner.
- [ ] On Windows 10 and 11 test fresh installs, updates from 2.0.0, cancellation, removal, settings retention, hashes and update signatures.
