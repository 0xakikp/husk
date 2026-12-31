mod ai_cli;
mod clipboard_guard;
mod clipboard_vault;
mod connections;
mod browser;
mod channel_delivery;
mod config;
mod dev_profile;
mod diagnostics;
mod fs;
mod workspace_search;
mod git_checkpoint;
mod git_patch;
mod guard_paths;
mod jobs;
mod kubeconfig;
mod mcp;
mod port_forward;
mod ports;
mod pty;
mod remote;
mod secrets;
mod sftp;
mod shell;
mod shell_history;
mod shell_init;
mod tailscale;
mod terminal_context;
mod timeline;
mod lsp;
mod quit_hook;
mod vitals;
#[cfg(test)]
mod window_access;

use jobs::JobsState;
use mcp::McpState;
use port_forward::PortForwardManager;
use pty::PtyState;
use secrets::SecretsState;
use sftp::SftpManager;
use tailscale::TailscaleState;
use tauri::Manager;

/**
 * The macOS menu, deliberately without Undo/Redo.
 *
 * With no menu set, Tauri installs its default, whose Edit submenu owns Cmd+Z and
 * Shift+Cmd+Z as key equivalents. On macOS a menu key equivalent is consumed
 * before the webview sees any keydown, so the editor never received the keystroke
 * — and the native `undo:` the menu sends instead cannot drive Monaco's model, so
 * undo did nothing at all. Leaving those two items out frees the keys for whoever
 * owns the text: Monaco in the editor, WebKit in plain inputs.
 *
 * Cut/copy/paste/select-all stay: those key equivalents do the right thing in a
 * webview, and dropping them would cost the clipboard for no gain.
 */
#[cfg(target_os = "macos")]
fn install_macos_menu(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{AboutMetadata, MenuBuilder, MenuItemBuilder, SubmenuBuilder};

    /* Quit asks the main window first (quit protection: running commands,
    agents, jobs). The predefined Quit item terminates without that. */
    let quit = MenuItemBuilder::with_id(QUIT_MENU_ID, "Quit Glyph")
        .accelerator("CmdOrCtrl+Q")
        .build(app)?;

    let app_menu = SubmenuBuilder::new(app, "Glyph")
        .about(Some(AboutMetadata::default()))
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .item(&quit)
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .fullscreen()
        .separator()
        .close_window()
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&app_menu, &edit_menu, &window_menu])
        .build()?;
    app.set_menu(menu)?;
    Ok(())
}

const QUIT_MENU_ID: &str = "glyph-quit";

/// Quit requested from the menu: the main window runs quit protection and
/// saves, then calls `app_quit`. Without a main window there is nothing to
/// protect, so exit directly.
fn request_quit(app: &tauri::AppHandle) {
    use tauri::Emitter;
    if app.get_webview_window("main").is_some() && app.emit_to("main", "glyph://quit-requested", ()).is_ok() {
        return;
    }
    app.exit(0);
}

/// Called by the main window after the person confirmed and work was saved.
#[tauri::command]
fn app_quit(app: tauri::AppHandle, window: tauri::Window) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window can quit Glyph.".into());
    }
    lsp::shutdown_all(&app);
    quit_hook::approve_and_exit(&app);
    Ok(())
}

