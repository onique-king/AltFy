use std::ptr::null_mut;
use windows_sys::Win32::{Foundation::ERROR_FILE_NOT_FOUND, System::Registry::*};

type Value = (u32, Vec<u8>);
const NAMES: [&str; 3] = ["ProxyServer", "ProxyOverride", "ProxyEnable"];
const BACKUP: &str = "AltFyProxyRestoreV1";

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
fn string(s: &str) -> Value {
    (
        REG_SZ,
        wide(s).into_iter().flat_map(u16::to_le_bytes).collect(),
    )
}
fn check(code: u32) -> Result<(), String> {
    if code == 0 {
        Ok(())
    } else {
        Err(std::io::Error::from_raw_os_error(code as i32).to_string())
    }
}

struct Key(HKEY);
impl Drop for Key {
    fn drop(&mut self) {
        unsafe {
            RegCloseKey(self.0);
        }
    }
}
impl Key {
    fn open() -> Result<Self, String> {
        let path = wide(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings");
        let mut key = null_mut();
        unsafe {
            check(RegOpenKeyExW(
                HKEY_CURRENT_USER,
                path.as_ptr(),
                0,
                KEY_QUERY_VALUE | KEY_SET_VALUE,
                &mut key,
            ))?;
        }
        Ok(Self(key))
    }
    fn read(&self, name: &str) -> Result<Option<Value>, String> {
        let name = wide(name);
        let (mut kind, mut len) = (0, 0);
        unsafe {
            let code = RegQueryValueExW(
                self.0,
                name.as_ptr(),
                null_mut(),
                &mut kind,
                null_mut(),
                &mut len,
            );
            if code == ERROR_FILE_NOT_FOUND {
                return Ok(None);
            }
            check(code)?;
            let mut data = vec![0; len as usize];
            check(RegQueryValueExW(
                self.0,
                name.as_ptr(),
                null_mut(),
                &mut kind,
                data.as_mut_ptr(),
                &mut len,
            ))?;
            data.truncate(len as usize);
            Ok(Some((kind, data)))
        }
    }
    fn set(&self, name: &str, value: Option<&Value>) -> Result<(), String> {
        let name = wide(name);
        unsafe {
            if let Some((kind, data)) = value {
                check(RegSetValueExW(
                    self.0,
                    name.as_ptr(),
                    0,
                    *kind,
                    data.as_ptr(),
                    data.len() as u32,
                ))
            } else {
                let code = RegDeleteValueW(self.0, name.as_ptr());
                if code == ERROR_FILE_NOT_FOUND {
                    Ok(())
                } else {
                    check(code)
                }
            }
        }
    }
}

fn values(port: u16) -> [Value; 3] {
    [
        string(&format!("127.0.0.1:{port}")),
        string("<local>"),
        (REG_DWORD, 1u32.to_le_bytes().to_vec()),
    ]
}

pub fn apply(enabled: bool, port: u16) -> Result<bool, String> {
    let key = Key::open()?;
    if enabled {
        let old = [
            key.read(NAMES[0])?,
            key.read(NAMES[1])?,
            key.read(NAMES[2])?,
        ];
        let backup = serde_json::to_vec(&(port, old)).map_err(|e| e.to_string())?;
        key.set(BACKUP, Some(&(REG_BINARY, backup)))?;
        for (name, value) in NAMES.into_iter().zip(values(port)) {
            key.set(name, Some(&value))?;
        }
    } else {
        let Some((REG_BINARY, data)) = key.read(BACKUP)? else {
            return Ok(false);
        };
        let (port, old): (u16, [Option<Value>; 3]) =
            serde_json::from_slice(&data).map_err(|e| e.to_string())?;
        let installed = values(port);
        if key.read(NAMES[0])?.as_ref() != Some(&installed[0]) {
            key.set(BACKUP, None)?;
            return Ok(false);
        }
        // Restore the server last so interrupted recovery can be retried.
        for i in [2, 1, 0] {
            if key.read(NAMES[i])?.as_ref() == Some(&installed[i]) {
                key.set(NAMES[i], old[i].as_ref())?;
            }
        }
        key.set(BACKUP, None)?;
    }
    Ok(true)
}
