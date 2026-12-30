//! What a preview may load, and how its addresses are shown. Pure functions,
//! so every rule here is unit-tested without a webview.
//!
//! A preview shows untrusted pages. It may open web pages (http and https)
//! and, in a local preview, files inside the one folder the person chose.
//! It never opens Glyph's own interface (the app origin, its IPC and asset
//! origins, or the development server the main window loads from), and it
//! never opens other schemes (file, data, blob, javascript and the rest).

use std::net::IpAddr;
use std::path::Path;

use tauri::Url;

/// Every preview webview label: `husk-browser-<preview>-<attempt>`.
pub const LABEL_PREFIX: &str = "husk-browser-";
/// Detached preview windows: `husk-preview-window-<slot>`, slot 1 to 8.
pub const WINDOW_PREFIX: &str = "husk-preview-window-";
pub const WINDOW_SLOTS: u8 = 8;

/// The preview id and attempt in a preview webview label, or `None` when the
/// label is not one. The preview id is 1–24 lowercase letters or digits and
/// the attempt 1–6 digits, so no other webview (`main`, `settings`,
/// `ask-husk`) and no detached window can ever pass for a preview.
pub fn parse_label(label: &str) -> Option<(&str, u32)> {
    let rest = label.strip_prefix(LABEL_PREFIX)?;
    let (preview, attempt) = rest.rsplit_once('-')?;
    let preview_ok = (1..=24).contains(&preview.len())
        && preview.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    let attempt_ok = (1..=6).contains(&attempt.len()) && attempt.bytes().all(|b| b.is_ascii_digit());
    if !preview_ok || !attempt_ok {
        return None;
    }
    Some((preview, attempt.parse().ok()?))
}

pub fn window_label(slot: u8) -> String {
    format!("{WINDOW_PREFIX}{slot}")
}

pub fn is_window_label(label: &str) -> bool {
    label
        .strip_prefix(WINDOW_PREFIX)
        .and_then(|slot| slot.parse::<u8>().ok())
        .is_some_and(|slot| (1..=WINDOW_SLOTS).contains(&slot) && label == window_label(slot))
}

/// What a preview webview is allowed to show, fixed when it is created.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Mode {
    /// Web pages: http and https only.
    Web,
    /// Files inside one folder (canonical), read only through the checked
    /// `glyph-preview` scheme. Web addresses open in a separate web preview.
    Local { root: std::path::PathBuf },
}

/// Why a navigation or popup was refused. Sent to the main window, which
/// words the notice; the page never learns the reason.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Refusal {
    /// A scheme other than http or https (file, data, blob, javascript, …).
    Scheme,
    /// Glyph's own interface, IPC, asset or development-server origin.
    Glyph,
    /// A local preview tried to open a web address.
    LeavesLocal,
    /// A web preview tried to open a local file.
    NeedsLocal,
    /// A local file outside the chosen folder (including through a symlink).
    OutsideFolder,
    /// A hidden file or folder (such as `.env` or `.git`) inside the folder.
    HiddenFile,
}

/// An address someone typed or chose, ready to load.
#[derive(Debug, PartialEq, Eq)]
pub struct Address {
    pub url: Url,
    /// A `user:password@` part was removed: it is never loaded, shown or kept.
    pub removed_credentials: bool,
}

const MAX_ADDRESS: usize = 4096;

pub const SEARCH_REFUSAL: &str =
    "Glyph’s preview opens web addresses, not searches. Enter an address such as localhost:5173 or example.com.";
pub const GLYPH_REFUSAL: &str = "That address is Glyph’s own interface, so it cannot open in a preview.";

