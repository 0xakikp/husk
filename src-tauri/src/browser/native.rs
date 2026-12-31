//! WKWebView calls wry does not expose: history, stop and navigation state.
//! Local pages load through the checked `glyph-preview` scheme (local.rs),
//! never with WebKit's own file access. Each runs on the main thread inside
//! `Webview::with_webview`, on the preview's own WKWebView only.

use std::ffi::c_void;

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::msg_send;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum History {
    Back,
    Forward,
    Stop,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NavFlags {
    pub can_go_back: bool,
    pub can_go_forward: bool,
    pub loading: bool,
}

/// # Safety
/// `view` must be the WKWebView pointer `PlatformWebview::inner` returned,
/// used on the main thread while that webview is alive.
unsafe fn web_view<'a>(view: *mut c_void) -> Option<&'a AnyObject> {
    (view as *const AnyObject).as_ref()
}

pub fn history(view: *mut c_void, action: History) {
    // SAFETY: called from `with_webview` on the main thread with its pointer.
    unsafe {
        let Some(view) = web_view(view) else { return };
        match action {
            History::Back => {
                let _: Option<Retained<AnyObject>> = msg_send![view, goBack];
            }
            History::Forward => {
                let _: Option<Retained<AnyObject>> = msg_send![view, goForward];
            }
            History::Stop => {
                let _: () = msg_send![view, stopLoading];
            }
        }
    }
}

pub fn flags(view: *mut c_void) -> Option<NavFlags> {
    // SAFETY: as above; these are read-only WKWebView properties.
    unsafe {
        let view = web_view(view)?;
        let can_go_back: bool = msg_send![view, canGoBack];
        let can_go_forward: bool = msg_send![view, canGoForward];
        let loading: bool = msg_send![view, isLoading];
        Some(NavFlags { can_go_back, can_go_forward, loading })
    }
}

/// The page's address, or None before a first load commits. WebKit's `URL`
/// is nil then, and wry's `url()` unwraps it, which aborts Glyph: a preview
/// whose first load was refused or is still pending must never be asked
/// through wry.
pub fn url(view: *mut c_void) -> Option<String> {
    // SAFETY: as above; `URL`, `absoluteString` and `UTF8String` are
    // read-only, and each nil is checked before it is used.
    unsafe {
        let view = web_view(view)?;
        let url: Option<Retained<AnyObject>> = msg_send![view, URL];
        let url = url?;
        let text: Option<Retained<AnyObject>> = msg_send![&*url, absoluteString];
        let text = text?;
        let bytes: *const std::ffi::c_char = msg_send![&*text, UTF8String];
        if bytes.is_null() {
            return None;
        }
        Some(std::ffi::CStr::from_ptr(bytes).to_string_lossy().into_owned())
    }
}
