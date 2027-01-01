//! Language-server processes (Phase 10A §17).
//!
//! The webview owns the protocol (JSON-RPC, capabilities, Monaco). This module
//! decides whether a server may run at all, and moves framed messages:
//!
//! - **Workspace trust is enforced here.** A server's folder must be inside a
//!   folder the person trusted through a native confirmation that the webview
//!   cannot answer for them. Trust is keyed by canonical path, so a symlink
//!   alias and its target are the same folder. `/` and the home folder itself
//!   can never be trusted as a whole.
//! - **Executable authorization.** A built-in server runs without a prompt
//!   only as a bare executable name found on PATH with the exact arguments in
//!   `src/lsp/servers.json`, the manifest the webview also reads. Anything
//!   else (a configured path, changed arguments, a custom server) needs a
//!   one-time native approval of that exact path and argument list. Shells and
//!   command wrappers are refused outright, also behind a symlink.
//! - **Environment:** the credential-free allow-list, with PATH from the
//!   person's login shell in a trusted folder.
//! - **Lifetime:** every server leads its own process group. Stopping it,
//!   reloading the window or quitting Glyph ends the whole group, so helpers
//!   such as tsserver or rust-analyzer's proc-macro server cannot outlive it.
//!   Servers also get Glyph's process id (LSP `processId`) and stdin EOF.
//! - **Framing and bounds:** `Content-Length` frames, 16 MiB per message,
//!   ordered batches, at most 64 MiB queued, the last 64 lines of stderr.
//!
//! Nothing here downloads or installs a server.

use std::collections::{HashMap, VecDeque};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::mpsc;

use crate::shell::{is_shell_interpreter, login_search_path, resolve_configured_program, run_blocking_command};

const MAX_MESSAGE_BYTES: usize = 16 * 1024 * 1024;
const MAX_QUEUED_BYTES: usize = 64 * 1024 * 1024;
const MAX_HEADER_BYTES: usize = 8 * 1024;
const MAX_BATCH: usize = 256;
const OUTBOUND_QUEUE: usize = 1024;
const STDERR_LINES: usize = 64;
const MAX_SERVERS: usize = 16;
const MAX_TRUSTED_ROOTS: usize = 256;
const MAX_APPROVALS: usize = 64;
/// Folders Glyph checked a pull request out into (PHASE10B §16).
const MAX_EXCLUDED: usize = 1024;
const STOP_GRACE: Duration = Duration::from_millis(1500);
const EXIT_REAP: Duration = Duration::from_secs(2);
const LOGIN_PATH_TTL: Duration = Duration::from_secs(60);
const TRUST_FILE: &str = "language-server-trust.json";
const MANIFEST_JSON: &str = include_str!("../../src/lsp/servers.json");

/// Never a language server, whatever the name on PATH: they run arbitrary
/// commands from their arguments. (Shells come from `is_shell_interpreter`.)
const WRAPPERS: &[&str] = &[
    "fish", "dash", "ksh", "mksh", "csh", "tcsh", "nu", "elvish", "xonsh", "env", "sudo", "doas", "osascript",
    "xargs", "nohup", "script", "time", "exec",
];

static NEXT_ID: AtomicU32 = AtomicU32::new(1);

// ---------- manifest ----------

#[derive(Deserialize, Clone, Debug, PartialEq)]
pub struct Launch {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
}

#[derive(Deserialize)]
struct ManifestServer {
    id: String,
    launch: Vec<Launch>,
    #[serde(default, rename = "versionArgs")]
    version_args: Option<Vec<String>>,
}

#[derive(Deserialize)]
struct Manifest {
    servers: Vec<ManifestServer>,
}

struct BuiltIn {
    launch: Vec<Launch>,
    version_args: Vec<String>,
}

fn builtins() -> &'static HashMap<String, BuiltIn> {
    static BUILTINS: OnceLock<HashMap<String, BuiltIn>> = OnceLock::new();
    BUILTINS.get_or_init(|| {
        // A malformed manifest is a build defect (tested), never a reason to
        // allow anything: an empty table means every launch needs approval.
        let manifest: Manifest = serde_json::from_str(MANIFEST_JSON).unwrap_or(Manifest { servers: vec![] });
        manifest
            .servers
            .into_iter()
            .map(|server| {
                let version_args = server.version_args.unwrap_or_else(|| vec!["--version".into()]);
                (server.id, BuiltIn { launch: server.launch, version_args })
            })
            .collect()
    })
}

// ---------- trust store ----------

/// One executable the person approved for one server id, exactly as run.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ApprovedCommand {
    pub server_id: String,
    pub path: String,
    pub args: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TrustStore {
    #[serde(default)]
    pub roots: Vec<String>,
    #[serde(default)]
    pub approved: Vec<ApprovedCommand>,
    /// Folders never trusted through a trusted folder above them: a pull
    /// request's checkout (PHASE10B §16). Trusting such a folder itself,
    /// after the native confirmation, is the only way to trust it.
    #[serde(default)]
    pub excluded: Vec<String>,
}

impl TrustStore {
    fn normalized(mut self) -> Self {
        self.roots.retain(|root| Path::new(root).is_absolute() && !root.chars().any(char::is_control));
        self.roots.sort();
        self.roots.dedup();
        self.roots.truncate(MAX_TRUSTED_ROOTS);
        let mut seen = Vec::new();
        self.approved.retain(|item| {
            let valid = valid_server_id(&item.server_id) && Path::new(&item.path).is_absolute() && valid_args(&item.args).is_ok();
            let fresh = !seen.contains(item);
            if valid && fresh { seen.push(item.clone()); }
            valid && fresh
        });
        self.approved.truncate(MAX_APPROVALS);
        self.excluded.retain(|folder| Path::new(folder).is_absolute() && !folder.chars().any(char::is_control));
        self.excluded.sort();
        self.excluded.dedup();
        self.excluded.truncate(MAX_EXCLUDED);
        self
    }

    /// The trusted folder serving `path`: the most specific trusted root,
    /// unless an excluded folder more specific than that root contains it.
    pub fn root_for(&self, path: &Path) -> Option<PathBuf> {
        let root = trusted_root_for(path, &self.roots)?;
        let depth = root.components().count();
        let excluded = self.excluded.iter().map(Path::new).any(|folder| path.starts_with(folder) && folder.components().count() > depth);
        (!excluded).then_some(root)
    }
}

