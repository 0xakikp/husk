import { useSyncExternalStore } from "react";
import { streamChat } from "./client";
import { getActiveAgent } from "./agents";
import { loadConfig, getKey } from "./store";
import { resolveConversationModel } from "./conversationModel";
import { getPrefs } from "../settings/preferences";
import { beginAiRequest, cancelAiRequest, finishAiRequest, isCurrentAiRequest, type AiRequest } from "./requestLifecycle";
import { conversationIdentity, getAllSessions, updateExistingSession, type AiSession } from "./sessionStore";
import { subscribeTerminalCommandRuns, type ObservedCommandRun } from "./terminalContext";
import { captureTerminalTarget, isCurrentTerminalTarget, type TerminalTarget } from "./terminalTarget";
import { prepareTaskCommandEvidence, prepareTaskFollowupReply } from "./taskFollowupReply";
import type { AiTaskStatus } from "./taskMode";

export type CommandFollowup = {
  id: string;
  sessionId: string;
  conversationId: string;
  ownerId?: string;
  taskId?: string;
  workspacePath?: string;
  remoteScope: string;
  target: TerminalTarget;
  command: string;
  queuedAt: number;
  phase: "waiting" | "ready" | "analyzing" | "paused" | "done";
  note: string;
  completed: boolean;
  result?: ObservedCommandRun;
  resultMessageId?: string;
  analysisTrigger?: "automatic" | "manual";
  analysisTaskStatus?: AiTaskStatus;
  /** Production Guard: why this command's output stays out of the chat (and
   *  so out of every later request) until the person shares it. */
  held?: string;
};

/* A held result's output, kept in memory only, until the person shares it
   (it is then added to the chat) or the chat is cleared. Never persisted. */
type HeldResult = { sessionId: string; conversationId: string; content: string };
const MAX_HELD_RESULTS = 32;

// Runtime only. Reloading/reopening a chat never restarts a command or analysis.
const latest = new Map<string, CommandFollowup>();
const pending = new Map<string, CommandFollowup>();
const requests = new Map<string, AiRequest>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const subscribers = new Set<() => void>();
const heldResults = new Map<string, HeldResult>();
/* Terminals whose scrollback shows output Production Guard kept out of a
   chat: by terminal, run id → why. Their scrollback is attached to no chat
   (nor sent by Suggest) while they hold some, until the person shares that
   result, or attaches the terminal anyway in a chat. A cleared chat does not
   clear the terminal, so the hold outlives it. */
const terminalHolds = new Map<number, Map<string, string>>();
const MAX_TERMINAL_HOLDS = 64;
const EARLIER_HOLDS = "earlier runs";
/* Attach anyway, by terminal: the chats it was chosen in, each with the runs
   held at that moment. Those runs are released in that chat only: another
   chat, Suggest, or a run held later still keeps the terminal out. */
const terminalReleases = new Map<number, Map<string, Set<string>>>();
let observing = false;
const emit = () => subscribers.forEach((fn) => fn());
const sessionFor = (id: string) => getAllSessions().find((session) => session.id === id);
const remoteKey = (session: AiSession) => JSON.stringify(session.remoteWorkspace ?? null);

export const getCommandFollowup = (sessionId: string) => latest.get(sessionId);
export function useCommandFollowup(sessionId: string) {
  return useSyncExternalStore((fn) => { subscribers.add(fn); return () => subscribers.delete(fn); }, () => latest.get(sessionId));
}

function update(id: string, patch: Partial<CommandFollowup>) {
  const entry = [...latest.values()].find((item) => item.id === id);
  if (!entry) return;
  const next = { ...entry, ...patch };
  latest.set(entry.sessionId, next);
  if (pending.has(id)) pending.set(id, next);
  emit();
}

export function pauseCommandFollowup(sessionId: string, note = "Follow-up stopped. A running shell command is not interrupted.") {
  const request = requests.get(sessionId);
  if (request) {
    requests.delete(sessionId);
    cancelAiRequest(request);
    updateExistingSession(sessionId, (session) => ({ ...session, messages: session.messages.map((message) =>
      message.id === request.id ? { ...message, streaming: false, incomplete: true, notice: "Result analysis stopped. Any partial code needs review before use.", content: message.content || "Result analysis stopped." } : message) }));
  }
  const entry = latest.get(sessionId);
  if (entry && entry.phase !== "done") update(entry.id, { phase: "paused", note });
}

