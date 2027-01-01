//! Glyph's developer browser: each preview is a native child webview
//! (WKWebView on macOS) parked over a placeholder the main window lays out.
//!
//! A preview shows untrusted pages, so:
//! - Only webviews this module created can be driven. Every command takes a
//!   label, and only `husk-browser-<preview>-<attempt>` labels this module
//!   registered are accepted: never `main`, `settings`, `ask-husk` or any
//!   other webview, so no command can navigate, script or close Glyph itself.
//! - Every navigation, popup and address is checked (`policy`): http and
//!   https only, never Glyph's own interface, IPC, asset or development
//!   server origins; local previews stay inside the chosen folder (`local`).
//! - Popups never open a window and downloads never write a file; both
//!   become a notice in the main window, which only acts on a click.
//! - Previews get no app or plugin permission: capabilities name webviews,
//!   never windows, and none names a preview or a detached preview window
//!   (tests below and in `window_access`).
//! - Console output is pulled by Glyph, never pushed by the page (`console`).
//!
//! The child webview floats above all React UI in its window, so the main
//! window hides it whenever anything else covers its rectangle.

mod console;
mod local;
#[cfg(target_os = "macos")]
mod native;
mod policy;

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, Url, Webview, WebviewUrl,
    WindowEvent,
};

use policy::{Mode, Refusal};

const NOT_A_PREVIEW: &str = "That is not a preview.";
const NOT_OPEN: &str = "That preview is not open.";
const MAIN_ONLY: &str = "Only Glyph’s main window can control previews.";

/// Notices a page can cause (popups, downloads, refused navigations) are
/// limited per preview, so a page looping on `window.open` cannot flood the
/// main window.
const NOTICES_PER_SECOND: u32 = 8;

struct View {
    mode: Mode,
    /// The detached window this preview is in, if any.
    window: Option<String>,
    notices: (Instant, u32),
}

#[derive(Default)]
struct Registry {
    views: HashMap<String, View>,
    main_hooked: bool,
}

static REGISTRY: LazyLock<Mutex<Registry>> = LazyLock::new(|| Mutex::new(Registry::default()));

/// Never held across a Tauri call: handlers on the main thread lock it too.
fn registry() -> MutexGuard<'static, Registry> {
    REGISTRY.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn main_only(caller: &Webview) -> Result<(), String> {
    if caller.label() == "main" {
        Ok(())
    } else {
        Err(MAIN_ONLY.into())
    }
}

/// Is this a preview label this module created and still tracks?
fn tracked(label: &str) -> Result<(), String> {
    if policy::parse_label(label).is_none() {
        return Err(NOT_A_PREVIEW.into());
    }
    if !registry().views.contains_key(label) {
        return Err(NOT_OPEN.into());
    }
    Ok(())
}

/// A preview this module created and still tracks.
fn preview(app: &AppHandle, label: &str) -> Result<Webview, String> {
    tracked(label)?;
    app.get_webview(label).ok_or_else(|| NOT_OPEN.to_string())
}

fn mode_of(label: &str) -> Option<Mode> {
    registry().views.get(label).map(|view| view.mode.clone())
}

fn window_of(label: &str) -> Option<String> {
    registry().views.get(label).and_then(|view| view.window.clone())
}

fn dev_url(app: &AppHandle) -> Option<Url> {
    app.config().build.dev_url.clone()
}

fn home() -> Option<std::path::PathBuf> {
    dirs::home_dir()
}

/// What a page was refused, for the main window's notice.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum Blocked {
    /// Asked for a new window: offered, never opened.
    Popup,
    /// Started a download: cancelled before any file was written.
    Download,
    Scheme,
    Glyph,
    LeavesLocal,
    NeedsLocal,
    OutsideFolder,
    HiddenFile,
}

impl From<Refusal> for Blocked {
    fn from(refusal: Refusal) -> Self {
        match refusal {
            Refusal::Scheme => Blocked::Scheme,
            Refusal::Glyph => Blocked::Glyph,
            Refusal::LeavesLocal => Blocked::LeavesLocal,
            Refusal::NeedsLocal => Blocked::NeedsLocal,
            Refusal::OutsideFolder => Blocked::OutsideFolder,
            Refusal::HiddenFile => Blocked::HiddenFile,
        }
    }
}

fn notice_allowed(label: &str) -> bool {
    let mut registry = registry();
    let Some(view) = registry.views.get_mut(label) else { return false };
    let now = Instant::now();
    if now.duration_since(view.notices.0) >= Duration::from_secs(1) {
        view.notices = (now, 0);
    }
    view.notices.1 += 1;
    view.notices.1 <= NOTICES_PER_SECOND
}

