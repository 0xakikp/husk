/**
 * Whether a window-level tab shortcut may act on a keydown from `target`.
 *
 * Form fields keep their keys. The terminal's xterm textarea does not block
 * workspace shortcuts. The Monaco editor passes through only ⌘/Ctrl+1–9 tab
 * switching: Monaco binds no plain modifier+digit chord, and every other
 * modifier key (⌘T, ⌘⇧W, ⌘⇧A, ⌘⇧V…) stays with the editor as before.
 *
 * Ctrl+Tab and Ctrl+⇧Tab step through every tab from any field outside a
 * dialog. They reach file tabs, Settings and Ask Glyph, each of which focuses
 * a field, so a field that kept them would end the cycle there. No field binds
 * the chord: Monaco binds only Tab and ⇧Tab. Inside a dialog they stay with it.
 *
 * Phase 09: ⌘/Ctrl+⇧V (clipboard history) also works from plain text fields
 * such as the Ask Glyph input. The picker only copies the chosen entry and
 * returns focus to the field, so ⌘V then pastes it there. Plain fields have
 * no other ⌘⇧V binding; Monaco keeps the chord.
 */
export function globalTabShortcutAllowed(
  target: EventTarget | null,
  event: { code: string; shiftKey: boolean; altKey: boolean },
): boolean {
  const element = target instanceof HTMLElement ? target : null;
  const tag = element?.tagName.toLowerCase() ?? "";
  const editing = tag === "input" || tag === "textarea" || tag === "select" || !!element?.isContentEditable;
  if (!editing) return true;
  if (element?.closest(".xterm")) return true;
  if (event.code === "Tab" && !event.altKey) return !element?.closest('[role="dialog"], [role="alertdialog"]');
  if (event.code === "KeyV" && event.shiftKey && !event.altKey && !element?.closest(".monaco-editor")
    && (tag === "input" || tag === "textarea" || !!element?.isContentEditable)) return true;
  return !!element?.closest(".monaco-editor") && /^Digit[1-9]$/.test(event.code) && !event.shiftKey && !event.altKey;
}

const IS_MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

/**
 * The app modifier for unshifted letter and zoom shortcuts (⌘B, ⌘K, ⌘T, ⌘=…).
 * Phase 09 audit: on macOS these also fired on Ctrl, which took readline's
 * Ctrl+B (back a character), Ctrl+K (kill to end of line), Ctrl+T (transpose)
 * and Ctrl+- (undo) from the terminal. On macOS only ⌘ counts. Elsewhere Ctrl
 * is the platform's app modifier and the behaviour is unchanged (recorded as
 * a pending decision).
 */
export function appModifier(event: { metaKey: boolean; ctrlKey: boolean }, mac = IS_MAC): boolean {
  return mac ? event.metaKey : event.metaKey || event.ctrlKey;
}

/**
 * Reopen Closed Terminal (operator decision 2026-12-23, conflict tested):
 * ⌘⇧T on macOS, where Ctrl+Shift+T must stay with the shell (it reaches
 * readline as ^T, transpose); Ctrl+Shift+T on Windows and Linux, matching VS
 * Code and browsers. The Windows key is the OS's, and Alt is excluded so AltGr
 * (Ctrl+Alt on Windows) layouts keep their characters. Matches the physical key
 * or the produced letter, like every other global shortcut.
 */
export function isReopenClosedShortcut(
  event: { key: string; code: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean },
  mac = IS_MAC,
): boolean {
  if (!event.shiftKey || event.altKey) return false;
  if (event.key.toLowerCase() !== "t" && event.code !== "KeyT") return false;
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}