/// Turn what someone typed into a web address. Bare hosts use HTTPS; local
/// hosts and IP addresses use HTTP. Words are refused rather than sent to a
/// search engine, so nothing typed here reaches the network unasked.
pub fn normalize_address(input: &str, dev: Option<&Url>) -> Result<Address, String> {
    let t = input.trim();
    if t.is_empty() {
        return Err("Enter a web address, such as localhost:5173.".into());
    }
    if t.len() > MAX_ADDRESS {
        return Err("That address is too long to open.".into());
    }
    if t.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(SEARCH_REFUSAL.into());
    }

    let lower = t.to_ascii_lowercase();
    let candidate = if let Some(index) = lower.find("://") {
        let scheme = &lower[..index];
        if !matches!(scheme, "http" | "https") {
            return Err(scheme_refusal(scheme));
        }
        t.to_string()
    } else if let Some(scheme) = leading_scheme(&lower) {
        return Err(scheme_refusal(scheme));
    } else if is_local_input(&lower) {
        format!("http://{t}")
    } else if !lower.contains('.') && !lower.contains(':') {
        // A single word: most likely a search, never a site we can guess.
        return Err(SEARCH_REFUSAL.into());
    } else {
        format!("https://{t}")
    };

    let mut url: Url = candidate.parse().map_err(|_| "That is not a complete web address.".to_string())?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none_or(str::is_empty) {
        return Err("That is not a complete web address.".into());
    }
    let removed_credentials = strip_credentials(&mut url);
    if is_glyph_origin(&url, dev) {
        return Err(GLYPH_REFUSAL.into());
    }
    Ok(Address { url, removed_credentials })
}

/// Schemes refused even when what follows looks like a port (`tel:123`).
const KNOWN_SCHEMES: [&str; 24] = [
    "about", "asset", "blob", "chrome", "data", "facetime", "file", "ftp", "git", "glyph-preview", "husk", "ipc",
    "javascript", "mailto", "sftp", "sms", "ssh", "tauri", "tel", "vbscript", "view-source", "vscode", "ws", "wss",
];

/// `mailto:x`, `javascript:…`, `about:blank`: a scheme, not `host:port`.
fn leading_scheme(lower: &str) -> Option<&str> {
    let (head, rest) = lower.split_once(':')?;
    if KNOWN_SCHEMES.contains(&head) {
        return Some(head);
    }
    let scheme_like = head.starts_with(|c: char| c.is_ascii_alphabetic())
        && head.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'));
    let port_follows = rest.starts_with(|c: char| c.is_ascii_digit());
    (scheme_like && !port_follows && !head.contains('.')).then_some(head)
}

fn scheme_refusal(scheme: &str) -> String {
    match scheme {
        "file" => "Local files open through Open HTML File in Preview, which keeps the page inside its own folder.".into(),
        _ => format!("{scheme}: addresses cannot open in a preview. Previews open http and https pages."),
    }
}

/// Hosts that should be reached over plain HTTP: development servers.
fn is_local_input(lower: &str) -> bool {
    let host_end = lower.find(['/', '?', '#']).unwrap_or(lower.len());
    let authority = &lower[..host_end];
    let host = if authority.starts_with('[') {
        authority.split(']').next().map(|h| &h[1..]).unwrap_or("")
    } else {
        authority.rsplit_once(':').map_or(authority, |(host, port)| {
            if port.bytes().all(|b| b.is_ascii_digit()) { host } else { authority }
        })
    };
    host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.parse::<std::net::IpAddr>().is_ok()
}

/// Remove `user:password@`. Returns whether there was one.
pub fn strip_credentials(url: &mut Url) -> bool {
    let had = !url.username().is_empty() || url.password().is_some();
    if had {
        let _ = url.set_username("");
        let _ = url.set_password(None);
    }
    had
}

/// The address as the main window shows and keeps it: never with credentials.
pub fn display_url(url: &Url) -> String {
    let mut url = url.clone();
    strip_credentials(&mut url);
    url.into()
}

