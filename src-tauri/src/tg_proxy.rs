use rand::{RngCore, rngs::OsRng};
use serde::Deserialize;
use std::{
    net::{SocketAddr, TcpListener, TcpStream},
    process::Stdio,
    sync::OnceLock,
    time::Duration,
};
use tauri::{AppHandle, Emitter};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, BufReader},
    process::{Child, Command},
    sync::Mutex,
};

struct RunningProxy {
    child: Child,
    #[cfg(windows)]
    _job: std::os::windows::io::OwnedHandle,
}

// Windows closes our last job handle even when AltFy crashes or is forcibly closed.
#[cfg(windows)]
pub(crate) fn proxy_job(child: &Child) -> std::io::Result<std::os::windows::io::OwnedHandle> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows_sys::Win32::System::JobObjects::*;
    let process = child.raw_handle().ok_or_else(|| std::io::Error::other("Процесс завершился"))?;
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    // SAFETY: CreateJobObjectW returns a new owned handle or NULL. The child
    // and limits stay alive throughout both calls and the job is not inherited.
    unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if raw.is_null() { return Err(std::io::Error::last_os_error()); }
        let job = OwnedHandle::from_raw_handle(raw);
        if SetInformationJobObject(job.as_raw_handle(), JobObjectExtendedLimitInformation,
            std::ptr::from_ref(&limits).cast(), std::mem::size_of_val(&limits) as u32) == 0
            || AssignProcessToJobObject(job.as_raw_handle(), process) == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(job)
    }
}

static PROCESS: OnceLock<Mutex<Option<RunningProxy>>> = OnceLock::new();

fn process() -> &'static Mutex<Option<RunningProxy>> {
    PROCESS.get_or_init(|| Mutex::new(None))
}

fn forward_logs<R: AsyncRead + Unpin + Send + 'static>(
    app: AppHandle,
    reader: R,
    stream: &'static str,
    secret: String,
) {
    tokio::spawn(async move {
        let mut lines = BufReader::new(reader).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let line = line.replace(&secret, "[hidden]");
            let _ = app.emit(
                "engine-log",
                serde_json::json!({ "engine": "tg-ws-proxy", "stream": stream, "message": crate::security::redact(&line) }),
            );
        }
    });
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TgProxyConfig {
    port: u16,
    auto_dc: bool,
    pool_size: u8,
    secret: String,
    use_cf_cdn: bool,
    #[serde(default)]
    disable_h2: bool,
}

