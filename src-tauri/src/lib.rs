use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::io::Seek;
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime};
use tauri::Manager;

#[derive(Serialize)]
struct HostSnapshot {
    os: String,
    hostname: String,
    arch: String,
    hardware_serial: Option<String>,
    zcc_version: Option<String>,
    zdx_process_running: bool,
    log_text: String,
    /// Recent ZSAUpm traceroute/webload tails used to learn ZDX probe host:port.
    zdx_probe_log: String,
}

#[derive(Serialize)]
struct CommandOutput {
    code: i32,
    stdout: String,
    stderr: String,
}

fn scratch_dir() -> PathBuf {
    std::env::temp_dir().join("pacs-site-validator")
}

fn managed_dir() -> PathBuf {
    scratch_dir().join("iperf-managed")
}

fn os_name() -> String {
    match std::env::consts::OS {
        "macos" => "darwin".to_string(),
        "windows" => "win32".to_string(),
        other => other.to_string(),
    }
}

fn hostname() -> String {
    Command::new("hostname")
        .output()
        .ok()
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "unknown".to_string())
}

/// Local hardware serial used by ZDX as SHA-256(`hw_serial`) on device detail.
fn hardware_serial() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let output = Command::new("ioreg")
            .args(["-rd1", "-c", "IOPlatformExpertDevice"])
            .output()
            .ok()?;
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("\"IOPlatformSerialNumber\" = \"") {
                let value = rest.trim_end_matches('"').trim();
                if !value.is_empty() {
                    return Some(value.to_string());
                }
            }
        }
        return None;
    }
    #[cfg(target_os = "windows")]
    {
        let script = r#"(Get-CimInstance -ClassName Win32_BIOS).SerialNumber"#;
        return command_text(
            "powershell",
            &["-NoProfile", "-NonInteractive", "-Command", script],
        )
        .map(|value| value.lines().map(str::trim).find(|line| !line.is_empty()).unwrap_or("").to_string())
        .filter(|value| !value.is_empty() && !value.eq_ignore_ascii_case("SerialNumber"));
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

fn command_text(program: &str, args: &[&str]) -> Option<String> {
    let output = Command::new(program).args(args).output().ok()?;
    let mut text = String::from_utf8_lossy(&output.stdout).to_string();
    text.push_str(&String::from_utf8_lossy(&output.stderr));
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() { None } else { Some(trimmed) }
}

fn zcc_version() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let plist = "/Applications/Zscaler/Zscaler.app/Contents/Info.plist";
        if !Path::new(plist).exists() {
            return None;
        }
        return command_text("plutil", &["-extract", "CFBundleShortVersionString", "raw", "-o", "-", plist]);
    }
    #[cfg(target_os = "windows")]
    {
        let script = r#"
          $keys = @(
            'HKLM:\SOFTWARE\Zscaler\App',
            'HKLM:\SOFTWARE\WOW6432Node\Zscaler\App'
          )
          foreach ($key in $keys) {
            try {
              $item = Get-ItemProperty $key -ErrorAction Stop
              if ($item.Version) { Write-Output $item.Version; exit 0 }
            } catch {}
          }
          $paths = @(
            "$env:ProgramFiles\Zscaler\ZSATunnel\ZSATunnel.exe",
            "${env:ProgramFiles(x86)}\Zscaler\ZSATunnel\ZSATunnel.exe"
          )
          foreach ($path in $paths) {
            if (Test-Path $path) {
              Write-Output (Get-Item $path).VersionInfo.FileVersion
              exit 0
            }
          }
        "#;
        return command_text("powershell", &["-NoProfile", "-Command", script]);
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

fn zdx_running() -> bool {
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("tasklist").output();
        let text = output
            .ok()
            .map(|value| String::from_utf8_lossy(&value.stdout).to_lowercase())
            .unwrap_or_default();
        return text.contains("zsaupm") || text.contains("upm");
    }
    #[cfg(not(target_os = "windows"))]
    {
        for pattern in ["ZSAUpm", "UPM", "Zscaler"] {
            if let Ok(output) = Command::new("pgrep").args(["-l", "-i", "-f", pattern]).output() {
                let text = String::from_utf8_lossy(&output.stdout).to_lowercase();
                if text.contains("upm") || text.contains("zsaupm") {
                    return true;
                }
            }
        }
        false
    }
}

