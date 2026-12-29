[Русский](BUILD.md) · [English](BUILD.en.md) · [简体中文](BUILD.zh.md)

# Сборка из исходников

Для Windows x64 нужны Git, Node.js 24 LTS с npm, Rust через rustup, Visual Studio Build Tools 2022 с пакетом «Разработка классических приложений на C++», MSVC x64, Windows SDK и WebView2 Runtime.

```powershell
git clone https://github.com/onique-king/AltFy.git
Set-Location AltFy
rustup toolchain install stable-x86_64-pc-windows-msvc
rustup override set stable-x86_64-pc-windows-msvc
npm ci
cargo fetch --locked --target x86_64-pc-windows-msvc --manifest-path src-tauri/Cargo.toml
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
node scripts/notices.mjs
npm run tauri build -- --bundles nsis,msi
```

Установщики появятся в `src-tauri/target/release/bundle/nsis` и `src-tauri/target/release/bundle/msi`. Для разработки запускайте `npm run tauri dev` без повышения прав. Команда `npm run dev` запускает только интерфейс.

Тестам нужны Windows DPAPI и доступ к localhost. Три дополнительных теста используют локальный sing-box в `src-tauri/target/ping-check` и архивы TG-WS в `src-tauri/target/tg-runtime-test`. При их наличии добавьте к команде тестов `-- --include-ignored`.

[Подготовка подписанного обновления](RELEASING.md) · [Лицензии компонентов](THIRD_PARTY.md) · [Уведомления](NOTICES.txt)
