use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};

const MAX_DOWNLOAD: u64 = 200 * 1024 * 1024;
const MAX_FILE: u64 = 100 * 1024 * 1024;

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    assets: Vec<Asset>,
}
#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    digest: Option<String>,
    size: u64,
}

fn progress(app: &AppHandle, name: &str, message: &str, done: bool) {
    let _ = app.emit(
        "download-progress",
        serde_json::json!({ "name": name, "message": message, "done": done }),
    );
}

fn writable_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let local = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("binaries");
    let program = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.join("binaries")));
    for dir in std::iter::once(local).chain(program) {
        if fs::create_dir_all(&dir).is_ok() && tempfile::tempfile_in(&dir).is_ok() {
            return Ok(dir);
        }
    }
    Err("Нет доступной для записи папки binaries".into())
}

fn zapret_complete(exe: &Path) -> bool {
    let Some(dir) = exe.parent() else {
        return false;
    };
    let root = if dir
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("bin"))
    {
        dir.parent().unwrap_or(dir)
    } else {
        dir
    };
    exe.is_file()
        && root.join("bin").join("WinDivert.dll").is_file()
        && root.join("bin").join("WinDivert64.sys").is_file()
        && root.join("bin").join("cygwin1.dll").is_file()
        && root.join("lists").is_dir()
        && fs::read_dir(root).ok().is_some_and(|entries| {
            entries.flatten().any(|entry| {
                let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                name.starts_with("general") && name.ends_with(".bat") && entry.path().is_file()
            })
        })
}

fn find_zapret_root(dir: &Path, depth: u8) -> Option<PathBuf> {
    if zapret_exe(dir).is_some() {
        return Some(dir.to_path_buf());
    }
    if depth == 0 {
        return None;
    }
    for entry in fs::read_dir(dir).ok()?.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if let Some(found) = find_zapret_root(&path, depth - 1) {
                return Some(found);
            }
        }
    }
    None
}

fn zapret_exe(root: &Path) -> Option<PathBuf> {
    ["winws2.exe", "winws.exe"]
        .iter()
        .map(|name| root.join("bin").join(name))
        .find(|path| zapret_complete(path))
}

fn extract_zip(archive: &[u8], dir: &Path, wanted: Option<&[&str]>) -> Result<(), String> {
    let mut zip = zip::ZipArchive::new(Cursor::new(archive)).map_err(|e| e.to_string())?;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
        let Some(path) = entry.enclosed_name() else {
            continue;
        };
        let file_name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
            .to_string();
        let keep = match wanted {
            Some(names) => names
                .iter()
                .any(|name| file_name.eq_ignore_ascii_case(name)),
            None => true,
        };
        if !keep {
            continue;
        }
        if entry.size() > MAX_FILE {
            return Err(format!("{file_name} слишком велик"));
        }
        let target = match wanted {
            Some(_) => dir.join(&file_name),
            None => dir.join(&path),
        };
        if entry.is_dir() {
            fs::create_dir_all(&target).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut output = fs::File::create(&target).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry.by_ref().take(MAX_FILE + 1), &mut output)
            .map_err(|e| e.to_string())?;
        if output.metadata().map_err(|e| e.to_string())?.len() > MAX_FILE {
            return Err("Распакованный файл слишком велик".into());
        }
    }
    Ok(())
}

pub async fn ensure_binary(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    ensure_binary_inner(app, name, false).await
}

#[cfg(windows)]
fn verify_signature(path: &Path, required: bool) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let ps = PathBuf::from(std::env::var_os("SystemRoot").ok_or("Нет SystemRoot")?)
        .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let output = std::process::Command::new(ps)
        .env("ALTFY_ARTIFACT", path)
        .args(["-NoProfile", "-NonInteractive", "-Command",
            "$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath $env:ALTFY_ARTIFACT; [Console]::Write($s.Status.ToString())"])
        .creation_flags(0x08000000).output().map_err(|e| e.to_string())?;
    let status = String::from_utf8_lossy(&output.stdout);
    if output.status.success() && (status.trim() == "Valid" || (!required && status.trim() == "NotSigned")) {
        return Ok(());
    }
    Err(format!("Не удалось подтвердить подпись Windows для {}", path.file_name().unwrap_or_default().to_string_lossy()))
}

