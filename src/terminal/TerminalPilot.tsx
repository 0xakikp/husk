import { useCallback, useEffect, useRef, useState } from "react";
import type { Provider } from "../ai/providers";
import { generateOnce } from "../ai/client";
import {
  subscribeTerminalCommandRuns,
  type ObservedCommandRun,
} from "../ai/terminalContext";
import {
  assessTerminalPilotCommand,
  parseTerminalPilotDecision,
  terminalPilotPrompt,
  terminalPilotSystemPrompt,
} from "../ai/terminalPilot";
import { protectedTargets } from "./envSignals";
import { getActiveRemoteTerminal, getActiveTerminalCwd } from "../ai/terminalContext";
import { scanForSecrets } from "../ai/contextItems";
import { isBindingCurrent, prepareExecutionReview, reconfirmExecutionReview, type ExecutionReview } from "../guard/executionReview";
import { ExecutionReviewCard } from "../guard/ExecutionReviewCard";
import { readRepositoryState } from "../guard/repositoryRead";
import type { RepositoryState } from "../guard/repositoryProvenance";
import { captureScreenCommandTarget, stageScreenCommand } from "./stageScreenCommand";

type PilotStepState = "running" | "complete" | "failed" | "approval" | "blocked";

type PilotStep = {
  id: string;
  command: string;
  reason: string;
  state: PilotStepState;
  exitCode?: number | null;
  output?: string;
  reviewReason?: string;
  /** The Production Guard review this step runs under (Phase 10C). */
  review?: ExecutionReview;
  /** An approval went stale: what changed. Nothing ran. */
  changes?: string[];
};

type PilotStatus = "idle" | "planning" | "waiting" | "approval" | "paused" | "complete" | "error";

type PilotRequest = { id: number; task: string } | null;

type TerminalPilotProps = {
  request: PilotRequest;
  provider: Provider;
  model: string;
  apiKey: string;
  baseURL: string;
  cwd: string;
  /** Local process cwd for signed-in CLI providers. A remote cwd must never be
      passed to a CLI process running on the user's machine. */
  providerWorkspacePath?: string;
  getTargetPtyId: () => number | null;
  isTerminalRunning: () => boolean;
  /** Writes a reviewed step. The parent checks the review's binding again
   *  right before writing and refuses when anything changed. */
  runInTargetTerminal: (command: string, review: ExecutionReview) => boolean;
  supervisionPaused?: boolean;
  /** The running Task Mode task's repository, worktree and HEAD. Without
   *  one, the Pilot records its own at its start (a local terminal only). */
  expectRepository?: RepositoryState | null;
};

const MAX_STEPS = 8;

function stepId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function outputPreview(output: string | undefined): string {
  if (!output) return "No output returned.";
  return output.length > 1_500 ? `…${output.slice(-1_500)}` : output;
}

/** A supervised, single-terminal execution loop. This component intentionally
 * owns no shell access: the parent supplies the active terminal runner, and
 * every command is still typed into the visible terminal the user selected. */
