//! One-shot shell command runner (distinct from the interactive PTY).
//! Used by infrastructure clients and custom tools to run a CLI and
//! capture its output, with a timeout and output cap.
//!
//! Security: commands are executed directly via std::process::Command with an
//! explicit program and argument array, so metacharacters in command arguments
//! are literal data. Executable discovery may load the user's shell startup
//! configuration using a separate, bounded lookup probe.

use std::ffi::OsString;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

#[cfg(unix)]
use std::ffi::CStr;
#[cfg(unix)]
use std::os::fd::AsRawFd;
#[cfg(unix)]
use std::os::unix::process::CommandExt;
#[cfg(windows)]
use std::os::windows::io::AsRawHandle;

use serde::Serialize;

const MAX_OUT: usize = 256 * 1024;
const MAX_TIMEOUT_SECS: u64 = 300;
const PIPE_POLL: Duration = Duration::from_millis(10);
const FINAL_DRAIN: Duration = Duration::from_millis(100);
const COMMAND_QUEUE_TIMEOUT: Duration = Duration::from_secs(2);
static COMMAND_WORKERS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(8);

/// Blocking filesystem/process work must never run on the native IPC thread.
/// Waiting for capacity is asynchronous and bounded; a rejected request is not
/// left in the worker pool to execute later. The permit stays with the worker
/// even if its caller goes away while a process is still being cleaned up.
pub(crate) async fn run_blocking_command<T, F>(work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    run_with_worker_limit(&COMMAND_WORKERS, COMMAND_QUEUE_TIMEOUT, work).await
}

async fn run_with_worker_limit<T, F>(
    workers: &'static tokio::sync::Semaphore,
    queue_timeout: Duration,
    work: F,
) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    let permit = tokio::time::timeout(queue_timeout, workers.acquire())
        .await
        .map_err(|_| "Native command workers are busy. This request was not started.".to_string())?
        .map_err(|_| "Native command workers are unavailable.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        work()
    })
    .await
    .map_err(|error| format!("Native command worker failed: {error}"))?
}

/// Shell interpreters that must never be invoked directly. These are excluded
/// to prevent callers from bypassing the no-shell rule by passing
/// `sh -c '...'` or similar.
const SHELL_NAMES: &[&str] = &[
    "sh",
    "bash",
    "zsh",
    "cmd",
    "cmd.exe",
    "powershell",
    "powershell.exe",
    "pwsh",
    "pwsh.exe",
];

/// True for a shell interpreter's file name (`bash`, `pwsh.exe`, ...), in any case.
pub(crate) fn is_shell_interpreter(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    SHELL_NAMES.iter().any(|shell| *shell == lower)
}

/// Characters that are not allowed in a program path. None of these can appear
/// in a safe binary name or absolute path.
fn program_has_metachar(program: &str) -> bool {
    program.chars().any(|c| {
        matches!(
            c,
            ';' | '|'
                | '&'
                | '$'
                | '('
                | ')'
                | '`'
                | '<'
                | '>'
                | '*'
                | '?'
                | '['
                | ']'
                | '{'
                | '}'
                | '~'
                | ' '
                | '\n'
                | '\t'
                | '"'
                | '\''
        )
    })
}

