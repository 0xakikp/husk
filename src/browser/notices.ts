import type { BlockedNotice, BlockedReason } from "./client";
import { addressForField } from "./address";

/**
 * Words for what the native side refused. The page never learns any of this;
 * these notices are for the person, and only a click acts on one.
 */
export function blockedNoticeText(notice: BlockedNotice): string {
  // Native sends whole web and file addresses, and only the scheme otherwise.
  const where = /^(https?|file):/i.test(notice.url) ? addressForField(notice.url) : notice.url;
  switch (notice.reason) {
    case "popup":
      return notice.url.startsWith("file:")
        ? `This page asked to open ${where || "another file"} in a new window.`
        : `This page asked to open ${where || "a page"} in a new window. Previews never open windows by themselves.`;
    case "download":
      return `This page started a download${notice.name ? ` of ${notice.name}` : ""}. Previews never save files.`;
    case "glyph":
      return "This page tried to open Glyph’s own interface, which previews never show.";
    case "leaves-local":
      return `This local preview tried to open ${where || "a web address"}. Web pages open in a web preview of their own, so this folder stays private.`;
    case "needs-local":
      return "This page tried to open a local file. A web page never opens local files: type the file’s path in the address field, or choose Preview an HTML File.";
    case "outside-folder":
      return "This page tried to open a file that is not in the folder this preview was opened from.";
    case "hidden-file":
      return "This page tried to open a hidden file (such as .env or .git). Previews never show hidden files.";
    case "scheme":
      return `This page tried to open a ${where || "non-web"} address. Previews open http and https pages only.`;
    default:
      return unreachable(notice.reason);
  }
}

function unreachable(reason: never): string {
  return `This page tried something previews do not allow (${String(reason)}).`;
}

/**
 * Refusals that are mostly a page's own plumbing (an iframe on `data:` or
 * `blob:`, `about:` frames) go to the preview's diagnostics, not a banner.
 */
export function isQuietRefusal(notice: BlockedNotice): boolean {
  return notice.reason === "scheme" && /^(data|blob|about):$/i.test(notice.url);
}

export const BLOCKED_REASONS: readonly BlockedReason[] = [
  "popup",
  "download",
  "scheme",
  "glyph",
  "leaves-local",
  "needs-local",
  "outside-folder",
  "hidden-file",
];