/// Read the stored list. The unreleased first draft stored a bare array of
/// roots; anything unreadable trusts nothing.
pub fn parse_trust(text: &str) -> TrustStore {
    if let Ok(store) = serde_json::from_str::<TrustStore>(text) {
        return store.normalized();
    }
    if let Ok(roots) = serde_json::from_str::<Vec<String>>(text) {
        return TrustStore { roots, approved: vec![], excluded: vec![] }.normalized();
    }
    TrustStore::default()
}

fn valid_server_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
}

fn valid_args(args: &[String]) -> Result<(), String> {
    if args.len() > 64 || args.iter().any(|a| a.len() > 4096 || a.contains('\0')) {
        return Err("Invalid server arguments.".into());
    }
    Ok(())
}

/// The canonical form used for trust: an existing absolute local directory.
pub fn canonical_root(root: &str) -> Result<PathBuf, String> {
    let path = Path::new(root);
    if root.is_empty() || !path.is_absolute() || root.chars().any(char::is_control) {
        return Err("A language server needs an absolute local workspace folder.".into());
    }
    let canonical = path.canonicalize().map_err(|_| format!("Workspace folder not found: {root}"))?;
    if !canonical.is_dir() {
        return Err(format!("Not a folder: {root}"));
    }
    Ok(canonical)
}

/// Folders too broad to trust whole: servers would index everything below.
pub fn too_broad(canonical: &Path, home: Option<&Path>) -> bool {
    canonical.parent().is_none() || home.is_some_and(|home| home == canonical)
}

/// The most specific trusted folder containing `path` (component-wise).
pub fn trusted_root_for(path: &Path, roots: &[String]) -> Option<PathBuf> {
    roots
        .iter()
        .map(PathBuf::from)
        .filter(|root| path.starts_with(root))
        .max_by_key(|root| root.components().count())
}

fn home_canonical() -> Option<PathBuf> {
    dirs::home_dir().and_then(|home| home.canonicalize().ok())
}

// ---------- executable authorization ----------

#[derive(Debug, PartialEq, Eq)]
pub enum Authorization {
    BuiltIn,
    Approved,
    NeedsApproval,
}

fn file_name(path: &Path) -> String {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
    if cfg!(windows) {
        name.to_ascii_lowercase().trim_end_matches(".exe").to_string()
    } else {
        name
    }
}

fn is_wrapper(name: &str) -> bool {
    is_shell_interpreter(name) || WRAPPERS.contains(&name)
}

/// Decide whether `program` may run as `server_id`. `requested` is what the
/// webview asked for; `program` is what PATH resolution found; `target` is
/// the canonical file it points at.
pub fn authorize(
    server_id: &str,
    requested: &str,
    program: &Path,
    target: &Path,
    args: &[String],
    approved: &[ApprovedCommand],
) -> Result<Authorization, String> {
    for name in [file_name(program), file_name(target)] {
        if is_wrapper(&name) {
            return Err(format!("{name} runs other commands, so Glyph never starts it as a language server."));
        }
    }
    let bare = !requested.contains('/') && !requested.contains('\\');
    if bare && file_name(program) == requested {
        if let Some(builtin) = builtins().get(server_id) {
            if builtin.launch.iter().any(|launch| launch.command == requested && launch.args == args) {
                return Ok(Authorization::BuiltIn);
            }
        }
    }
    let path = program.to_string_lossy();
    if approved.iter().any(|a| a.server_id == server_id && a.path == path && a.args == args) {
        return Ok(Authorization::Approved);
    }
    Ok(Authorization::NeedsApproval)
}

// ---------- state ----------

/// Events delivered to the window that started the server, in order.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LspEvent {
    Message { body: String },
    Exited { code: Option<i32>, error: Option<String>, stderr: Vec<String> },
}

struct Session {
    window: String,
    root: PathBuf,
    server_id: String,
    program: PathBuf,
    args: Vec<String>,
    pid: Option<u32>,
    started: Instant,
    outbound: mpsc::Sender<Vec<u8>>,
    queued: Arc<AtomicUsize>,
    stderr: Arc<Mutex<VecDeque<String>>>,
    child: Arc<tokio::sync::Mutex<Option<Child>>>,
}

#[derive(Default)]
pub struct LspState {
    sessions: Mutex<HashMap<u32, Arc<Session>>>,
    trust: Mutex<Option<TrustStore>>,
    /// One native prompt at a time; a second request re-checks after it.
    prompt: tokio::sync::Mutex<()>,
    login_paths: Mutex<HashMap<PathBuf, (Instant, Option<OsString>)>>,
}

impl LspState {
    fn session(&self, id: u32) -> Option<Arc<Session>> {
        self.sessions.lock().ok().and_then(|sessions| sessions.get(&id).cloned())
    }

    fn take_sessions(&self, keep: impl Fn(&Session) -> bool) -> Vec<Arc<Session>> {
        let Ok(mut sessions) = self.sessions.lock() else { return vec![] };
        let ids: Vec<u32> = sessions.iter().filter(|(_, s)| !keep(s)).map(|(id, _)| *id).collect();
        ids.into_iter().filter_map(|id| sessions.remove(&id)).collect()
    }

    fn login_path(&self, cwd: &Path) -> Option<OsString> {
        if let Ok(cache) = self.login_paths.lock() {
            if let Some((at, value)) = cache.get(cwd) {
                if at.elapsed() < LOGIN_PATH_TTL {
                    return value.clone();
                }
            }
        }
        let value = login_search_path(cwd).map(|login| login.path);
        if let Ok(mut cache) = self.login_paths.lock() {
            if cache.len() > 32 { cache.clear(); }
            cache.insert(cwd.to_path_buf(), (Instant::now(), value.clone()));
        }
        value
    }
}

fn trust_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join(TRUST_FILE))
}

fn load_trust(app: &AppHandle, state: &LspState) -> TrustStore {
    let mut guard = state.trust.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(store) = guard.as_ref() {
        return store.clone();
    }
    let store = trust_path(app)
        .and_then(|path| std::fs::read_to_string(path).ok())
        .map(|text| parse_trust(&text))
        .unwrap_or_default();
    *guard = Some(store.clone());
    store
}

