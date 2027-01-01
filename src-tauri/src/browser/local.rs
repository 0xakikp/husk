//! Local previews: one chosen file, and only the folder it is in.
//!
//! WebKit gets no access to the folder. A local preview loads through the
//! `glyph-preview` scheme, and every file the page asks for, the page itself,
//! its stylesheets, scripts and images included, is checked here: canonical
//! paths only, nothing above the folder (no `..`, no symlink that resolves
//! outside), and no hidden files or folders such as `.env`, `.git` or `.ssh`.
//! Each response carries a policy that keeps the page off the network, so
//! what it reads stays in the preview. Nothing here writes a file.

use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};

use tauri::http::{Method, Response, StatusCode};
use tauri::Url;

use super::policy::Refusal;

/// File types a local preview opens directly; WebKit shows each natively.
pub const PREVIEWABLE: [&str; 14] = [
    "html", "htm", "xhtml", "svg", "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico", "pdf", "txt",
];

/// The file a local preview opens and the folder it may read.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LocalTarget {
    /// Canonical path of the chosen file.
    pub file: PathBuf,
    /// Canonical folder that contains it: the preview's whole scope.
    pub root: PathBuf,
}

impl LocalTarget {
    pub fn url(&self) -> Result<Url, String> {
        Url::from_file_path(&self.file).map_err(|_| "That file path cannot be previewed.".to_string())
    }
}

fn hidden(component: &std::ffi::OsStr) -> bool {
    component.to_string_lossy().starts_with('.')
}

