//! Connections discovery (Phase 08B): local, read-only facts about the coding
//! agents, developer services and identities Glyph can use.
//!
//! Rules this module keeps:
//! - Only a fixed allowlist of programs is inspected; the frontend cannot name
//!   an arbitrary binary.
//! - Credential files are checked for *existence* only. Their contents are
//!   never opened, so no token can be read, copied or logged.
//! - Nothing here sends a request to an AI provider. `--version` is local.
//!   `gh auth status`, which validates tokens with GitHub, runs only when the
//!   user asks (`connection_github_accounts`), and token lines are discarded.
//! - Nothing is written: no sign-in, sign-out, install, config or remote edit.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::shell::validate_program;

const TOOLS: &[&str] = &["claude", "codex", "gemini", "kimi", "gh", "git"];
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);
const GH_STATUS_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CliInfo {
    pub tool: String,
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    /// "found": the tool's own sign-in file exists (validity is not checked);
    /// "not-found": it does not; "unknown": this tool keeps sign-in where
    /// Glyph does not look (for example the macOS Keychain).
    pub sign_in: &'static str,
}

/// Where each tool keeps sign-in state, relative to the home directory. Only
/// existence is checked.
fn sign_in_files(tool: &str) -> &'static [&'static str] {
    match tool {
        "codex" => &[".codex/auth.json"],
        "gemini" => &[".gemini/oauth_creds.json"],
        // On macOS Claude Code keeps credentials in the Keychain, which Glyph
        // does not query; the file exists on Linux and some setups.
        "claude" => &[".claude/.credentials.json"],
        "gh" => &[".config/gh/hosts.yml"],
        _ => &[],
    }
}

fn sign_in_state(tool: &str, home: Option<&Path>, gh_config: Option<&Path>) -> &'static str {
    let files = sign_in_files(tool);
    if files.is_empty() {
        return "unknown";
    }
    if tool == "gh" {
        if let Some(dir) = gh_config {
            return if dir.join("hosts.yml").exists() { "found" } else { "not-found" };
        }
    }
    let Some(home) = home else { return "unknown" };
    if files.iter().any(|file| home.join(file).exists()) {
        "found"
    } else if tool == "claude" && cfg!(target_os = "macos") {
        "unknown"
    } else {
        "not-found"
    }
}

/// First printable line of `--version`, bounded. Kills the process after the
/// timeout so a misbehaving tool cannot hang Settings.
fn version_of(path: &Path) -> Option<String> {
    let mut child = Command::new(path)
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() < VERSION_TIMEOUT => std::thread::sleep(Duration::from_millis(25)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
    let mut out = String::new();
    child.stdout.take()?.take(4096).read_to_string(&mut out).ok()?;
    clean_version(&out)
}

/// Run a short status command with piped output, killing it after `timeout`.
/// Output is read on helper threads (bounded to 64 KB each) so a chatty
/// command cannot block on a full pipe. Returns (success, stdout, stderr).
fn bounded_output(mut command: Command, timeout: Duration) -> Option<(bool, String, String)> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .ok()?;
    let read = |pipe: Option<Box<dyn Read + Send>>| {
        std::thread::spawn(move || {
            let mut text = String::new();
            if let Some(pipe) = pipe {
                let _ = pipe.take(64 * 1024).read_to_string(&mut text);
            }
            text
        })
    };
    let stdout = read(child.stdout.take().map(|p| Box::new(p) as Box<dyn Read + Send>));
    let stderr = read(child.stderr.take().map(|p| Box::new(p) as Box<dyn Read + Send>));
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() < timeout => std::thread::sleep(Duration::from_millis(25)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    };
    Some((status.success(), stdout.join().ok()?, stderr.join().ok()?))
}

fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                while let Some(next) = chars.next() {
                    if next.is_ascii_alphabetic() { break; }
                }
            }
            continue;
        }
        if !c.is_control() { out.push(c); }
    }
    out
}

pub fn clean_version(out: &str) -> Option<String> {
    let line = out.lines().map(strip_ansi).map(|line| line.trim().to_string()).find(|line| !line.is_empty())?;
    Some(line.chars().take(80).collect())
}