#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
pub async fn ensure_wintun(exe: &Path) -> Result<(), String> {
    let dir = exe.parent().ok_or("Не удалось определить папку sing-box")?;
    let target = dir.join("wintun.dll");
    if target.is_file() {
        return Ok(());
    }

    let client = reqwest::Client::builder()
        .https_only(true)
        .user_agent("AltFy-client")
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|error| error.to_string())?;
    let archive_url = "https://www.wintun.net/builds/wintun-0.14.1.zip";
    let mut response = client
        .get(archive_url)
        .send()
        .await
        .map_err(|error| error.to_string())?
        .error_for_status()
        .map_err(|error| error.to_string())?;
    let mut archive = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if (archive.len() + chunk.len()) as u64 > MAX_DOWNLOAD {
            return Err("Архив Wintun слишком велик".into());
        }
        archive.extend_from_slice(&chunk);
    }
    let mut zip = zip::ZipArchive::new(Cursor::new(archive)).map_err(|error| error.to_string())?;
    let index = (0..zip.len())
        .find_map(|index| {
            let entry = zip.by_index(index).ok()?;
            let path = entry
                .enclosed_name()?
                .to_string_lossy()
                .replace('\\', "/")
                .to_ascii_lowercase();
            (path.ends_with("wintun/bin/amd64/wintun.dll")).then_some(index)
        })
        .ok_or("В архиве Wintun отсутствует wintun/bin/amd64/wintun.dll")?;
    let mut file = zip.by_index(index).map_err(|error| error.to_string())?;
    if file.size() > MAX_FILE {
        return Err("wintun.dll слишком велик".into());
    }
    let stage = tempfile::tempdir_in(dir).map_err(|e| e.to_string())?;
    let staged = stage.path().join("wintun.dll");
    let mut output = fs::File::create(&staged).map_err(|error| error.to_string())?;
    std::io::copy(&mut file.by_ref().take(MAX_FILE + 1), &mut output)
        .map_err(|error| error.to_string())?;
    if output.metadata().map_err(|error| error.to_string())?.len() > MAX_FILE {
        return Err("wintun.dll слишком велик".into());
    }
    drop(output);
    verify_signature(&staged, true)?;
    fs::rename(staged, target).map_err(|e| e.to_string())
}

#[cfg(not(all(target_os = "windows", target_arch = "x86_64")))]
pub async fn ensure_wintun(_exe: &Path) -> Result<(), String> {
    Err("Загрузка Wintun поддерживается только в Windows x64".into())
}

#[tauri::command]
pub async fn update_binary(app: AppHandle, name: String) -> Result<String, String> {
    ensure_binary_inner(&app, &name, true)
        .await
        .map(|path| path.to_string_lossy().into_owned())
}

const TG_VERSION: &str = "1.12.0";
const TG_PACKAGES: &str = include_str!("tg-runtime.lock");

fn tg_path(dir: &Path) -> PathBuf {
    dir.join(format!("tg-cli-{TG_VERSION}")).join("python.exe")
}

fn unpack_tg(index: usize, hash: &str, data: &[u8], stage: &Path) -> Result<(), String> {
    if format!("{:x}", Sha256::digest(data)) != hash {
        return Err(format!("TG-WS: ошибка SHA-256 пакета {}", index + 1));
    }
    if index == 1 {
        let unpack = stage.join("source");
        extract_zip(data, &unpack, None)?;
        let source = unpack.join(format!("tg-ws-proxy-{TG_VERSION}"));
        for item in ["proxy", "utils", "LICENSE"] {
            fs::rename(source.join(item), stage.join(item)).map_err(|e| format!("{item}: {e}"))?;
        }
        fs::remove_dir_all(unpack).map_err(|e| e.to_string())?;
        Ok(())
    } else {
        extract_zip(data, stage, None)
    }
}