/** Clear is stronger than pause: forget all receipts for the old conversation.
 * This never interrupts or replays the user's actual shell command. */
export function clearCommandFollowup(sessionId: string): void {
  pauseCommandFollowup(sessionId);
  latest.delete(sessionId);
  for (const [id, entry] of pending) {
    if (entry.sessionId !== sessionId) continue;
    clearTimeout(timers.get(id));
    timers.delete(id);
    pending.delete(id);
  }
  for (const [messageId, held] of heldResults) if (held.sessionId === sessionId) heldResults.delete(messageId);
  emit();
}

function holdTerminal(ptyId: number, runId: string, reason: string): void {
  const holds = terminalHolds.get(ptyId) ?? new Map<string, string>();
  const released = terminalReleases.get(ptyId);
  holds.delete(runId);
  holds.set(runId, reason);
  released?.forEach((runs) => runs.delete(runId));
  // Bounded: the oldest runs give way to one entry no share can clear, so
  // only Attach anyway releases output that is no longer listed.
  while (holds.size > MAX_TERMINAL_HOLDS) {
    const oldest = holds.keys().next().value!;
    const why = holds.get(oldest)!;
    holds.delete(oldest);
    if (!holds.has(EARLIER_HOLDS)) holds.set(EARLIER_HOLDS, why);
    // A chat that had not released the run folded in has not released the
    // earlier runs either.
    released?.forEach((runs) => { if (!runs.has(oldest)) runs.delete(EARLIER_HOLDS); });
  }
  terminalHolds.set(ptyId, holds);
}

/** Why the terminal's scrollback shows output kept out of the chat (the
 *  latest reason), or null when it shows none. With `sessionId`, as that chat
 *  sees it: runs the person attached anyway there no longer count. */
export function heldTerminalOutput(ptyId: number | null, sessionId?: string | null): string | null {
  if (ptyId === null) return null;
  const holds = terminalHolds.get(ptyId);
  if (!holds?.size) return null;
  const released = sessionId ? terminalReleases.get(ptyId)?.get(sessionId) : undefined;
  let reason: string | null = null;
  for (const [runId, why] of holds) if (!released?.has(runId)) reason = why;
  return reason;
}

export function useHeldTerminalOutput(ptyId: number | null, sessionId?: string | null): string | null {
  return useSyncExternalStore((fn) => { subscribers.add(fn); return () => subscribers.delete(fn); }, () => heldTerminalOutput(ptyId, sessionId));
}

/** The person chose to attach this terminal anyway in chat `sessionId`: its
 *  scrollback, with the output held so far, may go with that chat's messages.
 *  Every other chat, and Suggest, still sees the hold. */
export function releaseHeldTerminalOutput(ptyId: number, sessionId: string): void {
  const holds = terminalHolds.get(ptyId);
  if (!holds?.size) return;
  const bySession = terminalReleases.get(ptyId) ?? new Map<string, Set<string>>();
  bySession.set(sessionId, new Set([...(bySession.get(sessionId) ?? []), ...holds.keys()]));
  terminalReleases.set(ptyId, bySession);
  emit();
}

/** Test seam: forget every terminal hold. */
export function resetTerminalHoldsForTests(): void {
  terminalHolds.clear();
  terminalReleases.clear();
}

/** The chat placeholder for a held result. It names no output, directory or
 *  exit status: only that the command finished. */
export function heldResultMessage(reason: string): string {
  return `Command finished. Its output stays in the terminal and was not added to this chat, because ${reason} Choose Share with AI to add it; it then goes to the AI with your next message.`;
}

export const isCommandResultHeld = (messageId: string | undefined): boolean => messageId !== undefined && heldResults.has(messageId);

export function useCommandResultHeld(messageId: string | undefined): boolean {
  return useSyncExternalStore((fn) => { subscribers.add(fn); return () => subscribers.delete(fn); }, () => isCommandResultHeld(messageId));
}

/** The person chose Share with AI: the held output replaces the placeholder
 *  in the chat it ran from. False when that output is no longer held, or the
 *  chat was cleared or replaced since. */
