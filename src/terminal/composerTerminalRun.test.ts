import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createAiTask } from "../ai/taskMode";
import { setActiveTerminalCwd, setActiveTerminalPtyId, setActiveTerminalRunner, type TerminalRunFailureReason } from "../ai/terminalContext";
import { heldOutputReason, mayAnalyzeAutomatically, nextComposerRunStep, notifyNoTerminalInView, notifyTerminalFolderUnavailable, runComposerTerminalCommand, supervisedWriteAllowed } from "./composerTerminalRun";
import { toast } from "../toast";
import { isBindingActive, type ExecutionReview } from "../guard/executionReview";

vi.mock("../toast", () => ({ toast: vi.fn() }));
/* The real binding check is covered in executionReview.test.ts. */
vi.mock("../guard/executionReview", () => ({ isBindingActive: vi.fn(() => ({ ok: true })) }));
beforeEach(() => {
  setActiveTerminalPtyId(11); setActiveTerminalCwd("/project");
  vi.mocked(toast).mockClear();
});
afterEach(() => { setActiveTerminalRunner(null); setActiveTerminalPtyId(null); setActiveTerminalCwd(""); });

it.each<[TerminalRunFailureReason, string]>([
  ["prompt-unverified", "Shell prompt is not verified"],
  ["input-present", "Terminal input is waiting"],
  ["terminal-busy", "Terminal is busy"],
  ["terminal-unavailable", "Terminal is not ready"],
  ["write-failed", "Could not send command"],
  ["no-terminal", "No active terminal"],
])("reports %s accurately in TASK mode without recording an execution", (reason, title) => {
  const task = createAiTask("Check Git state", "/project");
  const onTaskEvent = vi.fn();
  const onAccepted = vi.fn();
  const runner = vi.fn(() => ({ ok: false as const, reason, message: "Actual rejection reason" }));
  setActiveTerminalRunner(runner);
  expect(runComposerTerminalCommand("git status -sb", { task, onTaskEvent, onAccepted })).toBe(false);
  expect(runner).toHaveBeenCalledExactlyOnceWith("git status -sb");
  expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title, message: "Actual rejection reason" }));
  expect(onTaskEvent).not.toHaveBeenCalled();
  expect(onAccepted).not.toHaveBeenCalled();
});

it("passes the exact accepted receipt to observation and Task evidence", () => {
  const onAccepted = vi.fn();
  const onTaskEvent = vi.fn();
  const task = createAiTask("Check", "/project");
  setActiveTerminalRunner(() => ({ ok: true, runId: "receipt-1" }));
  expect(runComposerTerminalCommand("pwd", { task, onTaskEvent, onAccepted })).toBe(true);
  expect(onAccepted).toHaveBeenCalledExactlyOnceWith({ runId: "receipt-1", command: "pwd", terminalPtyId: 11, queuedAt: expect.any(Number) });
  expect(onTaskEvent).toHaveBeenCalledWith(task.id, expect.objectContaining({ terminalRunId: "receipt-1" }));
});

it("records the target and running event only after a TASK command is accepted", () => {
  const task = createAiTask("Check Git state", "/project");
  const onTaskEvent = vi.fn();
  const runner = vi.fn(() => ({ ok: true as const }));
  setActiveTerminalRunner(runner);
  expect(runComposerTerminalCommand("git status -sb", { task, onTaskEvent })).toBe(true);
  expect(runner).toHaveBeenCalledExactlyOnceWith("git status -sb");
  expect(onTaskEvent).toHaveBeenCalledExactlyOnceWith(task.id, expect.objectContaining({
    type: "command", command: "git status -sb", state: "running", terminalPtyId: 11, detail: "/project",
  }));
  expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: "Command sent to terminal" }));
});

it("still runs an explicit code-block command in normal chat or a paused TASK without adding running task work", () => {
  const onTaskEvent = vi.fn();
  setActiveTerminalRunner(() => ({ ok: true }));
  expect(runComposerTerminalCommand("git status -sb", { onTaskEvent })).toBe(true);
  const task = { ...createAiTask("Paused", "/project"), status: "paused" as const };
  expect(runComposerTerminalCommand("git status -sb", { task, onTaskEvent })).toBe(true);
  expect(onTaskEvent).not.toHaveBeenCalled();
});

it("preserves approved workspace command evidence and check classification", () => {
  const task = createAiTask("Verify", "/project");
  const onTaskEvent = vi.fn();
  const runner = vi.fn(() => ({ ok: true as const }));
  setActiveTerminalRunner(runner);
  runComposerTerminalCommand("cd -- '/project' && npm test", { task, onTaskEvent, destinationCwd: "/project", evidenceCommand: "npm test" });
  expect(onTaskEvent).toHaveBeenCalledWith(task.id, expect.objectContaining({ type: "check", command: "npm test", detail: "/project" }));
});

it("distinguishes unknown working directory from absence of a terminal", () => {
  notifyTerminalFolderUnavailable();
  expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Terminal folder is unknown" }));
  setActiveTerminalPtyId(null);
  notifyTerminalFolderUnavailable();
  expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "No active terminal" }));
});

it("says how to run from the full view, which shows no terminal, whatever terminal was used last", () => {
  const runner = vi.fn(() => ({ ok: true as const }));
  setActiveTerminalRunner(runner);
  notifyNoTerminalInView();
  expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "No terminal in view", message: expect.stringContaining("Side by side") }));
  expect(runner).not.toHaveBeenCalled();
});