fn check_tg(dir: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let check = std::process::Command::new(dir.join("python.exe"))
        .args(["-I", "-B", "-m", "proxy.tg_ws_proxy", "--help"])
        .current_dir(dir)
        .creation_flags(0x08000000)
        .output()
        .map_err(|e| e.to_string())?;
    if !check.status.success() {
        return Err(format!("TG-WS: {}", String::from_utf8_lossy(&check.stderr)));
    }
    Ok(())
}

async fn install_tg(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = writable_dir(app)?;
    let staging = tempfile::tempdir_in(&dir).map_err(|e| e.to_string())?;
    let client = reqwest::Client::builder()
        .https_only(true)
        .user_agent("AltFy-client")
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;
    for (index, line) in TG_PACKAGES.lines().enumerate() {
        let (hash, url) = line.split_once(' ').ok_or("Некорректный список пакетов")?;
        progress(
            app,
            "tg-ws-proxy.exe",
            &format!("TG-WS · {}/{}", index + 1, TG_PACKAGES.lines().count()),
            false,
        );
        let mut response = client
            .get(url)
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(|e| e.to_string())?;
        let mut data = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
            if data.len() + chunk.len() > 32 * 1024 * 1024 {
                return Err("Слишком большой пакет TG-WS".into());
            }
            data.extend_from_slice(&chunk);
        }
        unpack_tg(index, hash, &data, staging.path())?;
    }
    verify_signature(&staging.path().join("python.exe"), false)?;
    check_tg(staging.path())?;
    let target = dir.join(format!("tg-cli-{TG_VERSION}"));
    let backup = tempfile::tempdir_in(&dir).map_err(|e| e.to_string())?;
    let old = backup.path().join("previous");
    if target.exists() {
        fs::rename(&target, &old).map_err(|e| e.to_string())?;
    }
    if let Err(e) = fs::rename(staging.path(), &target) {
        if old.exists() && fs::rename(&old, &target).is_err() {
            let _ = backup.keep();
        }
        return Err(e.to_string());
    }
    progress(app, "tg-ws-proxy.exe", "TG-WS установлен", true);
    Ok(tg_path(&dir))
}

#[cfg(test)]
mod tg_tests {
    use super::*;
    #[test]
    fn valid_dependencies() {
        for line in TG_PACKAGES.lines() {
            let (hash, url) = line.split_once(' ').unwrap();
            assert!(url.starts_with("https://"));
            assert!(hash.len() == 64 && hash.bytes().all(|c| c.is_ascii_hexdigit()));
        }
        assert!(
            unpack_tg(0, "bad", b"bad", Path::new("."))
                .unwrap_err()
                .contains("SHA-256")
        );
    }
    #[test]
    #[ignore = "requires downloaded archives in target/tg-runtime-test"]
    fn verify_local_runtime() {
        let base = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/tg-runtime-test");
        let stage = tempfile::tempdir_in(&base).unwrap();
        for (index, line) in TG_PACKAGES.lines().enumerate() {
            let hash = line.split_once(' ').unwrap().0;
            let data = fs::read(base.join(format!("{index}.zip"))).unwrap();
            unpack_tg(index, hash, &data, stage.path()).unwrap();
        }
        check_tg(stage.path()).unwrap();
        crate::tg_proxy::test_listener(&stage.path().join("python.exe"));
    }
}

fn installed(app: &AppHandle, name: &str) -> Option<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(path) = app.path().app_local_data_dir() {
        roots.push(path.join("binaries"));
    }
    if let Ok(path) = std::env::current_exe() {
        if let Some(parent) = path.parent() {
            roots.push(parent.join("binaries"));
        }
    }
    if let Ok(path) = app.path().resource_dir() {
        roots.push(path.join("binaries"));
    }
    #[cfg(debug_assertions)]
    roots.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("binaries"));
    roots.into_iter().find_map(|root| {
        if name == "tg-ws-proxy.exe" {
            let exe = tg_path(&root);
            return (exe.is_file() && exe.parent()?.join("proxy/tg_ws_proxy.py").is_file())
                .then_some(exe);
        }
        if name == "winws.exe" {
            zapret_exe(&root.join("zapret")).or_else(|| zapret_exe(&root))
        } else {
            let path = root.join(name);
            path.is_file().then_some(path)
        }
    })
}

