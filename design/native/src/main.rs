#[cfg(not(debug_assertions))]
compile_error!("CORE study is for local debug builds only");

use std::{path::PathBuf, sync::OnceLock};
use tauri::WebviewWindow;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/pty.rs"]
mod pty;
mod study;
static PROJECT: OnceLock<PathBuf> = OnceLock::new();
static CAPTURE: OnceLock<PathBuf> = OnceLock::new();
mod shell_init {
    use portable_pty::CommandBuilder;
    pub fn build_command(_: Option<String>) -> Result<CommandBuilder, String> {
        let mut cmd = CommandBuilder::new("/bin/zsh");
        cmd.cwd(super::PROJECT.get().unwrap());
        cmd.env_clear();
        cmd.env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin");
        cmd.env("LANG", "en_US.UTF-8");
        cmd.env("TERM", "xterm-256color");
        if super::study::profile() == "legacy" {
            cmd.env("PS1", "%F{cyan}relay%f %F{green}❯%f ");
            cmd.args(["-dfi"]);
        } else {
            let root = super::PROJECT.get().unwrap().parent().unwrap();
            cmd.env("ZDOTDIR", root.join("zsh"));
            cmd.env("HUSK_USER_ZDOTDIR", root.join("profile"));
            cmd.env("GIT_CONFIG_GLOBAL", root.join("profile/gitconfig"));
            cmd.env("GIT_CONFIG_NOSYSTEM", "1");
            cmd.env("XDG_CACHE_HOME", root.join("profile/cache"));
            cmd.env("COLORTERM", "truecolor");
            cmd.env("HUSKV2_TERMINAL", "1");
            cmd.args(["-dil"]);
        }
        Ok(cmd)
    }
}
#[tauri::command]
fn recording() -> bool {
    CAPTURE.get().is_some()
}
#[tauri::command]
fn size(window: WebviewWindow, width: u32, height: u32) -> Result<(), String> {
    if !recording() {
        return Err("Capture only".into());
    }
    window
        .set_size(tauri::LogicalSize::new(
            width.clamp(740, 1650),
            height.clamp(520, 1020),
        ))
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn snapshot(window: WebviewWindow, name: String, frame: bool) -> Result<(), String> {
    use block2::RcBlock;
    use objc2::MainThreadMarker;
    use objc2_app_kit::NSImage;
    use objc2_foundation::{NSError, NSNumber};
    use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
    if name.len() > 50 || !name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        return Err("Bad name".into());
    }
    let path = CAPTURE
        .get()
        .ok_or("Capture only")?
        .join(format!("{name}.tiff"));
    let (tx, rx) = std::sync::mpsc::channel();
    // Tauri's macOS with_webview closure runs on the main thread; WK retains the block.
    window
        .with_webview(move |view| unsafe {
            let web = &*view.inner().cast::<WKWebView>();
            let config = WKSnapshotConfiguration::new(MainThreadMarker::new().unwrap());
            if frame {
                config.setAfterScreenUpdates(false);
                config.setSnapshotWidth(Some(&NSNumber::numberWithInt(980)))
            }
            let callback = RcBlock::new(move |img: *mut NSImage, _err: *mut NSError| {
                let data = img
                    .as_ref()
                    .and_then(|i| i.TIFFRepresentation())
                    .map(|d| d.to_vec());
                let _ = tx.send(data);
            });
            web.takeSnapshotWithConfiguration_completionHandler(Some(&config), &callback);
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = rx
            .recv_timeout(std::time::Duration::from_secs(12))
            .map_err(|e| e.to_string())?
            .ok_or("No image")?;
        std::fs::write(path, bytes).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn finish(app: tauri::AppHandle, report: String) {
    if recording() {
        println!("CORE_RESULTS {report}");
        app.exit(0)
    }
}
fn main() {
    let tmp = tempfile::tempdir().unwrap();
    let project = tmp.path().join("relay");
    for dir in ["src/cache", "tests", "scripts"] {
        std::fs::create_dir_all(project.join(dir)).unwrap()
    }
    for (file,text) in [
 ("src/router.ts","export function route(key: string) {\n  const hit = lookup(key)\n  if (hit) return hit\n  return resolve(key)\n}\n"),
 ("src/cache/index.ts","export const cache = new Map()\n"),
 ("src/cache/stale-while-revalidate.ts","// Revalidate expired entries\n"),
 ("tests/router.test.ts","// Test fixture\n"),
 ("README.md","# Relay\nTemporary local workspace\n"),
 ("scripts/test","printf '\\033[36mRelay\\033[0m   /   local fixture suite\\n\\n'\nfor test in cache router server; do printf '  \\033[32m✓\\033[0m tests/%s.test.ts\\n' $test; done\nprintf '\\n  36 passed   ·   3 files   ·   fixture\\n'\n")
 ]{std::fs::write(project.join(file),text).unwrap()}
    study::prepare(tmp.path()).expect("Prepare local shell");
    PROJECT.set(project).unwrap();
    if std::env::args().any(|s| s == "--capture") {
        let out = tempfile::Builder::new()
            .prefix("core-evidence-")
            .tempdir()
            .unwrap()
            .keep();
        println!("CORE_OUTPUT {}", out.display());
        CAPTURE.set(out).unwrap();
    }
    let mut workspace = Some(tmp);
    tauri::Builder::default()
        .setup(|_| {
            use objc2::{AnyThread, MainThreadMarker};
            use objc2_app_kit::{NSApplication, NSImage};
            use objc2_foundation::NSData;
            let app = NSApplication::sharedApplication(MainThreadMarker::new().unwrap());
            let data = NSData::with_bytes(include_bytes!("../../glyph/icons/icon.icns"));
            let icon =
                NSImage::initWithData(NSImage::alloc(), &data).ok_or("Invalid Glyph icon")?;
            // Main thread, retained NSImage; process-local only.
            unsafe { app.setApplicationIconImage(Some(&icon)) };
            if recording() {
                let size = app.dockTile().size();
                println!("GLYPH_DOCK {}x{} pt", size.width, size.height);
            }
            Ok(())
        })
        .manage(pty::PtyState::default())
        .invoke_handler(tauri::generate_handler![
            pty::pty_spawn,
            pty::pty_attach,
            pty::pty_write,
            pty::pty_ack_output,
            pty::pty_resize,
            pty::pty_kill,
            recording,
            study::appearance,
            study::profile,
            snapshot,
            size,
            finish
        ])
        .build(tauri::generate_context!())
        .unwrap()
        .run(move |_, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                drop(workspace.take());
            }
        });
}