/* Production Guard (Phase 10C) · A1 decisions after the review. */
const review = (decision: ExecutionReview["decision"], extra: Partial<ExecutionReview> = {}) =>
  ({ id: "review-1", command: "rm -rf build", decision, binding: { command: "rm -rf build" }, sensitive: null,
    protection: { level: "trusted", reasons: [], warnings: [] }, evidence: { location: { kind: "local", folder: "/project" } }, ...extra }) as unknown as ExecutionReview;

it("writes a command the guard lets run only while the terminal is still the reviewed one", () => {
  vi.mocked(isBindingActive).mockReturnValueOnce({ ok: true });
  expect(nextComposerRunStep(review({ kind: "run" }))).toMatchObject({ kind: "write" });
  vi.mocked(isBindingActive).mockReturnValueOnce({ ok: false, changes: ["The terminal showed a new prompt since the review, so something else may have run."] });
  expect(nextComposerRunStep(review({ kind: "run" }))).toMatchObject({ kind: "review", changes: ["The terminal showed a new prompt since the review, so something else may have run."] });
});

it("never writes a reviewed command into another terminal selected while the review ran", () => {
  vi.mocked(isBindingActive).mockReturnValueOnce({ ok: false, changes: ["A different terminal is selected now."] });
  expect(nextComposerRunStep(review({ kind: "run" }))).toMatchObject({ kind: "review", changes: ["A different terminal is selected now."] });
  vi.mocked(isBindingActive).mockReturnValueOnce({ ok: false, changes: ["A different terminal is selected now."] });
  expect(supervisedWriteAllowed("rm -rf build", review({ kind: "approve", reasons: ["x"] }))).toBe(false);
});

it.each<[string, ExecutionReview["decision"]]>([
  ["needs approval", { kind: "approve", reasons: ["It is destructive."] }],
  ["is blocked", { kind: "blocked", reason: "Production protected.", canStage: true }],
])("shows the review card when the command %s", (_name, decision) => {
  expect(nextComposerRunStep(review(decision))).toEqual({ kind: "review", review: review(decision) });
  expect(isBindingActive).not.toHaveBeenCalled();
});

it("writes a Pilot step only for its exact, current, unblocked review", () => {
  expect(supervisedWriteAllowed("rm -rf build", review({ kind: "approve", reasons: ["x"] }))).toBe(true);
  expect(supervisedWriteAllowed("rm -rf build", undefined)).toBe(false);
  expect(supervisedWriteAllowed("rm -rf dist", review({ kind: "approve", reasons: ["x"] }))).toBe(false);
  expect(supervisedWriteAllowed("rm -rf build", review({ kind: "blocked", reason: "Production protected.", canStage: true }))).toBe(false);
  vi.mocked(isBindingActive).mockReturnValueOnce({ ok: false, changes: ["The folder changed."] });
  expect(supervisedWriteAllowed("rm -rf build", review({ kind: "run" }))).toBe(false);
});

const at = (level: "trusted" | "reviewed" | "protected", location: Record<string, unknown> = { kind: "local", folder: "/project" }) =>
  ({ protection: { level, reasons: [], warnings: [] }, evidence: { location } }) as unknown as Partial<ExecutionReview>;

it("never analyses output automatically when it may hold secrets or data", () => {
  expect(mayAnalyzeAutomatically(true, review({ kind: "run" }))).toBe(true);
  expect(mayAnalyzeAutomatically(false, review({ kind: "run" }))).toBe(false);
  expect(mayAnalyzeAutomatically(true, review({ kind: "run" }, { sensitive: "secrets" }))).toBe(false);
  expect(mayAnalyzeAutomatically(true, review({ kind: "run" }, { sensitive: "data" }))).toBe(false);
});

it("analyses output automatically only after a review, in a local terminal at Trusted development", () => {
  expect(mayAnalyzeAutomatically(true, null)).toBe(false);
  expect(mayAnalyzeAutomatically(true, undefined)).toBe(false);
  // Approve and run in a Reviewed or protected folder: the person asks.
  expect(mayAnalyzeAutomatically(true, review({ kind: "approve", reasons: ["x"] }, at("reviewed")))).toBe(false);
  expect(mayAnalyzeAutomatically(true, review({ kind: "run" }, at("protected")))).toBe(false);
  expect(mayAnalyzeAutomatically(true, review({ kind: "approve", reasons: ["x"] }, at("trusted", { kind: "ssh", host: "build.example.invalid" })))).toBe(false);
  expect(mayAnalyzeAutomatically(true, review({ kind: "run" }, at("trusted", { kind: "unknown", reason: "fixture" })))).toBe(false);
  expect(mayAnalyzeAutomatically(true, review({ kind: "approve", reasons: ["x"] }, at("trusted")))).toBe(true);
});

it("says why output stays out of the chat, in words that complete “because …”", () => {
  expect(heldOutputReason(review({ kind: "run" }))).toBeNull();
  expect(heldOutputReason(null)).toBe("Glyph did not review where it ran.");
  expect(heldOutputReason(review({ kind: "run" }, { sensitive: "secrets" }))).toBe("it can show credentials or secret values.");
  expect(heldOutputReason(review({ kind: "run" }, { sensitive: "data" }))).toBe("it can show customer data such as logs or query results.");
  expect(heldOutputReason(review({ kind: "run" }, at("trusted", { kind: "ssh", host: "build.example.invalid" })))).toBe("it ran on another machine.");
  expect(heldOutputReason(review({ kind: "run" }, at("reviewed")))).toBe("it ran under Reviewed execution.");
  expect(heldOutputReason(review({ kind: "run" }, at("protected")))).toBe("it ran under Production protected.");
});
