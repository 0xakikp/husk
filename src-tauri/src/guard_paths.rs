//! Production Guard: the canonical form of local paths, read-only.
//!
//! The renderer compares the folders and paths a command names with the
//! folders assigned a protection level. A symbolic link, a `..` after one, or
//! a macOS firmlink can give one folder two spellings, so it asks here for
//! each path's canonical form as well and counts a target as protected when
//! either form is.
//!
//! Nothing is opened, read, written or run: each path goes through the file
//! system's own name resolution (`realpath`), which reads directory entries
//! and link targets only. A path that does not exist is resolved through its
//! nearest existing ancestor, with the rest appended as written. A path that
//! cannot be resolved (a link loop, a folder it may not search, a `..` after a
//! part that does not exist, more than the bounds allow) has no canonical
//! form, and the renderer treats it as a path it cannot know: never as
//! unprotected.

use std::ffi::OsString;
use std::io::ErrorKind;
use std::path::{Component, PathBuf};

/// At most this many paths in one request.
pub const MAX_PATHS: usize = 64;
/// At most this many bytes in one path.
pub const MAX_PATH_BYTES: usize = 4096;

/// The canonical form of each path, in order: `None` where it has none.
#[tauri::command]
pub async fn guard_canonical_paths(paths: Vec<String>) -> Result<Vec<Option<String>>, String> {
    if paths.len() > MAX_PATHS {
        return Err(format!("Glyph resolves at most {MAX_PATHS} paths at once."));
    }
    tauri::async_runtime::spawn_blocking(move || paths.iter().map(|path| canonical(path)).collect())
        .await
        .map_err(|_| "Glyph could not resolve the paths.".to_owned())
}

