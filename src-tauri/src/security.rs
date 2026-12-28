use std::{fs, io::Write, path::Path};
use tauri::{AppHandle, Manager};

const PREFIX: &[u8] = b"AltFy-DPAPI-1\0";

#[cfg(windows)]
pub(crate) fn crypt(data: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len().try_into().map_err(|_| "Слишком большой файл")?,
        pbData: data.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // DPAPI binds the data to this Windows user. No UI or machine-wide key.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err(format!(
                "Windows DPAPI: {}",
                std::io::Error::last_os_error()
            ));
        }
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData.cast());
        Ok(bytes)
    }
}

#[cfg(not(windows))]
pub(crate) fn crypt(_: &[u8], _: bool) -> Result<Vec<u8>, String> {
    Err("Для защищённого хранилища нужна Windows".into())
}

pub fn store(path: &Path, data: &[u8]) -> Result<(), String> {
    let sealed = crypt(data, true)?;
    let dir = path.parent().ok_or("Нет папки настроек")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    tmp.write_all(PREFIX)
        .and_then(|_| tmp.write_all(&sealed))
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn read(path: &Path) -> Result<(Vec<u8>, bool), String> {
    let data = fs::read(path).map_err(|e| e.to_string())?;
    match data.strip_prefix(PREFIX) {
        Some(sealed) => Ok((crypt(sealed, false)?, false)),
        None => Ok((data, true)),
    }
}

#[tauri::command]
pub fn telegram_secret(
    app: AppHandle,
    legacy: Option<String>,
    rotate: bool,
) -> Result<String, String> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("telegram.dpapi");
    if !rotate && path.try_exists().map_err(|e| e.to_string())? {
        let (bytes, plain) = read(&path)?;
        if plain {
            return Err("Повреждено хранилище Telegram".into());
        }
        return String::from_utf8(bytes).map_err(|e| e.to_string());
    }
    let secret = legacy
        .filter(|s| !rotate && s.len() == 32 && s.bytes().all(|c| c.is_ascii_hexdigit()))
        .unwrap_or_else(crate::tg_proxy::generate_tg_secret);
    store(&path, secret.as_bytes())?;
    Ok(secret)
}

pub fn redact(line: &str) -> &str {
    let lower = line.to_ascii_lowercase();
    if [
        "://",
        "password",
        "token",
        "authorization",
        "secret",
        "private_key",
        "privatekey",
        "uuid",
        "x-hwid",
    ]
    .iter()
    .any(|key| lower.contains(key))
        || line
            .split(|c: char| !c.is_ascii_hexdigit() && c != '-')
            .any(|v| v.bytes().filter(u8::is_ascii_hexdigit).count() >= 32)
    {
        "[скрыты конфиденциальные данные]"
    } else {
        line
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn redact_log() {
        for s in [
            "https://example.org/sub",
            "Password: x",
            "12345678-1234-1234-1234-123456789abc",
        ] {
            assert_ne!(redact(s), s);
        }
        assert_eq!(redact("connected"), "connected");
    }
    #[test]
    #[cfg(windows)]
    fn protected_file() {
        let dir = tempfile::tempdir_in(env!("CARGO_MANIFEST_DIR")).unwrap();
        let file = dir.path().join("test");
        fs::write(&file, b"legacy").unwrap();
        assert!(read(&file).unwrap().1);
        store(&file, b"private test").unwrap();
        assert!(
            !fs::read(&file)
                .unwrap()
                .windows(12)
                .any(|s| s == b"private test")
        );
        assert_eq!(read(&file).unwrap(), (b"private test".to_vec(), false));
    }
}
