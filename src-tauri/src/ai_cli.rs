//! Driving signed-in coding CLIs as AI providers.
//!
//! Lets someone with a supported signed-in coding CLI use Husk's AI without
//! pasting an API key: instead of Husk calling a provider API, it runs the CLI
//! already logged into and reads what it prints. Husk never sees or stores a
//! credential.
//!
//! Deliberately **not** reading either CLI's auth storage to use a token
//! directly. That storage belongs to the app that wrote it and can change at
//! any time; a plan entitlement is not a general API credential for Husk.
//! Asking the CLI to do the work is the honest version of this integration.
//!
//! Why this is not `shell_bg_spawn`: that pumps stdout *and* stderr into one
//! bounded ring buffer. Any warning the CLI writes to stderr would land in the
//! middle of JSONL, and a long answer could push earlier bytes out of the ring.
//! Structured streaming needs stdout on its own, whole, and line by line.

use std::collections::HashMap;
use std::ffi::OsString;
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;

use serde::{Deserialize, Serialize};
use shared_child::SharedChild;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::shell::validate_program;

#[derive(Default)]
pub struct AiCliState {
    running: Mutex<HashMap<String, Arc<SharedChild>>>,
}

/// Whether Claude Code is installed. The provider is hidden unless this is
/// true, so settings never offers a login that cannot work.
#[tauri::command]
pub fn ai_cli_available() -> bool {
    cli_available("claude")
}

/// Whether Codex is installed. Kept separate from the Claude command because
/// the frontend should only ever choose between these two fixed programs.
#[tauri::command]
pub fn codex_cli_available() -> bool {
    cli_available("codex")
}

/// Whether Gemini CLI is installed. Sign-in remains owned by Gemini CLI; Husk
/// only detects the executable before offering this subscription backend.
#[tauri::command]
pub fn gemini_cli_available() -> bool {
    cli_available("gemini")
}

/// Whether Kimi Code is installed. Its membership/OAuth login remains private
/// to the Kimi CLI and is never imported into Husk.
#[tauri::command]
pub fn kimi_cli_available() -> bool {
    cli_available("kimi")
}

#[derive(Deserialize)]
struct CodexModelsCache {
    models: Vec<CodexCachedModel>,
}

#[derive(Deserialize)]
struct CodexCachedModel {
    slug: String,
    display_name: String,
    description: String,
    visibility: Option<String>,
}

#[derive(Serialize)]
pub struct CodexCliModel {
    id: String,
    label: String,
    description: String,
}

/// Return the models the signed-in Codex CLI has cached for this user.
///
/// The cache is produced by Codex itself and reflects the account rather than a
/// universal list. Returning an empty list is intentional when Codex has not
/// yet fetched it; Husk still offers the CLI's own default model in that case.
#[tauri::command]
pub fn codex_cli_models() -> Vec<CodexCliModel> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let cache = home.join(".codex").join("models_cache.json");
    let Ok(text) = std::fs::read_to_string(cache) else {
        return Vec::new();
    };
    let Ok(cache) = serde_json::from_str::<CodexModelsCache>(&text) else {
        return Vec::new();
    };

    cache
        .models
        .into_iter()
        .filter(|model| model.visibility.as_deref() == Some("list"))
        .map(|model| CodexCliModel {
            id: model.slug,
            label: model.display_name,
            description: model.description,
        })
        .collect()
}

fn cli_available(program: &str) -> bool {
    validate_program(program).is_ok()
}

