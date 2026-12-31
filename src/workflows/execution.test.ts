import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../terminal/registry", () => ({ getActiveTerminalLeafId: vi.fn(), getSessionHandle: vi.fn(), submitTrackedTerminalCommand: vi.fn() }));
vi.mock("../terminal/stageScreenCommand", () => ({ captureScreenCommandTarget: vi.fn() }));
vi.mock("../ai/terminalTarget", () => ({ isCurrentTerminalTarget: vi.fn() }));
/* Production Guard's review is a controlled double here; executionReview.test.ts covers the real one. */
vi.mock("../guard/executionReview", () => ({ prepareExecutionReview: vi.fn(), reconfirmExecutionReview: vi.fn(), isBindingCurrent: vi.fn() }));
import { invoke } from "@tauri-apps/api/core";
import { getActiveTerminalLeafId, getSessionHandle, submitTrackedTerminalCommand, type TerminalHandle } from "../terminal/registry";
import { captureScreenCommandTarget } from "../terminal/stageScreenCommand";
import { isCurrentTerminalTarget } from "../ai/terminalTarget";
import { captureWorkflowTarget, executeWorkflow } from "./execution";
import { compileWorkflow } from "./params";
import { clearWorkflowRunStatuses, getWorkflowRunStatus } from "./runStatus";
import { isBindingCurrent, prepareExecutionReview, reconfirmExecutionReview, type ExecutionReview } from "../guard/executionReview";
import { WorkflowReviewError } from "./execution";

type Decision = ExecutionReview["decision"];
const guardReview = (command: string, decision: Decision = { kind: "run" }, scopeToken = "session:7") => ({
  id: "review-1", command, decision, binding: { command, leafId: 1, scopeToken }, protection: { level: decision.kind === "blocked" ? "protected" : decision.kind === "approve" ? "reviewed" : "trusted" },
}) as unknown as ExecutionReview;
const wf = { id: "wf_1", name: "Print", steps: ["printf ready"] };
const scope = { ptyId: 7, cwd: "/project", isRemote: false, host: null, scopeToken: "session:7" };
beforeEach(() => {
  clearWorkflowRunStatuses();
  vi.mocked(getActiveTerminalLeafId).mockReturnValue(1); vi.mocked(captureScreenCommandTarget).mockReturnValue(scope); vi.mocked(isCurrentTerminalTarget).mockReturnValue(true);
  vi.mocked(getSessionHandle).mockReturnValue({ getPromptReadiness: () => ({ ready: true }), focus: vi.fn() } as unknown as TerminalHandle);
  vi.mocked(invoke).mockReset().mockResolvedValue(undefined);
  vi.mocked(prepareExecutionReview).mockReset().mockImplementation(async (command) => guardReview(command));
  vi.mocked(reconfirmExecutionReview).mockReset().mockImplementation(async (review) => ({ ok: true, review }));
  vi.mocked(isBindingCurrent).mockReset().mockReturnValue({ ok: true });
  vi.mocked(submitTrackedTerminalCommand).mockReset().mockImplementation(async (_leaf, target, command, onQueued) => {
    onQueued("run:1");
    await invoke("pty_write", { id: target.ptyId, data: command + "\r" });
    return "run:1";
  });
});
it("writes exactly the reviewed command and one Enter to its captured PTY", async () => {
  const target = captureWorkflowTarget(); const command = compileWorkflow(wf, {}).command;
  expect(invoke).not.toHaveBeenCalled(); await executeWorkflow(wf, {}, target, command);
  expect(invoke).toHaveBeenCalledWith("pty_write", { id: 7, data: command + "\r" });
  expect(getWorkflowRunStatus(wf.id)).toMatchObject({ runId: "run:1", phase: "running", terminal: { ptyId: 7, cwd: "/project" } });
  expect(getWorkflowRunStatus(wf.id)?.exitCode).toBeUndefined();
});
it.each(["target", "reconnect", "busy", "changed command"])("fails closed after %s changes", async (kind) => {
  const target = captureWorkflowTarget(); const command = compileWorkflow(wf, {}).command;
  if (kind === "target") vi.mocked(isCurrentTerminalTarget).mockReturnValue(false);
  if (kind === "reconnect") vi.mocked(captureScreenCommandTarget).mockReturnValue({ ...scope, scopeToken: "new-session" });
  if (kind === "busy") vi.mocked(getSessionHandle).mockReturnValue({ getPromptReadiness: () => ({ ready: false, reason: "Existing draft" }) } as unknown as TerminalHandle);
  await expect(executeWorkflow(wf, {}, target, kind === "changed command" ? "different" : command)).rejects.toThrow();
  expect(invoke).not.toHaveBeenCalled();
});