/// Glyph's own interface: the app's custom-protocol origins and the
/// development server the main window loads in a debug build. A preview of
/// these would run Glyph's own code beside an untrusted page.
pub fn is_glyph_origin(url: &Url, dev: Option<&Url>) -> bool {
    match url.scheme() {
        "tauri" | "ipc" | "asset" => return true,
        "http" | "https" => {}
        _ => return false,
    }
    let Some(host) = url.host_str().map(normal_host) else { return false };
    // Windows and Android serve custom protocols at http://<scheme>.localhost.
    if matches!(host.as_str(), "tauri.localhost" | "ipc.localhost" | "asset.localhost") {
        return true;
    }
    let Some(dev) = dev else { return false };
    let (Some(port), Some(dev_port)) = (url.port_or_known_default(), dev.port_or_known_default()) else {
        return false;
    };
    if port != dev_port {
        return false;
    }
    match dev.host_str().map(normal_host) {
        Some(dev_host) => host == dev_host || (is_loopback(&host) && is_loopback(&dev_host)),
        None => false,
    }
}

/// A host as the URL parser wrote it, lowercased, without a trailing dot or
/// IPv6 brackets.
fn normal_host(host: &str) -> String {
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    match host.strip_prefix('[').and_then(|h| h.strip_suffix(']')) {
        Some(inner) => inner.to_string(),
        None => host,
    }
}

/// localhost, *.localhost, 127.0.0.0/8, 0.0.0.0, ::1, :: and their
/// IPv4-mapped forms (the URL parser has already turned 127.1, 0x7f.0.0.1 and
/// 2130706433 into 127.0.0.1). Names that resolve to loopback through DNS
/// cannot be recognised here.
pub fn is_loopback(host: &str) -> bool {
    let host = normal_host(host);
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => ip.is_loopback() || ip.is_unspecified(),
        Ok(IpAddr::V6(ip)) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.to_ipv4_mapped().is_some_and(|v4| v4.is_loopback() || v4.is_unspecified())
        }
        Err(_) => host == "localhost" || host.ends_with(".localhost"),
    }
}

/// May a preview in `mode` show `url`? Called for every navigation the page
/// or the person starts, in every frame (WebKit on macOS does not say which
/// frame asks), so `about:blank` and `about:srcdoc` frames stay allowed.
pub fn check_navigation(url: &Url, mode: &Mode, dev: Option<&Url>) -> Result<(), Refusal> {
    if super::local::is_scheme(url) {
        return match mode {
            Mode::Web => Err(Refusal::NeedsLocal),
            // An address cannot climb above the folder, so `../page.html`
            // from the top page names a file inside it that is not there.
            // A missing file is refused as not in the folder, rather than
            // shown as an empty page.
            Mode::Local { root } => match super::local::scheme_file(url, root)? {
                path if path.exists() => Ok(()),
                _ => Err(Refusal::OutsideFolder),
            },
        };
    }
    match url.scheme() {
        "tauri" | "ipc" | "asset" => Err(Refusal::Glyph),
        "about" => match url.path() {
            "blank" | "srcdoc" => Ok(()),
            _ => Err(Refusal::Scheme),
        },
        "http" | "https" => {
            if is_glyph_origin(url, dev) {
                Err(Refusal::Glyph)
            } else if matches!(mode, Mode::Local { .. }) {
                Err(Refusal::LeavesLocal)
            } else {
                Ok(())
            }
        }
        "file" => match mode {
            Mode::Web => Err(Refusal::NeedsLocal),
            Mode::Local { root } => super::local::check_file_url(url, root).map(|_| ()),
        },
        _ => Err(Refusal::Scheme),
    }
}