/// Return the shell selected for this account, even when Husk was launched by
/// Finder/Dock and therefore did not inherit a terminal's `$SHELL` or `$PATH`.
/// On Unix the account record is the durable source of truth; `$SHELL` wins
/// when it is available because it reflects the user's active preference.
fn user_login_shell() -> PathBuf {
    if let Some(shell) = std::env::var_os("SHELL") {
        let path = PathBuf::from(shell);
        if path.is_file() {
            return path;
        }
    }

    #[cfg(unix)]
    // SAFETY: `getpwuid` returns a pointer owned by libc for the current user.
    // We immediately copy the `pw_shell` string while reading it and never keep
    // the returned pointer beyond this block.
    unsafe {
        let passwd = libc::getpwuid(libc::geteuid());
        if !passwd.is_null() && !(*passwd).pw_shell.is_null() {
            let shell = CStr::from_ptr((*passwd).pw_shell).to_string_lossy();
            let path = PathBuf::from(shell.as_ref());
            if path.is_file() {
                return path;
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let zsh = PathBuf::from("/bin/zsh");
        if zsh.is_file() {
            return zsh;
        }
    }

    PathBuf::from("sh")
}

fn uses_interactive_config(shell: &Path) -> bool {
    matches!(
        shell.file_name().and_then(|name| name.to_str()),
        Some("bash" | "zsh" | "fish" | "ksh" | "mksh")
    )
}

/// Only executable lookup metadata is imported from shell startup. Never read
/// `env`, credentials, profiles, or kubeconfig values into the app environment.
#[derive(Clone)]
pub(crate) struct LoginSearchPath {
    pub cwd: PathBuf,
    pub path: OsString,
}

fn parse_login_search_path(output: &str) -> Option<LoginSearchPath> {
    let (_, framed) = output.rsplit_once("\u{1e}husk-path-v1\0")?;
    let (payload, _) = framed.split_once("\0\u{1f}")?;
    if payload.len() > 32_768 || payload.contains('\u{fffd}') {
        return None;
    }
    let (cwd, path) = payload.split_once('\0')?;
    if cwd.chars().any(char::is_control) || path.chars().any(char::is_control) {
        return None;
    }
    let cwd = PathBuf::from(cwd);
    if !cwd.is_absolute() {
        return None;
    }
    Some(LoginSearchPath {
        cwd,
        path: OsString::from(path),
    })
}

fn login_search_path_script(shell: &Path) -> &'static str {
    // fish's PATH is a list; join it instead of assuming POSIX scalar expansion.
    // Frame the result to distinguish lookup metadata from shell rc banners.
    if shell.file_name().and_then(|s| s.to_str()) == Some("fish") {
        "printf '\\036husk-path-v1\\000%s\\000%s\\000\\037' \"$PWD\" (string join ':' -- $PATH)"
    } else {
        "printf '\\036husk-path-v1\\000%s\\000%s\\000\\037' \"$PWD\" \"$PATH\""
    }
}

/// A bounded, PATH-only shell probe. Session caching avoids repeatedly loading
/// user startup scripts during polling, including when startup fails. Restart
/// Husk to discover a changed shell PATH. The selected terminal is never used.
pub(crate) fn login_search_path(lookup_cwd: &Path) -> Option<LoginSearchPath> {
    #[cfg(not(unix))]
    {
        let _ = lookup_cwd;
        None
    }
    #[cfg(unix)]
    {
        use std::sync::{Mutex, OnceLock};
        struct Cached {
            shell: PathBuf,
            cwd: PathBuf,
            value: Option<LoginSearchPath>,
        }
        static CACHE: OnceLock<Mutex<Option<Cached>>> = OnceLock::new();
        let shell = user_login_shell();
        let mut cache = CACHE.get_or_init(|| Mutex::new(None)).lock().ok()?;
        if let Some(cached) = cache.as_ref() {
            if cached.shell == shell && cached.cwd == lookup_cwd {
                return cached.value.clone();
            }
        }
        let mut command = Command::new(&shell);
        command
            .current_dir(lookup_cwd)
            .arg(if uses_interactive_config(&shell) {
                "-lic"
            } else {
                "-lc"
            })
            .arg(login_search_path_script(&shell));
        let value = run_captured(command, Duration::from_secs(3))
            .ok()
            .and_then(|output| {
                if output.exit_code != Some(0) || output.timed_out || output.truncated {
                    None
                } else {
                    parse_login_search_path(&output.stdout)
                }
            });
        *cache = Some(Cached {
            shell,
            cwd: lookup_cwd.to_path_buf(),
            value: value.clone(),
        });
        value
    }
}

/// Run `command -v` in the user's actual login shell. Interactive config is
/// intentionally loaded for shells that support it: CLIs installed through
/// nvm, fnm, asdf, Homebrew, or a user-managed `~/.local/bin` often appear
/// only there, while GUI applications otherwise inherit a minimal PATH.
fn resolve_via_login_shell(program: &str) -> Option<PathBuf> {
    let shell = user_login_shell();
    let script = format!("command -v {}", shell_quote(program));
    let args = if uses_interactive_config(&shell) {
        "-lic"
    } else {
        "-lc"
    };
    let mut command = Command::new(shell);
    command.arg(args).arg(script);
    // A broken or chatty login configuration must not leave CLI detection
    // running forever. Reuse the runner directly, without recursive validation.
    let output = run_captured(command, Duration::from_secs(3)).ok()?;

    if output.exit_code != Some(0) || output.timed_out || output.truncated {
        return None;
    }

    // Startup files occasionally print a banner. `command -v` writes its
    // result last, so scanning backwards makes detection robust without
    // treating any arbitrary line as executable input.
    output
        .stdout
        .lines()
        .rev()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(PathBuf::from)
        .find(|candidate| candidate.is_file())
}

/// Resolve a binary name or absolute path to an executable path.
/// Uses the current process PATH first, then falls back to the actual user's
/// login shell. This lets GUI-launched apps find Homebrew, nvm, and other
/// tools configured for the user's terminal.
fn resolve_binary_path(program: &str) -> Result<PathBuf, String> {
    if program.is_empty() {
        return Err("program is empty".to_string());
    }
    if program_has_metachar(program) {
        return Err(format!("program contains shell metacharacters: {program}"));
    }

    let path = Path::new(program);
    let base = path.file_stem().and_then(|s| s.to_str()).unwrap_or(program);
    let base_lower = base.to_lowercase();
    if SHELL_NAMES.iter().any(|s| *s == base_lower) {
        return Err(format!(
            "'{program}' is a shell interpreter and is not allowed"
        ));
    }

    resolve_configured_program(program)
}

fn existing_program_candidate(path: &Path) -> Option<PathBuf> {
    if path.is_file() {
        return Some(path.to_path_buf());
    }

    // Windows does not require callers to spell out .exe, but is_file() does.
    // Do not implicitly search PATHEXT here: .bat/.cmd and other script shims
    // may invoke a shell, which has different argument-safety properties.
    #[cfg(windows)]
    if path.extension().is_none() {
        let executable = path.with_extension("exe");
        if executable.is_file() {
            return Some(executable);
        }
    }

    None
}

/// User-configured MCP servers may intentionally use wrapper interpreters or
/// paths containing spaces. Resolve those literal executables without changing
/// the stricter no-shell policy of shell_run_command / AI command execution.
pub(crate) fn resolve_configured_program(program: &str) -> Result<PathBuf, String> {
    if program.is_empty() || program.chars().any(char::is_control) {
        return Err("Invalid configured executable name".into());
    }
    let path = Path::new(program);

    // Absolute path: use as-is if it exists (or resolve an omitted .exe on
    // Windows, matching the ordinary command-line spelling of native tools).
    if path.is_absolute() {
        return existing_program_candidate(path)
            .ok_or_else(|| format!("program does not exist: {program}"));
    }

    // Search current process PATH.
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            let candidate = dir.join(program);
            if let Some(executable) = existing_program_candidate(&candidate) {
                return Ok(executable);
            }
        }
    }

    if let Some(candidate) = resolve_via_login_shell(program) {
        return Ok(candidate);
    }

    Err(format!("program not found on PATH: {program}"))
}

