//! Minimal filesystem commands for the file explorer and editor.

use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Serialize)]
pub struct DirEntry {
    name: String,
    path: String,
    is_dir: bool,
    is_symlink: bool,
}

/// Validate that a path is safe: no parent directory traversal ("..") and must be absolute.
fn validate_path(path: &str) -> Result<&str, String> {
    if Path::new(path)
        .components()
        .any(|part| part == Component::ParentDir)
    {
        return Err("Path traversal not allowed".to_string());
    }
    if path.contains('\0') {
        return Err("Paths cannot contain a NUL byte".to_string());
    }
    let p = Path::new(path);
    if !p.is_absolute() {
        return Err("Path must be absolute".to_string());
    }
    Ok(path)
}

/// Resolve an existing path through symlinks and confirm it remains inside an
/// AI chat's selected workspace. Front-end checks keep the experience clear;
/// this native check is the boundary, so a symlink inside a project cannot make
/// an AI file tool read or write somewhere else on disk.
fn scoped_existing_path(path: &str, root: &str) -> Result<PathBuf, String> {
    validate_path(path)?;
    validate_path(root)?;
    let root = fs::canonicalize(root).map_err(|e| format!("workspace is unavailable: {e}"))?;
    if !root.is_dir() {
        return Err("workspace must be a directory".to_string());
    }
    let resolved = fs::canonicalize(path).map_err(|e| e.to_string())?;
    if resolved.starts_with(&root) {
        Ok(resolved)
    } else {
        Err("path is outside the selected AI workspace".to_string())
    }
}

/// Confirm a new file or directory will be created below an existing folder in
/// the selected workspace. The target itself may not exist yet, so canonicalize
/// the nearest ancestor instead.
fn scoped_destination_path(path: &str, root: &str) -> Result<PathBuf, String> {
    validate_path(path)?;
    validate_path(root)?;
    let root = fs::canonicalize(root).map_err(|e| format!("workspace is unavailable: {e}"))?;
    if !root.is_dir() {
        return Err("workspace must be a directory".to_string());
    }

    let candidate = Path::new(path);
    let mut ancestor = candidate;
    while !ancestor.exists() {
        ancestor = ancestor
            .parent()
            .ok_or_else(|| "could not resolve a parent folder for this path".to_string())?;
    }
    let resolved_ancestor = fs::canonicalize(ancestor).map_err(|e| e.to_string())?;
    if resolved_ancestor.starts_with(&root) {
        Ok(candidate.to_path_buf())
    } else {
        Err("path is outside the selected AI workspace".to_string())
    }
}

fn exact_file_name(name: std::ffi::OsString) -> Result<String, String> {
    name.into_string().map_err(|_| {
        "This folder contains a non-UTF-8 filename; use the system file manager to manage it"
            .to_string()
    })
}

fn read_dir_entries(path: &Path) -> Result<Vec<DirEntry>, String> {
    let mut entries: Vec<DirEntry> = fs::read_dir(path)
        .map_err(|e| e.to_string())?
        .map(|entry| {
            let e = entry.map_err(|e| e.to_string())?;
            let p = e.path();
            Ok(DirEntry {
                name: exact_file_name(e.file_name())?,
                path: p
                    .to_str()
                    .ok_or("This folder contains a non-UTF-8 path")?
                    .to_string(),
                is_dir: p.is_dir(),
                is_symlink: e.file_type().map_err(|e| e.to_string())?.is_symlink(),
            })
        })
        .collect::<Result<_, String>>()?;
    // Directories first, then case-insensitive by name.
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

#[tauri::command]
pub async fn read_dir(path: String) -> Result<Vec<DirEntry>, String> {
    crate::shell::run_blocking_command(move || {
        validate_path(&path)?;
        read_dir_entries(Path::new(&path))
    })
    .await
}

#[derive(Debug, Serialize)]
pub struct FileProperties {
    pub size: Option<u64>,
    pub modified: Option<i64>,
    pub created: Option<i64>,
    pub mode: Option<String>,
    pub readonly: Option<bool>,
    pub link_target: Option<String>,
}

fn local_properties(path: &str) -> Result<FileProperties, String> {
    let path = validate_path(path)?;
    // Inspect the entry itself, including broken links, without opening the file.
    let meta = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    let seconds = |time: io::Result<std::time::SystemTime>| {
        time.ok()?
            .duration_since(std::time::UNIX_EPOCH)
            .ok()
            .map(|d| d.as_secs() as i64)
    };
    #[cfg(unix)]
    let mode = {
        use std::os::unix::fs::PermissionsExt;
        Some(format!("{:04o}", meta.permissions().mode() & 0o7777))
    };
    #[cfg(not(unix))]
    let mode = None;
    Ok(FileProperties {
        size: meta.is_file().then(|| meta.len()),
        modified: seconds(meta.modified()),
        created: seconds(meta.created()),
        mode,
        readonly: Some(meta.permissions().readonly()),
        link_target: if meta.is_symlink() {
            fs::read_link(path)
                .ok()
                .map(|p| p.to_string_lossy().into_owned())
        } else {
            None
        },
    })
}

#[tauri::command]
pub async fn file_properties(path: String) -> Result<FileProperties, String> {
    crate::shell::run_blocking_command(move || local_properties(&path)).await
}

#[tauri::command]
pub fn read_file(path: String) -> Result<String, String> {
    validate_path(&path)?;
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// AI-only scoped filesystem operations. General explorer/editor operations
/// retain the commands above; AI paths always carry their selected root and are
/// checked natively against both traversal and symlink escapes.
#[tauri::command]
pub fn read_dir_scoped(path: String, root: String) -> Result<Vec<DirEntry>, String> {
    let path = scoped_existing_path(&path, &root)?;
    read_dir_entries(&path)
}

#[tauri::command]
pub fn read_file_scoped(
    path: String,
    root: String,
    max_bytes: Option<usize>,
) -> Result<String, String> {
    let path = scoped_existing_path(&path, &root)?;
    let max_bytes = max_bytes.unwrap_or(2 * 1024 * 1024).min(2 * 1024 * 1024);
    let file = fs::File::open(path).map_err(|e| e.to_string())?;
    let metadata = file.metadata().map_err(|e| e.to_string())?;
    if !metadata.is_file() {
        return Err("AI workspace reads require a regular file".to_string());
    }
    if metadata.len() > max_bytes as u64 {
        return Err(format!(
            "File exceeds the AI read limit of {max_bytes} bytes; no partial content was returned"
        ));
    }
    let mut contents = Vec::new();
    file.take(max_bytes as u64 + 1)
        .read_to_end(&mut contents)
        .map_err(|e| e.to_string())?;
    if contents.len() > max_bytes {
        return Err(format!(
            "File exceeds the AI read limit of {max_bytes} bytes; no partial content was returned"
        ));
    }
    String::from_utf8(contents).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_file_scoped(path: String, contents: String, root: String) -> Result<(), String> {
    let path = if Path::new(&path).exists() {
        scoped_existing_path(&path, &root)?
    } else {
        scoped_destination_path(&path, &root)?
    };
    fs::write(path, contents).map_err(|e| e.to_string())
}

/// Create a new file without ever replacing an existing path. The review flow
/// uses this for AI-proposed creates so an approval cannot turn into an
/// overwrite between the preview and the filesystem write.
#[tauri::command]
pub fn write_new_file_scoped(path: String, contents: String, root: String) -> Result<(), String> {
    let path = scoped_destination_path(&path, &root)?;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                format!("a file already exists at {}", path.to_string_lossy())
            } else {
                e.to_string()
            }
        })?;
    file.write_all(contents.as_bytes())
        .map_err(|e| e.to_string())
}

