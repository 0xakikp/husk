import { invoke } from "@tauri-apps/api/core";
import { isBindingActive, prepareExecutionReview, type ExecutionReview } from "../guard/executionReview";
import { hasHiddenCharacters } from "../guard/hiddenCharacters";
import { clearFailure, getFailure, type FailureRecord, type FailureTerminalScope } from "./failureStore";
import { getActiveTerminalLeafId, getSessionHandle } from "./registry";
import { captureScreenCommandTarget, stageScreenCommand, type ScreenCommandTarget } from "./stageScreenCommand";

// Shared across component remounts: a second click must not submit while the
// review or the native write for this pane is still awaiting an answer.
const retryingLeaves = new Set<number>();

/* The longest command stageScreenCommand puts at a prompt. */
const MAX_STAGED_COMMAND = 2000;

/** What a retry did: ran the command, put it at the prompt for the person to
 *  run, or nothing because the same retry is still in flight. */
export type RetryResult = "ran" | "staged" | false;

function matchesScope(target: ScreenCommandTarget, scope: FailureTerminalScope): boolean {
  return target.scopeToken === scope.token && target.ptyId === scope.ptyId
    && target.cwd === scope.cwd && target.isRemote === scope.isRemote && target.host === scope.host;
}

/** The failure is still the current one, in the selected terminal, in the
 *  same shell session, folder and connection, at an empty prompt. Checked
 *  before the review and again after it, since the review is asynchronous. */
function verifyRetry(leafId: number, record: FailureRecord) {
  if (record.leafId !== leafId || getFailure(leafId)?.record !== record) {
    throw new Error("This failure is no longer current. Review the latest failure before retrying.");
  }
  if (getActiveTerminalLeafId() !== leafId) {
    throw new Error("Select the terminal where this command failed before retrying.");
  }
  const scope = record.terminalScope;
  const target = captureScreenCommandTarget(leafId);
  const handle = getSessionHandle(leafId);
  if (!scope || !target || !handle) {
    throw new Error("The failed command's terminal scope could not be verified. Copy and review the command in the intended terminal instead.");
  }
  if (record.cwd !== scope.cwd || !matchesScope(target, scope) || handle.getPtyId() !== scope.ptyId) {
    throw new Error("The terminal, folder or SSH connection changed since this command failed. Copy and review it in the intended terminal instead.");
  }
  if (scope.isRemote && !scope.host) {
    throw new Error("The SSH host is unknown. Reconnect before retrying this command.");
  }
  const prompt = handle.getPromptReadiness();
  if (!prompt.ready) throw new Error(prompt.reason);
  return { scope, handle };
}

/** Production Guard: only a command the Guard would run by itself, in a
 *  verified local terminal at Trusted development, is retried with Enter. */
function runsDirectly(review: ExecutionReview, scope: FailureTerminalScope): boolean {
  return review.decision.kind === "run" && review.protection.level === "trusted"
    && review.evidence.location.kind === "local" && review.evidence.verified && !scope.isRemote;
}

const TERMINAL_CHANGED = "The terminal changed while Glyph reviewed this command. Nothing was sent. Retry again in the intended terminal.";

/** Explicitly retry exactly this failure in its original, verified empty
 *  shell, as Production Guard decides for that terminal now. A command the
 *  Guard runs at Trusted development is submitted with Enter ("ran").
 *  Anything else (approval needed, Reviewed, Production protected, a remote
 *  target) is put at the prompt without Enter for the person to review and
 *  run ("staged"). No focus fallback, input clearing, automatic retry or
 *  split writes. */
export async function retryFailure(leafId: number, record: FailureRecord): Promise<RetryResult> {
  if (retryingLeaves.has(leafId)) return false;
  verifyRetry(leafId, record);
  if (!record.command.trim() || /[\x00-\x1f\x7f\u2028\u2029]/.test(record.command)) {
    throw new Error("This command cannot be retried safely as one line. Copy and review it at the prompt instead.");
  }
  if (hasHiddenCharacters(record.command)) {
    throw new Error("This command contains hidden characters. Copy and review it at the prompt instead.");
  }

  retryingLeaves.add(leafId);
  try {
    const review = await prepareExecutionReview(record.command, { path: "retry", leafId });
    const { scope, handle } = verifyRetry(leafId, record);
    // Both writes below first check that the review's terminal, session,
    // folder and prompt are the selected terminal's now; verifyRetry has just
    // checked that this terminal is the failure's.

    if (runsDirectly(review, scope)) {
      if (!isBindingActive(review.binding).ok) throw new Error(TERMINAL_CHANGED);
      // Preserve the original command, including deliberate leading spaces.
      // Await native acceptance; a failed write must leave recovery available.
      await invoke("pty_write", { id: scope.ptyId, data: `${record.command}\r` });
      if (getFailure(leafId)?.record === record) clearFailure(leafId);
      const current = captureScreenCommandTarget(leafId);
      if (getActiveTerminalLeafId() === leafId && current && matchesScope(current, scope)) handle.focus();
      return "ran";
    }

    if (review.decision.kind === "blocked" && !review.decision.canStage) {
      throw new Error("Production Guard does not allow this command to be put at the prompt here. Copy and review it in the intended terminal instead.");
    }
    if (record.command.length > MAX_STAGED_COMMAND) {
      throw new Error("This command is too long to put at the prompt for review. Copy and review it at the prompt instead.");
    }
    // The checks stagePendingRun makes (the reviewed session, unchanged),
    // and that the reviewed terminal is still the selected one.
    const target = captureScreenCommandTarget(leafId);
    if (!target || target.scopeToken !== review.binding.scopeToken || !isBindingActive(review.binding).ok) {
      throw new Error(TERMINAL_CHANGED);
    }
    // Without Enter: the person reads it at the prompt and runs it. The
    // exact bytes, leading spaces included, as for the run above.
    await stageScreenCommand(leafId, target, record.command, { preserveWhitespace: true });
    if (getFailure(leafId)?.record === record) clearFailure(leafId);
    return "staged";
  } finally {
    retryingLeaves.delete(leafId);
  }
}
