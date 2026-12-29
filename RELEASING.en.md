[Русский](RELEASING.md) · [English](RELEASING.en.md) · [简体中文](RELEASING.zh.md)

# Windows x64 updates

AltFy checks an Ed25519 signature over the version and installer hash. Windows Authenticode is verified separately.

## Code signing policy

AltFy has applied to SignPath Foundation. Approval is pending. Check the signing status in each release.

- [onique-king](https://github.com/onique-king) owns the repository and coordinates approval. A maintainer must review outside contributions.
- Only sign AltFy installers built from a reviewed commit on main. Approve each request individually.
- [Privacy](PRIVACY.en.md) · [Third-party components](THIRD_PARTY.en.md)

## Set up SignPath

1. Review the [terms](https://signpath.org/terms), team roles, MFA, licenses and network disclosures. The [application](https://signpath.org/apply) should describe VPN, TUN, proxy changes, Zapret, ByeDPI, Telegram Proxy and external downloads. Confirm eligibility for DPI features.
2. After approval, document the authors, reviewers and approvers. Add “Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/)”. Link to Code signing policy from each release.
3. Enable [GitHub integration](https://docs.signpath.io/trusted-build-systems/github) only for AltFy. Protect main and build scripts. Allow only sign-windows.yml on main in the official repository. Configure two ZIP root files, AltFy_X.Y.Z_x64-setup.exe and AltFy_X.Y.Z_x64_en-US.msi. Require product AltFy and the release version. Use timestamped Authenticode and manual approval. Exclude other projects' engines.
4. Restrict the GitHub environment `signpath` to main. Add a submission-only secret `SIGNPATH_API_TOKEN` and variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG` and `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`. Keep Ed25519 credentials on the release owner's PC.
5. This signs the outer EXE and MSI only. The installed altfy.exe and downloads need separate checks. SmartScreen warnings may still appear.

## Update key

Keep src-tauri/update.pub unchanged for official builds. Do not override ALTFY_UPDATE_PUBLIC_KEY. Keep the private key out of Git. Back up the key and password securely and separately. A DPAPI password backup alone is not portable.

For a fork, change the repository in the client and metadata. On a trusted computer, supply ALTFY_SIGN_PASSWORD from a secret store and run `node scripts/sign.mjs init` once in a profile without a key. Save the printed public key to src-tauri/update.pub before building. Existing clients reject updates from another key.

## Build and publish

1. Synchronize X.Y.Z in package.json, Cargo.toml, tauri.conf.json, lock files and README. Run tests, `npm audit` and `cargo audit --file src-tauri/Cargo.lock`.
2. Run Actions → Sign Windows installers → Run workflow on main. Check the commit SHA and request before approval. Extract only signed-installers from that run to a separate directory. Verify both signatures and test fresh installation and upgrade on clean Windows.
3. From the verified commit run `./scripts/package-release.ps1 -SignedDirectory C:\path\to\signed-installers`. It checks publisher, timestamp, name and version, signs the final EXE hash using Ed25519 and creates release/X.Y.Z without overwriting prior releases.
4. Create a regular GitHub release tagged vX.Y.Z. Attach all four files unchanged. AltFy-x64-setup.exe and AltFy-x64-setup.exe.sig are required for updates. MSI is for manual installation.
5. Verify the GitHub release and update notification in the previous client. Older or equal versions and incorrect signatures are rejected.
