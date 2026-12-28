use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, sync::Mutex};
#[cfg(windows)]
use std::{os::windows::process::CommandExt, process::Command};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AppSettings {
    pub language: String,
    pub theme: String,
    pub accent: String,
    #[serde(alias = "custom_color")]
    pub custom_color: String,
    pub font: String,
    #[serde(alias = "custom_font")]
    pub custom_font: String,
    pub radius: u16,
    pub motion_blur: u8,
    pub autostart: bool,
    pub connect_with_windows: bool,
    #[serde(alias = "auto_connect")]
    pub auto_connect: bool,
    pub auto_reconnect: bool,
    pub auto_updates: bool,
    #[serde(alias = "ping_type")]
    pub ping_type: String,
    #[serde(alias = "ping_timeout")]
    pub ping_timeout: u64,
    #[serde(alias = "auto_speed_test")]
    pub auto_speed_test: bool,
    #[serde(alias = "minimize_to_tray")]
    pub minimize_to_tray: bool,
    pub mode: String,
    #[serde(alias = "socks_port")]
    pub socks_port: u16,
    #[serde(alias = "http_port")]
    pub http_port: u16,
    pub lan: bool,
    pub kill_switch: bool,
    pub strict_tun: bool,
    pub fragmentation: bool,
    #[serde(alias = "packet_interval")]
    pub packet_interval: String,
    pub mux: bool,
    #[serde(alias = "ip_type")]
    pub ip_type: String,
    pub routing: String,
    #[serde(rename = "split_tunneling", alias = "splitTunneling")]
    pub split_tunneling: bool,
    pub apps: Vec<String>,
    pub domains: Vec<String>,
    #[serde(alias = "user_agent")]
    pub user_agent: String,
    #[serde(alias = "secondary_user_agent")]
    pub secondary_user_agent: String,
    #[serde(alias = "hide_hwid")]
    pub hide_hwid: bool,
}
impl Default for AppSettings {
    fn default() -> Self {
        Self {
            language: "ru".into(),
            theme: "dark".into(),
            accent: "red".into(),
            custom_color: "#7C62FF".into(),
            font: "brand".into(),
            custom_font: "".into(),
            radius: 15,
            motion_blur: 20,
            autostart: false,
            connect_with_windows: false,
            auto_connect: false,
            auto_reconnect: false,
            auto_updates: false,
            ping_type: "tcp".into(),
            ping_timeout: 3,
            auto_speed_test: true,
            minimize_to_tray: true,
            mode: "tun".into(),
            socks_port: 2080,
            http_port: 2081,
            lan: false,
            kill_switch: false,
            strict_tun: false,
            fragmentation: false,
            packet_interval: "".into(),
            mux: false,
            ip_type: "auto".into(),
            routing: "system".into(),
            split_tunneling: false,
            apps: Vec::new(),
            domains: Vec::new(),
            user_agent: "chrome_windows".into(),
            secondary_user_agent: "happ-android".into(),
            hide_hwid: false,
        }
    }
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    let path = app.path().app_local_data_dir().map_err(|error| error.to_string())?.join("settings.json");
    if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
    Ok(path)
}

static FILE_LOCK: Mutex<()> = Mutex::new(());

fn read(app: &AppHandle) -> Result<AppSettings, String> {
    let file = path(app)?;
    if !file.exists() { return Ok(AppSettings::default()); }
    serde_json::from_slice(&fs::read(file).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

pub fn settings(app: &AppHandle) -> Result<AppSettings, String> {
    let _guard = FILE_LOCK.lock().map_err(|e| e.to_string())?;
    read(app)
}

#[tauri::command]
pub fn get_app_settings(app: AppHandle) -> Result<AppSettings, String> { settings(&app) }

#[tauri::command]
pub fn windows_startup() -> bool {
    std::env::args_os().any(|arg| arg == "--windows-startup")
}

#[cfg(windows)]
fn migrate_legacy_task() -> Result<(), String> {
    // Older builds registered this executable as an ONLOGON task.
    let task = || {
        let mut command = Command::new("schtasks.exe");
        command.creation_flags(0x08000000);
        command
    };
    let output = task().args(["/Query", "/TN", "AltFy", "/XML"]).output().map_err(|e| e.to_string())?;
    if !output.status.success() { return Ok(()); }
    let xml = if output.stdout.contains(&0) {
        let units: Vec<_> = output.stdout.chunks_exact(2).map(|p| u16::from_le_bytes([p[0],p[1]])).collect();
        String::from_utf16_lossy(&units)
    } else { String::from_utf8_lossy(&output.stdout).into_owned() };
    let Some((_, rest)) = xml.split_once("<Command>") else { return Ok(()) };
    let Some((command, _)) = rest.split_once("</Command>") else { return Ok(()) };
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    if xml.contains("<LogonTrigger>") && !xml.contains("<Arguments>") &&
        command.trim_matches('"').eq_ignore_ascii_case(&exe.to_string_lossy()) {
        let removed = task().args(["/Delete", "/TN", "AltFy", "/F"]).output().map_err(|e|e.to_string())?;
        if !removed.status.success() { return Err("Не удалось удалить прежнюю задачу автозапуска AltFy".into()); }
    }
    Ok(())
}

#[cfg(windows)]
fn set_autostart(enabled: bool) -> Result<(), String> {
    const KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    let mut cmd = Command::new("reg.exe");
    cmd.creation_flags(0x08000000);
    if enabled {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        cmd.args(["add", KEY, "/v", "AltFy", "/t", "REG_SZ", "/d"])
            .arg(format!("\"{}\" --tray --windows-startup", exe.display())).arg("/f");
    } else {
        let exists = Command::new("reg.exe").creation_flags(0x08000000)
            .args(["query", KEY, "/v", "AltFy"]).output().map_err(|e| e.to_string())?;
        if !exists.status.success() { return Ok(()); }
        cmd.args(["delete", KEY, "/v", "AltFy", "/f"]);
    }
    let output = cmd.output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(format!("Автозапуск AltFy: {}", String::from_utf8_lossy(&output.stderr).trim()));
    }
    Ok(())
}

#[tauri::command]
pub async fn save_settings(app: AppHandle, settings: AppSettings) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || persist_settings(app, settings))
        .await.map_err(|e| e.to_string())?
}

fn persist_settings(app: AppHandle, settings: AppSettings) -> Result<(), String> {
    // Let readers use the previous settings during Windows autostart setup.
    static WRITER: Mutex<()> = Mutex::new(());
    let _writer = WRITER.lock().map_err(|e| e.to_string())?;
    let file = path(&app)?;
    let tmp = file.with_extension("json.tmp");
    let bytes = serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        static INITIALIZED: std::sync::OnceLock<()> = std::sync::OnceLock::new();
        let first = INITIALIZED.get().is_none();
        let previous = read(&app)?.autostart;
        if first || previous != settings.autostart {
            set_autostart(settings.autostart)?;
            if first {
                migrate_legacy_task()?;
                let _ = INITIALIZED.set(());
            }
        }
    }
    if fs::read(&file).is_ok_and(|old| old == bytes) { return Ok(()) }
    fs::write(&tmp,bytes).map_err(|e| e.to_string())?;
    let _guard = FILE_LOCK.lock().map_err(|e| e.to_string())?;
    fs::rename(tmp,file).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_device_hwid(app: AppHandle) -> String { crate::vpn::device_hwid(&app) }
