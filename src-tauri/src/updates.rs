use base64::{Engine, engine::general_purpose::STANDARD};
use ring::signature;
use sha2::{Digest, Sha256};
use std::{fs, process::Command, time::Duration};
use tauri::AppHandle;

fn public_key() -> Option<[u8; 32]> {
    STANDARD
        .decode(
            option_env!("ALTFY_UPDATE_PUBLIC_KEY")
                .unwrap_or(include_str!("../update.pub"))
                .trim(),
        )
        .ok()?
        .try_into()
        .ok()
}

#[tauri::command]
pub fn updates_configured() -> bool {
    cfg!(target_arch = "x86_64") && public_key().is_some()
}

fn version_parts(value: &str) -> Option<[u32; 3]> {
    if value.len() > 32 || !value.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
        return None;
    }
    let mut parts = value.split('.');
    let result = [
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    ];
    parts.next().is_none().then_some(result)
}

fn verify(key: &[u8], version: &str, data: &[u8], sig: &[u8]) -> Result<(), String> {
    let digest = Sha256::digest(data);
    let message = format!("AltFy/windows-x64/{version}/{digest:x}");
    signature::UnparsedPublicKey::new(&signature::ED25519, key)
        .verify(message.as_bytes(), sig)
        .map_err(|_| "Подпись обновления недействительна".into())
}

async fn get(client: &reqwest::Client, url: String, limit: usize) -> Result<Vec<u8>, String> {
    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|e| e.without_url().to_string())?
        .error_for_status()
        .map_err(|e| e.without_url().to_string())?;
    let mut data = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| e.without_url().to_string())?
    {
        if data.len() + chunk.len() > limit {
            return Err("Превышен размер файла обновления".into());
        }
        data.extend_from_slice(&chunk);
    }
    Ok(data)
}

#[tauri::command]
pub async fn install_update(app: AppHandle, version: String) -> Result<(), String> {
    let key = public_key().ok_or("В сборке отсутствует ключ обновлений")?;
    let current = version_parts(env!("CARGO_PKG_VERSION")).ok_or("Версия AltFy")?;
    if version_parts(&version).is_none_or(|v| v <= current) || !cfg!(target_arch = "x86_64") {
        return Err("Несовместимая версия".into());
    }
    let base = format!(
        "https://github.com/onique-king/AltFy/releases/download/v{version}/AltFy-x64-setup.exe"
    );
    let client = reqwest::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(180))
        .user_agent("AltFy-client")
        .build()
        .map_err(|e| e.to_string())?;
    let sig = get(&client, format!("{base}.sig"), 64).await?;
    let data = get(&client, base, 128 * 1024 * 1024).await?;
    verify(&key, &version, &data, &sig)?;

    let dir = tempfile::Builder::new()
        .prefix("AltFy-")
        .tempdir()
        .map_err(|e| e.to_string())?;
    let path = dir.path().join("AltFy-x64-setup.exe");
    fs::write(&path, data).map_err(|e| e.to_string())?;
    let mut options = fs::OpenOptions::new();
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1);
    }
    let mut file = options.read(true).open(&path).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut file, &mut bytes).map_err(|e| e.to_string())?;
    verify(&key, &version, &bytes, &sig)?;
    Command::new(&path).spawn().map_err(|e| e.to_string())?;
    let _ = dir.keep();
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::KeyPair;

    #[test]
    fn version_and_payload_are_bound() {
        let rng = ring::rand::SystemRandom::new();
        let pkcs8 = signature::Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
        let pair = signature::Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap();
        let key = pair.public_key().as_ref();
        let sig =
            pair.sign(format!("AltFy/windows-x64/2.1.0/{:x}", Sha256::digest(b"test")).as_bytes());
        assert!(verify(key, "2.1.0", b"test", sig.as_ref()).is_ok());
        assert!(verify(key, "2.1.1", b"test", sig.as_ref()).is_err());
        assert!(verify(key, "2.1.0", b"other", sig.as_ref()).is_err());
        assert!(version_parts("2.10.0") > version_parts("2.9.9"));
        assert!(version_parts("../2.0.0").is_none());
    }
}