#[tauri::command]
pub async fn connection_cli_info(tool: String) -> Result<CliInfo, String> {
    if !TOOLS.contains(&tool.as_str()) {
        return Err("Unknown connection.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let home = dirs::home_dir();
        let gh_config = std::env::var_os("GH_CONFIG_DIR").map(PathBuf::from);
        let sign_in = sign_in_state(&tool, home.as_deref(), gh_config.as_deref());
        match validate_program(&tool) {
            Ok(path) => CliInfo {
                version: version_of(&path),
                path: Some(path.display().to_string()),
                installed: true,
                sign_in,
                tool,
            },
            Err(_) => CliInfo { tool, installed: false, path: None, version: None, sign_in },
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitHubAccount {
    pub host: String,
    pub login: String,
    pub active: bool,
    /// "ok" or "invalid" as reported by gh.
    pub state: &'static str,
    /// Where gh keeps it ("keyring", "GH_TOKEN", a file…); never the token.
    pub storage: Option<String>,
}

/// Parse `gh auth status`. Token and scope lines are ignored entirely.
pub fn parse_gh_status(out: &str) -> Vec<GitHubAccount> {
    let mut accounts: Vec<GitHubAccount> = Vec::new();
    for raw in out.lines() {
        let line = raw.trim().trim_start_matches(['✓', 'X', '×', '!', '-', ' ']).trim();
        let (ok, rest) = if let Some(rest) = line.strip_prefix("Logged in to ") {
            (true, rest)
        } else if let Some(rest) = line.strip_prefix("Failed to log in to ") {
            (false, rest)
        } else {
            if let Some(value) = line.strip_prefix("Active account:") {
                if let Some(last) = accounts.last_mut() {
                    last.active = value.trim() == "true";
                }
            }
            continue;
        };
        // "<host> account <login> (<storage>)"
        let Some((host, after)) = rest.split_once(" account ") else { continue };
        let mut parts = after.splitn(2, ' ');
        let login = parts.next().unwrap_or("").trim();
        let storage = parts
            .next()
            .and_then(|tail| tail.trim().strip_prefix('(').and_then(|t| t.split_once(')')).map(|(s, _)| s.trim().to_string()));
        let valid_login = !login.is_empty() && login.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
        if !valid_login || host.trim().is_empty() {
            continue;
        }
        accounts.push(GitHubAccount { host: host.trim().to_string(), login: login.to_string(), active: false, state: if ok { "ok" } else { "invalid" }, storage });
    }
    accounts
}

/// GitHub CLI accounts, on explicit request only. `gh` checks tokens with
/// GitHub; Glyph keeps nothing but host, login, active flag and storage kind.
#[tauri::command]
pub async fn connection_github_accounts() -> Result<Vec<GitHubAccount>, String> {
    let path = validate_program("gh").map_err(|_| "GitHub CLI is not installed.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut command = Command::new(path);
        command.args(["auth", "status"]).env("GH_PROMPT_DISABLED", "1").env("NO_COLOR", "1");
        // `gh auth status` contacts GitHub; never leave Settings waiting on it.
        let (_, stdout, stderr) = bounded_output(command, GH_STATUS_TIMEOUT)
            .ok_or_else(|| "GitHub CLI did not answer in time. Check your connection and try again.".to_string())?;
        Ok(parse_gh_status(&format!("{stdout}\n{stderr}")))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct GitIdentity {
    pub name: Option<String>,
    pub name_scope: Option<String>,
    pub email: Option<String>,
    pub email_scope: Option<String>,
    /// Remote host and transport, with any user info removed.
    pub remote_host: Option<String>,
    pub transport: Option<&'static str>,
}

/// Remove credentials and paths from a remote URL: host and transport only.
pub fn remote_summary(url: &str) -> (Option<String>, Option<&'static str>) {
    let url = url.trim();
    if let Some(rest) = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://")) {
        let authority = rest.split('/').next().unwrap_or("");
        let host = authority.rsplit('@').next().unwrap_or("");
        return ((!host.is_empty()).then(|| host.to_string()), Some("https"));
    }
    if let Some(rest) = url.strip_prefix("ssh://") {
        let authority = rest.split('/').next().unwrap_or("");
        let host = authority.rsplit('@').next().unwrap_or("").split(':').next().unwrap_or("");
        return ((!host.is_empty()).then(|| host.to_string()), Some("ssh"));
    }
    if let Some((left, _)) = url.split_once(':') {
        if !left.contains('/') && !left.is_empty() {
            let host = left.rsplit('@').next().unwrap_or("");
            return ((!host.is_empty()).then(|| host.to_string()), Some("ssh"));
        }
    }
    (None, None)
}

fn git_value(dir: &Path, key: &str) -> Option<(String, String)> {
    // Same hardening as git_patch: the validated git, and no inherited GIT_*
    // (GIT_DIR, GIT_CONFIG_*) that could report another repository's values.
    let program = validate_program("git").ok()?;
    let mut command = Command::new(program);
    for (name, _) in std::env::vars_os() {
        if name.to_string_lossy().starts_with("GIT_") {
            command.env_remove(name);
        }
    }
    command
        .arg("-C").arg(dir)
        .args(["config", "--show-scope", "--get", key])
        .env("GIT_TERMINAL_PROMPT", "0");
    let (success, text, _) = bounded_output(command, VERSION_TIMEOUT)?;
    if !success {
        return None;
    }
    let (scope, value) = text.trim().split_once('\t')?;
    Some((scope.to_string(), value.chars().take(200).collect()))
}

/// The commit author and remote transport Git would use in `path`. Read-only.
#[tauri::command]
pub async fn connection_git_identity(path: String) -> Result<GitIdentity, String> {
    let dir = PathBuf::from(&path);
    if !dir.is_dir() {
        return Err("Folder not found.".into());
    }
    validate_program("git").map_err(|_| "Git is not installed.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut identity = GitIdentity::default();
        if let Some((scope, value)) = git_value(&dir, "user.name") {
            identity.name = Some(value);
            identity.name_scope = Some(scope);
        }
        if let Some((scope, value)) = git_value(&dir, "user.email") {
            identity.email = Some(value);
            identity.email_scope = Some(scope);
        }
        if let Some((_, url)) = git_value(&dir, "remote.origin.url") {
            let (host, transport) = remote_summary(&url);
            identity.remote_host = host;
            identity.transport = transport;
        }
        identity
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_multiple_gh_accounts_without_tokens() {
        let out = "github.com\n  ✓ Logged in to github.com account octo-cat (keyring)\n  - Active account: true\n  - Git operations protocol: https\n  - Token: gho_************************************\n  - Token scopes: 'repo'\n\n  ✓ Logged in to github.com account work.user (keyring)\n  - Active account: false\n\nghe.example.test\n  X Failed to log in to ghe.example.test account ops (GH_TOKEN)\n";
        let accounts = parse_gh_status(out);
        assert_eq!(accounts.len(), 3);
        assert_eq!(accounts[0], GitHubAccount { host: "github.com".into(), login: "octo-cat".into(), active: true, state: "ok", storage: Some("keyring".into()) });
        assert!(!accounts[1].active);
        assert_eq!(accounts[2].state, "invalid");
        assert_eq!(accounts[2].storage.as_deref(), Some("GH_TOKEN"));
        let json = serde_json::to_string(&accounts).unwrap();
        assert!(!json.contains("gho_"));
    }

    #[test]
    fn strips_credentials_from_remotes() {
        assert_eq!(remote_summary("https://user:ghp_secret@github.com/org/repo.git"), (Some("github.com".into()), Some("https")));
        assert_eq!(remote_summary("git@github.com:org/repo.git"), (Some("github.com".into()), Some("ssh")));
        assert_eq!(remote_summary("ssh://git@ghe.example.test:2222/org/repo"), (Some("ghe.example.test".into()), Some("ssh")));
        assert_eq!(remote_summary("/local/path/repo"), (None, None));
    }

    #[test]
    fn cleans_version_output() {
        assert_eq!(clean_version("\n  codex-cli 0.9.1\nextra"), Some("codex-cli 0.9.1".into()));
        assert_eq!(clean_version("\u{1b}[1mgh\u{1b}[0m version 2.60.0"), Some("gh version 2.60.0".into()));
        assert_eq!(clean_version("   \n"), None);
    }

    #[test]
    fn checks_sign_in_files_by_existence_only() {
        let dir = std::env::temp_dir().join(format!("glyph-conn-{}", std::process::id()));
        std::fs::create_dir_all(dir.join(".codex")).unwrap();
        std::fs::write(dir.join(".codex/auth.json"), b"{}").unwrap();
        assert_eq!(sign_in_state("codex", Some(&dir), None), "found");
        assert_eq!(sign_in_state("gemini", Some(&dir), None), "not-found");
        assert_eq!(sign_in_state("kimi", Some(&dir), None), "unknown");
        assert_eq!(sign_in_state("gh", Some(&dir), Some(&dir.join("gh"))), "not-found");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

#[cfg(all(test, unix))]
mod bounded_output_tests {
    use super::bounded_output;
    use std::process::Command;
    use std::time::{Duration, Instant};

    #[test]
    fn returns_output_and_kills_a_command_that_hangs() {
        let mut echo = Command::new("/bin/sh");
        echo.args(["-c", "echo out; echo err >&2"]);
        assert_eq!(bounded_output(echo, Duration::from_secs(5)), Some((true, "out\n".into(), "err\n".into())));

        let mut hang = Command::new("/bin/sleep");
        hang.arg("30");
        let started = Instant::now();
        assert_eq!(bounded_output(hang, Duration::from_millis(200)), None);
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
