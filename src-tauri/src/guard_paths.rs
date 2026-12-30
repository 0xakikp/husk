//! Production Guard: the canonical form of local paths, read-only.
//!
//! The renderer compares the folders and paths a command names with the
//! folders assigned a protection level. A symbolic link, a `..` after one, or
//! a macOS firmlink can give one folder two spellings, so it asks here for
//! each path's canonical form as well and counts a target as protected when
//! either form is.
//!
//! Nothing is opened, read, written or run. Each path is resolved one part at
//! a time, the way the system's `realpath` does it: a symbolic link is
//! replaced by its target, and a `..` leaves the folder reached so far. Only a
//! part's own entry (`lstat`) and a link's target (`readlink`) are read. A
//! path that does not exist is resolved through its nearest existing
//! ancestor, with the rest appended as written.
//!
//! A review must never reach the network, so the walk never looks up a name
//! in a folder where that can make the system ask a server: the folders the
//! usual automounter maps serve (`/net/<host>` mounts that host's shares, so
//! the name alone would go out as a request) and, on macOS, every mounted file
//! system the kernel does not mark local (autofs, NFS, SMB, WebDAV). The walk
//! stops at such a folder however the path spells it: by name, ignoring case
//! where the file system does, and by the folder's identity once reached.
//!
//! A path that cannot be resolved (a link loop, a folder it may not search, a
//! `..` after a part that does not exist, a folder it does not look in, more
//! than the bounds allow) has no canonical form, and the renderer treats it as
//! a path it cannot know: never as unprotected.

use std::ffi::OsString;
use std::fs::Metadata;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};

/// At most this many paths in one request.
pub const MAX_PATHS: usize = 64;
/// At most this many bytes in one path.
pub const MAX_PATH_BYTES: usize = 4096;
/// At most this many symbolic links in one path, as Linux allows.
const MAX_LINKS: usize = 40;

/// Folders where the usual automounter maps turn a name into a request to a
/// server: `-hosts` (`/net/<host>`, `/hosts`), AFS cells, and share and
/// removable-media maps.
const AUTOMOUNT_FOLDERS: &[&str] = &["/net", "/hosts", "/afs", "/misc", "/smb", "/cifs"];
/// macOS serves home folders through `auto_home` and shares through `/Network`.
const MACOS_AUTOMOUNT_FOLDERS: &[&str] = &["/home", "/Network"];

/// The macOS data volume, whose folders also appear at the root.
const DATA_VOLUME: &str = "/System/Volumes/Data";

/// The canonical form of each path, in order: `None` where it has none.
#[tauri::command]
pub async fn guard_canonical_paths(paths: Vec<String>) -> Result<Vec<Option<String>>, String> {
    if paths.len() > MAX_PATHS {
        return Err(format!("Glyph resolves at most {MAX_PATHS} paths at once."));
    }
    tauri::async_runtime::spawn_blocking(move || match Barriers::here() {
        Some(barriers) => paths.iter().map(|path| resolve(path, &barriers)).collect(),
        None => vec![None; paths.len()],
    })
    .await
    .map_err(|_| "Glyph could not resolve the paths.".to_owned())
}

/// The folders the walk never looks inside.
#[derive(Default)]
struct Barriers {
    /// Their paths, as `fold` gives them.
    paths: Vec<String>,
    /// The device and inode of each automount folder that exists.
    folders: Vec<(u64, u64)>,
    /// The devices of the file systems that are not on this machine.
    devices: Vec<u64>,
}

impl Barriers {
    /// The barriers on this machine, or `None` when Glyph cannot tell where
    /// they are: then no path is resolved.
    fn here() -> Option<Self> {
        // Only POSIX paths are resolved: elsewhere a path can name a server
        // (`//host/share`).
        if !cfg!(unix) {
            return None;
        }
        let mut barriers = Self::default();
        let macos: &[&str] = if cfg!(target_os = "macos") {
            MACOS_AUTOMOUNT_FOLDERS
        } else {
            &[]
        };
        for folder in AUTOMOUNT_FOLDERS.iter().chain(macos) {
            barriers.paths.push(fold(folder));
            // The folder itself is the automounter's own and answers without
            // a server; only a name looked up inside it becomes a request.
            if let Ok(meta) = std::fs::metadata(folder) {
                barriers.folders.extend(identity(&meta));
            }
        }
        for (point, device) in remote_mounts()? {
            barriers.paths.extend(point.as_deref().map(fold));
            barriers.devices.push(device);
        }
        Some(barriers)
    }

