//! Connections discovery (Phase 08B): local, read-only facts about the coding
//! agents and developer services Glyph can use. The commit author is read by
//! the Git client (src/git/commitIdentity.ts), through the same Git that
//! commits, so Connections and Source Control agree.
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
//! - Glyph's own gh commands for a repository run through `connection_gh_run`
//!   (Phase 10B §12): one gh process as one account of gh's own store, with
//!   that account's token in its environment only. gh's active account is
//!   never changed, and the token never leaves this module.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::shell::{run_blocking_command, run_captured, validate_program, ShellOutput, GIT_REPOSITORY_ENV};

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
/// gh 2.40 and later write "<host> account <login> (<storage>)" for each of
/// several accounts, each followed by "Active account: true|false". Earlier
/// versions keep one account per host and write "<host> as <login>
/// (<source>)"; that account is the active one. A storage that is a file is
/// reported as "file", never by its path.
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
        let (host, after, single) = if let Some((host, after)) = rest.split_once(" account ") {
            (host, after, false)
        } else if let Some((host, after)) = rest.split_once(" as ") {
            (host, after, true)
        } else {
            continue;
        };
        let mut parts = after.splitn(2, ' ');
        let login = parts.next().unwrap_or("").trim();
        let storage = parts
            .next()
            .and_then(|tail| tail.trim().strip_prefix('(').and_then(|t| t.split_once(')')).map(|(s, _)| s.trim().to_string()))
            .map(|storage| if storage.contains('/') || storage.contains('\\') { "file".to_string() } else { storage });
        let host = host.trim().to_ascii_lowercase();
        if !valid_gh_login(login) || !valid_gh_host(&host) {
            continue;
        }
        accounts.push(GitHubAccount { host, login: login.to_string(), active: single && ok, state: if ok { "ok" } else { "invalid" }, storage });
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

// ── gh as one account, one process at a time (Phase 10B §12) ──────────────
//
// The GitHub CLI keeps several accounts per host in its own secure storage,
// with one active account for the whole computer. Glyph never changes which
// one is active and holds no tokens of its own. To run a gh command as the
// account a repository uses, the token is read here, locally, with
// `gh auth token --hostname <host> --user <login>` and given to that one gh
// process only, as GH_TOKEN (GH_ENTERPRISE_TOKEN for a GitHub Enterprise
// Server host). The renderer receives the output with the token removed; no
// error quotes gh's own words about it. A token that cannot be read is an
// error, never a quiet fall back to another account.

/// The gh commands Glyph runs for a repository: read-only API commands. gh
/// may read a repository's remotes with Git, which runs no hooks. Commands
/// that check out, push, clone or merge are not here, because Git hooks
/// (repository code) would inherit the token; nor is anything that opens a
/// browser, an editor or a pager. `auth` and `config` can print a token and
/// are refused with everything else.
const GH_COMMANDS: &[(&str, &[&str])] = &[
    ("pr", &["view", "list", "checks", "diff"]),
    ("issue", &["view", "list"]),
    ("repo", &["view"]),
];
const GH_REFUSED: &str = "Glyph runs only read-only GitHub CLI commands here (pr view, list, checks and diff; issue view and list; repo view). Nothing was run.";
const GH_RUN_TIMEOUT_DEFAULT_SECS: u64 = 30;
const GH_RUN_TIMEOUT_MAX_SECS: u64 = 120;
const GH_TOKEN_TIMEOUT: Duration = Duration::from_secs(10);
const GH_LOCAL_TIMEOUT: Duration = Duration::from_secs(5);
/// Every variable gh takes a token from. With an account, none is inherited.
const GH_TOKEN_VARIABLES: &[&str] = &["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"];
/// Inherited variables that would point gh at another repository or host,
/// make it log its requests, or behave as if it had a terminal.
const GH_CONTEXT_VARIABLES: &[&str] = &["GH_REPO", "GH_HOST", "GH_DEBUG", "DEBUG", "GH_FORCE_TTY", "CLICOLOR_FORCE"];
const TOKEN_HIDDEN: &str = "[token hidden]";
const TOKEN_PREFIXES: &[&str] = &["ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_"];

/// One account in gh's store, as the renderer names it. Never a token.
#[derive(Deserialize, Serialize, Debug, Clone, PartialEq)]
pub struct GhAccountRef {
    pub host: String,
    pub login: String,
}

/// A host as gh records it: lowercase labels, an optional port.
pub(crate) fn valid_gh_host(host: &str) -> bool {
    let (name, port) = match host.rsplit_once(':') {
        Some((name, port)) => (name, Some(port)),
        None => (host, None),
    };
    if port.is_some_and(|port| port.is_empty() || port.len() > 5 || !port.bytes().all(|b| b.is_ascii_digit())) {
        return false;
    }
    !name.is_empty()
        && name.len() <= 253
        && name.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
}

/// A login as GitHub allows it, with the `_` of managed users and the `.`
/// some Enterprise Server hosts use.
pub(crate) fn valid_gh_login(login: &str) -> bool {
    !login.is_empty()
        && login.len() <= 100
        && login.as_bytes()[0].is_ascii_alphanumeric()
        && login.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
}

