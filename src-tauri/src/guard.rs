#[cfg(windows)]
mod wfp {
    use std::{
        os::windows::ffi::OsStrExt,
        path::Path,
        ptr::{null, null_mut},
        sync::Mutex,
    };
    use windows_sys::Win32::{
        Foundation::HANDLE,
        NetworkManagement::{
            IpHelper::ConvertInterfaceAliasToLuid, Ndis::NET_LUID_LH, WindowsFilteringPlatform::*,
        },
    };

    // Dynamic sessions disappear with the UI process, even on abnormal exit.
    struct Session(HANDLE);
    // WFP handles can be closed from any thread. Access is serialized by ACTIVE.
    unsafe impl Send for Session {}
    impl Drop for Session {
        fn drop(&mut self) {
            unsafe {
                FwpmEngineClose0(self.0);
            }
        }
    }
    static ACTIVE: Mutex<Option<Session>> = Mutex::new(None);

    fn check(code: u32) -> Result<(), String> {
        if code == 0 {
            Ok(())
        } else {
            Err(format!(
                "Kill Switch: ошибка Windows {code:#x}. Проверьте права администратора и службу BFE."
            ))
        }
    }

    pub fn enabled() -> bool {
        ACTIVE.lock().is_ok_and(|s| s.is_some())
    }
    pub fn release() {
        if let Ok(mut session) = ACTIVE.lock() {
            session.take();
        }
    }

    pub fn arm(exe: &Path) -> Result<(), String> {
        let path: Vec<u16> = exe.as_os_str().encode_wide().chain([0]).collect();
        let alias: Vec<u16> = "AltFy-TUN\0".encode_utf16().collect();
        let mut title: Vec<u16> = "AltFy Kill Switch\0".encode_utf16().collect();
        let mut luid = NET_LUID_LH::default();
        let mut engine = null_mut();
        let mut app_id = null_mut();
        let session = FWPM_SESSION0 {
            flags: FWPM_SESSION_FLAG_DYNAMIC,
            ..Default::default()
        };
        // All condition data remains live through FilterAdd. Commit both families together.
        unsafe {
            check(ConvertInterfaceAliasToLuid(alias.as_ptr(), &mut luid))?;
            check(FwpmEngineOpen0(null(), 10, null(), &session, &mut engine))?;
            let active = Session(engine);
            check(FwpmTransactionBegin0(engine, 0))?;
            check(FwpmGetAppIdFromFileName0(path.as_ptr(), &mut app_id))?;
            let mut conditions = [
                FWPM_FILTER_CONDITION0 {
                    fieldKey: FWPM_CONDITION_ALE_APP_ID,
                    matchType: FWP_MATCH_NOT_EQUAL,
                    conditionValue: FWP_CONDITION_VALUE0 {
                        r#type: FWP_BYTE_BLOB_TYPE,
                        Anonymous: FWP_CONDITION_VALUE0_0 { byteBlob: app_id },
                    },
                },
                FWPM_FILTER_CONDITION0 {
                    fieldKey: FWPM_CONDITION_IP_LOCAL_INTERFACE,
                    matchType: FWP_MATCH_NOT_EQUAL,
                    conditionValue: FWP_CONDITION_VALUE0 {
                        r#type: FWP_UINT64,
                        Anonymous: FWP_CONDITION_VALUE0_0 {
                            uint64: &mut luid.Value,
                        },
                    },
                },
                FWPM_FILTER_CONDITION0 {
                    fieldKey: FWPM_CONDITION_FLAGS,
                    matchType: FWP_MATCH_FLAGS_NONE_SET,
                    conditionValue: FWP_CONDITION_VALUE0 {
                        r#type: FWP_UINT32,
                        Anonymous: FWP_CONDITION_VALUE0_0 {
                            uint32: FWP_CONDITION_FLAG_IS_LOOPBACK,
                        },
                    },
                },
            ];
            let result = [
                FWPM_LAYER_ALE_AUTH_CONNECT_V4,
                FWPM_LAYER_ALE_AUTH_CONNECT_V6,
            ]
            .into_iter()
            .try_for_each(|layer| {
                let mut filter = FWPM_FILTER0::default();
                filter.displayData.name = title.as_mut_ptr();
                filter.layerKey = layer;
                filter.subLayerKey = FWPM_SUBLAYER_UNIVERSAL;
                filter.action.r#type = FWP_ACTION_BLOCK;
                filter.numFilterConditions = conditions.len() as u32;
                filter.filterCondition = conditions.as_mut_ptr();
                check(FwpmFilterAdd0(engine, &filter, null_mut(), null_mut()))
            });
            FwpmFreeMemory0((&mut app_id as *mut *mut FWP_BYTE_BLOB).cast());
            result?;
            check(FwpmTransactionCommit0(engine))?;
            *ACTIVE.lock().map_err(|e| e.to_string())? = Some(active);
        }
        Ok(())
    }
}
#[cfg(windows)]
pub use wfp::*;
#[cfg(not(windows))]
pub fn arm(_: &std::path::Path) -> Result<(), String> {
    Err("Kill Switch доступен в Windows".into())
}
#[cfg(not(windows))]
pub fn release() {}
#[cfg(not(windows))]
pub fn enabled() -> bool {
    false
}

#[tauri::command]
pub fn kill_switch_active() -> bool {
    enabled()
}