/// Validate that `program` is a real executable and not a shell interpreter.
/// Returns the resolved absolute path so the caller can use it directly.
pub fn validate_program(program: &str) -> Result<PathBuf, String> {
    resolve_binary_path(program)
}

/// Quote a single token for safe interpolation into a POSIX shell command.
/// Used only by the trusted detection helper, not for arbitrary user input.
fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

#[derive(Debug, Serialize)]
pub struct ShellOutput {
    pub(crate) stdout: String,
    pub(crate) stderr: String,
    pub(crate) exit_code: Option<i32>,
    pub(crate) timed_out: bool,
    pub(crate) truncated: bool,
}

#[derive(Default)]
struct CapturedStream {
    bytes: Vec<u8>,
    truncated: bool,
    closed: bool,
}

impl CapturedStream {
    fn append(&mut self, chunk: &[u8]) {
        let keep = chunk.len().min(MAX_OUT.saturating_sub(self.bytes.len()));
        self.bytes.extend_from_slice(&chunk[..keep]);
        self.truncated |= keep < chunk.len();
    }

    fn into_text(self) -> (String, bool) {
        let mut text = String::from_utf8_lossy(&self.bytes).into_owned();
        let mut truncated = self.truncated;
        // Invalid UTF-8 can expand into multi-byte replacement characters.
        // Keep the decoded result bounded too, on a valid UTF-8 boundary.
        if text.len() > MAX_OUT {
            let mut boundary = MAX_OUT;
            while !text.is_char_boundary(boundary) {
                boundary -= 1;
            }
            text.truncate(boundary);
            truncated = true;
        }
        (text, truncated)
    }
}

trait CapturePipe: Read {
    fn prepare_capture(&self) -> io::Result<()>;
    fn read_available(&mut self, buffer: &mut [u8]) -> io::Result<usize>;
}

#[cfg(unix)]
impl<T: Read + AsRawFd> CapturePipe for T {
    fn prepare_capture(&self) -> io::Result<()> {
        // Only the parent's owned read end is changed. A nonblocking drain
        // avoids reader threads that outlive a timed-out command's pipes.
        let fd = self.as_raw_fd();
        // SAFETY: fd belongs to this live ChildStdout/ChildStderr handle.
        let flags = unsafe { libc::fcntl(fd, libc::F_GETFL) };
        if flags < 0 || unsafe { libc::fcntl(fd, libc::F_SETFL, flags | libc::O_NONBLOCK) } < 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    fn read_available(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        self.read(buffer)
    }
}

#[cfg(windows)]
impl<T: Read + AsRawHandle> CapturePipe for T {
    fn prepare_capture(&self) -> io::Result<()> {
        Ok(())
    }