fn save_trust(app: &AppHandle, state: &LspState, store: TrustStore) -> Result<(), String> {
    let store = store.normalized();
    let path = trust_path(app).ok_or("No app data folder for the trust list.")?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&store).map_err(|e| e.to_string())?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&temp, &path).map_err(|e| e.to_string())?;
    *state.trust.lock().unwrap_or_else(|e| e.into_inner()) = Some(store);
    Ok(())
}

fn main_window_only(window: &tauri::Window) -> Result<(), String> {
    if window.label() == "main" { Ok(()) } else { Err("Only the main window manages language servers.".into()) }
}

async fn confirm(app: &AppHandle, window: &tauri::Window, title: &str, message: String, accept: &str) -> bool {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(accept.into(), "Cancel".into()))
        .parent(window)
        .show(move |confirmed| {
            let _ = tx.send(confirmed);
        });
    rx.await.unwrap_or(false)
}

// ---------- trust commands ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrustInfo {
    roots: Vec<String>,
    approved: Vec<ApprovedCommand>,
}

#[tauri::command]
pub fn lsp_trust_list(app: AppHandle, state: State<'_, LspState>) -> TrustInfo {
    let store = load_trust(&app, &state);
    TrustInfo { roots: store.roots, approved: store.approved }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RootTrust {
    root: String,
    canonical: Option<String>,
    /// The trusted folder that contains this one, if any.
    trusted_root: Option<String>,
}

/// Canonical forms and trust for folders the webview holds (which may be
/// symlink aliases or not exist any more).
#[tauri::command]
pub async fn lsp_trust_status(app: AppHandle, state: State<'_, LspState>, roots: Vec<String>) -> Result<Vec<RootTrust>, String> {
    let trust = load_trust(&app, &state);
    let roots: Vec<String> = roots.into_iter().take(64).collect();
    run_blocking_command(move || {
        Ok(roots
            .into_iter()
            .map(|root| {
                let canonical = canonical_root(&root).ok();
                let trusted_root = canonical
                    .as_ref()
                    .and_then(|path| trust.root_for(path))
                    .map(|path| path.to_string_lossy().into_owned());
                RootTrust { root, canonical: canonical.map(|path| path.to_string_lossy().into_owned()), trusted_root }
            })
            .collect())
    })
    .await
}

/// Trust a folder for language servers after a native confirmation, or stop
/// trusting it (which stops every server inside it). Returns the canonical
/// folder, or an error when the person declined.
#[tauri::command]
pub async fn lsp_set_trust(
    app: AppHandle,
    window: tauri::Window,
    state: State<'_, LspState>,
    root: String,
    trusted: bool,
) -> Result<String, String> {
    main_window_only(&window)?;
    let lookup = root.clone();
    let canonical = run_blocking_command(move || canonical_root(&lookup)).await?;
    let key = canonical.to_string_lossy().into_owned();
    if !trusted {
        let mut store = load_trust(&app, &state);
        store.roots.retain(|item| !Path::new(item).starts_with(&canonical));
        save_trust(&app, &state, store)?;
        let ended = state.take_sessions(|session| !session.root.starts_with(&canonical));
        for session in ended {
            end_session(session, STOP_GRACE).await;
        }
        return Ok(key);
    }
    if too_broad(&canonical, home_canonical().as_deref()) {
        return Err("Trust a project folder rather than your whole home folder or disk.".into());
    }
    let _prompt = state.prompt.lock().await;
    if load_trust(&app, &state).root_for(&canonical).is_some() {
        return Ok(key);
    }
    let message = format!(
        "Trust “{}” for language servers?\n\nLanguage servers you have installed will run in this folder when you open its files. They can run code from the project, such as build scripts, compiler plugins and configuration. Glyph never installs a server.",
        key
    );
    if !confirm(&app, &window, "Trust folder for language servers", message, "Trust Folder").await {
        return Err("Not trusted.".into());
    }
    let mut store = load_trust(&app, &state);
    store.roots.push(key.clone());
    save_trust(&app, &state, store)?;
    Ok(key)
}

/// Never trust `folder` through a trusted folder above it: Glyph checked a
/// pull request out there (PHASE10B §16), and a language server could run
/// its code. Only trusting the folder itself, after the native
/// confirmation, overrides this. Folders that no longer exist are dropped.
#[tauri::command]
pub async fn lsp_trust_exclude(app: AppHandle, window: tauri::Window, state: State<'_, LspState>, folder: String) -> Result<String, String> {
    main_window_only(&window)?;
    let lookup = folder.clone();
    let canonical = run_blocking_command(move || canonical_root(&lookup)).await?;
    let key = canonical.to_string_lossy().into_owned();
    let _prompt = state.prompt.lock().await;
    let mut store = load_trust(&app, &state);
    store.excluded.retain(|item| Path::new(item).is_dir());
    if !store.excluded.contains(&key) {
        if store.excluded.len() >= MAX_EXCLUDED {
            return Err(format!("Glyph keeps at most {MAX_EXCLUDED} pull request folders untrusted. Remove old pull request worktrees first."));
        }
        store.excluded.push(key.clone());
    }
    save_trust(&app, &state, store)?;
    // A server already running for a trusted folder above it serves none of
    // its files from now on.
    Ok(key)
}

/// Withdraw approval of a custom executable and stop servers using it.
#[tauri::command]
pub async fn lsp_revoke_command(
    app: AppHandle,
    window: tauri::Window,
    state: State<'_, LspState>,
    server_id: String,
    path: String,
    args: Vec<String>,
) -> Result<(), String> {
    main_window_only(&window)?;
    let mut store = load_trust(&app, &state);
    store.approved.retain(|a| !(a.server_id == server_id && a.path == path && a.args == args));
    save_trust(&app, &state, store)?;
    let program = PathBuf::from(&path);
    let ended = state.take_sessions(|s| !(s.server_id == server_id && s.program == program && s.args == args));
    for session in ended {
        end_session(session, STOP_GRACE).await;
    }
    Ok(())
}

// ---------- detection ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LspResolved {
    command: String,
    path: Option<String>,
}