fn source(name: &str) -> Result<(&'static str, &'static str), String> {
    Ok(match name {
        "tg-ws-proxy.exe" => ("Flowseal/tg-ws-proxy", "TG-WS Proxy"),
        "sing-box.exe" => ("SagerNet/sing-box", "sing-box"),
        "winws.exe" => ("Flowseal/zapret-discord-youtube", "WinWS"),
        "ciadpi.exe" => ("hufrea/byedpi", "ByeDPI"),
        _ => return Err("Неизвестный модуль".into()),
    })
}

fn release_asset<'a>(release: &'a Release, name: &str) -> Result<&'a Asset, String> {
    let asset = release
        .assets
        .iter()
        .find(|asset| match name {
            "tg-ws-proxy.exe" => asset.name == "TgWsProxy_windows.exe",
            "sing-box.exe" => {
                asset.name.starts_with("sing-box-") && asset.name.ends_with("-windows-amd64.zip")
            }
            "winws.exe" => {
                asset.name.starts_with("zapret-discord-youtube-") && asset.name.ends_with(".zip")
            }
            "ciadpi.exe" => {
                asset.name.ends_with(".zip")
                    && (asset.name.contains("windows-x86_64") || asset.name.contains("x86_64-w64"))
                    && !asset.name.contains("i686")
            }
            _ => false,
        })
        .ok_or("Подходящий Windows x64 релиз не найден")?;
    if asset.size == 0 || asset.size > MAX_DOWNLOAD {
        return Err("Недопустимый размер загрузки".into());
    }
    if !asset
        .digest
        .as_deref()
        .is_some_and(|s| s.starts_with("sha256:"))
    {
        return Err("GitHub не предоставил SHA-256".into());
    }
    Ok(asset)
}

fn file_hash(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    std::io::copy(&mut file, &mut hash).map_err(|e| e.to_string())?;
    Ok(format!("{:x}", hash.finalize()))
}

fn version_of(path: &Path) -> Option<String> {
    let record = fs::read_to_string(path.with_extension("altfy-version")).ok()?;
    let (version, hash) = record.split_once('\n')?;
    (file_hash(path).ok()? == hash).then(|| version.to_owned())
}

#[tauri::command]
pub async fn get_binary_status(app: AppHandle, quick: Option<bool>) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut result = serde_json::json!({"app":app.package_info().version.to_string()});
        for name in ["sing-box.exe", "winws.exe", "ciadpi.exe", "tg-ws-proxy.exe"] {
            let path = installed(&app, name);
            let version = if name == "tg-ws-proxy.exe" {
                path.as_ref().map(|_| TG_VERSION.to_string())
            } else if quick.unwrap_or(false) {
                None
            } else {
                path.as_deref().and_then(version_of)
            };
            result[name] = serde_json::json!({"installed":path.is_some(),"version":version});
        }
        result
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn check_app_updates(name: Option<String>) -> Result<String, String> {
    let repo = match name.as_deref() {
        Some(id) => source(id)?.0,
        None => "onique-king/AltFy",
    };
    let client = reqwest::Client::builder()
        .https_only(true)
        .user_agent("AltFy-client")
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())?;
    let release: Release = client
        .get(format!(
            "https://api.github.com/repos/{repo}/releases/latest"
        ))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    if let Some(id) = name {
        if id == "tg-ws-proxy.exe" && release.tag_name.trim_start_matches('v') != TG_VERSION {
            return Err(format!(
                "Вышла {}. Обновление консольного TG-WS поставляется с AltFy",
                release.tag_name
            ));
        }
        release_asset(&release, &id)?;
    }
    Ok(release.tag_name.trim_start_matches('v').to_owned())
}

