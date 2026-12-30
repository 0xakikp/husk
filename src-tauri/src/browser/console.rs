//! Console output from a preview's page, pulled by Glyph and never pushed.
//!
//! A script added before the page's own scripts (main frame only) keeps the
//! page's recent `console` calls, uncaught errors and unhandled rejections
//! in a bounded list. Glyph reads and empties that list by evaluating one
//! fixed expression from the native side when the preview's console is
//! shown. The page gets no new channel to Glyph: it cannot call anything,
//! and nothing it logs is sent anywhere. Whatever it returns is parsed here
//! as untrusted text, bounded again, and shown as plain text.

use serde::Serialize;
use serde_json::Value;

pub const MAX_ENTRIES: usize = 200;
pub const MAX_TEXT: usize = 2000;
/// A drained result larger than this is discarded, whatever the page did.
pub const MAX_RESULT_BYTES: usize = 1_000_000;

/// Added to every preview before its own scripts run.
pub const CAPTURE_SCRIPT: &str = r#"(function () {
  if (window.top !== window || Object.prototype.hasOwnProperty.call(window, "__glyphPreviewConsole")) return;
  var stringify = JSON.stringify, slice = Array.prototype.slice, now = Date.now;
  var entries = [], dropped = 0, MAX = 200, TEXT = 2000;
  function text(value) {
    try {
      if (typeof value === "string") return value;
      if (value instanceof Error) return value.stack ? String(value.stack) : String(value);
      var json = stringify(value);
      return json === undefined ? String(value) : json;
    } catch (_) {
      try { return String(value); } catch (__) { return "[value]"; }
    }
  }
  function push(level, args) {
    try {
      var line = slice.call(args).map(text).join(" ");
      if (line.length > TEXT) line = line.slice(0, TEXT) + "…";
      entries.push([level, line, now()]);
      if (entries.length > MAX) { entries.shift(); dropped++; }
    } catch (_) {}
  }
  ["log", "info", "warn", "error", "debug"].forEach(function (level) {
    var original = console[level];
    if (typeof original !== "function") return;
    console[level] = function () { push(level, arguments); return original.apply(this, arguments); };
  });
  window.addEventListener("error", function (event) {
    var where = event.filename ? " (" + event.filename + ":" + event.lineno + ")" : "";
    push("error", [event.error ? text(event.error) : String(event.message) + where]);
  });
  window.addEventListener("unhandledrejection", function (event) {
    push("error", ["Unhandled promise rejection: " + text(event.reason)]);
  });
  Object.defineProperty(window, "__glyphPreviewConsole", {
    value: function () {
      var out = stringify({ e: entries.splice(0, entries.length), d: dropped });
      dropped = 0;
      return out;
    },
    configurable: false, enumerable: false, writable: false
  });
})();"#;

/// Evaluated by Glyph to read the list. Always returns a string, even if the
/// page replaced or broke the function, because wry serializes the result.
/// The page can still change what the list's methods return, so a result
/// longer than MAX_RESULT_BYTES characters is dropped in the page, before it
/// is copied to Glyph.
pub const DRAIN_SCRIPT: &str = "(function(){try{var f=window.__glyphPreviewConsole;if(typeof f!=='function')return '';var r=f();return typeof r==='string'&&r.length<=1000000?r:'';}catch(_){return '';}})()";

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ConsoleEntry {
    pub level: &'static str,
    pub text: String,
    /// Milliseconds since the epoch, as the page's clock reported it.
    pub at: f64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct ConsoleDrain {
    pub entries: Vec<ConsoleEntry>,
    /// Entries the page logged that did not fit in its list.
    pub dropped: u64,
}

fn level(value: &Value) -> &'static str {
    match value.as_str() {
        Some("info") => "info",
        Some("warn") => "warn",
        Some("error") => "error",
        Some("debug") => "debug",
        _ => "log",
    }
}

fn clean(text: &str) -> String {
    let mut out: String = text
        .chars()
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
        .take(MAX_TEXT)
        .collect();
    if text.chars().count() > MAX_TEXT {
        out.push('…');
    }
    out
}

