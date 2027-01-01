import { BRAND } from "../brand/brand";
import { useSyncExternalStore } from "react";

import { isWindowFocused } from "../windowFocus";

/**
 * Lets the AI panel read the active terminal's recent output. The active
 * TerminalView registers a reader; the panel calls it when sending a message.
 */
let reader: (() => string) | null = null;
export type TerminalRunFailureReason =
  | "no-terminal"
  | "terminal-unavailable"
  | "terminal-busy"
  | "input-present"
  | "prompt-unverified"
  | "invalid-command"
  | "write-failed";

/* Phase 09 audit: a command sent with Run, or staged from AI or a suggestion,
   is one line. An embedded newline or carriage return would submit it early
   (or submit a second command), and other control bytes can drive the line
   editor. Deliberate keystrokes such as Ctrl+C use typeInActiveTerminal. */
const COMMAND_CONTROL = /[\x00-\x1f\x7f\u2028\u2029]/;

export function isSingleLineCommand(command: string): boolean {
  return command.trim().length > 0 && !COMMAND_CONTROL.test(command);
}

/** Success means accepted for delivery to the PTY, not command completion. */
export type TerminalRunResult =
  | { ok: true; runId?: string }
  | { ok: false; reason: TerminalRunFailureReason; message?: string };

let runner: ((cmd: string) => TerminalRunResult) | null = null;
let activePtyId: number | null = null;

export function setActiveTerminalPtyId(id: number | null): void {
  if (activePtyId === id) return;
  activePtyId = id;
  emitTerminalState();
}

export function getActiveTerminalPtyId(): number | null {
  return activePtyId;
}

// Resolve from the active session at click time, not the last global preexec
// event (which may belong to a different terminal after changing tabs).
let activeCommandReader: (() => string) | null = null;
export function setActiveTerminalCommandReader(reader: (() => string) | null): void {
  activeCommandReader = reader;
}
export function readActiveTerminalCommand(): string {
  return activePtyId === null ? "" : activeCommandReader?.() ?? "";
}

export function setActiveTerminalReader(fn: (() => string) | null): void {
  reader = fn;
}

export function readActiveTerminal(maxChars = 8192): string {
  const text = reader ? reader() : "";
  if (text.length <= maxChars) return text;
  // Slice from the end but never start mid-line — find the first complete
  // line inside the truncated window so the LLM always receives whole lines.
  const truncated = text.slice(-maxChars);
  const firstNewline = truncated.indexOf("\n");
  return firstNewline >= 0 ? truncated.slice(firstNewline + 1) : truncated;
}

/** The active terminal verifies its live prompt and connection before writing.
 * A refusal must retain its reason; an unsafe prompt is not a missing terminal. */
export function setActiveTerminalRunner(fn: ((cmd: string) => TerminalRunResult) | null): void {
  runner = fn;
}

export function runInActiveTerminalResult(cmd: string): TerminalRunResult {
  if (!isSingleLineCommand(cmd)) {
    return { ok: false, reason: "invalid-command", message: "The command must be one line without control characters. Nothing was sent." };
  }
  if (!runner) return { ok: false, reason: "no-terminal" };
  try {
    return runner(cmd);
  } catch {
    // Never retry: a failing write may already have sent part of the input.
    return { ok: false, reason: "write-failed" };
  }
}

/** Compatibility for callers that only need to know whether input was accepted. */
export function runInActiveTerminal(cmd: string): boolean {
  return runInActiveTerminalResult(cmd).ok;
}

type TerminalRunInterrupter = (runId: string, expectedPtyId: number) => boolean;
let runInterrupter: TerminalRunInterrupter | null = null;

/** Registry-owned lookup, deliberately independent of the currently focused
 * terminal. A tab change must never redirect a task's interrupt keystroke. */
export function setTerminalRunInterrupter(interrupter: TerminalRunInterrupter | null): void {
  runInterrupter = interrupter;
}

