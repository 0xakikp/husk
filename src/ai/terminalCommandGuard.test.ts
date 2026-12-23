import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isSingleLineCommand,
  runInActiveTerminalResult,
  setActiveTerminalRunner,
  setActiveTerminalTyper,
  stageCommandInActiveTerminal,
  typeInActiveTerminal,
} from "./terminalContext";

/* Phase 09 audit: Run and AI staging wrote text to the PTY raw, so a newline
   inside a model suggestion submitted it (or a second command) at once. */
afterEach(() => {
  setActiveTerminalRunner(null);
  setActiveTerminalTyper(null);
});

describe("single-line command guard", () => {
  it.each(["ls -la", "git commit -m \"a; b\"", "echo café"])("accepts %s", (command) => {
    expect(isSingleLineCommand(command)).toBe(true);
  });

  it.each(["", "   ", "ls\nrm -rf build", "ls\r", "echo \x1b[200~x", "a\u2028b", "x\x7f"])("refuses %j", (command) => {
    expect(isSingleLineCommand(command)).toBe(false);
  });

  it("never hands a multi-line command to the terminal runner", () => {
    const runner = vi.fn(() => ({ ok: true as const }));
    setActiveTerminalRunner(runner);
    expect(runInActiveTerminalResult("make test\nmake deploy")).toMatchObject({ ok: false, reason: "invalid-command" });
    expect(runner).not.toHaveBeenCalled();
    expect(runInActiveTerminalResult("make test")).toEqual({ ok: true });
    expect(runner).toHaveBeenCalledWith("make test");
  });

  it("stages only plain lines, while deliberate keystrokes still pass", () => {
    const typer = vi.fn();
    setActiveTerminalTyper(typer);
    expect(stageCommandInActiveTerminal("git status\n")).toBe(false);
    expect(typer).not.toHaveBeenCalled();
    expect(stageCommandInActiveTerminal("git status")).toBe(true);
    expect(typeInActiveTerminal("\x03")).toBe(true);
    expect(typer.mock.calls).toEqual([["git status"], ["\x03"]]);
  });
});