fn log_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    #[cfg(target_os = "macos")]
    roots.push(PathBuf::from("/Library/Application Support/Zscaler"));
    #[cfg(target_os = "windows")]
    {
        if let Some(program_data) = std::env::var_os("ProgramData") {
            roots.push(PathBuf::from(program_data).join("Zscaler"));
        }
        if let Some(program_files) = std::env::var_os("ProgramFiles") {
            roots.push(PathBuf::from(program_files).join("Zscaler"));
        }
    }
    roots
}

fn log_priority(path: &Path) -> u8 {
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    // ZPA tunnel/broker evidence lives in ZSATunnel; UPM device logs drown the budget if sorted alphabetically.
    if name.contains("zsatunnel") {
        0
    } else if name.contains("zsaservice") {
        1
    } else if name.contains("tunnel") || name.contains("zpn") {
        2
    } else if name.contains("ztraceroute") || name.contains("zwebload") {
        3
    } else {
        9
    }
}

fn is_zdx_probe_log(path: &Path) -> bool {
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if name.ends_with(".zip") {
        return false;
    }
    name.contains("ztraceroute") || name.contains("zwebload")
}

/// Dedicated tails of UPM traceroute/webload logs — source of ZDX probe host + tcpPort.
fn collect_zdx_probe_log() -> String {
    let mut files = Vec::new();
    for root in log_roots() {
        walk_logs(&root, &mut files, 0);
    }
    let cutoff = SystemTime::now() - Duration::from_secs(7 * 24 * 3600);
    files.retain(|path| {
        is_zdx_probe_log(path)
            && fs::metadata(path)
                .and_then(|meta| meta.modified())
                .map(|modified| modified >= cutoff)
                .unwrap_or(false)
    });
    files.sort_by(|left, right| {
        let left_mtime = fs::metadata(left).and_then(|meta| meta.modified()).ok();
        let right_mtime = fs::metadata(right).and_then(|meta| meta.modified()).ok();
        right_mtime.cmp(&left_mtime)
    });
    files.truncate(12);
    let mut out = String::new();
    for path in files {
        if out.len() > 2_000_000 {
            break;
        }
        if let Ok(mut file) = fs::File::open(&path) {
            let len = file.metadata().map(|meta| meta.len()).unwrap_or(0);
            let tail = 768_000u64;
            if len > tail {
                let _ = file.seek(std::io::SeekFrom::End(-(tail as i64)));
            }
            let mut buf = String::new();
            if file.read_to_string(&mut buf).is_ok() {
                out.push_str(&format!("--- {}\n", path.display()));
                out.push_str(&buf);
                out.push('\n');
            }
        }
    }
    out
}

fn collect_logs() -> String {
    let mut files = Vec::new();
    for root in log_roots() {
        walk_logs(&root, &mut files, 0);
    }
    let cutoff = SystemTime::now() - Duration::from_secs(48 * 3600);
    files.retain(|path| {
        fs::metadata(path)
            .and_then(|meta| meta.modified())
            .map(|modified| modified >= cutoff)
            .unwrap_or(false)
    });
    files.sort_by(|left, right| {
        let by_priority = log_priority(left).cmp(&log_priority(right));
        if by_priority != std::cmp::Ordering::Equal {
            return by_priority;
        }
        let left_mtime = fs::metadata(left).and_then(|meta| meta.modified()).ok();
        let right_mtime = fs::metadata(right).and_then(|meta| meta.modified()).ok();
        right_mtime.cmp(&left_mtime)
    });
    files.truncate(40);
    let mut out = String::new();
    for path in files {
        if out.len() > 1_500_000 {
            break;
        }
        if let Ok(mut file) = fs::File::open(&path) {
            let len = file.metadata().map(|meta| meta.len()).unwrap_or(0);
            // Tunnel logs are chatty; keep a larger tail so protocol/broker lines survive.
            let tail = if log_priority(&path) <= 1 { 512_000 } else { 262_144 };
            if len > tail {
                let _ = file.seek(std::io::SeekFrom::Start(len - tail));
            }
            let mut buf = Vec::new();
            let _ = file.read_to_end(&mut buf);
            out.push_str(&String::from_utf8_lossy(&buf));
            out.push('\n');
        }
    }
    out
}