/** Send Ctrl+C only if the registry still recognizes this exact running receipt.
 * A refusal never falls back to the active terminal or restarts a shell. */
export function interruptTerminalRun(runId: string, expectedPtyId: number): boolean {
  if (!runId || !Number.isInteger(expectedPtyId) || expectedPtyId < 0 || !runInterrupter) return false;
  try { return runInterrupter(runId, expectedPtyId); }
  catch { return false; }
}

/* A direct Run action must never silently join text already waiting at a shell
   prompt. The active xterm session supplies the exact editable prompt text. */
let draftReader: (() => string) | null = null;

export function setActiveTerminalDraftReader(fn: (() => string) | null): void {
  draftReader = fn;
}

export function getActiveTerminalDraft(): string {
  return draftReader?.() ?? "";
}

// Like the runner, but drops text at the prompt WITHOUT executing it, so the
// user can review/edit (used by AI command suggestions).
let typer: ((text: string) => void) | null = null;

export function setActiveTerminalTyper(fn: ((text: string) => void) | null): void {
  typer = fn;
}

export function typeInActiveTerminal(text: string): boolean {
  if (!typer) return false;
  typer(text);
  return true;
}

/** Place a proposed command at the prompt without pressing Enter. Refuses
 * anything that is not a single plain line, so staged text cannot run. */
export function stageCommandInActiveTerminal(command: string): boolean {
  if (!isSingleLineCommand(command)) return false;
  return typeInActiveTerminal(command);
}

// The active terminal registers an opener for its in-terminal find (scrollback
// search via xterm's SearchAddon); the titlebar search / ⌘F calls it.
let searchOpener: (() => void) | null = null;
let searchRunner: ((query: string) => void) | null = null;

export function setActiveTerminalSearchOpener(fn: (() => void) | null): void {
  searchOpener = fn;
}

export function setActiveTerminalSearcher(fn: ((query: string) => void) | null): void {
  searchRunner = fn;
}

export function openActiveTerminalSearch(): boolean {
  if (!searchOpener) return false;
  searchOpener();
  return true;
}

export function searchActiveTerminal(query: string): boolean {
  if (!searchRunner) return false;
  searchRunner(query);
  return true;
}

// --- Active terminal working directory + last exit code --------------------
// The active TerminalView parses the shell's OSC 7 (cwd) and OSC 133;D (exit
// code) — emitted by the injected shell-integration scripts — and reports them
// here, so a newly-opened terminal inherits the cwd and the UI can reflect the
// shell's state.

let activeCwd = "";
let lastExit: number | null = null;
/** `host` is the target label Glyph may reach files through. A remote shell
 * without one can't be reproduced safely, and `reason` says why. */
export type ActiveRemoteTerminal = { isRemote: boolean; host?: string; reason?: string };
let activeRemote: ActiveRemoteTerminal = { isRemote: false };
const stateSubscribers = new Set<() => void>();

function emitTerminalState(): void {
  for (const fn of stateSubscribers) fn();
}

export function setActiveTerminalCwd(cwd: string): void {
  if (cwd === activeCwd) return;
  activeCwd = cwd;
  emitTerminalState();
}

export function getActiveTerminalCwd(): string {
  return activeCwd;
}

export function setActiveRemoteTerminal(next: ActiveRemoteTerminal): void {
  const normalized: ActiveRemoteTerminal = next.isRemote
    ? { isRemote: true, ...(next.host ? { host: next.host } : next.reason ? { reason: next.reason } : {}) }
    : { isRemote: false };
  if (activeRemote.isRemote === normalized.isRemote && activeRemote.host === normalized.host && activeRemote.reason === normalized.reason) return;
  activeRemote = normalized;
  emitTerminalState();
}

export function getActiveRemoteTerminal(): ActiveRemoteTerminal {
  return activeRemote;
}

export function setActiveTerminalExit(code: number | null): void {
  if (code === lastExit) return;
  lastExit = code;
  emitTerminalState();
}

