[Русский](THIRD_PARTY.md) · [English](THIRD_PARTY.en.md) · [简体中文](THIRD_PARTY.zh.md)

# Third-party licenses

The [MIT license](LICENSE) covers AltFy’s own code. [NOTICES.txt](NOTICES.txt) lists versions and original notices for Windows x64 dependencies including Rust build crates, runtime npm packages, fonts and flags. Run `node scripts/notices.mjs` after installing dependencies to regenerate it.

| Component | Redistribution terms |
| --- | --- |
| React, Tauri and Rust libraries | Keep applicable MIT, BSD, ISC, Apache and other notices in NOTICES.txt. Retain any Apache-2.0 NOTICE and mark changes. |
| Inter, JetBrains Mono, Noto Sans SC | SIL OFL 1.1. Keep the license and notices. Do not sell fonts separately. Respect reserved font names when modifying fonts. |
| [country-flag-icons 1.5.21](https://github.com/catamphetamine/country-flag-icons), [flag-icons 7.3.2](https://github.com/lipis/flag-icons) for UN | MIT. See public/flags/LICENSE.txt. |
| [sing-box](https://github.com/SagerNet/sing-box/blob/master/LICENSE) | GPL-3.0-or-later. When distributing binaries, meet the GPL requirements for corresponding source and license for the exact build. Observe the naming and affiliation clause. |
| [Zapret / Flowseal](https://github.com/Flowseal/zapret-discord-youtube/blob/main/LICENSE.txt), [ByeDPI](https://github.com/hufrea/byedpi/blob/main/LICENSE), [TG-WS](https://github.com/Flowseal/tg-ws-proxy/blob/v1.12.0/LICENSE) | MIT. Include original notices and terms. Bundled drivers have separate licenses. |
| [WinDivert](https://github.com/basil00/WinDivert) | LGPLv3 or GPLv2. Choose and follow one option, including access to corresponding source. |
| [Wintun 0.14.1](https://www.wintun.net/) | The signed DLL is subject to the terms in its ZIP. Review the archive before repackaging. |
| [Python embedded](https://docs.python.org/3/license.html) and TG-WS packages | Python uses PSF terms and Python notices. Check LICENSE and METADATA for each wheel in src-tauri/src/tg-runtime.lock before redistribution. httpx, httpcore — BSD-3-Clause. cryptography — Apache-2.0 / BSD-3-Clause. certifi — MPL-2.0. cffi, anyio, h11 — MIT. pycparser, idna — BSD. h2, hpack, hyperframe — MIT. sniffio — Apache-2.0 / MIT. typing_extensions — PSF. |

Find unmodified MPL-2.0 sources on [crates.io](https://crates.io/) by name and version from NOTICES.txt, for example [selectors](https://crates.io/crates/selectors/0.38.0). Publish corresponding source for modified MPL files under MPL and state where to get it.

The installer excludes third-party network engines. The client downloads them from suppliers on demand. Keep the accompanying documents with the installer. Recheck archive and library licenses before mirroring, changing components or building an offline package. Terms may change.