/// Remove only a regular file that remains in the selected workspace. This is
/// used by Undo for a Husk-created file; symlinks are refused rather than
/// followed so an external replacement cannot redirect the delete.
#[tauri::command]
pub fn delete_file_scoped(path: String, root: String) -> Result<(), String> {
    validate_path(&path)?;
    validate_path(&root)?;
    let metadata = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
    if metadata.file_type().is_symlink() {
        return Err("refusing to delete a symlink through an AI workspace action".to_string());
    }
    let path = scoped_existing_path(&path, &root)?;
    if !path.is_file() {
        return Err("only files can be removed by undo".to_string());
    }
    fs::remove_file(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_dir_scoped(path: String, root: String) -> Result<(), String> {
    let path = scoped_destination_path(&path, &root)?;
    create_directory_exclusively(&path)
}

#[tauri::command]
pub fn write_file(path: String, contents: String) -> Result<(), String> {
    validate_path(&path)?;
    fs::write(&path, contents).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_binary_file(path: String, contents: Vec<u8>) -> Result<(), String> {
    validate_path(&path)?;
    fs::write(&path, contents).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn home_dir() -> String {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| "/".to_string())
}

/// Create a new empty file. Fails if it already exists.
#[tauri::command]
pub fn create_file(path: String) -> Result<(), String> {
    validate_path(&path)?;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Read at most `limit` bytes; a longer file is refused before it is encoded.
/// The size is checked first, and the read stops one byte past the limit, so
/// a file that grows after the check is still refused.
fn read_limited(path: &str, limit: u64) -> Result<Vec<u8>, String> {
    let file = fs::File::open(path).map_err(|e| e.to_string())?;
    let size = file.metadata().map_err(|e| e.to_string())?.len();
    if size > limit {
        return Err(format!("File is too large: {size} bytes, limit {limit}"));
    }
    let mut bytes = Vec::new();
    file.take(limit.saturating_add(1))
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > limit {
        return Err(format!("File is too large: over {limit} bytes"));
    }
    Ok(bytes)
}

/// Read a file and return its contents as a base64 data URL. `max_bytes`
/// bounds what a caller is willing to hold in memory (wallpapers). The read
/// and encoding run on a worker thread, so a large image never holds up the
/// window or its terminals.
#[tauri::command]
pub async fn read_file_base64(path: String, max_bytes: Option<u64>) -> Result<String, String> {
    crate::shell::run_blocking_command(move || read_data_url(&path, max_bytes)).await
}

fn read_data_url(path: &str, max_bytes: Option<u64>) -> Result<String, String> {
    validate_path(path)?;
    let bytes = match max_bytes {
        Some(limit) => read_limited(path, limit)?,
        None => fs::read(path).map_err(|e| e.to_string())?,
    };
    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png");
    let mime = match ext.to_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        _ => "image/png",
    };
    Ok(format!("data:{mime};base64,{encoded}"))
}

fn create_directory_exclusively(path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::create_dir(path).map_err(|e| e.to_string())
}

/// Create missing parents, then atomically create the final directory without merging.
#[tauri::command]
pub fn create_dir(path: String) -> Result<(), String> {
    validate_path(&path)?;
    create_directory_exclusively(Path::new(&path))
}

fn validate_copy_source(path: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if metadata.file_type().is_symlink() {
        return Err(format!(
            "refusing to copy symlink: {}",
            path.to_string_lossy()
        ));
    }
    if metadata.is_dir() {
        for entry in fs::read_dir(path).map_err(|e| e.to_string())? {
            validate_copy_source(&entry.map_err(|e| e.to_string())?.path())?;
        }
    } else if !metadata.is_file() {
        return Err(format!(
            "unsupported filesystem item: {}",
            path.to_string_lossy()
        ));
    }
    Ok(())
}

fn copy_path_entry(from: &Path, to: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(from).map_err(|e| e.to_string())?;
    if metadata.file_type().is_symlink() {
        return Err(format!(
            "refusing to copy symlink: {}",
            from.to_string_lossy()
        ));
    }
    if metadata.is_dir() {
        fs::create_dir(to).map_err(|e| e.to_string())?;
        for entry in fs::read_dir(from).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            copy_path_entry(&entry.path(), &to.join(entry.file_name()))?;
        }
        fs::set_permissions(to, metadata.permissions()).map_err(|e| e.to_string())?;
        return Ok(());
    }

    if !metadata.is_file() {
        return Err(format!(
            "unsupported filesystem item: {}",
            from.to_string_lossy()
        ));
    }

    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let mut source = options.open(from).map_err(|e| e.to_string())?;
    let source_metadata = source.metadata().map_err(|e| e.to_string())?;
    if !source_metadata.is_file() {
        return Err("Source changed; only regular files can be copied".into());
    }
    let mut destination = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(to)
        .map_err(|e| e.to_string())?;
    io::copy(&mut source, &mut destination).map_err(|e| e.to_string())?;
    destination
        .set_permissions(source_metadata.permissions())
        .map_err(|e| e.to_string())
}

/// Copy a regular file or directory tree without overwriting. Symlinks are
/// refused so a Vault copy cannot unexpectedly reach outside the visible tree.
#[tauri::command]
pub async fn copy_path(from: String, to: String) -> Result<(), String> {
    crate::shell::run_blocking_command(move || copy_path_impl(from, to)).await
}

fn copy_path_impl(from: String, to: String) -> Result<(), String> {
    validate_path(&from)?;
    validate_path(&to)?;
    let from_path = Path::new(&from);
    let to_path = Path::new(&to);
    if !from_path.exists() {
        return Err(format!("not found: {from}"));
    }
    if fs::symlink_metadata(to_path).is_ok() {
        return Err(format!("already exists: {to}"));
    }
    let canonical_source = fs::canonicalize(from_path).map_err(|e| e.to_string())?;
    let parent = to_path
        .parent()
        .ok_or("Destination needs a parent folder")?;
    let canonical_parent = fs::canonicalize(parent).map_err(|e| e.to_string())?;
    if from_path.is_dir() && canonical_parent.starts_with(&canonical_source) {
        return Err("cannot copy a folder into itself".to_string());
    }
    validate_copy_source(from_path)?;
    copy_preserving_destination(from_path, to_path)
}

fn copy_preserving_destination(from_path: &Path, to_path: &Path) -> Result<(), String> {
    if let Err(error) = copy_path_entry(from_path, to_path) {
        // Never clean up by destination path: another process may have created
        // or replaced it after our check. Preserve everything for review.
        return Err(format!("Copy did not complete: {error}. A partial copy may remain; no destination was deleted."));
    }
    Ok(())
}

/// Rename or move a path. Refuses to overwrite an existing target.
#[tauri::command]
pub fn rename_path(from: String, to: String) -> Result<(), String> {
    validate_path(&from)?;
    validate_path(&to)?;
    rename_without_replace(Path::new(&from), Path::new(&to)).map_err(|e| e.to_string())
}

/// The exclusivity must be enforced by the filesystem, not exists()+rename().
fn rename_without_replace(from: &Path, to: &Path) -> io::Result<()> {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        use std::ffi::CString;
        use std::os::unix::ffi::OsStrExt;
        let from = CString::new(from.as_os_str().as_bytes())?;
        let to = CString::new(to.as_os_str().as_bytes())?;
        // SAFETY: both C strings remain alive for this call. The OS performs
        // the single atomic rename and refuses any existing destination.
        let result = unsafe {
            #[cfg(target_os = "macos")]
            {
                libc::renameatx_np(
                    libc::AT_FDCWD,
                    from.as_ptr(),
                    libc::AT_FDCWD,
                    to.as_ptr(),
                    libc::RENAME_EXCL,
                )
            }
            #[cfg(target_os = "linux")]
            {
                libc::syscall(
                    libc::SYS_renameat2,
                    libc::AT_FDCWD,
                    from.as_ptr(),
                    libc::AT_FDCWD,
                    to.as_ptr(),
                    libc::RENAME_NOREPLACE,
                )
            }
        };
        if result == 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        #[link(name = "kernel32")]
        extern "system" {
            fn MoveFileExW(from: *const u16, to: *const u16, flags: u32) -> i32;
        }
        let from: Vec<u16> = from.as_os_str().encode_wide().chain(Some(0)).collect();
        let to: Vec<u16> = to.as_os_str().encode_wide().chain(Some(0)).collect();
        // SAFETY: valid NUL-terminated strings; flags=0 never replaces a target.
        if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) } != 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    {
        let _ = (from, to);
        Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "Safe no-overwrite rename is unavailable on this platform",
        ))
    }
}

