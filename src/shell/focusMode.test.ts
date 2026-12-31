// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { focusShortcutAllowed, focusShortcutAria, focusShortcutLabel, isFocusModeShortcut, settleFocusAfterFocusMode } from "./focusMode";

const enter = { key: "Enter", code: "Enter", metaKey: false, ctrlKey: false, shiftKey: true, altKey: false };

function inside(selector: { className?: string; role?: string }, tag = "textarea") {
  const host = document.createElement("div");
  if (selector.className) host.className = selector.className;
  if (selector.role) host.setAttribute("role", selector.role);
  const field = document.createElement(tag);
  host.append(field);
  document.body.append(host);
  return field;
}
afterEach(() => { document.body.innerHTML = ""; });

describe("Focus Mode shortcut", () => {
  it("is ⌘⇧Enter on macOS and Ctrl+Shift+Enter elsewhere, by key or by physical key", () => {
    expect(isFocusModeShortcut({ ...enter, metaKey: true }, true)).toBe(true);
    expect(isFocusModeShortcut({ ...enter, ctrlKey: true }, false)).toBe(true);
    expect(isFocusModeShortcut({ ...enter, key: "Process", metaKey: true }, true)).toBe(true);
    expect(isFocusModeShortcut({ ...enter, code: "NumpadEnter", metaKey: true }, true)).toBe(true);
    expect(isFocusModeShortcut({ ...enter, key: "Enter", code: "NumpadEnter", ctrlKey: true }, false)).toBe(true);
    // An input method can report the keypad key as "Process": the physical key decides.
    expect(isFocusModeShortcut({ ...enter, key: "Process", code: "NumpadEnter", metaKey: true }, true)).toBe(true);
  });

  it("never matches Escape, the other platform's modifier, Alt, or a missing Shift", () => {
    expect(isFocusModeShortcut({ ...enter, key: "Escape", code: "Escape", metaKey: true }, true)).toBe(false);
    expect(isFocusModeShortcut({ ...enter, key: "Escape", code: "Escape", ctrlKey: true }, false)).toBe(false);
    // Ctrl+Shift+Enter on macOS reaches the terminal; ⌘ is not the modifier elsewhere.
    expect(isFocusModeShortcut({ ...enter, ctrlKey: true }, true)).toBe(false);
    expect(isFocusModeShortcut({ ...enter, metaKey: true }, false)).toBe(false);
    expect(isFocusModeShortcut({ ...enter, metaKey: true, ctrlKey: true }, true)).toBe(false);
    expect(isFocusModeShortcut({ ...enter, metaKey: true, ctrlKey: true }, false)).toBe(false);
    expect(isFocusModeShortcut({ ...enter, metaKey: true, altKey: true }, true)).toBe(false);
    expect(isFocusModeShortcut({ ...enter, ctrlKey: true, altKey: true }, false)).toBe(false);
    expect(isFocusModeShortcut({ ...enter, metaKey: true, shiftKey: false }, true)).toBe(false);
    expect(isFocusModeShortcut({ ...enter, ctrlKey: true, shiftKey: false }, false)).toBe(false);
    expect(isFocusModeShortcut({ ...enter, key: "a", code: "KeyA", metaKey: true }, true)).toBe(false);
  });

  it("writes the chord for each platform", () => {
    expect(focusShortcutLabel(true)).toBe("⌘⇧↩");
    expect(focusShortcutLabel(false)).toBe("Ctrl+Shift+Enter");
    expect(focusShortcutAria(true)).toBe("Meta+Shift+Enter");
    expect(focusShortcutAria(false)).toBe("Control+Shift+Enter");
  });
});

describe("Focus Mode shortcut scope", () => {
  it("acts from the terminal and from targets that take no text", () => {
    expect(focusShortcutAllowed(inside({ className: "xterm" }))).toBe(true);
    expect(focusShortcutAllowed(document.body)).toBe(true);
    expect(focusShortcutAllowed(window)).toBe(true);
    expect(focusShortcutAllowed(inside({ className: "husk-tab-bar" }, "button"))).toBe(true);
  });

  it("leaves the chord to text fields, the editor, dialogs and menus", () => {
    expect(focusShortcutAllowed(inside({}, "input"))).toBe(false);
    expect(focusShortcutAllowed(inside({}, "textarea"))).toBe(false);
    expect(focusShortcutAllowed(inside({}, "select"))).toBe(false);
    const editable = inside({}, "div");
    editable.contentEditable = "true";
    expect(focusShortcutAllowed(editable)).toBe(false);
    // Monaco's own textarea: "insert line above" stays with the editor.
    expect(focusShortcutAllowed(inside({ className: "monaco-editor" }))).toBe(false);
    expect(focusShortcutAllowed(inside({ role: "dialog" }, "button"))).toBe(false);
    expect(focusShortcutAllowed(inside({ role: "alertdialog" }, "button"))).toBe(false);
    expect(focusShortcutAllowed(inside({ role: "menu" }, "button"))).toBe(false);
  });
});

