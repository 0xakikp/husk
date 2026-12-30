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