/// A URL string WebKit's `NSURL` parser accepts on every supported macOS.
/// wry unwraps `NSURL URLWithString:`, which before macOS 14 returns nil for
/// characters such as `|`, `^`, `{` or a stray `%` that WHATWG URLs keep, and
/// a nil there would end the app. Everything after the authority outside the
/// RFC 3986 set is percent-encoded; the meaning of the address is unchanged.
pub fn for_webkit(url: &Url) -> Result<Url, String> {
    let text = url.as_str();
    let path_start = text
        .find("://")
        .and_then(|i| text[i + 3..].find('/').map(|j| i + 3 + j))
        .unwrap_or(text.len());
    let (head, rest) = text.split_at(path_start);
    let mut out = String::with_capacity(text.len() + 8);
    out.push_str(head);
    let bytes = rest.as_bytes();
    let mut seen_hash = false;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        let keep = match b {
            b'%' => bytes.get(i + 1).is_some_and(u8::is_ascii_hexdigit)
                && bytes.get(i + 2).is_some_and(u8::is_ascii_hexdigit),
            b'#' if !seen_hash => {
                seen_hash = true;
                true
            }
            b'#' => false,
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' => true,
            b'-' | b'.' | b'_' | b'~' | b':' | b'/' | b'?' | b'@' | b'!' | b'$' | b'&' | b'\'' | b'('
            | b')' | b'*' | b'+' | b',' | b';' | b'=' => true,
            _ => false,
        };
        if keep {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
        i += 1;
    }
    out.parse().map_err(|_| "That is not a complete web address.".to_string())
}

/// How much of a page-supplied title is looked at, however long the page
/// made it.
const TITLE_SCAN: usize = 1000;

/// Bidirectional controls and invisible separators, which can make a title
/// read differently from what it holds ("invoice\u{202E}fdp.exe"). Joiners
/// that scripts and emoji need are kept.
fn is_invisible_format(c: char) -> bool {
    matches!(c, '\u{061C}' | '\u{200B}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2069}' | '\u{FEFF}')
}

/// A page-supplied title, made safe to show: no control characters or
/// invisible formatting, one line, at most 200 characters.
pub fn clean_title(title: &str) -> String {
    let flat: String = title
        .chars()
        .take(TITLE_SCAN)
        .filter(|c| !is_invisible_format(*c))
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    flat.chars().take(200).collect()
}

/// A detached preview's window title. It always starts with Preview, so a
/// page cannot title its window as one of Glyph's own.
pub fn window_title(page_title: &str) -> String {
    match clean_title(page_title) {
        title if title.is_empty() => "Preview".to_string(),
        title => format!("Preview \u{2014} {title}"),
    }
}