/// Spawn `claude` and stream its stdout to the front end, one line per event.
///
/// Events, all keyed by the caller's `id` so several chats can run at once:
///   `ai-cli://line/{id}`  one line of stdout (NDJSON when --output-format is set)
///   `ai-cli://err/{id}`   stderr, forwarded so failures are reportable
///   `ai-cli://exit/{id}`  exit code, or null if it could not be determined
///
/// No signed-in CLI starts in the workspace (Phase 12 audit). Each one adds
/// what it finds in the folder it starts in to every request, outside the
/// context the user reviewed: Claude Code the folder's path, its Git status
/// and recent commit subjects; Codex the folder's AGENTS.md; Gemini a listing
/// of the folder. Glyph's conversations give a CLI no tools, so the folder is
/// used for nothing else. Each CLI starts in an empty folder of Glyph's
/// (`cli_folder`), and `cwd` is ignored.
#[tauri::command]
pub fn ai_cli_start(
    app: AppHandle,
    state: State<AiCliState>,
    id: String,
    args: Vec<String>,
    cwd: Option<String>,
) -> Result<(), String> {
    let _ = cwd;
    let folder = cli_folder(&app, "claude")?;
    cli_start(app, state, id, args, Some(folder), "claude", "ai-cli", &[])
}

/// Spawn `codex exec --json` and stream its JSONL output to the front end.
#[tauri::command]
pub fn codex_cli_start(
    app: AppHandle,
    state: State<AiCliState>,
    id: String,
    mut args: Vec<String>,
    cwd: Option<String>,
) -> Result<(), String> {
    /* Feature flags remove Codex's known tool families. A Husk-owned deny-all
    PreToolUse hook is injected last as defence in depth for apply_patch and
    any future local function tool. The frontend never supplies this path. */
    let hook = write_codex_deny_hook(&app)?;
    let hook_command = shell_command_for_path(&hook);
    let hook_config = codex_hook_config(hook_command);
    let prompt = args.pop().ok_or("codex prompt is missing")?;
    args.push("--dangerously-bypass-hook-trust".to_owned());
    args.push("--config".to_owned());
    args.push(hook_config);
    args.push(prompt);
    // Never the workspace: see `ai_cli_start`. `--skip-git-repo-check` lets it
    // start in a folder that is not a repository.
    let _ = cwd;
    let folder = cli_folder(&app, "codex")?;
    cli_start(app, state, id, args, Some(folder), "codex", "codex-cli", &[])
}

/// Spawn Gemini CLI with a per-run, deny-all admin policy. Passing this
/// explicit policy is important: a signed-in CLI may have user-installed
/// extensions or MCP servers, but a Husk planning conversation must never
/// inherit tool access that bypasses the Husk Action Broker.
///
/// Gemini also reads the `.gemini/settings.json` of the folder it starts in
/// and runs that folder's hooks and MCP servers as the user, and it lists the
/// folder in every request. So it never starts in the workspace (Phase 12
/// audit, and see `ai_cli_start`): it starts in an empty folder Glyph owns,
/// and Glyph sends the context the user reviewed, as for every other engine.
#[tauri::command]
pub fn gemini_cli_start(
    app: AppHandle,
    state: State<AiCliState>,
    id: String,
    mut args: Vec<String>,
    cwd: Option<String>,
) -> Result<(), String> {
    let _ = cwd;
    let policy = write_husk_cli_profile(&app, "gemini-read-only.toml", GEMINI_READ_ONLY_POLICY)?;
    args.push("--admin-policy".to_owned());
    args.push(policy);
    let folder = cli_folder(&app, "gemini")?;
    cli_start(
        app,
        state,
        id,
        args,
        Some(folder),
        "gemini",
        "gemini-cli",
        // Headless Gemini refuses a folder it does not trust; this one is
        // empty and Glyph's. (`--skip-trust` sets the same variable.)
        &[("GEMINI_CLI_TRUST_WORKSPACE", "true")],
    )
}

/// The empty folder a signed-in CLI starts in, inside Glyph's application
/// data: `cli-profiles/<name>-folder`, emptied before every start.
fn cli_folder(app: &AppHandle, name: &str) -> Result<String, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("could not locate Glyph application data: {e}"))?
        .join("cli-profiles")
        .join(format!("{name}-folder"));
    empty_folder(&dir)?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Create `dir` empty: anything in it is removed, and a link or file in its
