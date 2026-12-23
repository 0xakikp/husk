//! Glyph development profile.
//!
//! `scripts/glyph-dev.sh` launches a debug build with `GLYPH_DEV_PROFILE=1`
//! and an isolated `HOME`, so `~/.husk`, Tauri's app data/config directories
//! and window state all resolve inside the profile. The one store HOME cannot
//! redirect is the macOS Keychain / Windows Credential Manager: those are keyed
//! by service name per user. While the profile is active, secrets therefore use
//! a prefixed service so a dev session can neither read nor overwrite the
//! installed app's credentials.
//!
//! Release builds ignore the variable entirely; production service names and
//! storage contracts are unchanged.

pub const ENV: &str = "GLYPH_DEV_PROFILE";
pub const SERVICE_PREFIX: &str = "glyph-dev.";

/// True only for a debug build started by the Glyph dev launcher.
pub fn active() -> bool {
    cfg!(debug_assertions) && std::env::var(ENV).as_deref() == Ok("1")
}

/// The credential service to use for a frontend-supplied service name.
pub fn credential_service(service: &str, dev_profile: bool) -> String {
    if dev_profile {
        format!("{SERVICE_PREFIX}{service}")
    } else {
        service.to_string()
    }
}

pub const SANDBOX_SERVICE_PREFIX: &str = "glyph-dev-sandbox.";

/// The credential service for the running process. The sandbox gets its own
/// namespace so it never sees credentials saved in the personal dev profile.
pub fn current_credential_service(service: &str) -> String {
    if sandbox() {
        format!("{SANDBOX_SERVICE_PREFIX}{service}")
    } else {
        credential_service(service, active())
    }
}

pub const SANDBOX_ENV: &str = "GLYPH_DEV_SANDBOX";
pub const SANDBOX_CLIPBOARD_ENV: &str = "GLYPH_DEV_SANDBOX_CLIPBOARD";

/// Sandbox evidence profile: synthetic home, no personal integrations, and a
/// profile-local clipboard instead of the system pasteboard.
pub fn sandbox() -> bool {
    active() && std::env::var(SANDBOX_ENV).as_deref() == Ok("1")
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DevProfileInfo {
    pub active: bool,
    pub sandbox: bool,
}

#[tauri::command]
pub fn dev_profile_info() -> DevProfileInfo {
    DevProfileInfo { active: active(), sandbox: sandbox() }
}

static SANDBOX_CLIPBOARD: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

fn sandbox_clipboard_seed() -> String {
    std::env::var(SANDBOX_CLIPBOARD_ENV).unwrap_or_else(|_| "glyph sandbox clipboard".to_string())
}

/// Read the sandbox clipboard. Refused outside the sandbox, so production
/// never has a second clipboard.
#[tauri::command]
pub fn dev_sandbox_clipboard_read() -> Result<String, String> {
    if !sandbox() {
        return Err("sandbox clipboard is unavailable".into());
    }
    let mut slot = SANDBOX_CLIPBOARD.lock().map_err(|e| e.to_string())?;
    Ok(slot.get_or_insert_with(sandbox_clipboard_seed).clone())
}

#[tauri::command]
pub fn dev_sandbox_clipboard_write(text: String) -> Result<(), String> {
    if !sandbox() {
        return Err("sandbox clipboard is unavailable".into());
    }
    *SANDBOX_CLIPBOARD.lock().map_err(|e| e.to_string())? = Some(text);
    Ok(())
}

pub const SANDBOX_KEYSTORE_ENV: &str = "GLYPH_DEV_SANDBOX_KEYSTORE";

/// The sandbox's isolated HOME has no login keychain, so every keychain call
/// fails there (and the clipboard vault correctly reports unavailable). For
/// verifying encrypted storage natively, `GLYPH_DEV_SANDBOX_KEYSTORE=1` gives
/// the sandbox a stand-in key directory in the profile root: outside HOME and
/// outside the app data directory, so keys still never sit beside records.
/// Sandbox debug builds only; production always uses the OS credential store.
pub fn sandbox_keystore_dir() -> Option<std::path::PathBuf> {
    if !sandbox() || std::env::var(SANDBOX_KEYSTORE_ENV).as_deref() != Ok("1") {
        return None;
    }
    let profile = std::env::var("GLYPH_DEV_PROFILE_DIR").ok()?;
    Some(std::path::PathBuf::from(profile).join("sandbox-keystore"))
}

/// WebKit stops rendering a page whose window is fully covered. The sandbox
/// is driven without activation (targeted input, window-id captures), so it
/// opts out through WKWebView's `_setWindowOcclusionDetectionEnabled:`.
/// Only ever called for the sandbox; a WebKit without the selector is left
/// unchanged.
#[cfg(target_os = "macos")]
pub fn keep_rendering_when_occluded(window: &tauri::WebviewWindow) {
    use std::ffi::{c_char, c_void};
    if !sandbox() {
        return;
    }
    #[link(name = "objc")]
    extern "C" {
        fn sel_registerName(name: *const c_char) -> *const c_void;
        fn objc_msgSend();
    }
    let _ = window.with_webview(|webview| unsafe {
        let view = webview.inner();
        if view.is_null() {
            return;
        }
        let responds: unsafe extern "C" fn(*mut c_void, *const c_void, *const c_void) -> bool =
            std::mem::transmute(objc_msgSend as *const ());
        let set: unsafe extern "C" fn(*mut c_void, *const c_void, bool) =
            std::mem::transmute(objc_msgSend as *const ());
        let selector = sel_registerName(c"_setWindowOcclusionDetectionEnabled:".as_ptr());
        if responds(view, sel_registerName(c"respondsToSelector:".as_ptr()), selector) {
            set(view, selector, false);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn production_service_names_are_unchanged() {
        assert_eq!(credential_service("husk", false), "husk");
        assert_eq!(credential_service("husk.ai.anthropic", false), "husk.ai.anthropic");
    }

    #[test]
    fn sandbox_clipboard_is_refused_without_the_sandbox() {
        // Tests never run with GLYPH_DEV_SANDBOX set.
        assert!(!sandbox());
        assert!(dev_sandbox_clipboard_read().is_err());
        assert!(dev_sandbox_clipboard_write("x".into()).is_err());
        assert!(!dev_profile_info().sandbox);
        // Outside any dev profile the production service name is unchanged.
        assert_eq!(current_credential_service("husk"), credential_service("husk", active()));
        assert!(!SANDBOX_SERVICE_PREFIX.starts_with(SERVICE_PREFIX));
    }

    #[test]
    fn dev_profile_credentials_use_a_separate_service() {
        assert_eq!(credential_service("husk", true), "glyph-dev.husk");
        assert_ne!(credential_service("husk", true), credential_service("husk", false));
    }
}
