//! Every IPC channel message goes straight to the webview that opened the
//! channel.
//!
//! Tauri 2.11 parks a message of 8 KB or more (1 KB raw) in one queue shared
//! by all webviews, under a sequential id, and gives it to whichever webview
//! asks for that id through `plugin:__TAURI_CHANNEL__|fetch`, a command the
//! access control never checks. A previewed page has Tauri's IPC bridge like
//! every webview, so it could take the language-server messages meant for the
//! main window, which would then wait for them in vain. Delivering every
//! message into its own webview, as Tauri already does for small ones, keeps
//! that queue empty.

use tauri::ipc::{CallbackFn, InvokeResponseBody};
use tauri::{Runtime, Webview};

/// The script that hands one message to the channel's callback, in the form
/// Tauri uses for small messages.
pub(crate) fn delivery_script(callback: CallbackFn, index: usize, body: &InvokeResponseBody) -> String {
    let message = match body {
        InvokeResponseBody::Json(json) => json.clone(),
        InvokeResponseBody::Raw(bytes) => {
            let bytes = serde_json::to_string(bytes).unwrap_or_else(|_| "[]".into());
            format!("new Uint8Array({bytes}).buffer")
        }
    };
    format!("window.__TAURI_INTERNALS__.runCallback({}, {{ message: {message}, index: {index} }})", callback.0)
}

/// The app's channel interceptor. It always reports the message handled, so
/// Tauri never queues one; if the webview is gone, the message goes nowhere.
pub(crate) fn deliver<R: Runtime>(webview: &Webview<R>, callback: CallbackFn, index: usize, body: &InvokeResponseBody) -> bool {
    let _ = webview.eval(delivery_script(callback, index, body));
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_goes_to_its_callback_with_its_index() {
        let script = delivery_script(CallbackFn(42), 3, &InvokeResponseBody::Json("{\"kind\":\"message\"}".into()));
        assert_eq!(script, "window.__TAURI_INTERNALS__.runCallback(42, { message: {\"kind\":\"message\"}, index: 3 })");
    }

    #[test]
    fn large_messages_are_delivered_the_same_way() {
        let large = format!("\"{}\"", "x".repeat(64 * 1024));
        let script = delivery_script(CallbackFn(7), 0, &InvokeResponseBody::Json(large.clone()));
        assert!(script.contains(&large));
        assert!(!script.contains("__TAURI_CHANNEL__"));
    }

    #[test]
    fn raw_bytes_become_an_array_buffer() {
        let script = delivery_script(CallbackFn(9), 1, &InvokeResponseBody::Raw(vec![0, 255, 16]));
        assert_eq!(script, "window.__TAURI_INTERNALS__.runCallback(9, { message: new Uint8Array([0,255,16]).buffer, index: 1 })");
    }

    #[test]
    fn the_app_registers_the_interceptor() {
        let lib = include_str!("lib.rs");
        assert!(lib.contains(".channel_interceptor(channel_delivery::deliver)"), "without it, large channel messages go to Tauri's shared queue, which any webview can read");
    }
}