    fn read_available(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        #[link(name = "kernel32")]
        extern "system" {
            fn PeekNamedPipe(
                pipe: *mut std::ffi::c_void,
                buffer: *mut std::ffi::c_void,
                buffer_size: u32,
                bytes_read: *mut u32,
                available: *mut u32,
                message_bytes: *mut u32,
            ) -> i32;
        }
        let mut available = 0;
        // SAFETY: this is our live anonymous pipe read handle. Peek performs
        // no writes except to `available`; all other output pointers are null.
        let ok = unsafe {
            PeekNamedPipe(
                self.as_raw_handle(),
                std::ptr::null_mut(),
                0,
                std::ptr::null_mut(),
                &mut available,
                std::ptr::null_mut(),
            )
        };
        if ok == 0 {
            let error = io::Error::last_os_error();
            if matches!(error.raw_os_error(), Some(109 | 232 | 233)) {
                return Ok(0); // Broken/disconnected pipe: the writer exited.
            }
            return Err(error);
        }
        if available == 0 {
            return Err(io::ErrorKind::WouldBlock.into());
        }
        // This is the sole reader, so these already-buffered bytes cannot
        // disappear between Peek and ReadFile. Never wait for future bytes.
        let count = buffer.len().min(available as usize);
        self.read(&mut buffer[..count])
    }
}

/// Read a fair, bounded chunk from each pipe, retaining at most MAX_OUT while
/// continuing to drain excess bytes so chatty children cannot deadlock.
fn drain_pipe(pipe: &mut impl CapturePipe, captured: &mut CapturedStream) -> io::Result<bool> {
    if captured.closed {
        return Ok(false);
    }
    let mut buffer = [0_u8; 8192];
    let mut progressed = false;
    for _ in 0..8 {
        match pipe.read_available(&mut buffer) {
            Ok(0) => {
                captured.closed = true;
                break;
            }
            Ok(count) => {
                captured.append(&buffer[..count]);
                progressed = true;
            }
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => break,
            Err(error) => return Err(error),
        }
    }
    Ok(progressed)
}

/// The child remains unreaped until both pipes close or cleanup runs, so its
/// PID cannot be recycled before we signal the isolated Unix process group.
fn terminate_and_reap(child: &mut Child) -> io::Result<()> {
    #[cfg(unix)]
    {
        let pid = child.id();
        if pid > 0 && pid <= i32::MAX as u32 {
            // SAFETY: process_group(0) made this child the leader of its own
            // group at spawn, never Husk's or an inherited terminal's group.
            unsafe { libc::kill(-(pid as libc::pid_t), libc::SIGKILL) };
        }
    }
    // Also covers Windows and a child that explicitly left its Unix group.
    if let Err(error) = child.kill() {
        // An already-exited process is harmless; a process we cannot signal
        // must not turn an error path into an indefinite blocking wait.
        return match child.try_wait()? {
            Some(_) => Ok(()),
            None => Err(error),
        };
    }
    child.wait().map(|_| ())
}

pub(crate) fn run_captured(mut command: Command, timeout: Duration) -> Result<ShellOutput, String> {
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    command.process_group(0);

    let started = Instant::now();
    let mut child = command.spawn().map_err(|error| error.to_string())?;
    let mut stdout = child.stdout.take().expect("stdout was configured as piped");
    let mut stderr = child.stderr.take().expect("stderr was configured as piped");
    let mut out = CapturedStream::default();
    let mut err = CapturedStream::default();
    let mut reaped = false;
    let result = (|| -> io::Result<(Option<i32>, bool)> {
        stdout.prepare_capture()?;
        stderr.prepare_capture()?;
        loop {
            let progressed =
                drain_pipe(&mut stdout, &mut out)? | drain_pipe(&mut stderr, &mut err)?;
            if out.closed && err.closed {
                if let Some(status) = child.try_wait()? {
                    reaped = true;
                    return Ok((status.code(), false));
                }
            }
            if started.elapsed() >= timeout {
                terminate_and_reap(&mut child)?;
                reaped = true;
                // Collect already-buffered final bytes, but do not hang on a
                // descendant that escaped the group and kept a pipe open.
                let draining = Instant::now();
                while (!out.closed || !err.closed) && draining.elapsed() < FINAL_DRAIN {
                    let progressed =
                        drain_pipe(&mut stdout, &mut out)? | drain_pipe(&mut stderr, &mut err)?;
                    if !progressed && (!out.closed || !err.closed) {
                        thread::sleep(PIPE_POLL);
                    }
                }
                out.truncated |= !out.closed;
                err.truncated |= !err.closed;
                if err.bytes.is_empty() {
                    err.append(b"command timed out");
                }
                return Ok((None, true));
            }
            if !progressed {
                thread::sleep(PIPE_POLL.min(timeout.saturating_sub(started.elapsed())));
            }
        }
    })();
    let (exit_code, timed_out) = match result {
        Ok(result) => result,
        Err(error) => {
            let cleanup = if reaped {
                Ok(())
            } else {
                terminate_and_reap(&mut child)
            };
            return Err(match cleanup {
                Ok(()) => error.to_string(),
                Err(cleanup) => format!("{error}; process cleanup failed: {cleanup}"),
            });
        }
    };
    let (stdout, stdout_truncated) = out.into_text();
    let (stderr, stderr_truncated) = err.into_text();
    Ok(ShellOutput {
        stdout,
        stderr,
        exit_code,
        timed_out,
        truncated: stdout_truncated || stderr_truncated,
    })
}

#[tauri::command]
pub async fn shell_run_command(
    program: String,
    args: Vec<String>,
    cwd: Option<String>,
    timeout_secs: Option<u64>,
) -> Result<ShellOutput, String> {
    run_blocking_command(move || {
        let resolved_program = validate_program(&program)?;
        let timeout = Duration::from_secs(timeout_secs.unwrap_or(20).min(MAX_TIMEOUT_SECS));
        let mut command = Command::new(&resolved_program);
        command.args(args);
        isolate_git_environment(&mut command, &resolved_program);
        if let Some(dir) = cwd {
            command.current_dir(dir);
        }
        run_captured(command, timeout)
    })
    .await
}

/// The variables Git itself treats as belonging to one repository
/// (`git rev-parse --local-env-vars`), plus namespace and injected-config
/// variables. Glyph inherits whatever environment launched it: a Git hook, a
/// `git rebase -x` or `bisect run` step, or a shell that exported `GIT_DIR`.
/// Any of these would point Glyph's own Git at another repository, index or
/// configuration than the folder it shows, so Git and the GitHub CLI (which
/// runs Git) never receive them. Authentication (`GIT_SSH_COMMAND`,
/// `GIT_ASKPASS`) is the person's own choice and is kept. The gh runner in
/// connections.rs removes the same list.
pub(crate) const GIT_REPOSITORY_ENV: &[&str] = &[
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_COUNT",
    "GIT_OBJECT_DIRECTORY",
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_IMPLICIT_WORK_TREE",
    "GIT_GRAFT_FILE",
    "GIT_INDEX_FILE",
    "GIT_NO_REPLACE_OBJECTS",
    "GIT_REPLACE_REF_BASE",
    "GIT_PREFIX",
    "GIT_SHALLOW_FILE",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
    "GIT_INTERNAL_SUPER_PREFIX",
];

fn isolate_git_environment(command: &mut Command, program: &Path) {
    let name = program
        .file_stem()
        .map(|stem| stem.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if name != "git" && name != "gh" {
        return;
    }
    for variable in GIT_REPOSITORY_ENV {
        command.env_remove(variable);
    }
    for (variable, _) in std::env::vars_os() {
        let text = variable.to_string_lossy();
        if text.starts_with("GIT_CONFIG_KEY_") || text.starts_with("GIT_CONFIG_VALUE_") {
            command.env_remove(&variable);
        }
    }
}

/// Detect which of the requested binaries are installed.
/// Runs `command -v` through the user's login shell so Homebrew and other
/// PATH modifications are applied, matching the behaviour of an interactive
/// shell. Each name is validated and quoted before reaching the shell.
#[tauri::command]
pub async fn detect_binaries(bins: Vec<String>) -> Result<Vec<String>, String> {
    // Discovery is a bounded operation, including when every missing binary
    // requires a slow login-shell lookup. Do not let arbitrary IPC arrays hold
    // a worker indefinitely.
    if bins.len() > 64 {
        return Err("At most 64 binaries can be checked at once.".into());
    }
    run_blocking_command(move || detect_binaries_blocking(bins)).await
}

fn detect_binaries_blocking(bins: Vec<String>) -> Result<Vec<String>, String> {
    let mut found = Vec::new();

    for bin in bins {
        if bin.is_empty() {
            continue;
        }
        if program_has_metachar(&bin) {
            continue;
        }
        // Reject shell interpreters being asked for as a "binary".
        let base = Path::new(&bin)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&bin)
            .to_lowercase();
        if SHELL_NAMES.iter().any(|s| *s == base) {
            continue;
        }

        if resolve_binary_path(&bin).is_ok() {
            found.push(bin);
        }
    }

    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn git_and_gh_never_inherit_another_repository() {
        for program in ["/usr/bin/git", "/opt/homebrew/bin/gh", "/c/Program Files/Git/cmd/git.exe"] {
            let mut command = Command::new(program);
            isolate_git_environment(&mut command, Path::new(program));
            let removed: Vec<String> = command
                .get_envs()
                .filter(|(_, value)| value.is_none())
                .map(|(name, _)| name.to_string_lossy().into_owned())
                .collect();
            for variable in ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_NAMESPACE"] {
                assert!(removed.iter().any(|name| name == variable), "{program} keeps {variable}");
            }
            assert!(!removed.iter().any(|name| name == "GIT_SSH_COMMAND" || name == "GIT_ASKPASS"));
        }
        let mut other = Command::new("/usr/bin/make");
        isolate_git_environment(&mut other, Path::new("/usr/bin/make"));
        assert_eq!(other.get_envs().count(), 0);
    }

