import { describe, expect, it } from "vitest";
import { hintParts, readShortcut } from "./shortcutHint";

describe("readShortcut", () => {
  it.each([
    ["Ctrl/Cmd+Shift+W", "⌘⇧W", "Command+Shift+W", "Ctrl+Shift+W", "Control+Shift+W"],
    ["Cmd/Ctrl+Shift+B", "⌘⇧B", "Command+Shift+B", "Ctrl+Shift+B", "Control+Shift+B"],
    ["Cmd/Ctrl+Shift+Enter", "⌘⇧↵", "Command+Shift+Enter", "Ctrl+Shift+Enter", "Control+Shift+Enter"],
    ["Ctrl+Tab", "⌃⇥", "Control+Tab", "Ctrl+Tab", "Control+Tab"],
    ["Alt+S", "⌥S", "Option+S", "Alt+S", "Alt+S"],
    ["Alt+Up", "⌥↑", "Option+Up", "Alt+↑", "Alt+Up"],
    ["Ctrl/Cmd+.", "⌘.", "Command+.", "Ctrl+.", "Control+."],
    ["Ctrl/Cmd++", "⌘+", "Command++", "Ctrl++", "Control++"],
    ["ctrl+shift+f5", "⌃⇧F5", "Control+Shift+F5", "Ctrl+Shift+F5", "Control+Shift+F5"],
    ["Enter", "↵", "Enter", "Enter", "Enter"],
  ])("shows %s as the platform writes it", (text, cap, name, otherCap, otherName) => {
    expect(readShortcut(text, true)).toEqual({ cap, name });
    expect(readShortcut(text, false)).toEqual({ cap: otherCap, name: otherName });
  });

  it.each(["", "+", "++", "current", "k8s:", "C+D", "Ctrl+", "Ctrl+Shift", "Shift+Shift+A", "Ctrl+Nonsense", "Ctrl + T", "Ctrl+K Ctrl+S", "constructor", "Ctrl+constructor", "1+1"])("leaves %j alone", (text) => {
    expect(readShortcut(text, true)).toBeNull();
    expect(readShortcut(text, false)).toBeNull();
  });
});

describe("hintParts", () => {
  it.each(["current", "open", "empty", "2 panes", "App default · current", "running · reattach", "C+D compile", "k8s:", "x", "Enter"])("keeps %j as words", (hint) => {
    expect(hintParts(hint, true)).toEqual([{ text: hint }]);
  });

  it("turns only the shortcut of a composite hint into keys", () => {
    expect(hintParts("running · reattach · Ctrl/Cmd+Shift+T", true)).toEqual([
      { text: "running · reattach" }, { shortcut: { cap: "⌘⇧T", name: "Command+Shift+T" } },
    ]);
    expect(hintParts("new shell in same folder · 2 panes · Ctrl/Cmd+Shift+T", false)).toEqual([
      { text: "new shell in same folder · 2 panes" }, { shortcut: { cap: "Ctrl+Shift+T", name: "Control+Shift+T" } },
    ]);
    expect(hintParts("Ctrl/Cmd+T · active terminal · pinned", true)).toEqual([
      { shortcut: { cap: "⌘T", name: "Command+T" } }, { text: "active terminal · pinned" },
    ]);
  });
});