/// gh takes a github.com (or `*.ghe.com`) token from GH_TOKEN and an
/// Enterprise Server token from GH_ENTERPRISE_TOKEN (`gh help environment`).
fn token_variable(host: &str) -> &'static str {
    let name = host.split(':').next().unwrap_or(host);
    if name == "github.com" || name.ends_with(".ghe.com") { "GH_TOKEN" } else { "GH_ENTERPRISE_TOKEN" }
}

/// Refuse anything but the listed commands, and options that would open a
/// browser or print a token. Options are checked up to `--`, after which
/// everything is a name (a branch that starts with a dash stays a name).
pub(crate) fn check_gh_args(args: &[String]) -> Result<(), String> {
    if args.is_empty() || args.len() > 64 || args.iter().any(|arg| arg.len() > 4096 || arg.contains('\0')) {
        return Err(GH_REFUSED.into());
    }
    if args.len() == 1 && args[0] == "--version" {
        return Ok(());
    }
    let listed = GH_COMMANDS
        .iter()
        .any(|(command, subcommands)| *command == args[0] && args.get(1).is_some_and(|sub| subcommands.contains(&sub.as_str())));
    if !listed {
        return Err(GH_REFUSED.into());
    }
    for arg in args[2..].iter().take_while(|arg| arg.as_str() != "--") {
        if let Some(long) = arg.strip_prefix("--") {
            if matches!(long.split('=').next().unwrap_or(""), "web" | "show-token") {
                return Err("Glyph does not open gh’s browser view or ask gh for a token. Nothing was run.".into());
            }
        } else if arg.starts_with('-') && arg.len() > 1 && (arg.chars().count() != 2 || arg == "-w") {
            // One short option per argument: gh would read "-wR" as -w and -R.
            return Err("Glyph does not open gh’s browser view or combine short options. Nothing was run.".into());
        }
    }
    Ok(())
}

/// Every form gh reads as a repository URL, besides `[HOST/]OWNER/REPO`.
const GIT_URL_PREFIXES: &[&str] = &["git@", "ssh:", "git+ssh:", "git:", "http:", "https:", "git+https:"];
/// repo view's options that take a value, so the name it takes is found.
const REPO_VIEW_VALUE_OPTIONS: &[&str] = &["-b", "--branch", "-q", "--jq", "--json", "-t", "--template"];

/// The host a URL-shaped argument names, lowercased, or None when it is not
/// shaped like one. A URL whose host cannot be read gives "", which matches
/// no account. With `git_forms`, every form gh reads as a repository;
/// otherwise the http(s) URLs gh reads as a pull request or issue.
fn named_host(value: &str, git_forms: bool) -> Option<String> {
    let lower = value.to_ascii_lowercase();
    let web = lower.starts_with("http:") || lower.starts_with("https:");
    if !web && !(git_forms && (GIT_URL_PREFIXES.iter().any(|prefix| lower.starts_with(prefix)) || lower.contains("://"))) {
        return None;
    }
    let host = match lower.split_once("://") {
        Some((_, rest)) => {
            let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
            authority.rsplit_once('@').map_or(authority, |(_, host)| host)
        }
        None => lower.strip_prefix("git@").and_then(|rest| rest.split_once(':')).map_or("", |(host, _)| host),
    };
    Some(host.to_string())
}

/// gh hands GH_ENTERPRISE_TOKEN to any Enterprise Server host an argument
/// names, and GH_TOKEN to github.com and every `*.ghe.com` tenant. With a
/// chosen account, each repository (`--repo`, or the name `repo view`
/// takes) and each pull request or issue URL must therefore be on that
/// account's host. OWNER/REPO is on GH_HOST, which is the account's host.
pub(crate) fn check_account_host(args: &[String], account: &GhAccountRef) -> Result<(), String> {
    let host = account.host.as_str();
    let refused = || format!("Glyph uses {} on {host} only for repositories on {host}, and this command names another host. Nothing was run.", account.login);
    let repository = |value: &str| match named_host(value, true) {
        Some(named) => named == host,
        None => match value.split('/').collect::<Vec<_>>()[..] {
            [owner, name] => !owner.is_empty() && !name.is_empty(),
            [named, owner, name] => named.eq_ignore_ascii_case(host) && !owner.is_empty() && !name.is_empty(),
            _ => false,
        },
    };
    if args.iter().any(|arg| named_host(arg, false).is_some_and(|named| named != host)) {
        return Err(refused());
    }
    let repo_view = args.len() >= 2 && args[0] == "repo" && args[1] == "view";
    let (mut index, mut options) = (2, true);
    while index < args.len() {
        let arg = args[index].as_str();
        index += 1;
        if options && arg == "--" {
            options = false;
        } else if options && (arg == "--repo" || arg == "-R") {
            if args.get(index).is_some_and(|value| !repository(value)) {
                return Err(refused());
            }
            index += 1;
        } else if options && arg.starts_with("--repo=") {
            if !repository(&arg["--repo=".len()..]) {
                return Err(refused());
            }
        } else if options && arg.starts_with('-') && arg.len() > 1 {
            if repo_view && REPO_VIEW_VALUE_OPTIONS.contains(&arg) {
                index += 1;
            }
        } else if repo_view && !repository(arg) {
            return Err(refused());
        }
    }
    Ok(())
}