/// The main window kept working after a system quit request (Dock, logout).
#[tauri::command]
fn app_quit_cancel(app: tauri::AppHandle, window: tauri::Window) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window can answer a quit request.".into());
    }
    quit_hook::cancel(&app);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _diagnostics = diagnostics::init();
    tauri::Builder::default()
        // Large channel messages go to their own webview, never to Tauri's
        // shared queue, which a previewed page could read (channel_delivery).
        .channel_interceptor(channel_delivery::deliver)
        // Local previews read their folder through this scheme only, file by
        // file, after the folder checks (browser/local.rs).
        .register_asynchronous_uri_scheme_protocol(browser::LOCAL_SCHEME, browser::serve_local)
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                // Language servers belong to the main window; end their groups.
                lsp::shutdown_all(window.app_handle());
                if let Some(chat) = window.get_webview_window("ask-husk") {
                    let _ = chat.close();
                }
            }
            if let tauri::WindowEvent::Focused(true) = event {
                let _ = window.show();
            }
        })
        .on_menu_event(|app, event| {
            if event.id().as_ref() == QUIT_MENU_ID {
                request_quit(app);
            }
        })
        // Without its link script: a plugin's script runs in every webview,
        // previews included, where it cancelled target=_blank clicks and
        // then failed its call (PHASE10D_BROWSER §2). Glyph opens its own
        // external links with openUrl.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::default().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir().ok();
            if let Some(directory) = &app_data_dir {
                diagnostics::set_storage_directory(directory.clone());
            }
            app.manage(SftpManager::with_app_data_dir(app_data_dir));
            app.manage(lsp::LspState::default());
            // Dock Quit, logout, restart and Apple Events reach quit protection too.
            quit_hook::install(app.handle());

            /* Non-fatal on purpose. Built with `?` inside setup, a menu that
            failed to construct would return Err from setup and stop the app
            launching altogether — bricking the whole app over a menu bar. The
            worst case now is falling back to Tauri's default menu, which means
            Cmd+Z is claimed again: a keyboard annoyance, not a dead launch. */
            #[cfg(target_os = "macos")]
            if let Err(e) = install_macos_menu(app.handle()) {
                eprintln!("husk: could not install the app menu ({e}); using the default");
            }

            // Glyph Dev sandbox (debug builds only): keep painting while the
            // operator's own windows cover it, so evidence never needs focus.
            #[cfg(target_os = "macos")]
            if dev_profile::sandbox() {
                if let Some(window) = app.get_webview_window("main") {
                    dev_profile::keep_rendering_when_occluded(&window);
                }
            }

            Ok(())
        })
        .manage(PtyState::default())
        .manage(ai_cli::AiCliState::default())
        .manage(McpState::default())
        .manage(SecretsState::default())
        .manage(JobsState::default())
        .manage(PortForwardManager::new())
        .manage(TailscaleState::default())
        .manage(timeline::TimelineState::default())
        .invoke_handler(tauri::generate_handler![
            clipboard_guard::clipboard_signal,
            clipboard_vault::clipboard_vault_status,
            clipboard_vault::clipboard_vault_read,
            clipboard_vault::clipboard_vault_write,
            clipboard_vault::clipboard_vault_clear,
            connections::connection_cli_info,
            connections::connection_github_accounts,
            connections::connection_github_active_account,
            connections::connection_gh_run,
            connections::connection_gh_pr_act,
            connections::connection_gh_pr_create,
            connections::connection_gh_pr_threads,
            diagnostics::diagnostics_set_reporting_enabled,
            diagnostics::diagnostics_snapshot,
            ai_cli::ai_cli_available,
            ai_cli::ai_cli_start,
            ai_cli::ai_cli_stop,
            ai_cli::codex_cli_available,
            ai_cli::codex_cli_models,
            ai_cli::codex_cli_start,
            ai_cli::codex_cli_stop,
            ai_cli::gemini_cli_available,
            ai_cli::gemini_cli_start,
            ai_cli::gemini_cli_stop,
            ai_cli::kimi_cli_available,
            ai_cli::kimi_cli_start,
            ai_cli::kimi_cli_stop,
            pty::pty_spawn,
            pty::pty_attach,
            pty::pty_ack_output,
            pty::pty_status,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            terminal_context::terminal_resolve_contexts,
            guard_paths::guard_canonical_paths,
            fs::read_dir,
            fs::file_properties,
            fs::read_file,
            fs::read_file_base64,
            fs::write_file,
            fs::read_dir_scoped,
            fs::read_file_scoped,
            fs::write_file_scoped,
            fs::apply_changeset_scoped,
            fs::write_new_file_scoped,
            fs::delete_file_scoped,
            fs::create_dir_scoped,
            fs::write_binary_file,
            fs::home_dir,
            fs::create_file,
            fs::create_dir,
            fs::copy_path,
            fs::rename_path,
            fs::delete_path,
            fs::trash_path,
            workspace_search::workspace_search,
            workspace_search::workspace_search_cancel,
            config::config_load,
            config::config_save,
            config::config_patch,
            config::agents_load,
            config::agent_write,
            config::agent_delete,
            browser::browser_create,
            browser::browser_navigate,
            browser::browser_go,
            browser::browser_set_bounds,
            browser::browser_set_visible,
            browser::browser_close,
            browser::browser_close_all,
            browser::browser_local_check,
            browser::browser_state,
            browser::browser_console,
            browser::browser_set_zoom,
            browser::browser_detach,
            browser::browser_restore,
            browser::browser_focus_window,
            browser::browser_resize_window,
            remote::ssh_read_dir,
            remote::ssh_file_properties,
            remote::ssh_read_dir_scoped,
            remote::ssh_read_file,
            remote::ssh_read_file_scoped,
            remote::ssh_write_file,
            remote::ssh_write_file_scoped,
            remote::ssh_create_file,
            remote::ssh_create_file_scoped,
            remote::ssh_delete_file_scoped,
            remote::ssh_create_dir,
            remote::ssh_copy_path,
            remote::ssh_rename_path,
            remote::ssh_delete_path,
            remote::ssh_home_dir,
            remote::ssh_pwd,
            sftp::sftp_preview_target,
            sftp::sftp_connect,
            sftp::sftp_disconnect,
            sftp::sftp_transfer_cancel,
            sftp::sftp_list_dir,
            sftp::sftp_download,
            sftp::sftp_download_dir,
            sftp::sftp_upload,
            sftp::sftp_upload_dir,
            sftp::sftp_copy,
            sftp::sftp_delete_recursive,
            sftp::sftp_mkdir,
            sftp::sftp_rename,
            sftp::sftp_delete,
            sftp::sftp_rmdir,
            sftp::sftp_stat,
            mcp::mcp_spawn,
            mcp::mcp_send,
            mcp::mcp_recv,
            mcp::mcp_kill,
            shell::shell_run_command,
            git_patch::git_stage_diff_hunk,
            git_checkpoint::git_checkpoint_create,
            git_checkpoint::git_checkpoint_list,
            git_checkpoint::git_checkpoint_changes,
            git_checkpoint::git_checkpoint_restore,
            git_checkpoint::git_checkpoint_delete,
            kubeconfig::kubernetes_resolve_config,
            kubeconfig::kubernetes_run_command,
            shell::detect_binaries,
            ports::ports_list,
            ports::ports_stop,
            secrets::secrets_get,
            secrets::secrets_set,
            secrets::secrets_delete,
            secrets::secrets_get_all,
            dev_profile::dev_profile_info,
            dev_profile::dev_sandbox_clipboard_read,
            dev_profile::dev_sandbox_clipboard_write,
            jobs::shell_bg_spawn,
            jobs::shell_bg_logs,
            jobs::shell_bg_kill,
            jobs::shell_bg_remove,
            jobs::shell_bg_list,
            shell_history::pty_shell_history,
            timeline::timeline_record,
            timeline::timeline_query,
            timeline::timeline_clear,
            timeline::timeline_workspaces,
            timeline::workflow_state_load,
            timeline::workflow_state_save,
            vitals::system_vitals,
            port_forward::port_forward_start,
            port_forward::port_forward_stop,
            port_forward::port_forward_list,
            tailscale::tailscale_list_devices,
            tailscale::tailscale_test_connection,
            tailscale::tailscale_set_prefs,
            tailscale::tailscale_get_prefs,
            tailscale::tailscale_generate_ssh_command,
            app_quit,
            app_quit_cancel,
            lsp::lsp_trust_list,
            lsp::lsp_trust_status,
            lsp::lsp_set_trust,
            lsp::lsp_trust_exclude,
            lsp::lsp_revoke_command,
            lsp::lsp_resolve,
            lsp::lsp_version,
            lsp::lsp_start,
            lsp::lsp_send,
            lsp::lsp_stop,
            lsp::lsp_reset,
            lsp::lsp_sessions
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