#[cfg(target_os = "macos")]
const TRASH_SCRIPT: &str = r#"ObjC.import('Foundation');
function run(argv) {
    var error = Ref();
    var destination = Ref();
    var ok = $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError(
        $.NSURL.fileURLWithPath(argv[0]), destination, error);
    if (!ok) throw new Error(error[0] ? ObjC.unwrap(error[0].localizedDescription) : 'Move to Trash failed');
}"#;

fn trash_command(path: &str) -> Result<std::process::Command, String> {
    validate_path(path)?;
    if Path::new(path).parent().is_none() || Path::new(path) == Path::new(&home_dir()) {
        return Err("Refusing to move a filesystem root or your home folder to Trash".into());
    }
    #[cfg(target_os = "macos")]
    {
        let mut command = std::process::Command::new("/usr/bin/osascript");
        command.args(["-l", "JavaScript", "-e", TRASH_SCRIPT, "--", path]);
        Ok(command)
    }
    #[cfg(target_os = "linux")]
    {
        let mut command = std::process::Command::new("gio");
        command.args(["trash", "--", path]);
        Ok(command)
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    Err("Move to Trash is unavailable on this platform. Use the system file manager; nothing was deleted.".into())
}

/// A recoverable explorer delete. Never falls back to permanent deletion.
#[tauri::command]
pub async fn trash_path(path: String) -> Result<(), String> {
    let command = trash_command(&path)?;
    crate::shell::run_blocking_command(move || {
        let output = crate::shell::run_captured(command, std::time::Duration::from_secs(20))
            .map_err(|e| format!("Trash is unavailable: {e}. No permanent delete was attempted."))?;
        if output.timed_out {
            return Err("Move to Trash timed out. Check the folder and Trash before retrying; no permanent delete was attempted.".into());
        }
        if output.exit_code != Some(0) {
            return Err(format!("Move to Trash failed: {}. No permanent delete was attempted.", output.stderr.trim()));
        }
        Ok(())
    }).await
}

/// Delete a file, or a directory and all of its contents.
#[tauri::command]
pub fn delete_path(path: String) -> Result<(), String> {
    validate_path(&path)?;
    let p = Path::new(&path);
    let meta = fs::symlink_metadata(p).map_err(|e| e.to_string())?;
    if meta.is_dir() {
        fs::remove_dir_all(p).map_err(|e| e.to_string())
    } else {
        fs::remove_file(p).map_err(|e| e.to_string())
    }
}

/// One file of a reviewed multi-file change: the exact text the person
/// reviewed and the text to write. `expected: null` creates the file, which
/// must not exist yet, in a folder that does. `contents: null` removes the
/// file; Undo uses that for a file the change created.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangesetFile {
    path: String,
    expected: Option<String>,
    contents: Option<String>,
}

