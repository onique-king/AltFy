[Русский](THIRD_PARTY.md) · [English](THIRD_PARTY.en.md) · [简体中文](THIRD_PARTY.zh.md)

# Лицензии сторонних компонентов

MIT в LICENSE относится к собственному коду AltFy. В [NOTICES.txt](NOTICES.txt) приведены версии и тексты уведомлений для зависимостей Windows x64, включая сборочные Rust-пакеты, npm-зависимости приложения, шрифты и флаги. Для повторной генерации после установки зависимостей выполните `node scripts/notices.mjs`.

| Компонент | Условия распространения |
| --- | --- |
| React, Tauri и Rust-библиотеки | Сохраните уведомления MIT, BSD, ISC, Apache и прочие применимые тексты из NOTICES.txt. Для Apache-2.0 сохраняйте NOTICE при наличии и обозначайте изменения. |
| Inter, JetBrains Mono, Noto Sans SC | SIL OFL 1.1. Сохраните лицензию и уведомления. Не продавайте шрифты отдельно. Соблюдайте ограничения на зарезервированные названия для изменённых шрифтов. |
| [country-flag-icons 1.5.21](https://github.com/catamphetamine/country-flag-icons), [flag-icons 7.3.2](https://github.com/lipis/flag-icons) для UN | MIT, уведомления в public/flags/LICENSE.txt. |
| [sing-box](https://github.com/SagerNet/sing-box/blob/master/LICENSE) | GPL-3.0-or-later. При передаче бинарника выполните требования GPL к соответствующему исходному коду конкретной сборки и лицензии. Учитывайте оговорку о названии и связи с проектом. |
| [Zapret / Flowseal](https://github.com/Flowseal/zapret-discord-youtube/blob/main/LICENSE.txt), [ByeDPI](https://github.com/hufrea/byedpi/blob/main/LICENSE), [TG-WS](https://github.com/Flowseal/tg-ws-proxy/blob/v1.12.0/LICENSE) | MIT. При передаче приложите оригинальные уведомления и тексты. Вложенные драйверы имеют отдельные лицензии. |
| [WinDivert](https://github.com/basil00/WinDivert) | LGPLv3 либо GPLv2. Для передачи выберите вариант и выполните его условия, включая доступ к соответствующим исходникам. |
| [Wintun 0.14.1](https://www.wintun.net/) | Подписанная DLL поставляется на условиях из ZIP. Перед собственной перепаковкой отдельно проверьте текст из архива. |
| [Python embedded](https://docs.python.org/3/license.html) и пакеты TG-WS | PSF и уведомления Python. httpx и httpcore — BSD-3-Clause. cryptography — Apache-2.0 или BSD-3-Clause. certifi — MPL-2.0. cffi, anyio, h11 — MIT. pycparser, idna — BSD. h2, hpack и hyperframe — MIT. sniffio — Apache-2.0 либо MIT. typing_extensions — PSF. Сверяйте LICENSE и METADATA конкретных колёс из src-tauri/src/tg-runtime.lock перед их распространением. |

Исходные тексты неизменённых пакетов MPL-2.0 доступны на [crates.io](https://crates.io/) по именам и версиям из NOTICES.txt, например [selectors](https://crates.io/crates/selectors/0.38.0). Для изменённых файлов под MPL опубликуйте соответствующие исходники под MPL и сообщите, где их получить.

Установщик AltFy не включает сторонние сетевые ядра. Клиент загружает их с серверов поставщиков при использовании. Сохраняйте документы из комплекта AltFy вместе с установщиком. Если размещаете зеркала, меняете компоненты или собираете автономный комплект, повторно проверьте лицензии конкретных архивов и включённых библиотек. Условия зависимостей могут меняться.
