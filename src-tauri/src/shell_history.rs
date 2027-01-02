//! Reads saved zsh / bash history for the Ctrl+R picker. Logical commands are
//! reconstructed before newest-first ordering and deduplication, so multiline
//! entries remain intact and a command's latest occurrence wins.

use std::collections::HashSet;
use std::env;
use std::io::{ErrorKind, Read, Seek, SeekFrom};
use std::path::PathBuf;

const MAX_HISTORY_ENTRIES: usize = 10_000;
const MAX_HISTORY_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Clone, Copy, PartialEq)]
enum HistoryFormat {
    Zsh,
    Bash,
    Auto,
}

#[derive(Debug, PartialEq, serde::Serialize)]
pub struct HistoryEntry {
    command: String,
    timestamp: Option<u64>,
}

/// The saved history file to read. `None` means nothing has been saved yet, as
/// in a new account, which is not a failure. Something in a history file's
/// place that cannot be read as one is an error when no other file is found.
fn resolve_histfile(
    configured: Option<PathBuf>,
    home: Option<PathBuf>,
) -> Result<Option<PathBuf>, String> {
    let mut problem = home.is_none().then(|| "no home folder found".to_string());
    let defaults = home
        .iter()
        .flat_map(|home| [".zsh_history", ".bash_history"].map(|name| home.join(name)));
    for path in configured
        .filter(|path| path.is_absolute())
        .into_iter()
        .chain(defaults)
    {
        match std::fs::metadata(&path) {
            Ok(meta) if meta.is_file() => return Ok(Some(path)),
            Ok(meta) if meta.is_dir() => problem = Some("shell history is a folder".to_string()),
            // A link to /dev/null is how people turn saved history off.
            Ok(_) => {}
            // A link whose target is gone, such as an unmounted volume, is not
            // a history nobody has saved yet.
            Err(error) if error.kind() == ErrorKind::NotFound => {
                if std::fs::symlink_metadata(&path).is_ok() {
                    problem = Some("shell history links to a missing file".to_string());
                }
            }
            Err(error) => problem = Some(error.to_string()),
        }
    }
    problem.map_or(Ok(None), Err)
}

fn read_saved_history(
    configured: Option<PathBuf>,
    home: Option<PathBuf>,
    limit: usize,
) -> Result<Vec<HistoryEntry>, String> {
    let Some(histfile) = resolve_histfile(configured, home)? else {
        return Ok(Vec::new());
    };
    let mut file = std::fs::File::open(&histfile).map_err(|e| e.to_string())?;
    let (bytes, truncated) =
        read_history_tail(&mut file, MAX_HISTORY_BYTES).map_err(|e| e.to_string())?;
    let data = String::from_utf8_lossy(&bytes);
    let format = match histfile.file_name().and_then(|name| name.to_str()) {
        Some(".zsh_history") => HistoryFormat::Zsh,
        Some(".bash_history") => HistoryFormat::Bash,
        _ => detect_format(&data),
    };
    if format == HistoryFormat::Zsh {
        let bytes = unmetafy(&bytes);
        let data = String::from_utf8_lossy(&bytes);
        return Ok(parse_history_format(&data, truncated, limit, format));
    }
    Ok(parse_history_format(&data, truncated, limit, format))
}

/// The first line only one shell writes decides, as for any unnamed history.
fn detect_format(data: &str) -> HistoryFormat {
    data.lines()
        .find_map(|line| {
            if parse_zsh_header(line).is_some() {
                Some(HistoryFormat::Zsh)
            } else if parse_bash_timestamp(line).is_some() {
                Some(HistoryFormat::Bash)
            } else {
                None
            }
        })
        .unwrap_or(HistoryFormat::Auto)
}