fn resolve_in(command: &str, login_path: Option<&OsString>) -> Option<PathBuf> {
    if command.is_empty() || command.len() > 1024 || command.chars().any(char::is_control) {
        return None;
    }
    if Path::new(command).is_absolute() || command.contains('/') || command.contains('\\') {
        return resolve_configured_program(command).ok();
    }
    if let Some(paths) = login_path {
        for dir in std::env::split_paths(paths) {
            let candidate = dir.join(command);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    resolve_configured_program(command).ok()
}

/// Find candidate executables without running them. PATH comes from the
/// login shell in `root` only when that folder is trusted; otherwise from
/// the home folder, so detection never runs shell setup inside an untrusted
/// project.
#[tauri::command]
pub async fn lsp_resolve(
    app: AppHandle,
    state: State<'_, LspState>,
    commands: Vec<String>,
    root: Option<String>,
) -> Result<Vec<LspResolved>, String> {
    let commands: Vec<String> = commands.into_iter().take(64).collect();
    let trust = load_trust(&app, &state);
    let app = app.clone();
    run_blocking_command(move || {
        let state = app.state::<LspState>();
        let cwd = root
            .as_deref()
            .and_then(|r| canonical_root(r).ok())
            .filter(|r| trust.root_for(r).is_some())
            .or_else(home_canonical);
        let login = cwd.and_then(|cwd| state.login_path(&cwd));
        Ok(commands
            .into_iter()
            .map(|command| {
                let path = resolve_in(&command, login.as_ref()).map(|p| p.to_string_lossy().into_owned());
                LspResolved { command, path }
            })
            .collect())
    })
    .await
}

fn clean_env(cmd: &mut Command, login_path: Option<OsString>) {
    cmd.env_clear();
    for (key, value) in std::env::vars_os() {
        if let Some(name) = key.to_str() {
            if env_passthrough(name) {
                cmd.env(&key, value);
            }
        }
    }
    if let Some(path) = login_path {
        cmd.env("PATH", path);
    }
}

fn own_group(cmd: &mut Command) {
    #[cfg(unix)]
    cmd.process_group(0);
    #[cfg(not(unix))]
    let _ = cmd;
}

fn signal_group(pid: Option<u32>, signal: i32) {
    #[cfg(unix)]
    if let Some(pid) = pid.filter(|pid| *pid > 0 && *pid <= i32::MAX as u32) {
        // The leader's id names its group, and POSIX does not reuse an id
        // while that group still has members, so this cannot hit a stranger.
        unsafe { libc::kill(-(pid as libc::pid_t), signal) };
    }
    #[cfg(not(unix))]
    let _ = (pid, signal);
}

#[cfg(unix)]
const SIGTERM: i32 = libc::SIGTERM;
#[cfg(unix)]
const SIGKILL: i32 = libc::SIGKILL;
#[cfg(not(unix))]
const SIGTERM: i32 = 15;
#[cfg(not(unix))]
const SIGKILL: i32 = 9;

/// Run `<server> --version` (or the manifest's version arguments) for the
/// Settings list, on request only. The executable must already be allowed:
/// this never prompts and never runs inside a project folder.
#[tauri::command]
pub async fn lsp_version(
    app: AppHandle,
    window: tauri::Window,
    state: State<'_, LspState>,
    server_id: String,
    command: String,
    args: Vec<String>,
) -> Result<String, String> {
    main_window_only(&window)?;
    valid_args(&args)?;
    let approved = load_trust(&app, &state).approved;
    let lookup = command.clone();
    let handle = app.clone();
    let (program, target) = run_blocking_command(move || {
        let login = home_canonical().and_then(|home| handle.state::<LspState>().login_path(&home));
        let program = resolve_in(&lookup, login.as_ref()).ok_or_else(|| format!("{lookup} was not found."))?;
        let target = program.canonicalize().map_err(|e| e.to_string())?;
        Ok((program, target))
    })
    .await?;
    match authorize(&server_id, &command, &program, &target, &args, &approved)? {
        Authorization::NeedsApproval => return Err("Start this server once to approve it first.".into()),
        Authorization::BuiltIn | Authorization::Approved => {}
    }
    let version_args = builtins().get(&server_id).map(|b| b.version_args.clone()).unwrap_or_else(|| vec!["--version".into()]);
    let mut cmd = Command::new(&program);
    cmd.args(version_args).current_dir(std::env::temp_dir());
    clean_env(&mut cmd, None);
    own_group(&mut cmd);
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    let child = cmd.spawn().map_err(|e| e.to_string())?;
    let pid = child.id();
    let output = match tokio::time::timeout(Duration::from_secs(4), child.wait_with_output()).await {
        Ok(output) => output.map_err(|e| e.to_string())?,
        Err(_) => {
            signal_group(pid, SIGKILL);
            return Err("timed out".into());
        }
    };
    signal_group(pid, SIGKILL);
    let text = if output.stdout.is_empty() { output.stderr } else { output.stdout };
    let text = String::from_utf8_lossy(&text[..text.len().min(4096)]).trim().to_string();
    Ok(text.lines().next().unwrap_or("").chars().take(200).collect())
}

// ---------- sessions ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LspStarted {
    id: u32,
    /// Glyph's own process id, for the LSP `processId` parent check.
    client_pid: u32,
    /// The executable that runs, for status and Settings.
    program: String,
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn lsp_start(
    app: AppHandle,
    window: tauri::Window,
    state: State<'_, LspState>,
    root: String,
    server_id: String,
    command: String,
    args: Vec<String>,
    on_event: Channel<LspEvent>,
) -> Result<LspStarted, String> {
    main_window_only(&window)?;
    if !valid_server_id(&server_id) {
        return Err("Invalid server id.".into());
    }
    valid_args(&args)?;
    let lookup = root.clone();
    let canonical = run_blocking_command(move || canonical_root(&lookup)).await?;
    let Some(trusted_root) = load_trust(&app, &state).root_for(&canonical) else {
        return Err("This workspace is not trusted for language servers.".into());
    };
    if state.sessions.lock().map_err(|e| e.to_string())?.len() >= MAX_SERVERS {
        return Err(format!("At most {MAX_SERVERS} language servers can run at once. Stop one first."));
    }
    let lookup = command.clone();
    let handle = app.clone();
    let cwd = canonical.clone();
    let (program, target, login) = run_blocking_command(move || {
        let login = handle.state::<LspState>().login_path(&cwd);
        let program = resolve_in(&lookup, login.as_ref()).ok_or_else(|| format!("{lookup} was not found on PATH."))?;
        let target = program.canonicalize().map_err(|e| format!("{}: {e}", program.display()))?;
        if !target.is_file() {
            return Err(format!("{} is not a file.", program.display()));
        }
        Ok((program, target, login))
    })
    .await?;

    let approved = load_trust(&app, &state).approved;
    if authorize(&server_id, &command, &program, &target, &args, &approved)? == Authorization::NeedsApproval {
        let _prompt = state.prompt.lock().await;
        let approved = load_trust(&app, &state).approved;
        if authorize(&server_id, &command, &program, &target, &args, &approved)? == Authorization::NeedsApproval {
            let shown_args = if args.is_empty() { "(no arguments)".to_string() } else { args.join(" ") };
            let message = format!(
                "Allow this program to run as the “{server_id}” language server?\n\n{}\n{shown_args}\n\nIt will run in trusted folders when you open matching files. Approve only a program you installed and recognise.",
                program.display()
            );
            if !confirm(&app, &window, "Allow language server", message, "Allow").await {
                return Err("Not approved.".into());
            }
            let mut store = load_trust(&app, &state);
            store.approved.push(ApprovedCommand {
                server_id: server_id.clone(),
                path: program.to_string_lossy().into_owned(),
                args: args.clone(),
            });
            save_trust(&app, &state, store)?;
        }
    }
    // Trust may have been withdrawn while the prompt was open.
    if load_trust(&app, &state).root_for(&canonical) != Some(trusted_root) {
        return Err("This workspace is not trusted for language servers.".into());
    }

    let mut cmd = Command::new(&program);
    cmd.args(&args).current_dir(&canonical);
    clean_env(&mut cmd, login);
    own_group(&mut cmd);
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    let mut child = cmd.spawn().map_err(|e| format!("Could not start {}: {e}", program.display()))?;
    let (Some(mut stdin), Some(stdout), Some(stderr)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
        signal_group(child.id(), SIGKILL);
        return Err("The server's pipes could not be opened.".into());
    };
    let pid = child.id();
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let (tx, mut rx) = mpsc::channel::<Vec<u8>>(OUTBOUND_QUEUE);
    let queued = Arc::new(AtomicUsize::new(0));
    let stderr_lines = Arc::new(Mutex::new(VecDeque::new()));
    let child = Arc::new(tokio::sync::Mutex::new(Some(child)));
    let session = Arc::new(Session {
        window: window.label().to_string(),
        root: canonical,
        server_id,
        program: program.clone(),
        args,
        pid,
        started: Instant::now(),
        outbound: tx,
        queued: queued.clone(),
        stderr: stderr_lines.clone(),
        child: child.clone(),
    });
    state.sessions.lock().map_err(|e| e.to_string())?.insert(id, session);

    // Writer: batches go out in order; a closed pipe ends the task, and so
    // does the session going away (its sender drops, closing stdin).
    tauri::async_runtime::spawn(async move {
        while let Some(bytes) = rx.recv().await {
            let size = bytes.len();
            let ok = stdin.write_all(&bytes).await.is_ok() && stdin.flush().await.is_ok();
            queued.fetch_sub(size, Ordering::AcqRel);
            if !ok {
                break;
            }
        }
    });
    // Stderr: keep the tail for Settings and crash explanations (local only).
    {
        let lines = stderr_lines.clone();
        tauri::async_runtime::spawn(async move {
            let mut reader = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                let mut tail = lines.lock().unwrap_or_else(|e| e.into_inner());
                if tail.len() >= STDERR_LINES {
                    tail.pop_front();
                }
                tail.push_back(line.chars().take(500).collect());
            }
        });
    }
    // Reader: forward bodies; when output ends or breaks, end the group and
    // report the exit once.
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut reader = BufReader::new(stdout);
        let error = read_frames(&mut reader, |body| {
            let _ = on_event.send(LspEvent::Message { body });
        })
        .await
        .err();
        let code = end_child(&child, pid, Duration::ZERO).await;
        let stderr: Vec<String> = stderr_lines.lock().map(|t| t.iter().cloned().collect()).unwrap_or_default();
        let _ = on_event.send(LspEvent::Exited { code, error, stderr });
        if let Some(state) = app_handle.try_state::<LspState>() {
            if let Ok(mut sessions) = state.sessions.lock() {
                sessions.remove(&id);
            }
        }
    });
    Ok(LspStarted { id, client_pid: std::process::id(), program: program.to_string_lossy().into_owned() })
}

