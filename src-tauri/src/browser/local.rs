//! Local previews: one chosen file, and only the folder it is in.
//!
//! WebKit loads the file with `loadFileURL:allowingReadAccessToURL:`, which
//! gives the page's content process read access to that folder alone, and
//! file pages cannot `fetch` other files. Every navigation inside the
//! preview is checked here as well: canonical paths only, nothing above the
//! folder (no `..`, no symlink that resolves outside), and no hidden files or
//! folders such as `.env`, `.git` or `.ssh`. Nothing here writes a file.

use std::fs;
use std::path::{Component, Path, PathBuf};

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
    // `to_file_path` refuses a file URL that names another host.
    let path = url.to_file_path().map_err(|_| Refusal::OutsideFolder)?;
    // As written: no `..` (including one decoded from %2F), nothing hidden.
    inside(path.strip_prefix(root).map_err(|_| Refusal::OutsideFolder)?)?;
    // As resolved: a symlink inside the folder may point anywhere.
    if let Ok(real) = fs::canonicalize(&path) {
        inside(real.strip_prefix(root).map_err(|_| Refusal::OutsideFolder)?)?;
    }
    Ok(path)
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
}