/// The file name a blocked download suggested, for the notice only.
pub fn download_name(destination: &Path) -> String {
    destination
        .file_name()
        .map(|name| clean_title(&name.to_string_lossy()))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dev() -> Url {
        "http://localhost:1430".parse().unwrap()
    }

    fn open(input: &str) -> Result<String, String> {
        normalize_address(input, Some(&dev())).map(|address| address.url.to_string())
    }

    #[test]
    fn preview_labels_are_the_only_labels_accepted() {
        assert_eq!(parse_label("husk-browser-1-1"), Some(("1", 1)));
        assert_eq!(parse_label("husk-browser-p3k9-12"), Some(("p3k9", 12)));
        for label in [
            "main",
            "settings",
            "ask-husk",
            "husk-browser-",
            "husk-browser-1",
            "husk-browser--1",
            "husk-browser-1-",
            "husk-browser-a-b-1",
            "husk-browser-UPPER-1",
            "husk-browser-1-1234567",
            "husk-browser-1234567890123456789012345-1",
            "husk-preview-window-1",
            "xhusk-browser-1-1",
            "husk-browser-1-1 ",
            "husk-browser-1-1/main",
        ] {
            assert_eq!(parse_label(label), None, "{label}");
        }
    }

    #[test]
    fn detached_window_labels_are_eight_fixed_slots() {
        assert!(is_window_label("husk-preview-window-1"));
        assert!(is_window_label("husk-preview-window-8"));
        for label in ["husk-preview-window-0", "husk-preview-window-9", "husk-preview-window-01", "husk-preview-window-", "main", "husk-browser-1-1"] {
            assert!(!is_window_label(label), "{label}");
        }
    }

    #[test]
    fn words_are_refused_instead_of_searched() {
        assert_eq!(open("husk terminal").unwrap_err(), SEARCH_REFUSAL);
        assert_eq!(open("glyph").unwrap_err(), SEARCH_REFUSAL);
        assert!(open("").is_err());
        assert!(open(&"a".repeat(5000)).is_err());
    }

    #[test]
    fn bare_and_local_hosts_get_the_expected_scheme() {
        assert_eq!(open("example.com/docs").unwrap(), "https://example.com/docs");
        assert_eq!(open("localhost:3000").unwrap(), "http://localhost:3000/");
        assert_eq!(open("127.0.0.1:5173/app").unwrap(), "http://127.0.0.1:5173/app");
        assert_eq!(open("[::1]:8080").unwrap(), "http://[::1]:8080/");
        assert_eq!(open("app.localhost:3000").unwrap(), "http://app.localhost:3000/");
        assert_eq!(open("printer.local").unwrap(), "http://printer.local/");
        assert_eq!(open("https://example.com").unwrap(), "https://example.com/");
        assert_eq!(open("HTTP://Example.com/A").unwrap(), "http://example.com/A");
    }

    #[test]
    fn other_schemes_are_refused() {
        for input in [
            "file:///etc/passwd",
            "file:/etc/passwd",
            "mailto:hello@example.invalid",
            "javascript:alert(1)",
            "data:text/html,hi",
            "about:blank",
            "blob:https://example.com/x",
            "tel:123",
            "javascript:1",
            "sms:5551234",
            "ftp://example.com",
            "ws://localhost:3000",
            "tauri://localhost",
            "ipc://localhost",
            "asset://localhost/x",
            "view-source:https://example.com",
            "glyph-preview://token/index.html",
        ] {
            assert!(open(input).is_err(), "{input}");
        }
    }

    #[test]
    fn glyph_origins_are_refused_by_every_alias() {
        for input in [
            "localhost:1430",
            "http://localhost:1430/",
            "https://localhost:1430/",
            "http://127.0.0.1:1430/settings",
            "http://127.1:1430",
            "http://0x7f.0.0.1:1430",
            "http://2130706433:1430",
            "http://0.0.0.0:1430",
            "http://[::1]:1430",
            "http://[::ffff:127.0.0.1]:1430",
            "http://LOCALHOST.:1430",
            "http://dev.localhost:1430",
            "http://tauri.localhost/",
            "https://tauri.localhost/",
            "http://ipc.localhost/plugin",
            "http://asset.localhost/file",
            "http://tauri.localhost./",
        ] {
            assert_eq!(open(input).unwrap_err(), GLYPH_REFUSAL, "{input}");
        }
        // The same ports elsewhere, and other local ports, stay open.
        assert!(open("localhost:1431").is_ok());
        assert!(open("https://example.com:1430").is_ok());
        assert!(open("http://192.168.1.20:1430").is_ok());
        // Without a development server only the app origins are reserved.
        assert!(normalize_address("localhost:1430", None).is_ok());
        assert!(normalize_address("http://tauri.localhost", None).is_err());
    }

    #[test]
    fn credentials_are_removed_and_reported() {
        let address = normalize_address("https://user:secret@example.com/a", Some(&dev())).unwrap();
        assert_eq!(address.url.as_str(), "https://example.com/a");
        assert!(address.removed_credentials);
        let address = normalize_address("http://token@localhost:3000", Some(&dev())).unwrap();
        assert_eq!(address.url.as_str(), "http://localhost:3000/");
        assert!(address.removed_credentials);
        assert!(!normalize_address("example.com", Some(&dev())).unwrap().removed_credentials);
        let shown: Url = "https://u:p@example.com/x?y=1#z".parse().unwrap();
        assert_eq!(display_url(&shown), "https://example.com/x?y=1#z");
    }

    #[test]
    fn navigation_follows_the_preview_mode() {
        let web = Mode::Web;
        let url = |s: &str| -> Url { s.parse().unwrap() };
        assert!(check_navigation(&url("https://example.com"), &web, Some(&dev())).is_ok());
        assert!(check_navigation(&url("http://localhost:5173/x"), &web, Some(&dev())).is_ok());
        assert!(check_navigation(&url("about:blank"), &web, None).is_ok());
        assert!(check_navigation(&url("about:srcdoc"), &web, None).is_ok());
        assert_eq!(check_navigation(&url("about:config"), &web, None), Err(Refusal::Scheme));
        assert_eq!(check_navigation(&url("http://localhost:1430/"), &web, Some(&dev())), Err(Refusal::Glyph));
        assert_eq!(check_navigation(&url("tauri://localhost/"), &web, None), Err(Refusal::Glyph));
        assert_eq!(check_navigation(&url("ipc://localhost/x"), &web, None), Err(Refusal::Glyph));
        assert_eq!(check_navigation(&url("http://ipc.localhost/x"), &web, None), Err(Refusal::Glyph));
        for blocked in ["data:text/html,x", "blob:https://example.com/1", "javascript:alert(1)", "glyph-preview://t/x", "x-apple-data-detectors://1", "mailto:a@example.invalid"] {
            assert_eq!(check_navigation(&url(blocked), &web, None), Err(Refusal::Scheme), "{blocked}");
        }
        assert_eq!(check_navigation(&url("file:///etc/passwd"), &web, None), Err(Refusal::NeedsLocal));
        let local = Mode::Local { root: std::path::PathBuf::from("/nonexistent-glyph-root") };
        assert_eq!(check_navigation(&url("https://example.com"), &local, None), Err(Refusal::LeavesLocal));
        assert_eq!(check_navigation(&url("http://localhost:1430"), &local, Some(&dev())), Err(Refusal::Glyph));
        assert!(check_navigation(&url("about:blank"), &local, None).is_ok());
    }

    #[test]
    fn addresses_are_made_safe_for_webkit_without_changing_them() {
        let safe = |s: &str| for_webkit(&s.parse().unwrap()).unwrap().to_string();
        assert_eq!(safe("https://example.com/a|b^c"), "https://example.com/a%7Cb%5Ec");
        assert_eq!(safe("https://example.com/?q={x}&r=`y`"), "https://example.com/?q=%7Bx%7D&r=%60y%60");
        assert_eq!(safe("https://example.com/100%"), "https://example.com/100%25");
        assert_eq!(safe("https://example.com/a%20b"), "https://example.com/a%20b");
        assert_eq!(safe("https://example.com/#a#b"), "https://example.com/#a%23b");
        assert_eq!(safe("http://[::1]:3000/[x]"), "http://[::1]:3000/%5Bx%5D");
        assert_eq!(safe("http://localhost:5173/src/App.tsx?t=1"), "http://localhost:5173/src/App.tsx?t=1");
    }

    #[test]
    fn titles_are_one_bounded_line() {
        assert_eq!(clean_title("  Hello\n\tworld\u{0007} "), "Hello world");
        assert_eq!(clean_title(&"x".repeat(500)).chars().count(), 200);
        assert_eq!(clean_title("invoice\u{202E}fdp.exe"), "invoicefdp.exe");
        assert_eq!(clean_title("a\u{200B}b\u{2066}c\u{2069}\u{FEFF}"), "abc");
        assert_eq!(clean_title("\u{1F468}\u{200D}\u{1F469}"), "\u{1F468}\u{200D}\u{1F469}", "joiners stay");
        // Only the start of a huge title is looked at.
        assert_eq!(clean_title(&format!("{}tail", " ".repeat(TITLE_SCAN))), "");
        assert_eq!(window_title(""), "Preview");
        assert_eq!(window_title("\u{202E} "), "Preview");
        assert_eq!(window_title("Glyph Settings"), "Preview \u{2014} Glyph Settings");
        assert_eq!(download_name(Path::new("Downloads/report\n.pdf")), "report .pdf");
    }
}
