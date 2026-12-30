/**
 * Addresses as previews show, keep and hand on. The native side decides what
 * a preview may load (src-tauri/src/browser/policy.rs); these helpers only
 * decide what Glyph shows, stores and gives to the system browser.
 */

function parse(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** The address without `user:password@`. Unparsable text is returned as is. */
export function withoutCredentials(value: string): string {
  const url = parse(value);
  if (!url || (!url.username && !url.password)) return value;
  url.username = "";
  url.password = "";
  return url.toString();
}

/**
 * What "Open in system browser" may hand to macOS: an http or https address
 * without credentials, or nothing. Local files, data, javascript and every
 * other scheme stay inside Glyph.
 */
export function externalTarget(value: string | null | undefined): string | null {
  const url = value ? parse(value.trim()) : null;
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname) return null;
  url.username = "";
  url.password = "";
  return url.toString();
}

/**
 * A path or route segment that may be a token or an identifier rather than
 * a name: long, or long enough and mixing letters with digits (a reset
 * code, a UUID, a JWT).
 */
export function looksSecretSegment(segment: string): boolean {
  let text = segment;
  try {
    text = decodeURIComponent(segment);
  } catch {
    // Kept as written.
  }
  return text.length >= 32 || (text.length >= 16 && /[a-z]/i.test(text) && /\d/.test(text));
}

/**
 * The address a restored preview reopens: http, https or a local file,
 * kept only as far as it cannot carry a secret. Credentials and the query
 * are always dropped, whatever their names (`?token=`, `?refreshToken=`,
 * Jupyter's `?token=`). A fragment stays only as a plain route
 * (`#/settings`). A path or route segment that looks like a token keeps
 * the origin alone. Returns null for anything a preview would not reopen.
 */
export function persistableAddress(value: string | null | undefined): string | null {
  const url = value ? parse(value.trim()) : null;
  if (!url) return null;
  url.search = "";
  if (url.protocol === "file:") {
    url.hash = "";
    return url.toString();
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.username = "";
  url.password = "";
  const route = /^#\/[^?&=]*$/.test(url.hash) ? url.hash.slice(1) : "";
  url.hash = "";
  if (url.pathname.split("/").some(looksSecretSegment)) return `${url.origin}/`;
  if (route && !route.split("/").some(looksSecretSegment)) url.hash = route;
  return url.toString();
}

/** localhost, *.localhost, 127.0.0.0/8, 0.0.0.0, [::1], [::]. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1" || host === "::" || host === "0.0.0.0") return true;
  if (/^::ffff:(127\.|7f)/.test(host)) return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

export type AddressKind =
  | { kind: "local-server"; host: string; port: string }
  | { kind: "web"; host: string; secure: boolean }
  | { kind: "file"; name: string }
  | { kind: "other" };

/** What an address is, for the chrome's identification chip. */
export function addressKind(value: string | null | undefined): AddressKind {
  const url = value ? parse(value) : null;
  if (!url) return { kind: "other" };
  if (url.protocol === "file:") {
    const name = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
    return { kind: "file", name };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { kind: "other" };
  if (isLoopbackHost(url.hostname)) {
    return { kind: "local-server", host: url.hostname, port: url.port || (url.protocol === "https:" ? "443" : "80") };
  }
  return { kind: "web", host: url.host, secure: url.protocol === "https:" };
}

/** A short name for a preview tab before the page reports a title. */
export function addressTitle(value: string | null | undefined): string {
  const kind = addressKind(value);
  switch (kind.kind) {
    case "local-server": return `${kind.host === "127.0.0.1" ? "localhost" : kind.host}:${kind.port}`;
    case "web": return kind.host.replace(/^www\./, "");
    case "file": return kind.name || "Local file";
    default: return "New preview";
  }
}

/** The address as the field shows it while not editing: no `https://`, no lone `/`. */
export function addressForField(value: string | null | undefined): string {
  if (!value) return "";
  const url = parse(value);
  if (!url) return value;
  if (url.protocol === "file:") return decodeURIComponent(url.pathname);
  const shown = withoutCredentials(value).replace(/^https:\/\//, "");
  return shown.endsWith("/") && url.pathname === "/" && !url.search && !url.hash ? shown.slice(0, -1) : shown;
}

/**
 * What someone typed, as the address the preview asks the native side for:
 * a local server gets http, a host name https. The native side decides what
 * actually loads (policy.rs normalize_address) and may still refuse it; this
 * only gives the preview a stable address to show and keep meanwhile.
 */
export function typedAddress(text: string): string {
  const value = text.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(value)) return value;
  const host = value.split(/[/?#]/)[0].replace(/:\d+$/, "");
  // A local server, or a numeric address on this network, is plain http.
  if (isLoopbackHost(host) || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return `http://${value}`;
  if (/\s/.test(value) || (!host.includes(".") && !/:\d+/.test(value))) return value;
  return `https://${value}`;
}

/** A typed or requested local path: absolute, `~/…` or a `file:` address. */
export function looksLocalPath(text: string): boolean {
  const value = text.trim();
  return value.startsWith("/") || value === "~" || value.startsWith("~/") || /^file:/i.test(value);
}

/** The path a `file:` address names, decoded; null for anything else. */
export function fileUrlPath(value: string): string | null {
  const url = parse(value.trim());
  if (!url || url.protocol !== "file:" || (url.hostname && url.hostname !== "localhost")) return null;
  try {
    return decodeURIComponent(url.pathname) || null;
  } catch {
    return null;
  }
}

/** A local path as the `file:` address the native side opens. */
export function localFileUrl(path: string): string {
  const url = new URL("file:///");
  url.pathname = path;
  return url.href;
}
