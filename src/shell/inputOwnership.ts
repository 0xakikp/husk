/* Input ownership (Phase 08B).
 *
 * One surface owns the keyboard at a time: a terminal pane, the editor, Ask
 * Glyph's composer, the Command Center, Settings or a dialog. Rules:
 *   1. A surface that opens on request takes focus in the same task as the
 *      request, never on a timer, so keys typed after the request go to it and
 *      keys typed before it went to the previous owner. Nothing is split.
 *   2. An open modal dialog keeps the keyboard. A panel opening behind it does
 *      not take focus.
 *   3. A surface that closes while it owns the keyboard hands it back to the
 *      element that owned it before, if that is still visible, or to a
 *      fallback (the active terminal). Focus is never left on <body>, where
 *      keys silently go nowhere.
 * These helpers decide ownership only; they never submit or send anything. */

export function isVisibleElement(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  if (element.closest('[aria-hidden="true"], [inert], [hidden]')) return false;
  return element.getClientRects().length > 0 || element === document.activeElement;
}

/** The element to hand focus back to when `surface` closes. */
export function captureReturnFocus(surface: Element | null): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  if (surface?.contains(active)) return null;
  return active;
}

/** True when a modal dialog outside `surface` currently owns the keyboard. */
export function modalOwnsInput(surface: Element | null): boolean {
  for (const dialog of document.querySelectorAll('[aria-modal="true"], dialog[open]')) {
    if (surface?.contains(dialog) || dialog.contains(surface)) continue;
    if (dialog.isConnected && !dialog.closest('[aria-hidden="true"], [hidden]')) return true;
  }
  return false;
}

/** Whether `surface` (or nothing at all) owns the keyboard right now, so that
 *  closing it must hand focus on. */
export function surfaceOwnsInput(surface: Element | null): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !!surface?.contains(active);
}

/** Hand the keyboard back after `surface` closed. Returns what got focus. */
export function restoreInputOwner(previous: HTMLElement | null, fallback?: () => void): "previous" | "fallback" | "none" {
  if (isVisibleElement(previous)) {
    previous.focus({ preventScroll: true });
    if (document.activeElement === previous) return "previous";
  }
  if (fallback) { fallback(); return "fallback"; }
  return "none";
}