fn walk_logs(dir: &Path, files: &mut Vec<PathBuf>, depth: u8) {
    if depth > 4 {
        return;
    }
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk_logs(&path, files, depth + 1);
            continue;
        }
        let name = path.file_name().and_then(|value| value.to_str()).unwrap_or("");
        if name.ends_with(".log") || name.ends_with(".txt") {
            files.push(path);
        }
    }
}

fn iperf_folder() -> String {
    let arch = match std::env::consts::ARCH {
        "aarch64" => "arm64",
        "x86_64" => "x64",
        _ => "x64",
    };
    let os = if cfg!(windows) { "windows" } else { "darwin" };
    format!("{os}-{arch}")
}

fn bundled_iperf_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    let folder = iperf_folder();
    if let Ok(resource) = app.path().resource_dir() {
        for candidate in [resource.join("iperf").join(&folder), resource.join("resources").join("iperf").join(&folder)] {
            if candidate.is_dir() {
                return Some(candidate);
            }
        }
    }
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("iperf").join(folder);
    if dev.is_dir() { Some(dev) } else { None }
}

fn is_iperf_name(path: &Path) -> bool {
    matches!(path.file_name().and_then(|name| name.to_str()), Some("iperf3") | Some("iperf3.exe"))
}

fn find_iperf_in_dir(dir: &Path) -> Result<PathBuf, String> {
    fs::read_dir(dir)
        .map_err(|error| format!("Could not read {}: {error}", dir.display()))?
        .flatten()
        .map(|entry| entry.path())
        .find(|path| is_iperf_name(path))
        .ok_or_else(|| format!("No iperf3 binary in {}", dir.display()))
}

fn find_iperf() -> Option<PathBuf> {
    let name = if cfg!(windows) { "iperf3.exe" } else { "iperf3" };
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn clear_mac_quarantine(path: &Path) {
    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("xattr")
            .args(["-dr", "com.apple.quarantine"])
            .arg(path)
            .status();
        let _ = Command::new("xattr")
            .args(["-dr", "com.apple.provenance"])
            .arg(path)
            .status();
    }
    let _ = path;
}

fn copy_dir(source: &Path, dest: &Path) -> Result<(), String> {
    fs::create_dir_all(dest).map_err(|error| error.to_string())?;
    for entry in fs::read_dir(source).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let target = dest.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), &target).map_err(|error| error.to_string())?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&target, fs::Permissions::from_mode(0o755));
            }
        }
    }
    clear_mac_quarantine(dest);
    Ok(())
}

fn verify_iperf_runs(path: &Path) -> Result<String, String> {
    if !path.is_file() {
        return Err(format!("iperf3 path is missing: {}", path.display()));
    }
    let output = Command::new(path)
        .arg("--version")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|error| {
            format!(
                "Could not execute {}: {error}. On macOS, Gatekeeper may block an unsigned helper — rebuild with npm run fetch-iperf and restart the app.",
                path.display()
            )
        })?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if !output.status.success() {
        return Err(format!(
            "iperf3 --version failed at {} (exit {:?}): {}",
            path.display(),
            output.status.code(),
            if stderr.is_empty() { stdout } else { stderr }
        ));
    }
    Ok(if stdout.is_empty() { stderr } else { stdout })
}

