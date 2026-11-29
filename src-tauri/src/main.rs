#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::net::TcpStream;
use std::time::Duration;
use tauri::Manager;

#[cfg(not(debug_assertions))]
use std::sync::Mutex;
#[cfg(not(debug_assertions))]
use tauri::async_runtime::Receiver;
#[cfg(not(debug_assertions))]
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
#[cfg(not(debug_assertions))]
use tauri_plugin_shell::ShellExt;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;
const FIREWALL_RULE_NAME: &str = "Mexpol AI Local Core";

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

#[cfg(target_os = "windows")]
fn run_hidden_command(program: &str, args: &[&str]) -> std::io::Result<std::process::Output> {
    let mut command = std::process::Command::new(program);
    command.args(args).creation_flags(CREATE_NO_WINDOW);
    command.output()
}

#[cfg(target_os = "windows")]
fn diagnose_firewall_rule() -> Value {
    let rule_arg = format!("name={FIREWALL_RULE_NAME}");
    match run_hidden_command(
        "netsh",
        &["advfirewall", "firewall", "show", "rule", &rule_arg],
    ) {
        Ok(output) => {
            let text = format!(
                "{}{}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            );
            let lower = text.to_lowercase();
            let present =
                !lower.contains("no rules match") && lower.contains("mexpol ai local core");
            let enabled = lower.contains("enabled: yes")
                || lower.contains("enabled: ja")
                || lower.contains("aktiviert: ja")
                || lower.contains("włączone: tak");
            let profile = text.lines().find_map(|line| {
                let trimmed = line.trim();
                if trimmed.to_lowercase().starts_with("profile") {
                    trimmed.split_once(':').map(|(_, value)| value.trim().to_string())
                } else {
                    None
                }
            });
            json!({
                "name": FIREWALL_RULE_NAME,
                "supported": true,
                "present": present,
                "enabled": enabled,
                "profile": profile,
                "raw": text.chars().take(1500).collect::<String>()
            })
        }
        Err(error) => json!({
            "name": FIREWALL_RULE_NAME,
            "supported": true,
            "present": false,
            "enabled": false,
            "profile": null,
            "raw": error.to_string()
        }),
    }
}

#[cfg(not(target_os = "windows"))]
fn diagnose_firewall_rule() -> Value {
    json!({
        "name": FIREWALL_RULE_NAME,
        "supported": false,
        "present": false,
        "enabled": false,
        "profile": null,
        "raw": "Windows-only check"
    })
}

/// Read-only startup checks that work even when the Node core has not bound
/// port 3000 yet. The loading screen calls this to explain what is wrong.
#[tauri::command]
fn diagnose_startup(app: tauri::AppHandle) -> Result<Value, String> {
    let port = std::env::var("PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(3000);
    let address = format!("127.0.0.1:{port}")
        .parse::<std::net::SocketAddr>()
        .map_err(|error| error.to_string())?;
    let loopback_reachable = TcpStream::connect_timeout(&address, Duration::from_millis(1200)).is_ok();
    let server_bundle_exists = app
        .path()
        .resource_dir()
        .map(|dir| dir.join("core").join("server.cjs").exists())
        .unwrap_or(false);

    Ok(json!({
        "appVersion": env!("CARGO_PKG_VERSION"),
        "port": port,
        "loopbackReachable": loopback_reachable,
        "serverBundleExists": server_bundle_exists,
        "firewallRule": diagnose_firewall_rule(),
        "platform": std::env::consts::OS
    }))
}

/// Add the inbound TCP 3000 rule. Try silently first (installers are elevated),
/// then ask for administrator approval through PowerShell if that fails.
#[tauri::command]
fn fix_firewall() -> Result<Value, String> {
    #[cfg(target_os = "windows")]
    {
        let add_args = [
            "advfirewall",
            "firewall",
            "add",
            "rule",
            "name=Mexpol AI Local Core",
            "dir=in",
            "action=allow",
            "protocol=TCP",
            "localport=3000",
            "profile=domain,private",
        ];

        let direct_error = match run_hidden_command("netsh", &add_args) {
            Ok(output) if output.status.success() => {
                return Ok(json!({
                    "ok": true,
                    "method": "netsh",
                    "message": "Windows Firewall rule is now configured.",
                    "detail": String::from_utf8_lossy(&output.stdout).trim().to_string(),
                    "rule": diagnose_firewall_rule()
                }))
            }
            Ok(output) => format!(
                "{} {}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            ),
            Err(error) => error.to_string(),
        };

        let script = r#"$netshArgs = @('advfirewall','firewall','add','rule','"name=Mexpol AI Local Core"','dir=in','action=allow','protocol=TCP','localport=3000','profile=domain,private')
$process = Start-Process -FilePath 'netsh.exe' -ArgumentList $netshArgs -Verb RunAs -Wait -PassThru
if ($process.ExitCode -ne 0) { exit $process.ExitCode }"#;

        match run_hidden_command(
            "powershell.exe",
            &["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script],
        ) {
            Ok(output) if output.status.success() => Ok(json!({
                "ok": true,
                "method": "powershell-runas",
                "message": "Windows Firewall rule is now configured (administrator approved).",
                "detail": String::from_utf8_lossy(&output.stdout).trim().to_string(),
                "rule": diagnose_firewall_rule()
            })),
            Ok(output) => Ok(json!({
                "ok": false,
                "method": "powershell-runas",
                "message": "Windows Firewall was not changed. Approve the administrator prompt and retry.",
                "detail": format!("{} {} {}", direct_error, String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr)),
                "rule": diagnose_firewall_rule()
            })),
            Err(error) => Ok(json!({
                "ok": false,
                "method": "powershell-runas",
                "message": "Windows Firewall was not changed. Approve the administrator prompt and retry.",
                "detail": format!("{direct_error} {error}"),
                "rule": diagnose_firewall_rule()
            })),
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        Ok(json!({
            "ok": false,
            "method": "unsupported",
            "message": "Windows Firewall setup is only available on Windows.",
            "detail": "",
            "rule": diagnose_firewall_rule()
        }))
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![diagnose_startup, fix_firewall])
        .setup(|app| {
            #[cfg(debug_assertions)]
            let _ = app;

            #[cfg(not(debug_assertions))]
            {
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
