use crate::vpn::active_proxy;
use std::{
    net::IpAddr,
    time::{Duration, Instant},
};

fn vpn_client(port: u16) -> Result<reqwest::Client, String> {
    let proxy =
        reqwest::Proxy::all(format!("http://127.0.0.1:{port}")).map_err(|e| e.to_string())?;
    reqwest::Client::builder()
        .proxy(proxy)
        .timeout(Duration::from_secs(18))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())
}

fn mbps(bytes: usize, duration: Duration) -> f64 {
    bytes as f64 * 8.0 / duration.as_secs_f64().max(0.000001) / 1_000_000.0
}

type Speed = (f64, f64);
type Session = (u32, u16);
static LAST: tokio::sync::Mutex<Option<(Session, Result<Speed, String>)>> =
    tokio::sync::Mutex::const_new(None);

async fn test_connection(session: Session) -> Result<Speed, String> {
    const DOWN: usize = 5_000_000;
    const UP: usize = 1_000_000;
    let client = vpn_client(session.1)?;
    let mut response = client
        .get(format!("https://speed.cloudflare.com/__down?bytes={DOWN}"))
        .header("Cache-Control", "no-store")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Download HTTP {}", response.status()));
    }
    let start = Instant::now();
    let mut bytes = 0;
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        bytes += chunk.len();
        if bytes > DOWN {
            break;
        }
    }
    let down = mbps(bytes, start.elapsed());
    if bytes != DOWN {
        return Err("Неполный ответ спидтеста".into());
    }
    if active_proxy() != Some(session) {
        return Err("VPN отключён".into());
    }
    let payload = vec![0u8; UP];
    let start = Instant::now();
    let response = client
        .post("https://speed.cloudflare.com/__up")
        .header("Content-Type", "application/octet-stream")
        .body(payload)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Upload HTTP {}", response.status()));
    }
    Ok((down, mbps(UP, start.elapsed())))
}

#[tauri::command]
pub async fn vpn_speed_test(app: tauri::AppHandle, manual: bool) -> Result<Option<Speed>, String> {
    let session = active_proxy().ok_or("VPN отключён")?;
    let mut last = LAST.lock().await;
    if active_proxy() != Some(session) {
        return Err("Подключение изменилось".into());
    }
    if !manual {
        if let Some((id, result)) = &*last {
            if *id == session {
                return result.clone().map(Some);
            }
        }
        if !crate::settings::settings(&app)?.auto_speed_test {
            return Ok(None);
        }
    }
    let result = test_connection(session).await;
    if active_proxy() != Some(session) {
        return Err("Подключение изменилось".into());
    }
    *last = Some((session, result.clone()));
    result.map(Some)
}

#[cfg(test)]
mod tests {
    #[test]
    fn megabits_per_second() {
        assert_eq!(
            super::mbps(5_000_000, std::time::Duration::from_secs(2)),
            20.
        );
    }
}

#[tauri::command]
pub async fn external_address(proxy: bool) -> Option<(IpAddr, String)> {
    let client = if proxy {
        vpn_client(active_proxy()?.1).ok()?
    } else {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(6))
            .build()
            .ok()?
    };
    for url in [
        "https://www.cloudflare.com/cdn-cgi/trace",
        "https://one.one.one.one/cdn-cgi/trace",
    ] {
        if let Some(address) = read_address(&client, url).await {
            return Some(address);
        }
    }
    None
}

async fn read_address(client: &reqwest::Client, url: &str) -> Option<(IpAddr, String)> {
    let trace = client
        .get(url)
        .timeout(Duration::from_secs(6))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .text()
        .await
        .ok()?;
    let ip = trace
        .lines()
        .find_map(|line| line.strip_prefix("ip="))?
        .parse()
        .ok()?;
    let country = trace.lines().find_map(|line| line.strip_prefix("loc="))
        .filter(|code| code.len() == 2 && code.bytes().all(|c| c.is_ascii_uppercase()))
        .unwrap_or_default();
    Some((ip, country.to_owned()))
}
