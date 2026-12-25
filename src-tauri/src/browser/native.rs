//! WKWebView calls wry does not expose: history, stop, navigation state and
//! scoped local file loading. Each runs on the main thread inside
//! `Webview::with_webview`, on the preview's own WKWebView only.

use std::ffi::c_void;
use std::path::Path;

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use objc2_foundation::NSString;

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

/// Load `file` with read access limited to `root`, the folder the person
/// chose. Returns false if either path could not become a file URL.
pub fn load_file(view: *mut c_void, file: &Path, root: &Path) -> bool {
    let (Some(file), Some(root)) = (file.to_str(), root.to_str()) else { return false };
    // SAFETY: as above; NSURL and NSString are created and released here.
    unsafe {
        let Some(view) = web_view(view) else { return false };
        let file = NSString::from_str(file);
        let root = NSString::from_str(root);
        let file_url: Option<Retained<AnyObject>> =
            msg_send![class!(NSURL), fileURLWithPath: &*file, isDirectory: false];
        let root_url: Option<Retained<AnyObject>> =
            msg_send![class!(NSURL), fileURLWithPath: &*root, isDirectory: true];
        let (Some(file_url), Some(root_url)) = (file_url, root_url) else { return false };
        let _: Option<Retained<AnyObject>> =
            msg_send![view, loadFileURL: &*file_url, allowingReadAccessToURL: &*root_url];
        true
    }
}