fn notify_blocked(app: &AppHandle, label: &str, reason: Blocked, url: &Url, name: Option<String>) {
    if !notice_allowed(label) {
        return;
    }
    // Only an address the person could act on is passed on: never data: or
    // javascript: text, which can be long and is the page's own content.
    let shown = match url.scheme() {
        "http" | "https" | "file" => policy::display_url(url),
        other => format!("{other}:"),
    };
    let _ = app.emit_to(
        "main",
        "browser://blocked",
        serde_json::json!({ "label": label, "reason": reason, "url": shown, "name": name }),
    );
}

/// The rule for one navigation in one preview. A preview this module no
/// longer tracks loads nothing at all.
fn decide(label: &str, url: &Url, dev: Option<&Url>) -> Result<(), Option<Refusal>> {
    let mode = mode_of(label).ok_or(None)?;
    policy::check_navigation(url, &mode, dev).map_err(Some)
}

/// Every navigation in every frame passes through here.
fn allow_navigation(app: &AppHandle, label: &str, url: &Url) -> bool {
    match decide(label, url, dev_url(app).as_ref()) {
        Ok(()) => true,
        Err(Some(refusal)) => {
            notify_blocked(app, label, refusal.into(), url, None);
            false
        }
        Err(None) => false,
    }
}

/// `window.open` and `target=_blank`: never a new window. An address the
/// preview could show is offered to the person; anything else is refused.
fn offer_popup(app: &AppHandle, label: &str, url: &Url) {
    let url = &shown(label, url);
    let Some(mode) = mode_of(label) else { return };
    let check = policy::check_navigation(url, &mode, dev_url(app).as_ref());
    let reason = match (check, url.scheme()) {
        (Ok(()), "http" | "https" | "file") => Blocked::Popup,
        // A web page from a local preview: offered too, as a new web preview.
        (Err(Refusal::LeavesLocal), _) => Blocked::Popup,
        (Ok(()), _) => return, // about:blank popups have nothing to offer
        (Err(refusal), _) => refusal.into(),
    };
    notify_blocked(app, label, reason, url, None);
}

fn build(app: &AppHandle, label: &str, initial: WebviewUrl) -> tauri::WebviewBuilder<tauri::Wry> {
    let (nav_app, nav_label) = (app.clone(), label.to_string());
    let (popup_app, popup_label) = (app.clone(), label.to_string());
    let (load_app, load_label) = (app.clone(), label.to_string());
    let (title_app, title_label) = (app.clone(), label.to_string());
    let (download_app, download_label) = (app.clone(), label.to_string());
    let download_seen = Mutex::new(None::<String>);
    let builder = tauri::WebviewBuilder::new(label, initial)
        .on_navigation(move |url| allow_navigation(&nav_app, &nav_label, url))
        .on_new_window(move |url, _| {
            offer_popup(&popup_app, &popup_label, &url);
            NewWindowResponse::Deny
        })
        .on_page_load(move |_, payload| {
            let phase = match payload.event() {
                PageLoadEvent::Started => "started",
                PageLoadEvent::Finished => "finished",
            };
            let url = policy::display_url(&shown(&load_label, payload.url()));
            let _ = load_app.emit_to(
                "main",
                "browser://load",
                serde_json::json!({ "label": load_label, "url": url, "phase": phase }),
            );
        })
        .on_document_title_changed(move |_, title| {
            let _ = title_app.emit_to(
                "main",
                "browser://title",
                serde_json::json!({ "label": title_label, "title": policy::clean_title(&title) }),
            );
        })
        .on_download(move |_, event| {
            match event {
                DownloadEvent::Requested { url, destination } => {
                    *download_seen.lock().unwrap_or_else(|e| e.into_inner()) = Some(url.to_string());
                    let name = policy::download_name(destination);
                    notify_blocked(&download_app, &download_label, Blocked::Download, &url, Some(name));
                }
                // WebKit cannot download from the local scheme: the download
                // fails before Glyph is asked about it. Say so all the same.
                DownloadEvent::Finished { url, success: false, .. } if local::is_scheme(&url) => {
                    let seen = download_seen.lock().unwrap_or_else(|e| e.into_inner()).take();
                    if seen.as_deref() != Some(url.as_str()) {
                        let name = local::download_name(&url);
                        notify_blocked(&download_app, &download_label, Blocked::Download, &url, Some(name));
                    }
                }
                _ => {}
            }
            // Never start a download: no file is written anywhere.
            false
        })
        .initialization_script(console::CAPTURE_SCRIPT)
        // Files dropped on a page reach the page, as in any browser, instead
        // of becoming Glyph drag-and-drop events.
        .disable_drag_drop_handler()
        // Opening a preview leaves keyboard focus where it was.
        .focused(false)
        // Each preview has its own website data store, kept in memory only:
        // one project's cookies, storage and service workers never reach
        // another project's page on the same port, survive a relaunch, or
        // share Glyph's own store (macOS before 14). Logins last as long as
        // the preview.
        .incognito(true);
    // A force-click link preview would load a page outside these checks.
    #[cfg(target_os = "macos")]
    let builder = builder.allow_link_preview(false);
    builder
}

enum Target {
    Web(policy::Address),
    Local(local::LocalTarget),
}