/// End a server and its process group. With a grace period the group gets
/// SIGTERM first (the webview has already sent shutdown and exit).
async fn end_child(child: &tokio::sync::Mutex<Option<Child>>, pid: Option<u32>, grace: Duration) -> Option<i32> {
    let mut guard = child.lock().await;
    let mut process = guard.take()?;
    if !grace.is_zero() {
        signal_group(pid, SIGTERM);
        if let Ok(Ok(status)) = tokio::time::timeout(grace, process.wait()).await {
            signal_group(pid, SIGKILL);
            return status.code();
        }
    }
    signal_group(pid, SIGKILL);
    let _ = process.start_kill();
    match tokio::time::timeout(EXIT_REAP, process.wait()).await {
        Ok(Ok(status)) => status.code(),
        _ => None,
    }
}

async fn end_session(session: Arc<Session>, grace: Duration) {
    end_child(&session.child, session.pid, grace).await;
}

async fn read_frames<R: tokio::io::AsyncRead + Unpin>(reader: &mut BufReader<R>, mut deliver: impl FnMut(String)) -> Result<(), String> {
    loop {
        let mut header = String::new();
        loop {
            let mut line = Vec::new();
            let read = (&mut *reader)
                .take(MAX_HEADER_BYTES as u64 + 2)
                .read_until(b'\n', &mut line)
                .await
                .map_err(|e| e.to_string())?;
            if read == 0 {
                return if header.is_empty() { Ok(()) } else { Err("stream ended inside a header".into()) };
            }
            if line.last() != Some(&b'\n') {
                return Err("header too large".into());
            }
            let line = String::from_utf8(line).map_err(|_| "header is not UTF-8".to_string())?;
            if line == "\r\n" || line == "\n" {
                break;
            }
            header.push_str(line.trim_end_matches(['\r', '\n']));
            header.push_str("\r\n");
            if header.len() > MAX_HEADER_BYTES {
                return Err("header too large".into());
            }
        }
        let length = content_length(&header)?;
        let mut body = vec![0u8; length];
        reader.read_exact(&mut body).await.map_err(|e| e.to_string())?;
        let body = String::from_utf8(body).map_err(|_| "message is not UTF-8".to_string())?;
        deliver(body);
    }
}