/// The canonical form of one absolute path, or `None`.
pub fn canonical(path: &str) -> Option<String> {
    if path.is_empty() || path.len() > MAX_PATH_BYTES || path.contains('\0') || !path.starts_with('/') {
        return None;
    }
    let mut existing = PathBuf::from(path);
    // The parts after the nearest existing ancestor, last first.
    let mut rest: Vec<OsString> = Vec::new();
    loop {
        match std::fs::canonicalize(&existing) {
            Ok(mut real) => {
                for part in rest.iter().rev() {
                    real.push(part);
                }
                return firmlink(real.into_os_string().into_string().ok()?);
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {
                // Only a plain name is set aside: a `..` or `.` would be
                // resolved by the system through a part that does not exist.
                match existing.components().next_back() {
                    Some(Component::Normal(name)) => rest.push(name.to_owned()),
                    _ => return None,
                }
                if !existing.pop() {
                    return None;
                }
            }
            Err(_) => return None,
        }
    }
}

/// On macOS the data volume's folders also appear at the root through
/// firmlinks, which `realpath` does not follow: /System/Volumes/Data/Users is
/// /Users. Mapping every path under that prefix to the root can only make two
/// spellings match, never keep them apart.
fn firmlink(path: String) -> Option<String> {
    if cfg!(target_os = "macos") {
        return Some(strip_data_volume(&path));
    }
    Some(path)
}

fn strip_data_volume(path: &str) -> String {
    const DATA: &str = "/System/Volumes/Data";
    match path.strip_prefix(DATA) {
        Some("") => "/".to_owned(),
        Some(rest) if rest.starts_with('/') => rest.to_owned(),
        _ => path.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT_FIXTURE: AtomicU64 = AtomicU64::new(0);

    /// A folder of synthetic fixtures, removed afterwards. Its own path is
    /// canonicalized first, since the temporary folder can itself be a link
    /// (/var is /private/var on macOS).
    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "glyph-guard-paths-test-{}-{}",
                std::process::id(),
                NEXT_FIXTURE.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir(&path).unwrap();
            Self(std::fs::canonicalize(&path).unwrap())
        }

        fn path(&self, rest: &str) -> String {
            format!("{}/{}", self.0.to_str().unwrap(), rest)
        }

        fn dir(&self, rest: &str) -> String {
            let path = self.path(rest);
            std::fs::create_dir_all(&path).unwrap();
            path
        }

        #[cfg(unix)]
        fn link(&self, name: &str, target: &str) -> String {
            let path = self.path(name);
            std::os::unix::fs::symlink(target, &path).unwrap();
            path
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn an_existing_folder_is_its_own_canonical_form() {
        let fixture = Fixture::new();
        let prod = fixture.dir("srv/prod");
        assert_eq!(canonical(&prod), firmlink(prod.clone()));
    }

    #[test]
    fn a_path_that_does_not_exist_resolves_through_its_nearest_existing_ancestor() {
        let fixture = Fixture::new();
        let prod = fixture.dir("srv/prod");
        assert_eq!(canonical(&format!("{prod}/new/app.conf")), firmlink(format!("{prod}/new/app.conf")));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_resolves_to_the_folder_it_names() {
        let fixture = Fixture::new();
        let prod = fixture.dir("srv/prod");
        fixture.dir("home/dev");
        fixture.link("home/dev/deploy", &prod);
        let expected = firmlink(format!("{prod}/app.conf"));
        assert_eq!(canonical(&fixture.path("home/dev/deploy/app.conf")), expected);
        // The file does not exist; the link before it does.
        assert_eq!(canonical(&fixture.path("home/dev/deploy/new/x")), firmlink(format!("{prod}/new/x")));
    }

    #[cfg(unix)]
    #[test]
    fn dot_dot_after_a_link_leaves_the_folder_the_link_names() {
        let fixture = Fixture::new();
        fixture.dir("srv/prod/sub");
        let secret = fixture.path("srv/prod/secret");
        std::fs::write(&secret, b"fixture").unwrap();
        fixture.dir("home/dev");
        fixture.link("home/dev/sub", &fixture.path("srv/prod/sub"));
        // Lexically home/dev/secret; the system reads srv/prod/secret.
        assert_eq!(canonical(&fixture.path("home/dev/sub/../secret")), firmlink(secret));
    }

    #[test]
    fn dot_dot_after_a_part_that_does_not_exist_has_no_canonical_form() {
        let fixture = Fixture::new();
        fixture.dir("srv");
        assert_eq!(canonical(&fixture.path("srv/missing/../prod/x")), None);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_loop_has_no_canonical_form() {
        let fixture = Fixture::new();
        fixture.link("a", &fixture.path("b"));
        fixture.link("b", &fixture.path("a"));
        assert_eq!(canonical(&fixture.path("a/x")), None);
    }

    #[test]
    fn a_path_under_a_file_has_no_canonical_form() {
        let fixture = Fixture::new();
        let file = fixture.path("file.txt");
        std::fs::write(&file, b"fixture").unwrap();
        assert_eq!(canonical(&format!("{file}/x")), None);
    }

    #[test]
    fn only_bounded_absolute_paths_resolve() {
        assert_eq!(canonical(""), None);
        assert_eq!(canonical("relative/path"), None);
        assert_eq!(canonical("~/x"), None);
        assert_eq!(canonical("/tmp/a\0b"), None);
        assert_eq!(canonical(&format!("/{}", "a".repeat(MAX_PATH_BYTES))), None);
        assert!(canonical("/").is_some());
    }

    #[test]
    fn the_data_volume_prefix_maps_to_the_root() {
        assert_eq!(strip_data_volume("/System/Volumes/Data/Users/dev/prod"), "/Users/dev/prod");
        assert_eq!(strip_data_volume("/System/Volumes/Data"), "/");
        assert_eq!(strip_data_volume("/System/Volumes/DataX/y"), "/System/Volumes/DataX/y");
        assert_eq!(strip_data_volume("/Users/dev"), "/Users/dev");
    }

    #[test]
    fn too_many_paths_are_refused() {
        let paths = vec!["/".to_owned(); MAX_PATHS + 1];
        let result = tauri::async_runtime::block_on(guard_canonical_paths(paths));
        assert!(result.is_err());
        let result = tauri::async_runtime::block_on(guard_canonical_paths(vec!["/".to_owned(), "x".to_owned()])).unwrap();
        assert_eq!(result.len(), 2);
        assert!(result[0].is_some());
        assert_eq!(result[1], None);
    }
}