/// Check a file someone chose for a local preview. `home` is the person's
/// home folder: a file directly in it (or above it) would let the page read
/// everything beside it, so those are refused, as are hidden folders and
/// the Library folder, where credentials and app data live.
pub fn target_for(path: &Path, home: Option<&Path>) -> Result<LocalTarget, String> {
    if !path.is_absolute() {
        return Err("Choose a file on this Mac to preview.".into());
    }
    let file = fs::canonicalize(path).map_err(|_| "That file no longer exists or cannot be read.".to_string())?;
    if file.to_str().is_none() {
        return Err("That file path cannot be previewed.".into());
    }
    let metadata = fs::metadata(&file).map_err(|_| "That file cannot be read.".to_string())?;
    if !metadata.is_file() {
        return Err("Choose a file, not a folder.".into());
    }
    let extension = file
        .extension()
        .map(|ext| ext.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if !PREVIEWABLE.contains(&extension.as_str()) {
        return Err("Previews open HTML, SVG, image, PDF and plain text files.".into());
    }
    let root = file
        .parent()
        .ok_or_else(|| "That file has no folder to preview from.".to_string())?
        .to_path_buf();
    if file.components().any(|component| matches!(component, Component::Normal(name) if hidden(name))) {
        return Err("Files in hidden folders (such as .config or .ssh), and hidden files, are not previewed.".into());
    }
    let broad = "A preview can read every file in its folder, so Glyph does not preview a file directly in your home folder or above it. Move it into a project folder first.";
    if root.parent().is_none() {
        return Err(broad.into());
    }
    if let Some(home) = home.and_then(|home| fs::canonicalize(home).ok()) {
        if home.starts_with(&root) {
            return Err(broad.into());
        }
        if root.starts_with(home.join("Library")) {
            return Err("Files in your Library folder are not previewed, because apps keep their data and credentials there.".into());
        }
    }
    Ok(LocalTarget { file, root })
}

/// Every part of a path inside the folder: plain names only, none hidden.
fn inside(relative: &Path) -> Result<(), Refusal> {
    for component in relative.components() {
        match component {
            Component::Normal(name) if hidden(name) => return Err(Refusal::HiddenFile),
            Component::Normal(_) => {}
            // `..`, `.`, a second root or a drive prefix: never inside.
            _ => return Err(Refusal::OutsideFolder),
        }
    }
    Ok(())
}

/// May a local preview rooted at `root` show this file URL? Returns the path.
pub fn check_file_url(url: &Url, root: &Path) -> Result<PathBuf, Refusal> {
    if url.scheme() != "file" {
        return Err(Refusal::Scheme);
    }
    // `to_file_path` refuses a file URL that names another host (Windows
    // makes it a network path, which is not inside the folder either).
    let path = url.to_file_path().map_err(|_| Refusal::OutsideFolder)?;
    // As written: no `..` (including one decoded from %2F), nothing hidden.
    inside(path.strip_prefix(plain(root)).map_err(|_| Refusal::OutsideFolder)?)?;
    // As resolved: a symlink inside the folder may point anywhere.
    if let Ok(real) = fs::canonicalize(&path) {
        inside(real.strip_prefix(root).map_err(|_| Refusal::OutsideFolder)?)?;
    }
    Ok(path)
}

/// `fs::canonicalize` gives a Windows path its verbatim form (`\\?\C:\…`),
/// which a file URL does not keep, and `strip_prefix` tells the two apart.
/// This is the folder without it, for comparing with a path from a URL.
#[cfg(windows)]
fn plain(path: &Path) -> PathBuf {
    use std::path::Prefix;
    let mut components = path.components();
    let head = match components.next() {
        Some(Component::Prefix(prefix)) => match prefix.kind() {
            Prefix::VerbatimDisk(disk) => format!("{}:", disk as char),
            Prefix::VerbatimUNC(server, share) => format!(r"\\{}\{}", server.to_string_lossy(), share.to_string_lossy()),
            _ => return path.to_path_buf(),
        },
        _ => return path.to_path_buf(),
    };
    let mut plain = PathBuf::from(head);
    plain.push(components.as_path());
    plain
}

#[cfg(not(windows))]
fn plain(path: &Path) -> PathBuf {
    path.to_path_buf()
}

/// The scheme local previews load through (see the module notes).
pub const SCHEME: &str = "glyph-preview";

/// Where the scheme's addresses start: WebView2 maps a custom scheme to an
/// `http` host, the other webviews keep it.
#[cfg(windows)]
const SCHEME_BASE: &str = "http://glyph-preview.localhost/";
#[cfg(not(windows))]
const SCHEME_BASE: &str = "glyph-preview://localhost/";

/// The largest file a local preview is given.
const MAX_SERVED: u64 = 64 * 1024 * 1024;

/// What every response says about the page: its own folder's files, inline
/// code and data URLs only. No request leaves the preview (`connect-src`,
/// images, fonts, frames and scripts from elsewhere included), no form is
/// sent anywhere, and nothing is sniffed into a script.
const POLICY: &str = "default-src 'self' glyph-preview: data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src 'self' glyph-preview:; form-action 'none'; base-uri 'self'; object-src 'none'";

pub fn is_scheme(url: &Url) -> bool {
    url.as_str().starts_with(SCHEME_BASE)
}

/// The scheme address of `file`, inside the preview rooted at `root`.
pub fn scheme_url(file: &Path, root: &Path) -> Result<Url, String> {
    let outside = || "That file is outside this preview’s folder. Open it as a new local preview.".to_string();
    let relative = file.strip_prefix(root).map_err(|_| outside())?;
    inside(relative).map_err(|_| outside())?;
    let mut url = Url::parse(SCHEME_BASE).map_err(|e| e.to_string())?;
    {
        let mut segments = url.path_segments_mut().map_err(|_| outside())?;
        segments.clear();
        for component in relative.components() {
            segments.push(&component.as_os_str().to_string_lossy());
        }
    }
    Ok(url)
}

fn decode_segment(segment: &str) -> Option<String> {
    let bytes = segment.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = std::str::from_utf8(bytes.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// The file a scheme address names in the preview rooted at `root`, after
/// the same checks as a file URL: as written and as resolved.
pub fn scheme_file(url: &Url, root: &Path) -> Result<PathBuf, Refusal> {
    if !is_scheme(url) {
        return Err(Refusal::Scheme);
    }
    let mut relative = PathBuf::new();
    for segment in url.path_segments().ok_or(Refusal::OutsideFolder)? {
        let name = decode_segment(segment).ok_or(Refusal::OutsideFolder)?;
        // An encoded separator or NUL would make one segment several names.
        if name.contains(['/', '\\', '\0']) {
            return Err(Refusal::OutsideFolder);
        }
        if !name.is_empty() {
            relative.push(name);
        }
    }
    inside(&relative)?;
    let path = root.join(&relative);
    if let Ok(real) = fs::canonicalize(&path) {
        inside(real.strip_prefix(root).map_err(|_| Refusal::OutsideFolder)?)?;
    }
    Ok(path)
}

/// The name of a file a page tried to download from the scheme, for the
/// notice only.
pub fn download_name(url: &Url) -> String {
    url.path_segments()
        .and_then(|segments| segments.last())
        .and_then(decode_segment)
        .map(|name| super::policy::clean_title(&name))
        .unwrap_or_default()
}

/// The file URL the interface shows and keeps for a scheme address.
pub fn file_url_for(url: &Url, root: &Path) -> Option<Url> {
    scheme_file(url, root).ok().and_then(|path| Url::from_file_path(path).ok())
}

fn content_type(path: &Path) -> &'static str {
    let extension = path.extension().map(|ext| ext.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    match extension.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "xhtml" => "application/xhtml+xml",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" | "map" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain; charset=utf-8",
        "xml" => "application/xml",
        "wasm" => "application/wasm",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        _ => "application/octet-stream",
    }
}

fn refused(status: StatusCode, text: &str) -> Response<Vec<u8>> {
    let mut response = Response::new(text.as_bytes().to_vec());
    *response.status_mut() = status;
    let headers = response.headers_mut();
    headers.insert("Content-Type", "text/plain; charset=utf-8".parse().unwrap());
    headers.insert("Content-Security-Policy", POLICY.parse().unwrap());
    headers.insert("Cache-Control", "no-store".parse().unwrap());
    response
}

enum Unreadable {
    TooLarge,
    Missing,
}

fn read_checked(path: &Path) -> Result<Vec<u8>, Unreadable> {
    let mut options = fs::OpenOptions::new();
    options.read(true);
    // The checked path is canonical; a link put in its place since is not followed.
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::custom_flags(&mut options, libc::O_NOFOLLOW);
    let file = options.open(path).map_err(|_| Unreadable::Missing)?;
    let metadata = file.metadata().map_err(|_| Unreadable::Missing)?;
    if !metadata.is_file() {
        return Err(Unreadable::Missing);
    }
    if metadata.len() > MAX_SERVED {
        return Err(Unreadable::TooLarge);
    }
    let mut bytes = Vec::with_capacity(metadata.len() as usize);
    file.take(MAX_SERVED + 1).read_to_end(&mut bytes).map_err(|_| Unreadable::Missing)?;
    if bytes.len() as u64 > MAX_SERVED {
        return Err(Unreadable::TooLarge);
    }
    Ok(bytes)
}

/// One request of the `glyph-preview` scheme. `root` is the folder of the
/// local preview that asked; any other webview has none and gets nothing.
pub fn serve(root: Option<&Path>, method: &Method, uri: &str) -> Response<Vec<u8>> {
    let Some(root) = root else {
        return refused(StatusCode::FORBIDDEN, "Only a local preview reads its folder.");
    };
    if method != Method::GET && method != Method::HEAD {
        return refused(StatusCode::METHOD_NOT_ALLOWED, "A local preview only reads files.");
    }
    let Ok(url) = Url::parse(uri) else {
        return refused(StatusCode::BAD_REQUEST, "Not an address.");
    };
    let Ok(path) = scheme_file(&url, root) else {
        return refused(StatusCode::NOT_FOUND, "Not in this preview’s folder.");
    };
    let Ok(real) = fs::canonicalize(&path) else {
        return refused(StatusCode::NOT_FOUND, "No such file.");
    };
    let bytes = match read_checked(&real) {
        Ok(bytes) => bytes,
        Err(Unreadable::TooLarge) => return refused(StatusCode::PAYLOAD_TOO_LARGE, "Too large to preview."),
        Err(Unreadable::Missing) => return refused(StatusCode::NOT_FOUND, "No such file."),
    };
    let body = if method == Method::HEAD { Vec::new() } else { bytes };
    let mut response = Response::new(body);
    let headers = response.headers_mut();
    headers.insert("Content-Type", content_type(&real).parse().unwrap());
    headers.insert("Content-Security-Policy", POLICY.parse().unwrap());
    headers.insert("X-Content-Type-Options", "nosniff".parse().unwrap());
    headers.insert("Cache-Control", "no-store".parse().unwrap());
    headers.insert("Referrer-Policy", "no-referrer".parse().unwrap());
    headers.insert("X-DNS-Prefetch-Control", "off".parse().unwrap());
    response
}

/// How a local preview's folder is shown: under the home folder as `~/…`.
pub fn display_folder(root: &Path, home: Option<&Path>) -> String {
    if let Some(home) = home.and_then(|home| fs::canonicalize(home).ok()) {
        if let Ok(rest) = root.strip_prefix(&home) {
            return if rest.as_os_str().is_empty() { "~".into() } else { format!("~/{}", rest.display()) };
        }
    }
    root.display().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fixture folder under the system temporary folder, removed on drop.
    struct Fixture(PathBuf);

    impl Fixture {
        fn new(name: &str) -> Self {
            let base = std::env::temp_dir().join(format!("glyph-preview-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&base);
            fs::create_dir_all(base.join("site/pages")).unwrap();
            fs::create_dir_all(base.join("site/.git")).unwrap();
            fs::create_dir_all(base.join("outside")).unwrap();
            fs::create_dir_all(base.join("home/Library/App")).unwrap();
            fs::create_dir_all(base.join("home/.config")).unwrap();
            fs::write(base.join("site/index.html"), "<h1>fixture</h1>").unwrap();
            fs::write(base.join("site/pages/about.html"), "<p>about</p>").unwrap();
            fs::write(base.join("site/.env"), "TOKEN=fixture-not-a-real-token").unwrap();
            fs::write(base.join("site/.git/config"), "[core]").unwrap();
            fs::write(base.join("site/notes.md"), "# notes").unwrap();
            fs::write(base.join("outside/secret.html"), "<p>outside</p>").unwrap();
            fs::write(base.join("home/index.html"), "<p>home</p>").unwrap();
            fs::write(base.join("home/Library/App/page.html"), "<p>library</p>").unwrap();
            fs::write(base.join("home/.config/page.html"), "<p>hidden</p>").unwrap();
            #[cfg(unix)]
            {
                std::os::unix::fs::symlink(base.join("outside/secret.html"), base.join("site/link.html")).unwrap();
                std::os::unix::fs::symlink(base.join("outside"), base.join("site/out")).unwrap();
                std::os::unix::fs::symlink(base.join("site/.env"), base.join("site/env.txt")).unwrap();
            }
            Fixture(fs::canonicalize(base).unwrap())
        }
        fn path(&self, rest: &str) -> PathBuf {
            self.0.join(rest)
        }
        fn url(&self, rest: &str) -> Url {
            Url::from_file_path(self.0.join(rest)).unwrap()
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_chosen_file_scopes_the_preview_to_its_folder() {
        let fx = Fixture::new("scope");
        let home = fx.path("home");
        let target = target_for(&fx.path("site/index.html"), Some(&home)).unwrap();
        assert_eq!(target.root, fx.path("site"));
        assert_eq!(target.file, fx.path("site/index.html"));
        assert!(target.url().unwrap().as_str().starts_with("file:///"));
        assert!(target_for(&fx.path("site/pages/about.html"), Some(&home)).is_ok());
    }

    #[test]
    fn unsuitable_files_are_refused() {
        let fx = Fixture::new("refuse");
        let home = fx.path("home");
        assert!(target_for(Path::new("site/index.html"), Some(&home)).is_err(), "relative");
        assert!(target_for(&fx.path("site/missing.html"), Some(&home)).is_err(), "missing");
        assert!(target_for(&fx.path("site"), Some(&home)).is_err(), "folder");
        assert!(target_for(&fx.path("site/notes.md"), Some(&home)).is_err(), "type");
        assert!(target_for(&fx.path("site/.env"), Some(&home)).is_err(), "hidden file");
        assert!(target_for(&fx.path("home/index.html"), Some(&home)).is_err(), "directly in home");
        assert!(target_for(&fx.path("home/Library/App/page.html"), Some(&home)).is_err(), "Library");
        assert!(target_for(&fx.path("home/.config/page.html"), Some(&home)).is_err(), "hidden folder");
        // A file above the home folder would expose all of it.
        let nested_home = fx.path("site/pages");
        assert!(target_for(&fx.path("site/index.html"), Some(&nested_home)).is_err(), "above home");
    }

    #[cfg(unix)]
    #[test]
    fn a_symlink_to_a_file_outside_resolves_to_its_real_folder() {
        let fx = Fixture::new("chosen-link");
        let target = target_for(&fx.path("site/link.html"), Some(&fx.path("home"))).unwrap();
        // Canonical: the scope is where the file really is, not where the link was.
        assert_eq!(target.root, fx.path("outside"));
    }

    #[test]
    fn navigation_stays_inside_the_folder() {
        let fx = Fixture::new("nav");
        let root = fx.path("site");
        assert!(check_file_url(&fx.url("site/index.html"), &root).is_ok());
        assert!(check_file_url(&fx.url("site/pages/about.html"), &root).is_ok());
        assert!(check_file_url(&fx.url("site/pages/missing.html"), &root).is_ok(), "a missing page inside is WebKit's error page");
        assert_eq!(check_file_url(&fx.url("outside/secret.html"), &root), Err(Refusal::OutsideFolder));
        assert_eq!(check_file_url(&fx.url("site/.env"), &root), Err(Refusal::HiddenFile));
        assert_eq!(check_file_url(&fx.url("site/.git/config"), &root), Err(Refusal::HiddenFile));
        let up: Url = format!("{}/../outside/secret.html", fx.url("site").as_str()).parse().unwrap();
        assert_eq!(check_file_url(&up, &root), Err(Refusal::OutsideFolder));
        let encoded: Url = format!("{}/pages%2F..%2F..%2Foutside/secret.html", fx.url("site").as_str()).parse().unwrap();
        assert!(check_file_url(&encoded, &root).is_err(), "encoded separators");
        // Paths that do not exist get no help from the filesystem check.
        let encoded_missing: Url = format!("{}/pages%2F..%2F..%2Foutside/missing.html", fx.url("site").as_str()).parse().unwrap();
        assert_eq!(check_file_url(&encoded_missing, &root), Err(Refusal::OutsideFolder));
        assert_eq!(check_file_url(&fx.url("site/.missing-secret"), &root), Err(Refusal::HiddenFile));
        assert_eq!(check_file_url(&fx.url("site/.cache/missing.html"), &root), Err(Refusal::HiddenFile));
        let dotted: Url = format!("{}/%2e%2e/outside/secret.html", fx.url("site").as_str()).parse().unwrap();
        assert_eq!(check_file_url(&dotted, &root), Err(Refusal::OutsideFolder));
        let remote_host: Url = "file://example.invalid/etc/passwd".parse().unwrap();
        assert_eq!(check_file_url(&remote_host, &root), Err(Refusal::OutsideFolder));
        let web: Url = "https://example.com".parse().unwrap();
        assert_eq!(check_file_url(&web, &root), Err(Refusal::Scheme));
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_cannot_lead_outside_or_to_hidden_files() {
        let fx = Fixture::new("links");
        let root = fx.path("site");
        assert_eq!(check_file_url(&fx.url("site/link.html"), &root), Err(Refusal::OutsideFolder));
        assert_eq!(check_file_url(&fx.url("site/out/secret.html"), &root), Err(Refusal::OutsideFolder));
        assert_eq!(check_file_url(&fx.url("site/env.txt"), &root), Err(Refusal::HiddenFile));
    }

    #[test]
    fn folders_under_home_are_shown_with_a_tilde() {
        let fx = Fixture::new("display");
        assert_eq!(display_folder(&fx.path("home/project"), Some(&fx.path("home"))), "~/project");
        assert_eq!(display_folder(&fx.path("home"), Some(&fx.path("home"))), "~");
        assert_eq!(display_folder(&fx.path("site"), Some(&fx.path("home"))), fx.path("site").display().to_string());
    }

    #[test]
    fn a_scheme_address_round_trips_and_is_checked_like_a_file_url() {
        let fx = Fixture::new("scheme");
        let root = fx.path("site");
        let url = scheme_url(&fx.path("site/pages/about.html"), &root).unwrap();
        assert!(is_scheme(&url));
        assert_eq!(scheme_file(&url, &root).unwrap(), fx.path("site/pages/about.html"));
        assert_eq!(file_url_for(&url, &root).unwrap(), fx.url("site/pages/about.html"));
        // A name with % or a space stays that name (the file URL path did not escape %).
        fs::write(fx.path("site/50% off.html"), "<p>sale</p>").unwrap();
        let odd = scheme_url(&fx.path("site/50% off.html"), &root).unwrap();
        assert_eq!(scheme_file(&odd, &root).unwrap(), fx.path("site/50% off.html"));
        assert!(scheme_url(&fx.path("outside/secret.html"), &root).is_err());
        assert!(scheme_url(&fx.path("site/.env"), &root).is_err());
        assert_eq!(download_name(&odd), "50% off.html");
        assert_eq!(download_name(&Url::parse(&format!("{SCHEME_BASE}img/a%E2%80%AEgvs.exe")).unwrap()), "agvs.exe");
        assert_eq!(download_name(&Url::parse(SCHEME_BASE).unwrap()), "");
    }

    #[test]
    fn a_scheme_address_never_names_a_hidden_or_outside_file() {
        let fx = Fixture::new("scheme-refuse");
        let root = fx.path("site");
        let base = SCHEME_BASE;
        let mut cases = vec![
            (".env", Refusal::HiddenFile),
            (".git/config", Refusal::HiddenFile),
            // The URL parser resolves an encoded `..` itself; what is left is hidden.
            ("pages/%2E%2E/.env", Refusal::HiddenFile),
            ("..%2Foutside%2Fsecret.html", Refusal::OutsideFolder),
            ("pages%2F..%2F.env", Refusal::OutsideFolder),
            ("%00index.html", Refusal::OutsideFolder),
            ("bad%zz.html", Refusal::OutsideFolder),
        ];
        // The fixture makes its symlinks on Unix only.
        if cfg!(unix) {
            cases.extend([("link.html", Refusal::OutsideFolder), ("out/secret.html", Refusal::OutsideFolder), ("env.txt", Refusal::HiddenFile)]);
        }
        for (path, refusal) in cases {
            let url = Url::parse(&format!("{base}{path}")).unwrap();
            assert_eq!(scheme_file(&url, &root), Err(refusal), "{path}");
        }
        assert_eq!(scheme_file(&fx.url("site/index.html"), &root), Err(Refusal::Scheme));
    }

    #[test]
    fn a_local_preview_navigates_only_to_files_in_its_folder() {
        use super::super::policy::{check_navigation, Mode};
        let fx = Fixture::new("scheme-nav");
        let local = Mode::Local { root: fx.path("site") };
        let at = |path: &str| Url::parse(&format!("{SCHEME_BASE}{path}")).unwrap();
        assert_eq!(check_navigation(&at("index.html"), &local, None), Ok(()));
        assert_eq!(check_navigation(&at("pages/about.html"), &local, None), Ok(()));
        // `../outside/secret.html` from the top page names site/outside/…
        assert_eq!(check_navigation(&at("../outside/secret.html"), &local, None), Err(Refusal::OutsideFolder));
        assert_eq!(check_navigation(&at("pages/missing.html"), &local, None), Err(Refusal::OutsideFolder));
        assert_eq!(check_navigation(&at(".env"), &local, None), Err(Refusal::HiddenFile));
        assert_eq!(check_navigation(&at("link.html"), &local, None), Err(Refusal::OutsideFolder));
        assert_eq!(check_navigation(&at("index.html"), &Mode::Web, None), Err(Refusal::NeedsLocal));
    }

    #[test]
    fn the_scheme_serves_only_a_local_preview_its_folder() {
        let fx = Fixture::new("serve");
        let root = fx.path("site");
        let page = format!("{SCHEME_BASE}index.html");
        let ok = serve(Some(&root), &Method::GET, &page);
        assert_eq!(ok.status(), StatusCode::OK);
        assert_eq!(ok.body(), b"<h1>fixture</h1>");
        let headers = ok.headers();
        assert_eq!(headers["Content-Type"], "text/html; charset=utf-8");
        assert_eq!(headers["X-Content-Type-Options"], "nosniff");
        let policy = headers["Content-Security-Policy"].to_str().unwrap();
        assert!(policy.contains("connect-src 'self' glyph-preview:;") && policy.contains("form-action 'none'"));
        assert!(!policy.contains("http"), "nothing from the network");
        // Another webview (no root), another method, a hidden file, a link out.
        assert_eq!(serve(None, &Method::GET, &page).status(), StatusCode::FORBIDDEN);
        assert_eq!(serve(Some(&root), &Method::POST, &page).status(), StatusCode::METHOD_NOT_ALLOWED);
        for path in [".env", "env.txt", "link.html", "out/secret.html", "missing.html", "pages"] {
            let response = serve(Some(&root), &Method::GET, &format!("{SCHEME_BASE}{path}"));
            assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
            assert!(!String::from_utf8_lossy(response.body()).contains("fixture-not-a-real-token"));
        }
        let head = serve(Some(&root), &Method::HEAD, &page);
        assert_eq!(head.status(), StatusCode::OK);
        assert!(head.body().is_empty());
    }
}