/// Parse what the drain expression returned through wry: a JSON string
/// literal holding the page's JSON. Anything unexpected yields nothing.
pub fn parse_drain(raw: &str) -> ConsoleDrain {
    if raw.len() > MAX_RESULT_BYTES {
        return ConsoleDrain::default();
    }
    let Ok(inner) = serde_json::from_str::<String>(raw) else { return ConsoleDrain::default() };
    let Ok(value) = serde_json::from_str::<Value>(&inner) else { return ConsoleDrain::default() };
    let entries = value
        .get("e")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .rev()
                .take(MAX_ENTRIES)
                .rev()
                .filter_map(|item| {
                    let item = item.as_array()?;
                    let text = item.get(1)?.as_str()?;
                    let at = item.get(2).and_then(Value::as_f64).filter(|at| at.is_finite()).unwrap_or(0.0);
                    Some(ConsoleEntry { level: level(item.first()?), text: clean(text), at })
                })
                .collect()
        })
        .unwrap_or_default();
    let dropped = value.get("d").and_then(Value::as_u64).unwrap_or(0).min(1_000_000);
    ConsoleDrain { entries, dropped }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wrap(inner: &str) -> String {
        serde_json::to_string(inner).unwrap()
    }

    #[test]
    fn a_drain_is_parsed_into_bounded_plain_entries() {
        let raw = wrap(r#"{"e":[["error","Boom\u0007\nstack",1700000000000],["warn","careful",1],["bogus","level?",2]],"d":3}"#);
        let drain = parse_drain(&raw);
        assert_eq!(drain.dropped, 3);
        assert_eq!(drain.entries.len(), 3);
        assert_eq!(drain.entries[0].level, "error");
        assert_eq!(drain.entries[0].text, "Boom\nstack");
        assert_eq!(drain.entries[1].level, "warn");
        assert_eq!(drain.entries[2].level, "log");
    }

    #[test]
    fn hostile_or_broken_results_yield_nothing() {
        for raw in ["", "null", "42", "{}", "\"not json\"", "\"[1,2]\"", "[\"e\"]"] {
            assert_eq!(parse_drain(raw), ConsoleDrain::default(), "{raw}");
        }
        assert_eq!(parse_drain(&"x".repeat(MAX_RESULT_BYTES + 1)), ConsoleDrain::default());
        assert!(DRAIN_SCRIPT.contains(&format!("r.length<={MAX_RESULT_BYTES}?r:''")), "the page drops an oversized result");
        let odd = wrap(r#"{"e":[[1,2,3],"x",["log",{"t":1},0],["log","ok","soon"]],"d":-4}"#);
        let drain = parse_drain(&odd);
        assert_eq!(drain.entries.len(), 1);
        assert_eq!(drain.entries[0].text, "ok");
        assert_eq!(drain.entries[0].at, 0.0);
        assert_eq!(drain.dropped, 0);
    }

    #[test]
    fn long_text_and_long_lists_are_cut() {
        let long = "y".repeat(MAX_TEXT + 50);
        let many: Vec<String> = (0..MAX_ENTRIES + 20).map(|i| format!(r#"["log","{i}",{i}]"#)).collect();
        let raw = wrap(&format!(r#"{{"e":[["info","{long}",0],{}],"d":0}}"#, many.join(",")));
        let drain = parse_drain(&raw);
        assert_eq!(drain.entries.len(), MAX_ENTRIES);
        assert_eq!(drain.entries.last().unwrap().text, format!("{}", MAX_ENTRIES + 19));
        let cut = parse_drain(&wrap(&format!(r#"{{"e":[["info","{long}",0]]}}"#)));
        assert_eq!(cut.entries[0].text.chars().count(), MAX_TEXT + 1);
    }

    #[test]
    fn the_scripts_keep_their_safety_properties() {
        // The page cannot replace the reader, and the reader always yields a string.
        assert!(CAPTURE_SCRIPT.contains("configurable: false, enumerable: false, writable: false"));
        assert!(CAPTURE_SCRIPT.contains("window.top !== window"));
        assert!(CAPTURE_SCRIPT.contains("MAX = 200, TEXT = 2000"));
        assert!(DRAIN_SCRIPT.contains("typeof r==='string'&&r.length<=1000000?r:''"));
        assert!(DRAIN_SCRIPT.contains("catch(_){return '';}"));
        // No route back into Glyph from the page.
        for forbidden in ["__TAURI", "ipc", "postMessage", "webkit.messageHandlers", "fetch(", "XMLHttpRequest"] {
            assert!(!CAPTURE_SCRIPT.contains(forbidden), "{forbidden}");
            assert!(!DRAIN_SCRIPT.contains(forbidden), "{forbidden}");
        }
    }
}