fn resolve(app: &AppHandle, input: &str) -> Result<Target, String> {
    let trimmed = input.trim();
    if trimmed.get(..7).is_some_and(|scheme| scheme.eq_ignore_ascii_case("file://")) {
        let url: Url = trimmed.parse().map_err(|_| "That file address is not valid.".to_string())?;
        let path = url.to_file_path().map_err(|_| "That file address is not valid.".to_string())?;
        return local::target_for(&path, home().as_deref()).map(Target::Local);
    }
    policy::normalize_address(trimmed, dev_url(app).as_ref()).map(Target::Web)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalInfo {
    name: String,
    folder: String,
}

/// What opened: the address as shown, and for a local preview its folder.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    url: String,
    local: Option<LocalInfo>,
    removed_credentials: bool,
}

fn opened(target: &Target) -> Result<Opened, String> {
    Ok(match target {
        Target::Web(address) => Opened {
            url: policy::display_url(&address.url),
            local: None,
            removed_credentials: address.removed_credentials,
        },
        Target::Local(target) => Opened {
            url: target.url()?.to_string(),
            local: Some(LocalInfo {
                name: target.file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                folder: local::display_folder(&target.root, home().as_deref()),
            }),
            removed_credentials: false,
        },
    })
}

fn load_local(webview: &Webview, file: std::path::PathBuf, root: std::path::PathBuf) -> Result<(), String> {
    // Through the checked scheme only: WebKit gets no access to the folder.
    let url = local::scheme_url(&file, &root)?;
    webview.navigate(url).map_err(|e| e.to_string())
}

/// The scheme local previews load through (local.rs).
pub const LOCAL_SCHEME: &str = local::SCHEME;

/// Each request of the `glyph-preview` scheme: a local preview gets its own
/// folder's files, read off the main thread; any other webview gets nothing.
pub fn serve_local(
    ctx: tauri::UriSchemeContext<'_, tauri::Wry>,
    request: tauri::http::Request<Vec<u8>>,
    responder: tauri::UriSchemeResponder,
) {
    let root = match mode_of(ctx.webview_label()) {
        Some(Mode::Local { root }) => Some(root),
        _ => None,
    };
    let method = request.method().clone();
    let uri = request.uri().to_string();
    tauri::async_runtime::spawn_blocking(move || responder.respond(local::serve(root.as_deref(), &method, &uri)));
}

/// The address the interface shows and keeps: a local page's file URL, never
/// its scheme address.
fn shown(label: &str, url: &Url) -> Url {
    if local::is_scheme(url) {
        if let Some(Mode::Local { root }) = mode_of(label) {
            if let Some(file) = local::file_url_for(url, &root) {
                return file;
            }
        }
    }
    url.clone()
}

