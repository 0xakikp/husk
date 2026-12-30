/**
 * Keyboard shortcuts for the preview that has the workspace's attention.
 *
 * They act only from Glyph's own interface: while the page itself has
 * keyboard focus, keys belong to the page (WebKit receives them natively and
 * Glyph never sees them). They never take keys from a focused terminal or
 * editor, or from another text field: Ctrl+L and Ctrl+R stay the shell's,
 * and ⌘⇧L stays Ask Glyph's.
 */

export type PreviewShortcut = "location" | "reload" | "stop" | "back" | "forward";

type Key = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "target">;

const isMac = () => typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

/** ⌘L (macOS) or Ctrl+L elsewhere focuses the address field. Phase 09 audit:
 *  it used to accept either modifier and ignore Shift, so ⌘⇧L (Ask Glyph) also
 *  matched, and Ctrl+L (the shell's clear screen) was taken from a focused
 *  terminal while the panel was visible. */
export function isBrowserLocationShortcut(event: Key, mac = isMac()): boolean {
  if (event.shiftKey || event.altKey || !(event.key.toLowerCase() === "l" || event.code === "KeyL")) return false;
  if (mac) return event.metaKey && !event.ctrlKey;
  if (!event.ctrlKey || event.metaKey) return false;
  return !(event.target instanceof Element && event.target.closest(".xterm"));
}

/** Somewhere a preview shortcut must not act: a terminal, the editor, or a
 *  text field that is not the preview's own. */
export function keysBelongElsewhere(target: EventTarget | null, surface: Element | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(".xterm, .monaco-editor, [data-terminal-surface]")) return true;
  const field = target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']");
  return !!field && !(surface && surface.contains(field));
}

export function previewShortcut(event: Key, mac = isMac()): PreviewShortcut | null {
  if (isBrowserLocationShortcut(event, mac)) return "location";
  const primary = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (event.key === "F5" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) return "reload";
  if (primary && !event.altKey && !event.shiftKey) {
    if (event.code === "KeyR" || event.key.toLowerCase() === "r") return "reload";
    if (mac && (event.code === "Period" || event.key === ".")) return "stop";
    if (mac && (event.code === "BracketLeft" || event.key === "[")) return "back";
    if (mac && (event.code === "BracketRight" || event.key === "]")) return "forward";
  }
  if (!mac && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    if (event.key === "ArrowLeft") return "back";
    if (event.key === "ArrowRight") return "forward";
  }
  return null;
}

/** For the shortcut list and button hints; null where there is none. */
export function shortcutLabel(shortcut: PreviewShortcut, mac = isMac()): string | null {
  switch (shortcut) {
    case "location": return mac ? "⌘L" : "Ctrl+L";
    case "reload": return mac ? "⌘R" : "Ctrl+R";
    case "stop": return mac ? "⌘." : null;
    case "back": return mac ? "⌘[" : "Alt+←";
    case "forward": return mac ? "⌘]" : "Alt+→";
  }
}

/** A button's hover text with its shortcut, as the shortcut list names it. */
export function withShortcut(text: string, shortcut: PreviewShortcut, mac = isMac()): string {
  const label = shortcutLabel(shortcut, mac);
  return label ? `${text} (${label})` : text;
}