export function TerminalPilot({
  request,
  provider,
  model,
  apiKey,
  baseURL,
  cwd,
  providerWorkspacePath,
  getTargetPtyId,
  isTerminalRunning,
  runInTargetTerminal,
  supervisionPaused = false,
  expectRepository = null,
}: TerminalPilotProps) {
  const [status, setStatus] = useState<PilotStatus>("idle");
  const [task, setTask] = useState("");
  const [steps, setSteps] = useState<PilotStep[]>([]);
  const [note, setNote] = useState("");
  const requestRef = useRef(0);
  const targetPtyRef = useRef<number | null>(null);
  const waitingCommandRef = useRef<string | null>(null);
  const waitTimerRef = useRef<number | null>(null);
  const currentTaskRef = useRef("");
  const stepsRef = useRef<PilotStep[]>([]);
  const stoppedRef = useRef(false);
  const planningRef = useRef<AbortController | null>(null);
  const targetHostRef = useRef<string | null>(null);
  const targetRemoteRef = useRef(false);
  const targetCwdRef = useRef("");
  const expectRepositoryRef = useRef(expectRepository);
  /** The Pilot's own record: read at its start, then where you approved a
   *  step after a change (task provenance, Phase 10C). */
  const ownRepositoryRef = useRef<Promise<RepositoryState | null>>(Promise.resolve(null));
  const repositoryExpectation = useCallback(async () => expectRepositoryRef.current ?? await ownRepositoryRef.current, []);

  useEffect(() => {
    stepsRef.current = steps;
  }, [steps]);

  useEffect(() => {
    expectRepositoryRef.current = expectRepository;
  }, [expectRepository]);

  const setPilotState = useCallback((nextStatus: PilotStatus, nextNote = "") => {
    setStatus(nextStatus);
    setNote(nextNote);
  }, []);

  const updateStep = useCallback((id: string, patch: Partial<PilotStep>) => {
    setSteps((current) => {
      const next = current.map((step) => step.id === id ? { ...step, ...patch } : step);
      stepsRef.current = next;
      return next;
    });
  }, []);

  const clearWaitTimer = useCallback(() => {
    if (waitTimerRef.current != null) window.clearTimeout(waitTimerRef.current);
    waitTimerRef.current = null;
  }, []);

  useEffect(() => {
    if (!supervisionPaused || !["planning", "waiting", "approval"].includes(status)) return;
    stoppedRef.current = true;
    planningRef.current?.abort();
    waitingCommandRef.current = null;
    clearWaitTimer();
    setPilotState("paused", "Task Mode paused terminal steps. A command already running in the terminal remains visible and under your control.");
  }, [clearWaitTimer, setPilotState, status, supervisionPaused]);

  /** Why the Pilot's terminal is no longer the one it started in, if it is not. */
  const targetProblem = useCallback((): string | null => {
    if (targetPtyRef.current == null) return "The selected terminal is no longer available. Start terminal steps again from the terminal you want to use.";
    if (getTargetPtyId() !== targetPtyRef.current) return "Terminal focus changed. Return to the Pilot terminal before continuing so no command lands in another session.";
    const remote = getActiveRemoteTerminal();
    if (remote.isRemote !== targetRemoteRef.current || (remote.isRemote ? remote.host ?? null : null) !== targetHostRef.current) {
      return "The SSH connection changed. Start terminal steps again in the intended session.";
    }
    if (getActiveTerminalCwd() !== targetCwdRef.current) return "The terminal folder changed. Start terminal steps again in the intended folder.";
    return null;
  }, [getTargetPtyId]);

  const execute = useCallback((step: PilotStep) => {
    if (stoppedRef.current) return;
    const problem = targetProblem();
    if (problem) {
      setPilotState("paused", problem);
      return;
    }
    if (isTerminalRunning()) {
      setPilotState("paused", "The terminal is busy. Wait for its current command to finish, then start a new Pilot session.");
      return;
    }
    if (!step.review || step.review.decision.kind === "blocked") {
      setPilotState("paused", "Production Guard did not allow this step to run. Nothing was sent.");
      return;
    }
    waitingCommandRef.current = step.command.trim();
    clearWaitTimer();
    updateStep(step.id, { state: "running" });
    setPilotState("waiting", "Running in the visible terminal…");
    if (!runInTargetTerminal(step.command, step.review)) {
      waitingCommandRef.current = null;
      updateStep(step.id, { state: "approval", reviewReason: "Glyph could not send this command to the selected terminal." });
      setPilotState("paused", "Glyph could not send the command. Check that the terminal is open and focused.");
      return;
    }
    // A step with a repository change ran only after your approval: later
    // steps are reviewed against where it ran. An unread one is never adopted.
    const reviewed = step.review;
    if (reviewed.repositoryChange && reviewed.repository.kind !== "unknown") ownRepositoryRef.current = Promise.resolve(reviewed.repository);
    waitTimerRef.current = window.setTimeout(() => {
      if (waitingCommandRef.current !== step.command.trim()) return;
      stoppedRef.current = true;
      setPilotState("paused", "Glyph is still waiting for this terminal command. No further command will run automatically; inspect the terminal, then start terminal steps again if needed.");
    }, 90_000);
  }, [clearWaitTimer, isTerminalRunning, runInTargetTerminal, setPilotState, targetProblem, updateStep]);

  const advance = useCallback(async (history: PilotStep[]) => {
    if (stoppedRef.current) return;
    if (history.length >= MAX_STEPS) {
      setPilotState("paused", `Terminal steps reached the ${MAX_STEPS}-step diagnostic limit. Review the visible evidence before continuing manually.`);
      return;
    }
    planningRef.current?.abort();
    const controller = new AbortController();
    planningRef.current = controller;
    const prompt = terminalPilotPrompt({ task: currentTaskRef.current, cwd, steps: history.map((step) => ({ command: step.command, exitCode: step.exitCode ?? null, output: step.output ?? "" })) });
    if (scanForSecrets("terminal diagnosis", prompt).length) {
      setPilotState("paused", "Diagnostic output may contain secrets. Review a selected excerpt in chat before sending it.");
      return;
    }
    setPilotState("planning", "Reading the observed result and choosing one next step…");
    try {
      const response = await generateOnce(
        { provider, model, apiKey, baseURL, workspacePath: providerWorkspacePath },
        terminalPilotSystemPrompt(),
        prompt,
        controller.signal,
      );
      if (stoppedRef.current || controller.signal.aborted || planningRef.current !== controller) return;
      const decision = parseTerminalPilotDecision(response);
      if (!decision) {
        setPilotState("paused", "Glyph received an invalid next-step response and stopped before running anything else.");
        return;
      }
      if (decision.action === "done") {
        setPilotState("complete", decision.summary);
        return;
      }
      if (decision.action === "ask") {
        setPilotState("paused", decision.summary);
        return;
      }

      const safety = assessTerminalPilotCommand(decision.command, protectedTargets(decision.command, targetHostRef.current));
      /* Production Guard (Phase 10C): every step gets the same execution
         review as Ask Glyph's Run. Over SSH no step runs without approval,
         however harmless it looks (PRODUCTION_GUARD.md §5). Auto-run needs
         both a "run" decision and the narrow local diagnostic allowlist. */
      const review = await prepareExecutionReview(decision.command, {
        path: "pilot",
        outputDestination: `${provider.label} · ${model}`,
        requireApproval: targetRemoteRef.current ? `Every step on ${targetHostRef.current} over SSH waits for your approval.` : null,
        expectRepository: await repositoryExpectation(),
      });
      if (stoppedRef.current || controller.signal.aborted || planningRef.current !== controller) return;
      /* The model chose this step from the Pilot terminal's output: never offer
         it for a different terminal, connection or folder. */
      const problem = targetProblem() ?? (review.evidence.ptyId !== targetPtyRef.current
        ? "Terminal focus changed. Return to the Pilot terminal before continuing so no command lands in another session." : null);
      if (problem) {
        setPilotState("paused", problem);
        return;
      }
      const blocked = review.decision.kind === "blocked";
      const reviewReason = blocked ? null
        : review.decision.kind === "approve" ? review.decision.reasons[0]
          : safety.kind === "review" ? safety.reason
            : null;
      const nextStep: PilotStep = {
        id: stepId(),
        command: decision.command,
        reason: decision.reason,
        state: blocked ? "blocked" : reviewReason ? "approval" : "running",
        review,
        ...(reviewReason ? { reviewReason } : {}),
      };
      const nextHistory = [...history, nextStep];
      stepsRef.current = nextHistory;
      setSteps(nextHistory);
      if (blocked) {
        stoppedRef.current = true;
        setPilotState("paused", "Production protected: Glyph does not run this step. Put it at the prompt to run it yourself, or copy it.");
      } else if (reviewReason) {
        setPilotState("approval", `Review required: ${reviewReason}`);
      } else {
        /* Let React commit the new step before it changes state again. */
        window.setTimeout(() => {
          if (!controller.signal.aborted && planningRef.current === controller) execute(nextStep);
        }, 0);
      }
    } catch (error) {
      if (stoppedRef.current || controller.signal.aborted || planningRef.current !== controller) return;
      setPilotState("error", error instanceof Error ? error.message : String(error));
    }
  }, [apiKey, baseURL, cwd, execute, model, provider, providerWorkspacePath, repositoryExpectation, setPilotState, targetProblem]);

  /** Approve: review the step again and compare every bound fact. */
  const approveStep = useCallback(async (step: PilotStep) => {
    if (!step.review || step.review.decision.kind === "blocked" || stoppedRef.current) return;
    const generation = requestRef.current;
    const result = await reconfirmExecutionReview(step.review, {
      path: "pilot",
      outputDestination: `${provider.label} · ${model}`,
      requireApproval: targetRemoteRef.current ? `Every step on ${targetHostRef.current} over SSH waits for your approval.` : null,
      expectRepository: await repositoryExpectation(),
    });
    if (requestRef.current !== generation || stoppedRef.current) return;
    if (!result.ok) {
      const blocked = result.review.decision.kind === "blocked";
      updateStep(step.id, { review: result.review, state: blocked ? "blocked" : "approval", changes: result.changes });
      setPilotState(blocked ? "paused" : "approval", "Nothing ran. The step’s review changed; check it again.");
      return;
    }
    execute({ ...step, review: result.review });
  }, [execute, model, provider.label, repositoryExpectation, setPilotState, updateStep]);

  /** The checks stagePendingRun makes: the Guard allows staging this review,
   *  and its terminal session, folder and prompt are unchanged. */
  const stageStep = useCallback(async (step: PilotStep) => {
    const review = step.review;
    if (!review || (review.decision.kind === "blocked" && !review.decision.canStage)) {
      setPilotState("paused", "Production Guard does not allow this step to be put at the prompt. Nothing was inserted; copy it instead.");
      return;
    }
    const leafId = review.binding.leafId;
    const scope = leafId === null ? null : captureScreenCommandTarget(leafId);
    if (leafId === null || !scope || scope.scopeToken !== review.binding.scopeToken || !isBindingCurrent(review.binding).ok) {
      setPilotState("paused", "The terminal changed. Nothing was inserted; start terminal steps again in the intended terminal.");
      return;
    }
    try {
      await stageScreenCommand(leafId, scope, step.command);
      setPilotState("paused", "The step is at the prompt. Review it there and press Enter yourself if it is right.");
    } catch (error) {
      setPilotState("paused", error instanceof Error ? error.message : String(error));
    }
  }, [setPilotState]);

  const copyStep = useCallback(async (step: PilotStep) => {
    try {
      await navigator.clipboard.writeText(step.command);
      setPilotState("paused", "Copied. Review the command before running it.");
    } catch {
      setPilotState("paused", "The command could not be copied.");
    }
  }, [setPilotState]);

  useEffect(() => {
    return subscribeTerminalCommandRuns((run: ObservedCommandRun) => {
      const waiting = waitingCommandRef.current;
      if (!waiting || targetPtyRef.current == null) return;
      if (run.terminalPtyId !== targetPtyRef.current || run.command.trim() !== waiting) return;

      waitingCommandRef.current = null;
      clearWaitTimer();
      const completed = stepsRef.current.map((step) => step.command.trim() === waiting && step.state === "running"
        ? { ...step, state: run.exitCode === 0 ? "complete" as const : "failed" as const, exitCode: run.exitCode, output: run.output }
        : step);
      stepsRef.current = completed;
      setSteps(completed);
      if (stoppedRef.current) return;
      /* Registry clears its running state after publishing the command event.
         Scheduling avoids racing the next command into that final cleanup. */
      const generation = requestRef.current;
      const controller = planningRef.current;
      window.setTimeout(() => {
        if (requestRef.current === generation && planningRef.current === controller && !controller?.signal.aborted) void advance(completed);
      }, 80);
    });
  }, [advance, clearWaitTimer]);

  useEffect(() => {
    if (!request || request.id === requestRef.current) return;
    requestRef.current = request.id;
    stoppedRef.current = true;
    planningRef.current?.abort();
    waitingCommandRef.current = null;
    clearWaitTimer();
    if (supervisionPaused) {
      setPilotState("paused", "Resume Task Mode before starting terminal steps.");
      return;
    }
    if (isTerminalRunning()) {
      setPilotState("paused", "The selected terminal is busy. Wait for it to finish before starting terminal steps.");
      return;
    }
    const target = getTargetPtyId();
    if (target == null) {
      setPilotState("error", "Open and focus a terminal before starting terminal steps.");
      return;
    }
    stoppedRef.current = false;
    planningRef.current?.abort();
    targetPtyRef.current = target;
    const remote = getActiveRemoteTerminal();
    targetHostRef.current = remote.isRemote ? remote.host ?? null : null;
    targetRemoteRef.current = remote.isRemote;
    targetCwdRef.current = getActiveTerminalCwd();
    if (remote.isRemote && !remote.host) {
      setPilotState("paused", "The SSH host is unknown. Reconnect before starting supervised terminal steps.");
      return;
    }
    waitingCommandRef.current = null;
    clearWaitTimer();
    ownRepositoryRef.current = remote.isRemote || !targetCwdRef.current ? Promise.resolve(null) : readRepositoryState(targetCwdRef.current);
    currentTaskRef.current = request.task;
    setTask(request.task);
    setSteps([]);
    void advance([]);
  }, [advance, clearWaitTimer, getTargetPtyId, isTerminalRunning, provider.kind, request, setPilotState, supervisionPaused]);

  useEffect(() => () => {
    stoppedRef.current = true;
    planningRef.current?.abort();
    waitingCommandRef.current = null;
    clearWaitTimer();
  }, [clearWaitTimer]);

  if (status === "idle") return null;
  const awaitingApproval = status === "approval";
  const proposed = steps.find((step) => step.state === "approval" || step.state === "blocked");
  const running = status === "planning" || status === "waiting";

  return (
    <section className="terminal-pilot" aria-live="polite">
      <div className="terminal-pilot-head">
        <span className="terminal-pilot-dot" aria-hidden="true">●</span>
        <strong>TERMINAL STEPS</strong>
        <span className="terminal-pilot-mode">SUPERVISED</span>
        <span className={`terminal-pilot-state is-${status}`}>{status === "waiting" ? "LIVE" : status}</span>
        <span className="terminal-pilot-spacer" />
        {!running && status !== "complete" && (
          <button type="button" className="terminal-pilot-btn" onClick={() => {
            stoppedRef.current = true;
            planningRef.current?.abort();
            waitingCommandRef.current = null;
            clearWaitTimer();
            setPilotState("idle");
          }}>
            close
          </button>
        )}
        {(running || awaitingApproval || status === "paused") && (
          <button type="button" className="terminal-pilot-btn" onClick={() => {
            stoppedRef.current = true;
            planningRef.current?.abort();
            waitingCommandRef.current = null;
            clearWaitTimer();
            setPilotState("paused", "Terminal steps paused. The terminal command, if any, remains visible and under your control.");
          }}>
            pause
          </button>
        )}
      </div>
      <p className="terminal-pilot-task">{task}</p>
      <div className="terminal-pilot-steps">
        {steps.map((step, index) => (
          <article key={step.id} className={`terminal-pilot-step is-${step.state}`}>
            <span className="terminal-pilot-step-number">{String(index + 1).padStart(2, "0")}</span>
            <div className="min-w-0 flex-1">
              <code>{step.command}</code>
              <p>{step.reason}</p>
              {step.output !== undefined && <pre>{outputPreview(step.output)}</pre>}
              {step.reviewReason && <small>Approval needed: {step.reviewReason}</small>}
            </div>
            <span className="terminal-pilot-step-result">
              {step.state === "running" ? "running" : step.state === "approval" ? "review" : step.state === "blocked" ? "not run" : step.exitCode === undefined ? "not run" : `exit ${step.exitCode ?? "?"}`}
            </span>
          </article>
        ))}
      </div>
      {note && <p className="terminal-pilot-note">{note}</p>}
      {(awaitingApproval || status === "paused") && proposed?.review && (
        <ExecutionReviewCard
          review={proposed.review}
          changes={proposed.changes}
          className="terminal-pilot-review"
          approveLabel="Approve and run"
          onApprove={awaitingApproval ? () => void approveStep(proposed) : undefined}
          onStage={() => void stageStep(proposed)}
          onCopy={() => void copyStep(proposed)}
          cancelLabel="Skip"
          onCancel={() => {
            stoppedRef.current = true;
            clearWaitTimer();
            updateStep(proposed.id, { state: "failed", reviewReason: "skipped; nothing ran" });
            setPilotState("paused", "Command was not run. You can run it yourself from the visible proposal or start terminal steps again.");
          }}
        />
      )}
      {status === "complete" && (
        <div className="terminal-pilot-actions">
          <button type="button" className="terminal-pilot-btn" onClick={() => {
            stoppedRef.current = true;
            clearWaitTimer();
            setPilotState("idle");
          }}>
            close
          </button>
        </div>
      )}
    </section>
  );
}
