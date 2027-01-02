// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ITheme } from "@xterm/xterm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  prefs: { aiEnabled: false, terminalTheme: "husk", theme: "dark", darkTheme: "carbon" as "pitch-black" | "carbon", accentColor: "#11c700", background: { enabled: false } },
  term: null as unknown,
  status: { state: "ready" },
}));
vi.mock("./settings/preferences", async (importOriginal) => ({ ...await importOriginal<typeof import("./settings/preferences")>(), usePrefs: () => state.prefs }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ readText: vi.fn(), writeText: vi.fn() }));
vi.mock("./ai/terminalContext", () => ({ getPromptPosition: () => null, isCommandRunning: () => false, getActiveTerminalDraft: () => "" }));
vi.mock("./terminal/TerminalWelcome", () => ({ TerminalWelcome: () => null }));
vi.mock("./terminal/TerminalSessionNotice", () => ({ TerminalSessionNotice: () => null }));
vi.mock("./terminal/TerminalSelectionActions", () => ({ TerminalSelectionActions: () => null }));
vi.mock("./terminal/AutocompleteBar", () => ({ AutocompleteBar: () => null }));
vi.mock("./terminal/useAutocomplete", () => ({ useAutocomplete: () => ({ state: { visible: false }, stateRef: { current: { visible: false } }, scheduleCheck: vi.fn(), accept: vi.fn(), navigate: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("./notes/AiNoteCaptureMenu", () => ({ AiNoteCaptureMenu: () => null }));
vi.mock("./notes/aiCapture", () => ({ createAiNote: vi.fn() }));
vi.mock("./notes/captureToast", () => ({ showVaultCaptureToast: vi.fn() }));
vi.mock("./toast", () => ({ toast: vi.fn() }));
vi.mock("./terminal/registry", () => ({
  createSession: vi.fn(async () => {}), attachSession: vi.fn(), detachSession: vi.fn(),
  setSessionVisible: vi.fn(), setSessionFocused: vi.fn(), setSessionActive: vi.fn(), setSessionCallbacks: vi.fn(),
  registerTerminalLogsOpener: vi.fn(() => () => {}), getSessionHandle: vi.fn(() => ({ getTerm: () => state.term, getPtyId: () => 73 })),
  getSessionStatus: vi.fn(() => state.status), subscribeSessionStatus: vi.fn(() => () => {}),
  checkSessionHealth: vi.fn(), restartSession: vi.fn(),
}));

import { TerminalView } from "./Terminal";
import { createSession, restartSession } from "./terminal/registry";
import { buildTerminalTheme, type TerminalThemePreset } from "./styles/terminalTheme";

let root: Root;
let container: HTMLDivElement;
let rendererTheme: ITheme;
let updateTheme: ReturnType<typeof vi.fn<(value: ITheme) => void>>;
let clear: ReturnType<typeof vi.fn>;
let write: ReturnType<typeof vi.fn>;
let resize: ReturnType<typeof vi.fn>;

function expectedTheme() {
  return buildTerminalTheme(state.prefs.terminalTheme as TerminalThemePreset, state.prefs.theme === "dark", state.prefs.background.enabled, state.prefs.accentColor, state.prefs.darkTheme);
}
async function render() { await act(async () => root.render(createElement(TerminalView, { leafId: 73 }))); }

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  state.prefs = { aiEnabled: false, terminalTheme: "husk", theme: "dark", darkTheme: "carbon", accentColor: "#11c700", background: { enabled: false } };
  rendererTheme = { background: "#0c0c0c", foreground: "#d4d4d4" };
  updateTheme = vi.fn((value: ITheme) => { rendererTheme = value; });
  clear = vi.fn(); write = vi.fn(); resize = vi.fn();
  const options = Object.defineProperty({}, "theme", { get: () => rendererTheme, set: updateTheme });
  state.term = { options, buffer: { active: {} }, clear, write, resize };
  vi.mocked(createSession).mockReset().mockResolvedValue(undefined as never);
  vi.spyOn(console, "log").mockImplementation(() => {});
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove();
  expect(clear).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(resize).not.toHaveBeenCalled();
  expect(restartSession).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

it("brings a retained xterm renderer into sync with its carbon wrapper without restarting or clearing it", async () => {
  await render();
  expect(rendererTheme).toEqual(expectedTheme());
  expect(rendererTheme.background).toBe("#101213");
  expect(container.querySelector<HTMLElement>(".terminal-host-wrap")!.style.backgroundColor).toBe("#101213");
  expect(updateTheme).toHaveBeenCalledOnce();
  expect(createSession).toHaveBeenCalledOnce();
});

it("does not reset an unchanged renderer palette on unrelated renders", async () => {
  await render();
  updateTheme.mockClear();
  state.prefs = { ...state.prefs };
  await render();
  await render();
  expect(updateTheme).not.toHaveBeenCalled();
  expect(createSession).toHaveBeenCalledOnce();
});

it("repairs a stale live renderer on rerender even when preference values did not change", async () => {
  await render();
  rendererTheme = { ...rendererTheme, background: "#0c0c0c" };
  updateTheme.mockClear();
  await render();
  expect(rendererTheme).toEqual(expectedTheme());
  expect(updateTheme).toHaveBeenCalledOnce();
  expect(createSession).toHaveBeenCalledOnce();
});

it.each(["hacker", "ocean", "rose"])("preserves the selected %s palette and custom cursor accent", async (preset) => {
  state.prefs.terminalTheme = preset;
  state.prefs.darkTheme = "pitch-black";
  state.prefs.accentColor = "#a78bfa";
  await render();
  expect(rendererTheme).toEqual(expectedTheme());
  expect(rendererTheme.cursor).toBe("#a78bfa");
  expect(rendererTheme.background).toBe("#000000");
  const selected = rendererTheme.foreground;
  state.prefs = { ...state.prefs, darkTheme: "carbon" };
  await render();
  expect(rendererTheme.foreground).toBe("#e6e8e6");
  state.prefs = { ...state.prefs, darkTheme: "pitch-black" };
  await render();
  expect(rendererTheme.foreground).toBe(selected);
  expect(createSession).toHaveBeenCalledOnce();
});

it("updates light mode and wallpaper transparency together with the wrapper", async () => {
  await render();
  state.prefs = { ...state.prefs, theme: "light" };
  await render();
  expect(rendererTheme).toEqual(expectedTheme());
  expect(rendererTheme.background).toBe("#ffffff");
  state.prefs = { ...state.prefs, background: { enabled: true } };
  await render();
  expect(rendererTheme).toEqual(expectedTheme());
  expect(rendererTheme.background).toBe("rgba(0,0,0,0)");
  expect(container.querySelector<HTMLElement>(".terminal-host-wrap")!.style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  state.prefs = { ...state.prefs, background: { enabled: false } };
  await render();
  expect(rendererTheme.background).toBe("#ffffff");
  expect(createSession).toHaveBeenCalledOnce();
});

it("changes an existing terminal and its wrapper to Pitch Black, light and back without recreating the session", async () => {
  await render();
  state.prefs = { ...state.prefs, darkTheme: "pitch-black" };
  await render();
  expect(rendererTheme).toEqual(expectedTheme());
  expect(rendererTheme.background).toBe("#000000");
  expect(container.querySelector<HTMLElement>(".terminal-host-wrap")!.style.backgroundColor).toBe("#000000");
  state.prefs = { ...state.prefs, theme: "light" };
  await render();
  expect(rendererTheme.background).toBe("#ffffff");
  state.prefs = { ...state.prefs, theme: "dark" };
  await render();
  expect(rendererTheme.background).toBe("#000000");
  state.prefs = { ...state.prefs, darkTheme: "carbon" };
  await render();
  expect(rendererTheme.background).toBe("#101213");
  expect(createSession).toHaveBeenCalledOnce();
});

it("switches a live terminal to Carbon's own palette without touching the personal cursor or the session", async () => {
  state.prefs.accentColor = "#a78bfa";
  state.prefs.terminalTheme = "rose";
  state.prefs.darkTheme = "pitch-black";
  await render();
  const pitchBlack = { ...rendererTheme };
  state.prefs = { ...state.prefs, darkTheme: "carbon" };
  await render();
  expect(rendererTheme).toEqual(expectedTheme());
  expect(rendererTheme.background).toBe("#101213");
  expect(container.querySelector<HTMLElement>(".terminal-host-wrap")!.style.backgroundColor).toBe("#101213");
  // Carbon's own ANSI family and foreground (theme identity), personal cursor kept.
  expect(rendererTheme.foreground).toBe("#e6e8e6");
  expect(rendererTheme.green).not.toBe(pitchBlack.green);
  expect(rendererTheme.cursor).toBe("#a78bfa");
  state.prefs = { ...state.prefs, darkTheme: "pitch-black" };
  await render();
  expect(rendererTheme).toEqual(pitchBlack);
  expect(createSession).toHaveBeenCalledOnce();
});

it("uses the latest preferences if they change while session attachment is pending", async () => {
  let finish!: () => void;
  vi.mocked(createSession).mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(undefined as never); }));
  await render();
  expect(updateTheme).not.toHaveBeenCalled();
  state.prefs = { ...state.prefs, terminalTheme: "ocean", accentColor: "#4ade80" };
  await render();
  await act(async () => finish());
  expect(updateTheme).toHaveBeenCalledExactlyOnceWith(expectedTheme());
  expect(createSession).toHaveBeenCalledOnce();
});

it("synchronizes the same retained renderer when its view is remounted", async () => {
  await render();
  const retained = state.term;
  await act(async () => root.render(null));
  rendererTheme = { ...rendererTheme, background: "#0c0c0c" };
  updateTheme.mockClear();
  await render();
  expect(state.term).toBe(retained);
  expect(updateTheme).toHaveBeenCalledExactlyOnceWith(expectedTheme());
});