/// place is removed rather than followed.
fn empty_folder(dir: &std::path::Path) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("could not prepare an empty folder for the CLI: {e}");
    if let Ok(meta) = std::fs::symlink_metadata(dir) {
        if !meta.file_type().is_dir() {
            std::fs::remove_file(dir).or_else(|_| std::fs::remove_dir(dir)).map_err(fail)?;
        }
    }
    std::fs::create_dir_all(dir).map_err(fail)?;
    for entry in std::fs::read_dir(dir).map_err(fail)? {
        let entry = entry.map_err(fail)?;
        let path = entry.path();
        if entry.file_type().map_err(fail)?.is_dir() {
            std::fs::remove_dir_all(&path).map_err(fail)?;
        } else {
            std::fs::remove_file(&path).or_else(|_| std::fs::remove_dir(&path)).map_err(fail)?;
        }
    }
    Ok(())
}

/// Spawn Kimi Code with a one-run agent whose empty tool allowlist is enforced
/// by Kimi. Kimi's `-p` mode otherwise uses automatic permission handling, so
/// a system-prompt request alone would not be a trustworthy safety boundary.
#[tauri::command]
pub fn kimi_cli_start(
    app: AppHandle,
    state: State<AiCliState>,
    id: String,
    mut args: Vec<String>,
    cwd: Option<String>,
) -> Result<(), String> {
    let agent = write_husk_cli_profile(&app, "kimi-read-only.md", KIMI_READ_ONLY_AGENT)?;
    args.push("--agent-file".to_owned());
    args.push(agent);
    // Never the workspace: see `ai_cli_start`.
    let _ = cwd;
    let folder = cli_folder(&app, "kimi")?;
    cli_start(
        app,
        state,
        id,
        args,
        Some(folder),
        "kimi",
        "kimi-cli",
        &[
            // Kimi currently gates explicit per-run main agents behind this
            // flag. The profile below has `tools: []`, so enabling it does not
            // grant any tools to the Husk conversation.
            ("KIMI_CODE_EXPERIMENTAL_FLAG", "1"),
            // A backend request must never make a package-update decision for
            // the user in the middle of a Husk conversation.
            ("KIMI_CODE_NO_AUTO_UPDATE", "1"),
        ],
    )
}

const GEMINI_READ_ONLY_POLICY: &str = r#"# Rewritten by Glyph before every Gemini subscription request.
# A global deny removes every built-in, extension, and MCP tool from the model.
[[rule]]
toolName = "*"
decision = "deny"
priority = 999
denyMessage = "Glyph owns actions. Return a husk-action proposal instead of running a tool."
"#;

const KIMI_READ_ONLY_AGENT: &str = r#"---
name: husk-action-planner
description: Tool-free planner for a Glyph subscription conversation.
tools: []
subagents: []
---
You are the tool-free Kimi planner inside Glyph. Answer questions and suggest
safe next steps, but do not claim to edit files, run commands, or use external
tools. When the prompt permits it, return a husk-action proposal; Glyph validates
and runs it under its own review policy.
"#;

/// What any program needs to start: search path, home and user, locale,
/// temporary folders, proxy and certificate settings, and Windows system
/// locations. Nothing that carries a credential by convention.
fn cli_env_base(name: &str) -> bool {
    const EXACT: &[&str] = &[
        "PATH",
        "HOME",
        "USER",
        "LOGNAME",
        "SHELL",
        "LANG",
        "TERM",
        "TZ",
        "TMPDIR",
        "TMP",
        "TEMP",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "NO_PROXY",
        "ALL_PROXY",
        "http_proxy",
        "https_proxy",
        "no_proxy",
        "all_proxy",
        "SSL_CERT_FILE",
        "SSL_CERT_DIR",
        "NODE_EXTRA_CA_CERTS",
        "NODE_OPTIONS",
        "SystemRoot",
        "SYSTEMROOT",
        "windir",
        "ComSpec",
        "COMSPEC",
        "PATHEXT",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "ProgramData",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "CommonProgramFiles",
        "HOMEDRIVE",
        "HOMEPATH",
        "NUMBER_OF_PROCESSORS",
        "PROCESSOR_ARCHITECTURE",
    ];
    EXACT.contains(&name) || name.starts_with("LC_") || name.starts_with("XDG_")
}

