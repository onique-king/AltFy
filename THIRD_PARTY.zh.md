[Русский](THIRD_PARTY.md) · [English](THIRD_PARTY.en.md) · [简体中文](THIRD_PARTY.zh.md)

# 第三方组件许可证

[MIT 许可证](LICENSE)适用于 AltFy 自有代码。[NOTICES.txt](NOTICES.txt) 收录 Windows x64 依赖项的版本和原始声明，包括 Rust 构建包、运行时 npm 包、字体及旗帜图标。安装依赖后运行 `node scripts/notices.mjs` 可重新生成。

| 组件 | 再分发条件 |
| --- | --- |
| React, Tauri 及 Rust 库 | 保留 NOTICES.txt 中适用的 MIT、BSD、ISC、Apache 等声明。对 Apache-2.0，保留已有的 NOTICE 并标明修改。 |
| Inter, JetBrains Mono, Noto Sans SC | SIL OFL 1.1。保留许可证及声明，不得单独出售字体，修改字体时须遵守保留字体名称的限制。 |
| [country-flag-icons 1.5.21](https://github.com/catamphetamine/country-flag-icons), [flag-icons 7.3.2](https://github.com/lipis/flag-icons) （联合国） | MIT。声明见 public/flags/LICENSE.txt。 |
| [sing-box](https://github.com/SagerNet/sing-box/blob/master/LICENSE) | GPL-3.0-or-later。分发二进制文件时须按 GPL 提供该版本的对应源码和许可证，注意项目名称和关联声明的规定。 |
| [Zapret / Flowseal](https://github.com/Flowseal/zapret-discord-youtube/blob/main/LICENSE.txt), [ByeDPI](https://github.com/hufrea/byedpi/blob/main/LICENSE), [TG-WS](https://github.com/Flowseal/tg-ws-proxy/blob/v1.12.0/LICENSE) | MIT。附上原始声明及许可文本。随附驱动程序另有许可证。 |
| [WinDivert](https://github.com/basil00/WinDivert) | LGPLv3 或 GPLv2。选择一项并遵守其条款，包括提供对应源码。 |
| [Wintun 0.14.1](https://www.wintun.net/) | 已签名的 DLL 遵循 ZIP 中的条款。重新打包前请查阅存档中的许可文本。 |
| [Python embedded](https://docs.python.org/3/license.html) 和 TG-WS 包 | Python 适用 PSF 许可及相关声明。分发前请检查 src-tauri/src/tg-runtime.lock 中各 wheel 的 LICENSE 和 METADATA。 httpx, httpcore — BSD-3-Clause. cryptography — Apache-2.0 / BSD-3-Clause. certifi — MPL-2.0. cffi, anyio, h11 — MIT. pycparser, idna — BSD. h2, hpack, hyperframe — MIT. sniffio — Apache-2.0 / MIT. typing_extensions — PSF. |

未修改的 MPL-2.0 包可按 NOTICES.txt 中的名称与版本从 [crates.io](https://crates.io/) 获取源码，例如 [selectors](https://crates.io/crates/selectors/0.38.0)。如修改 MPL 文件，请按 MPL 发布对应源码并告知获取方式。

安装包不含第三方网络引擎。客户端按需从供应商下载。请随安装包保留文档。制作镜像、替换组件或构建离线包时，请重新核对各存档和库的许可证。许可条款可能发生变化。
