//! Checkpoints (Phase 10B §3). A checkpoint is a snapshot of a repository's
//! working tree: tracked changes, and untracked files that are not ignored.
//! Taking one changes nothing the person works with: not the working tree,
//! the index, HEAD, any branch or the stash list. The snapshot is built in a
//! private copy of the index and kept as a commit under
//! `refs/glyph/checkpoints/`, so `git gc` keeps it and pushing branches or
//! tags never sends it.
//!
//! Restoring writes only the paths the person chose, through Git itself, so
//! filters such as end-of-line conversion and LFS apply as for any checkout.
//! It first takes an automatic checkpoint of the current state, so a restore
//! can always be undone.

use crate::shell::{resolve_configured_program, run_blocking_command, run_captured};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const REF_PREFIX: &str = "refs/glyph/checkpoints/";
const MAX_LABEL: usize = 200;
const MAX_AUTOMATIC: usize = 30;
const MAX_LISTED: usize = 200;
const MAX_UNTRACKED_FILES: usize = 5_000;
const MAX_UNTRACKED_BYTES: u64 = 256 * 1024 * 1024;
const MAX_PATHS: usize = 2_000;
const TIMEOUT: Duration = Duration::from_secs(60);
const LINKS: &str = "Links and submodules are restored with Git in the terminal.";

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct CheckpointInfo {
    /// `auto/<ms>-<hex>` or `manual/<ms>-<hex>`.
    pub id: String,
    pub oid: String,
    pub label: String,
    /// Unix seconds.
    pub at: i64,
    pub automatic: bool,
    /// Files that differed from HEAD when it was taken.
    pub files: usize,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct CheckpointChange {
    pub path: String,
    /// From the checkpoint to now: `modified`, `created` (exists now, not in
    /// the checkpoint; restoring removes it) or `deleted` (in the checkpoint,
    /// gone now; restoring brings it back).
    pub status: &'static str,
    pub binary: bool,
    /// Why this path cannot be restored here, if it cannot.
    pub blocked: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct RestoreResult {
    pub restored: Vec<String>,
    pub removed: Vec<String>,
    /// The automatic checkpoint taken just before, to undo the restore.
    pub before: CheckpointInfo,
}

struct Repo {
    program: PathBuf,
    root: PathBuf,
}

/// A private, owner-only temporary directory for the snapshot index. Its path
/// is generated here, never supplied through IPC.
struct PrivateDir(PathBuf);
impl Drop for PrivateDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
impl PrivateDir {
    fn new() -> Result<Self, String> {
        static SEQUENCE: AtomicU64 = AtomicU64::new(0);
        for _ in 0..10 {
            let dir = std::env::temp_dir().join(format!(
                "glyph-checkpoint-{}-{}-{}",
                std::process::id(),
                now_nanos(),
                SEQUENCE.fetch_add(1, Ordering::Relaxed)
            ));
            let mut builder = fs::DirBuilder::new();
            #[cfg(unix)]
            {
                use std::os::unix::fs::DirBuilderExt;
                builder.mode(0o700);
            }
            match builder.create(&dir) {
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error.to_string()),
                Ok(()) => return Ok(Self(dir)),
            }
        }
        Err("Could not allocate a private folder for the checkpoint.".into())
    }
}

fn now_nanos() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

fn is_oid(value: &str) -> bool {
    (value.len() == 40 || value.len() == 64) && value.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

fn validate_id(id: &str) -> Result<(), String> {
    let (kind, rest) = id.split_once('/').ok_or("Unknown checkpoint.")?;
    let (stamp, suffix) = rest.split_once('-').ok_or("Unknown checkpoint.")?;
    let valid = matches!(kind, "auto" | "manual")
        && (10..=16).contains(&stamp.len())
        && stamp.bytes().all(|b| b.is_ascii_digit())
        && suffix.len() == 6
        && suffix.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase());
    if valid { Ok(()) } else { Err("Unknown checkpoint.".into()) }
}

/// A repository-relative path that names a file inside the work tree.
fn validate_path(path: &str) -> Result<(), String> {
    let bad = path.is_empty()
        || path.len() > 4096
        || path.chars().any(char::is_control)
        || path.starts_with('/')
        || path.contains('\\')
        || Path::new(path).components().any(|c| !matches!(c, Component::Normal(_)))
        || path.split('/').any(|part| part == ".git" || part.eq_ignore_ascii_case(".git"));
    if bad { Err(format!("Glyph cannot restore this path: {}", path.chars().take(200).collect::<String>())) } else { Ok(()) }
}

/// The automatic checkpoint taken before restoring from `label`. Restoring
/// from one of those is undoing a restore, and says so instead of nesting.
fn restore_label(label: &str) -> String {
    let inner = |prefix: &str| label.strip_prefix(prefix).and_then(|rest| rest.strip_suffix('\u{201d}'));
    if let Some(original) = inner("Before restoring \u{201c}") {
        format!("Before undoing the restore of \u{201c}{original}\u{201d}")
    } else if let Some(original) = inner("Before undoing the restore of \u{201c}") {
        format!("Before restoring \u{201c}{original}\u{201d}")
    } else {
        format!("Before restoring \u{201c}{label}\u{201d}")
    }
}

fn clean_label(label: &str) -> String {
    let flat: String = label.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let flat = flat.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut text: String = flat.chars().take(MAX_LABEL).collect();
    if text.is_empty() {
        text.push_str("Checkpoint");
    }
    text
}

impl Repo {
    fn open(program: PathBuf, cwd: &str) -> Result<Self, String> {
        let dir = fs::canonicalize(cwd).map_err(|_| "Folder not found.".to_string())?;
        if !dir.is_dir() {
            return Err("Folder not found.".into());
        }
        let probe = Self { program, root: dir };
        let top = probe.run(&["rev-parse", "--show-toplevel"], None, &[])
            .map_err(|_| "This folder is not inside a Git repository.".to_string())?;
        let root = fs::canonicalize(top.trim()).map_err(|e| e.to_string())?;
        Ok(Self { program: probe.program, root })
    }

    fn command(&self, args: &[&str], index: Option<&Path>, env: &[(&str, &str)]) -> Command {
        let mut command = Command::new(&self.program);
        // As in git_patch: no inherited GIT_* may point this at another
        // repository, index or configuration, and no hook or fsmonitor runs.
        for (name, _) in std::env::vars_os() {
            if name.to_string_lossy().starts_with("GIT_") {
                command.env_remove(name);
            }
        }
        command
            .current_dir(&self.root)
            .env("GIT_OPTIONAL_LOCKS", "0")
            .env("GIT_TERMINAL_PROMPT", "0")
            .args(["--no-pager", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"])
            .args(args);
        #[cfg(test)]
        command.env("GIT_CONFIG_NOSYSTEM", "1").env("GIT_CONFIG_GLOBAL", "/dev/null");
        if let Some(index) = index {
            command.env("GIT_INDEX_FILE", index);
        }
        for (name, value) in env {
            command.env(name, value);
        }
        command
    }

    fn run(&self, args: &[&str], index: Option<&Path>, env: &[(&str, &str)]) -> Result<String, String> {
        let out = run_captured(self.command(args, index, env), TIMEOUT)?;
        if out.timed_out || out.exit_code.is_none() {
            return Err("Git timed out. Nothing in your work was changed.".into());
        }
        if out.exit_code != Some(0) {
            let message = out.stderr.trim();
            return Err(if message.is_empty() { "Git could not complete the checkpoint.".into() } else { message.chars().take(2000).collect() });
        }
        if out.truncated {
            return Err("Git returned more than Glyph can read for a checkpoint.".into());
        }
        Ok(out.stdout)
    }

    fn head(&self) -> Option<String> {
        self.run(&["rev-parse", "--verify", "-q", "HEAD^{commit}"], None, &[])
            .ok()
            .map(|out| out.trim().to_string())
            .filter(|oid| is_oid(oid))
    }

    fn empty_tree(&self) -> Result<String, String> {
        // stdin is closed, so this hashes an empty tree in the repository's
        // own object format (SHA-1 or SHA-256).
        let tree = self.run(&["hash-object", "-t", "tree", "--stdin"], None, &[])?.trim().to_string();
        if is_oid(&tree) { Ok(tree) } else { Err("Git returned an invalid tree.".into()) }
    }

    /// Untracked files that are not ignored would all be copied into the
    /// object store. Refuse a folder that would make that slow or huge.
    fn check_untracked(&self) -> Result<(), String> {
        let out = run_captured(self.command(&["ls-files", "--others", "--exclude-standard", "-z"], None, &[]), TIMEOUT)?;
        if out.timed_out || out.exit_code != Some(0) {
            return Err("Git could not list untracked files.".into());
        }
        let paths: Vec<&str> = out.stdout.split('\0').filter(|p| !p.is_empty()).collect();
        if out.truncated || paths.len() > MAX_UNTRACKED_FILES {
            return Err(format!("There are too many untracked files that are not ignored (Glyph takes at most {MAX_UNTRACKED_FILES}). Add them to .gitignore or commit them before taking a checkpoint."));
        }
        let mut bytes = 0u64;
        for path in paths {
            if let Ok(meta) = fs::symlink_metadata(self.root.join(path)) {
                if meta.is_file() {
                    bytes += meta.len();
                }
            }
            if bytes > MAX_UNTRACKED_BYTES {
                return Err("Untracked files that are not ignored add up to more than 256 MB. Add large files to .gitignore before taking a checkpoint.".into());
            }
        }
        Ok(())
    }

    /// The working tree as a tree object, built in a private index.
    fn snapshot_tree(&self) -> Result<String, String> {
        self.check_untracked()?;
        let dir = PrivateDir::new()?;
        let index = dir.0.join("index");
        // Start from a copy of the real index, so only changed files are
        // hashed; fall back to HEAD if the copy cannot be used (for example a
        // split index).
        let real = match self.run(&["rev-parse", "--path-format=absolute", "--git-path", "index"], None, &[]) {
            Ok(path) => PathBuf::from(path.trim()),
            // Git before 2.31: the path is relative to the work tree.
            Err(_) => self.root.join(self.run(&["rev-parse", "--git-path", "index"], None, &[])?.trim()),
        };
        let built = fs::copy(&real, &index).is_ok()
            && self.run(&["add", "-A", "--", "."], Some(&index), &[]).is_ok();
        if !built {
            let _ = fs::remove_file(&index);
            match self.head() {
                Some(head) => self.run(&["read-tree", &head], Some(&index), &[])?,
                None => self.run(&["read-tree", "--empty"], Some(&index), &[])?,
            };
            self.run(&["add", "-A", "--", "."], Some(&index), &[])?;
        }
        let tree = self.run(&["write-tree"], Some(&index), &[])?.trim().to_string();
        if is_oid(&tree) { Ok(tree) } else { Err("Git returned an invalid tree.".into()) }
    }

    fn count_changes(&self, from: &str, to: &str) -> Result<usize, String> {
        let out = self.run(&["diff-tree", "-r", "--no-renames", "--name-only", "-z", from, to], None, &[])?;
        Ok(out.split('\0').filter(|p| !p.is_empty()).count())
    }

    fn create(&self, label: &str, automatic: bool) -> Result<CheckpointInfo, String> {
        let label = clean_label(label);
        let tree = self.snapshot_tree()?;
        let head = self.head();
        let base = match &head {
            Some(head) => format!("{head}^{{tree}}"),
            None => self.empty_tree()?,
        };
        let files = self.count_changes(&base, &tree)?;
        let kind = if automatic { "auto" } else { "manual" };
        let message = format!("{label}\n\nGlyph-Checkpoint: {kind}\nGlyph-Files: {files}\n");
        let mut args = vec!["commit-tree", "--no-gpg-sign", tree.as_str(), "-m", message.as_str()];
        if let Some(head) = &head {
            args.extend(["-p", head.as_str()]);
        }
        // A neutral identity: a checkpoint is not the person's commit, and
        // it must not fail where no identity is configured.
        let identity = [
            ("GIT_AUTHOR_NAME", "Glyph checkpoint"),
            ("GIT_AUTHOR_EMAIL", "checkpoint@glyph.invalid"),
            ("GIT_COMMITTER_NAME", "Glyph checkpoint"),
            ("GIT_COMMITTER_EMAIL", "checkpoint@glyph.invalid"),
        ];
        let oid = self.run(&args, None, &identity)?.trim().to_string();
        if !is_oid(&oid) {
            return Err("Git returned an invalid checkpoint.".into());
        }
        static SEQUENCE: AtomicU64 = AtomicU64::new(0);
        let millis = now_nanos() / 1_000_000;
        let mix = (now_nanos() as u64) ^ ((std::process::id() as u64) << 20) ^ (SEQUENCE.fetch_add(1, Ordering::Relaxed) << 8);
        let id = format!("{kind}/{millis}-{:06x}", mix & 0xff_ffff);
        let reference = format!("{REF_PREFIX}{id}");
        // An empty old value: the reference must not exist yet.
        self.run(&["update-ref", "-m", "Glyph checkpoint", &reference, &oid, ""], None, &[])?;
        if automatic {
            self.prune_automatic()?;
        }
        Ok(CheckpointInfo { id, oid, label, at: (millis / 1000) as i64, automatic, files })
    }

    fn list(&self) -> Result<Vec<CheckpointInfo>, String> {
        let format = "--format=%(refname)%00%(objectname)%00%(creatordate:unix)%00%(contents:subject)%00%(contents:body)%00%1e";
        let out = self.run(&["for-each-ref", format, REF_PREFIX], None, &[])?;
        let mut list = Vec::new();
        for record in out.split('\u{1e}') {
            let record = record.trim_start_matches('\n');
            if record.is_empty() {
                continue;
            }
            let fields: Vec<&str> = record.split('\0').collect();
            if fields.len() < 5 {
                continue;
            }
            let Some(id) = fields[0].strip_prefix(REF_PREFIX) else { continue };
            if validate_id(id).is_err() || !is_oid(fields[1]) {
                continue;
            }
            let files = fields[4]
                .lines()
                .find_map(|line| line.strip_prefix("Glyph-Files: "))
                .and_then(|n| n.trim().parse().ok())
                .unwrap_or(0);
            list.push(CheckpointInfo {
                id: id.to_string(),
                oid: fields[1].to_string(),
                label: clean_label(fields[3]),
                at: fields[2].trim().parse().unwrap_or(0),
                automatic: id.starts_with("auto/"),
                files,
            });
        }
        // Newest first, by the time in the id: commit dates have only
        // second resolution, and pruning must never take a newer one.
        let millis = |c: &CheckpointInfo| -> u128 { c.id.split_once('/').and_then(|(_, rest)| rest.split_once('-')).and_then(|(ms, _)| ms.parse().ok()).unwrap_or(0) };
        list.sort_by(|a, b| millis(b).cmp(&millis(a)).then_with(|| b.id.cmp(&a.id)));
        list.truncate(MAX_LISTED);
        Ok(list)
    }

    fn prune_automatic(&self) -> Result<(), String> {
        let automatic: Vec<CheckpointInfo> = self.list()?.into_iter().filter(|c| c.automatic).collect();
        for old in automatic.iter().skip(MAX_AUTOMATIC) {
            let reference = format!("{REF_PREFIX}{}", old.id);
            self.run(&["update-ref", "-d", &reference, &old.oid], None, &[])?;
        }
        Ok(())
    }

    fn resolve(&self, id: &str) -> Result<CheckpointInfo, String> {
        validate_id(id)?;
        self.list()?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| "That checkpoint no longer exists.".to_string())
    }

    fn delete(&self, id: &str) -> Result<(), String> {
        let checkpoint = self.resolve(id)?;
        let reference = format!("{REF_PREFIX}{}", checkpoint.id);
        self.run(&["update-ref", "-d", &reference, &checkpoint.oid], None, &[])?;
        Ok(())
    }

    /// Entries of `tree` at `paths`: path → (mode, object).
    fn entries(&self, tree: &str, paths: &[String]) -> Result<BTreeMap<String, String>, String> {
        let mut found = BTreeMap::new();
        for chunk in paths.chunks(200) {
            let mut args = vec!["ls-tree", "-z", "--full-tree", tree, "--"];
            args.extend(chunk.iter().map(String::as_str));
            let out = self.run(&args, None, &[])?;
            for entry in out.split('\0').filter(|e| !e.is_empty()) {
                let Some((meta, path)) = entry.split_once('\t') else { continue };
                let mode = meta.split(' ').next().unwrap_or("").to_string();
                found.insert(path.to_string(), mode);
            }
        }
        Ok(found)
    }

    fn changes(&self, id: &str) -> Result<Vec<CheckpointChange>, String> {
        let checkpoint = self.resolve(id)?;
        let now = self.snapshot_tree()?;
        let from = format!("{}^{{tree}}", checkpoint.oid);
        let raw = self.run(&["diff-tree", "-r", "--no-renames", "--raw", "-z", &from, &now], None, &[])?;
        let numstat = self.run(&["diff-tree", "-r", "--no-renames", "--numstat", "-z", &from, &now], None, &[])?;
        let binary: BTreeSet<String> = numstat
            .split('\0')
            .filter_map(|record| {
                let mut parts = record.splitn(3, '\t');
                let (added, deleted, path) = (parts.next()?, parts.next()?, parts.next()?);
                (added == "-" && deleted == "-").then(|| path.to_string())
            })
            .collect();
        let mut changes = Vec::new();
        let mut fields = raw.split('\0').filter(|f| !f.is_empty());
        while let (Some(meta), Some(path)) = (fields.next(), fields.next()) {
            let parts: Vec<&str> = meta.trim_start_matches(':').split(' ').collect();
            if parts.len() < 5 {
                continue;
            }
            let (old_mode, new_mode, status) = (parts[0], parts[1], parts[4]);
            let status = match status.chars().next() {
                Some('A') => "created",
                Some('D') => "deleted",
                _ => "modified",
            };
            let special = |mode: &str| mode == "160000" || mode == "120000";
            let blocked = if special(old_mode) || special(new_mode) { Some(LINKS.to_string()) } else { self.obstacle(path) };
            changes.push(CheckpointChange { path: path.to_string(), status, binary: binary.contains(path), blocked });
            if changes.len() >= MAX_PATHS {
                break;
            }
        }
        Ok(changes)
    }

    /// Why `path` cannot be restored over what is in the work tree now, if
    /// it cannot. It is looked up without following any link, and every
    /// folder above it must be a real folder: to write the file, Git would
    /// replace a link or a file standing where the checkpoint had a folder,
    /// or delete a whole folder standing where it had a file (ignored files
    /// in it included, which no checkpoint holds). A restore must never
    /// replace or remove anything the person did not choose.
    fn obstacle(&self, path: &str) -> Option<String> {
        let parts: Vec<&str> = path.split('/').collect();
        let mut at = self.root.clone();
        for (i, part) in parts.iter().enumerate() {
            at.push(part);
            let Ok(meta) = fs::symlink_metadata(&at) else { return None };
            if i + 1 < parts.len() {
                if !meta.is_dir() {
                    return Some(format!("{} is now a link or a file, which Git would replace. Restore this with Git in the terminal.", parts[..=i].join("/")));
                }
            } else if meta.is_dir() {
                return Some("It is now a folder, which Glyph does not replace or remove.".into());
            } else if !meta.is_file() {
                return Some(format!("It is now a link or a special file. {LINKS}"));
            }
        }
        None
    }

    fn restore(&self, id: &str, paths: Vec<String>) -> Result<RestoreResult, String> {
        let checkpoint = self.resolve(id)?;
        let mut unique = BTreeSet::new();
        for path in &paths {
            validate_path(path)?;
            unique.insert(path.clone());
        }
        if unique.is_empty() {
            return Err("Choose at least one file to restore.".into());
        }
        if unique.len() > MAX_PATHS {
            return Err(format!("Restore at most {MAX_PATHS} files at a time."));
        }
        let paths: Vec<String> = unique.into_iter().collect();
        let tree = format!("{}^{{tree}}", checkpoint.oid);
        let entries = self.entries(&tree, &paths)?;
        for (path, mode) in &entries {
            match mode.as_str() {
                "100644" | "100755" => {}
                // `git restore` of a folder would also remove tracked files
                // in it that the checkpoint does not have.
                "040000" => return Err(format!("{path} is a folder in the checkpoint; choose the files in it.")),
                _ => return Err(format!("{path} is a link or a submodule in the checkpoint. {LINKS}")),
            }
        }
        // Every path is checked before anything is written.
        if let Some((path, reason)) = paths.iter().find_map(|p| self.obstacle(p).map(|reason| (p, reason))) {
            return Err(format!("{path}: {reason} Nothing was restored."));
        }
        let (present, created): (Vec<String>, Vec<String>) = paths.into_iter().partition(|p| entries.contains_key(p));
        // Files created since: what is there now is a regular file inside the
        // work tree (checked above), so removing it removes only that file.
        let doomed: Vec<(String, PathBuf)> = created
            .into_iter()
            .map(|path| { let target = self.root.join(&path); (path, target) })
            .filter(|(_, target)| fs::symlink_metadata(target).is_ok())
            .collect();
        // Undo first: everything the restore is about to change is saved.
        let before = self.create(&restore_label(&checkpoint.label), true)?;
        for chunk in present.chunks(200) {
            let source = format!("--source={}", checkpoint.oid);
            let mut args = vec!["restore", source.as_str(), "--worktree", "--"];
            args.extend(chunk.iter().map(String::as_str));
            self.run(&args, None, &[]).map_err(|error| format!("{error} Files restored before this can be put back from \u{201c}{}\u{201d}.", before.label))?;
        }
        let mut removed = Vec::new();
        for (path, target) in doomed {
            fs::remove_file(&target).map_err(|error| format!("Could not remove {path}: {error}. The other files were restored; \u{201c}{}\u{201d} puts them back.", before.label))?;
            removed.push(path);
        }
        Ok(RestoreResult { restored: present, removed, before })
    }
}

fn open(cwd: &str) -> Result<Repo, String> {
    Repo::open(resolve_configured_program("git")?, cwd)
}

#[tauri::command]
pub async fn git_checkpoint_create(cwd: String, label: String, automatic: Option<bool>) -> Result<CheckpointInfo, String> {
    run_blocking_command(move || open(&cwd)?.create(&label, automatic.unwrap_or(false))).await
}

#[tauri::command]
pub async fn git_checkpoint_list(cwd: String) -> Result<Vec<CheckpointInfo>, String> {
    run_blocking_command(move || open(&cwd)?.list()).await
}

#[tauri::command]
pub async fn git_checkpoint_changes(cwd: String, id: String) -> Result<Vec<CheckpointChange>, String> {
    run_blocking_command(move || open(&cwd)?.changes(&id)).await
}

#[tauri::command]
pub async fn git_checkpoint_restore(cwd: String, id: String, paths: Vec<String>) -> Result<RestoreResult, String> {
    run_blocking_command(move || open(&cwd)?.restore(&id, paths)).await
}

#[tauri::command]
pub async fn git_checkpoint_delete(cwd: String, id: String) -> Result<(), String> {
    run_blocking_command(move || open(&cwd)?.delete(&id)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn git(repo: &Repo, args: &[&str]) -> String {
        repo.run(args, None, &[]).unwrap()
    }

    fn fixture(commit: bool) -> (PrivateDir, Repo) {
        let dir = PrivateDir::new().unwrap();
        let root = fs::canonicalize(&dir.0).unwrap();
        let repo = Repo { program: resolve_configured_program("git").unwrap(), root };
        git(&repo, &["init", "-q", "--template=", "--initial-branch=main"]);
        git(&repo, &["config", "user.name", "Glyph Test"]);
        git(&repo, &["config", "user.email", "glyph-test@example.invalid"]);
        git(&repo, &["config", "commit.gpgSign", "false"]);
        fs::write(repo.root.join(".gitignore"), "ignored.log\n").unwrap();
        fs::write(repo.root.join("a.txt"), "one\n").unwrap();
        fs::write(repo.root.join("b.txt"), "two\n").unwrap();
        if commit {
            git(&repo, &["add", "-A"]);
            git(&repo, &["commit", "-q", "-m", "base"]);
        }
        (dir, repo)
    }

    fn read(repo: &Repo, path: &str) -> Option<String> {
        fs::read_to_string(repo.root.join(path)).ok()
    }

    fn index_bytes(repo: &Repo) -> Vec<u8> {
        fs::read(repo.root.join(".git/index")).unwrap_or_default()
    }

    #[test]
    fn a_checkpoint_changes_nothing_the_person_works_with() {
        let (_dir, repo) = fixture(true);
        fs::write(repo.root.join("a.txt"), "one, edited\n").unwrap();
        fs::write(repo.root.join("new.txt"), "new\n").unwrap();
        fs::write(repo.root.join("ignored.log"), "noise\n").unwrap();
        git(&repo, &["add", "b.txt"]);
        let head = git(&repo, &["rev-parse", "HEAD"]);
        let status = git(&repo, &["status", "--porcelain=v1", "-uall"]);
        let index = index_bytes(&repo);

        let checkpoint = repo.create("Before \u{201c}AI edits\u{201d}\nsecond line", false).unwrap();

        assert_eq!(checkpoint.label, "Before \u{201c}AI edits\u{201d} second line");
        assert!(checkpoint.id.starts_with("manual/"));
        assert_eq!(checkpoint.files, 2, "a.txt and new.txt differ from HEAD");
        assert_eq!(git(&repo, &["rev-parse", "HEAD"]), head);
        assert_eq!(git(&repo, &["status", "--porcelain=v1", "-uall"]), status);
        assert_eq!(index_bytes(&repo), index, "the real index is untouched");
        assert_eq!(git(&repo, &["stash", "list"]), "");
        assert_eq!(read(&repo, "a.txt").unwrap(), "one, edited\n");
        // The snapshot holds the edit and the untracked file, not the ignored one.
        assert_eq!(git(&repo, &["show", &format!("{}:a.txt", checkpoint.oid)]), "one, edited\n");
        assert_eq!(git(&repo, &["show", &format!("{}:new.txt", checkpoint.oid)]), "new\n");
        assert!(repo.run(&["show", &format!("{}:ignored.log", checkpoint.oid)], None, &[]).is_err());
        // Its identity is Glyph's, and no branch points at it.
        assert_eq!(git(&repo, &["log", "-1", "--format=%an <%ae>", &checkpoint.oid]).trim(), "Glyph checkpoint <checkpoint@glyph.invalid>");
        assert!(git(&repo, &["branch", "--contains", &checkpoint.oid]).trim().is_empty());
        assert_eq!(repo.list().unwrap(), vec![checkpoint]);
    }

    #[test]
    fn works_before_the_first_commit() {
        let (_dir, repo) = fixture(false);
        let checkpoint = repo.create("First", true).unwrap();
        assert_eq!(checkpoint.files, 3);
        assert!(checkpoint.automatic);
        assert!(repo.run(&["rev-parse", "--verify", "-q", "HEAD"], None, &[]).is_err(), "still unborn");
        fs::write(repo.root.join("a.txt"), "changed\n").unwrap();
        let restored = repo.restore(&checkpoint.id, vec!["a.txt".into()]).unwrap();
        assert_eq!(restored.restored, vec!["a.txt".to_string()]);
        assert_eq!(read(&repo, "a.txt").unwrap(), "one\n");
    }

    #[test]
    fn a_checkpoint_during_a_merge_conflict_leaves_the_conflict_in_place() {
        let (_dir, repo) = fixture(true);
        git(&repo, &["checkout", "-q", "-b", "topic"]);
        fs::write(repo.root.join("a.txt"), "theirs\n").unwrap();
        git(&repo, &["commit", "-q", "-am", "topic"]);
        git(&repo, &["checkout", "-q", "main"]);
        fs::write(repo.root.join("a.txt"), "ours\n").unwrap();
        git(&repo, &["commit", "-q", "-am", "main"]);
        assert!(repo.run(&["merge", "--no-edit", "topic"], None, &[]).is_err(), "the merge stops on a conflict");
        let marked = read(&repo, "a.txt").unwrap();
        assert!(marked.contains("<<<<<<<"));
        let unmerged = git(&repo, &["ls-files", "--unmerged"]);
        assert_eq!(unmerged.lines().count(), 3);
        let index = index_bytes(&repo);
        let merge_head = git(&repo, &["rev-parse", "MERGE_HEAD"]);

        let checkpoint = repo.create("Before using theirs", true).unwrap();

        assert_eq!(index_bytes(&repo), index, "the conflict stays in the real index");
        assert_eq!(git(&repo, &["ls-files", "--unmerged"]), unmerged);
        assert_eq!(git(&repo, &["rev-parse", "MERGE_HEAD"]), merge_head);
        assert_eq!(git(&repo, &["show", &format!("{}:a.txt", checkpoint.oid)]), marked, "the file as it was, markers and all");
        // After an abort, the file as it was mid-merge can still be restored.
        git(&repo, &["merge", "--abort"]);
        assert_eq!(read(&repo, "a.txt").unwrap(), "ours\n");
        repo.restore(&checkpoint.id, vec!["a.txt".into()]).unwrap();
        assert_eq!(read(&repo, "a.txt").unwrap(), marked);
    }

    #[test]
    fn lists_what_changed_since_and_restores_only_the_chosen_files() {
        let (_dir, repo) = fixture(true);
        fs::write(repo.root.join("a.txt"), "checkpointed\n").unwrap();
        fs::write(repo.root.join("image.bin"), [0u8, 159, 146, 150]).unwrap();
        let checkpoint = repo.create("Before the task", false).unwrap();

        fs::write(repo.root.join("a.txt"), "after\n").unwrap();
        fs::write(repo.root.join("b.txt"), "my own edit\n").unwrap();
        fs::remove_file(repo.root.join("image.bin")).unwrap();
        fs::create_dir(repo.root.join("src")).unwrap();
        fs::write(repo.root.join("src/created.txt"), "created later\n").unwrap();
        let index = index_bytes(&repo);

        let changes = repo.changes(&checkpoint.id).unwrap();
        let summary: Vec<(&str, &str, bool)> = changes.iter().map(|c| (c.path.as_str(), c.status, c.binary)).collect();
        assert_eq!(summary, vec![
            ("a.txt", "modified", false),
            ("b.txt", "modified", false),
            ("image.bin", "deleted", true),
            ("src/created.txt", "created", false),
        ]);
        assert!(changes.iter().all(|c| c.blocked.is_none()));

        let result = repo.restore(&checkpoint.id, vec!["a.txt".into(), "image.bin".into(), "src/created.txt".into()]).unwrap();
        assert_eq!(result.restored, vec!["a.txt".to_string(), "image.bin".to_string()]);
        assert_eq!(result.removed, vec!["src/created.txt".to_string()]);
        assert_eq!(read(&repo, "a.txt").unwrap(), "checkpointed\n");
        assert_eq!(fs::read(repo.root.join("image.bin")).unwrap(), vec![0u8, 159, 146, 150]);
        assert!(!repo.root.join("src/created.txt").exists());
        assert_eq!(read(&repo, "b.txt").unwrap(), "my own edit\n", "a file not chosen is untouched");
        assert_eq!(index_bytes(&repo), index, "restore writes the working tree only");

        // The automatic checkpoint taken first undoes the restore.
        assert!(result.before.automatic);
        assert_eq!(result.before.label, "Before restoring \u{201c}Before the task\u{201d}");
        let undo = repo.restore(&result.before.id, vec!["a.txt".into(), "image.bin".into(), "src/created.txt".into()]).unwrap();
        assert_eq!(undo.restored.len(), 2);
        assert_eq!(undo.before.label, "Before undoing the restore of \u{201c}Before the task\u{201d}");
        assert_eq!(restore_label(&undo.before.label), "Before restoring \u{201c}Before the task\u{201d}");
        assert_eq!(read(&repo, "a.txt").unwrap(), "after\n");
        assert!(!repo.root.join("image.bin").exists());
        assert_eq!(read(&repo, "src/created.txt").unwrap(), "created later\n");
    }

    #[test]
    fn keeps_the_newest_automatic_checkpoints_and_every_manual_one() {
        let (_dir, repo) = fixture(true);
        let manual = repo.create("Mine", false).unwrap();
        let mut automatic = Vec::new();
        for n in 0..(MAX_AUTOMATIC + 3) {
            automatic.push(repo.create(&format!("auto {n}"), true).unwrap());
        }
        let list = repo.list().unwrap();
        assert_eq!(list.iter().filter(|c| c.automatic).count(), MAX_AUTOMATIC);
        assert_eq!(list[0].label, format!("auto {}", MAX_AUTOMATIC + 2), "newest first");
        assert!(list.iter().any(|c| c.id == manual.id));
        assert!(!list.iter().any(|c| c.id == automatic[0].id), "the oldest automatic one went first");
        repo.delete(&manual.id).unwrap();
        assert!(repo.resolve(&manual.id).is_err());
    }

    #[test]
    fn never_replaces_a_folder_or_writes_through_a_link() {
        let (_dir, repo) = fixture(true);
        fs::write(repo.root.join("notes"), "a file in the checkpoint\n").unwrap();
        fs::create_dir(repo.root.join("src")).unwrap();
        fs::write(repo.root.join("src/a.txt"), "checkpointed\n").unwrap();
        let checkpoint = repo.create("Base", false).unwrap();

        // `notes` is now a folder holding an ignored file no checkpoint has.
        fs::remove_file(repo.root.join("notes")).unwrap();
        fs::create_dir(repo.root.join("notes")).unwrap();
        fs::write(repo.root.join("notes/ignored.log"), "only copy\n").unwrap();
        // `src` is now a link to another folder in the repository.
        fs::rename(repo.root.join("src"), repo.root.join("elsewhere")).unwrap();
        fs::write(repo.root.join("elsewhere/a.txt"), "edited elsewhere\n").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("elsewhere", repo.root.join("src")).unwrap();
        let listed = repo.list().unwrap().len();

        let changes = repo.changes(&checkpoint.id).unwrap();
        let notes = changes.iter().find(|c| c.path == "notes").unwrap();
        assert_eq!(notes.status, "deleted");
        assert!(notes.blocked.as_deref().unwrap().contains("now a folder"));

        let refused = repo.restore(&checkpoint.id, vec!["b.txt".into(), "notes".into()]).unwrap_err();
        assert!(refused.contains("notes: It is now a folder") && refused.ends_with("Nothing was restored."), "{refused}");
        assert_eq!(read(&repo, "notes/ignored.log").unwrap(), "only copy\n");
        #[cfg(unix)]
        {
            let refused = repo.restore(&checkpoint.id, vec!["src/a.txt".into()]).unwrap_err();
            assert!(refused.contains("src is now a link or a file"), "{refused}");
            assert_eq!(read(&repo, "elsewhere/a.txt").unwrap(), "edited elsewhere\n");
            assert!(fs::symlink_metadata(repo.root.join("src")).unwrap().file_type().is_symlink());
        }
        // A folder named as a path would also remove tracked files in it.
        fs::remove_file(repo.root.join("src")).ok();
        fs::create_dir_all(repo.root.join("src")).unwrap();
        assert!(repo.restore(&checkpoint.id, vec!["src".into()]).unwrap_err().contains("is a folder in the checkpoint"));
        assert_eq!(repo.list().unwrap().len(), listed, "a refused restore takes no checkpoint");
    }

    #[test]
    fn refuses_unknown_ids_and_paths_outside_the_work_tree() {
        let (_dir, repo) = fixture(true);
        let checkpoint = repo.create("Base", false).unwrap();
        for id in ["", "manual", "manual/../../heads/main", "other/1700000000000-abcdef", "manual/1700000000000-ABCDEF"] {
            assert!(repo.resolve(id).is_err(), "{id}");
        }
        for path in ["", "/etc/hosts", "../outside.txt", "a/../../b", ".git/config", "src/.GIT/x", "a\u{7}.txt", "C:\\x"] {
            assert!(repo.restore(&checkpoint.id, vec![path.into()]).is_err(), "{path:?}");
        }
        assert!(repo.restore(&checkpoint.id, vec![]).is_err());
        // A created file behind a link to a folder outside is not removed.
        let outside = PrivateDir::new().unwrap();
        fs::write(outside.0.join("keep.txt"), "keep\n").unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&outside.0, repo.root.join("linked")).unwrap();
            assert!(repo.restore(&checkpoint.id, vec!["linked/keep.txt".into()]).is_err());
            assert_eq!(fs::read_to_string(outside.0.join("keep.txt")).unwrap(), "keep\n");
        }
    }
}