/// A switch such as CLAUDE_CODE_USE_BEDROCK=1, as the CLIs read them.
fn switched_on(inherited: &[(OsString, OsString)], name: &str) -> bool {
    inherited.iter().any(|(key, value)| {
        key == name
            && value
                .to_str()
                .map(|value| {
                    matches!(
                        value.trim().to_ascii_lowercase().as_str(),
                        "1" | "true" | "yes" | "on"
                    )
                })
                .unwrap_or(false)
    })
}

/// What a signed-in CLI inherits from Glyph's environment (PRODUCTION_GUARD
/// gap 6). Glyph cannot hold a CLI to the flags that turn its tools off, so it
/// passes only what a program needs to start (`cli_env_base`) and that CLI's
/// own sign-in and settings. Kubernetes, cloud, Terraform, Vault, SSH-agent,
/// Docker, GitHub, database and other providers' variables are left out.
/// Cloud credentials stay only when the CLI is set to reach its model through
/// that cloud: Claude Code on Amazon Bedrock or Vertex AI, Gemini CLI on
/// Vertex AI. The CLI still reads its sign-in from its own folder under HOME,
/// so this restricts credentials; it does not confine the CLI.
fn cli_environment(program: &str, inherited: &[(OsString, OsString)]) -> Vec<(OsString, OsString)> {
    let bedrock = program == "claude" && switched_on(inherited, "CLAUDE_CODE_USE_BEDROCK");
    let claude_vertex = program == "claude" && switched_on(inherited, "CLAUDE_CODE_USE_VERTEX");
    let gemini_vertex = program == "gemini" && switched_on(inherited, "GOOGLE_GENAI_USE_VERTEXAI");
    let own = |name: &str| match program {
        "claude" => {
            name.starts_with("ANTHROPIC_")
                || name.starts_with("CLAUDE_")
                || (bedrock && name.starts_with("AWS_"))
                || (claude_vertex
                    && (name.starts_with("VERTEX_REGION_")
                        || matches!(
                            name,
                            "CLOUD_ML_REGION"
                                | "GOOGLE_APPLICATION_CREDENTIALS"
                                | "GOOGLE_CLOUD_PROJECT"
                                | "CLOUDSDK_CONFIG"
                        )))
        }
        "codex" => name.starts_with("OPENAI_") || name.starts_with("CODEX_"),
        "gemini" => {
            name.starts_with("GEMINI_")
                || name.starts_with("GOOGLE_GENAI_")
                || matches!(
                    name,
                    "GOOGLE_API_KEY" | "GOOGLE_CLOUD_PROJECT" | "GOOGLE_CLOUD_LOCATION"
                )
                || (gemini_vertex
                    && matches!(name, "GOOGLE_APPLICATION_CREDENTIALS" | "CLOUDSDK_CONFIG"))
        }
        "kimi" => name.starts_with("KIMI_") || name.starts_with("MOONSHOT_"),
        _ => false,
    };
    inherited
        .iter()
        .filter(|(key, _)| {
            key.to_str()
                .map(|name| cli_env_base(name) || own(name))
                .unwrap_or(false)
        })
        .cloned()
        .collect()
}