/// Zsh writes NUL and the bytes 0x83 to 0xA2 as 0x83 followed by the byte with
/// bit 5 flipped ("metafied"). Undone, so a recalled command is the one that
/// was typed rather than a garbled copy of it. Each escape adds a byte UTF-8
/// does not allow there, so a line that is valid UTF-8 was not written by zsh
/// this way (an editor or another tool did) and is kept as it is.
fn unmetafy(bytes: &[u8]) -> Vec<u8> {
    const META: u8 = 0x83;
    let mut out = Vec::with_capacity(bytes.len());
    for line in bytes.split_inclusive(|byte| *byte == b'\n') {
        if std::str::from_utf8(line).is_ok() {
            out.extend_from_slice(line);
            continue;
        }
        let mut rest = line.iter().copied().peekable();
        while let Some(byte) = rest.next() {
            let escaped = rest.peek().map(|next| next ^ 0x20);
            match escaped {
                Some(original @ (0 | 0x83..=0xA2)) if byte == META => {
                    rest.next();
                    out.push(original);
                }
                _ => out.push(byte),
            }
        }
    }
    out
}

#[tauri::command]
pub async fn pty_shell_history(
    home_dir: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<HistoryEntry>, String> {
    let limit = limit
        .unwrap_or(MAX_HISTORY_ENTRIES)
        .min(MAX_HISTORY_ENTRIES);
    if limit == 0 {
        return Ok(Vec::new());
    }
    // Opening a large history file must not block Tauri's event-loop thread.
    tauri::async_runtime::spawn_blocking(move || {
        let home = home_dir
            .map(PathBuf::from)
            .filter(|path| path.is_dir())
            .or_else(dirs::home_dir);
        read_saved_history(env::var("HISTFILE").ok().map(PathBuf::from), home, limit)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Bound both I/O and allocation even if an unusually large file keeps growing.
fn read_history_tail<R: Read + Seek>(
    reader: &mut R,
    max_bytes: u64,
) -> std::io::Result<(Vec<u8>, bool)> {
    let len = reader.seek(SeekFrom::End(0))?;
    let start = len.saturating_sub(max_bytes);
    reader.seek(SeekFrom::Start(start))?;
    let mut bytes = Vec::with_capacity(len.min(max_bytes) as usize);
    reader.take(max_bytes).read_to_end(&mut bytes)?;
    Ok((bytes, start > 0))
}

#[cfg(test)]
fn parse_history(data: &str, truncated: bool, limit: usize) -> Vec<HistoryEntry> {
    parse_history_format(data, truncated, limit, HistoryFormat::Auto)
}

fn parse_history_format(
    data: &str,
    truncated: bool,
    limit: usize,
    format: HistoryFormat,
) -> Vec<HistoryEntry> {
    let limit = limit.min(MAX_HISTORY_ENTRIES);
    if limit == 0 {
        return Vec::new();
    }

    // Bash timestamp lines delimit complete records, including literal multiline
    // commands written with `lithist`. Zsh timestamps live on the command line.
    let format = if format == HistoryFormat::Auto {
        detect_format(data)
    } else {
        format
    };
    let bash_timestamps = format == HistoryFormat::Bash
        && data
            .lines()
            .any(|line| parse_bash_timestamp(line).is_some());
    let data = if truncated {
        skip_partial_record(data, bash_timestamps)
    } else {
        data
    };
    let mut entries = if bash_timestamps {
        parse_bash_records(data)
    } else {
        parse_line_records(data, format == HistoryFormat::Zsh)
    };
    entries.reverse();
    // Shared shell history can append an older session's entries after newer
    // ones. Use actual timestamps when every record has them. Mixed legacy
    // files have no reliable dates for their plain entries; retain file order
    // rather than inventing timestamps or relegating those entries to the end.
    if entries.iter().all(|entry| entry.timestamp.is_some()) {
        entries.sort_by(|a, b| b.timestamp.cmp(&a.timestamp));
    }
    let mut seen = HashSet::new();
    entries
        .into_iter()
        .filter_map(|mut entry| {
            let trimmed = entry.command.trim();
            if trimmed.is_empty() || trimmed.starts_with("__husk") {
                return None;
            }
            entry.command = trimmed.to_string();
            seen.insert(entry.command.clone()).then_some(entry)
        })
        .take(limit)
        .collect()
}

/// The tail may start in the middle of a line or multiline command. Discard the
/// entire fragment instead of presenting a suffix as an independently runnable
/// command. For timestamped Bash, only a following timestamp is a safe boundary.
fn skip_partial_record(data: &str, bash_timestamps: bool) -> &str {
    let mut remaining = data;
    loop {
        let Some(newline) = remaining.find('\n') else {
            return "";
        };
        let line = remaining[..newline].trim_end_matches('\r');
        remaining = &remaining[newline + 1..];
        if bash_timestamps {
            if remaining
                .lines()
                .next()
                .is_some_and(|line| parse_bash_timestamp(line).is_some())
            {
                return remaining;
            }
        } else if !line.ends_with('\\') {
            return remaining;
        }
    }
}

fn parse_line_records(data: &str, zsh: bool) -> Vec<HistoryEntry> {
    let mut entries = Vec::new();
    let mut command = String::new();
    let mut timestamp = None;
    let mut continued = false;
    for raw_line in data.lines() {
        let line = if continued {
            raw_line
        } else if let Some((ts, text)) = zsh.then(|| parse_zsh_header(raw_line)).flatten() {
            timestamp = Some(ts);
            text
        } else {
            timestamp = None;
            raw_line
        };
        if let Some(part) = line.strip_suffix('\\') {
            // Zsh adds a serialization backslash before stored newlines. In
            // Bash/plain history the backslash belongs to the command itself.
            command.push_str(if zsh { part } else { line });
            command.push('\n');
            continued = true;
        } else {
            command.push_str(line);
            entries.push(HistoryEntry {
                command: std::mem::take(&mut command),
                timestamp,
            });
            continued = false;
        }
    }
    // A final continuation has not finished being written. Do not expose an
    // incomplete command that might be unsafe when staged and run later.
    entries
}

fn parse_bash_records(data: &str) -> Vec<HistoryEntry> {
    let mut entries = Vec::new();
    let mut current: Option<HistoryEntry> = None;
    for line in data.lines() {
        if let Some(timestamp) = parse_bash_timestamp(line) {
            if let Some(entry) = current.take() {
                entries.push(entry);
            }
            current = Some(HistoryEntry {
                command: String::new(),
                timestamp: Some(timestamp),
            });
        } else if let Some(entry) = current.as_mut() {
            if !entry.command.is_empty() {
                entry.command.push('\n');
            }
            entry.command.push_str(line);
        } else {
            // Commands from before timestamped Bash history was enabled.
            entries.push(HistoryEntry {
                command: line.to_string(),
                timestamp: None,
            });
        }
    }
    if let Some(entry) = current {
        entries.push(entry);
    }
    entries
}

fn parse_bash_timestamp(line: &str) -> Option<u64> {
    let value = line.strip_prefix('#')?;
    (!value.is_empty() && value.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| value.parse().ok())
        .flatten()
}

fn parse_zsh_header(line: &str) -> Option<(u64, &str)> {
    let rest = line.strip_prefix(": ")?;
    let (metadata, command) = rest.split_once(';')?;
    let (timestamp, duration) = metadata.split_once(':')?;
    // A malformed prefix can be a legitimate shell command (`:` is a builtin).
    // Only remove metadata after validating the complete extended-history form.
    let timestamp = timestamp.trim().parse().ok()?;
    duration.trim().parse::<u64>().ok()?;
    Some((timestamp, command))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn commands(entries: &[HistoryEntry]) -> Vec<&str> {
        entries.iter().map(|entry| entry.command.as_str()).collect()
    }

    /// A synthetic home folder, removed afterwards.
    struct Home(PathBuf);

    impl Home {
        fn new(name: &str) -> Self {
            let path = env::temp_dir().join(format!(
                "glyph-shell-history-test-{}-{name}",
                std::process::id()
            ));
            std::fs::create_dir(&path).unwrap();
            Self(path)
        }

        fn file(&self, name: &str, data: impl AsRef<[u8]>) -> PathBuf {
            let path = self.0.join(name);
            std::fs::write(&path, data).unwrap();
            path
        }

        fn read(&self, configured: Option<PathBuf>) -> Result<Vec<HistoryEntry>, String> {
            read_saved_history(configured, Some(self.0.clone()), 10)
        }
    }

    impl Drop for Home {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_shell_that_has_not_saved_history_yet_is_empty_not_an_error() {
        let home = Home::new("fresh");
        assert_eq!(home.read(None), Ok(Vec::new()));
        assert_eq!(
            home.read(Some(home.0.join("not-written-yet"))),
            Ok(Vec::new())
        );
        home.file(".zsh_history", "");
        assert_eq!(home.read(None), Ok(Vec::new()));
    }

    #[test]
    fn a_folder_in_place_of_the_history_file_is_an_error_unless_another_file_is_found() {
        let home = Home::new("folder");
        std::fs::create_dir(home.0.join(".zsh_history")).unwrap();
        assert!(home.read(None).is_err());
        home.file(".bash_history", "pwd\n");
        assert_eq!(commands(&home.read(None).unwrap()), ["pwd"]);
    }

    #[test]
    fn an_unknown_home_is_an_error_unless_the_configured_file_is_found() {
        let home = Home::new("unknown");
        assert!(read_saved_history(None, None, 10).is_err());
        let configured = home.file("history", "pwd\n");
        let entries = read_saved_history(Some(configured), None, 10).unwrap();
        assert_eq!(commands(&entries), ["pwd"]);
    }

    #[cfg(unix)]
    #[test]
    fn an_existing_file_that_cannot_be_opened_is_an_error() {
        use std::os::unix::fs::PermissionsExt;
        let home = Home::new("denied");
        let file = home.file(".zsh_history", "pwd\n");
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o000)).unwrap();
        // Root reads any file, so there is nothing to refuse.
        if std::fs::File::open(&file).is_err() {
            assert!(home.read(None).is_err());
        }
    }

    #[cfg(unix)]
    #[test]
    fn history_turned_off_through_dev_null_is_empty_not_an_error() {
        let home = Home::new("off");
        std::os::unix::fs::symlink("/dev/null", home.0.join(".zsh_history")).unwrap();
        assert_eq!(home.read(None), Ok(Vec::new()));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_a_missing_history_is_an_error_unless_another_file_is_found() {
        let home = Home::new("dangling");
        std::os::unix::fs::symlink(home.0.join("gone/history"), home.0.join(".zsh_history"))
            .unwrap();
        assert!(home.read(None).is_err());
        home.file(".bash_history", "pwd\n");
        assert_eq!(commands(&home.read(None).unwrap()), ["pwd"]);
    }

    #[test]
    fn an_unnamed_history_takes_its_format_from_the_first_line_only_one_shell_writes() {
        let home = Home::new("mixed-format");
        let bash = home.file("history", "#1700000000\npwd\n: 100:0;ls\n#1700000100\ndate\n");
        let read = home.read(Some(bash)).unwrap();
        assert!(commands(&read).iter().all(|command| !command.starts_with('#')));
    }

    #[test]
    fn the_configured_file_comes_first_and_undecodable_bytes_are_not_an_error() {
        let home = Home::new("configured");
        home.file(".zsh_history", "ls\n");
        let configured = home.file("history", b": 100:0;echo \xff\n: 200:0;pwd\n");
        assert_eq!(
            commands(&home.read(Some(configured)).unwrap()),
            ["pwd", "echo \u{fffd}"]
        );
        assert_eq!(commands(&home.read(None).unwrap()), ["ls"]);
    }

    #[test]
    fn zsh_escaped_bytes_read_back_as_the_command_that_was_typed() {
        let home = Home::new("metafied");
        // "à" is C3 A0; zsh stores the A0 as 83 80.
        let stored = b": 100:0;echo \xc3\x83\x80 la carte\n";
        home.file(".zsh_history", stored);
        assert_eq!(commands(&home.read(None).unwrap()), ["echo à la carte"]);
        let configured = home.file("history", stored);
        assert_eq!(
            commands(&home.read(Some(configured)).unwrap()),
            ["echo à la carte"]
        );
        // Lines another tool wrote as plain UTF-8 stay as they are, and apart.
        let plain = Home::new("plain-utf8");
        plain.file(".zsh_history", ": 100:0;echo Ã\n: 200:0;echo ム\n: 300:0;echo ダ\n");
        assert_eq!(
            commands(&plain.read(None).unwrap()),
            ["echo ダ", "echo ム", "echo Ã"]
        );
        // Bash does not escape: "Ã" really is C3 83.
        let bash = Home::new("not-metafied");
        bash.file(".bash_history", "echo Ã\n");
        assert_eq!(commands(&bash.read(None).unwrap()), ["echo Ã"]);
    }

    #[test]
    fn plain_history_is_newest_first_and_deduplicates_latest_occurrence() {
        let entries = parse_history("pwd\ngit status\npwd\nls\n", false, 10);
        assert_eq!(commands(&entries), ["ls", "pwd", "git status"]);
        assert!(entries.iter().all(|entry| entry.timestamp.is_none()));
    }

    #[test]
    fn extended_history_uses_timestamps_before_deduplication() {
        let entries = parse_history(
            ": 300:0;git status\n: 100:0;pwd\n: 200:0;git status\n: 250:0;ls\n",
            false,
            10,
        );
        assert_eq!(commands(&entries), ["git status", "ls", "pwd"]);
        assert_eq!(entries[0].timestamp, Some(300));
    }

    #[test]
    fn equal_timestamps_preserve_latest_file_position() {
        let entries = parse_history(": 100:0;pwd\n: 100:0;ls\n", false, 10);
        assert_eq!(commands(&entries), ["ls", "pwd"]);
    }

    #[test]
    fn multiline_zsh_records_are_reconstructed_before_reversing() {
        let entries = parse_history(
            ": 100:0;echo 'first\\\nsecond\\\nthird'\n: 200:0;pwd\n",
            false,
            10,
        );
        assert_eq!(commands(&entries), ["pwd", "echo 'first\nsecond\nthird'"]);
        assert_eq!(entries[1].timestamp, Some(100));
    }

    #[test]
    fn multiline_continuation_does_not_parse_content_as_metadata() {
        let entries = parse_history(": 100:0;cat <<'EOF'\\\n: 200:0;literal\\\nEOF\n", false, 10);
        assert_eq!(commands(&entries), ["cat <<'EOF'\n: 200:0;literal\nEOF"]);
        assert_eq!(entries[0].timestamp, Some(100));
    }

    #[test]
    fn plain_bash_continuations_keep_the_shell_escape() {
        let entries =
            parse_history_format("echo one \\\n  two\npwd\n", false, 10, HistoryFormat::Bash);
        assert_eq!(commands(&entries), ["pwd", "echo one \\\n  two"]);
        let zsh = parse_history_format("echo 'one\\\ntwo'\n", false, 10, HistoryFormat::Zsh);
        assert_eq!(commands(&zsh), ["echo 'one\ntwo'"]);
    }

    #[test]
    fn bash_heredoc_content_is_not_mistaken_for_zsh_metadata() {
        let entries = parse_history_format(
            "#100\ncat <<'EOF'\n: 200:0;literal\nEOF\n#300\npwd\n",
            false,
            10,
            HistoryFormat::Bash,
        );
        assert_eq!(
            commands(&entries),
            ["pwd", "cat <<'EOF'\n: 200:0;literal\nEOF"]
        );
        assert_eq!(entries[1].timestamp, Some(100));
    }

    #[test]
    fn bash_timestamps_are_not_commands_and_multiline_records_stay_together() {
        let entries = parse_history(
            "#100\nfor f in *; do\n  echo \"$f\"\ndone\n#200\ngit status\n",
            false,
            10,
        );
        assert_eq!(
            commands(&entries),
            ["git status", "for f in *; do\n  echo \"$f\"\ndone"]
        );
        assert_eq!(entries[1].timestamp, Some(100));
    }

    #[test]
    fn mixed_history_keeps_file_order_without_fabricating_dates() {
        let entries = parse_history(": 100:0;old\nnew untimed\n", false, 10);
        assert_eq!(commands(&entries), ["new untimed", "old"]);
        assert_eq!(entries[0].timestamp, None);
    }

    #[test]
    fn user_builtin_commands_and_invalid_metadata_are_preserved() {
        let entries = parse_history(
            "builtin cd /tmp\n: note;echo useful\n__husk_internal\n",
            false,
            10,
        );
        assert_eq!(
            commands(&entries),
            [": note;echo useful", "builtin cd /tmp"]
        );
    }

    #[test]
    fn limits_count_unique_nonempty_commands_and_zero_is_empty() {
        let data = "pwd\nls\nls\n\n__husk_hook\n";
        assert_eq!(commands(&parse_history(data, false, 1)), ["ls"]);
        assert!(parse_history(data, false, 0).is_empty());
        assert!(parse_history("#100\n#200\n", false, 10).is_empty());
        assert!(parse_history("\n  \n", false, 10).is_empty());
    }

    #[test]
    fn truncated_zsh_tail_discards_entire_partial_multiline_record() {
        let entries = parse_history("first\\\nsecond\\\nthird\n: 200:0;pwd\n", true, 10);
        assert_eq!(commands(&entries), ["pwd"]);
    }

    #[test]
    fn truncated_bash_tail_starts_only_at_a_complete_timestamped_record() {
        let entries = parse_history("echo partial\ndone\n#200\npwd\n", true, 10);
        assert_eq!(commands(&entries), ["pwd"]);
        assert_eq!(entries[0].timestamp, Some(200));
    }

    #[test]
    fn incomplete_multiline_tail_is_not_a_standalone_command() {
        assert_eq!(
            commands(&parse_history("pwd\necho partial\\\n", false, 10)),
            ["pwd"]
        );
        assert!(parse_history("partial without newline", true, 10).is_empty());
    }

    #[test]
    fn reads_only_bounded_tail_and_handles_small_files() {
        let mut cursor = std::io::Cursor::new(b"old\nnew\n");
        let (bytes, truncated) = read_history_tail(&mut cursor, 5).unwrap();
        assert_eq!(bytes, b"\nnew\n");
        assert!(truncated);
        assert_eq!(
            commands(&parse_history(
                std::str::from_utf8(&bytes).unwrap(),
                truncated,
                10
            )),
            ["new"]
        );

        let (bytes, truncated) = read_history_tail(&mut cursor, 100).unwrap();
        assert_eq!(bytes, b"old\nnew\n");
        assert!(!truncated);
    }

    #[test]
    fn result_count_is_capped_even_when_caller_requests_more() {
        let data = (0..MAX_HISTORY_ENTRIES + 2)
            .map(|i| format!("echo {i}\n"))
            .collect::<String>();
        let entries = parse_history(&data, false, usize::MAX);
        assert_eq!(entries.len(), MAX_HISTORY_ENTRIES);
        assert_eq!(
            entries[0].command,
            format!("echo {}", MAX_HISTORY_ENTRIES + 1)
        );
    }
}