export function shareCommandResult(sessionId: string, messageId: string): boolean {
  const held = heldResults.get(messageId);
  if (!held || held.sessionId !== sessionId) return false;
  heldResults.delete(messageId);
  // Shared, that run's output no longer keeps its terminal out of chats.
  const runId = messageId.replace(/^command-result-/, "");
  for (const [ptyId, holds] of terminalHolds) if (holds.delete(runId) && !holds.size) { terminalHolds.delete(ptyId); terminalReleases.delete(ptyId); }
  const session = sessionFor(sessionId);
  if (!session || conversationIdentity(session) !== held.conversationId || !session.messages.some((message) => message.id === messageId)) { emit(); return false; }
  updateExistingSession(sessionId, (current) => ({ ...current, messages: current.messages.map((message) =>
    message.id === messageId ? { ...message, content: held.content } : message) }));
  emit();
  return true;
}

export function isManualCommandAnalysis(entry: CommandFollowup | undefined): boolean {
  return entry?.phase === "analyzing" && entry.analysisTrigger === "manual";
}

/** Shared by the request and the mounted composer. An explicit read-only
 * explanation does not resume Task or opt back into automatic follow-ups. */
export function commandFollowupBlockReason(entry: CommandFollowup, options: { waitingForCommand?: boolean } = {}): string | null {
  if (!getPrefs().aiEnabled) return "AI is disabled. Enable AI in Settings before analyzing this result.";
  const session = sessionFor(entry.sessionId);
  if (!session) return "The original chat is unavailable. Open its saved result before continuing.";
  if (conversationIdentity(session) !== entry.conversationId) return "This conversation was cleared. The result belongs to the previous chat.";
  if (session.workspacePath !== entry.workspacePath || remoteKey(session) !== entry.remoteScope) return "The chat workspace changed. Return to the original workspace before analyzing this result.";
  if (entry.taskId !== session.task?.id) return "The Task changed. This result belongs to the earlier Task; review its saved output in chat.";
  const manual = isManualCommandAnalysis(entry);
  if (!manual && session.autoCommandFollowup === false) return "Auto follow-up is off. Choose Analyze result for a one-time explanation.";
  if (session.task) {
    if (session.task.status === "stopped" || session.task.status === "completed") return `Task is ${session.task.status}. Review the saved result in chat; this Task will not continue.`;
    if (!manual && session.task.status !== "running") return "Task is paused. Choose Analyze result for a one-time explanation, or Resume for future automatic follow-ups.";
    if (manual && session.task.status !== entry.analysisTaskStatus) return "Task status changed during analysis. Choose Analyze result again when ready.";
  }
  const current = captureTerminalTarget();
  if (entry.target.ptyId == null || current.ptyId !== entry.target.ptyId) return "The selected terminal changed. Focus the original terminal, then choose Analyze result.";
  if (current.isRemote !== entry.target.isRemote || current.host !== entry.target.host) return "The SSH target changed. Return to the original connection before analyzing this result.";
  // An approved cd wrapper may still be moving to its destination while waiting.
  if (!options.waitingForCommand && !isCurrentTerminalTarget(entry.target)) return "The terminal folder changed. Return to the original folder, then choose Analyze result.";
  return null;
}

export function trackCommandFollowup(input: {
  sessionId: string; runId?: string; terminalPtyId: number | null; command: string; queuedAt: number;
  target?: TerminalTarget; auto: boolean; ownerId?: string;
  /** Production Guard: keep the output out of the chat, for this reason. */
  hold?: string | null;
}) {
  const held = input.hold || undefined;
  // The output lands in the terminal as it runs, whether or not this chat
  // can follow the run, so the terminal holds it from the start.
  if (held && input.terminalPtyId != null) { holdTerminal(input.terminalPtyId, input.runId ?? `queued-${input.queuedAt}`, held); emit(); }
  const session = sessionFor(input.sessionId);
  if (!session || !input.runId || input.terminalPtyId == null) return;
  if (!observing) { subscribeTerminalCommandRuns(observeCommandFollowup); observing = true; }
  pauseCommandFollowup(input.sessionId, "A newer command replaced this follow-up.");
  const auto = input.auto && !held && (!session.task || session.task.status === "running");
  const entry: CommandFollowup = {
    id: input.runId, sessionId: input.sessionId, ownerId: input.ownerId,
    conversationId: conversationIdentity(session),
    taskId: session.task?.id,
    workspacePath: session.workspacePath, remoteScope: remoteKey(session),
    target: { ...(input.target ?? captureTerminalTarget()) }, command: input.command, queuedAt: input.queuedAt,
    phase: auto ? "waiting" : "paused", completed: false,
    note: auto ? "Waiting for command result…"
      : held ? `Automatic analysis is off for this command, because ${held} Its output stays out of this chat until you share it.`
      : "Automatic analysis is paused. The command result will still be added to this chat.",
    ...(held ? { held } : {}),
  };
  latest.set(input.sessionId, entry);
  pending.set(entry.id, entry);
  // Bound retained raw commands even when a terminal never emits completion.
  while (pending.size > 32) {
    const oldest = pending.keys().next().value!;
    clearTimeout(timers.get(oldest)); timers.delete(oldest); pending.delete(oldest);
  }
  timers.set(entry.id, setTimeout(() => {
    timers.delete(entry.id);
    const current = latest.get(entry.sessionId);
    if (current?.id === entry.id && current.phase === "waiting") {
      update(entry.id, { phase: "paused", note: "Completion is not confirmed yet. No automatic follow-up will start; inspect the terminal." });
    }
  }, 90_000));
  emit();
}