async fn ensure_binary_inner(app: &AppHandle, name: &str, force: bool) -> Result<PathBuf, String> {
    let name = if name.eq_ignore_ascii_case("byedpi") {
        "ciadpi.exe"
    } else {
        name
    };
    let (repo, label) = source(name)?;
    if force && name == "tg-ws-proxy.exe" && crate::tg_proxy::get_tg_proxy_status().await {
        return Err("Остановите TG-WS перед переустановкой".into());
    }
    static INSTALL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = INSTALL.lock().await;
    let existing = installed(app, name);
    if !force {
        if let Some(path) = existing {
            return Ok(path);
        }
    } else {
        let processes = tauri::async_runtime::spawn_blocking(crate::get_running_processes)
            .await
            .map_err(|e| e.to_string())??;
        if processes.iter().any(|exe| {
            exe.eq_ignore_ascii_case(name)
                || (name == "winws.exe" && exe.eq_ignore_ascii_case("winws2.exe"))
        }) {
            return Err(format!("Остановите {label} перед обновлением"));
        }
    }
    #[cfg(not(all(target_os = "windows", target_arch = "x86_64")))]
    return Err("Автозагрузка поддерживается только в Windows x64".into());
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        let result = if name == "tg-ws-proxy.exe" {
            install_tg(app).await
        } else {
            download(app, name, repo, label).await
        };
        match result {
            Ok(path) => Ok(path),
            Err(error) => {
                progress(
                    app,
                    name,
                    &format!("Ошибка загрузки {label}: {error}"),
                    true,
                );
                Err(error)
            }
        }
    }
    #[cfg(not(all(target_os = "windows", target_arch = "x86_64")))]
    let _ = (repo, label, force);
}