it("rejects a switched terminal even if its host and directory match", async () => {
  const target = captureWorkflowTarget(); const command = compileWorkflow(wf, {}).command;
  vi.mocked(getActiveTerminalLeafId).mockReturnValue(2);
  await expect(executeWorkflow(wf, {}, target, command)).rejects.toThrow("changed");
  expect(invoke).not.toHaveBeenCalled();
});

it("does not duplicate a pending submission and releases its lock after failure", async () => {
  const target = captureWorkflowTarget(); const command = compileWorkflow(wf, {}).command;
  let rejectWrite!: (reason: Error) => void;
  vi.mocked(invoke).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectWrite = reject; }));
  const first = executeWorkflow(wf, {}, target, command);
  await expect(executeWorkflow(wf, {}, target, command)).rejects.toThrow("submission in progress");
  expect(invoke).toHaveBeenCalledTimes(1);
  rejectWrite(new Error("Shell disconnected"));
  await expect(first).rejects.toThrow("Shell disconnected");
  expect(getWorkflowRunStatus(wf.id)?.phase).toBe("unavailable");
  await executeWorkflow(wf, {}, target, command);
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("refuses linked local script execution on a reviewed remote target", async () => {
  vi.mocked(captureScreenCommandTarget).mockReturnValue({ ...scope, isRemote: true, host: "prod" });
  const target = captureWorkflowTarget();
  await expect(executeWorkflow(wf, {}, target, compileWorkflow(wf, {}).command, { localOnly: true })).rejects.toThrow("local terminal");
  expect(submitTrackedTerminalCommand).not.toHaveBeenCalled();
  expect(getWorkflowRunStatus(wf.id)).toBeUndefined();
});

it("rejects unknown targets and unverified remote hosts without writing", async () => {
  vi.mocked(captureScreenCommandTarget).mockReturnValue({ ...scope, isRemote: true, host: null });
  const target = captureWorkflowTarget();
  expect(target).toBeNull();
  await expect(executeWorkflow(wf, {}, target, compileWorkflow(wf, {}).command)).rejects.toThrow("No verified terminal");
  expect(invoke).not.toHaveBeenCalled();
});
it("submits an alias directly with one Enter and tracks it in the existing workflow receipt namespace", async () => {
  const command = { ...wf, kind: "command" as const, steps: ["  gs  "] };
  const target = captureWorkflowTarget();
  expect(compileWorkflow(command, {}).command).toBe("  gs  ");
  expect(invoke).not.toHaveBeenCalled();
  await executeWorkflow(command, {}, target, "  gs  ");
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith("pty_write", { id: 7, data: "  gs  \r" });
  expect(getWorkflowRunStatus(wf.id)).toMatchObject({ kind: "workflow", runId: "run:1", phase: "running" });
});
it.each(["target", "reconnect", "busy", "changed command", "changed kind"])("retains command scope and review guards after %s changes", async (change) => {
  const command = { ...wf, kind: "command" as const, steps: ["gs"] };
  const target = captureWorkflowTarget();
  if (change === "target") vi.mocked(isCurrentTerminalTarget).mockReturnValue(false);
  if (change === "reconnect") vi.mocked(captureScreenCommandTarget).mockReturnValue({ ...scope, scopeToken: "new-session" });
  if (change === "busy") vi.mocked(getSessionHandle).mockReturnValue({ getPromptReadiness: () => ({ ready: false, reason: "Existing draft" }) } as unknown as TerminalHandle);
  await expect(executeWorkflow(change === "changed kind" ? { ...command, kind: undefined } : command, {}, target, change === "changed command" ? "different" : "gs")).rejects.toThrow();
  expect(submitTrackedTerminalCommand).not.toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
});
it("rejects unsafe active-shell inputs before tracking or writing a command", async () => {
  const command = { ...wf, kind: "command" as const, steps: ["gco {{branch}}"] };
  await expect(executeWorkflow(command, { branch: "x'; echo injected" }, captureWorkflowTarget(), "gco anything")).rejects.toThrow("Saved command inputs");
  expect(submitTrackedTerminalCommand).not.toHaveBeenCalled();
  expect(getWorkflowRunStatus(command.id)).toBeUndefined();
});

