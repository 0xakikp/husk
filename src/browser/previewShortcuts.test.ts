// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { isBrowserLocationShortcut, keysBelongElsewhere, previewShortcut, shortcutLabel, withShortcut } from "./previewShortcuts";

const key = (init: Partial<KeyboardEvent> & { key: string; code?: string }, target: EventTarget | null = null) => ({
  metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, code: "", target, ...init,
}) as Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "target">;

describe("the address shortcut", () => {
  it("is ⌘L on macOS and Ctrl+L elsewhere, never ⌘⇧L (Ask Glyph)", () => {
    expect(isBrowserLocationShortcut(key({ key: "l", metaKey: true }), true)).toBe(true);
    expect(isBrowserLocationShortcut(key({ key: "l", metaKey: true, shiftKey: true }), true)).toBe(false);
    expect(isBrowserLocationShortcut(key({ key: "l", ctrlKey: true }), true)).toBe(false);
    expect(isBrowserLocationShortcut(key({ key: "l", ctrlKey: true }), false)).toBe(true);
    expect(isBrowserLocationShortcut(key({ key: "Dead", code: "KeyL", metaKey: true }), true)).toBe(true);
  });

  it("leaves Ctrl+L to a focused terminal", () => {
    const terminal = document.createElement("div");
    terminal.className = "xterm";
    const input = document.createElement("textarea");
    terminal.append(input);
    document.body.append(terminal);
    expect(isBrowserLocationShortcut(key({ key: "l", ctrlKey: true }, input), false)).toBe(false);
    terminal.remove();
  });
});

describe("preview shortcuts", () => {
  it("reload, stop, go back and forward on macOS", () => {
    expect(previewShortcut(key({ key: "r", metaKey: true }), true)).toBe("reload");
    expect(previewShortcut(key({ key: "F5" }), true)).toBe("reload");
    expect(previewShortcut(key({ key: ".", metaKey: true }), true)).toBe("stop");
    expect(previewShortcut(key({ key: "[", metaKey: true }), true)).toBe("back");
    expect(previewShortcut(key({ key: "]", metaKey: true }), true)).toBe("forward");
    expect(previewShortcut(key({ key: "r", metaKey: true, shiftKey: true }), true)).toBeNull();
    expect(previewShortcut(key({ key: "r", ctrlKey: true }), true)).toBeNull();
  });

  it("use Ctrl and Alt+arrows elsewhere", () => {
    expect(previewShortcut(key({ key: "r", ctrlKey: true }), false)).toBe("reload");
    expect(previewShortcut(key({ key: "ArrowLeft", altKey: true }), false)).toBe("back");
    expect(previewShortcut(key({ key: "ArrowRight", altKey: true }), false)).toBe("forward");
    expect(previewShortcut(key({ key: "[", metaKey: true }), false)).toBeNull();
    expect(shortcutLabel("stop", false)).toBeNull();
    expect(withShortcut("Stop loading", "stop", false)).toBe("Stop loading");
    expect(withShortcut("Reload", "reload", true)).toBe("Reload (⌘R)");
  });

  it("never take keys from a terminal, the editor or another text field", () => {
    const surface = document.createElement("div");
    const own = document.createElement("input");
    surface.append(own);
    const terminal = document.createElement("div");
    terminal.className = "xterm";
    const shell = document.createElement("textarea");
    terminal.append(shell);
    const editor = document.createElement("div");
    editor.className = "monaco-editor";
    const code = document.createElement("textarea");
    editor.append(code);
    // Focus can also sit on an element that is not a text field: xterm's
    // screen or accessibility rows, Monaco's EditContext input, a pane surface.
    const screen = document.createElement("div");
    screen.tabIndex = 0;
    terminal.append(screen);
    const editContext = document.createElement("div");
    editContext.className = "native-edit-context";
    editContext.tabIndex = 0;
    editor.append(editContext);
    const pane = document.createElement("div");
    pane.setAttribute("data-terminal-surface", "");
    const paneFocus = document.createElement("div");
    paneFocus.tabIndex = 0;
    pane.append(paneFocus);
    const composer = document.createElement("textarea");
    const button = document.createElement("button");
    document.body.append(surface, terminal, editor, pane, composer, button);
    expect(keysBelongElsewhere(shell, surface)).toBe(true);
    expect(keysBelongElsewhere(code, surface)).toBe(true);
    expect(keysBelongElsewhere(screen, surface)).toBe(true);
    expect(keysBelongElsewhere(editContext, surface)).toBe(true);
    expect(keysBelongElsewhere(paneFocus, surface)).toBe(true);
    expect(keysBelongElsewhere(composer, surface)).toBe(true);
    expect(keysBelongElsewhere(own, surface)).toBe(false);
    expect(keysBelongElsewhere(button, surface)).toBe(false);
    expect(keysBelongElsewhere(null, surface)).toBe(false);
    document.body.replaceChildren();
  });
});