/** Unique receipt, not text matching: a later manually typed copy isn't ours. */
export function observeCommandFollowup(run: ObservedCommandRun) {
  const entry = run.runId ? pending.get(run.runId) : undefined;
  if (!entry || run.terminalPtyId !== entry.target.ptyId || run.command.trim() !== entry.command.trim()
    || run.at < entry.queuedAt || (run.startedAt != null && run.startedAt < entry.queuedAt)) return;
  pending.delete(entry.id);
  clearTimeout(timers.get(entry.id)); timers.delete(entry.id);
  const session = sessionFor(entry.sessionId);
  if (!session || conversationIdentity(session) !== entry.conversationId) return;
  const evidence = prepareTaskCommandEvidence(run, getPrefs().aiContextBudgetKb || 32);
  const resultMessageId = `command-result-${entry.id}`;
  // A held result's output stays in memory, out of the chat history that
  // later requests send, until the person shares it.
  const holding = evidence.ok && entry.held !== undefined && !heldResults.has(resultMessageId)
    && !session.messages.some((message) => message.id === resultMessageId);
  if (holding) {
    heldResults.set(resultMessageId, { sessionId: entry.sessionId, conversationId: entry.conversationId, content: evidence.resultMessage.content });
    while (heldResults.size > MAX_HELD_RESULTS) heldResults.delete(heldResults.keys().next().value!);
  }
  updateExistingSession(entry.sessionId, (current) => current.messages.some((message) => message.id === resultMessageId) ? current : ({
    ...current, messages: [...current.messages, {
      id: resultMessageId, kind: "command-result", role: "user", timestamp: Date.now(),
      content: !evidence.ok ? `Command finished. Output was not saved or sent to AI: ${evidence.reason}`
        : holding ? heldResultMessage(entry.held!) : evidence.resultMessage.content,
    }],
  }));
  if (holding) emit();
  const current = latest.get(entry.sessionId);
  if (current?.id !== entry.id) return;
  const canAnalyze = evidence.ok && run.exitCode !== null;
  update(entry.id, {
    completed: true, result: canAnalyze ? { ...run } : undefined, resultMessageId,
    phase: canAnalyze && current.phase === "waiting" ? "ready" : "paused",
    note: !evidence.ok ? evidence.reason : run.exitCode === null ? "Exit status is unknown. Inspect the terminal before continuing."
      : current.phase === "waiting" ? "Command finished. Preparing result analysis…"
      : holding ? "Command finished. Its output stays out of this chat: choose Share with AI in the result, or Analyze result for a one-time explanation."
      : "Command result added to chat. Automatic analysis is paused.",
  });
}

