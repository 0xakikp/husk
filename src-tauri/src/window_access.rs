//! What each window may call, read from the access control list that
//! tauri-build generates from `build.rs` and `capabilities/`, and resolved the
//! way the IPC layer resolves every request.

use std::collections::BTreeMap;

use tauri::ipc::{Origin, RuntimeAuthority};
use tauri::utils::acl::{capability::Capability, manifest::Manifest, resolved::Resolved};
use tauri::utils::platform::Target;

fn acl() -> BTreeMap<String, Manifest> {
    serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/acl-manifests.json"))).unwrap()
}

fn authority() -> RuntimeAuthority {
    let acl = acl();
    let capabilities: BTreeMap<String, Capability> =
        serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/capabilities.json"))).unwrap();
    let resolved = Resolved::resolve(&acl, capabilities, Target::current()).unwrap();
    RuntimeAuthority::new(acl, resolved)
}

fn commands() -> Vec<&'static str> {
    include_str!("lib.rs")
        .split("generate_handler![")
        .nth(1)
        .and_then(|rest| rest.split(']').next())
        .unwrap()
        .split(',')
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
        .map(|entry| entry.rsplit("::").next().unwrap())
        .collect()
}

fn allowed(authority: &RuntimeAuthority, command: &str, window: &str, webview: &str, origin: &Origin) -> bool {
    authority.resolve_access(command, window, webview, origin).is_some()
}

#[test]
fn every_app_command_is_checked_against_the_grants() {
    // The IPC layer checks a local window's app commands against capabilities
    // only when the app has its own manifest (tauri's webview/mod.rs). Without
    // one, every local window could call every command, whatever the grants
    // say, and resolve_access below would not show it.
    let acl = acl();
    assert!(tauri::utils::acl::has_app_manifest(&acl));
    let app = &acl[tauri::utils::acl::APP_ACL_KEY];
    for command in commands() {
        let permission = format!("allow-{}", command.replace('_', "-"));
        assert!(app.permissions.contains_key(&permission), "{permission}");
    }
}

#[test]
fn the_main_window_reaches_every_command() {
    let authority = authority();
    let commands = commands();
    assert!(commands.len() > 100);
    for command in commands {
        assert!(allowed(&authority, command, "main", "main", &Origin::Local), "{command}");
    }
}

#[test]
fn the_detached_chat_window_reaches_no_secret_file_process_terminal_or_mcp_command() {
    let authority = authority();
    let chat = |command: &str| allowed(&authority, command, "ask-husk", "ask-husk", &Origin::Local);
    let reachable: Vec<_> = commands().into_iter().filter(|command| chat(command)).collect();
    assert_eq!(reachable, ["dev_profile_info", "dev_sandbox_clipboard_write"]);
    for command in ["secrets_get_all", "clipboard_vault_read", "mcp_spawn", "pty_spawn", "shell_run_command", "read_file", "write_file", "diagnostics_set_reporting_enabled"] {
        assert!(!chat(command), "{command}");
    }
    // Its plugins are only those it uses: it can copy, never read the clipboard.
    assert!(chat("plugin:clipboard-manager|write_text"));
    assert!(!chat("plugin:clipboard-manager|read_text"));
}

#[test]
fn settings_reaches_what_it_uses_and_nothing_it_does_not() {
    let authority = authority();
    let settings = |command: &str| allowed(&authority, command, "settings", "settings", &Origin::Local);
    for command in ["config_save", "secrets_get", "secrets_set", "diagnostics_set_reporting_enabled"] {
        assert!(settings(command), "{command}");
    }
    for command in ["mcp_spawn", "sftp_connect", "browser_create", "port_forward_start", "kubernetes_run_command", "connection_gh_pr_act", "connection_gh_pr_create", "connection_gh_pr_threads", "lsp_trust_exclude"] {
        assert!(!settings(command), "{command}");
    }
}

#[test]
fn web_content_and_unknown_windows_reach_no_app_command() {
    let authority = authority();
    let remote = Origin::Remote { url: "https://example.invalid/page".parse().unwrap() };
    for command in commands() {
        // The built-in browser's pages, inside the main window.
        assert!(!allowed(&authority, command, "main", "husk-browser-1-1", &remote), "{command}");
        // Even if one navigated to an app URL, the main grant names only the main webview.
        assert!(!allowed(&authority, command, "main", "husk-browser-1-1", &Origin::Local), "{command}");
        assert!(!allowed(&authority, command, "main", "main", &remote), "{command}");
        assert!(!allowed(&authority, command, "unknown", "unknown", &Origin::Local), "{command}");
    }
}

/// Plugin commands the main webview is granted (default.json, restart.json).
const PLUGIN_COMMANDS: [&str; 10] = [
    "plugin:event|listen",
    "plugin:window|close",
    "plugin:webview|create_webview_window",
    "plugin:clipboard-manager|read_text",
    "plugin:clipboard-manager|write_text",
    "plugin:opener|open_url",
    "plugin:dialog|open",
    "plugin:http|fetch",
    "plugin:updater|check",
    "plugin:process|restart",
];

#[test]
fn the_browsers_child_webviews_inherit_no_plugin_from_the_main_window() {
    let authority = authority();
    let remote = Origin::Remote { url: "https://example.invalid/page".parse().unwrap() };
    for command in PLUGIN_COMMANDS {
        assert!(allowed(&authority, command, "main", "main", &Origin::Local), "{command}");
        // A page in the built-in browser that reached the app's own origin
        // would still be a child webview: grants name webviews, not windows.
        assert!(!allowed(&authority, command, "main", "husk-browser-1-1", &Origin::Local), "{command}");
        assert!(!allowed(&authority, command, "main", "husk-browser-1-1", &remote), "{command}");
        assert!(!allowed(&authority, command, "unknown", "unknown", &Origin::Local), "{command}");
    }
}