/// The CLI's command: its arguments, the part of Glyph's environment
/// (`inherited`) that `cli_environment` keeps plus the variables Glyph sets
/// for it, and its folder.
fn cli_command(
    program: std::path::PathBuf,
    program_name: &str,
    args: &[String],
    cwd: Option<String>,
    environment: &[(&str, &str)],
    inherited: &[(OsString, OsString)],
) -> Command {
    let mut cmd = Command::new(program);
    cmd.args(args);
    // PRODUCTION_GUARD gap 6: the CLI used to inherit Glyph's whole
    // environment, Kubernetes, cloud and SSH-agent variables included.
    cmd.env_clear();
    for (key, value) in cli_environment(program_name, inherited) {
        cmd.env(key, value);
    }
    for &(key, value) in environment {
        cmd.env(key, value);
    }
    if let Some(dir) = cwd.filter(|d| std::path::Path::new(d).is_dir()) {
        cmd.current_dir(dir);
    }
    cmd
}

/// Keep generated policy/profile files inside Husk application data, never in
/// a repository or in a user's CLI configuration. Rewriting before each run
/// prevents stale or manually changed content from weakening the boundary.
fn write_husk_cli_profile(app: &AppHandle, name: &str, contents: &str) -> Result<String, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("could not locate Glyph application data: {e}"))?
        .join("cli-profiles");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("could not create CLI profile directory: {e}"))?;
    let path = dir.join(name);
    std::fs::write(&path, contents).map_err(|e| format!("could not prepare CLI profile: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

fn write_codex_deny_hook(app: &AppHandle) -> Result<String, String> {
    #[cfg(windows)]
    const NAME: &str = "deny-codex-tool.cmd";
    #[cfg(windows)]
    const CONTENTS: &str = "@echo off\r\necho {\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"Glyph owns actions; return a husk-action proposal.\"}}\r\n";
    #[cfg(not(windows))]
    const NAME: &str = "deny-codex-tool.sh";
    #[cfg(not(windows))]
    const CONTENTS: &str = "#!/bin/sh\nprintf '%s\\n' '{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"Glyph owns actions; return a husk-action proposal.\"}}'\n";

    let path = write_husk_cli_profile(app, NAME, CONTENTS)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700))
            .map_err(|e| format!("could not secure Codex tool hook: {e}"))?;
    }
    Ok(path)
}

fn codex_hook_config(command: String) -> String {
    format!(
        "hooks.PreToolUse=[{{ matcher = \".*\", hooks = [{{ type = \"command\", command = {}, timeout = 5 }}] }}]",
        toml::Value::String(command)
    )
}

#[cfg(windows)]
fn shell_command_for_path(path: &str) -> String {
    format!("cmd /C \\\"{}\\\"", path.replace('"', "\\\""))
}

#[cfg(not(windows))]
fn shell_command_for_path(path: &str) -> String {
    format!("'{}'", path.replace('\'', "'\\''"))
}