    /// Whether `path`, as written, is a barrier or inside one.
    fn holds(&self, path: &Path) -> bool {
        let Some(text) = path.to_str() else {
            return true;
        };
        let key = fold(text);
        self.paths.iter().any(|barrier| {
            key == *barrier
                || key
                    .strip_prefix(barrier.as_str())
                    .is_some_and(|rest| rest.starts_with('/'))
        })
    }

    /// Whether the entry reached is an automount folder, or on a file system
    /// that is not on this machine.
    fn is(&self, meta: &Metadata) -> bool {
        match identity(meta) {
            Some((device, inode)) => {
                self.folders.contains(&(device, inode)) || self.devices.contains(&device)
            }
            None => true,
        }
    }
}

#[cfg(unix)]
fn identity(meta: &Metadata) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    Some((meta.dev(), meta.ino()))
}

#[cfg(not(unix))]
fn identity(_meta: &Metadata) -> Option<(u64, u64)> {
    None
}

/// The mount folder and device of each file system that is not on this
/// machine (autofs, NFS, SMB, AFP, WebDAV), from the kernel's own list:
/// MNT_NOWAIT returns what the kernel holds without asking any file system,
/// so no server is contacted.
#[cfg(target_os = "macos")]
fn remote_mounts() -> Option<Vec<(Option<String>, u64)>> {
    const _: () = assert!(std::mem::size_of::<libc::fsid_t>() == 8);
    let size = std::mem::size_of::<libc::statfs>();
    // SAFETY: with no buffer, getfsstat only counts the mounted file systems.
    let count = unsafe { libc::getfsstat(std::ptr::null_mut(), 0, libc::MNT_NOWAIT) };
    // Room for a few mounted in between.
    let capacity = usize::try_from(count).ok()?.checked_add(16)?;
    let bytes = libc::c_int::try_from(capacity.checked_mul(size)?).ok()?;
    let mut entries: Vec<libc::statfs> = Vec::with_capacity(capacity);
    // SAFETY: the buffer has room for `capacity` entries, `bytes` in all, and
    // getfsstat fills at most that many and returns how many it filled.
    let filled = unsafe { libc::getfsstat(entries.as_mut_ptr(), bytes, libc::MNT_NOWAIT) };
    let filled = usize::try_from(filled).ok()?.min(capacity);
    // SAFETY: getfsstat initialised the first `filled` entries.
    unsafe { entries.set_len(filled) };
    let remote = entries
        .iter()
        .filter(|entry| asks_a_server(entry.f_flags, c_text(&entry.f_fstypename).as_deref()));
    Some(
        remote
            .map(|entry| {
                // SAFETY: fsid_t is two 32-bit integers (asserted above); the
                // first is the device its files report, sign and all.
                let fsid: [i32; 2] = unsafe { std::mem::transmute(entry.f_fsid) };
                (c_text(&entry.f_mntonname), fsid[0] as u64)
            })
            .collect(),
    )
}

/// Whether a mounted file system can answer a lookup only by asking a
/// server: one the kernel does not mark local, or an automounter's.
#[cfg(target_os = "macos")]
fn asks_a_server(flags: u32, kind: Option<&str>) -> bool {
    flags & libc::MNT_LOCAL as u32 == 0 || kind == Some("autofs")
}

/// Elsewhere Glyph knows the usual automount folders by name only.
#[cfg(not(target_os = "macos"))]
fn remote_mounts() -> Option<Vec<(Option<String>, u64)>> {
    Some(Vec::new())
}

#[cfg(target_os = "macos")]
fn c_text(raw: &[libc::c_char]) -> Option<String> {
    let bytes: Vec<u8> = raw
        .iter()
        .take_while(|&&c| c != 0)
        .map(|&c| c as u8)
        .collect();
    String::from_utf8(bytes).ok()
}

/// A path as the file system compares names. macOS volumes ignore case, so
/// it is folded there, more widely than a volume folds, which can only stop
/// the walk sooner; and the data volume's folders are the root's.
fn fold(path: &str) -> String {
    if !cfg!(target_os = "macos") {
        return path.to_owned();
    }
    let folded: String = path
        .chars()
        .flat_map(char::to_uppercase)
        .flat_map(char::to_lowercase)
        .collect();
    strip_under(&folded, &DATA_VOLUME.to_lowercase())
}

/// One part of a path still to be read.
enum Part {
    Name(OsString),
    Up,
}