/** Observer-only: deliberately no tools, action broker or edit-proposal parser. */
export async function analyzeCommandFollowup(sessionId: string, id: string, ownerId?: string, trigger: "automatic" | "manual" = "automatic") {
  const entry = latest.get(sessionId);
  const session = sessionFor(sessionId);
  if (!entry || entry.id !== id || !entry.result || !session || entry.phase === "analyzing" || entry.phase === "done") return;
  const analysisEntry: CommandFollowup = { ...entry, phase: "analyzing", analysisTrigger: trigger, analysisTaskStatus: session.task?.status };
  const blocked = commandFollowupBlockReason(analysisEntry);
  if (blocked) {
    pauseCommandFollowup(sessionId, blocked); return;
  }
  if (session.input.trim()) {
    pauseCommandFollowup(sessionId, "Your draft takes priority. Send your feedback, or clear it before analyzing the result."); return;
  }
  const request = beginAiRequest(sessionId);
  if (!request) { pauseCommandFollowup(sessionId, "This chat is already responding. Analyze the saved result when it finishes."); return; }
  requests.set(sessionId, request);
  update(id, {
    phase: "analyzing", ownerId: ownerId ?? entry.ownerId, analysisTrigger: trigger, analysisTaskStatus: analysisEntry.analysisTaskStatus,
    note: trigger === "manual" && session.task?.status === "paused"
      ? "Analyzing the saved result… Task stays paused. No commands will run."
      : "Reading the command result… Next commands still need Run.",
  });
  try {
    const prepared = prepareTaskFollowupReply({
      objective: entry.taskId ? session.task?.objective : undefined, workspacePath: entry.workspacePath,
      run: entry.result, messages: session.messages.filter((message) => !message.streaming && message.id !== entry.resultMessageId),
      budgetKb: getPrefs().aiContextBudgetKb || 32,
    });
    if (!prepared.ok) { update(id, { phase: "paused", note: prepared.reason }); return; }
    /* The conversation's own provider and model, as a normal send uses
       (conversationModel.ts): a pinned conversation never moves silently. A
       pinned provider that is gone is reported, never swapped. */
    const resolved = resolveConversationModel(session, loadConfig(), getActiveAgent()?.model);
    if (resolved.missingProvider) throw new Error(`This conversation uses a provider that is not available in this build (${resolved.missingProvider}). Choose another model for this conversation from the footer.`);
    const { provider, model, baseURL } = resolved;
    const apiKey = getKey(provider.id);
    if (!provider.keyless && !apiKey) throw new Error(`Set a ${provider.label} API key in Settings → Models first.`);
    updateExistingSession(sessionId, (current) => ({ ...current, messages: [...current.messages, {
      id: request.id, role: "assistant", content: "", timestamp: Date.now(), streaming: true,
      trace: { providerLabel: provider.label, modelLabel: model, mode: provider.kind === "cli" ? "subscription" : "api",
        workspacePath: entry.workspacePath, workspaceEditAccess: false, workspaceAutoApply: false,
        context: prepared.context, tools: [], historyMessagesOmitted: prepared.historyMessagesOmitted },
    }] }));
    await streamChat({ provider, model, apiKey, baseURL, workspacePath: entry.workspacePath },
      prepared.system, prepared.messages, (delta) => {
        if (!isCurrentAiRequest(request)) return;
        const blocked = commandFollowupBlockReason(analysisEntry);
        if (blocked) { pauseCommandFollowup(sessionId, blocked); return; }
        updateExistingSession(sessionId, (current) => ({ ...current, messages: current.messages.map((message) =>
          message.id === request.id ? { ...message, content: message.content + delta } : message) }));
      }, undefined, request.controller.signal);
    if (isCurrentAiRequest(request)) {
      const blocked = commandFollowupBlockReason(analysisEntry);
      if (blocked) pauseCommandFollowup(sessionId, blocked);
      else update(id, { phase: "done", result: undefined, command: "", note: "Result analyzed. Review the suggestion or send feedback; nothing else runs automatically." });
    }
  } catch (error) {
    if (isCurrentAiRequest(request)) {
      const note = error instanceof Error ? error.message : "Could not analyze the result. Try again when ready.";
      update(id, { phase: "paused", note });
      updateExistingSession(sessionId, (current) => ({ ...current, messages: current.messages.map((message) =>
        message.id === request.id ? { ...message, incomplete: true, notice: note } : message) }));
    }
  } finally {
    updateExistingSession(sessionId, (current) => ({ ...current, messages: current.messages.map((message) =>
      message.id === request.id ? { ...message, streaming: false, content: message.content || "No analysis was returned. The command result is saved above." } : message) }));
    finishAiRequest(request);
    if (requests.get(sessionId) === request) requests.delete(sessionId);
  }
}
