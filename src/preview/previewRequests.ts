import type { PreviewSource } from "../browser/previewStore";

/**
 * `husk preview <path|url>` from a terminal, classified before anything opens.
 * bridge.ts decides who asked: a request keyed by the terminal's own shell
 * opens a quick preview; anything else a terminal displayed (a file shown with
 * cat, a remote banner, a commit message) is only offered, and reaches this
 * only after someone chooses Preview. Either way the text came from a
 * terminal: it is shown without controls, a relative path is never guessed at,
 * and only web addresses and local pages are previewed.
 */

export type PreviewRequest =
  | { kind: "web"; source: PreviewSource & { kind: "web" }; shown: string }
  | { kind: "local"; source: PreviewSource & { kind: "local" }; shown: string }
  /** A relative path: the request does not say which folder it is in. */
  | { kind: "relative"; shown: string }
  | { kind: "unsupported"; shown: string };

const LOCAL_FILE = /\.(?:html?|xhtml|svg|png|jpe?g|gif|webp|avif|bmp|ico|pdf|txt)$/i;
const MAX_SHOWN = 160;

/** Strip controls and bound the length: the text came from a terminal. */
function shownText(value: string): string {
  const flat = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  return flat.length > MAX_SHOWN ? `${flat.slice(0, MAX_SHOWN - 1)}…` : flat;
}

export function classifyPreviewRequest(raw: string, home: string | null = null): PreviewRequest {
  const value = raw.trim();
  const shown = shownText(value);
  if (!value || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) return { kind: "unsupported", shown };
  const expanded = home && (value === "~" || value.startsWith("~/")) ? `${home.replace(/\/+$/, "")}${value.slice(1)}` : value;
  if (expanded.startsWith("/")) {
    // Hidden folders are never previewed (the native side refuses them too).
    if (expanded.split("/").some((part) => part.startsWith("."))) return { kind: "unsupported", shown };
    return { kind: "local", source: { kind: "local", path: expanded }, shown: shownText(expanded) };
  }
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      url.username = "";
      url.password = "";
      return { kind: "web", source: { kind: "web", url: url.toString() }, shown: shownText(url.toString()) };
    } catch {
      return { kind: "unsupported", shown };
    }
  }
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(value)) return { kind: "unsupported", shown };
  if (LOCAL_FILE.test(value.split(/[?#]/)[0]) && !/^[^/]*:\d+/.test(value)) return { kind: "relative", shown };
  // host:port or a bare host, as someone would type it in the address field.
  if (/^(?:localhost|\[::1\]|[\w-]+(?:\.[\w-]+)+|[\d.]+)(?::\d{1,5})?(?:[/?#].*)?$/i.test(value)) {
    const local = /^(?:localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(value);
    try {
      const url = new URL(`${local ? "http" : "https"}://${value}`);
      return { kind: "web", source: { kind: "web", url: url.toString() }, shown: shownText(url.toString()) };
    } catch {
      return { kind: "unsupported", shown };
    }
  }
  return { kind: "unsupported", shown };
}