#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
async fn download(app: &AppHandle, name: &str, repo: &str, label: &str) -> Result<PathBuf, String> {
    progress(app, name, &format!("Загрузка модуля {label}…"), false);
    let client = reqwest::Client::builder()
        .https_only(true)
        .user_agent("AltFy-client")
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    let release: Release = client
        .get(format!(
            "https://api.github.com/repos/{repo}/releases/latest"
        ))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    let asset = release_asset(&release, name)?;
    let digest = asset
        .digest
        .as_deref()
        .and_then(|s| s.strip_prefix("sha256:"))
        .ok_or("Релиз не содержит SHA-256; загрузка отменена")?;
    let mut response = client
        .get(&asset.browser_download_url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    let mut data = Vec::new();
    let mut percent = 0;
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if data.len() as u64 + chunk.len() as u64 > MAX_DOWNLOAD
            || data.len() as u64 + chunk.len() as u64 > asset.size
        {
            return Err("Превышен размер загрузки".into());
        }
        data.extend_from_slice(&chunk);
        let next = data.len() as u64 * 100 / asset.size;
        if next > percent {
            percent = next;
            progress(app, name, &format!("Загрузка {label}: {percent}%"), false);
        }
    }
    if data.len() as u64 != asset.size
        || format!("{:x}", Sha256::digest(&data)) != digest.to_ascii_lowercase()
    {
        return Err("Ошибка проверки SHA-256 или размера".into());
    }
    progress(app, name, "Проверка и установка…", false);
    let dir = writable_dir(app)?;
    let staging = tempfile::tempdir_in(&dir).map_err(|e| e.to_string())?;
    let stage = staging.path();
    let version = release.tag_name.trim_start_matches('v');
    let write_version = |exe: &Path| -> Result<(), String> {
        #[cfg(windows)]
        verify_signature(exe, false)?;
        let stamp = format!("{version}\n{}", file_hash(exe)?);
        fs::write(exe.with_extension("altfy-version"), stamp).map_err(|e| e.to_string())
    };
    let path = if name == "winws.exe" {
        extract_zip(&data, stage, None)?;
        let root = find_zapret_root(stage, 3).ok_or("Неполная сборка Zapret")?;
        let exe = zapret_exe(&root).ok_or("Отсутствует исполняемый файл Zapret")?;
        write_version(&exe)?;
        let target = dir.join("zapret");
        if let Some(old) =
            installed(app, name).and_then(|p| p.parent()?.parent().map(Path::to_owned))
        {
            for entry in fs::read_dir(old.join("lists")).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                if entry.file_name().to_string_lossy().ends_with("-user.txt") {
                    fs::copy(entry.path(), root.join("lists").join(entry.file_name()))
                        .map_err(|e| e.to_string())?;
                }
            }
        }
        let previous = tempfile::tempdir_in(&dir).map_err(|e| e.to_string())?;
        let backup = previous.path().join("zapret");
        if target.exists() {
            fs::rename(&target, &backup).map_err(|e| e.to_string())?;
        }
        if let Err(e) = fs::rename(&root, &target) {
            if backup.exists() {
                if let Err(err) = fs::rename(&backup, &target) {
                    let _ = previous.keep();
                    return Err(format!("{e}. Резервная копия {}: {err}", backup.display()));
                }
            }
            return Err(e.to_string());
        }
        target.join("bin").join(exe.file_name().unwrap())
    } else {
        let staged = stage.join(name);
        if asset.name.ends_with(".zip") {
            extract_zip(&data, stage, Some(&[name]))?;
        } else {
            fs::write(&staged, &data).map_err(|e| e.to_string())?;
        }
        write_version(&staged)?;
        let target = dir.join(name);
        fs::rename(&staged, &target)
            .map_err(|e| format!("Остановите {label} перед обновлением. {e}"))?;
        fs::rename(
            staged.with_extension("altfy-version"),
            target.with_extension("altfy-version"),
        )
        .map_err(|e| e.to_string())?;
        target
    };
    progress(app, name, &format!("{label} {version} установлен"), true);
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn release_selection() {
        for (name, filename) in [
            ("sing-box.exe", "sing-box-1.14.10-windows-amd64.zip"),
            ("ciadpi.exe", "byedpi-17.3-x86_64-w64.zip"),
            ("tg-ws-proxy.exe", "TgWsProxy_windows.exe"),
            ("winws.exe", "zapret-discord-youtube-2.0.0.zip"),
        ] {
            let mut release = Release {
                tag_name: "v1".into(),
                assets: vec![Asset {
                    name: filename.into(),
                    browser_download_url: String::new(),
                    size: 123,
                    digest: None,
                }],
            };
            assert!(release_asset(&release, name).is_err());
            release.assets[0].digest = Some(format!("sha256:{}", "a".repeat(64)));
            assert_eq!(release_asset(&release, name).unwrap().name, filename);
        }
        assert!(source("../unknown").is_err());
    }

    #[test]
    fn zapret_layouts() {
        for exe in ["winws.exe", "winws2.exe"] {
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path().join("release");
            fs::create_dir_all(root.join("bin")).unwrap();
            fs::create_dir(root.join("lists")).unwrap();
            for name in [exe, "cygwin1.dll", "WinDivert.dll", "WinDivert64.sys"] {
                fs::write(root.join("bin").join(name), b"test").unwrap();
            }
            assert!(find_zapret_root(dir.path(), 3).is_none());
            fs::write(root.join("general.bat"), b"test").unwrap();
            assert_eq!(find_zapret_root(dir.path(), 3), Some(root.clone()));
            assert_eq!(zapret_exe(&root), Some(root.join("bin").join(exe)));
        }
    }

    #[test]
    fn manually_replaced_binary_does_not_inherit_version() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("core.exe");
        fs::write(&file, b"one").unwrap();
        assert_eq!(version_of(&file), None);
        fs::write(
            file.with_extension("altfy-version"),
            format!("1.2.3\n{}", file_hash(&file).unwrap()),
        )
        .unwrap();
        assert_eq!(version_of(&file).as_deref(), Some("1.2.3"));
        fs::write(&file, b"two").unwrap();
        assert_eq!(version_of(&file), None);
    }
}
