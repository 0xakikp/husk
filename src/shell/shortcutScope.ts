/**
 * Whether a window-level tab shortcut may act on a keydown from `target`.
 *
 * Form fields keep their keys. The terminal's xterm textarea does not block
 * workspace shortcuts. The Monaco editor passes through only ⌘/Ctrl+1–9 tab
 * switching: Monaco binds no plain modifier+digit chord, and every other
 * modifier key (⌘T, ⌘⇧W, ⌘⇧A, ⌘⇧V…) stays with the editor as before.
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
  return !!element?.closest(".monaco-editor") && /^Digit[1-9]$/.test(event.code) && !event.shiftKey && !event.altKey;
}
