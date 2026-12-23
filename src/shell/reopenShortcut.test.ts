// Conflict test for Reopen Closed Terminal (operator decision 2026-12-23):
// ⌘⇧T on macOS, Ctrl+Shift+T on Windows and Linux.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { appModifier, isReopenClosedShortcut } from "./shortcutScope";

const key = (mods: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>>, k = "T", code = "KeyT") =>
  ({ key: k, code, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods });

it("uses ⌘⇧T on macOS and leaves Ctrl+Shift+T to the shell (^T, transpose)", () => {
  expect(isReopenClosedShortcut(key({ metaKey: true, shiftKey: true }), true)).toBe(true);
  expect(isReopenClosedShortcut(key({ ctrlKey: true, shiftKey: true }), true)).toBe(false);
  expect(isReopenClosedShortcut(key({ metaKey: true, ctrlKey: true, shiftKey: true }), true)).toBe(false);
});

it("uses Ctrl+Shift+T on Windows and Linux, never the OS key or AltGr", () => {
  expect(isReopenClosedShortcut(key({ ctrlKey: true, shiftKey: true }), false)).toBe(true);
  // Windows key (metaKey) belongs to the OS.
  expect(isReopenClosedShortcut(key({ metaKey: true, shiftKey: true }), false)).toBe(false);
  // AltGr arrives as Ctrl+Alt on Windows; with Shift it types characters.
  expect(isReopenClosedShortcut(key({ ctrlKey: true, altKey: true, shiftKey: true }), false)).toBe(false);
});

it("never collides with the adjacent new-tab chord, unshifted T or plain typing", () => {
  for (const mac of [true, false]) {
    // ⌘T / Ctrl+T (new tab) stays new tab.
    const newTab = key(mac ? { metaKey: true } : { ctrlKey: true }, "t");
    expect(isReopenClosedShortcut(newTab, mac)).toBe(false);
    expect(appModifier(newTab, mac)).toBe(true);
    // Shift+T alone is a capital T in the terminal or a field.
    expect(isReopenClosedShortcut(key({ shiftKey: true }), mac)).toBe(false);
    // Other shifted chords nearby (⇧W close tab, ⇧A switcher, ⇧L Ask Glyph).
    for (const [k, code] of [["W", "KeyW"], ["A", "KeyA"], ["L", "KeyL"]]) {
      expect(isReopenClosedShortcut(key(mac ? { metaKey: true, shiftKey: true } : { ctrlKey: true, shiftKey: true }, k, code), mac)).toBe(false);
    }
  }
});

it("matches the physical key on other layouts and IMEs", () => {
  expect(isReopenClosedShortcut(key({ ctrlKey: true, shiftKey: true }, "Process", "KeyT"), false)).toBe(true);
  expect(isReopenClosedShortcut(key({ metaKey: true, shiftKey: true }, "Dead", "KeyT"), true)).toBe(true);
});

it("is the only shifted-T binding in the app and the documented one", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  expect(app.match(/isReopenClosedShortcut\(e\)/g)).toHaveLength(1);
  expect(app).not.toMatch(/hit\(e, "t", "KeyT"\)/);
  const dialog = readFileSync(new URL("../shortcuts/ShortcutsDialog.tsx", import.meta.url), "utf8");
  expect(dialog).toContain("⌘ Shift T (macOS) · Ctrl Shift T");
});
