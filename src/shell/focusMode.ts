/**
 * True terminal Focus Mode (operator brief 2026-12-24; FOCUS_MODE.md).
 *
 * Focus is presentation only. It hides the workspace chrome around the
 * terminals: the title bar row, the rail and sidebar, the path bar, the docked
 * Ask Glyph, the notes, logs and details dock, the suggestion strips and the
 * status bar. It changes no layout state, so leaving it shows the sidebar,
 * docks, panels, widths and splits exactly as they were. The hidden parts stay
 * mounted, so running commands, AI requests, drafts and editor buffers carry
 * on. Asking for one of them while Focus is on (⌘B, ⌘⇧L, a sidebar view, an
 * Open logs or note request) ends Focus first and then shows it.
 */

const IS_MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

type ShortcutEvent = { key: string; code: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };

/**
 * ⌘⇧Enter on macOS and Ctrl+Shift+Enter on Windows and Linux: the chord
 * terminal apps use to let the terminal take the window. Escape is never
 * used, because it belongs to the program running in the terminal. Alt is
 * excluded so AltGr layouts keep their characters.
 */
export function isFocusModeShortcut(event: ShortcutEvent, mac = IS_MAC): boolean {
  if (!event.shiftKey || event.altKey) return false;
  if (event.key !== "Enter" && event.code !== "Enter" && event.code !== "NumpadEnter") return false;
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/**
 * Where the shortcut may act: the terminal, the tab strip and other targets
 * that do not take text. Text fields and the editor keep the chord (Monaco
 * uses it for "insert line above"), and an open dialog or menu keeps its keys.
 */
export function focusShortcutAllowed(target: EventTarget | null): boolean {
  const element = target instanceof HTMLElement ? target : null;
  if (element?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return false;
  if (element?.closest(".xterm")) return true;
  const tag = element?.tagName.toLowerCase() ?? "";
  return !(tag === "input" || tag === "textarea" || tag === "select" || !!element?.isContentEditable);
}

/** The shortcut as the platform writes it, for titles and the Command Center. */
export function focusShortcutLabel(mac = IS_MAC): string {
  return mac ? "⌘⇧↩" : "Ctrl+Shift+Enter";
}

/** The same chord for aria-keyshortcuts. */
export function focusShortcutAria(mac = IS_MAC): string {
  return mac ? "Meta+Shift+Enter" : "Control+Shift+Enter";
}

/**
 * After Focus Mode turns on or off, leave keyboard focus where the user is.
 * Only when the change hid the focused element (the pane controls, the
 * sidebar, the docked Ask Glyph), or focus was left in a closing, inert
 * surface such as the Command Center, does focus move: to the focused
 * terminal when terminals are showing, otherwise to the selected tab.
 */
export function settleFocusAfterFocusMode(doc: Document, focusTerminal: (() => void) | null): void {
  const current = doc.activeElement;
  if (current instanceof HTMLElement && current !== doc.body && current.getClientRects().length && !current.closest("[inert]")) return;
  if (focusTerminal) { focusTerminal(); return; }
  doc.querySelector<HTMLElement>('.husk-tab-bar [role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
}
