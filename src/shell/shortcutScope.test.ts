// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { globalTabShortcutAllowed } from "./shortcutScope";

function inside(className: string, tag = "textarea") {
  const host = document.createElement("div");
  host.className = className;
  const field = document.createElement(tag);
  host.append(field);
  document.body.append(host);
  return field;
}
const digit = { code: "Digit2", shiftKey: false, altKey: false };

describe("global tab shortcut scope", () => {
  it("allows shortcuts outside editable fields and inside the terminal", () => {
    expect(globalTabShortcutAllowed(document.body, { code: "KeyT", shiftKey: false, altKey: false })).toBe(true);
    expect(globalTabShortcutAllowed(window, digit)).toBe(true);
    expect(globalTabShortcutAllowed(inside("xterm"), { code: "KeyT", shiftKey: false, altKey: false })).toBe(true);
  });

  it("lets ⌘1–9 switch tabs from the Monaco editor but nothing else", () => {
    const editor = inside("monaco-editor");
    expect(globalTabShortcutAllowed(editor, digit)).toBe(true);
    expect(globalTabShortcutAllowed(editor, { code: "Digit0", shiftKey: false, altKey: false })).toBe(false);
    expect(globalTabShortcutAllowed(editor, { code: "KeyT", shiftKey: false, altKey: false })).toBe(false);
    expect(globalTabShortcutAllowed(editor, { ...digit, shiftKey: true })).toBe(false);
    expect(globalTabShortcutAllowed(editor, { ...digit, altKey: true })).toBe(false);
  });

  it("lets Ctrl+Tab step through tabs from any field outside a dialog", () => {
    const tab = { code: "Tab", shiftKey: false, altKey: false };
    expect(globalTabShortcutAllowed(inside("monaco-editor"), tab)).toBe(true);
    expect(globalTabShortcutAllowed(inside("monaco-editor"), { ...tab, shiftKey: true })).toBe(true);
    expect(globalTabShortcutAllowed(inside("composer"), tab)).toBe(true);
    expect(globalTabShortcutAllowed(inside("settings-form", "input"), tab)).toBe(true);
    expect(globalTabShortcutAllowed(inside("monaco-editor"), { ...tab, altKey: true })).toBe(false);
    for (const role of ["dialog", "alertdialog"]) {
      const dialog = document.createElement("div");
      dialog.setAttribute("role", role);
      const field = document.createElement("input");
      dialog.append(field);
      document.body.append(dialog);
      expect(globalTabShortcutAllowed(field, tab)).toBe(false);
      dialog.remove();
    }
  });

  it("keeps form fields' keys", () => {
    expect(globalTabShortcutAllowed(inside("settings-form", "input"), digit)).toBe(false);
    expect(globalTabShortcutAllowed(inside("notes", "select"), digit)).toBe(false);
  });
});

it("lets clipboard history open from plain text fields but not from Monaco", () => {
  const v = { code: "KeyV", shiftKey: true, altKey: false };
  expect(globalTabShortcutAllowed(inside("composer"), v)).toBe(true);
  expect(globalTabShortcutAllowed(inside("search", "input"), v)).toBe(true);
  expect(globalTabShortcutAllowed(inside("monaco-editor"), v)).toBe(false);
  expect(globalTabShortcutAllowed(inside("composer"), { code: "KeyT", shiftKey: false, altKey: false })).toBe(false);
  expect(globalTabShortcutAllowed(inside("composer"), { code: "KeyV", shiftKey: false, altKey: false })).toBe(false);
  expect(globalTabShortcutAllowed(inside("composer", "select"), v)).toBe(false);
});

it("keeps Ctrl for the shell on macOS and uses ⌘ for app shortcuts", async () => {
  const { appModifier } = await import("./shortcutScope");
  expect(appModifier({ metaKey: true, ctrlKey: false }, true)).toBe(true);
  expect(appModifier({ metaKey: false, ctrlKey: true }, true)).toBe(false);
  expect(appModifier({ metaKey: false, ctrlKey: true }, false)).toBe(true);
  expect(appModifier({ metaKey: true, ctrlKey: false }, false)).toBe(true);
});