fn remove_managed() -> Result<(), String> {
    let dir = managed_dir();
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn save_on_main(app: &tauri::AppHandle, name: String, bytes: Vec<u8>) -> Result<Option<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let picked = rfd::FileDialog::new().set_file_name(&name).save_file();
        let _ = tx.send(picked);
    })
    .map_err(|error| error.to_string())?;
    let picked = rx.recv().map_err(|error| error.to_string())?;
    let Some(path) = picked else {
        return Ok(None);
    };
    let mut file = fs::File::create(&path).map_err(|error| error.to_string())?;
    file.write_all(&bytes).map_err(|error| error.to_string())?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
fn host_snapshot() -> HostSnapshot {
    HostSnapshot {
        os: os_name(),
        hostname: hostname(),
        arch: std::env::consts::ARCH.to_string(),
        hardware_serial: hardware_serial(),
        zcc_version: zcc_version(),
        zdx_process_running: zdx_running(),
        log_text: collect_logs(),
        zdx_probe_log: collect_zdx_probe_log(),
    }
}

#[tauri::command]
fn cleanup_managed_iperf() -> Result<(), String> {
    remove_managed()
}

#[tauri::command]
fn remove_staged_iperf() -> Result<(), String> {
    remove_managed()
}

#[tauri::command]
fn iperf_version() -> Option<String> {
    let path = find_iperf()?;
    command_text(path.to_str()?, &["--version"])
}

/// Resolve a runnable iperf 3.21 binary.
/// On macOS/Linux, run the bundled binary in place (avoid temp copies that Gatekeeper blocks).
/// On Windows, stage into a temp dir so Cygwin DLLs sit beside iperf3.exe.
#[tauri::command]
fn stage_iperf(app: tauri::AppHandle) -> Result<String, String> {
    let source = bundled_iperf_dir(&app).ok_or_else(|| {
        format!(
            "Bundled iperf 3.21 was not found for {}. Run npm run fetch-iperf on a Mac, or place the Windows Cygwin 3.21 files under resources/iperf/windows-x64/.",
            iperf_folder()
        )
    })?;

    let binary = if cfg!(windows) {
        let dest = managed_dir();
        if dest.exists() {
            fs::remove_dir_all(&dest).map_err(|error| error.to_string())?;
        }
        copy_dir(&source, &dest)?;
        find_iperf_in_dir(&dest)?
    } else {
        find_iperf_in_dir(&source)?
    };

    let version = verify_iperf_runs(&binary)?;
    if !version.to_lowercase().contains("iperf 3.21") && !version.contains("3.21") {
        return Err(format!(
            "Resolved iperf at {} but version was not 3.21: {}",
            binary.display(),
            version.chars().take(120).collect::<String>()
        ));
    }
    Ok(binary.display().to_string())
}

#[tauri::command]
fn run_iperf(binary: String, args: Vec<String>) -> Result<CommandOutput, String> {
    let program = if binary.is_empty() {
        find_iperf().ok_or_else(|| "iperf3 3.21 was not found on PATH.".to_string())?
    } else {
        PathBuf::from(&binary)
    };
    if !is_iperf_name(&program) {
        return Err(format!(
            "Refusing to run a program that is not iperf3: {}",
            program.display()
        ));
    }
    if !program.is_file() {
        return Err(format!("iperf3 binary is missing: {}", program.display()));
    }
    let mut child = Command::new(&program)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| {
            format!(
                "Failed to start {}: {error}. If this is the bundled helper on macOS, Gatekeeper may be blocking it — run npm run fetch-iperf and relaunch.",
                program.display()
            )
        })?;

    // Drain pipes while iperf runs. A 60-second --json report is larger than the
    // macOS pipe buffer (~64 KiB). Waiting for exit before reading leaves iperf
    // blocked on a full stdout pipe, so the run hits the 120-second timeout even
    // though the connection to the server succeeded.
    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let stdout_reader = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(mut pipe) = stdout_pipe {
            let _ = pipe.read_to_string(&mut text);
        }
        text
    });
    let stderr_reader = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(mut pipe) = stderr_pipe {
            let _ = pipe.read_to_string(&mut text);
        }
        text
    });

    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|error| error.to_string())? {
            break status;
        }
        if started.elapsed() > Duration::from_secs(120) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = stdout_reader.join();
            let _ = stderr_reader.join();
            return Err(format!(
                "iperf3 timed out after 120 seconds ({})",
                program.display()
            ));
        }
        std::thread::sleep(Duration::from_millis(200));
    };

    let stdout = stdout_reader.join().unwrap_or_default();
    let stderr = stderr_reader.join().unwrap_or_default();
    Ok(CommandOutput {
        code: status.code().unwrap_or(1),
        stdout,
        stderr,
    })
}