/// Replace the token, and anything shaped like a GitHub token, wherever it
/// appears. gh does not print the token it was given; this is a second line.
pub(crate) fn scrub_tokens(text: &str, token: Option<&str>) -> String {
    let text = match token {
        Some(token) if !token.is_empty() => text.replace(token, TOKEN_HIDDEN),
        _ => text.to_string(),
    };
    let mut out = String::with_capacity(text.len());
    let mut rest = text.as_str();
    loop {
        let found = TOKEN_PREFIXES.iter().filter_map(|prefix| rest.find(prefix).map(|index| (index, prefix.len()))).min();
        let Some((index, prefix)) = found else {
            out.push_str(rest);
            break;
        };
        let tail = &rest[index + prefix..];
        let length = tail.bytes().take_while(|b| b.is_ascii_alphanumeric() || *b == b'_').count();
        out.push_str(&rest[..index]);
        if length >= 20 { out.push_str(TOKEN_HIDDEN) } else { out.push_str(&rest[index..index + prefix + length]) }
        rest = &tail[length..];
    }
    out
}

/// One gh process to start: what the real runner spawns, and what tests see.
#[derive(Clone, PartialEq)]
pub(crate) struct GhInvocation {
    pub program: PathBuf,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub set_env: Vec<(String, String)>,
    pub remove_env: Vec<String>,
}

/// Never prints the values it sets: one of them can be a token.
impl std::fmt::Debug for GhInvocation {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("GhInvocation")
            .field("program", &self.program)
            .field("args", &self.args)
            .field("cwd", &self.cwd)
            .field("set_env", &self.set_env.iter().map(|(name, _)| name).collect::<Vec<_>>())
            .field("remove_env", &self.remove_env)
            .finish()
    }
}

/// Starts gh. Injected, so tests never run the real one.
pub(crate) trait GhProcess {
    fn run(&self, invocation: &GhInvocation, timeout: Duration) -> Result<ShellOutput, String>;
}

struct SystemGh;

impl GhProcess for SystemGh {
    fn run(&self, invocation: &GhInvocation, timeout: Duration) -> Result<ShellOutput, String> {
        let mut command = Command::new(&invocation.program);
        command.args(&invocation.args);
        for name in &invocation.remove_env {
            command.env_remove(name);
        }
        for (name, value) in &invocation.set_env {
            command.env(name, value);
        }
        if let Some(dir) = &invocation.cwd {
            command.current_dir(dir);
        }
        // Bounded in time and output, in its own process group (shell.rs).
        run_captured(command, timeout)
    }
}

fn environment_names() -> Vec<String> {
    std::env::vars_os().map(|(name, _)| name.to_string_lossy().into_owned()).collect()
}

fn quiet_gh_env() -> Vec<(String, String)> {
    [("GH_PROMPT_DISABLED", "1"), ("GH_NO_UPDATE_NOTIFIER", "1"), ("NO_COLOR", "1")]
        .iter()
        .map(|(name, value)| (name.to_string(), value.to_string()))
        .collect()
}

fn removed_variables(env_names: &[String], tokens: bool, set: &[(String, String)]) -> Vec<String> {
    let mut names: Vec<String> = GIT_REPOSITORY_ENV.iter().chain(GH_CONTEXT_VARIABLES).map(|name| name.to_string()).collect();
    names.extend(env_names.iter().filter(|name| name.starts_with("GIT_CONFIG_KEY_") || name.starts_with("GIT_CONFIG_VALUE_")).cloned());
    if tokens {
        names.extend(GH_TOKEN_VARIABLES.iter().map(|name| name.to_string()));
    }
    names.retain(|name| !set.iter().any(|(set_name, _)| set_name == name));
    names
}

fn read_account_token(runner: &dyn GhProcess, gh: &Path, account: &GhAccountRef, env_names: &[String]) -> Result<String, String> {
    let set_env = quiet_gh_env();
    let invocation = GhInvocation {
        program: gh.to_path_buf(),
        args: ["auth", "token", "--hostname", account.host.as_str(), "--user", account.login.as_str()].map(String::from).to_vec(),
        cwd: None,
        remove_env: removed_variables(env_names, true, &set_env),
        set_env,
    };
    let who = format!("{} on {}", account.login, account.host);
    let output = runner
        .run(&invocation, GH_TOKEN_TIMEOUT)
        .map_err(|_| format!("Glyph could not run the GitHub CLI to use {who}. Nothing was sent to GitHub."))?;
    if output.timed_out || output.exit_code.is_none() {
        return Err(format!("The GitHub CLI did not answer in time for {who}. Nothing was sent to GitHub."));
    }
    if output.exit_code != Some(0) {
        if output.stderr.contains("unknown flag") || output.stderr.contains("unknown shorthand flag") {
            return Err("This GitHub CLI is too old to use a chosen account: Glyph needs gh 2.40 or later. Nothing was sent to GitHub.".into());
        }
        return Err(format!("The GitHub CLI has no sign-in for {who}. Add it again in Settings → Connections, or choose another account. Nothing was sent to GitHub."));
    }
    let token = output.stdout.trim();
    if token.len() < 8 || token.len() > 1024 || !token.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(format!("The GitHub CLI returned a sign-in for {who} that Glyph cannot pass on. Nothing was sent to GitHub."));
    }
    Ok(token.to_string())
}