fn validate_telegram_link(url: &str) -> Result<(), String> {
    let (kind, params) = url
        .strip_prefix("tg://")
        .and_then(|s| s.split_once('?'))
        .ok_or("Недопустимая ссылка")?;
    let params = params
        .strip_prefix("server=127.0.0.1&port=")
        .ok_or("Недопустимый адрес прокси")?;
    let (port, secret) = match params.split_once("&secret=") {
        Some((port, secret)) => (port, Some(secret)),
        None => (params, None),
    };
    if port.is_empty()
        || !port.bytes().all(|c| c.is_ascii_digit())
        || port.parse::<u16>().ok().filter(|p| *p > 0).is_none()
    {
        return Err("Недопустимый порт".into());
    }
    match (kind, secret) {
        ("socks", None) => {}
        ("proxy", Some(secret))
            if secret.len() == 34
                && secret.starts_with("dd")
                && secret.bytes().all(|c| c.is_ascii_hexdigit()) => {}
        _ => return Err("Недопустимая ссылка прокси".into()),
    }
    Ok(())
}

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), String> {
    if !matches!(url.as_str(),
        "https://github.com/onique-king/AltFy" |
        "https://github.com/onique-king/AltFy/releases/latest"
    ) {
        validate_telegram_link(&url)?;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let status = tauri::async_runtime::spawn_blocking(move || {
            std::process::Command::new("cmd.exe")
                .args(["/D", "/C", "start", ""])
                .raw_arg(format!("\"{url}\""))
                .creation_flags(0x08000000)
                .status()
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
        if !status.success() {
            return Err("Не удалось открыть ссылку".into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("Открытие ссылок поддерживается только в Windows".into())
    }
}

pub fn generate_tg_secret() -> String {
    let mut bytes = [0u8; 16];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn proxy_command(path: &std::path::Path, config: &TgProxyConfig) -> Command {
    let mut command = Command::new(path);
    command.current_dir(path.parent().unwrap())
        .args(["-I","-B","-u","-c",
            "import sys; from proxy.tg_ws_proxy import main; sys.argv.extend(['--secret',sys.stdin.readline().strip()]); main()",
            "--host","127.0.0.1","--port"]).arg(config.port.to_string())
        .arg("--pool-size").arg(config.pool_size.to_string());
    if config.auto_dc {
        command.arg("--dc-ip");
    }
    if !config.use_cf_cdn {
        command.arg("--no-cfproxy");
    }
    if config.disable_h2 {
        command.arg("--no-h2");
    }
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command
}

async fn wait_for_proxy(child: &mut Child, config: &TgProxyConfig) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let mut input = child.stdin.take().ok_or("Нет канала для секрета TG-WS")?;
    input
        .write_all(format!("{}\n", config.secret).as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    input.shutdown().await.map_err(|e| e.to_string())?;
    let addr = SocketAddr::from(([127, 0, 0, 1], config.port));
    for _ in 0..200 {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            return Err(format!(
                "TG-WS завершился ({status}). Проверьте журнал работы"
            ));
        }
        if TcpStream::connect_timeout(&addr, Duration::from_millis(50)).is_ok() {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(80)).await;
    }
    Err("TG-WS не открыл локальный порт".into())
}

fn check_port(port: u16) -> Result<(), String> {
    TcpListener::bind(("127.0.0.1", port))
        .map(|_| ())
        .map_err(|error| match error.kind() {
            std::io::ErrorKind::AddrInUse => format!("Порт {port} занят. Выберите другой порт TG-WS"),
            _ => format!("Не удалось открыть порт TG-WS {port}: {error}"),
        })
}

#[tauri::command]
pub async fn start_tg_proxy(app: AppHandle, config: TgProxyConfig) -> Result<String, String> {
    if config.port == 0 {
        return Err("Порт должен быть от 1 до 65535".into());
    }
    if ![2, 4, 6].contains(&config.pool_size) {
        return Err("Недопустимый размер пула".into());
    }
    if config.secret.len() != 32 || !config.secret.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("Секрет должен содержать 32 hex-символа".into());
    }
    let mut guard = process().lock().await;
    if let Some(RunningProxy { child, .. }) = guard.as_mut() {
        child
            .kill()
            .await
            .map_err(|e| format!("Не удалось остановить прокси: {e}"))?;
    }
    *guard = None;
    check_port(config.port)?;
    let path = crate::downloader::ensure_binary(&app, "tg-ws-proxy.exe").await?;
    let port = config.port;
    check_port(port)?;
    let mut child = proxy_command(&path, &config)
        .spawn()
        .map_err(|e| format!("Не удалось запустить TG-WS: {e}"))?;
    #[cfg(windows)]
    let job = proxy_job(&child).map_err(|e| format!("Не удалось привязать TG-WS к AltFy: {e}"))?;
    if let Some(stdout) = child.stdout.take() {
        forward_logs(app.clone(), stdout, "stdout", config.secret.clone());
    }
    if let Some(stderr) = child.stderr.take() {
        forward_logs(app, stderr, "stderr", config.secret.clone());
    }
    wait_for_proxy(&mut child, &config).await?;
    *guard = Some(RunningProxy { child, #[cfg(windows)] _job: job });
    Ok("TG-WS Proxy запущен".into())
}

pub fn stop_tg_proxy_on_exit() {
    if let Ok(mut guard) = process().try_lock() {
        if let Some(RunningProxy { child, .. }) = guard.as_mut() {
            let _ = child.start_kill();
        }
        *guard = None;
    }
}

#[tauri::command]
pub async fn stop_tg_proxy() -> Result<(), String> {
    let mut guard = process().lock().await;
    if let Some(RunningProxy { child, .. }) = guard.as_mut() {
        child
            .kill()
            .await
            .map_err(|e| format!("Не удалось остановить прокси: {e}"))?;
    }
    *guard = None;
    Ok(())
}

#[tauri::command]
pub async fn get_tg_proxy_status() -> bool {
    let mut guard = process().lock().await;
    if let Some(RunningProxy { child, .. }) = guard.as_mut() {
        match child.try_wait() {
            Ok(None) => return true,
            Ok(Some(_)) => *guard = None,
            Err(_) => return false,
        }
    }
    false
}

#[cfg(test)]
pub(crate) fn test_listener(path: &std::path::Path) {
    let port = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let config = TgProxyConfig {
        port,
        secret: generate_tg_secret(),
        pool_size: 2,
        auto_dc: true,
        use_cf_cdn: false,
        disable_h2: false,
    };
    tauri::async_runtime::block_on(async {
        let mut child = proxy_command(path, &config).spawn().unwrap();
        let ready = wait_for_proxy(&mut child, &config).await;
        if ready.is_err() {
            let _ = child.start_kill();
            let out = child.wait_with_output().await.unwrap();
            panic!(
                "{ready:?} {}",
                String::from_utf8_lossy(&out.stderr).replace(&config.secret, "***")
            );
        }
        child.kill().await.unwrap();
    });
    assert!(TcpListener::bind(("127.0.0.1", port)).is_ok());
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    fn closing_job_stops_child() {
        tauri::async_runtime::block_on(async {
            let mut child = Command::new("cmd.exe")
                .args(["/D", "/C", "set /p value="])
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .creation_flags(0x08000000)
                .kill_on_drop(true)
                .spawn().unwrap();
            // Hold stdin open so wait() cannot end the child by sending EOF.
            let _input = child.stdin.take().unwrap();
            let job = proxy_job(&child).unwrap();
            assert!(tokio::time::timeout(Duration::from_millis(250), child.wait()).await.is_err());
            drop(job);
            tokio::time::timeout(Duration::from_secs(3), child.wait()).await
                .expect("child survived closing the job").unwrap();
        });
    }

    #[test]
    fn reject_busy_port() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        assert!(check_port(port).is_err());
        drop(listener);
        assert!(check_port(port).is_ok());
    }
    #[test]
    fn telegram_link() {
        let key = generate_tg_secret();
        let link = format!("tg://proxy?server=127.0.0.1&port=1443&secret=dd{key}");
        assert!(validate_telegram_link(&link).is_ok());
        assert!(validate_telegram_link(&link.replace("secret=dd", "secret=")).is_err());
        assert!(validate_telegram_link(&link.replace("1443", "0")).is_err());
        assert!(validate_telegram_link(&link.replace("127.0.0.1", "example.com")).is_err());
        assert!(validate_telegram_link(&(link + "&other=1")).is_err());
    }
}
