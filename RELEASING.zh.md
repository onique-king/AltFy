[Русский](RELEASING.md) · [English](RELEASING.en.md) · [简体中文](RELEASING.zh.md)

# Windows x64 更新发布

AltFy 验证版本号和安装包哈希值的 Ed25519 签名。Windows Authenticode 签名单独验证。

## Code signing policy

AltFy 已向 SignPath Foundation 提交申请，正在等待审核。请查阅各版本的签名说明。

- [onique-king](https://github.com/onique-king) 是仓库所有者及签名审批联系人。维护者须审核外部贡献。
- 仅签署由主分支已审核提交构建的 AltFy 安装包。每次请求都须单独批准。
- [隐私政策](PRIVACY.zh.md) · [第三方组件](THIRD_PARTY.zh.md)

## 配置 SignPath

1. 阅读[基金会条款](https://signpath.org/terms)，确认团队角色、多因素认证、许可及网络行为披露。[申请](https://signpath.org/apply)时说明 VPN、TUN、系统代理修改、Zapret、ByeDPI、Telegram 代理和外部组件下载，确认 DPI 功能是否符合要求。
2. 获批后公布作者、审核人和批准人，并添加“Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/)”。每次发布均附上 Code signing policy 链接。
3. 仅为 AltFy 开启 [GitHub 集成](https://docs.signpath.io/trusted-build-systems/github)。保护 main 和构建脚本，仅允许官方仓库 main 分支的 sign-windows.yml。ZIP 根目录须包含 AltFy_X.Y.Z_x64-setup.exe 和 AltFy_X.Y.Z_x64_en-US.msi。限定产品名为 AltFy、版本为本次发布版本。启用带时间戳的 Authenticode 并手动批准。不得为外部引擎签名。
4. GitHub 环境 `signpath` 仅允许 main。设置仅能提交请求的机密 `SIGNPATH_API_TOKEN`，并配置变量 `SIGNPATH_ORGANIZATION_ID`、`SIGNPATH_PROJECT_SLUG`、`SIGNPATH_SIGNING_POLICY_SLUG` 和 `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`。Ed25519 私钥和密码保留在发布者电脑上。
5. 该流程只为外层 EXE 和 MSI 签名。安装后的 altfy.exe 及下载组件须单独验证。SmartScreen 仍可能显示警告。

## 更新密钥

官方构建使用 src-tauri/update.pub，请勿覆盖 ALTFY_UPDATE_PUBLIC_KEY。私钥不得提交到 Git。请分别安全备份私钥和密码。仅有 DPAPI 密码备份无法迁移至另一台电脑。

若创建分支项目，请更改客户端和元数据中的仓库地址。在可信电脑上从机密存储设置 ALTFY_SIGN_PASSWORD，使用尚无密钥的账户执行一次 `node scripts/sign.mjs init`。首次构建前将输出的公钥写入 src-tauri/update.pub。原客户端会拒绝新密钥签发的更新。

## 构建和发布

1. 同步 package.json、Cargo.toml、tauri.conf.json、锁文件及 README 中的 X.Y.Z 版本号。运行测试、`npm audit` 和 `cargo audit --file src-tauri/Cargo.lock`。
2. 为 main 运行 Actions → Sign Windows installers → Run workflow。批准前核对提交 SHA 和请求内容。仅将该次运行的 signed-installers 解压至单独目录。验证两个签名，并在干净的 Windows 环境中测试全新安装和升级。
3. 在已核验提交的根目录运行 `./scripts/package-release.ps1 -SignedDirectory C:\path\to\signed-installers`。脚本检查发布者、时间戳、产品名称和版本，使用 Ed25519 签署最终 EXE 哈希值并创建 release/X.Y.Z，不会覆盖已有版本。
4. 使用 vX.Y.Z 标签创建正式 GitHub Release，保留原名上传全部四个文件。自动更新需要 AltFy-x64-setup.exe 和 AltFy-x64-setup.exe.sig。MSI 用于手动安装。
5. 检查 GitHub 发布信息和旧版客户端的更新提示。客户端将拒绝相同或更低版本以及签名无效的更新。
