use std::io;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use windows_sys::Win32::{
    Foundation::{WAIT_ABANDONED, WAIT_OBJECT_0, WAIT_TIMEOUT},
    System::Threading::{
        CreateEventW, CreateMutexW, INFINITE, ReleaseMutex, SetEvent, WaitForSingleObject,
    },
};

pub struct Instance {
    lock: OwnedHandle,
    show: OwnedHandle,
}

fn handle(raw: *mut std::ffi::c_void) -> io::Result<OwnedHandle> {
    if raw.is_null() {
        return Err(io::Error::last_os_error());
    }
    // The caller supplies a newly opened Windows kernel handle.
    Ok(unsafe { OwnedHandle::from_raw_handle(raw) })
}

impl Instance {
    pub fn acquire() -> io::Result<Option<Self>> {
        let args: Vec<_> = std::env::args_os().collect();
        Self::open(
            r"Local\com.altfy.app",
            !args.iter().any(|a| a == "--tray"),
            if args.iter().any(|a| a == "--after-elevation") {
                30000
            } else {
                0
            },
        )
    }

    fn open(prefix: &str, visible: bool, timeout: u32) -> io::Result<Option<Self>> {
        let name = |suffix: &str| {
            format!("{prefix}.{suffix}\0")
                .encode_utf16()
                .collect::<Vec<_>>()
        };
        // Open the auto-reset event first so clicks during WebView startup are retained.
        let show = handle(unsafe { CreateEventW(std::ptr::null(), 0, 0, name("show").as_ptr()) })?;
        let lock = handle(unsafe { CreateMutexW(std::ptr::null(), 0, name("instance").as_ptr()) })?;
        match unsafe { WaitForSingleObject(lock.as_raw_handle(), timeout) } {
            WAIT_OBJECT_0 | WAIT_ABANDONED => Ok(Some(Self { lock, show })),
            WAIT_TIMEOUT => {
                if visible && unsafe { SetEvent(show.as_raw_handle()) } == 0 {
                    return Err(io::Error::last_os_error());
                }
                Ok(None)
            }
            _ => Err(io::Error::last_os_error()),
        }
    }

    pub fn listen(&self, app: tauri::AppHandle) -> io::Result<()> {
        let show = self.show.try_clone()?;
        std::thread::Builder::new()
            .name("altfy-activate".into())
            .spawn(move || {
                while unsafe { WaitForSingleObject(show.as_raw_handle(), INFINITE) }
                    == WAIT_OBJECT_0
                {
                    let _ = crate::tray_action(app.clone(), "open");
                }
            })?;
        Ok(())
    }
}

impl Drop for Instance {
    fn drop(&mut self) {
        // run() keeps this guard on the acquiring thread throughout the event loop.
        unsafe { ReleaseMutex(self.lock.as_raw_handle()) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn second_launch_signals_only_for_interactive_startup() {
        let name = format!(r"Local\AltFy.test.{}", std::process::id());
        let first = Instance::open(&name, true, 0).unwrap().unwrap();
        for visible in [false, true] {
            std::thread::scope(|s| {
                s.spawn(|| assert!(Instance::open(&name, visible, 0).unwrap().is_none()));
            });
            let result = unsafe { WaitForSingleObject(first.show.as_raw_handle(), 0) };
            assert_eq!(result, if visible { WAIT_OBJECT_0 } else { WAIT_TIMEOUT });
        }
        std::thread::scope(|s| {
            s.spawn(|| assert!(Instance::open(&name, true, 2000).unwrap().is_some()));
            drop(first);
        });
    }
}