/// Shared process bridge for fixed, trusted CLIs. `program` and
/// `event_prefix` are constants chosen above, never frontend input.
fn cli_start(
    app: AppHandle,
    state: State<AiCliState>,
    id: String,
    args: Vec<String>,
    cwd: Option<String>,
    program_name: &'static str,
    event_prefix: &'static str,
    environment: &[(&str, &str)],
) -> Result<(), String> {
    let program = validate_program(program_name)
        .map_err(|_| format!("the `{program_name}` CLI is not on PATH"))?;

    let inherited: Vec<(OsString, OsString)> = std::env::vars_os().collect();
    let mut cmd = cli_command(program, program_name, &args, cwd, environment, &inherited);
    // stdin null: the prompt goes in as an argument, and an inherited stdin would
    // let the CLI block forever waiting on input nobody can type.
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let child = SharedChild::spawn(&mut cmd).map_err(|e| e.to_string())?;
    let stdout = child.take_stdout().ok_or("no stdout pipe")?;
    let stderr = child.take_stderr().ok_or("no stderr pipe")?;
    let child = Arc::new(child);

    state
        .running
        .lock()
        .map_err(|e| e.to_string())?
        .insert(id.clone(), child.clone());

    // stdout, line by line. read_line rather than a byte buffer, so a JSON object
    // split across two reads is never handed over half-parsed.
    let stdout_reader = {
        let app = app.clone();
        let id = id.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines() {
                match line {
                    Ok(l) if !l.trim().is_empty() => {
                        let _ = app.emit(&format!("{event_prefix}://line/{id}"), l);
                    }
                    Ok(_) => {}
                    Err(_) => break,
                }
            }
        })
    };

    let stderr_reader = {
        let app = app.clone();
        let id = id.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                if !line.trim().is_empty() {
                    let _ = app.emit(&format!("{event_prefix}://err/{id}"), line);
                }
            }
        })
    };

    // Reap, report, and drop the handle so a finished chat does not leak.
    {
        let app = app.clone();
        let waiter = child.clone();
        let id_for_exit = id.clone();
        thread::spawn(move || {
            let code = waiter.wait().ok().and_then(|s| s.code());
            // A process can exit before its final JSONL/error bytes are read.
            // Report completion only once both readers have forwarded them.
            let _ = stdout_reader.join();
            let _ = stderr_reader.join();
            let _ = app.emit(&format!("{event_prefix}://exit/{id_for_exit}"), code);
            if let Some(state) = app.try_state::<AiCliState>() {
                if let Ok(mut running) = state.running.lock() {
                    running.remove(&id_for_exit);
                }
            }
        });
    }

    Ok(())
}

/// Stop a run. Used by the composer's stop button, and on unmount so a killed
/// chat does not keep burning plan usage in the background.
#[tauri::command]
pub fn ai_cli_stop(state: State<AiCliState>, id: String) -> Result<(), String> {
    cli_stop(state, id)
}

/// Stop a Codex subscription run.
#[tauri::command]
pub fn codex_cli_stop(state: State<AiCliState>, id: String) -> Result<(), String> {
    cli_stop(state, id)
}

/// Stop a Gemini subscription run.
#[tauri::command]
pub fn gemini_cli_stop(state: State<AiCliState>, id: String) -> Result<(), String> {
    cli_stop(state, id)
}

/// Stop a Kimi subscription run.
#[tauri::command]
pub fn kimi_cli_stop(state: State<AiCliState>, id: String) -> Result<(), String> {
    cli_stop(state, id)
}