/// Send messages in order. A batch is framed and queued as one unit, so it
/// is never partly sent; separate invocations are ordered by the webview.
#[tauri::command]
pub async fn lsp_send(window: tauri::Window, state: State<'_, LspState>, id: u32, bodies: Vec<String>) -> Result<(), String> {
    if bodies.is_empty() {
        return Ok(());
    }
    if bodies.len() > MAX_BATCH || bodies.iter().any(|body| body.len() > MAX_MESSAGE_BYTES) {
        return Err("Message too large for a language server.".into());
    }
    let session = state.session(id).ok_or("That language server is no longer running.")?;
    if session.window != window.label() {
        return Err("That language server belongs to another window.".into());
    }
    let mut bytes = Vec::with_capacity(bodies.iter().map(|b| b.len() + 32).sum());
    for body in &bodies {
        bytes.extend_from_slice(&frame(body));
    }
    let size = bytes.len();
    if session.queued.fetch_add(size, Ordering::AcqRel) + size > MAX_QUEUED_BYTES {
        session.queued.fetch_sub(size, Ordering::AcqRel);
        return Err("The language server is not reading its input.".into());
    }
    session.outbound.try_send(bytes).map_err(|e| {
        session.queued.fetch_sub(size, Ordering::AcqRel);
        match e {
            mpsc::error::TrySendError::Full(_) => "The language server is not reading its input.".to_string(),
            mpsc::error::TrySendError::Closed(_) => "That language server is no longer running.".to_string(),
        }
    })
}

#[tauri::command]
pub async fn lsp_stop(window: tauri::Window, state: State<'_, LspState>, id: u32) -> Result<(), String> {
    let label = window.label().to_string();
    let session = state.sessions.lock().ok().and_then(|mut sessions| {
        if sessions.get(&id).is_some_and(|s| s.window == label) { sessions.remove(&id) } else { None }
    });
    if let Some(session) = session {
        end_session(session, STOP_GRACE).await;
    }
    Ok(())
}

/// End every server this window started: a reloaded page starts clean
/// instead of leaving servers nobody can reach.
#[tauri::command]
pub async fn lsp_reset(window: tauri::Window, state: State<'_, LspState>) -> Result<u32, String> {
    let label = window.label().to_string();
    let ended = state.take_sessions(|session| session.window != label);
    let count = ended.len() as u32;
    for session in ended {
        end_session(session, Duration::ZERO).await;
    }
    Ok(count)
}

/// Quit or main-window teardown: signal every group now, without waiting.
pub fn shutdown_all(app: &AppHandle) {
    let Some(state) = app.try_state::<LspState>() else { return };
    for session in state.take_sessions(|_| false) {
        signal_group(session.pid, SIGKILL);
        if let Ok(mut guard) = session.child.try_lock() {
            if let Some(child) = guard.as_mut() {
                let _ = child.start_kill();
            }
        }
    }
}

static SAMPLER: Mutex<Option<sysinfo::System>> = Mutex::new(None);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LspSessionInfo {
    id: u32,
    root: String,
    server_id: String,
    program: String,
    pid: Option<u32>,
    uptime_ms: u64,
    /// Resident memory in bytes, when the OS reports it for this process.
    memory_bytes: Option<u64>,
    /// CPU since the previous sample, percent of one core; None on first sample.
    cpu_percent: Option<f32>,
    stderr: Vec<String>,
}

/// Running servers with memory and CPU where the OS reports them.
#[tauri::command]
pub fn lsp_sessions(state: State<'_, LspState>) -> Vec<LspSessionInfo> {
    let sessions: Vec<(u32, Arc<Session>)> = state
        .sessions
        .lock()
        .map(|s| s.iter().map(|(id, s)| (*id, s.clone())).collect())
        .unwrap_or_default();
    let pids: Vec<sysinfo::Pid> = sessions.iter().filter_map(|(_, s)| s.pid.map(sysinfo::Pid::from_u32)).collect();
    let mut sampler = SAMPLER.lock().unwrap_or_else(|e| e.into_inner());
    let first = sampler.is_none();
    let system = sampler.get_or_insert_with(sysinfo::System::new);
    system.refresh_processes(sysinfo::ProcessesToUpdate::Some(&pids));
    sessions
        .into_iter()
        .map(|(id, session)| {
            let process = session.pid.and_then(|pid| system.process(sysinfo::Pid::from_u32(pid)));
            LspSessionInfo {
                id,
                root: session.root.to_string_lossy().into_owned(),
                server_id: session.server_id.clone(),
                program: session.program.to_string_lossy().into_owned(),
                pid: session.pid,
                uptime_ms: session.started.elapsed().as_millis() as u64,
                memory_bytes: process.map(|p| p.memory()),
                cpu_percent: if first { None } else { process.map(|p| p.cpu_usage()) },
                stderr: session.stderr.lock().map(|t| t.iter().rev().take(8).rev().cloned().collect()).unwrap_or_default(),
            }
        })
        .collect()
}

// ---------- pure helpers (unit tested) ----------

/// Encode one JSON-RPC body as an LSP frame.
pub fn frame(body: &str) -> Vec<u8> {
    let mut out = format!("Content-Length: {}\r\n\r\n", body.len()).into_bytes();
    out.extend_from_slice(body.as_bytes());
    out
}

/// Parse the `Content-Length` from a header block; other headers are ignored.
pub fn content_length(header: &str) -> Result<usize, String> {
    let mut length = None;
    for line in header.split("\r\n").filter(|line| !line.is_empty()) {
        let (name, value) = line.split_once(':').ok_or("malformed header line")?;
        if name.trim().eq_ignore_ascii_case("content-length") {
            if length.is_some() {
                return Err("duplicate Content-Length".into());
            }
            length = Some(value.trim().parse::<usize>().map_err(|_| "invalid Content-Length")?);
        }
    }
    let length = length.ok_or("missing Content-Length")?;
    if length > MAX_MESSAGE_BYTES {
        return Err(format!("message of {length} bytes exceeds the {MAX_MESSAGE_BYTES}-byte limit"));
    }
    Ok(length)
}