pub(crate) struct GhRunRequest {
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub account: Option<GhAccountRef>,
    pub timeout_secs: Option<u64>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct GhRunOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: Option<i32>,
    pub timed_out: bool,
    pub truncated: bool,
    /// The account the command ran as. None: gh chose, as it does in a
    /// terminal (its active account, or a token in the environment).
    pub account: Option<GhAccountRef>,
}

fn plan_gh_run(gh: &Path, request: &GhRunRequest, env_names: &[String], token: Option<&str>) -> GhInvocation {
    let mut set_env = quiet_gh_env();
    if let (Some(account), Some(token)) = (&request.account, token) {
        set_env.push((token_variable(&account.host).to_string(), token.to_string()));
        set_env.push(("GH_HOST".to_string(), account.host.clone()));
    }
    GhInvocation {
        program: gh.to_path_buf(),
        args: request.args.clone(),
        cwd: request.cwd.clone(),
        remove_env: removed_variables(env_names, token.is_some(), &set_env),
        set_env,
    }
}

pub(crate) fn run_gh_as(runner: &dyn GhProcess, gh: &Path, env_names: &[String], request: GhRunRequest) -> Result<GhRunOutput, String> {
    check_gh_args(&request.args)?;
    if request.account.as_ref().is_some_and(|account| !valid_gh_host(&account.host) || !valid_gh_login(&account.login)) {
        return Err("That GitHub account is not one Glyph can name. Nothing was run.".into());
    }
    if let Some(account) = &request.account {
        check_account_host(&request.args, account)?;
    }
    if request.cwd.as_ref().is_some_and(|dir| dir.is_empty() || dir.contains('\0')) {
        return Err("The repository folder is not valid. Nothing was run.".into());
    }
    let token = match &request.account {
        Some(account) => Some(read_account_token(runner, gh, account, env_names)?),
        None => None,
    };
    let seconds = request.timeout_secs.unwrap_or(GH_RUN_TIMEOUT_DEFAULT_SECS).clamp(1, GH_RUN_TIMEOUT_MAX_SECS);
    let invocation = plan_gh_run(gh, &request, env_names, token.as_deref());
    let output = runner
        .run(&invocation, Duration::from_secs(seconds))
        .map_err(|error| scrub_tokens(&error, token.as_deref()))?;
    Ok(GhRunOutput {
        stdout: scrub_tokens(&output.stdout, token.as_deref()),
        stderr: scrub_tokens(&output.stderr, token.as_deref()),
        exit_code: output.exit_code,
        timed_out: output.timed_out,
        truncated: output.truncated,
        account: request.account,
    })
}

