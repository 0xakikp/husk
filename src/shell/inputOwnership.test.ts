// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { captureReturnFocus, modalOwnsInput, restoreInputOwner, surfaceOwnsInput } from "./inputOwnership";

let terminal: HTMLTextAreaElement; let panel: HTMLDivElement; let composer: HTMLTextAreaElement;
beforeEach(() => {
  document.body.innerHTML = "";
  terminal = document.createElement("textarea"); terminal.setAttribute("aria-label", "Terminal input");
  panel = document.createElement("div"); composer = document.createElement("textarea"); panel.append(composer);
  document.body.append(terminal, panel);
  // happy-dom has no layout; treat connected elements as rendered.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
    return (this.isConnected ? [{}] : []) as unknown as DOMRectList;
  });
});
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ""; });

it("remembers the previous owner and returns the keyboard to it when the surface closes", () => {
  terminal.focus();
  const previous = captureReturnFocus(panel);
  expect(previous).toBe(terminal);
  composer.focus();
  expect(captureReturnFocus(panel)).toBeNull();
  panel.remove(); // the composer unmounts; focus falls to <body>
  expect(surfaceOwnsInput(panel)).toBe(true);
  const fallback = vi.fn();
  expect(restoreInputOwner(previous, fallback)).toBe("previous");
  expect(document.activeElement).toBe(terminal);
  expect(fallback).not.toHaveBeenCalled();
});

it("falls back to the terminal when the previous owner is gone or hidden, and never leaves body focused silently", () => {
  terminal.focus();
  const previous = captureReturnFocus(panel);
  terminal.remove();
  const fallback = vi.fn();
  expect(restoreInputOwner(previous, fallback)).toBe("fallback");
  expect(fallback).toHaveBeenCalledOnce();
  const hidden = document.createElement("div"); hidden.setAttribute("aria-hidden", "true");
  const editor = document.createElement("textarea"); hidden.append(editor); document.body.append(hidden);
  expect(restoreInputOwner(editor, fallback)).toBe("fallback");
  expect(captureReturnFocus(panel)).toBeNull(); // body is never a return target
});

it("does not hand focus away from a surface the user moved to before closing", () => {
  const other = document.createElement("input"); document.body.append(other);
  other.focus();
  expect(surfaceOwnsInput(panel)).toBe(false);
});

it("lets an open modal dialog keep the keyboard", () => {
  expect(modalOwnsInput(panel)).toBe(false);
  const palette = document.createElement("div"); palette.setAttribute("role", "dialog"); palette.setAttribute("aria-modal", "true");
  document.body.append(palette);
  expect(modalOwnsInput(panel)).toBe(true);
  palette.setAttribute("hidden", "");
  expect(modalOwnsInput(panel)).toBe(false);
  const own = document.createElement("div"); own.setAttribute("aria-modal", "true"); panel.append(own);
  expect(modalOwnsInput(panel)).toBe(false);
});