const CHANGESET_MAX_FILES: usize = 500;
const CHANGESET_MAX_FILE_BYTES: usize = 16 * 1024 * 1024;
const CHANGESET_MAX_TOTAL_BYTES: usize = 64 * 1024 * 1024;

fn changeset_temp(target: &Path, index: usize) -> Result<PathBuf, String> {
    let parent = target.parent().ok_or("a changed file has no folder")?;
    let name = target.file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    Ok(parent.join(format!(".{name}.glyph-{}-{nonce}-{index}.tmp", std::process::id())))
}

/// Write `bytes` beside `target` without touching it, with the target's
/// permissions when it has some (a new file keeps the default).
fn stage_file(target: &Path, bytes: &[u8], index: usize, permissions: Option<fs::Permissions>) -> Result<PathBuf, String> {
    let temp = changeset_temp(target, index)?;
    let result = (|| -> io::Result<()> {
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        match permissions {
            Some(permissions) => fs::set_permissions(&temp, permissions),
            None => Ok(()),
        }
    })();
    match result {
        Ok(()) => Ok(temp),
        Err(error) => {
            let _ = fs::remove_file(&temp);
            Err(format!("could not stage {}: {error}", target.display()))
        }
    }
}

enum ChangeKind {
    Replace(fs::Permissions),
    Create,
    Remove,
}

/// What a committed step did, so a later failure can put it back.
enum Done {
    Replaced,
    Created,
    Removed(PathBuf),
}

/// Move staged text to a new file's place without ever replacing one: the
/// name is reserved first (failing if anything holds it), then the staged
/// file is renamed over that empty placeholder.
fn create_from_staged(temp: &Path, target: &Path) -> io::Result<()> {
    fs::OpenOptions::new().write(true).create_new(true).open(target)?;
    if let Err(error) = fs::rename(temp, target) {
        let _ = fs::remove_file(target);
        return Err(error);
    }
    Ok(())
}

