use crate::settings::{self, AppSettings};
use std::net::IpAddr;
use tauri::{AppHandle, Manager};
use tokio::process::Command;

#[tauri::command]
pub fn is_elevated() -> bool {
    #[cfg(windows)]
    {
        #[link(name = "shell32")]
        unsafe extern "system" {
            fn IsUserAnAdmin() -> i32;
        }
        unsafe { IsUserAnAdmin() != 0 }
    }
    #[cfg(not(windows))]
    false
}

pub(crate) fn powershell(script: &str) -> Command {
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    let mut cmd = Command::new(
        std::path::PathBuf::from(root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe"),
    );
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", script]);
    cmd
}

async fn execute(cmd: &mut Command) -> Result<(), String> {
    let output = cmd.output().await.map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_owned())
    }
}

#[tauri::command]
pub async fn restart_elevated(app: AppHandle) -> Result<(), String> {
    if cfg!(dev) {
        return Err("Для повышения прав нужна установленная сборка AltFy".into());
    }
    if is_elevated() {
        return Err("AltFy уже запущен с правами администратора".into());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut cmd =
        powershell("Start-Process -FilePath $env:ALTFY_EXE -ArgumentList '--after-elevation' -Verb RunAs -ErrorAction Stop");
    execute(cmd.env("ALTFY_EXE", exe)).await?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn backup_settings(app: AppHandle) -> Result<Vec<u8>, String> {
    let bytes = serde_json::to_vec(&("AltFy-settings-v1", settings::settings(&app)?))
        .map_err(|e| e.to_string())?;
    crate::security::crypt(&bytes, true)
}

#[tauri::command]
pub fn read_backup(bytes: Vec<u8>) -> Result<AppSettings, String> {
    if bytes.is_empty() || bytes.len() > 2_000_000 {
        return Err("Недопустимый размер файла".into());
    }
    let plain = crate::security::crypt(&bytes, false)?;
    let (version, prefs): (String, AppSettings) =
        serde_json::from_slice(&plain).map_err(|e| e.to_string())?;
    if version != "AltFy-settings-v1" {
        return Err("Неизвестный формат копии".into());
    }
    Ok(prefs)
}

static DNS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

async fn dns(app: &AppHandle, change: Option<(String, Option<IpAddr>)>) -> Result<(), String> {
    let _guard = DNS.lock().await;
    if change.is_none() && crate::vpn::active_proxy().is_some() {
        return Err("Сначала отключите VPN".into());
    }
    let folder = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("dns-backups");
    if change.is_none()
        && (!folder.exists()
            || std::fs::read_dir(&folder)
                .map_err(|e| e.to_string())?
                .next()
                .is_none())
    {
        return Ok(());
    }
    if !is_elevated() {
        return Err("Для изменения DNS перезапустите AltFy от администратора".into());
    }
    let mut cmd = powershell(include_str!("dns.ps1"));
    cmd.env("ALTFY_BACKUPS", folder);
    cmd.env_remove("ALTFY_INTERFACE").env_remove("ALTFY_DNS");
    if let Some((name, address)) = change {
        cmd.env("ALTFY_INTERFACE", name);
        if let Some(ip) = address {
            cmd.env("ALTFY_DNS", ip.to_string());
        }
    }
    execute(&mut cmd).await
}

pub async fn change_dns(
    app: AppHandle,
    interface: String,
    address: Option<String>,
) -> Result<(), String> {
    if interface.trim().is_empty() || interface.contains(char::is_control) {
        return Err("Не выбран сетевой интерфейс".into());
    }
    let address = address
        .map(|s| s.trim().parse().map_err(|_| "Укажите IP-адрес DNS"))
        .transpose()?;
    dns(&app, Some((interface, address))).await
}

#[tauri::command]
pub async fn restore_network(app: AppHandle) -> Result<(), String> {
    if crate::dpi::get_dpi_state(app.clone())["running"] == true {
        crate::dpi::set_dpi_enabled(app.clone(), false, None, None).await?;
    }
    crate::vpn::disconnect_vpn()?;
    dns(&app, None).await
}
