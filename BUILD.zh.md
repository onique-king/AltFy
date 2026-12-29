[Русский](BUILD.md) · [English](BUILD.en.md) · [简体中文](BUILD.zh.md)

# 从源代码构建

Windows x64 需要 Git、带 npm 的 Node.js 24 LTS、通过 rustup 安装的 Rust、包含「使用 C++ 的桌面开发」的 Visual Studio Build Tools 2022、MSVC x64、Windows SDK 和 WebView2 Runtime。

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

安装包位于 src-tauri/target/release/bundle/nsis 和 src-tauri/target/release/bundle/msi。开发时请以普通权限运行 `npm run tauri dev`。只启动前端可使用 `npm run dev`。

测试需要 Windows DPAPI 和本机回环网络访问权限。另有三项测试依赖 src-tauri/target/ping-check 中的 sing-box 和 src-tauri/target/tg-runtime-test 中的 TG-WS 压缩包。准备好这些文件后，在测试命令末尾添加 `-- --include-ignored`。

[签名更新](RELEASING.zh.md) · [组件许可](THIRD_PARTY.zh.md) · [声明](NOTICES.txt)
