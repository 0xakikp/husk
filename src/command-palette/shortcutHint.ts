/** A chord as people read it: one keycap, and its keys in words for assistive
 *  technology. `mac` is passed in so both platforms can be tested. */
export type Shortcut = { cap: string; name: string };
export type HintPart = { text: string } | { shortcut: Shortcut };

type KeyNames = { mac: string; macName: string; other: string; otherName: string };
const key = (mac: string, macName: string, other = macName, otherName = other): KeyNames => ({ mac, macName, other, otherName });

const PRIMARY = key("⌘", "Command", "Ctrl", "Control");
const ALTERNATE = key("⌥", "Option", "Alt");
const MODIFIERS: Record<string, KeyNames> = {
  "ctrl/cmd": PRIMARY, "cmd/ctrl": PRIMARY,
  ctrl: key("⌃", "Control", "Ctrl", "Control"), control: key("⌃", "Control", "Ctrl", "Control"),
  cmd: key("⌘", "Command", "Cmd", "Command"), command: key("⌘", "Command", "Cmd", "Command"),
  alt: ALTERNATE, option: ALTERNATE, "alt/option": ALTERNATE, "option/alt": ALTERNATE,
  shift: key("⇧", "Shift"),
};
const KEYS: Record<string, KeyNames> = {
  enter: key("↵", "Enter"), return: key("↵", "Enter"),
  tab: key("⇥", "Tab"), esc: key("Esc", "Escape", "Esc", "Escape"), escape: key("Esc", "Escape", "Esc", "Escape"),
  space: key("Space", "Space"), backspace: key("⌫", "Delete", "Backspace"), delete: key("⌦", "Forward Delete", "Delete"),
  up: key("↑", "Up", "↑", "Up"), down: key("↓", "Down", "↓", "Down"), left: key("←", "Left", "←", "Left"), right: key("→", "Right", "→", "Right"),
  home: key("Home", "Home"), end: key("End", "End"), pageup: key("PageUp", "Page Up", "PageUp", "Page Up"), pagedown: key("PageDown", "Page Down", "PageDown", "Page Down"),
};
const lookup = (table: Record<string, KeyNames>, name: string) => Object.prototype.hasOwnProperty.call(table, name) ? table[name] : undefined;

/** Reads "Ctrl/Cmd+Shift+W", "Ctrl+Tab" or "Enter"; null for anything else. */
export function readShortcut(text: string, mac: boolean): Shortcut | null {
  const tokens = text.endsWith("++") ? [...text.slice(0, -2).split("+"), "+"] : text.split("+");
  const last = tokens[tokens.length - 1];
  const named = lookup(KEYS, last.toLowerCase())
    ?? (/^F(?:[1-9]|1\d|2[0-4])$/i.test(last) || /^[^\s\p{C}]$/u.test(last) ? key(last.toUpperCase(), last.toUpperCase()) : undefined);
  const modifiers = tokens.slice(0, -1).map((token) => lookup(MODIFIERS, token.toLowerCase()));
  if (!named || modifiers.includes(undefined)) return null;
  const chord = [...modifiers as KeyNames[], named];
  if (new Set(chord.map((part) => part.mac)).size < chord.length) return null;
  return mac
    ? { cap: chord.map((part) => part.mac).join(""), name: chord.map((part) => part.macName).join("+") }
    : { cap: chord.map((part) => part.other).join("+"), name: chord.map((part) => part.otherName).join("+") };
}

/** A command's hint for display. Only a segment that is a whole chord, with a
 *  modifier, becomes a keycap: "running · reattach · Ctrl/Cmd+Shift+T" keeps
 *  its words, and "current" or "k8s:" is left as it is. */
export function hintParts(hint: string, mac: boolean): HintPart[] {
  const parts: HintPart[] = [];
  for (const text of hint.split(" · ")) {
    const shortcut = text.includes("+") ? readShortcut(text, mac) : null;
    const previous = parts[parts.length - 1];
    if (shortcut) parts.push({ shortcut });
    else if (previous && "text" in previous) previous.text += " · " + text;
    else parts.push({ text });
  }
  return parts;
}