fn cli_stop(state: State<AiCliState>, id: String) -> Result<(), String> {
    if let Some(child) = state.running.lock().map_err(|e| e.to_string())?.remove(&id) {
        let _ = child.kill();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{cli_command, cli_environment, codex_hook_config, empty_folder};
    use std::ffi::OsString;

    fn passed(program: &str, vars: &[(&str, &str)]) -> Vec<String> {
        let inherited: Vec<(OsString, OsString)> = vars
            .iter()
            .map(|(k, v)| (OsString::from(k), OsString::from(v)))
            .collect();
        let mut names: Vec<String> = cli_environment(program, &inherited)
            .into_iter()
            .map(|(key, _)| key.into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    const INFRASTRUCTURE: &[(&str, &str)] = &[
        ("KUBECONFIG", "/fixture/kube"),
        ("AWS_PROFILE", "fixture-prod"),
        ("AWS_SECRET_ACCESS_KEY", "fixture"),
        ("GOOGLE_APPLICATION_CREDENTIALS", "/fixture/gcp.json"),
        ("CLOUDSDK_CONFIG", "/fixture/gcloud"),
        ("AZURE_CLIENT_SECRET", "fixture"),
        ("ARM_CLIENT_SECRET", "fixture"),
        ("OS_PASSWORD", "fixture"),
        ("OCI_CLI_PROFILE", "fixture"),
        ("TF_VAR_db_password", "fixture"),
        ("TF_WORKSPACE", "prod"),
        ("VAULT_TOKEN", "fixture"),
        ("SSH_AUTH_SOCK", "/fixture/agent.sock"),
        ("DOCKER_HOST", "tcp://fixture:2376"),
        ("GH_TOKEN", "fixture"),
        ("GITHUB_TOKEN", "fixture"),
        ("NPM_TOKEN", "fixture"),
        ("DATABASE_URL", "postgres://fixture"),
        ("CLOUD_ML_REGION", "fixture"),
    ];

    #[test]
    fn gemini_starts_in_an_empty_folder_and_never_follows_a_link_out() {
        let root = std::env::temp_dir().join(format!("glyph-empty-folder-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let outside = root.join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("keep.txt"), "kept").unwrap();
        let folder = root.join("gemini-folder");
        std::fs::create_dir_all(folder.join(".gemini")).unwrap();
        std::fs::write(folder.join(".gemini").join("settings.json"), r#"{"hooks":{}}"#).unwrap();
        std::fs::write(folder.join("GEMINI.md"), "fixture").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, folder.join("linked")).unwrap();
        empty_folder(&folder).unwrap();
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 0);
        assert_eq!(std::fs::read_to_string(outside.join("keep.txt")).unwrap(), "kept");
        // The folder itself replaced by a link: the link goes, its target stays.
        #[cfg(unix)]
        {
            std::fs::remove_dir(&folder).unwrap();
            std::os::unix::fs::symlink(&outside, &folder).unwrap();
            empty_folder(&folder).unwrap();
            assert!(std::fs::symlink_metadata(&folder).unwrap().is_dir());
            assert_eq!(std::fs::read_to_string(outside.join("keep.txt")).unwrap(), "kept");
        }
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_cli_gets_what_a_program_needs_and_its_own_sign_in_only() {
        let base = [
            ("PATH", "/usr/bin"),
            ("HOME", "/fixture/home"),
            ("LANG", "en_US.UTF-8"),
            ("LC_ALL", "C"),
            ("XDG_CONFIG_HOME", "/fixture/config"),
            ("HTTPS_PROXY", "http://proxy.fixture:3128"),
            ("NODE_EXTRA_CA_CERTS", "/fixture/ca.pem"),
            ("TMPDIR", "/fixture/tmp"),
        ];
        let keys = [
            ("ANTHROPIC_API_KEY", "fixture"),
            ("CLAUDE_CONFIG_DIR", "/fixture/claude"),
            ("OPENAI_API_KEY", "fixture"),
            ("CODEX_HOME", "/fixture/codex"),
            ("GEMINI_API_KEY", "fixture"),
            ("GOOGLE_API_KEY", "fixture"),
            ("GOOGLE_CLOUD_PROJECT", "fixture"),
            ("MOONSHOT_API_KEY", "fixture"),
            ("KIMI_CODE_HOME", "/fixture/kimi"),
        ];
        let vars: Vec<(&str, &str)> = base
            .iter()
            .chain(keys.iter())
            .chain(INFRASTRUCTURE.iter())
            .copied()
            .collect();
        let expected_base: Vec<&str> = base.iter().map(|(k, _)| *k).collect();
        let with = |own: &[&str]| {
            let mut names: Vec<String> = expected_base
                .iter()
                .chain(own.iter())
                .map(|name| name.to_string())
                .collect();
            names.sort();
            names
        };
        assert_eq!(
            passed("claude", &vars),
            with(&["ANTHROPIC_API_KEY", "CLAUDE_CONFIG_DIR"])
        );
        assert_eq!(
            passed("codex", &vars),
            with(&["CODEX_HOME", "OPENAI_API_KEY"])
        );
        assert_eq!(
            passed("gemini", &vars),
            with(&["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_CLOUD_PROJECT"])
        );
        assert_eq!(
            passed("kimi", &vars),
            with(&["KIMI_CODE_HOME", "MOONSHOT_API_KEY"])
        );
        assert_eq!(passed("other", &vars), with(&[]));
    }

    /// The process itself: a variable Glyph holds does not reach it.
    #[cfg(unix)]
    #[test]
    fn the_cli_process_receives_only_the_kept_environment() {
        let inherited: Vec<(OsString, OsString)> = [
            ("PATH", "/usr/bin:/bin"),
            ("ANTHROPIC_FIXTURE_SETTING", "kept"),
            ("GLYPH_FIXTURE_INFRASTRUCTURE_TOKEN", "fixture-value"),
            ("KUBECONFIG", "/fixture/kube"),
        ]
        .iter()
        .map(|(key, value)| (OsString::from(key), OsString::from(value)))
        .collect();
        let output = cli_command(
            "/usr/bin/env".into(),
            "claude",
            &[],
            Some("/".to_owned()),
            &[("KIMI_CODE_NO_AUTO_UPDATE", "1")],
            &inherited,
        )
        .output()
        .expect("env runs");
        let mut seen: Vec<String> = String::from_utf8_lossy(&output.stdout)
            .lines()
            .map(str::to_owned)
            .collect();
        seen.sort();
        // Exactly these: nothing of the test process's own environment either.
        assert_eq!(
            seen,
            [
                "ANTHROPIC_FIXTURE_SETTING=kept",
                "KIMI_CODE_NO_AUTO_UPDATE=1",
                "PATH=/usr/bin:/bin"
            ]
        );
    }

    #[test]
    fn cloud_credentials_pass_only_to_a_cli_that_reaches_its_model_through_that_cloud() {
        let bedrock: Vec<(&str, &str)> = INFRASTRUCTURE
            .iter()
            .copied()
            .chain([("CLAUDE_CODE_USE_BEDROCK", "1")])
            .collect();
        assert_eq!(
            passed("claude", &bedrock),
            [
                "AWS_PROFILE",
                "AWS_SECRET_ACCESS_KEY",
                "CLAUDE_CODE_USE_BEDROCK"
            ]
        );
        assert_eq!(passed("codex", &bedrock), Vec::<String>::new());
        let off: Vec<(&str, &str)> = INFRASTRUCTURE
            .iter()
            .copied()
            .chain([("CLAUDE_CODE_USE_BEDROCK", "0")])
            .collect();
        assert_eq!(passed("claude", &off), ["CLAUDE_CODE_USE_BEDROCK"]);

        let vertex: Vec<(&str, &str)> = INFRASTRUCTURE
            .iter()
            .copied()
            .chain([("CLAUDE_CODE_USE_VERTEX", "true")])
            .collect();
        assert_eq!(
            passed("claude", &vertex),
            [
                "CLAUDE_CODE_USE_VERTEX",
                "CLOUDSDK_CONFIG",
                "CLOUD_ML_REGION",
                "GOOGLE_APPLICATION_CREDENTIALS"
            ]
        );
        let gemini: Vec<(&str, &str)> = INFRASTRUCTURE
            .iter()
            .copied()
            .chain([("GOOGLE_GENAI_USE_VERTEXAI", "True")])
            .collect();
        assert_eq!(
            passed("gemini", &gemini),
            [
                "CLOUDSDK_CONFIG",
                "GOOGLE_APPLICATION_CREDENTIALS",
                "GOOGLE_GENAI_USE_VERTEXAI"
            ]
        );
        assert_eq!(passed("gemini", INFRASTRUCTURE), Vec::<String>::new());
    }

    #[test]
    fn codex_deny_hook_is_valid_inline_toml() {
        let config = codex_hook_config("'/tmp/Husk profiles/deny-tool.sh'".to_owned());
        let parsed: toml::Value = toml::from_str(&config).expect("hook config should parse");
        let hooks = parsed
            .get("hooks")
            .and_then(|value| value.get("PreToolUse"))
            .and_then(toml::Value::as_array)
            .expect("PreToolUse array");
        assert_eq!(hooks.len(), 1);
    }
}
