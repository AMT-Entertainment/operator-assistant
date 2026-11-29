#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(debug_assertions))]
use std::sync::Mutex;
#[cfg(not(debug_assertions))]
use tauri::async_runtime::Receiver;
#[cfg(not(debug_assertions))]
use tauri::Manager;
#[cfg(not(debug_assertions))]
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
#[cfg(not(debug_assertions))]
use tauri_plugin_shell::ShellExt;

// Keep the local Node core alive for the lifetime of the app. The receiver is
// retained so shell events are not dropped while the child is running.
#[cfg(not(debug_assertions))]
struct CoreProcess {
    _events: Mutex<Option<Receiver<CommandEvent>>>,
    child: Mutex<Option<CommandChild>>,
}

#[cfg(not(debug_assertions))]
impl CoreProcess {
    fn new(events: Receiver<CommandEvent>, child: CommandChild) -> Self {
        Self {
            _events: Mutex::new(Some(events)),
            child: Mutex::new(Some(child)),
        }
    }
}

#[cfg(not(debug_assertions))]
impl Drop for CoreProcess {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(child) = guard.take() {
                let _ = child.kill();
            }
        }
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            #[cfg(debug_assertions)]
            let _ = app;

            #[cfg(not(debug_assertions))]
            {
                use std::{net::TcpStream, time::Duration};

                let app_data_dir = app.path().app_data_dir()?;
                std::fs::create_dir_all(&app_data_dir)?;
                let resource_dir = app.path().resource_dir()?;
                let server_bundle = resource_dir.join("core").join("server.cjs");
                let sample_data = resource_dir.join("data-sample");

                let sidecar = app.shell().sidecar("mexpol-core")?;
                let (events, child) = sidecar
                    .arg(server_bundle.to_string_lossy().as_ref())
                    .env("NODE_ENV", "production")
                    .env("MEXPOL_APP_VERSION", env!("CARGO_PKG_VERSION"))
                    .env("PORT", "3000")
                    .env("OPERATOR_APPDATA_DIR", app_data_dir.to_string_lossy().as_ref())
                    .env("MEXPOL_SAMPLE_DATA_DIR", sample_data.to_string_lossy().as_ref())
                    .kill_on_drop(true)
                    .spawn()?;
                app.manage(CoreProcess::new(events, child));

                // Give the local core a moment to bind port 3000 before the UI boots.
                for _ in 0..40 {
                    if TcpStream::connect("127.0.0.1:3000").is_ok() {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Mexpol AI");
}