/// Puts the parts of `path` on `pending`, read from its end. A prefix (a
/// Windows drive or server) has no place here.
fn push_parts(pending: &mut Vec<Part>, path: &Path) -> Option<()> {
    let mut parts = Vec::new();
    for component in path.components() {
        match component {
            Component::RootDir | Component::CurDir => {}
            Component::ParentDir => parts.push(Part::Up),
            Component::Normal(name) => parts.push(Part::Name(name.to_owned())),
            Component::Prefix(_) => return None,
        }
    }
    pending.extend(parts.into_iter().rev());
    Some(())
}

/// The canonical form of one absolute path, or `None`.
fn resolve(path: &str, barriers: &Barriers) -> Option<String> {
    if !cfg!(unix)
        || path.is_empty()
        || path.len() > MAX_PATH_BYTES
        || path.contains('\0')
        || !path.starts_with('/')
    {
        return None;
    }
    let mut pending = Vec::new();
    push_parts(&mut pending, Path::new(path))?;
    // The entry reached so far: every part of it exists and none is a link.
    let mut resolved = PathBuf::from("/");
    // Whether that entry is a folder, which names can be looked up in.
    let mut folder = true;
    // The parts from the first that does not exist, appended as written.
    let mut rest: Vec<OsString> = Vec::new();
    let mut links = 0;
    while let Some(part) = pending.pop() {
        let name = match part {
            // A `..` after a part that does not exist, or after a file, would
            // be resolved by the system through it, and fails there.
            Part::Up if !rest.is_empty() || !folder => return None,
            Part::Up => {
                resolved.pop();
                continue;
            }
            Part::Name(name) => name,
        };
        if !rest.is_empty() {
            rest.push(name);
            continue;
        }
        if !folder {
            return None;
        }
        let candidate = resolved.join(&name);
        if barriers.holds(&candidate) {
            return None;
        }
        match std::fs::symlink_metadata(&candidate) {
            Ok(meta) if meta.file_type().is_symlink() => {
                links += 1;
                if links > MAX_LINKS {
                    return None;
                }
                let target = std::fs::read_link(&candidate).ok()?;
                if target.as_os_str().is_empty() {
                    return None;
                }
                if target.has_root() {
                    resolved = PathBuf::from("/");
                }
                push_parts(&mut pending, &target)?;
            }
            Ok(meta) => {
                if barriers.is(&meta) {
                    return None;
                }
                folder = meta.is_dir();
                resolved = candidate;
            }
            Err(error) if error.kind() == ErrorKind::NotFound => rest.push(name),
            Err(_) => return None,
        }
    }
    // The system's own spelling of the part that exists: realpath gives each
    // name the case it has on disk, and looks up only the entries read above.
    let mut real = std::fs::canonicalize(&resolved).ok()?;
    if barriers.holds(&real) {
        return None;
    }
    real.extend(&rest);
    firmlink(real.into_os_string().into_string().ok()?)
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
    strip_under(path, DATA_VOLUME)
}