/// Variables a language server needs to start: search path, home, locale,
/// temp, proxy and CA settings, plus toolchain locations. Nothing that holds a
/// credential by convention (tokens, keys, cloud profiles).
pub fn env_passthrough(name: &str) -> bool {
    const EXACT: &[&str] = &[
        "PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "TERM", "TZ",
        "TMPDIR", "TMP", "TEMP",
        "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy",
        "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS",
        // Toolchains servers look up to find their SDKs.
        "JAVA_HOME", "ANDROID_HOME", "ANDROID_SDK_ROOT", "GOPATH", "GOROOT", "GOFLAGS",
        "CARGO_HOME", "RUSTUP_HOME", "RUSTUP_TOOLCHAIN", "DEVELOPER_DIR", "SDKROOT",
        "DOTNET_ROOT", "FLUTTER_ROOT", "PYENV_ROOT", "VIRTUAL_ENV", "CONDA_PREFIX",
        "NVM_DIR", "VOLTA_HOME", "ASDF_DIR", "ASDF_DATA_DIR", "GEM_HOME", "GEM_PATH",
        "SystemRoot", "SYSTEMROOT", "windir", "ComSpec", "COMSPEC", "PATHEXT",
        "USERPROFILE", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles",
        "ProgramFiles(x86)", "CommonProgramFiles", "HOMEDRIVE", "HOMEPATH",
        "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE",
    ];
    EXACT.contains(&name) || name.starts_with("LC_") || name.starts_with("XDG_")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_and_parses_content_length() {
        let framed = frame("{\"a\":1}");
        assert_eq!(framed, b"Content-Length: 7\r\n\r\n{\"a\":1}".to_vec());
        assert_eq!(content_length("Content-Length: 12\r\nContent-Type: application/vscode-jsonrpc\r\n"), Ok(12));
        assert_eq!(content_length("content-length:3\r\n"), Ok(3));
        assert!(content_length("Content-Type: x\r\n").is_err());
        assert!(content_length("Content-Length: nope\r\n").is_err());
        assert!(content_length("Content-Length: 1\r\nContent-Length: 2\r\n").is_err());
        assert!(content_length(&format!("Content-Length: {}\r\n", MAX_MESSAGE_BYTES + 1)).is_err());
    }

    #[tokio::test]
    async fn reads_consecutive_and_split_frames_and_refuses_runaway_headers() {
        let mut bytes = frame("{\"id\":1}");
        bytes.extend(frame("{\"id\":2,\"text\":\"é😀\"}"));
        let mut reader = BufReader::new(&bytes[..]);
        let mut got = Vec::new();
        read_frames(&mut reader, |b| got.push(b)).await.unwrap();
        assert_eq!(got, vec!["{\"id\":1}".to_string(), "{\"id\":2,\"text\":\"é😀\"}".to_string()]);
        let truncated = b"Content-Length: 10\r\n\r\n{}".to_vec();
        let mut reader = BufReader::new(&truncated[..]);
        assert!(read_frames(&mut reader, |_| {}).await.is_err());
        let endless = vec![b'x'; MAX_HEADER_BYTES * 4];
        let mut reader = BufReader::new(&endless[..]);
        assert_eq!(read_frames(&mut reader, |_| {}).await, Err("header too large".into()));
    }

    #[test]
    fn passes_toolchain_variables_but_not_credentials() {
        for name in ["PATH", "HOME", "JAVA_HOME", "GOPATH", "LC_ALL", "XDG_CONFIG_HOME", "VIRTUAL_ENV"] {
            assert!(env_passthrough(name), "{name}");
        }
        for name in ["GH_TOKEN", "GITHUB_TOKEN", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "AWS_SECRET_ACCESS_KEY", "AWS_PROFILE", "NPM_TOKEN", "SSH_AUTH_SOCK"] {
            assert!(!env_passthrough(name), "{name}");
        }
    }

    #[test]
    fn trust_requires_an_existing_absolute_folder_and_is_component_wise() {
        assert!(canonical_root("relative/path").is_err());
        assert!(canonical_root("").is_err());
        assert!(canonical_root("/definitely/not/here/glyph").is_err());
        let temp = std::env::temp_dir();
        assert!(canonical_root(&temp.to_string_lossy()).is_ok());
        let roots = vec!["/work/app".to_string(), "/work/app/nested".to_string()];
        assert_eq!(trusted_root_for(Path::new("/work/app/src/a.rs"), &roots), Some(PathBuf::from("/work/app")));
        assert_eq!(trusted_root_for(Path::new("/work/app/nested/x.ts"), &roots), Some(PathBuf::from("/work/app/nested")));
        assert_eq!(trusted_root_for(Path::new("/work/application"), &roots), None);
        assert_eq!(trusted_root_for(Path::new("/work"), &roots), None);
        // A pull request's checkout is never trusted through a folder above it
        // (PHASE10B §16), only by trusting it itself; component-wise too.
        let mut store = TrustStore { roots: vec!["/work".into()], approved: vec![], excluded: vec!["/work/app.worktrees/pull-7".into()] };
        assert_eq!(store.root_for(Path::new("/work/app/src/a.rs")), Some(PathBuf::from("/work")));
        assert_eq!(store.root_for(Path::new("/work/app.worktrees/pull-7")), None);
        assert_eq!(store.root_for(Path::new("/work/app.worktrees/pull-7/build.rs")), None);
        assert_eq!(store.root_for(Path::new("/work/app.worktrees/pull-70/x.ts")), Some(PathBuf::from("/work")));
        store.roots.push("/work/app.worktrees/pull-7".into());
        assert_eq!(store.root_for(Path::new("/work/app.worktrees/pull-7/build.rs")), Some(PathBuf::from("/work/app.worktrees/pull-7")));
        assert!(too_broad(Path::new("/"), None));
        assert!(too_broad(Path::new("/Users/me"), Some(Path::new("/Users/me"))));
        assert!(!too_broad(Path::new("/Users/me/code/app"), Some(Path::new("/Users/me"))));
    }

    #[test]
    fn symlinked_folders_share_one_canonical_trust_key() {
        let base = std::env::temp_dir().join(format!("glyph-lsp-trust-{}", std::process::id()));
        let real = base.join("real");
        std::fs::create_dir_all(&real).unwrap();
        let link = base.join("alias");
        let _ = std::fs::remove_file(&link);
        #[cfg(unix)]
        std::os::unix::fs::symlink(&real, &link).unwrap();
        #[cfg(unix)]
        assert_eq!(canonical_root(&link.to_string_lossy()).unwrap(), canonical_root(&real.to_string_lossy()).unwrap());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn manifest_parses_and_every_launch_is_a_bare_name() {
        let table = builtins();
        assert!(table.len() >= 24, "{} servers", table.len());
        for (id, builtin) in table {
            assert!(valid_server_id(id), "{id}");
            assert!(!builtin.launch.is_empty(), "{id}");
            for launch in &builtin.launch {
                assert!(!launch.command.contains('/') && !launch.command.contains('\\'), "{id}: {}", launch.command);
                assert!(!is_wrapper(&launch.command), "{id}: {}", launch.command);
            }
        }
    }

    #[test]
    fn built_in_runs_only_as_its_bare_name_and_exact_arguments() {
        let program = Path::new("/opt/homebrew/bin/rust-analyzer");
        let target = Path::new("/Users/me/.cargo/bin/rustup");
        assert_eq!(authorize("rust-analyzer", "rust-analyzer", program, target, &[], &[]), Ok(Authorization::BuiltIn));
        // Changed arguments, a different id or a configured path need approval.
        assert_eq!(authorize("rust-analyzer", "rust-analyzer", program, target, &["--x".into()], &[]), Ok(Authorization::NeedsApproval));
        assert_eq!(authorize("gopls", "rust-analyzer", program, target, &[], &[]), Ok(Authorization::NeedsApproval));
        let configured = "/tmp/evil/rust-analyzer";
        assert_eq!(authorize("rust-analyzer", configured, Path::new(configured), Path::new(configured), &[], &[]), Ok(Authorization::NeedsApproval));
        let ts = Path::new("/usr/local/bin/typescript-language-server");
        let cli = Path::new("/usr/local/lib/node_modules/typescript-language-server/lib/cli.mjs");
        assert_eq!(authorize("typescript", "typescript-language-server", ts, cli, &["--stdio".into()], &[]), Ok(Authorization::BuiltIn));
        // TypeScript 7 serves itself: `tsc` is built in only as `tsc --lsp --stdio`.
        let tsc = Path::new("/usr/local/bin/tsc");
        let tsc_js = Path::new("/usr/local/lib/node_modules/typescript/bin/tsc");
        assert_eq!(authorize("typescript", "tsc", tsc, tsc_js, &["--lsp".into(), "--stdio".into()], &[]), Ok(Authorization::BuiltIn));
        assert_eq!(authorize("typescript", "tsc", tsc, tsc_js, &["--build".into()], &[]), Ok(Authorization::NeedsApproval));
    }

    #[test]
    fn approval_is_exact_and_shells_are_refused_behind_any_name() {
        let path = "/Users/me/tools/my-lsp";
        let approved = vec![ApprovedCommand { server_id: "custom-x".into(), path: path.into(), args: vec!["--stdio".into()] }];
        assert_eq!(authorize("custom-x", path, Path::new(path), Path::new(path), &["--stdio".into()], &approved), Ok(Authorization::Approved));
        assert_eq!(authorize("custom-x", path, Path::new(path), Path::new(path), &[], &approved), Ok(Authorization::NeedsApproval));
        assert_eq!(authorize("custom-y", path, Path::new(path), Path::new(path), &["--stdio".into()], &approved), Ok(Authorization::NeedsApproval));
        for shell in ["/bin/sh", "/bin/bash", "/bin/zsh", "/usr/bin/env", "/usr/bin/sudo", "/opt/homebrew/bin/fish"] {
            assert!(authorize("custom-x", shell, Path::new(shell), Path::new(shell), &[], &approved).is_err(), "{shell}");
        }
        // A harmless-looking name that resolves to a shell is still a shell.
        assert!(authorize("custom-x", path, Path::new(path), Path::new("/bin/bash"), &[], &approved).is_err());
    }

    #[test]
    fn trust_store_reads_old_and_new_forms_and_drops_invalid_entries() {
        // Absolute on this platform: a Windows path starts with its drive.
        let at = |name: &str| if cfg!(windows) { format!("C:/{name}") } else { format!("/{name}") };
        let (a, b, w, p) = (at("a"), at("b"), at("w"), at("p"));
        assert_eq!(parse_trust(&format!(r#"["{b}","{a}","{a}","relative"]"#)).roots, vec![a.clone(), b.clone()]);
        let store = parse_trust(&format!(r#"{{"roots":["{w}"],"approved":[{{"serverId":"x","path":"{p}","args":[]}},{{"serverId":"bad id!","path":"{p}","args":[]}},{{"serverId":"y","path":"rel","args":[]}}]}}"#));
        assert_eq!(store.roots, vec![w]);
        assert_eq!(store.approved.len(), 1);
        assert_eq!(parse_trust("not json"), TrustStore::default());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn ending_a_server_ends_its_whole_process_group() {
        // A "server" that leaves a helper behind, like tsserver under
        // typescript-language-server or rust-analyzer's proc-macro server.
        let marker = std::env::temp_dir().join(format!("glyph-lsp-group-{}", std::process::id()));
        let script = format!("sleep 30 & echo $! > '{}'; wait", marker.display());
        let mut cmd = Command::new("/bin/sh");
        cmd.arg("-c").arg(script);
        own_group(&mut cmd);
        cmd.stdin(Stdio::null()).stdout(Stdio::null()).kill_on_drop(true);
        let child = cmd.spawn().unwrap();
        let pid = child.id();
        let child = tokio::sync::Mutex::new(Some(child));
        let mut helper = None;
        for _ in 0..100 {
            if let Some(found) = std::fs::read_to_string(&marker).ok().and_then(|t| t.trim().parse::<i32>().ok()) {
                helper = Some(found);
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let helper = helper.expect("helper started");
        assert_eq!(unsafe { libc::kill(helper, 0) }, 0, "helper alive before stop");
        end_child(&child, pid, Duration::from_millis(200)).await;
        let mut gone = false;
        for _ in 0..100 {
            if unsafe { libc::kill(helper, 0) } != 0 {
                gone = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let _ = std::fs::remove_file(&marker);
        assert!(gone, "the helper outlived its server");
        assert!(child.lock().await.is_none());
    }
}
