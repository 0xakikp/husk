// @vitest-environment happy-dom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../shellHistory", () => ({ getShellHistory: vi.fn(async () => [
  { command: "git status" },
  { command: "GIT log" },
  { command: "git pull\nrm -rf build" },
  { command: "git stash list" },
]) }));
vi.mock("../ai/terminalContext", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../ai/terminalContext")>()),
  getPromptPosition: vi.fn(() => ({ row: 0, col: 2 })),
}));

import { setPrefs } from "../settings/preferences";
import { useAutocomplete } from "./useAutocomplete";

let root: Root;
let host: HTMLDivElement;
let api: ReturnType<typeof useAutocomplete>;
const getTerm = vi.fn();

function Probe() {
  const handleRef = { current: { getTerm, write: vi.fn() } } as never;
  api = useAutocomplete(handleRef);
  useEffect(() => undefined, []);
  return null;
}

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  getTerm.mockReset();
  // A terminal whose prompt line reads "❯ git" with the cursor at the end.
  getTerm.mockReturnValue({
    cols: 80, rows: 24, element: null,
    buffer: { active: { cursorX: 5, cursorY: 0, viewportY: 0, baseY: 0, getLine: () => ({ translateToString: () => "❯ git" }) } },
  });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(<Probe />); });
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); vi.useRealTimers();
  setPrefs({ terminalSuggestions: "glyph" });
});

it("offers history suggestions by default (Glyph mode)", async () => {
  await act(async () => { api.scheduleCheck(); vi.advanceTimersByTime(200); });
  expect(getTerm).toHaveBeenCalled();
  // Phase 09: an exact prefix only, and never a multi-line history entry.
  expect(api.state.suggestions.map(s => s.command)).toEqual(["git status", "git stash list"]);
});

it("does no work and shows nothing when suggestions are off", async () => {
  setPrefs({ terminalSuggestions: "off" });
  await act(async () => { api.scheduleCheck(); vi.advanceTimersByTime(200); });
  expect(getTerm).not.toHaveBeenCalled();
  expect(api.state.visible).toBe(false);
});