#[tauri::command]
fn tcp_rtt(host: String, port: u16, samples: u32) -> Vec<f64> {
    let mut results = Vec::new();
    let count = samples.min(20);
    for _ in 0..count {
        let started = Instant::now();
        let addresses = match (host.as_str(), port).to_socket_addrs() {
            Ok(addresses) => addresses,
            Err(_) => break,
        };
        let mut connected = false;
        for address in addresses {
            if TcpStream::connect_timeout(&address, Duration::from_secs(3)).is_ok() {
                results.push(started.elapsed().as_secs_f64() * 1000.0);
                connected = true;
                break;
            }
        }
        if !connected && results.is_empty() {
            break;
        }
    }
    results
}

#[tauri::command]
fn save_text(app: tauri::AppHandle, name: String, contents: String) -> Result<Option<String>, String> {
    save_on_main(&app, name, contents.into_bytes())
}

#[tauri::command]
fn save_bytes(app: tauri::AppHandle, name: String, bytes: Vec<u8>) -> Result<Option<String>, String> {
    save_on_main(&app, name, bytes)
}

#[tauri::command]
fn close_window(app: tauri::AppHandle) -> Result<(), String> {
    app.exit(0);
    Ok(())
}

#[derive(Deserialize)]
struct HttpRequestArgs {
    method: String,
    url: String,
    body: Option<String>,
    headers: HashMap<String, String>,
}

#[derive(Serialize)]
struct HttpResponsePayload {
    status: u16,
    text: String,
    body: serde_json::Value,
}

/// OneAPI calls go through Rust so they are not subject to WKWebView CORS / "Load failed".
#[tauri::command]
async fn http_request(args: HttpRequestArgs) -> Result<HttpResponsePayload, String> {
    let method = args.method.to_uppercase();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| error.to_string())?;
    let mut request = match method.as_str() {
        "GET" => client.get(&args.url),
        "POST" => client.post(&args.url),
        "PUT" => client.put(&args.url),
        "PATCH" => client.patch(&args.url),
        "DELETE" => client.delete(&args.url),
        other => return Err(format!("Unsupported HTTP method: {other}")),
    };
    for (key, value) in &args.headers {
        request = request.header(key, value);
    }
    if let Some(body) = args.body.as_ref() {
        request = request.body(body.clone());
    }
    let response = request.send().await.map_err(|error| format!("OneAPI request failed: {error}"))?;
    let status = response.status().as_u16();
    let text = response.text().await.map_err(|error| error.to_string())?;
    let truncated = text.chars().take(180).collect::<String>();
    let body = serde_json::from_str(&text).unwrap_or(serde_json::Value::Null);
    Ok(HttpResponsePayload {
        status,
        text: truncated,
        body,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let _ = remove_managed();
            let _ = fs::create_dir_all(scratch_dir());
            let _ = app.handle();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            host_snapshot,
            cleanup_managed_iperf,
            remove_staged_iperf,
            iperf_version,
            stage_iperf,
            run_iperf,
            tcp_rtt,
            save_text,
            save_bytes,
            close_window,
            http_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running the site validator");
}