/// `path` with the folder `prefix` taken off its front, as a path from the root.
fn strip_under(path: &str, prefix: &str) -> String {
    match path.strip_prefix(prefix) {
        Some("") => "/".to_owned(),
        Some(rest) if rest.starts_with('/') => rest.to_owned(),
        _ => path.to_owned(),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::MetadataExt;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT_FIXTURE: AtomicU64 = AtomicU64::new(0);

    fn canonical(path: &str) -> Option<String> {
        resolve(path, &Barriers::here().unwrap())
    }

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

        fn link(&self, name: &str, target: &str) -> String {
            let path = self.path(name);
            std::os::unix::fs::symlink(target, &path).unwrap();
            path
        }

        /// Barriers at these fixture folders, by name.
        fn barriers(&self, folders: &[&str]) -> Barriers {
            Barriers {
                paths: folders
                    .iter()
                    .map(|folder| fold(&self.path(folder)))
                    .collect(),
                ..Barriers::default()
            }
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
        assert_eq!(
            canonical(&format!("{prod}/new/app.conf")),
            firmlink(format!("{prod}/new/app.conf"))
        );
    }

    #[test]
    fn a_link_resolves_to_the_folder_it_names() {
        let fixture = Fixture::new();
        let prod = fixture.dir("srv/prod");
        fixture.dir("home/dev");
        fixture.link("home/dev/deploy", &prod);
        let expected = firmlink(format!("{prod}/app.conf"));
        assert_eq!(
            canonical(&fixture.path("home/dev/deploy/app.conf")),
            expected
        );
        // The file does not exist; the link before it does.
        assert_eq!(
            canonical(&fixture.path("home/dev/deploy/new/x")),
            firmlink(format!("{prod}/new/x"))
        );
    }

    #[test]
    fn a_link_is_read_from_the_folder_it_is_in() {
        let fixture = Fixture::new();
        let prod = fixture.dir("srv/prod");
        fixture.dir("home/dev");
        fixture.link("home/dev/relative", "../../srv/prod");
        assert_eq!(
            canonical(&fixture.path("home/dev/relative/app.conf")),
            firmlink(format!("{prod}/app.conf"))
        );
        // A link to a file that does not exist yet names where it would be.
        fixture.link("home/dev/pending", &format!("{prod}/new.conf"));
        assert_eq!(
            canonical(&fixture.path("home/dev/pending")),
            firmlink(format!("{prod}/new.conf"))
        );
    }

    #[test]
    fn dot_dot_after_a_link_leaves_the_folder_the_link_names() {
        let fixture = Fixture::new();
        fixture.dir("srv/prod/sub");
        let secret = fixture.path("srv/prod/secret");
        std::fs::write(&secret, b"fixture").unwrap();
        fixture.dir("home/dev");
        fixture.link("home/dev/sub", &fixture.path("srv/prod/sub"));
        // Lexically home/dev/secret; the system reads srv/prod/secret.
        assert_eq!(
            canonical(&fixture.path("home/dev/sub/../secret")),
            firmlink(secret)
        );
    }

    #[test]
    fn dot_dot_after_a_part_that_does_not_exist_has_no_canonical_form() {
        let fixture = Fixture::new();
        fixture.dir("srv");
        assert_eq!(canonical(&fixture.path("srv/missing/../prod/x")), None);
    }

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
        assert_eq!(canonical(&format!("{file}/..")), None);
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
    fn a_name_under_an_automount_folder_is_never_looked_up() {
        // None of these is looked up: each stops at its name.
        assert_eq!(canonical("/net/example.invalid/x"), None);
        assert_eq!(canonical("/net"), None);
        assert_eq!(canonical("/afs/example.invalid/x"), None);
        if cfg!(target_os = "macos") {
            assert_eq!(canonical("/NET/example.invalid/x"), None);
            assert_eq!(canonical("/home/fixture-user/x"), None);
            assert_eq!(canonical("/System/Volumes/Data/home/fixture-user"), None);
            assert_eq!(canonical("/system/volumes/data/HOME/fixture-user"), None);
            // KELVIN SIGN folds to k.
            assert_eq!(canonical("/Networ\u{212a}/Servers/example.invalid"), None);
        }
    }

    #[test]
    fn a_barrier_stops_the_walk_before_any_name_inside_it() {
        let fixture = Fixture::new();
        fixture.dir("net/example.invalid");
        fixture.dir("other");
        let barriers = fixture.barriers(&["net"]);
        assert_eq!(
            resolve(&fixture.path("net/example.invalid/x"), &barriers),
            None
        );
        assert_eq!(resolve(&fixture.path("net"), &barriers), None);
        assert_eq!(
            resolve(&fixture.path("other/../net/example.invalid"), &barriers),
            None
        );
        // A neighbour that only starts the same way is not inside it.
        let network = fixture.dir("network");
        assert_eq!(resolve(&network, &barriers), firmlink(network.clone()));
        // Without the barrier the same path resolves.
        let host = fixture.path("net/example.invalid");
        assert_eq!(
            resolve(&format!("{host}/x"), &Barriers::default()),
            firmlink(format!("{host}/x"))
        );
    }

    #[test]
    fn a_link_into_a_barrier_is_not_followed_into_it() {
        let fixture = Fixture::new();
        fixture.dir("net/example.invalid");
        fixture.dir("home/dev");
        fixture.link("home/dev/share", &fixture.path("net/example.invalid"));
        fixture.link("home/dev/up", "../../net");
        let barriers = fixture.barriers(&["net"]);
        assert_eq!(resolve(&fixture.path("home/dev/share/x"), &barriers), None);
        assert_eq!(
            resolve(&fixture.path("home/dev/up/example.invalid"), &barriers),
            None
        );
        let own = fixture.path("home/dev/x");
        assert_eq!(resolve(&own, &barriers), firmlink(own.clone()));
    }

    #[test]
    fn a_barrier_is_known_by_its_identity_however_it_is_spelled() {
        let fixture = Fixture::new();
        fixture.dir("net/example.invalid");
        fixture.dir("home/dev");
        fixture.link("home/dev/alias", &fixture.path("net"));
        let meta = std::fs::metadata(fixture.path("net")).unwrap();
        let by_identity = Barriers {
            folders: identity(&meta).into_iter().collect(),
            ..Barriers::default()
        };
        assert_eq!(
            resolve(&fixture.path("net/example.invalid"), &by_identity),
            None
        );
        assert_eq!(
            resolve(
                &fixture.path("home/dev/alias/example.invalid"),
                &by_identity
            ),
            None
        );
        // A file system that is not on this machine is known by its device.
        let by_device = Barriers {
            devices: vec![meta.dev()],
            ..Barriers::default()
        };
        assert_eq!(
            resolve(&fixture.path("net/example.invalid"), &by_device),
            None
        );
    }

    #[test]
    fn this_machine_has_the_usual_automount_folders_as_barriers() {
        let barriers = Barriers::here().unwrap();
        assert!(barriers.paths.contains(&fold("/net")));
        assert_eq!(
            barriers.paths.contains(&fold("/home")),
            cfg!(target_os = "macos")
        );
        // Each file system that asks a server is a barrier by its folder and
        // by its device.
        for (point, device) in remote_mounts().unwrap() {
            assert!(barriers.devices.contains(&device));
            if let Some(point) = point {
                assert!(barriers.paths.contains(&fold(&point)));
            }
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_mounts_that_are_not_local_come_from_the_kernel_list() {
        let mounts = remote_mounts().unwrap();
        // The root volume is local.
        assert!(!mounts
            .iter()
            .any(|(point, _)| point.as_deref() == Some("/")));
        // Where auto_home is mounted, it is listed with the device its folder
        // reports. The automounter's own folder answers without a server, and
        // no other mount is touched.
        let home = format!("{DATA_VOLUME}/home");
        let (Ok(folder), Ok(volume)) = (std::fs::metadata(&home), std::fs::metadata(DATA_VOLUME))
        else {
            return;
        };
        if folder.dev() != volume.dev() {
            assert!(mounts.contains(&(Some(home.clone()), folder.dev())));
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_file_system_asks_a_server_unless_the_kernel_marks_it_local() {
        let local = libc::MNT_LOCAL as u32;
        assert!(!asks_a_server(local, Some("apfs")));
        assert!(!asks_a_server(local, Some("devfs")));
        assert!(asks_a_server(0, Some("nfs")));
        assert!(asks_a_server(0, Some("smbfs")));
        assert!(asks_a_server(0, None));
        assert!(asks_a_server(local, Some("autofs")));
    }

    /// APFS compares names without regard to Unicode normalization: a
    /// barrier written in one form is found in the system's own spelling of
    /// a path written in the other.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_barrier_in_another_unicode_form_is_found_in_the_system_spelling() {
        let fixture = Fixture::new();
        fixture.dir("caf\u{e9}/share");
        let barriers = fixture.barriers(&["caf\u{e9}"]);
        let decomposed = fixture.path("cafe\u{301}/share");
        assert!(std::fs::symlink_metadata(&decomposed).is_ok());
        assert_eq!(resolve(&decomposed, &barriers), None);
    }

    #[test]
    fn names_are_compared_as_the_file_system_compares_them() {
        if cfg!(target_os = "macos") {
            assert_eq!(fold("/NET/Host"), "/net/host");
            assert_eq!(fold("/System/Volumes/Data/Users/dev"), "/users/dev");
            assert_eq!(fold("/Networ\u{212a}"), "/network");
        } else {
            assert_eq!(fold("/NET/Host"), "/NET/Host");
        }
    }

    #[test]
    fn the_data_volume_prefix_maps_to_the_root() {
        assert_eq!(
            strip_data_volume("/System/Volumes/Data/Users/dev/prod"),
            "/Users/dev/prod"
        );
        assert_eq!(strip_data_volume("/System/Volumes/Data"), "/");
        assert_eq!(
            strip_data_volume("/System/Volumes/DataX/y"),
            "/System/Volumes/DataX/y"
        );
        assert_eq!(strip_data_volume("/Users/dev"), "/Users/dev");
    }

    #[test]
    fn too_many_paths_are_refused() {
        let paths = vec!["/".to_owned(); MAX_PATHS + 1];
        let result = tauri::async_runtime::block_on(guard_canonical_paths(paths));
        assert!(result.is_err());
        let result = tauri::async_runtime::block_on(guard_canonical_paths(vec![
            "/".to_owned(),
            "x".to_owned(),
        ]))
        .unwrap();
        assert_eq!(result.len(), 2);
        assert!(result[0].is_some());
        assert_eq!(result[1], None);
    }
}