/// Check a file someone chose, before a preview opens it.
#[tauri::command]
pub fn browser_local_check(caller: Webview, path: String) -> Result<Opened, String> {
    main_only(&caller)?;
    if !cfg!(target_os = "macos") {
        return Err("Local previews need macOS in this version of Glyph.".into());
    }
    let target = local::target_for(std::path::Path::new(&path), home().as_deref())?;
    opened(&Target::Local(target))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn browser_create(
    app: AppHandle,
    caller: Webview,
    label: String,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<Opened, String> {
    main_only(&caller)?;
    if policy::parse_label(&label).is_none() {
        return Err(NOT_A_PREVIEW.into());
    }
    let window = app.get_window("main").ok_or("main window not found")?;
    let position = Position::Logical(LogicalPosition::new(x, y));
    let size = Size::Logical(LogicalSize::new(width.max(1.0), height.max(1.0)));
    let target = resolve(&app, &url)?;
    let result = opened(&target)?;

    // Idempotent for a preview already open here: re-park it. An entry whose
    // webview is gone (its window closed under it) is dropped and recreated.
    if registry().views.contains_key(&label) && app.get_webview(&label).is_none() {
        registry().views.remove(&label);
    }
    if registry().views.contains_key(&label) {
        let webview = app.get_webview(&label).ok_or(NOT_OPEN)?;
        if window_of(&label).is_none() {
            webview.set_position(position).map_err(|e| e.to_string())?;
            webview.set_size(size).map_err(|e| e.to_string())?;
            webview.show().map_err(|e| e.to_string())?;
        }
        return Ok(result);
    }
    if app.get_webview(&label).is_some() {
        return Err(NOT_A_PREVIEW.into());
    }

    let (mode, initial) = match &target {
        Target::Web(address) => (Mode::Web, WebviewUrl::External(policy::for_webkit(&address.url)?)),
        Target::Local(local) => (
            Mode::Local { root: local.root.clone() },
            WebviewUrl::External("about:blank".parse().expect("about:blank is a URL")),
        ),
    };
    // Registered before the first navigation, which asks for the mode.
    registry().views.insert(
        label.clone(),
        View { mode, window: None, notices: (Instant::now(), 0) },
    );
    let webview = match window.add_child(build(&app, &label, initial), position, size) {
        Ok(webview) => webview,
        Err(error) => {
            registry().views.remove(&label);
            return Err(error.to_string());
        }
    };
    if let Target::Local(local) = target {
        if let Err(error) = load_local(&webview, local.file, local.root) {
            registry().views.remove(&label);
            let _ = webview.close();
            return Err(error);
        }
    }
    Ok(result)
}

#[tauri::command]
pub fn browser_navigate(app: AppHandle, caller: Webview, label: String, url: String) -> Result<Opened, String> {
    main_only(&caller)?;
    let webview = preview(&app, &label)?;
    let mode = mode_of(&label).ok_or(NOT_OPEN)?;
    let target = resolve(&app, &url)?;
    let result = opened(&target)?;
    match (mode, target) {
        (Mode::Web, Target::Web(address)) => {
            webview.navigate(policy::for_webkit(&address.url)?).map_err(|e| e.to_string())?;
        }
        (Mode::Local { root }, Target::Local(local)) => {
            let file_url = local.url()?;
            local::check_file_url(&file_url, &root)
                .map_err(|_| "That file is outside this preview’s folder. Open it as a new local preview.".to_string())?;
            load_local(&webview, local.file, root)?;
        }
        (Mode::Web, Target::Local(_)) => return Err("Local files open in a local preview of their own.".into()),
        (Mode::Local { .. }, Target::Web(_)) => {
            return Err("Web addresses open in a web preview of their own, so this folder stays private.".into())
        }
    }
    Ok(result)
}

#[tauri::command]
pub fn browser_go(app: AppHandle, caller: Webview, label: String, action: String) -> Result<(), String> {
    main_only(&caller)?;
    let webview = preview(&app, &label)?;
    #[cfg(target_os = "macos")]
    let history = match action.as_str() {
        "back" => Some(native::History::Back),
        "forward" => Some(native::History::Forward),
        "stop" => Some(native::History::Stop),
        "reload" => None,
        other => return Err(format!("unknown browser action: {other}")),
    };
    #[cfg(not(target_os = "macos"))]
    let script = match action.as_str() {
        "back" => Some("history.back()"),
        "forward" => Some("history.forward()"),
        "stop" => Some("window.stop()"),
        "reload" => None,
        other => return Err(format!("unknown browser action: {other}")),
    };
    if action == "reload" {
        // A local page reloads through the checked scheme like any request.
        return webview.reload().map_err(|e| e.to_string());
    }
    #[cfg(target_os = "macos")]
    {
        let action = history.expect("history action");
        webview
            .with_webview(move |platform| native::history(platform.inner(), action))
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        webview.eval(script.expect("history script")).map_err(|e| e.to_string())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NavState {
    url: Option<String>,
    can_go_back: bool,
    can_go_forward: bool,
    loading: bool,
    /// False where WebKit's history state is not available.
    known: bool,
}

/// The preview's current address and history state, including changes a
/// single-page app makes without loading a page.
#[tauri::command]
pub async fn browser_state(app: AppHandle, caller: Webview, label: String) -> Result<NavState, String> {
    main_only(&caller)?;
    let webview = preview(&app, &label)?;
    let display = |url: &Url| policy::display_url(&shown(&label, url));
    // On macOS the address is read with the history flags, where WebKit's nil
    // `URL` (before a first load commits) is None: wry's `url()` would unwrap
    // it and abort Glyph, as a preview restored at launch did.
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = tokio::sync::oneshot::channel();
        webview
            .with_webview(move |platform| {
                let inner = platform.inner();
                let _ = tx.send((native::flags(inner), native::url(inner)));
            })
            .map_err(|e| e.to_string())?;
        let unknown = NavState { url: None, can_go_back: true, can_go_forward: true, loading: false, known: false };
        let Ok(Ok((flags, raw))) = tokio::time::timeout(Duration::from_millis(800), rx).await else {
            return Ok(unknown);
        };
        let url = raw.and_then(|raw| Url::parse(&raw).ok()).map(|url| display(&url));
        Ok(match flags {
            Some(flags) => NavState {
                url,
                can_go_back: flags.can_go_back,
                can_go_forward: flags.can_go_forward,
                loading: flags.loading,
                known: true,
            },
            None => NavState { url, ..unknown },
        })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let url = webview.url().ok().map(|url| display(&url));
        Ok(NavState { url, can_go_back: true, can_go_forward: true, loading: false, known: false })
    }
}

/// Read and clear the page's recent console output. Async: the evaluation
/// completes on the main thread, which a synchronous command would block.
#[tauri::command]
pub async fn browser_console(app: AppHandle, caller: Webview, label: String) -> Result<console::ConsoleDrain, String> {
    main_only(&caller)?;
    let webview = preview(&app, &label)?;
    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    let tx = Mutex::new(Some(tx));
    webview
        .eval_with_callback(console::DRAIN_SCRIPT, move |raw| {
            if let Some(tx) = tx.lock().ok().and_then(|mut slot| slot.take()) {
                let _ = tx.send(raw);
            }
        })
        .map_err(|e| e.to_string())?;
    match tokio::time::timeout(Duration::from_millis(1500), rx).await {
        Ok(Ok(raw)) => Ok(console::parse_drain(&raw)),
        _ => Ok(console::ConsoleDrain::default()),
    }
}

#[tauri::command]
pub fn browser_set_bounds(
    app: AppHandle,
    caller: Webview,
    label: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    main_only(&caller)?;
    let webview = preview(&app, &label)?;
    if window_of(&label).is_some() {
        return Ok(()); // a detached window sizes its preview itself
    }
    webview
        .set_position(Position::Logical(LogicalPosition::new(x, y)))
        .map_err(|e| e.to_string())?;
    webview
        .set_size(Size::Logical(LogicalSize::new(width.max(1.0), height.max(1.0))))
        .map_err(|e| e.to_string())
}

/// Scale the page so a chosen viewport width fits the space it has. The page
/// lays out at the chosen size; nothing else about the device changes.
#[tauri::command]
pub fn browser_set_zoom(app: AppHandle, caller: Webview, label: String, zoom: f64) -> Result<(), String> {
    main_only(&caller)?;
    let webview = preview(&app, &label)?;
    if !zoom.is_finite() {
        return Err("invalid zoom".into());
    }
    let zoom = if window_of(&label).is_some() { 1.0 } else { zoom.clamp(0.1, 2.0) };
    webview.set_zoom(zoom).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn browser_set_visible(app: AppHandle, caller: Webview, label: String, visible: bool) -> Result<(), String> {
    main_only(&caller)?;
    if policy::parse_label(&label).is_none() {
        return Err(NOT_A_PREVIEW.into());
    }
    // Not an error when the preview is gone (closed before a queued hide).
    let Ok(webview) = preview(&app, &label) else { return Ok(()) };
    if window_of(&label).is_some() {
        return Ok(()); // a detached preview stays shown in its own window
    }
    if visible {
        webview.show().map_err(|e| e.to_string())
    } else {
        webview.hide().map_err(|e| e.to_string())
    }
}

fn close_view(app: &AppHandle, label: &str) {
    let view = registry().views.remove(label);
    if let Some(webview) = app.get_webview(label) {
        let _ = webview.close();
    }
    // Only ever a detached preview window: never the main window.
    let detached = view.and_then(|view| view.window).filter(|slot| policy::is_window_label(slot));
    if let Some(window) = detached.and_then(|slot| app.get_window(&slot)) {
        let _ = window.destroy();
    }
}

#[tauri::command]
pub fn browser_close(app: AppHandle, caller: Webview, label: String) -> Result<(), String> {
    main_only(&caller)?;
    if policy::parse_label(&label).is_none() {
        return Err(NOT_A_PREVIEW.into());
    }
    close_view(&app, &label);
    Ok(())
}

fn close_all(app: &AppHandle) {
    let labels: Vec<String> = registry().views.keys().cloned().collect();
    for label in labels {
        close_view(app, &label);
    }
}

/// Close every preview: the main window calls this when it starts, so a
/// reloaded interface never finds previews it no longer knows about.
#[tauri::command]
pub fn browser_close_all(app: AppHandle, caller: Webview) -> Result<(), String> {
    main_only(&caller)?;
    close_all(&app);
    Ok(())
}

/// When the main window goes, its previews and their windows go with it.
fn hook_main_window(app: &AppHandle) {
    {
        let mut registry = registry();
        if registry.main_hooked {
            return;
        }
        registry.main_hooked = true;
    }
    if let Some(main) = app.get_window("main") {
        let app = app.clone();
        main.on_window_event(move |event| {
            if matches!(event, WindowEvent::Destroyed) {
                let app = app.clone();
                tauri::async_runtime::spawn(async move { close_all(&app) });
            }
        });
    }
}

fn clamp_window(width: f64, height: f64) -> (f64, f64) {
    let width = if width.is_finite() { width.clamp(320.0, 3840.0) } else { 1024.0 };
    let height = if height.is_finite() { height.clamp(240.0, 2160.0) } else { 768.0 };
    (width, height)
}

/// Move a preview into a window of its own. The page keeps its state;
/// closing the window brings the preview back to its tab.
#[tauri::command]
pub async fn browser_detach(
    app: AppHandle,
    caller: Webview,
    label: String,
    title: String,
    width: f64,
    height: f64,
) -> Result<String, String> {
    main_only(&caller)?;
    let webview = preview(&app, &label)?;
    if let Some(existing) = window_of(&label) {
        if let Some(window) = app.get_window(&existing) {
            let _ = window.set_focus();
        }
        return Ok(existing);
    }
    let taken: Vec<String> = registry().views.values().filter_map(|view| view.window.clone()).collect();
    let slot = (1..=policy::WINDOW_SLOTS)
        .map(policy::window_label)
        .find(|slot| !taken.contains(slot) && app.get_window(slot).is_none())
        .ok_or("Glyph keeps at most eight preview windows. Restore one to its tab first.")?;
    let (width, height) = clamp_window(width, height);
    let title = policy::window_title(&title);
    let window = tauri::window::WindowBuilder::new(&app, &slot)
        .title(title)
        .inner_size(width, height)
        .min_inner_size(320.0, 240.0)
        .build()
        .map_err(|e| e.to_string())?;
    let placed = (|| -> tauri::Result<()> {
        webview.reparent(&window)?;
        let inner = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
        webview.set_position(LogicalPosition::new(0.0, 0.0))?;
        webview.set_size(LogicalSize::new(inner.width, inner.height))?;
        webview.set_auto_resize(true)?;
        webview.set_zoom(1.0)?;
        webview.show()?;
        Ok(())
    })();
    if let Err(error) = placed {
        if let Some(main) = app.get_window("main") {
            let _ = webview.reparent(&main);
        }
        let _ = window.destroy();
        return Err(error.to_string());
    }
    if let Some(view) = registry().views.get_mut(&label) {
        view.window = Some(slot.clone());
    }
    let (close_app, close_label) = (app.clone(), label.clone());
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let (app, label) = (close_app.clone(), close_label.clone());
            tauri::async_runtime::spawn(async move {
                if restore(&app, &label).is_ok() {
                    let _ = app.emit_to("main", "browser://restored", serde_json::json!({ "label": label }));
                }
            });
        }
    });
    hook_main_window(&app);
    let _ = window.set_focus();
    Ok(slot)
}

fn restore(app: &AppHandle, label: &str) -> Result<(), String> {
    let slot = registry().views.get_mut(label).and_then(|view| view.window.take());
    let Some(slot) = slot.filter(|slot| policy::is_window_label(slot)) else { return Ok(()) };
    if let (Some(webview), Some(main)) = (app.get_webview(label), app.get_window("main")) {
        let _ = webview.set_auto_resize(false);
        // Hidden until the main window parks it over its tab again.
        let _ = webview.hide();
        webview.reparent(&main).map_err(|e| e.to_string())?;
    }
    if let Some(window) = app.get_window(&slot) {
        let _ = window.destroy();
    }
    Ok(())
}

/// Bring a detached preview back to its tab.
#[tauri::command]
pub async fn browser_restore(app: AppHandle, caller: Webview, label: String) -> Result<(), String> {
    main_only(&caller)?;
    preview(&app, &label)?;
    restore(&app, &label)
}

/// Bring a detached preview's window to the front.
#[tauri::command]
pub fn browser_focus_window(app: AppHandle, caller: Webview, label: String) -> Result<(), String> {
    main_only(&caller)?;
    preview(&app, &label)?;
    let window = window_of(&label).and_then(|slot| app.get_window(&slot)).ok_or(NOT_OPEN)?;
    window.set_focus().map_err(|e| e.to_string())
}

/// Size a detached preview's window to a chosen viewport.
#[tauri::command]
pub fn browser_resize_window(app: AppHandle, caller: Webview, label: String, width: f64, height: f64) -> Result<(), String> {
    main_only(&caller)?;
    preview(&app, &label)?;
    let window = window_of(&label).and_then(|slot| app.get_window(&slot)).ok_or(NOT_OPEN)?;
    let (width, height) = clamp_window(width, height);
    window.set_size(LogicalSize::new(width, height)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn blocked_reasons_have_stable_names() {
        let names: Vec<String> = [
            Blocked::Popup,
            Blocked::Download,
            Blocked::Scheme,
            Blocked::Glyph,
            Blocked::LeavesLocal,
            Blocked::NeedsLocal,
            Blocked::OutsideFolder,
            Blocked::HiddenFile,
        ]
        .iter()
        .map(|reason| serde_json::to_value(reason).unwrap().as_str().unwrap().to_string())
        .collect();
        assert_eq!(
            names,
            ["popup", "download", "scheme", "glyph", "leaves-local", "needs-local", "outside-folder", "hidden-file"]
        );
    }

    #[test]
    fn notices_are_limited_per_preview() {
        let label = "husk-browser-noticetest-1";
        registry().views.insert(
            label.into(),
            View { mode: Mode::Web, window: None, notices: (Instant::now(), 0) },
        );
        let allowed = (0..20).filter(|_| notice_allowed(label)).count();
        registry().views.remove(label);
        assert_eq!(allowed, NOTICES_PER_SECOND as usize);
        assert!(!notice_allowed("husk-browser-untracked-1"));
    }

    #[test]
    fn only_tracked_preview_labels_can_be_driven() {
        for label in ["main", "settings", "ask-husk", "husk-preview-window-1", "husk-browser-x"] {
            assert_eq!(tracked(label), Err(NOT_A_PREVIEW.to_string()), "{label}");
        }
        let label = "husk-browser-trackedtest-1";
        assert_eq!(tracked(label), Err(NOT_OPEN.to_string()));
        registry().views.insert(label.into(), View { mode: Mode::Web, window: None, notices: (Instant::now(), 0) });
        let open = tracked(label);
        registry().views.remove(label);
        assert_eq!(open, Ok(()));
        assert_eq!(tracked(label), Err(NOT_OPEN.to_string()), "closed again");
    }

    #[test]
    fn navigation_is_decided_by_the_tracked_mode() {
        let web: Url = "https://example.com/".parse().unwrap();
        let file: Url = "file:///etc/passwd".parse().unwrap();
        assert_eq!(decide("husk-browser-gone-1", &web, None), Err(None), "untracked loads nothing");
        let label = "husk-browser-decidetest-1";
        registry().views.insert(label.into(), View { mode: Mode::Web, window: None, notices: (Instant::now(), 0) });
        let results = (decide(label, &web, None), decide(label, &file, None));
        registry().views.remove(label);
        assert_eq!(results, (Ok(()), Err(Some(Refusal::NeedsLocal))));
    }

    #[test]
    fn detached_window_sizes_are_bounded() {
        assert_eq!(clamp_window(10.0, 10.0), (320.0, 240.0));
        assert_eq!(clamp_window(9999.0, 9999.0), (3840.0, 2160.0));
        assert_eq!(clamp_window(f64::NAN, f64::INFINITY), (1024.0, 768.0));
        assert_eq!(clamp_window(1280.0, 800.0), (1280.0, 800.0));
    }

    fn capabilities() -> BTreeMap<String, serde_json::Value> {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
        let mut found = BTreeMap::new();
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().is_some_and(|ext| ext == "json") {
                let text = std::fs::read_to_string(&path).unwrap();
                found.insert(path.display().to_string(), serde_json::from_str(&text).unwrap());
            }
        }
        found
    }

    /// Tauri matches capability `windows` and `webviews` entries as globs.
    fn glob(pattern: &str, label: &str) -> bool {
        fn go(p: &[u8], l: &[u8]) -> bool {
            match (p.first(), l.first()) {
                (None, None) => true,
                (Some(b'*'), _) => go(&p[1..], l) || (!l.is_empty() && go(p, &l[1..])),
                (Some(b'?'), Some(_)) => go(&p[1..], &l[1..]),
                (Some(a), Some(b)) if a == b => go(&p[1..], &l[1..]),
                _ => false,
            }
        }
        go(pattern.as_bytes(), label.as_bytes())
    }

    #[test]
    fn no_capability_can_reach_a_preview_or_a_detached_preview_window() {
        let previews = ["husk-browser-1-1", "husk-browser-p3k9-12", "husk-browser-zzzzzzzzzzzzzzzzzzzzzzzz-999999"];
        let windows: Vec<String> = (1..=policy::WINDOW_SLOTS).map(policy::window_label).collect();
        let capabilities = capabilities();
        assert!(capabilities.len() >= 6, "capability files were found");
        for (file, capability) in capabilities {
            assert!(capability.get("remote").is_none(), "{file} grants remote URLs");
            // Window-wide grants would reach every child webview in that
            // window, previews included: grants must name webviews.
            assert!(capability.get("windows").is_none(), "{file} grants by window");
            let webviews = capability["webviews"].as_array().unwrap_or_else(|| panic!("{file} names no webviews"));
            for pattern in webviews {
                let pattern = pattern.as_str().unwrap();
                for label in previews.iter().copied().chain(windows.iter().map(String::as_str)) {
                    assert!(!glob(pattern, label), "{file}: {pattern} matches {label}");
                }
                assert!(["main", "settings", "ask-husk"].contains(&pattern), "{file}: unexpected webview {pattern}");
            }
        }
        assert!(glob("husk-*", "husk-browser-1-1"), "the matcher itself works");
    }

    #[test]
    fn previews_and_their_windows_reach_no_command_or_plugin() {
        use tauri::ipc::{Origin, RuntimeAuthority};
        use tauri::utils::acl::{capability::Capability, manifest::Manifest, resolved::Resolved};
        let acl: BTreeMap<String, Manifest> =
            serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/acl-manifests.json"))).unwrap();
        let capabilities: BTreeMap<String, Capability> =
            serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/capabilities.json"))).unwrap();
        let resolved = Resolved::resolve(&acl, capabilities, tauri::utils::platform::Target::current()).unwrap();
        let authority = RuntimeAuthority::new(acl, resolved);
        let commands: Vec<&str> = include_str!("lib.rs")
            .split("generate_handler![")
            .nth(1)
            .and_then(|rest| rest.split(']').next())
            .unwrap()
            .split(',')
            .map(str::trim)
            .filter(|entry| !entry.is_empty())
            .map(|entry| entry.rsplit("::").next().unwrap())
            .collect();
        assert!(commands.contains(&"browser_create") && commands.contains(&"browser_console"));
        let plugins = [
            "plugin:event|listen",
            "plugin:event|emit",
            "plugin:window|close",
            "plugin:webview|create_webview_window",
            "plugin:clipboard-manager|read_text",
            "plugin:opener|open_url",
            "plugin:dialog|open",
            "plugin:http|fetch",
            "plugin:process|restart",
        ];
        let remote = Origin::Remote { url: "https://example.invalid/page".parse().unwrap() };
        for window in ["main", "husk-preview-window-1", "husk-preview-window-8"] {
            for origin in [&remote, &Origin::Local] {
                for command in commands.iter().chain(plugins.iter()) {
                    assert!(
                        authority.resolve_access(command, window, "husk-browser-1-1", origin).is_none(),
                        "{command} from a preview in {window}"
                    );
                }
            }
        }
        // The main webview still reaches the browser commands it drives.
        for command in ["browser_create", "browser_console", "browser_detach", "browser_close_all"] {
            assert!(authority.resolve_access(command, "main", "main", &Origin::Local).is_some(), "{command}");
        }
    }

    #[test]
    fn no_plugin_script_takes_a_previews_link_clicks() {
        // Plugin init scripts run in every webview. The opener's would cancel
        // a preview's target=_blank clicks and then fail its call, so the
        // offer never came.
        let lib = include_str!("lib.rs");
        assert!(lib.contains(".plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())"));
        assert!(!lib.contains("tauri_plugin_opener::init()"));
    }

    #[test]
    fn a_previews_address_is_never_read_through_wry_on_macos() {
        // wry's WebKit `url()` unwraps a nil URL: a preview whose first load
        // was refused, restored at launch, aborted Glyph through browser_state.
        // As committed: a Windows checkout turns LF into CRLF.
        let source = include_str!("browser.rs").replace("\r\n", "\n");
        let start = source.find("pub async fn browser_state").unwrap();
        let body = &source[start..start + source[start..].find("\n}\n").unwrap()];
        let mac = &body[body.find("#[cfg(target_os = \"macos\")]").unwrap()..body.find("#[cfg(not(target_os = \"macos\"))]").unwrap()];
        assert!(mac.contains("native::url(inner)"));
        assert!(!mac.contains(".url()"));
        assert_eq!(body.matches(".url()").count(), 1, "only the non-macOS branch asks wry");
        let native = include_str!("browser/native.rs");
        assert!(native.contains("let url = url?;") && native.contains("if bytes.is_null()"));
    }

    #[test]
    fn previews_cannot_gain_camera_microphone_or_location_access() {
        // wry's WebKit delegate grants every media-capture request a page
        // makes; WebKit still refuses unless the app declares why it needs
        // the camera or microphone. Declaring these keys would hand every
        // previewed page that access. Ask for a browser permission prompt
        // first (docs/design-transformation/PHASE10D_BROWSER.md).
        let config = include_str!("../tauri.conf.json");
        for key in [
            "NSCameraUsageDescription",
            "NSMicrophoneUsageDescription",
            "NSLocationUsageDescription",
            "NSLocationWhenInUseUsageDescription",
            "infoPlist",
        ] {
            assert!(!config.contains(key), "tauri.conf.json declares {key}");
        }
        let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        for plist in ["Info.plist", "src/Info.plist"] {
            assert!(!src.join(plist).exists(), "{plist} would add usage descriptions");
        }
        let release = include_str!("../tauri.release.conf.json");
        assert!(!release.contains("UsageDescription") && !release.contains("infoPlist"));
        // Nor through a macOS-only config or an entitlements file.
        for entry in std::fs::read_dir(src).unwrap().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.ends_with(".entitlements") || name == "tauri.macos.conf.json" {
                let text = std::fs::read_to_string(entry.path()).unwrap_or_default();
                for key in ["UsageDescription", "infoPlist", "device.camera", "device.audio-input", "personal-information.location"] {
                    assert!(!text.contains(key), "{name} declares {key}");
                }
            }
        }
    }

    #[test]
    fn local_previews_read_their_folder_only_through_the_checked_scheme() {
        let lib = include_str!("lib.rs");
        assert!(lib.contains(".register_asynchronous_uri_scheme_protocol(browser::LOCAL_SCHEME, browser::serve_local)"));
        // WebKit's own file access would let a page load any file in the
        // folder, hidden ones included, as a script or image.
        assert!(!include_str!("browser/native.rs").contains("allowingReadAccessToURL"));
        assert!(!include_str!("browser.rs").contains(concat!("loadFile", "URL")));
    }

    #[test]
    fn each_preview_keeps_its_website_data_in_memory_only() {
        let source = include_str!("browser.rs");
        let builder = &source[source.find("fn build(").unwrap()..source.find("enum Target").unwrap()];
        assert!(builder.contains(".incognito(true)"));
        assert!(!builder.contains(".data_store_identifier("), "a fixed store is shared by every preview and kept across launches");
    }
}