export function getActiveTerminalExit(): number | null {
  return lastExit;
}

export function subscribeTerminalState(fn: () => void): () => void {
  stateSubscribers.add(fn);
  return () => {
    stateSubscribers.delete(fn);
  };
}

export function useActiveTerminalCwd(): string {
  return useSyncExternalStore(subscribeTerminalState, getActiveTerminalCwd);
}

export function useActiveTerminalExit(): number | null {
  return useSyncExternalStore(subscribeTerminalState, getActiveTerminalExit);
}

/** The focused terminal pane: its stable key (the persisted history key, so it
 *  survives restarts with the layout) and the leaf id for this launch. Pane
 *  conversations use it to refuse output from any other pane. */
export type ActiveTerminalPane = { key: string; leafId: number };
let activePane: ActiveTerminalPane | null = null;

export function setActiveTerminalPane(next: ActiveTerminalPane | null): void {
  if (activePane?.key === next?.key && activePane?.leafId === next?.leafId) return;
  activePane = next;
  emitTerminalState();
}

export function getActiveTerminalPane(): ActiveTerminalPane | null {
  return activePane;
}

export function useActiveTerminalPane(): ActiveTerminalPane | null {
  return useSyncExternalStore(subscribeTerminalState, getActiveTerminalPane);
}

export function useActiveRemoteTerminal(): ActiveRemoteTerminal {
  return useSyncExternalStore(subscribeTerminalState, getActiveRemoteTerminal);
}

// --- Terminal typing activity ---------------------------------------------

let typing = false;
const typingSubscribers = new Set<() => void>();

function emitTyping(): void {
  for (const fn of typingSubscribers) fn();
}

export function setTerminalTyping(active: boolean): void {
  if (typing === active) return;
  typing = active;
  emitTyping();
}

export function getTerminalTyping(): boolean {
  return typing;
}

export function subscribeTerminalTyping(fn: () => void): () => void {
  typingSubscribers.add(fn);
  return () => typingSubscribers.delete(fn);
}

// --- Current foreground command (from shell preexec / OSC 133) -------------

let currentCommand = "";
let commandStartTime = 0;
let commandRunning = false;
const commandSubscribers = new Set<() => void>();

function emitCommandState(): void {
  for (const fn of commandSubscribers) fn();
}

export function setCurrentCommand(cmd: string): void {
  currentCommand = cmd;
  commandStartTime = Date.now();
  commandRunning = true;
  emitCommandState();
}

/** The newly active terminal's own command, or none. Only the active terminal
 *  reports its commands here, so without this a command running in the tab
 *  left behind kept every other terminal "busy", and one that finished while
 *  its tab was in the background stayed running. Nothing finished, so nothing
 *  is announced. */
export function syncCommandState(running: { command: string; startedAt: number } | null): void {
  currentCommand = running?.command ?? "";
  commandStartTime = running?.startedAt ?? 0;
  commandRunning = Boolean(running);
  emitCommandState();
}

// --- Focus terminal from anywhere -----------------------------------------

let focusTerminalFn: (() => void) | null = null;

export function setFocusTerminalFn(fn: (() => void) | null): void {
  focusTerminalFn = fn;
}

export function focusActiveTerminal(): void {
  focusTerminalFn?.();
}

// --- Prompt position tracking (for click-to-edit) -------------------------

let promptPos: { row: number; col: number } | null = null;
let promptReader: (() => { row: number; col: number } | null) | null = null;

export function setActiveTerminalPromptReader(reader: () => { row: number; col: number } | null): void {
  promptReader = reader;
}

export function setPromptPosition(pos: { row: number; col: number } | null): void {
  promptPos = pos;
  promptReader = null;
}

export function getPromptPosition(): { row: number; col: number } | null {
  return promptReader ? promptReader() : promptPos;
}

export function markCommandStart(): void {
  if (!commandRunning) {
    commandRunning = true;
    commandStartTime = Date.now();
    emitCommandState();
  }
}

