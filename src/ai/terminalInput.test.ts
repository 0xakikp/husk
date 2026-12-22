import { afterEach, expect, it, vi } from "vitest";
import { aiQuestionFromDraft, interceptTerminalInput, setAiQueryListener } from "./terminalInput";

afterEach(() => setAiQueryListener(null));

const source = (draft: string | null) => ({ readDraft: vi.fn(() => draft), write: vi.fn() });

it("recognises only a draft that starts with /ai", () => {
  expect(aiQuestionFromDraft("/ai why did this fail?")).toBe("why did this fail?");
  expect(aiQuestionFromDraft("  /ai   explain  ")).toBe("explain");
  for (const draft of [null, "", "/ai", "/ai   ", "ls /ai x", "git commit -m \"fix /ai routing\"", "cat notes/ai x", "echo /ai hi", "/aim high", "/AI upper"]) {
    expect(aiQuestionFromDraft(draft), String(draft)).toBeNull();
  }
});

it("lets commands that merely contain /ai run, and stages a real /ai question without sending it", () => {
  const staged = vi.fn();
  setAiQueryListener(staged);
  const command = source("ls /ai x");
  expect(interceptTerminalInput("\r", command)).toBe("\r");
  expect(command.write).not.toHaveBeenCalled();
  const question = source("/ai why did the build fail?");
  expect(interceptTerminalInput("\r", question)).toBeNull();
  expect(question.write).toHaveBeenCalledExactlyOnceWith("\x01\x0b");
  expect(staged).toHaveBeenCalledExactlyOnceWith("why did the build fail?");
});

it("never intercepts without a verified prompt, for ordinary keys, pasted newlines or without a listener", () => {
  const staged = vi.fn();
  setAiQueryListener(staged);
  // A running program, TUI, password prompt or shell without integration.
  const noPrompt = source(null);
  expect(interceptTerminalInput("\r", noPrompt)).toBe("\r");
  const ready = source("/ai hello");
  for (const data of ["a", "/ai hello\r", "\x1b[A", "\r\r"]) expect(interceptTerminalInput(data, ready)).toBe(data);
  expect(ready.readDraft).not.toHaveBeenCalled();
  expect(staged).not.toHaveBeenCalled();
  setAiQueryListener(null);
  expect(interceptTerminalInput("\r", ready)).toBe("\r");
  expect(ready.write).not.toHaveBeenCalled();
});

it("reads and clears only the terminal that received Enter", () => {
  setAiQueryListener(vi.fn());
  const active = source("/ai from the active pane");
  const typed = source("echo hi");
  expect(interceptTerminalInput("\r", typed)).toBe("\r");
  expect(active.readDraft).not.toHaveBeenCalled();
  expect(active.write).not.toHaveBeenCalled();
});