/// Validate and apply a reviewed changeset (Phase 10A §17-18). All or nothing:
/// - a changed or removed file must already exist inside `root` after
///   resolving symlinks, be a regular file, and still hold exactly `expected`;
///   a removed file must not be a link itself;
/// - a created file must not exist, and its folder must exist inside `root`;
/// - every file appears once, directly or through a link;
/// - new contents are staged as temporary files beside their targets first;
/// - only then are they moved into place in order, and removed files are set
///   aside, to be deleted only once every step has succeeded;
/// - if any step fails, the steps already taken are undone.
///
/// Returns the canonical paths that changed.
pub fn apply_changeset(root: &str, files: &[ChangesetFile]) -> Result<Vec<PathBuf>, String> {
    if files.is_empty() {
        return Ok(vec![]);
    }
    if files.len() > CHANGESET_MAX_FILES {
        return Err(format!("a change can touch at most {CHANGESET_MAX_FILES} files"));
    }
    let size = |f: &ChangesetFile| f.contents.as_ref().map_or(0, |c| c.len());
    let total: usize = files.iter().map(size).sum();
    if total > CHANGESET_MAX_TOTAL_BYTES || files.iter().any(|f| size(f) > CHANGESET_MAX_FILE_BYTES) {
        return Err("the change is too large to apply in one step".to_string());
    }
    let mut targets: Vec<(PathBuf, ChangeKind)> = Vec::with_capacity(files.len());
    for file in files {
        let (target, kind) = match (&file.expected, &file.contents) {
            (None, None) => return Err(format!("{} is neither created, changed nor removed", file.path)),
            (None, Some(_)) => {
                let candidate = scoped_destination_path(&file.path, root)?;
                let (Some(parent), Some(name)) = (candidate.parent(), candidate.file_name()) else {
                    return Err(format!("{} is not a file path", file.path));
                };
                // The nearest existing ancestor is inside the root; the
                // folder itself must exist, since no folders are made here.
                let parent = fs::canonicalize(parent)
                    .ok()
                    .filter(|p| p.is_dir())
                    .ok_or_else(|| format!("the folder for {} does not exist", file.path))?;
                let target = parent.join(name);
                if fs::symlink_metadata(&target).is_ok() {
                    return Err(format!("{} already exists; nothing was written", file.path));
                }
                (target, ChangeKind::Create)
            }
            (Some(expected), contents) => {
                if contents.is_none() {
                    let link = fs::symlink_metadata(&file.path).map_err(|e| format!("could not read {}: {e}", file.path))?;
                    if link.file_type().is_symlink() {
                        return Err(format!("{} is a link; only regular files are removed", file.path));
                    }
                }
                let target = scoped_existing_path(&file.path, root)?;
                let metadata = fs::metadata(&target).map_err(|e| e.to_string())?;
                if !metadata.is_file() {
                    return Err(format!("{} is not a regular file", file.path));
                }
                let current = fs::read(&target).map_err(|e| format!("could not read {}: {e}", file.path))?;
                if current != expected.as_bytes() {
                    return Err(format!("{} changed after it was reviewed; nothing was written", file.path));
                }
                let kind = if contents.is_some() { ChangeKind::Replace(metadata.permissions()) } else { ChangeKind::Remove };
                (target, kind)
            }
        };
        if targets.iter().any(|(seen, _)| seen == &target) {
            return Err(format!("{} appears twice in this change (directly or through a link)", file.path));
        }
        targets.push((target, kind));
    }
    let mut staged: Vec<Option<PathBuf>> = Vec::with_capacity(files.len());
    for (index, (file, (target, kind))) in files.iter().zip(&targets).enumerate() {
        let permissions = match kind {
            ChangeKind::Replace(permissions) => Some(permissions.clone()),
            ChangeKind::Create => None,
            ChangeKind::Remove => {
                staged.push(None);
                continue;
            }
        };
        let contents = file.contents.as_deref().unwrap_or_default();
        match stage_file(target, contents.as_bytes(), index, permissions) {
            Ok(temp) => staged.push(Some(temp)),
            Err(error) => {
                for temp in staged.iter().flatten() {
                    let _ = fs::remove_file(temp);
                }
                return Err(format!("{error}; nothing was written"));
            }
        }
    }
    let mut done: Vec<Done> = Vec::with_capacity(files.len());
    for index in 0..targets.len() {
        let (target, kind) = &targets[index];
        let step = match (kind, &staged[index]) {
            (ChangeKind::Replace(_), Some(temp)) => fs::rename(temp, target).map(|_| Done::Replaced).map_err(|e| e.to_string()),
            (ChangeKind::Create, Some(temp)) => create_from_staged(temp, target).map(|_| Done::Created).map_err(|e| {
                if e.kind() == io::ErrorKind::AlreadyExists { "it was created by something else meanwhile".to_string() } else { e.to_string() }
            }),
            (ChangeKind::Remove, None) => changeset_temp(target, 2 * files.len() + index)
                .and_then(|backup| fs::rename(target, &backup).map(|_| Done::Removed(backup)).map_err(|e| e.to_string())),
            _ => Err("internal changeset error".to_string()),
        };
        match step {
            Ok(step) => done.push(step),
            Err(error) => {
                let mut unrestored = Vec::new();
                for (earlier, step) in done.iter().enumerate().rev() {
                    let (target, kind) = &targets[earlier];
                    let restored = match (step, kind) {
                        (Done::Replaced, ChangeKind::Replace(permissions)) => {
                            let expected = files[earlier].expected.as_deref().unwrap_or_default();
                            stage_file(target, expected.as_bytes(), files.len() + earlier, Some(permissions.clone()))
                                .and_then(|temp| fs::rename(&temp, target).map_err(|e| { let _ = fs::remove_file(&temp); e.to_string() }))
                        }
                        (Done::Created, _) => fs::remove_file(target).map_err(|e| e.to_string()),
                        (Done::Removed(backup), _) => fs::rename(backup, target).map_err(|e| e.to_string()),
                        _ => Err("internal changeset error".to_string()),
                    };
                    if restored.is_err() {
                        unrestored.push(files[earlier].path.clone());
                    }
                }
                for temp in staged[index..].iter().flatten() {
                    let _ = fs::remove_file(temp);
                }
                return Err(if unrestored.is_empty() {
                    format!("could not change {}: {error}; every file was put back as it was", files[index].path)
                } else {
                    format!("could not change {}: {error}; these files need checking: {}", files[index].path, unrestored.join(", "))
                });
            }
        }
    }
    for step in &done {
        if let Done::Removed(backup) = step {
            let _ = fs::remove_file(backup);
        }
    }
    Ok(targets.into_iter().map(|(target, _)| target).collect())
}