/// Run one listed gh command, as `account` when given (its token goes to
/// this process only), else as gh chooses. Argument list, never a shell.
#[tauri::command]
pub async fn connection_gh_run(
    args: Vec<String>,
    cwd: Option<String>,
    account: Option<GhAccountRef>,
    timeout_secs: Option<u64>,
) -> Result<GhRunOutput, String> {
    run_blocking_command(move || {
        let gh = validate_program("gh").map_err(|_| "The GitHub CLI is not installed. Nothing was run.".to_string())?;
        run_gh_as(&SystemGh, &gh, &environment_names(), GhRunRequest { args, cwd, account, timeout_secs })
    })
    .await
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitHubActiveAccount {
    pub host: String,
    /// gh's active account for the host, from gh's own configuration.
    pub login: Option<String>,
    /// The name of a token variable in the environment Glyph started with,
    /// which gh and its Git credential helper use instead. Never its value.
    pub env_token: Option<&'static str>,
}

fn environment_token(host: &str, is_set: &dyn Fn(&str) -> bool) -> Option<&'static str> {
    let candidates: [&'static str; 2] =
        if token_variable(host) == "GH_TOKEN" { ["GH_TOKEN", "GITHUB_TOKEN"] } else { ["GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"] };
    candidates.into_iter().find(|name| is_set(name))
}

/// gh's active account for `host`, read locally: `gh config get --host <host>
/// user` reads gh's configuration and contacts no one. With gh missing, or
/// nothing recorded, the login is unknown.
pub(crate) fn active_account(
    runner: &dyn GhProcess,
    gh: Option<&Path>,
    host: &str,
    is_set: &dyn Fn(&str) -> bool,
    env_names: &[String],
) -> GitHubActiveAccount {
    let env_token = environment_token(host, is_set);
    let login = gh.and_then(|gh| {
        let set_env = quiet_gh_env();
        let invocation = GhInvocation {
            program: gh.to_path_buf(),
            args: ["config", "get", "--host", host, "user"].map(String::from).to_vec(),
            cwd: None,
            remove_env: removed_variables(env_names, false, &set_env),
            set_env,
        };
        let output = runner.run(&invocation, GH_LOCAL_TIMEOUT).ok()?;
        if output.timed_out || output.exit_code != Some(0) {
            return None;
        }
        let login = output.stdout.lines().map(str::trim).find(|line| !line.is_empty())?;
        valid_gh_login(login).then(|| login.to_string())
    });
    GitHubActiveAccount { host: host.to_string(), login, env_token }
}

#[tauri::command]
pub async fn connection_github_active_account(host: String) -> Result<GitHubActiveAccount, String> {
    if !valid_gh_host(&host) {
        return Err("That GitHub host is not valid.".into());
    }
    run_blocking_command(move || {
        let gh = validate_program("gh").ok();
        let is_set = |name: &str| std::env::var_os(name).is_some_and(|value| !value.is_empty());
        Ok(active_account(&SystemGh, gh.as_deref(), &host, &is_set, &environment_names()))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::VecDeque;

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
    fn parses_gh_before_2_40_and_never_keeps_a_file_path() {
        // gh before 2.40: one account per host, the active one, with its source.
        let old = "github.com\n  ✓ Logged in to github.com as fixture-old (/home/fixture/.config/gh/hosts.yml)\n  ✓ Git operations for github.com configured to use https protocol.\n  ✓ Token: *******************\nGHE.Example.Test\n  ✓ Logged in to GHE.Example.Test as fixture-ops (GH_ENTERPRISE_TOKEN)\n";
        let accounts = parse_gh_status(old);
        assert_eq!(accounts, vec![
            GitHubAccount { host: "github.com".into(), login: "fixture-old".into(), active: true, state: "ok", storage: Some("file".into()) },
            GitHubAccount { host: "ghe.example.test".into(), login: "fixture-ops".into(), active: true, state: "ok", storage: Some("GH_ENTERPRISE_TOKEN".into()) },
        ]);
        // 2.40+: insecure storage is a path too; logins and hosts are checked.
        let new = "  ✓ Logged in to github.com account fixture-plain (C:\\Users\\fixture\\hosts.yml)\n  - Active account: false\n  ✓ Logged in to github.com account -bad (keyring)\n  ✓ Logged in to bad_host account fixture-x (keyring)\n";
        let accounts = parse_gh_status(new);
        assert_eq!(accounts.len(), 1);
        assert_eq!(accounts[0].storage.as_deref(), Some("file"));
        assert!(!accounts[0].active);
    }

    /// A stand-in for gh: records each process it is asked to start and
    /// answers from a script. The real gh is never run by these tests.
    struct FakeGh {
        calls: RefCell<Vec<(GhInvocation, Duration)>>,
        replies: RefCell<VecDeque<Result<ShellOutput, String>>>,
    }

    impl FakeGh {
        fn replying(replies: Vec<Result<ShellOutput, String>>) -> Self {
            Self { calls: RefCell::new(Vec::new()), replies: RefCell::new(replies.into()) }
        }
        fn call(&self, index: usize) -> (GhInvocation, Duration) {
            self.calls.borrow()[index].clone()
        }
        fn count(&self) -> usize {
            self.calls.borrow().len()
        }
    }

    impl GhProcess for FakeGh {
        fn run(&self, invocation: &GhInvocation, timeout: Duration) -> Result<ShellOutput, String> {
            self.calls.borrow_mut().push((invocation.clone(), timeout));
            self.replies.borrow_mut().pop_front().unwrap_or_else(|| Err("unexpected gh process".into()))
        }
    }

    const FAKE_TOKEN: &str = "fixture-not-a-real-token";

    fn reply(stdout: &str, stderr: &str, code: i32) -> Result<ShellOutput, String> {
        Ok(ShellOutput { stdout: stdout.into(), stderr: stderr.into(), exit_code: Some(code), timed_out: false, truncated: false })
    }

    fn strings(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| value.to_string()).collect()
    }

    fn account(host: &str, login: &str) -> Option<GhAccountRef> {
        Some(GhAccountRef { host: host.into(), login: login.into() })
    }

    fn request(args: &[&str], account: Option<GhAccountRef>) -> GhRunRequest {
        GhRunRequest { args: strings(args), cwd: Some("/fixture/repo".into()), account, timeout_secs: None }
    }

    fn env_value<'a>(invocation: &'a GhInvocation, name: &str) -> Option<&'a str> {
        invocation.set_env.iter().find(|(set, _)| set == name).map(|(_, value)| value.as_str())
    }

    const ENV: &[&str] = &["PATH", "GH_TOKEN", "GITHUB_TOKEN", "GH_REPO", "GIT_DIR", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0", "GIT_SSH_COMMAND"];

    #[test]
    fn runs_gh_as_the_chosen_account_with_its_token_in_that_process_only() {
        let leak = format!("{{\"title\":\"{FAKE_TOKEN}\"}}");
        let gh = FakeGh::replying(vec![reply(&format!("{FAKE_TOKEN}\n"), "", 0), reply(&leak, &format!("debug {FAKE_TOKEN}"), 0)]);
        let args = ["pr", "view", "--repo", "github.com/team/project", "--json", "number", "--", "feature"];
        let output = run_gh_as(&gh, Path::new("/fixture/bin/gh"), &strings(ENV), request(&args, account("github.com", "fixture-work"))).unwrap();
        assert_eq!(gh.count(), 2);

        // 1. The token is read locally, for that login, with no inherited token in play.
        let (read, read_timeout) = gh.call(0);
        assert_eq!(read.args, strings(&["auth", "token", "--hostname", "github.com", "--user", "fixture-work"]));
        assert_eq!(read.cwd, None);
        assert_eq!(read_timeout, Duration::from_secs(10));
        for name in ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"] {
            assert!(read.remove_env.iter().any(|removed| removed == name), "{name}");
        }
        assert_eq!(env_value(&read, "GH_TOKEN"), None);

        // 2. The command gets it, as GH_TOKEN, and nothing else that could name another account or repository.
        let (run, run_timeout) = gh.call(1);
        assert_eq!(run.args, strings(&args));
        assert_eq!(run.cwd.as_deref(), Some("/fixture/repo"));
        assert_eq!(run_timeout, Duration::from_secs(30));
        assert_eq!(env_value(&run, "GH_TOKEN"), Some(FAKE_TOKEN));
        assert_eq!(env_value(&run, "GH_HOST"), Some("github.com"));
        assert_eq!(env_value(&run, "GH_PROMPT_DISABLED"), Some("1"));
        assert!(!run.remove_env.iter().any(|name| name == "GH_TOKEN" || name == "GH_HOST"));
        for name in ["GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN", "GH_REPO", "GH_DEBUG", "GIT_DIR", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"] {
            assert!(run.remove_env.iter().any(|removed| removed == name), "{name}");
        }
        // The person's own Git authentication is theirs, as in shell.rs.
        assert!(!run.remove_env.iter().any(|name| name == "GIT_SSH_COMMAND" || name == "PATH"));

        // 3. The renderer never sees it, and the debug form never prints it.
        assert!(!output.stdout.contains(FAKE_TOKEN) && !output.stderr.contains(FAKE_TOKEN));
        assert!(output.stdout.contains(TOKEN_HIDDEN) && output.stderr.contains(TOKEN_HIDDEN));
        assert!(!serde_json::to_string(&output).unwrap().contains(FAKE_TOKEN));
        assert!(!format!("{run:?}").contains(FAKE_TOKEN));
        assert_eq!(output.account, account("github.com", "fixture-work"));
    }

    #[test]
    fn a_chosen_account_is_used_only_for_its_own_host() {
        let ops = GhAccountRef { host: "ghe.example.test".into(), login: "fixture-ops".into() };
        let work = GhAccountRef { host: "github.com".into(), login: "fixture-work".into() };
        // gh would hand the Enterprise Server account's token to each of these hosts.
        for args in [
            &["pr", "view", "https://other.example.test/team/project/pull/1"][..],
            &["pr", "view", "HTTPS://Other.Example.Test/team/project/pull/1"],
            &["pr", "view", "--", "https://other.example.test/team/project/pull/1"],
            &["issue", "view", "https://github.com/team/project/issues/1"],
            &["pr", "view", "--repo", "other.example.test/team/project"],
            &["pr", "checks", "1", "-R", "other.example.test/team/project"],
            &["pr", "view", "--repo=other.example.test/team/project"],
            &["pr", "view", "--repo", "https://other.example.test/team/project"],
            &["pr", "view", "--repo", "git@other.example.test:team/project.git"],
            &["pr", "view", "--repo", "ssh://git@other.example.test/team/project"],
            &["pr", "view", "--repo", "https:other.example.test/team/project"],
            // gh reads these as ssh://git@other.example.test/…; Glyph reads no host, which matches no account.
            &["pr", "view", "--repo", "git@other.example.test/team/project"],
            &["pr", "view", "--repo", "ssh:other.example.test/team/project"],
            &["pr", "view", "--repo", "a/b/c/d"],
            &["repo", "view", "other.example.test/team/project"],
            &["repo", "view", "--json", "name", "--", "other.example.test/team/project"],
        ] {
            assert!(check_account_host(&strings(args), &ops).is_err(), "{args:?}");
        }
        // GH_TOKEN goes to github.com and every *.ghe.com tenant: a tenant is another host.
        assert!(check_account_host(&strings(&["pr", "view", "--repo", "octo.ghe.com/team/project"]), &work).is_err());
        for args in [
            &["pr", "view", "--repo", "ghe.example.test/team/project", "--json", "number", "--", "feature"][..],
            &["pr", "view", "--repo", "GHE.Example.Test/team/project"],
            &["pr", "view", "--repo", "team/project"],
            &["pr", "view", "https://ghe.example.test/team/project/pull/1"],
            &["issue", "list", "--json", "number,title", "--limit", "30"],
            &["repo", "view", "--json", "viewerPermission"],
            &["repo", "view", "--branch", "feature/a/b", "--json", "name"],
            &["repo", "view", "ghe.example.test/team/project"],
            &["--version"],
        ] {
            assert!(check_account_host(&strings(args), &ops).is_ok(), "{args:?}");
        }
        // Refused before any token is read; without an account, gh makes its own choice.
        let gh = FakeGh::replying(vec![]);
        let error = run_gh_as(&gh, Path::new("gh"), &[], request(&["pr", "view", "--repo", "other.example.test/team/project"], Some(ops.clone()))).unwrap_err();
        assert!(error.contains("only for repositories on ghe.example.test"), "{error}");
        assert_eq!(gh.count(), 0);
        let own = FakeGh::replying(vec![reply("[]", "", 0)]);
        run_gh_as(&own, Path::new("gh"), &[], request(&["pr", "view", "--repo", "other.example.test/team/project"], None)).unwrap();
        assert_eq!(own.count(), 1);
    }

    #[test]
    fn never_falls_back_to_another_account_when_a_token_cannot_be_read() {
        let gone = FakeGh::replying(vec![reply("", "no oauth token found for github.com account fixture-gone", 1)]);
        let error = run_gh_as(&gone, Path::new("gh"), &[], request(&["issue", "list"], account("github.com", "fixture-gone"))).unwrap_err();
        assert!(error.contains("no sign-in for fixture-gone on github.com"), "{error}");
        assert!(!error.contains("oauth"));
        assert_eq!(gone.count(), 1, "no gh command runs after a failed read");

        let old = FakeGh::replying(vec![reply("", "unknown flag: --user\n\nUsage: gh auth token [flags]", 1)]);
        let error = run_gh_as(&old, Path::new("gh"), &[], request(&["issue", "list"], account("github.com", "fixture-work"))).unwrap_err();
        assert!(error.contains("gh 2.40 or later"), "{error}");
        assert_eq!(old.count(), 1);

        for broken in [reply("", "", 0), reply("two\nlines", "", 0), reply("has space", "", 0)] {
            let gh = FakeGh::replying(vec![broken]);
            assert!(run_gh_as(&gh, Path::new("gh"), &[], request(&["issue", "list"], account("github.com", "fixture-work"))).is_err());
            assert_eq!(gh.count(), 1);
        }
        let timed_out = FakeGh::replying(vec![Ok(ShellOutput { stdout: String::new(), stderr: String::new(), exit_code: None, timed_out: true, truncated: false })]);
        assert!(run_gh_as(&timed_out, Path::new("gh"), &[], request(&["issue", "list"], account("github.com", "fixture-work"))).unwrap_err().contains("in time"));
        let unavailable = FakeGh::replying(vec![Err("spawn failed".into())]);
        assert!(run_gh_as(&unavailable, Path::new("gh"), &[], request(&["issue", "list"], account("github.com", "fixture-work"))).is_err());
        assert_eq!(unavailable.count(), 1);
    }

    #[test]
    fn enterprise_server_accounts_use_the_enterprise_variable() {
        let gh = FakeGh::replying(vec![reply(FAKE_TOKEN, "", 0), reply("[]", "", 0)]);
        run_gh_as(&gh, Path::new("gh"), &[], request(&["issue", "list"], account("ghe.example.test", "fixture-ops"))).unwrap();
        let (run, _) = gh.call(1);
        assert_eq!(env_value(&run, "GH_ENTERPRISE_TOKEN"), Some(FAKE_TOKEN));
        assert_eq!(env_value(&run, "GH_TOKEN"), None);
        assert!(run.remove_env.iter().any(|name| name == "GH_TOKEN"));

        let tenant = FakeGh::replying(vec![reply(FAKE_TOKEN, "", 0), reply("[]", "", 0)]);
        run_gh_as(&tenant, Path::new("gh"), &[], request(&["issue", "list"], account("octo.ghe.com", "fixture-ops"))).unwrap();
        assert_eq!(env_value(&tenant.call(1).0, "GH_TOKEN"), Some(FAKE_TOKEN));
    }

    #[test]
    fn without_an_account_gh_makes_its_own_choice() {
        let gh = FakeGh::replying(vec![reply("gh version 2.92.0", "", 0)]);
        let output = run_gh_as(&gh, Path::new("gh"), &strings(ENV), request(&["--version"], None)).unwrap();
        assert_eq!(gh.count(), 1, "no token is read");
        let (run, _) = gh.call(0);
        assert_eq!(env_value(&run, "GH_TOKEN"), None);
        // A token in the environment Glyph started with stays gh's choice, as in a terminal.
        assert!(!run.remove_env.iter().any(|name| name == "GH_TOKEN" || name == "GITHUB_TOKEN"));
        assert!(run.remove_env.iter().any(|name| name == "GH_REPO") && run.remove_env.iter().any(|name| name == "GH_HOST"));
        assert_eq!(output.account, None);
    }

    #[test]
    fn refuses_auth_config_and_anything_that_opens_a_browser_or_prints_a_token() {
        for args in [
            &["auth", "token"][..], &["auth", "status", "--show-token"], &["auth", "switch", "--user", "x"], &["auth", "login"],
            &["config", "get", "oauth_token"], &["config", "get", "-h", "github.com", "oauth_token"], &["extension", "exec", "x"],
            &["api", "user"], &["alias", "set", "x", "y"], &["pr", "checkout", "1"], &["pr", "create"], &["pr", "merge", "1"],
            &["repo", "clone", "team/project"], &["repo", "sync"], &["pr", "view", "--web"], &["pr", "view", "--web=true"],
            &["pr", "view", "-w"], &["issue", "list", "-wL", "5"], &["pr"], &[], &["--version", "--help"], &["status"],
        ] {
            assert!(check_gh_args(&strings(args)).is_err(), "{args:?}");
        }
        assert!(check_gh_args(&strings(&["pr", "view", "x\0y"])).is_err());
        assert!(check_gh_args(&vec!["issue".to_string(); 65]).is_err());
        for args in [
            &["--version"][..],
            &["pr", "view", "--repo", "github.com/team/project", "--json", "number", "--", "-w"],
            &["pr", "checks", "42", "--repo", "github.com/team/project", "--json", "name,state,bucket"],
            &["issue", "list", "--json", "number,title", "--limit", "30"],
            &["pr", "list", "-R", "github.com/team/project"],
        ] {
            assert!(check_gh_args(&strings(args)).is_ok(), "{args:?}");
        }
        // A refused command reads no token and starts nothing.
        let gh = FakeGh::replying(vec![]);
        assert!(run_gh_as(&gh, Path::new("gh"), &[], request(&["auth", "token"], account("github.com", "fixture-work"))).is_err());
        assert_eq!(gh.count(), 0);
    }

    #[test]
    fn refuses_accounts_it_cannot_name_before_reading_any_token() {
        for (host, login) in [
            ("GitHub.com", "fixture"), ("github.com;x", "fixture"), ("-github.com", "fixture"), ("", "fixture"), ("github.com:", "fixture"),
            ("github.com", ""), ("github.com", "-fixture"), ("github.com", "a b"), ("github.com", "x$(y)"), ("github.com", "a/b"),
        ] {
            let gh = FakeGh::replying(vec![]);
            assert!(run_gh_as(&gh, Path::new("gh"), &[], request(&["issue", "list"], account(host, login))).is_err(), "{host} {login}");
            assert_eq!(gh.count(), 0);
        }
        assert!(valid_gh_host("ghe.example.test:8443") && valid_gh_login("fixture_shortcode") && valid_gh_login("Fixture.Ops"));
    }

    #[test]
    fn bounds_the_time_a_gh_command_may_take() {
        for (asked, expected) in [(Some(999), 120), (Some(0), 1), (Some(45), 45), (None, 30)] {
            let gh = FakeGh::replying(vec![reply("[]", "", 0)]);
            let mut asking = request(&["issue", "list"], None);
            asking.timeout_secs = asked;
            run_gh_as(&gh, Path::new("gh"), &[], asking).unwrap();
            assert_eq!(gh.call(0).1, Duration::from_secs(expected));
        }
    }

    #[test]
    fn hides_anything_shaped_like_a_github_token() {
        let text = "a gho_abcdefghijklmnopqrstuvwxyz0123 b github_pat_11ABCDEFGHIJKLMNOPQRSTUV_xyz c ghp_short d é ghs_ABCDEFGHIJKLMNOPQRSTUVWX";
        let scrubbed = scrub_tokens(text, None);
        assert_eq!(scrubbed, "a [token hidden] b [token hidden] c ghp_short d é [token hidden]");
        assert_eq!(scrub_tokens("x fixture-not-a-real-token y", Some(FAKE_TOKEN)), "x [token hidden] y");
    }

    #[test]
    fn hides_the_token_in_an_error_from_the_command_it_was_given_to() {
        let gh = FakeGh::replying(vec![reply(FAKE_TOKEN, "", 0), Err(format!("could not start gh with GH_TOKEN={FAKE_TOKEN}"))]);
        let error = run_gh_as(&gh, Path::new("gh"), &[], request(&["issue", "list"], account("github.com", "fixture-work"))).unwrap_err();
        assert!(!error.contains(FAKE_TOKEN), "{error}");
        assert!(error.contains(TOKEN_HIDDEN), "{error}");
    }

    #[test]
    fn reads_gh_active_account_locally_and_names_an_environment_token() {
        let none = |_: &str| false;
        let gh = FakeGh::replying(vec![reply("fixture-personal\n", "", 0)]);
        let active = active_account(&gh, Some(Path::new("gh")), "github.com", &none, &[]);
        assert_eq!(active, GitHubActiveAccount { host: "github.com".into(), login: Some("fixture-personal".into()), env_token: None });
        let (read, timeout) = gh.call(0);
        assert_eq!(read.args, strings(&["config", "get", "--host", "github.com", "user"]));
        assert_eq!(timeout, Duration::from_secs(5));

        let github_token = |name: &str| name == "GITHUB_TOKEN";
        let gh = FakeGh::replying(vec![reply("fixture-personal", "", 0)]);
        assert_eq!(active_account(&gh, Some(Path::new("gh")), "github.com", &github_token, &[]).env_token, Some("GITHUB_TOKEN"));
        let enterprise = |name: &str| name == "GH_ENTERPRISE_TOKEN" || name == "GH_TOKEN";
        let gh = FakeGh::replying(vec![reply("", "", 1)]);
        let active = active_account(&gh, Some(Path::new("gh")), "ghe.example.test", &enterprise, &[]);
        assert_eq!((active.login, active.env_token), (None, Some("GH_ENTERPRISE_TOKEN")));

        for output in [reply("not a login!", "", 0), reply("", "", 0), Err("spawn failed".to_string())] {
            let gh = FakeGh::replying(vec![output]);
            assert_eq!(active_account(&gh, Some(Path::new("gh")), "github.com", &none, &[]).login, None);
        }
        let missing = FakeGh::replying(vec![]);
        assert_eq!(active_account(&missing, None, "github.com", &none, &[]).login, None);
        assert_eq!(missing.count(), 0);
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
