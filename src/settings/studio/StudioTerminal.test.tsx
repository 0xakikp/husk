// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const xterm = vi.hoisted(() => ({ instances: [] as { options: Record<string, unknown>; written: string[]; disposed: boolean; opened: boolean; resets: number; rows: number; cols: number }[] }));
vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    options: Record<string, unknown>; written: string[] = []; disposed = false; opened = false; resets = 0; cols = 80; rows = 24;
    constructor(options: Record<string, unknown>) { this.options = options; xterm.instances.push(this); }
    loadAddon(addon: { activate?: (term: unknown) => void }) { addon.activate?.(this); } open() { this.opened = true; } write(data: string) { this.written.push(data); } dispose() { this.disposed = true; }
    reset() { this.resets += 1; }
  },
}));
// The fake fit shrinks the grid the way a small stage does.
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { term?: { rows: number; cols: number }; activate(term: { rows: number; cols: number }) { this.term = term; } fit() { if (this.term) { this.term.rows = 11; this.term.cols = 60; } } } }));
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));
import { StudioTerminal, STUDIO_LINES, STUDIO_SAMPLE, studioSampleFor, studioTerminalOptions } from "./StudioTerminal";
import { getPrefs } from "../preferences";
import { terminalOptionsFor } from "../../terminal/terminalOptions";

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  xterm.instances.length = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 0; });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("renders static sample bytes with the live terminal option builder and no input", async () => {
  const prefs = getPrefs();
  await act(async () => root.render(<StudioTerminal prefs={prefs} padding="14px 24px 10px" />));
  expect(xterm.instances).toHaveLength(1);
  const [term] = xterm.instances;
  expect(term.opened).toBe(true);
  // Painted once, after fitting, from a reset screen.
  expect(term.written).toEqual([STUDIO_SAMPLE]);
  expect(term.resets).toBe(1);
  expect(term.rows).toBe(11);
  const live = terminalOptionsFor(prefs);
  expect(term.options).toEqual({ ...live, disableStdin: true, cursorInactiveStyle: live.cursorStyle, scrollback: 0 });
  expect(host.querySelector<HTMLElement>(".studio-terminal")!.style.padding).toBe("14px 24px 10px");
  // No Tab stop or input inside the preview.
  expect(host.querySelector(".studio-terminal-host")!.hasAttribute("inert")).toBe(true);
});

it("updates the same terminal in place when preview settings change and disposes it on unmount", async () => {
  const prefs = getPrefs();
  await act(async () => root.render(<StudioTerminal prefs={prefs} padding="14px 24px 10px" />));
  const next = { ...prefs, terminalFontSize: 19, terminalLetterSpacing: 2, terminalCursorStyle: "underline" as const, terminalCursorColor: "#ff00aa" };
  await act(async () => root.render(<StudioTerminal prefs={next} padding="14px 8px 10px" />));
  expect(xterm.instances).toHaveLength(1);
  expect(xterm.instances[0].options).toEqual(studioTerminalOptions(next));
  expect((xterm.instances[0].options.theme as { cursor: string }).cursor).toBe("#ff00aa");
  // Same grid size: the sample is not repainted for an option change alone.
  expect(xterm.instances[0].written).toEqual([STUDIO_SAMPLE]);
  await act(async () => root.render(null));
  expect(xterm.instances[0].disposed).toBe(true);
});

it("cuts the sample to the grid from its first line, ending at a prompt", () => {
  expect(studioSampleFor(20)).toBe(STUDIO_SAMPLE);
  const five = studioSampleFor(5).split("\r\n");
  expect(five).toHaveLength(5);
  expect(five[0]).toBe(STUDIO_LINES[0]);
  expect(five[4]).toBe(STUDIO_LINES[STUDIO_LINES.length - 1]);
});

it("uses only synthetic sample content", () => {
  expect(STUDIO_SAMPLE).toContain("~/fixture-app");
  expect(STUDIO_SAMPLE).not.toMatch(/\/Users\/|akikp|@/);
});