it("reviews every workflow step in its captured terminal before writing", async () => {
  const multi = { ...wf, steps: ["printf one", "printf two"] };
  const compiled = compileWorkflow(multi, {});
  await executeWorkflow(multi, {}, captureWorkflowTarget(), compiled.command);
  expect(prepareExecutionReview).toHaveBeenCalledWith(compiled.command, { path: "workflow", steps: compiled.steps, leafId: 1 });
  expect(invoke).toHaveBeenCalledTimes(1);
});

it.each([
  ["needs approval", { kind: "approve", reasons: ["Reviewed execution"] }, "This workflow needs your approval."],
  ["is Production protected", { kind: "blocked", reason: "Production protected: Glyph does not run commands here.", canStage: true }, "Production protected"],
] as const)("never writes a workflow that %s without an approved review", async (_name, decision, message) => {
  vi.mocked(prepareExecutionReview).mockImplementation(async (command) => guardReview(command, decision as Decision));
  const command = compileWorkflow(wf, {}).command;
  const run = executeWorkflow(wf, {}, captureWorkflowTarget(), command);
  await expect(run).rejects.toBeInstanceOf(WorkflowReviewError);
  await expect(run).rejects.toThrow(message);
  expect(submitTrackedTerminalCommand).not.toHaveBeenCalled();
  expect(getWorkflowRunStatus(wf.id)).toBeUndefined();
});

it("runs an approved review only after reconfirming it", async () => {
  const command = compileWorkflow(wf, {}).command;
  const approved = guardReview(command, { kind: "approve", reasons: ["Reviewed execution"] });
  await executeWorkflow(wf, {}, captureWorkflowTarget(), command, { review: approved });
  expect(reconfirmExecutionReview).toHaveBeenCalledWith(approved, expect.objectContaining({ path: "workflow", leafId: 1 }));
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("a stale approval returns the fresh review and writes nothing", async () => {
  const command = compileWorkflow(wf, {}).command;
  const approved = guardReview(command, { kind: "approve", reasons: ["Reviewed execution"] });
  const fresh = guardReview(command, { kind: "approve", reasons: ["Reviewed execution"] });
  vi.mocked(reconfirmExecutionReview).mockResolvedValue({ ok: false, review: fresh, changes: ["The Kubernetes, Docker, cloud or Terraform context changed."] });
  const error = await executeWorkflow(wf, {}, captureWorkflowTarget(), command, { review: approved }).catch((reason) => reason);
  expect(error).toBeInstanceOf(WorkflowReviewError);
  expect(error.review).toBe(fresh);
  expect(error.changes).toEqual(["The Kubernetes, Docker, cloud or Terraform context changed."]);
  expect(submitTrackedTerminalCommand).not.toHaveBeenCalled();
});

it.each(["command", "session"])("an approval for another %s is never reconfirmed into a run", async (kind) => {
  const command = compileWorkflow(wf, {}).command;
  const approved = kind === "command" ? guardReview("printf other") : guardReview(command, { kind: "run" }, "old-session:7");
  await expect(executeWorkflow(wf, {}, captureWorkflowTarget(), command, { review: approved })).rejects.toThrow("changed after the review");
  expect(reconfirmExecutionReview).not.toHaveBeenCalled();
  expect(submitTrackedTerminalCommand).not.toHaveBeenCalled();
});

it("a refused review releases the terminal for the next attempt", async () => {
  const command = compileWorkflow(wf, {}).command;
  const target = captureWorkflowTarget();
  vi.mocked(isBindingCurrent).mockReturnValueOnce({ ok: false, changes: ["The terminal showed a new prompt since the review, so something else may have run."] });
  await expect(executeWorkflow(wf, {}, target, command)).rejects.toThrow("new prompt");
  await executeWorkflow(wf, {}, target, command);
  expect(invoke).toHaveBeenCalledTimes(1);
});