export function clearCurrentCommand(): void {
  const durationMs = Date.now() - commandStartTime;
  const MIN_DURATION_MS = 30_000;

  if (
    commandRunning &&
    durationMs >= MIN_DURATION_MS &&
    !isWindowFocused() &&
    "Notification" in window
  ) {
    const durationSec = Math.round(durationMs / 1000);
    const body = currentCommand
      ? `"${currentCommand}" completed in ${durationSec}s`
      : `Command completed in ${durationSec}s`;

    if (Notification.permission === "granted") {
      void new Notification(`${BRAND.name} — Command finished`, { body });
    } else if (Notification.permission !== "denied") {
      Notification.requestPermission().then((perm) => {
        if (perm === "granted") {
          void new Notification(`${BRAND.name} — Command finished`, { body });
        }
      });
    }
  }

  currentCommand = "";
  commandRunning = false;
  emitCommandState();
}

export function getCurrentCommand(): string {
  return currentCommand;
}

export function getCommandStartTime(): number {
  return commandStartTime;
}

export function isCommandRunning(): boolean {
  return commandRunning;
}

export function subscribeCommandState(fn: () => void): () => void {
  commandSubscribers.add(fn);
  return () => commandSubscribers.delete(fn);
}

export function useCurrentCommand(): string {
  return useSyncExternalStore(subscribeCommandState, getCurrentCommand);
}

export function useCommandStartTime(): number {
  return useSyncExternalStore(subscribeCommandState, getCommandStartTime);
}

export function useCommandRunning(): boolean {
  return useSyncExternalStore(subscribeCommandState, isCommandRunning);
}

/* ── Per-command output ────────────────────────────────────────────────────
   The shell emits OSC 133 C at command start and D at command end, so the rows
   between them are exactly one command's output. Capturing that gives the AI a
   precise attachment instead of readActiveTerminal's blind 8KB scrollback tail,
   which mixes unrelated commands together and silently truncates mid-line. */

export type CommandRun = {
  command: string;
  output: string;
  exitCode: number | null;
  at: number;
};

/** A command completion with its originating PTY and directory. Unlike the
 * small active-terminal history, this is an event stream so Terminal Pilot can
 * wait for the exact command it launched even if the user looks at another
 * terminal while it runs. */
export type ObservedCommandRun = CommandRun & {
  terminalPtyId: number | null;
  cwd: string;
  /** Present only when the first preexec matched an accepted app command. */
  runId?: string;
  startedAt?: number;
};

const commandRunSubscribers = new Set<(run: ObservedCommandRun) => void>();

export function publishTerminalCommandRun(run: ObservedCommandRun): void {
  for (const subscriber of commandRunSubscribers) subscriber(run);
}

export function subscribeTerminalCommandRuns(
  subscriber: (run: ObservedCommandRun) => void,
): () => void {
  commandRunSubscribers.add(subscriber);
  return () => commandRunSubscribers.delete(subscriber);
}

/** Small ring: enough to pick from, bounded so long sessions cannot grow it. */
const MAX_RUNS = 10;
let recentRuns: CommandRun[] = [];

export function recordCommandRun(run: CommandRun): void {
  if (!run.command.trim() && !run.output.trim()) return;
  recentRuns = [run, ...recentRuns].slice(0, MAX_RUNS);
}

/** Most recent first. */
export function getRecentCommandRuns(): CommandRun[] {
  return [...recentRuns];
}

export function clearRecentCommandRuns(): void {
  recentRuns = [];
}

/* ── Pending run attachment ────────────────────────────────────────────────
   The failure strip attaches a failed command's output to the composer. The
   run is parked here; every composer that opens attaches it (deduped by
   `at`), and the strip clears the slot shortly after opening. */

let pendingRunAttachment: CommandRun | null = null;

export function setPendingRunAttachment(run: CommandRun | null): void {
  pendingRunAttachment = run;
}

export function getPendingRunAttachment(): CommandRun | null {
  return pendingRunAttachment;
}
