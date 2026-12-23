//! Quit protection for every macOS termination path.
//!
//! The menu's Quit item is already custom (see `request_quit`). The Dock's
//! Quit, logout, restart, shutdown and a `quit` Apple Event instead send
//! `-[NSApplication terminate:]`, which asks the app delegate
//! `applicationShouldTerminate:`. tao's delegate does not implement it, so
//! those paths used to terminate immediately. Glyph adds the method to tao's
//! delegate class at launch (no fork, no swizzling of an existing method):
//!
//! - work already confirmed (`app_quit`) or no main window: terminate now;
//! - otherwise answer "later", show the main window and ask it, through the
//!   same `glyph://quit-requested` flow as Cmd+Q. The window replies through
//!   `app_quit` (terminate) or `app_quit_cancel` (keep running). An idle Glyph
//!   answers at once, so logout is never held up by an idle app.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use tauri::{AppHandle, Emitter, Manager};

static APP: OnceLock<AppHandle> = OnceLock::new();
/// A `terminate:` answered with "later" that still needs a reply.
static PENDING: AtomicBool = AtomicBool::new(false);
/// The person (or an idle check) approved quitting.
static APPROVED: AtomicBool = AtomicBool::new(false);

/// NSApplicationTerminateReply values.
#[cfg(target_os = "macos")]
const TERMINATE_NOW: usize = 1;
#[cfg(target_os = "macos")]
const TERMINATE_LATER: usize = 2;

/// What `applicationShouldTerminate:` decides, apart from AppKit.
#[derive(Debug, PartialEq, Eq)]
pub enum Decision { Now, AskWindow }

pub fn decide(approved: bool, has_main_window: bool) -> Decision {
    if approved || !has_main_window { Decision::Now } else { Decision::AskWindow }
}

#[cfg(target_os = "macos")]
extern "C" fn application_should_terminate(
    _this: &objc2::runtime::AnyObject,
    _sel: objc2::runtime::Sel,
    _sender: *mut objc2::runtime::AnyObject,
) -> usize {
    let Some(app) = APP.get() else { return TERMINATE_NOW };
    let main = app.get_webview_window("main");
    match decide(APPROVED.load(Ordering::SeqCst), main.is_some()) {
        Decision::Now => TERMINATE_NOW,
        Decision::AskWindow => {
            if PENDING.swap(true, Ordering::SeqCst) {
                return TERMINATE_LATER; // already asking; AppKit keeps waiting
            }
            if let Some(window) = main {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            if app.emit_to("main", "glyph://quit-requested", serde_json::json!({ "source": "system" })).is_err() {
                PENDING.store(false, Ordering::SeqCst);
                return TERMINATE_NOW;
            }
            TERMINATE_LATER
        }
    }
}

/// Add `applicationShouldTerminate:` to tao's delegate class. Leaves an
/// existing implementation alone (a future tao may provide one).
pub fn install(app: &AppHandle) {
    let _ = APP.set(app.clone());
    #[cfg(target_os = "macos")]
    unsafe {
        use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
        use objc2::{msg_send, sel};
        let Some(ns_app_class) = AnyClass::get(c"NSApplication") else { return };
        let ns_app: *mut AnyObject = msg_send![ns_app_class, sharedApplication];
        if ns_app.is_null() { return; }
        let delegate: *mut AnyObject = msg_send![ns_app, delegate];
        if delegate.is_null() { eprintln!("[quit] no app delegate; system quit is unprotected"); return; }
        let class = objc2::ffi::object_getClass(delegate as *const _);
        if class.is_null() { return; }
        let selector: Sel = sel!(applicationShouldTerminate:);
        let imp: Imp = std::mem::transmute::<
            extern "C" fn(&AnyObject, Sel, *mut AnyObject) -> usize,
            Imp,
        >(application_should_terminate);
        // Q = NSUInteger return, @ = self, : = _cmd, @ = sender.
        let added = objc2::ffi::class_addMethod(class as *mut AnyClass, selector, imp, c"Q@:@".as_ptr());
        if !added.as_bool() { eprintln!("[quit] delegate already answers applicationShouldTerminate:; left unchanged"); }
    }
}

#[cfg(target_os = "macos")]
fn reply(app: &AppHandle, allow: bool) {
    let _ = app.run_on_main_thread(move || unsafe {
        use objc2::runtime::{AnyClass, AnyObject, Bool};
        use objc2::msg_send;
        let Some(ns_app_class) = AnyClass::get(c"NSApplication") else { return };
        let ns_app: *mut AnyObject = msg_send![ns_app_class, sharedApplication];
        if !ns_app.is_null() {
            let () = msg_send![ns_app, replyToApplicationShouldTerminate: Bool::new(allow)];
        }
    });
}

/// The window approved quitting. Answers a pending system request, or exits.
pub fn approve_and_exit(app: &AppHandle) {
    APPROVED.store(true, Ordering::SeqCst);
    #[cfg(target_os = "macos")]
    if PENDING.swap(false, Ordering::SeqCst) {
        reply(app, true);
        return;
    }
    app.exit(0);
}

/// The window kept working (or could not save). Cancels a pending system
/// request so logout or restart is stopped with macOS's own notice.
pub fn cancel(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    if PENDING.swap(false, Ordering::SeqCst) {
        reply(app, false);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminates_at_once_when_approved_or_windowless_and_asks_otherwise() {
        assert_eq!(decide(true, true), Decision::Now);
        assert_eq!(decide(false, false), Decision::Now);
        assert_eq!(decide(true, false), Decision::Now);
        assert_eq!(decide(false, true), Decision::AskWindow);
    }
}