describe("Focus Mode keyboard focus", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  function focused(tag: string, onScreen: boolean) {
    const element = document.createElement(tag);
    document.body.append(element);
    element.focus();
    vi.spyOn(element, "getClientRects").mockReturnValue((onScreen ? [{}] : []) as unknown as DOMRectList);
    return element;
  }

  it("stays where the user is while that element is still on screen", () => {
    const pane = focused("textarea", true);
    const terminal = vi.fn();
    settleFocusAfterFocusMode(document, terminal);
    expect(terminal).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(pane);
  });

  it("moves to the focused terminal when Focus hid the focused control, or nothing holds focus", () => {
    focused("button", false);
    const terminal = vi.fn();
    settleFocusAfterFocusMode(document, terminal);
    expect(terminal).toHaveBeenCalledOnce();
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    settleFocusAfterFocusMode(document, terminal);
    expect(terminal).toHaveBeenCalledTimes(2);
  });

  it("moves to the focused terminal when focus was left in a closing, inert surface such as the Command Center", () => {
    const palette = document.createElement("div");
    document.body.append(palette);
    const field = document.createElement("input");
    palette.append(field);
    field.focus();
    palette.setAttribute("inert", "");
    vi.spyOn(field, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    expect(document.activeElement).toBe(field);
    const terminal = vi.fn();
    settleFocusAfterFocusMode(document, terminal);
    expect(terminal).toHaveBeenCalledOnce();
  });

  it("moves to the selected tab when no terminal is showing", () => {
    document.body.insertAdjacentHTML("beforeend",
      '<div class="husk-tab-bar"><button role="tab" aria-selected="false">notes</button><button role="tab" aria-selected="true">index.ts</button></div>');
    focused("button", false);
    settleFocusAfterFocusMode(document, null);
    expect(document.activeElement?.textContent).toBe("index.ts");
  });
});

describe("Focus Mode and Ask Glyph", () => {
  const app = readFileSync(resolve("src/App.tsx"), "utf8");
  const block = (start: string) => app.slice(app.indexOf(start), app.indexOf("}, [", app.indexOf(start)));

  it("ends Focus, commits the layout, then gives an open composer the keyboard or opens a closed one", () => {
    const reveal = block("const revealComposer = useCallback(() => {");
    expect(reveal).toMatch(/flushSync\(\(\) => setFocusMode\(false\)\);\s*if \(isComposerOpen\(\)\) focusComposer\(\);\s*else toggleComposer\(\);/);
    const toggle = block("const toggleOrRevealComposer = useCallback(() => {");
    expect(toggle).toContain("if (!focusModeRef.current) { toggleComposer(); return; }");
    expect(toggle).toContain("revealComposer();");
    expect(app).toContain("const reviewFromFocus = revealComposer;");
  });
});

describe("Focus Mode stylesheet", () => {
  const css = readFileSync(resolve("src/shell/FocusMode.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const hidden = /\.precision-app\[data-focus-mode\]\s*:is\(([^)]*)\)\s*\{\s*display:\s*none\s*!important;\s*\}/.exec(css);

  it("hides exactly the workspace chrome, never a terminal or the safety strips", () => {
    expect(hidden).not.toBeNull();
    const selectors = hidden![1].split(",").map((item) => item.trim()).filter(Boolean);
    expect(selectors).toEqual([
      ".husk-app-header",
      ".precision-sidebar-region",
      ".precision-file-path",
      ".precision-footer",
      ".precision-surface-row > .composer-panel",
      ".session-outline",
      ".precision-focus-optional",
      ".workflow-draft-bar",
    ]);
    expect(css).not.toMatch(/xterm|terminal-stack|pane-leaf|failure|environment|sensitive/i);
  });

  it("changes the layout in one step, with no transition or animation", () => {
    expect(css).not.toMatch(/transition|animation|@keyframes/);
    expect(css).toMatch(/\.precision-focus-optional\s*\{\s*display:\s*contents;\s*\}/);
  });
});