    #[test]
    fn git_reports_the_folder_it_runs_in_even_with_an_inherited_git_dir() {
        let Ok(git) = resolve_binary_path("git") else { return };
        let root = std::env::temp_dir().join(format!("glyph-git-env-{}", std::process::id()));
        let shown = root.join("shown");
        let other = root.join("other");
        for repo in [&shown, &other] {
            std::fs::create_dir_all(repo).unwrap();
            let init = Command::new(&git).args(["init", "-q"]).current_dir(repo).status().unwrap();
            assert!(init.success());
        }
        let mut command = Command::new(&git);
        command.args(["rev-parse", "--absolute-git-dir"]).current_dir(&shown);
        // What a launching hook or shell would have exported.
        command.env("GIT_DIR", other.join(".git")).env("GIT_WORK_TREE", &other);
        isolate_git_environment(&mut command, &git);
        let out = run_captured(command, Duration::from_secs(20)).unwrap();
        let reported = std::fs::canonicalize(out.stdout.trim()).unwrap();
        assert_eq!(reported, std::fs::canonicalize(shown.join(".git")).unwrap());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn configured_program_paths_remain_literal_without_weakening_shell_policy() {
        let dir =
            std::env::temp_dir().join(format!("husk configured program {}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("fixture binary");
        std::fs::write(&path, b"not executed").unwrap();
        assert_eq!(
            resolve_configured_program(path.to_str().unwrap()).unwrap(),
            path
        );
        assert!(validate_program(path.to_str().unwrap()).is_err());
        assert!(validate_program("sh").is_err());
        assert!(resolve_configured_program("invalid\nname").is_err());
        std::fs::remove_file(&path).unwrap();
        std::fs::remove_dir(&dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn configured_program_resolves_windows_exe_without_implicit_script_shims() {
        let dir = std::env::temp_dir().join(format!(
            "husk-windows-program-lookup-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let base = dir.join("husk-lookup-fixture");
        let exe = base.with_extension("exe");
        let cmd = base.with_extension("cmd");
        std::fs::write(&exe, b"not executed").unwrap();
        std::fs::write(&cmd, b"not executed").unwrap();

        assert_eq!(
            resolve_configured_program(base.to_str().unwrap()).unwrap(),
            exe
        );
        assert_eq!(
            resolve_configured_program(exe.to_str().unwrap()).unwrap(),
            exe
        );
        std::fs::remove_file(&exe).unwrap();
        assert!(resolve_configured_program(base.to_str().unwrap()).is_err());
        assert_eq!(
            resolve_configured_program(cmd.to_str().unwrap()).unwrap(),
            cmd
        );

        std::fs::remove_file(&cmd).unwrap();
        std::fs::remove_dir(&dir).unwrap();
    }

    #[test]
    fn blocking_commands_leave_async_executor_responsive() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        runtime.block_on(async {
            let caller = std::thread::current().id();
            let worker = run_blocking_command(move || {
                assert_ne!(std::thread::current().id(), caller);
                std::thread::sleep(Duration::from_millis(60));
                Ok(())
            });
            tokio::pin!(worker);
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_millis(10)) => {}
                result = &mut worker => panic!("blocking work completed before the heartbeat: {result:?}"),
            }
            worker.await.unwrap();
        });
    }

    #[test]
    fn saturated_worker_pool_rejects_without_running_later() {
        static WORKERS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
        let runtime = tokio::runtime::Runtime::new().unwrap();
        runtime.block_on(async {
            let permit = WORKERS.acquire().await.unwrap();
            let ran = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
            let executed = ran.clone();
            let result = run_with_worker_limit(&WORKERS, Duration::from_millis(10), move || {
                executed.store(true, std::sync::atomic::Ordering::SeqCst);
                Ok(())
            })
            .await;
            assert!(result.unwrap_err().contains("not started"));
            drop(permit);
            tokio::time::sleep(Duration::from_millis(20)).await;
            assert!(!ran.load(std::sync::atomic::Ordering::SeqCst));
        });
    }

    #[test]
    fn login_path_parser_uses_framed_metadata_not_startup_chatter() {
        let cwd = std::env::current_dir().unwrap();
        let frame = format!(
            "\u{1e}husk-path-v1\0{}\0/fixture/bin:/fixture with spaces/bin\0\u{1f}",
            cwd.display()
        );
        let parsed =
            parse_login_search_path(&format!("shell banner\n{frame}\nstartup complete")).unwrap();
        assert_eq!(parsed.cwd, cwd);
        assert_eq!(
            parsed.path,
            OsString::from("/fixture/bin:/fixture with spaces/bin")
        );
        let empty = format!("\u{1e}husk-path-v1\0{}\0\0\u{1f}", cwd.display());
        assert!(parse_login_search_path(&empty).unwrap().path.is_empty());
    }

    #[test]
    fn login_path_parser_rejects_incomplete_ambiguous_or_unbounded_metadata() {
        let cwd = std::env::current_dir().unwrap();
        for payload in [
            "unframed output".to_string(),
            "\u{1e}husk-path-v1\0relative\0/bin\0\u{1f}".to_string(),
            format!("\u{1e}husk-path-v1\0{}\0/bin", cwd.display()),
            format!(
                "\u{1e}husk-path-v1\0{}\0/bin\n:/tools\0\u{1f}",
                cwd.display()
            ),
            format!("\u{1e}husk-path-v1\0{}\0/bin\0extra\0\u{1f}", cwd.display()),
            format!(
                "\u{1e}husk-path-v1\0{}\0/bin/\u{fffd}\0\u{1f}",
                cwd.display()
            ),
            format!(
                "\u{1e}husk-path-v1\0{}\0{}\0\u{1f}",
                cwd.display(),
                "x".repeat(32_769)
            ),
        ] {
            assert!(parse_login_search_path(&payload).is_none());
        }
    }

    #[cfg(unix)]
    #[test]
    fn login_path_probe_emits_only_path_and_cwd() {
        // Non-login fixture shell with an empty environment: never source user
        // startup, run installed cloud CLIs or inspect real credentials.
        let cwd = std::env::temp_dir().canonicalize().unwrap();
        let mut command = Command::new("/bin/sh");
        command
            .env_clear()
            .env("PATH", "/fixture/bin:/fixture tools/bin")
            .env("AWS_PROFILE", "fixture-profile-do-not-import")
            .env("KUBECONFIG", "/fixture/config-do-not-import")
            .current_dir(&cwd)
            .arg("-c")
            .arg(login_search_path_script(Path::new("sh")));
        let output = run_captured(command, Duration::from_secs(3)).unwrap();
        assert_eq!(output.exit_code, Some(0));
        assert!(!output.timed_out && !output.truncated);
        let parsed = parse_login_search_path(&output.stdout).unwrap();
        assert_eq!(parsed.cwd, cwd);
        assert_eq!(
            parsed.path,
            OsString::from("/fixture/bin:/fixture tools/bin")
        );
        assert!(!output.stdout.contains("do-not-import"));
        assert!(login_search_path_script(Path::new("/usr/local/bin/fish"))
            .contains("string join ':' -- $PATH"));
    }

    fn fixture(mode: &str) -> Command {
        let mut command = Command::new(std::env::current_exe().unwrap());
        command.args([
            "--exact",
            "shell::tests::command_fixture",
            "--nocapture",
            "--test-threads=1",
        ]);
        command.env("HUSK_SHELL_TEST_FIXTURE", mode);
        command
    }

    // Runs in an isolated child test process only. No shell interpreter,
    // external service, installed CLI, or user's startup configuration needed.
    #[test]
    fn command_fixture() {
        let Ok(mode) = std::env::var("HUSK_SHELL_TEST_FIXTURE") else {
            return;
        };
        match mode.as_str() {
            "normal" => {
                println!("fixture stdout");
                eprintln!("fixture stderr");
            }
            "nonzero" => {
                eprintln!("fixture failure");
                std::process::exit(7);
            }
            "large" => {
                let chunk = [b'x'; 8192];
                for _ in 0..128 {
                    std::io::stdout().write_all(&chunk).unwrap();
                    std::io::stderr().write_all(&chunk).unwrap();
                }
                std::io::stdout().flush().unwrap();
                std::io::stderr().flush().unwrap();
            }
            "wait" => {
                println!("FIXTURE_PID={}", std::process::id());
                std::io::stdout().flush().unwrap();
                thread::sleep(Duration::from_secs(30));
            }
            "group" | "orphan-pipe" => {
                let mut descendant = fixture("wait").spawn().unwrap();
                println!("DESCENDANT_PID={}", descendant.id());
                println!("LEADER_PID={}", std::process::id());
                std::io::stdout().flush().unwrap();
                if mode == "orphan-pipe" {
                    std::process::exit(0);
                }
                let _ = descendant.wait();
            }
            _ => panic!("unknown fixture mode"),
        }
    }

    #[test]
    fn captures_normal_output_and_nonzero_exit() {
        let output = run_captured(fixture("normal"), Duration::from_secs(5)).unwrap();
        assert!(output.stdout.contains("fixture stdout"));
        assert!(output.stderr.contains("fixture stderr"));
        assert_eq!(output.exit_code, Some(0));
        assert!(!output.timed_out && !output.truncated);

        let output = run_captured(fixture("nonzero"), Duration::from_secs(5)).unwrap();
        assert!(output.stderr.contains("fixture failure"));
        assert_eq!(output.exit_code, Some(7));
        assert!(!output.timed_out && !output.truncated);
    }

    #[test]
    fn drains_large_stdout_and_stderr_without_retaining_all_output() {
        let output = run_captured(fixture("large"), Duration::from_secs(5)).unwrap();
        assert_eq!(output.stdout.len(), MAX_OUT);
        assert_eq!(output.stderr.len(), MAX_OUT);
        assert_eq!(output.exit_code, Some(0));
        assert!(output.truncated);
        assert!(!output.timed_out);
    }

    #[test]
    fn capture_cap_is_exact_and_decoded_output_stays_bounded() {
        let mut captured = CapturedStream::default();
        captured.append(&vec![b'x'; MAX_OUT]);
        assert!(!captured.truncated);
        captured.append(b"extra");
        assert_eq!(captured.bytes.len(), MAX_OUT);
        assert!(captured.truncated);

        let mut invalid_utf8 = CapturedStream::default();
        invalid_utf8.append(&vec![0xff; MAX_OUT]);
        let (text, truncated) = invalid_utf8.into_text();
        assert!(text.len() <= MAX_OUT && truncated);
        assert!(!text.is_empty());
    }

    fn output_pid(output: &str, marker: &str) -> u32 {
        let start = output.find(marker).expect("fixture reported its PID") + marker.len();
        output[start..]
            .chars()
            .take_while(char::is_ascii_digit)
            .collect::<String>()
            .parse()
            .unwrap()
    }

    #[cfg(unix)]
    fn assert_reaped(pid: u32) {
        let mut status = 0;
        // SAFETY: WNOHANG only checks the exact child created by this test.
        assert_eq!(
            unsafe { libc::waitpid(pid as libc::pid_t, &mut status, libc::WNOHANG) },
            -1
        );
        assert_eq!(
            io::Error::last_os_error().raw_os_error(),
            Some(libc::ECHILD)
        );
    }

    #[test]
    fn timeout_stops_and_reaps_the_child_and_retains_partial_output() {
        let started = Instant::now();
        let output = run_captured(fixture("wait"), Duration::from_millis(750)).unwrap();
        assert!(started.elapsed() < Duration::from_secs(3));
        assert!(output.timed_out);
        assert_eq!(output.exit_code, None);
        assert!(!output.truncated);
        let pid = output_pid(&output.stdout, "FIXTURE_PID=");
        #[cfg(unix)]
        assert_reaped(pid);
        #[cfg(not(unix))]
        let _ = pid;
    }

    #[cfg(unix)]
    #[test]
    fn timeout_cleans_the_isolated_group_even_after_leader_exit() {
        for mode in ["group", "orphan-pipe"] {
            let output = run_captured(fixture(mode), Duration::from_millis(750)).unwrap();
            assert!(output.timed_out);
            assert!(
                !output.truncated,
                "killed group should close all pipe writers"
            );
            let leader = output_pid(&output.stdout, "LEADER_PID=");
            let descendant = output_pid(&output.stdout, "DESCENDANT_PID=");
            assert_reaped(leader);
            assert_eq!(descendant, output_pid(&output.stdout, "FIXTURE_PID="));
            // The descendant entered its 30s wait with both pipes inherited.
            // EOF within 850ms (not truncated) proves those writers terminated,
            // without invoking ps or depending on OS orphan-zombie reap timing.
        }
    }

    #[test]
    fn spawn_failures_and_invalid_working_directories_are_reported() {
        let command = Command::new("/nonexistent/husk-shell-fixture");
        assert!(run_captured(command, Duration::from_secs(1)).is_err());
        let mut command = fixture("normal");
        command.current_dir("/nonexistent/husk-shell-fixture-cwd");
        assert!(run_captured(command, Duration::from_secs(1)).is_err());
    }
}
