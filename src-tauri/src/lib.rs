mod downloader;
mod dpi;
mod guard;
#[cfg(windows)]
mod instance;
mod maintenance;
#[cfg(windows)]
mod proxy_settings;
mod security;
mod settings;
mod telemetry;
mod tg_proxy;
mod updates;
mod vpn;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::process::Command;
use tauri::{
    Manager, WindowEvent,
    tray::{MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

fn stop_all() {
    let _ = vpn::disconnect_vpn();
    dpi::stop_winws_on_exit();
    tg_proxy::stop_tg_proxy_on_exit();
}

#[cfg(windows)]
#[tauri::command]
fn get_running_processes() -> Result<Vec<String>, String> {
    let mut command = Command::new("tasklist.exe");
    command.args(["/FO", "CSV", "/NH"]);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let output = command.output().map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    let processes = String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| line.trim().strip_prefix('"')?.split('"').next())
        .filter(|name| name.to_ascii_lowercase().ends_with(".exe"))
        .map(str::to_owned)
        .collect::<std::collections::BTreeSet<_>>();
    Ok(processes.into_iter().collect())
}

#[tauri::command]
fn tray_action(app: tauri::AppHandle, action: &str) -> tauri::Result<()> {
    if let Some(panel) = app.get_webview_window("tray") {
        panel.hide()?;
    }
    match action {
        "open" => {
            if let Some(main) = app.get_webview_window("main") {
                main.unminimize()?;
                main.show()?;
                main.set_focus()?;
            }
        }
        "exit" => {
            stop_all();
            app.exit(0);
        }
        _ => {}
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    let instance = match instance::Instance::acquire() {
        Ok(Some(instance)) => instance,
        Ok(None) => return,
        Err(error) => {
            eprintln!("AltFy startup failed: {error}");
            return;
        }
    };
    let app = tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn_blocking(move || vpn::reset_proxy_on_startup(handle));
            if let Some(panel) = app.get_webview_window("tray") {
                let popup = panel.clone();
                panel.on_window_event(move |event| match event {
                    WindowEvent::Focused(false) => {
                        let _ = popup.hide();
                    }
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = popup.hide();
                    }
                    _ => {}
                });
            }
            TrayIconBuilder::new()
                .icon(tauri::include_image!("icons/tray.png"))
                .tooltip("AltFy")
                .on_tray_icon_event(|icon, event| {
                    let TrayIconEvent::Click {
                        position,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    else {
                        return;
                    };
                    let Some(panel) = icon.app_handle().get_webview_window("tray") else {
                        return;
                    };
                    if let Ok(Some(monitor)) = panel.monitor_from_point(position.x, position.y) {
                        let area = monitor.work_area();
                        let scale = monitor.scale_factor();
                        let fit = |cursor: f64, start: i32, length: u32, size: f64| {
                            let margin = (8.0 * scale) as i32;
                            let min = start + margin;
                            let max = start + length as i32 - (size * scale).ceil() as i32 - margin;
                            (cursor as i32 - (size * scale) as i32 - margin)
                                .clamp(min, max.max(min))
                        };
                        let _ = panel.set_position(tauri::PhysicalPosition::new(
                            fit(position.x, area.position.x, area.size.width, 312.0),
                            fit(position.y, area.position.y, area.size.height, 338.0),
                        ));
                    }
                    let _ = panel.show();
                    let _ = panel.set_focus();
                })
                .build(app)?;
            if let Some(window) = app.get_webview_window("main") {
                if !std::env::args_os().any(|arg| arg == "--tray") {
                    window.show()?;
                }
                let hidden_window = window.clone();
                let app_handle = app.handle().clone();
                let _ = window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        if settings::settings(&app_handle)
                            .unwrap_or_default()
                            .minimize_to_tray
                        {
                            api.prevent_close();
                            let _ = hidden_window.hide();
                        } else {
                            stop_all();
                            api.prevent_close();
                            app_handle.exit(0);
                        }
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            maintenance::restore_network,
            maintenance::backup_settings,
            maintenance::read_backup,
            maintenance::is_elevated,
            maintenance::restart_elevated,
            updates::install_update,
            updates::updates_configured,
            tray_action,
            telemetry::vpn_speed_test,
            telemetry::external_address,
            get_running_processes,
            downloader::update_binary,
            downloader::get_binary_status,
            downloader::check_app_updates,
            vpn::check_network_diagnostics,
            tg_proxy::start_tg_proxy,
            tg_proxy::stop_tg_proxy,
            tg_proxy::get_tg_proxy_status,
            guard::kill_switch_active,
            security::telegram_secret,
            tg_proxy::open_external_url,
            dpi::start_byedpi_auto,
            dpi::stop_byedpi,
            dpi::start_zapret,
            dpi::stop_dpi,
            dpi::cancel_dpi_scan,
            dpi::set_dpi_enabled,
            dpi::list_zapret_presets,
            dpi::get_dpi_versions,
            dpi::get_dpi_state,
            dpi::get_system_dns,
            dpi::set_system_dns,
            dpi::repair_windivert,
            dpi::update_ipset,
            dpi::update_hosts,
            dpi::scan_dpi_strategies,
            dpi::test_dpi_strategy,
            vpn::extract_subscription_from_page,
            vpn::import_vpn_source,
            vpn::update_vpn_subscription,
            vpn::delete_vpn_item,
            vpn::get_vpn_state,
            vpn::initial_vpn_server,
            vpn::select_vpn_server,
            vpn::ping_vpn_servers,
            vpn::connect_vpn,
            vpn::disconnect_vpn,
            vpn::get_vpn_status,
            settings::get_app_settings,
            settings::windows_startup,
            settings::save_settings,
            settings::get_device_hwid
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    #[cfg(windows)]
    instance.listen(app.handle().clone()).expect("AltFy activation listener");
    app.run(|_, event| {
        if matches!(
            event,
            tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }
        ) {
            stop_all();
        }
    });
}