#[tauri::command]
pub async fn apply_changeset_scoped(root: String, files: Vec<ChangesetFile>) -> Result<Vec<String>, String> {
    crate::shell::run_blocking_command(move || {
        apply_changeset(&root, &files).map(|paths| paths.into_iter().map(|p| p.to_string_lossy().into_owned()).collect())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::{apply_changeset, copy_path_impl as copy_path, read_data_url, read_file_scoped, write_new_file_scoped, ChangesetFile};
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn scratch(name: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("husk-fs-{name}-{}-{nonce}", std::process::id()))
    }

    #[test]
    fn data_url_reads_within_the_limit_and_refuses_larger_files() {
        let dir = scratch("data-url");
        fs::create_dir_all(&dir).unwrap();
        let image = dir.join("wall.avif");
        fs::write(&image, [1u8, 2, 3, 4]).unwrap();
        let path = image.to_string_lossy().into_owned();

        assert_eq!(read_data_url(&path, None).unwrap(), "data:image/avif;base64,AQIDBA==");
        assert_eq!(read_data_url(&path, Some(4)).unwrap(), "data:image/avif;base64,AQIDBA==");
        let refused = read_data_url(&path, Some(3)).unwrap_err();
        assert!(refused.starts_with("File is too large"), "{refused}");

        let missing = read_data_url(&dir.join("gone.png").to_string_lossy(), Some(10)).unwrap_err();
        assert!(missing.contains("os error 2"), "{missing}");
        assert!(read_data_url("relative.png", None).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn file_properties_distinguish_files_directories_and_links() {
        let dir = scratch("properties");
        fs::create_dir(&dir).unwrap();
        let file = dir.join("empty");
        fs::write(&file, []).unwrap();
        assert_eq!(
            super::local_properties(file.to_str().unwrap())
                .unwrap()
                .size,
            Some(0)
        );
        assert_eq!(
            super::local_properties(dir.to_str().unwrap()).unwrap().size,
            None
        );
        assert!(super::local_properties("../empty").is_err());
        #[cfg(unix)]
        {
            let link = dir.join("link");
            std::os::unix::fs::symlink("missing", &link).unwrap();
            let props = super::local_properties(link.to_str().unwrap()).unwrap();
            assert_eq!(props.link_target.as_deref(), Some("missing"));
            assert_eq!(props.size, None);
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn scoped_reads_refuse_partial_or_invalid_text_and_creates_never_overwrite() {
        let root = scratch("bounded-read");
        fs::create_dir_all(&root).unwrap();
        let path = root.join("file.txt").to_string_lossy().to_string();
        let scope = root.to_string_lossy().to_string();
        fs::write(&path, "original").unwrap();
        assert!(read_file_scoped(path.clone(), scope.clone(), Some(3))
            .unwrap_err()
            .contains("no partial content"));
        assert_eq!(
            read_file_scoped(path.clone(), scope.clone(), Some(8)).unwrap(),
            "original"
        );
        assert!(write_new_file_scoped(path.clone(), "replacement".into(), scope.clone()).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "original");
        fs::write(&path, [0xff]).unwrap();
        assert!(read_file_scoped(path, scope, None).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn scoped_operations_refuse_file_and_directory_symlink_escapes() {
        use std::os::unix::fs::symlink;
        let root = scratch("symlink-scope");
        let workspace = root.join("workspace");
        let outside = root.join("outside");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.txt"), "private").unwrap();
        symlink(outside.join("secret.txt"), workspace.join("file-link")).unwrap();
        symlink(&outside, workspace.join("dir-link")).unwrap();
        let scope = workspace.to_string_lossy().to_string();
        for relative in ["file-link", "dir-link/secret.txt"] {
            assert!(read_file_scoped(
                workspace.join(relative).to_string_lossy().to_string(),
                scope.clone(),
                None
            )
            .unwrap_err()
            .contains("outside"));
        }
        assert!(super::read_dir_scoped(
            workspace.join("dir-link").to_string_lossy().to_string(),
            scope.clone()
        )
        .is_err());
        assert!(write_new_file_scoped(
            workspace
                .join("dir-link/new.txt")
                .to_string_lossy()
                .to_string(),
            "new".into(),
            scope
        )
        .is_err());
        assert!(!outside.join("new.txt").exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn copies_a_directory_tree_without_overwriting() {
        let root = scratch("copy-tree");
        let source = root.join("source");
        let destination = root.join("destination");
        fs::create_dir_all(source.join("nested")).unwrap();
        fs::write(source.join("note.md"), "hello").unwrap();
        fs::write(source.join("nested").join("todo.txt"), "ship it").unwrap();

        copy_path(
            source.to_string_lossy().to_string(),
            destination.to_string_lossy().to_string(),
        )
        .unwrap();

        assert_eq!(
            fs::read_to_string(destination.join("note.md")).unwrap(),
            "hello"
        );
        assert_eq!(
            fs::read_to_string(destination.join("nested").join("todo.txt")).unwrap(),
            "ship it"
        );
        assert!(copy_path(
            source.to_string_lossy().to_string(),
            destination.to_string_lossy().to_string(),
        )
        .unwrap_err()
        .contains("already exists"));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn refuses_to_copy_a_directory_into_itself() {
        let root = scratch("copy-self");
        let source = root.join("source");
        fs::create_dir_all(&source).unwrap();
        let destination = source.join("source");

        let error = copy_path(
            source.to_string_lossy().to_string(),
            destination.to_string_lossy().to_string(),
        )
        .unwrap_err();

        assert_eq!(error, "cannot copy a folder into itself");
        assert!(!destination.exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn path_validation_allows_double_dot_names_but_not_traversal() {
        let root = scratch("path-validation");
        let double_dot_name = root.join("project..backup").join("file");
        let traversal = root.join("project").join("..").join("secret");
        let nul_name = root.join("null\0name");

        assert!(super::validate_path(&double_dot_name.to_string_lossy()).is_ok());
        assert!(super::validate_path(&traversal.to_string_lossy()).is_err());
        assert!(super::validate_path("relative/file").is_err());
        assert!(super::validate_path(&nul_name.to_string_lossy()).is_err());
    }

    #[test]
    fn creates_never_replace_existing_files_or_merge_directories() {
        let root = scratch("exclusive-create");
        fs::create_dir(&root).unwrap();
        let file = root.join("existing..txt");
        fs::write(&file, "keep me").unwrap();
        assert!(super::create_file(file.to_string_lossy().into()).is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "keep me");
        assert!(super::create_dir(root.to_string_lossy().into()).is_err());
        super::create_file(root.join("new.txt").to_string_lossy().into()).unwrap();
        super::create_dir(root.join("new-dir").to_string_lossy().into()).unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(any(target_os = "macos", target_os = "linux", target_os = "windows"))]
    #[test]
    fn concurrent_renames_have_exactly_one_winner_and_preserve_loser() {
        let root = scratch("exclusive-rename");
        fs::create_dir(&root).unwrap();
        let first = root.join("first");
        let second = root.join("second");
        let destination = root.join("destination");
        fs::write(&first, "first").unwrap();
        fs::write(&second, "second").unwrap();
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(3));
        let handles = [&first, &second].map(|source| {
            let source = source.clone();
            let destination = destination.clone();
            let barrier = barrier.clone();
            std::thread::spawn(move || {
                barrier.wait();
                super::rename_without_replace(&source, &destination)
            })
        });
        barrier.wait();
        let successes = handles
            .into_iter()
            .filter_map(|handle| handle.join().unwrap().ok())
            .count();
        assert_eq!(successes, 1);
        assert_eq!(first.exists() as u8 + second.exists() as u8, 1);
        let winner = fs::read_to_string(&destination).unwrap();
        let loser = fs::read_to_string(if first.exists() { &first } else { &second }).unwrap();
        assert_ne!(winner, loser);
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn broken_symlink_destinations_are_never_replaced() {
        use std::os::unix::fs::symlink;
        let root = scratch("broken-link");
        fs::create_dir(&root).unwrap();
        let source = root.join("source");
        let destination = root.join("destination");
        let absent = root.join("absent");
        fs::write(&source, "source").unwrap();
        symlink(&absent, &destination).unwrap();
        assert!(super::create_file(destination.to_string_lossy().into()).is_err());
        assert!(super::rename_path(
            source.to_string_lossy().into(),
            destination.to_string_lossy().into()
        )
        .is_err());
        assert!(copy_path(
            source.to_string_lossy().into(),
            destination.to_string_lossy().into()
        )
        .is_err());
        assert_eq!(fs::read_link(&destination).unwrap(), absent);
        assert_eq!(fs::read_to_string(&source).unwrap(), "source");
        assert!(!absent.exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn copy_refuses_self_copy_through_a_parent_symlink() {
        use std::os::unix::fs::symlink;
        let root = scratch("alias-copy");
        let source = root.join("source");
        let alias = root.join("alias");
        fs::create_dir_all(&source).unwrap();
        symlink(&source, &alias).unwrap();
        assert!(copy_path(
            source.to_string_lossy().into(),
            alias.join("child").to_string_lossy().into()
        )
        .is_err());
        assert!(!source.join("child").exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_destination_created_after_preflight_is_never_cleaned_up() {
        let root = scratch("copy-collision");
        let source = root.join("source");
        let destination = root.join("destination");
        fs::create_dir_all(&source).unwrap();
        fs::write(source.join("source.txt"), "source").unwrap();
        // Simulate another writer winning after copy_path's destination check.
        fs::create_dir(&destination).unwrap();
        fs::write(destination.join("other-writer.txt"), "keep me").unwrap();
        let error = super::copy_preserving_destination(&source, &destination).unwrap_err();
        assert!(error.contains("no destination was deleted"));
        assert_eq!(
            fs::read_to_string(destination.join("other-writer.txt")).unwrap(),
            "keep me"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn listing_preserves_link_names_and_refuses_lossy_names() {
        use std::ffi::OsString;
        use std::os::unix::ffi::OsStringExt;
        use std::os::unix::fs::symlink;
        let root = scratch("listing");
        fs::create_dir(&root).unwrap();
        let link = root.join("a link -> target\nname");
        symlink(root.join("missing"), &link).unwrap();
        let entries = super::read_dir_entries(&root).unwrap();
        assert_eq!(entries[0].name, "a link -> target\nname");
        assert!(entries[0].is_symlink);
        // APFS does not permit non-UTF-8 filenames, so exercise conversion
        // directly rather than depending on the temporary filesystem format.
        assert!(super::exact_file_name(OsString::from_vec(vec![0xff]))
            .unwrap_err()
            .contains("non-UTF-8"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn trash_refuses_root_and_home_without_starting_any_process() {
        assert!(super::trash_command("/").is_err());
        assert!(super::trash_command(&super::home_dir()).is_err());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn trash_passes_paths_as_arguments_never_script_source() {
        let path = "/tmp/a 'quoted' file; $(touch nope)\n.txt";
        let command = super::trash_command(path).unwrap();
        assert_eq!(command.get_program(), "/usr/bin/osascript");
        let args: Vec<_> = command.get_args().collect();
        assert_eq!(args.last().unwrap(), &path);
        assert_eq!(args[3], super::TRASH_SCRIPT);
        assert!(!super::TRASH_SCRIPT.contains(path));
        assert!(super::TRASH_SCRIPT.contains("trashItemAtURL"));
    }

    #[test]
    fn changeset_applies_all_files_or_none() {
        let root = scratch("changeset");
        fs::create_dir_all(root.join("src")).unwrap();
        let a = root.join("src/a.ts");
        let b = root.join("src/b.ts");
        fs::write(&a, "let a = 1;\n").unwrap();
        fs::write(&b, "let b = 2;\r\n").unwrap();
        let r = root.to_string_lossy().to_string();
        let file = |p: &Path, expected: &str, contents: &str| ChangesetFile { path: p.to_string_lossy().into(), expected: Some(expected.into()), contents: Some(contents.into()) };

        // Stale review: b changed meanwhile, so neither file is written.
        let stale = apply_changeset(&r, &[file(&a, "let a = 1;\n", "let x = 1;\n"), file(&b, "let b = 3;\r\n", "let y = 2;\r\n")]);
        assert!(stale.unwrap_err().contains("changed after it was reviewed"));
        assert_eq!(fs::read_to_string(&a).unwrap(), "let a = 1;\n");

        let done = apply_changeset(&r, &[file(&a, "let a = 1;\n", "let x = 1;\n"), file(&b, "let b = 2;\r\n", "let y = 2;\r\n")]).unwrap();
        assert_eq!(done.len(), 2);
        assert_eq!(fs::read_to_string(&a).unwrap(), "let x = 1;\n");
        assert_eq!(fs::read_to_string(&b).unwrap(), "let y = 2;\r\n");
        // No staging files are left behind.
        let leftovers: Vec<_> = fs::read_dir(root.join("src")).unwrap().filter_map(|e| e.ok()).filter(|e| e.file_name().to_string_lossy().ends_with(".tmp")).collect();
        assert!(leftovers.is_empty());

        // The same file twice (here through a link) is refused.
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&a, root.join("src/alias.ts")).unwrap();
            let twice = apply_changeset(&r, &[file(&a, "let x = 1;\n", "1"), file(&root.join("src/alias.ts"), "let x = 1;\n", "2")]);
            assert!(twice.unwrap_err().contains("appears twice"));
        }
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn changeset_refuses_symlink_escapes_and_keeps_permissions() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let root = scratch("changeset-scope");
        let outside = scratch("changeset-outside");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();
        let secret = outside.join("secret.txt");
        fs::write(&secret, "keep").unwrap();
        symlink(&outside, root.join("link")).unwrap();
        let r = root.to_string_lossy().to_string();
        let escape = ChangesetFile { path: root.join("link/secret.txt").to_string_lossy().into(), expected: Some("keep".into()), contents: Some("gone".into()) };
        assert!(apply_changeset(&r, &[escape]).is_err());
        assert_eq!(fs::read_to_string(&secret).unwrap(), "keep");

        let script = root.join("run.sh");
        fs::write(&script, "echo 1\n").unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        let edit = ChangesetFile { path: script.to_string_lossy().into(), expected: Some("echo 1\n".into()), contents: Some("echo 2\n".into()) };
        apply_changeset(&r, &[edit]).unwrap();
        assert_eq!(fs::metadata(&script).unwrap().permissions().mode() & 0o777, 0o755);
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }

    fn change(p: &Path, expected: Option<&str>, contents: Option<&str>) -> ChangesetFile {
        ChangesetFile { path: p.to_string_lossy().into(), expected: expected.map(Into::into), contents: contents.map(Into::into) }
    }

    #[test]
    fn changeset_creates_and_removes_files_without_replacing_any() {
        let root = scratch("changeset-create");
        fs::create_dir_all(root.join("src")).unwrap();
        let a = root.join("src/a.ts");
        let created = root.join("src/new.ts");
        fs::write(&a, "a\n").unwrap();
        let r = root.to_string_lossy().to_string();

        let done = apply_changeset(&r, &[change(&a, Some("a\n"), Some("b\n")), change(&created, None, Some("new\n"))]).unwrap();
        assert_eq!(done.len(), 2);
        assert_eq!(fs::read_to_string(&a).unwrap(), "b\n");
        assert_eq!(fs::read_to_string(&created).unwrap(), "new\n");

        // A file that exists, a missing folder, a path outside the root, and
        // a change that neither writes nor removes are all refused whole.
        let exists = apply_changeset(&r, &[change(&a, Some("b\n"), Some("c\n")), change(&created, None, Some("again\n"))]);
        assert!(exists.unwrap_err().contains("already exists"));
        assert_eq!(fs::read_to_string(&a).unwrap(), "b\n");
        assert!(apply_changeset(&r, &[change(&root.join("missing/x.ts"), None, Some("x"))]).unwrap_err().contains("does not exist"));
        assert!(apply_changeset(&r, &[change(&root.join("../outside.ts"), None, Some("x"))]).is_err());
        assert!(apply_changeset(&r, &[change(&a, None, None)]).is_err());

        // Removing needs the reviewed text, and Undo of the change above
        // removes the created file and restores the other in one step.
        assert!(apply_changeset(&r, &[change(&created, Some("stale\n"), None)]).unwrap_err().contains("changed after it was reviewed"));
        apply_changeset(&r, &[change(&a, Some("b\n"), Some("a\n")), change(&created, Some("new\n"), None)]).unwrap();
        assert_eq!(fs::read_to_string(&a).unwrap(), "a\n");
        assert!(!created.exists());
        let leftovers: Vec<_> = fs::read_dir(root.join("src")).unwrap().filter_map(|e| e.ok()).filter(|e| e.file_name().to_string_lossy().ends_with(".tmp")).collect();
        assert!(leftovers.is_empty());

        #[cfg(unix)]
        {
            let link = root.join("src/link.ts");
            std::os::unix::fs::symlink(&a, &link).unwrap();
            assert!(apply_changeset(&r, &[change(&link, Some("a\n"), None)]).unwrap_err().contains("is a link"));
            assert!(a.exists());
        }
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn changeset_puts_earlier_steps_back_when_a_later_one_fails() {
        use std::os::unix::fs::PermissionsExt;
        let root = scratch("changeset-rollback");
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("locked")).unwrap();
        let a = root.join("src/a.ts");
        let created = root.join("src/new.ts");
        let kept = root.join("locked/b.ts");
        fs::write(&a, "a\n").unwrap();
        fs::write(&kept, "b\n").unwrap();
        // Removing from a read-only folder fails only when that step runs,
        // after a.ts was replaced and new.ts created.
        fs::set_permissions(root.join("locked"), fs::Permissions::from_mode(0o555)).unwrap();
        let r = root.to_string_lossy().to_string();
        let error = apply_changeset(&r, &[change(&a, Some("a\n"), Some("x\n")), change(&created, None, Some("new\n")), change(&kept, Some("b\n"), None)]).unwrap_err();
        fs::set_permissions(root.join("locked"), fs::Permissions::from_mode(0o755)).unwrap();
        assert!(error.contains("every file was put back"), "{error}");
        assert_eq!(fs::read_to_string(&a).unwrap(), "a\n");
        assert!(!created.exists());
        assert_eq!(fs::read_to_string(&kept).unwrap(), "b\n");
        let _ = fs::remove_dir_all(&root);
    }
}
