[Русский](BUILD.md) · [English](BUILD.en.md) · [简体中文](BUILD.zh.md)

# Build from source

For Windows x64 install Git, Node.js 24 LTS with npm, Rust via rustup, Visual Studio Build Tools 2022 with Desktop development with C++, MSVC x64, the Windows SDK and WebView2 Runtime.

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

Installers appear in src-tauri/target/release/bundle/nsis and src-tauri/target/release/bundle/msi. Develop with `npm run tauri dev` without elevation. Use `npm run dev` for the frontend alone.

Tests require Windows DPAPI and localhost access. Three additional tests use local sing-box in src-tauri/target/ping-check and TG-WS archives in src-tauri/target/tg-runtime-test. With these files present, append `-- --include-ignored` to the test command.

[Signed updates](RELEASING.en.md) · [Licenses](THIRD_PARTY.en.md) · [Notices](NOTICES.txt)
