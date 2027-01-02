import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { prepareTerminalFont } from "../styles/fonts";
import { getPrefs, subscribePrefs } from "../settings/preferences";
import { SessionCommandHistory, type HistoryRow } from "../shellHistory";
import { terminalOptionsFor } from "./terminalOptions";
import {
  setActiveTerminalReader,
  setActiveTerminalRunner,
  setTerminalRunInterrupter,
  setActiveTerminalTyper,
  setActiveTerminalSearchOpener,
  setActiveTerminalSearcher,
  setActiveTerminalCwd,
  setActiveTerminalExit,
  setTerminalTyping,
  setCurrentCommand,
  syncCommandState,
  setActiveTerminalCommandReader,
  clearCurrentCommand,
  recordCommandRun,
  publishTerminalCommandRun,
  getCurrentCommand,
  getCommandStartTime,
  markCommandStart,
  setActiveTerminalPromptReader,
  setPromptPosition,
  setFocusTerminalFn,
  setActiveTerminalPtyId,
  setActiveTerminalPane,
  setActiveTerminalDraftReader,
  setActiveRemoteTerminal,
  type CommandRun,
} from "../ai/terminalContext";
import { recordFailure, clearFailure, collapseFailure } from "./failureStore";
import { clearGitActivity, recordGitActivity } from "./gitActivityStore";
import { clearPorts, extractLocalDevUrls, recordPorts } from "./portStore";
import { clearSensitiveOutput, recordSensitiveOutput } from "./sensitiveOutputStore";
import { clearTask, completeTask, startTask } from "./taskStore";
import { clearEnvironmentWarning, recordEnvironmentWarning } from "./environmentWarnings";
import { recordTimelineEvent } from "../timeline/store";
import { EXACT_TIMELINE_COMMAND_FORMAT, safeTimelineCommand } from "../timeline/commandMetadata";
import { dismissWorkflowSuggestion, refreshWorkflowSuggestion } from "../workflows/suggestions";
import { getWorkspaceRoot, syncWorkspaceRootToCwd } from "../workspace/store";
import { interceptTerminalInput } from "../ai/terminalInput";
import { sanitizeClipboardPaste } from "./pasteSanitizer";
import { parseBridgeOsc, dispatchBridge } from "../bridge";
import { createShellKey, readLeadingKey, readTrailingKey, type ShellReport } from "./shellKey";
import type { Terminal as XTermType } from "@xterm/xterm";
import type { SearchAddon as SearchAddonType } from "@xterm/addon-search";
import type { FitAddon as FitAddonType } from "@xterm/addon-fit";
import { readEditablePrompt, type PromptReadiness } from "./promptDraft";
import { TerminalPromptTracker } from "./promptTracker";
import { ShellCommandMarkers } from "./shellCommandMarkers";
import { TerminalRunReceipts, type TerminalRunTarget } from "./runReceipts";
import { parseRemoteShell, parseRemoteShellTarget } from "./remoteShell";
import { CommandOutputScopeTracker } from "./commandOutputCapture";
import { KUBECONFIG_OSC, KubeconfigOutputFilter, TerminalKubeconfigCapture, type TerminalKubeconfigSnapshot } from "./kubeconfigCapture";
import { CONTEXT_OSC, TerminalContextCapture, type TerminalContextSnapshot } from "./contextCapture";
import { STARTING_TERMINAL, TerminalSessionConnection, boundedTerminalRequest, type NativeTerminalStatus, type TerminalSessionStatus } from "./sessionLifecycle";
import type { NativeTerminalOutput } from "./outputFlow";
import { installTerminalWakeChecks, mayRestoreTerminalFocus } from "./sessionWake";
import { buildPtySpawnArgs, resolveTerminalLaunchCwd } from "./launchOptions";
import { installScrollbackClearPolicy } from "./scrollbackClear";
import { createScrollbackKey } from "./scrollbackIdentity";
import { createTerminalHistory, type TerminalScrollbackPersistence } from "./scrollbackPersistence";
import { TerminalScrollNavigation } from "./scrollNavigation";
import {
  dismissTerminalWelcome, disposeTerminalWelcome, getTerminalWelcome, initializeTerminalWelcome,
  noteTerminalWelcomeCommand, observeTerminalWelcomeCwd, observeTerminalWelcomePrompt, scrollTerminalWelcome,
} from "./terminalWelcomeState";
import {
  clearTerminalStatusActivity, completeTerminalStatusCommand, disposeTerminalStatus, getTerminalStatus, initializeTerminalStatus,
  observeTerminalStatusPrompt, observeTerminalStatusScope, startTerminalStatusCommand,
} from "./statusBarState";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

/** What Ask Glyph and the explorer may know about a session's remote shell. */
function activeRemoteOf(session: { isRemoteShell: boolean; remoteTarget: string | null; remoteReason: string | null }) {
  return { isRemote: session.isRemoteShell, ...(session.remoteTarget ? { host: session.remoteTarget } : {}), ...(session.remoteReason ? { reason: session.remoteReason } : {}) };
}

export type TerminalHandle = {
  write: (data: string) => void;
  /** Clipboard paste: sanitised, then bracketed when the shell asks for it. */
  paste: (text: string) => void;
  typeText: (text: string) => void;
  focus: () => void;
  getBuffer: (maxLines?: number) => string;
  getSelection: () => string | null;
  getLastCommandRun: () => CommandRun | null;
  getRecentHistory: () => HistoryRow[];
  getNavigation: () => TerminalScrollNavigation;
  clear: () => void;
  canClearScreen: () => boolean;
  eraseScrollback: () => Promise<void>;
  hasRestoredHistory: () => boolean;
  selectAll: () => void;
  hasSelection: () => boolean;
  clearSelection: () => void;
  search: (query: string) => void;
  searchNext: (query: string) => void;
  searchPrevious: (query: string) => void;
  clearSearch: () => void;
  openSearch: () => void;
  resize: () => void;
  getTerm: () => XTermType | null;
  getPtyId: () => number | null;
  getPromptReadiness: () => PromptReadiness;
  getStagingScope: () => { token: string; ptyId: number; cwd: string; isRemote: boolean; host: string | null } | null;
  /** This shell has proved a report with its key (shellKey.ts). A shell
   *  without Glyph's integration never does: its reports are believed, not
   *  proved, and anything it displays could have made them. */
  isShellKeyed: () => boolean;
  getScreenElement: () => HTMLElement | null;
};

export type TerminalCallbacks = {
  onCwd?: (cwd: string) => void;
  onCommandComplete?: (run: { command: string; cwd: string; exitCode: number | null; at: number }) => void;
  onExit?: (code: number | null) => void;
  onFocus?: () => void;
  onData?: () => void;
  onKey?: (e: KeyboardEvent) => boolean | undefined;
  onSplit?: (dir: "row" | "col") => void;
  onFocusDirection?: (dir: "left" | "right" | "up" | "down") => void;
  onHistoryOpen?: () => void;
  onSearchOpen?: (query?: string) => void;
  onNavigationOpen?: () => void;
};

export type TerminalOutputListener = (data: string) => void;
type TerminalLogsOpener = () => void;

// ─────────────────────────────────────────────────────────────────────────────
// Session state (module-level, survives React lifecycle)
// ─────────────────────────────────────────────────────────────────────────────

type Session = {
  /** Stable pane identity: the persisted history key. */
  paneKey?: string;
  leafId: number;
  /** Distinguishes repeated routines across fresh PTYs without persisting any
   * terminal process identifiers. */
  workflowSessionId: string;
  term: XTermType;
  fitAddon: FitAddonType;
  searchAddon: SearchAddonType;
  ptyId: number | null;
  ptyOpening: boolean;
  connection: TerminalSessionConnection | null;
  decoder: TextDecoder;
  disposed: boolean;
  container: HTMLDivElement | null;
  visible: boolean;
  focused: boolean;
  active: boolean;
  cwd: string;
  commandOutputScope: CommandOutputScopeTracker;
  kubeconfigCapture: TerminalKubeconfigCapture;
  contextCapture: TerminalContextCapture;
  kubeconfigOutputFilter: KubeconfigOutputFilter;
  /** This shell's key, and whether it has sent a keyed report (shellKey.ts). */
  shellKey: string;
  shellKeyed: boolean;
  initialCwd: string | undefined;
  callbacks: TerminalCallbacks;
  unlisteners: UnlistenFn[];
  resizeTimer: number;
  typingTimer: number;
  lastCols: number;
  lastRows: number;
  lastWidth: number;
  lastHeight: number;
  /** Set by the first fit that measured a usable grid. A new shell waits for it. */
  gridMeasured: boolean;
  waitingForInitialFont: boolean;
  pendingFont: { fontFamily: string; fontSize: number } | null;
  gridWaiters: Set<() => void>;
  pendingPtyCols: number;
  pendingPtyRows: number;
  ptyResizeInFlight: boolean;
  resizeObserver: ResizeObserver | null;
  prefsUnsub: (() => void) | null;
  screenEl: HTMLElement | null;
  historyOpen: boolean;
  menuOpen: boolean;
  isRemoteShell: boolean;
  remoteTarget: string | null;
  /** Why a remote shell has no usable target (remoteShell.ts). */
  remoteReason: string | null;
  lastCompletedRun: CommandRun | null;
  recentHistory: SessionCommandHistory;
  /** Start of the editable prompt for this PTY (not globally shared). */
  promptTracker: TerminalPromptTracker;
  shellCommandMarkers: ShellCommandMarkers;
  runReceipts: TerminalRunReceipts;
  /** Absolute buffer row where the running command's output began (OSC 133 C). */
  cmdStartRow: number | null;
  /** Command lifecycle is retained per PTY so hidden terminal tabs can still
   * report their own completion state without corrupting the active terminal. */
  currentCommand: string;
  commandStartedAt: number;
  /** Small rolling output sample for live local-server detection. */
  liveOutputTail: string;
  history: TerminalScrollbackPersistence | null;
  navigation: TerminalScrollNavigation;
};

/** Keep the native PTY at the same grid size as xterm.
 *
 * xterm reflows its buffer synchronously, while a Tauri command crosses an
 * asynchronous boundary. Serialising those commands prevents an older resize
 * response from landing after a newer one. If the grid changes while one
 * request is in flight, only the latest dimensions are sent next. */
function flushPtyResize(session: Session): void {
  if (
    session.disposed ||
    session.ptyResizeInFlight ||
    session.ptyId == null ||
    session.pendingPtyCols < 1 ||
    session.pendingPtyRows < 1
  ) {
    return;
  }

  const cols = session.pendingPtyCols;
  const rows = session.pendingPtyRows;
  session.pendingPtyCols = -1;
  session.pendingPtyRows = -1;
  session.ptyResizeInFlight = true;

  void boundedTerminalRequest(invoke("pty_resize", { id: session.ptyId, cols, rows }))
    .catch((error) => console.warn("[husk] PTY resize failed:", error))
    .finally(() => {
      session.ptyResizeInFlight = false;
      flushPtyResize(session);
    });
}

function queuePtyResize(session: Session, cols: number, rows: number): void {
  session.pendingPtyCols = cols;
  session.pendingPtyRows = rows;
  flushPtyResize(session);
}

function invalidateTerminalConfig(session: Session): void {
  session.kubeconfigCapture.invalidate();
  session.contextCapture.invalidate();
}

function writeSessionInput(session: Session, data: string, preserveRunReceipt = false): boolean {
  session.promptTracker.noteInput();
  if (data.includes("\x0c")) dismissTerminalWelcome(session.leafId);
  if (/[\r\n\x03\x04]/.test(data)) noteTerminalWelcomeCommand(session.leafId);
  if (/[\r\n\x03\x04]/.test(data)) observeTerminalStatusPrompt(session.leafId, false);
  if (session.ptyId == null) return false;
  // Manual input can edit/cancel queued input or steer an interactive command.
  // Neither case may authorize automatic continuation from an app receipt.
  if (!preserveRunReceipt) session.runReceipts.clear();
  // Invalidate before crossing IPC, not only once the next command OSC arrives.
  // This closes a selection race with app-run commands, pasted newlines or exit.
  if (/[\r\n\x03\x04]/.test(data)) invalidateTerminalConfig(session);
  return session.connection?.write(data) ?? false;
}

/** How long a new shell waits for its pane to be measured. A shown pane is
 * measured within a frame or two. A pane in a background tab is measured only
 * once it is shown, so its shell starts at the default grid after this wait,
 * as every shell did before. */
const SHELL_MEASURE_WAIT_MS = 1_500;

function markGridMeasured(session: Session): void {
  if (session.gridMeasured) return;
  session.gridMeasured = true;
  for (const resolve of [...session.gridWaiters]) resolve();
}

/** Resolves once the pane has a measured grid, after the wait above, or when
 * the terminal is closed. */
function waitForMeasuredGrid(session: Session): Promise<void> {
  if (session.gridMeasured || session.disposed) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      session.gridWaiters.delete(done);
      resolve();
    };
    const timer = window.setTimeout(done, SHELL_MEASURE_WAIT_MS);
    session.gridWaiters.add(done);
  });
}

/** Fit one attached xterm and preserve whether the user was following the
 * bottom. All fit entry points go through here so the visual grid and PTY do
 * not spend hundreds of milliseconds at different sizes. */
function fitAttachedSession(session: Session): void {
  const container = session.container;
  if (session.disposed || session.waitingForInitialFont || !session.visible || document.visibilityState === "hidden"
    || !container?.isConnected || !container.clientWidth || !container.clientHeight) return;

  try {
    // Parked sessions keep their old grid. Apply a ready font when this host
    // can measure it, immediately before FitAddon reads xterm's cell cache.
    if (session.pendingFont) {
      session.term.options = session.pendingFont;
      session.pendingFont = null;
    }
    const dimensions = session.fitAddon.proposeDimensions();
    // During hide/wake and layout transitions FitAddon clamps even a 1px host
    // to a 2-column, 1-row grid. Reflowing history into that grid can overflow
    // the scrollback limit and permanently discard it. Keep the last usable
    // grid until a visible host can fit a meaningful terminal again. Do not
    // cache rejected measurements: the next visible fit must retry them.
    if (!dimensions || !Number.isSafeInteger(dimensions.cols) || !Number.isSafeInteger(dimensions.rows)
      || dimensions.cols < 20 || dimensions.rows < 3) return;

    session.lastWidth = container.clientWidth;
    session.lastHeight = container.clientHeight;

    if (dimensions.cols === session.term.cols && dimensions.rows === session.term.rows) {
      markGridMeasured(session);
      return;
    }

    const buffer = session.term.buffer.active;
    const wasFollowingBottom = buffer.viewportY >= buffer.baseY;
    // Apply the validated snapshot, rather than having fit() measure again.
    session.promptTracker.resize(dimensions.cols, () => session.term.resize(dimensions.cols, dimensions.rows));
    // A larger pane can temporarily fit all retained output, making a paused
    // reading position numerically equal the bottom. The navigation resize
    // listener publishes synchronously: consult that fresh semantic state,
    // not the throttled pre-resize snapshot, before restoring live following.
    if (wasFollowingBottom && (buffer.type !== "normal" || session.navigation.getSnapshot().atBottom)) {
      session.term.scrollToBottom();
    }
    markGridMeasured(session);
  } catch {}
}

const sessions = new Map<number, Session>();
const creatingSessions = new Map<number, Promise<Session>>();

/** Status UI consumes only terminal observations, never active-tab globals. */
function observeStatusScope(session: Session, cwd?: string, boundary = false): void {
  const previous = getTerminalStatus(session.leafId)?.scopeKey;
  observeTerminalStatusScope(session.leafId, {
    observedHost: session.commandOutputScope.target(session.isRemoteShell),
    isRemote: session.isRemoteShell,
    remoteTarget: session.remoteTarget,
    cwd,
    boundary,
  });
  if (previous !== getTerminalStatus(session.leafId)?.scopeKey) invalidateTerminalConfig(session);
}

function runTarget(session: Session): TerminalRunTarget | null {
  if (session.ptyId === null) return null;
  return {
    ptyId: session.ptyId, sessionId: session.workflowSessionId,
    generation: session.commandOutputScope.getGeneration(), cwd: session.cwd,
    isRemote: session.isRemoteShell, remoteTarget: session.remoteTarget,
    observedHost: session.commandOutputScope.target(session.isRemoteShell),
  };
}

/** Submit a reviewed command with a receipt before IPC can emit its output.
 * Unlike the interactive runner, callers await native write rejection. A write
 * acknowledgement is not an observed shell start or successful command result. */
export async function submitTrackedTerminalCommand(
  leafId: number,
  expected: { ptyId: number; cwd: string; isRemote: boolean; host: string | null; scopeToken: string },
  command: string,
  onQueued: (runId: string) => void,
): Promise<string> {
  const session = sessions.get(leafId);
  const handle = getSessionHandle(leafId);
  const scope = handle?.getStagingScope();
  if (!session || !handle || !scope || scope.token !== expected.scopeToken || scope.ptyId !== expected.ptyId
    || scope.cwd !== expected.cwd || scope.isRemote !== expected.isRemote || scope.host !== expected.host) {
    throw new Error("The terminal, directory, or connection changed. Refresh the target and review again.");
  }
  const prompt = handle.getPromptReadiness();
  if (!prompt.ready) throw new Error(prompt.reason);
  const target = runTarget(session);
  if (!target || !command.trim() || /[\x00-\x1f\x7f]/.test(command)) throw new Error("The reviewed command cannot be submitted safely.");
  const runId = session.runReceipts.queue(command, target);
  try {
    onQueued(runId);
    session.promptTracker.noteInput();
    session.promptTracker.clear();
    invalidateTerminalConfig(session);
    noteTerminalWelcomeCommand(leafId);
    observeTerminalStatusPrompt(leafId, false);
    await invoke("pty_write", { id: expected.ptyId, data: command + "\r" });
    return runId;
  } catch (error) {
    session.runReceipts.discard(runId);
    throw error;
  }
}

function interruptSessionRun(runId: string, expectedPtyId: number): boolean {
  for (const session of sessions.values()) {
    if (session.ptyId !== expectedPtyId || session.disposed || session.ptyOpening
      || session.connection?.status.state !== "ready" || !session.currentCommand
      || !session.commandStartedAt || session.cmdStartRow === null) continue;
    const target = runTarget(session);
    if (target && session.runReceipts.interrupt(runId, target, data => writeSessionInput(session, data, true))) return true;
  }
  return false;
}
let activeLeafId: number | null = null;
const statusListeners = new Map<number, Set<() => void>>();
let stopWakeChecks: (() => void) | null = null;

export function getSessionStatus(leafId: number): TerminalSessionStatus {
  return sessions.get(leafId)?.connection?.status ?? STARTING_TERMINAL;
}

export function subscribeSessionStatus(leafId: number, callback: () => void): () => void {
  let listeners = statusListeners.get(leafId);
  if (!listeners) { listeners = new Set(); statusListeners.set(leafId, listeners); }
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
    if (!listeners.size) statusListeners.delete(leafId);
  };
}

export async function checkSessionHealth(leafId: number): Promise<void> {
  const session = sessions.get(leafId);
  if (!session || session.disposed) return;
  await session.connection?.check();
  if (session.disposed || !session.container || !session.visible) return;
  fitAttachedSession(session);
  session.term.refresh(0, session.term.rows - 1);
  if (session.active && mayRestoreTerminalFocus(document, session.term.element)) session.term.focus();
}

export async function restartSession(leafId: number): Promise<void> {
  const session = sessions.get(leafId);
  if (!session || session.disposed || !session.connection) return;
  dismissTerminalWelcome(leafId);
  // Only called after an explicit UI confirmation. Keep the xterm buffer, but
  // discard prompt/command identity from the previous process.
  await session.connection.restart(() => {
    invalidateTerminalConfig(session);
    session.promptTracker.clear();
    session.runReceipts.clear();
    session.shellCommandMarkers.reset();
    session.cmdStartRow = null;
    session.currentCommand = "";
    session.lastCompletedRun = null;
    session.recentHistory.clear();
    session.navigation.reset();
    session.workflowSessionId = `term_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
    initializeTerminalStatus(leafId, session.workflowSessionId);
    session.commandStartedAt = 0;
    if (session.isRemoteShell) session.cwd = session.initialCwd ?? "";
    session.isRemoteShell = false;
    session.remoteTarget = null;
    session.remoteReason = null;
    session.commandOutputScope = new CommandOutputScopeTracker();
    session.liveOutputTail = "";
    session.decoder = new TextDecoder();
    session.kubeconfigOutputFilter = new KubeconfigOutputFilter();
    clearFailure(leafId);
    clearGitActivity(leafId);
    clearPorts(leafId);
    clearSensitiveOutput(leafId);
    clearTask(leafId);
    clearEnvironmentWarning(leafId);
    dismissWorkflowSuggestion(leafId);
    if (session.active) { clearCurrentCommand(); setActiveRemoteTerminal({ isRemote: false }); }
    // Restore terminal modes without reset()/clear(), which erase scrollback.
    // This changes xterm only and is never emitted into the PTY as keystrokes.
    session.term.write("\x1b[?1049l\x1b[?25h\x1b[?1l\x1b>\x1b[?2004l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[0m\r\n[Starting a new shell — previous scrollback retained]\r\n");
  });
}

function startWakeChecks(): void {
  if (stopWakeChecks) return;
  stopWakeChecks = installTerminalWakeChecks(() => {
    for (const session of sessions.values()) {
      if (session.visible && !session.disposed) void checkSessionHealth(session.leafId);
    }
  });
}

/** Read-only identity for actions that must bind to a verified terminal target. */
export function getActiveTerminalLeafId(): number | null {
  return activeLeafId;
}

/** Explicit, read-only capture of the selected local terminal. Nothing here
 * runs a command, changes the shell, reads credentials, or follows tab changes. */
export function getActiveTerminalKubeconfigSnapshot(): TerminalKubeconfigSnapshot {
  const session = activeLeafId === null ? undefined : sessions.get(activeLeafId);
  if (!session || session.disposed || session.ptyOpening) return { available: false, reason: "Select an open local terminal first." };
  return session.kubeconfigCapture.snapshot({
    leafId: session.leafId,
    ptyId: session.ptyId,
    cwd: session.cwd,
    generation: session.commandOutputScope.getGeneration(),
    remoteHost: session.commandOutputScope.target(session.isRemoteShell),
    active: session.active,
    ready: getSessionHandle(session.leafId)?.getPromptReadiness() ?? { ready: false, reason: "Return to an empty shell prompt first." },
  });
}

/** Observed work for quit protection: a command is running only between an
 * observed start (OSC 133 C / preexec) and its completion. Idle shells, closed
 * and disposed sessions, and starting PTYs report nothing. Labels go through
 * safeTimelineCommand, so secrets in arguments are never shown. */
export type TerminalWork = Readonly<{
  leafId: number; label: string; executable: string; startedAt: number;
  /** The shell itself is on a remote host (SSH/Mosh entered in this terminal). */
  remote: boolean; host: string | null;
}>;
export function listTerminalWork(): TerminalWork[] {
  const work: TerminalWork[] = [];
  for (const session of sessions.values()) {
    if (session.disposed || session.ptyOpening || !session.commandStartedAt) continue;
    if (session.connection?.status.state !== "ready") continue;
    const raw = session.currentCommand.trim();
    const safe = raw ? safeTimelineCommand(raw) : null;
    const executable = safe?.command ? (safe.command.split(/\s+/).find((token) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(token) && token !== "sudo" && token !== "env") ?? "") : "";
    const remote = session.isRemoteShell;
    work.push(Object.freeze({
      leafId: session.leafId, label: safe?.display || "A running command", executable: executable.split("/").pop() ?? "",
      startedAt: session.commandStartedAt, remote,
      host: remote ? session.commandOutputScope.target(true) ?? session.remoteTarget : null,
    }));
  }
  return work;
}

/** Local terminals whose last reported folder (OSC 7, else the folder it was
 * opened in) is `folder` or inside it, closed-but-retained shells included.
 * Shells on a remote host are skipped: their folder is on another machine.
 * The match is by the path the shell reports, so a folder reached through a
 * symlink may not match; callers use this to warn, never to decide safety. */
export function localTerminalsIn(folder: string): { leafId: number; running: boolean }[] {
  const root = folder.replace(/[\\/]+$/, "");
  if (!root) return [];
  const found: { leafId: number; running: boolean }[] = [];
  for (const session of sessions.values()) {
    // The same remote evidence the status bar uses: the UI flag alone resets
    // after a remote command while the shell is still on the other host.
    if (session.disposed || session.isRemoteShell || session.commandOutputScope.target(session.isRemoteShell) !== null) continue;
    const cwd = (session.cwd || session.initialCwd || "").replace(/[\\/]+$/, "");
    if (cwd === root || cwd.startsWith(`${root}/`) || cwd.startsWith(`${root}\\`)) found.push({ leafId: session.leafId, running: Boolean(session.commandStartedAt) });
  }
  return found;
}

/** Read-only metadata for this exact local terminal. A typed draft does not
 * change its exported environment; unlike command staging, this needs no empty
 * prompt. Enter/preexec, scope changes and PTY restarts invalidate the capture. */
export function getTerminalContextSnapshot(leafId: number | null): TerminalContextSnapshot {
  const session = leafId === null ? undefined : sessions.get(leafId);
  if (!session || session.disposed || session.ptyOpening || session.connection?.status.state !== "ready") {
    return { available: false, reason: "Terminal context is unavailable." };
  }
  const status = getTerminalStatus(session.leafId);
  const ready = status?.atPrompt === true && !status.command && status.startedAt === null;
  return session.contextCapture.snapshot({
    leafId: session.leafId, ptyId: session.ptyId, cwd: session.cwd,
    generation: session.commandOutputScope.getGeneration(),
    remoteHost: session.commandOutputScope.target(session.isRemoteShell),
    active: session.active,
    ready: ready ? { ready: true } : { ready: false, reason: "Waiting for a local shell prompt." },
  });
}
/* Output listeners deliberately live beside sessions rather than in React.
   A terminal's PTY survives tab switches, and a Logs drawer must be able to
   subscribe to the same stream without affecting xterm's rendering or input. */
const outputListeners = new Map<number, Set<TerminalOutputListener>>();
const logsOpeners = new Map<number, TerminalLogsOpener>();

/** Return only the editable shell input after the prompt. `Ctrl+L` can make a
 * draft disappear visually while leaving it in readline, so the AI run path
 * must inspect xterm's real prompt buffer before writing anything. */
function readPromptDraft(session: Pick<Session, "term" | "promptTracker">): string {
  return readEditablePrompt(session.term.buffer.active, session.promptTracker.position());
}

/** Let app-wide commands open the drawer belonging to the focused terminal. */
export function registerTerminalLogsOpener(leafId: number, opener: TerminalLogsOpener): () => void {
  logsOpeners.set(leafId, opener);
  return () => {
    if (logsOpeners.get(leafId) === opener) logsOpeners.delete(leafId);
  };
}

export function openActiveTerminalLogs(): boolean {
  if (activeLeafId == null) return false;
  return openTerminalLogs(activeLeafId);
}

export function openTerminalLogs(leafId: number): boolean {
  const opener = logsOpeners.get(leafId);
  if (!opener) return false;
  opener();
  return true;
}

/**
 * Recall from a menu (a pane header, a tab's menu): the path Ctrl+R takes,
 * with no key of its own. The session is marked and its view asked to open
 * the picker. As with the key, only the active session has a view listening,
 * so for any other nothing happens and false comes back, which lets a menu
 * leave the entry out rather than offer a dead one.
 */
export function openTerminalHistory(leafId: number): boolean {
  const session = sessions.get(leafId);
  if (!session || session.disposed || !session.active) return false;
  session.historyOpen = true;
  session.callbacks.onHistoryOpen?.();
  return true;
}

export function subscribeTerminalOutput(leafId: number, listener: TerminalOutputListener): () => void {
  let listeners = outputListeners.get(leafId);
  if (!listeners) {
    listeners = new Set();
    outputListeners.set(leafId, listeners);
  }
  listeners.add(listener);
  return () => {
    const current = outputListeners.get(leafId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) outputListeners.delete(leafId);
  };
}

function emitTerminalOutput(leafId: number, data: string): void {
  const listeners = outputListeners.get(leafId);
  if (!listeners) return;
  for (const listener of listeners) {
    try {
      listener(data);
    } catch (error) {
      console.error("[husk] Terminal output listener failed:", error);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Parse OSC 7 cwd
// ─────────────────────────────────────────────────────────────────────────────

function parseOsc7Cwd(data: string): string | null {
  if (!data.startsWith("file://")) return null;
  const afterScheme = data.slice("file://".length);
  const slash = afterScheme.indexOf("/");
  if (slash < 0) return null;
  const encodedPath = afterScheme.slice(slash);
  try {
    return decodeURIComponent(encodedPath);
  } catch {
    return encodedPath;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Create terminal options from preferences
// ─────────────────────────────────────────────────────────────────────────────

function buildTermOptions() {
  return terminalOptionsFor(getPrefs());
}

// ─────────────────────────────────────────────────────────────────────────────
// Create a new session (terminal + PTY)
// ─────────────────────────────────────────────────────────────────────────────

export function createSession(
  leafId: number,
  initialCwd?: string,
  historyOptions?: { key?: string; restored?: boolean },
): Promise<Session> {
  const pending = creatingSessions.get(leafId);
  if (pending) return pending;
  const existing = sessions.get(leafId);
  if (existing) return Promise.resolve(existing);
  const creation = initializeSession(leafId, initialCwd, historyOptions);
  creatingSessions.set(leafId, creation);
  const finished = () => { if (creatingSessions.get(leafId) === creation) creatingSessions.delete(leafId); };
  void creation.then(finished, finished);
  return creation;
}

async function initializeSession(leafId: number, initialCwd?: string, historyOptions?: { key?: string; restored?: boolean }): Promise<Session> {
  let applied = buildTermOptions();
  const initialFont = prepareTerminalFont(getPrefs().fontFamily, applied.fontSize, applied.fontFamily);
  const term = new Terminal(initialFont ? { ...applied, fontFamily: initialFont.fallback } : applied);
  const fitAddon = new FitAddon();
  const searchAddon = new SearchAddon();
  term.loadAddon(fitAddon);
  term.loadAddon(searchAddon);

  const session: Session = {
    leafId,
    workflowSessionId: `term_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`,
    term,
    fitAddon,
    searchAddon,
    ptyId: null,
    ptyOpening: false,
    connection: null,
    decoder: new TextDecoder(),
    disposed: false,
    container: null,
    visible: false,
    focused: false,
    active: false,
    cwd: "",
    commandOutputScope: new CommandOutputScopeTracker(),
    kubeconfigCapture: new TerminalKubeconfigCapture(),
    contextCapture: new TerminalContextCapture(),
    kubeconfigOutputFilter: new KubeconfigOutputFilter(),
    shellKey: "",
    shellKeyed: false,
    initialCwd: resolveTerminalLaunchCwd(initialCwd),
    callbacks: {},
    unlisteners: [],
    resizeTimer: 0,
    typingTimer: 0,
    lastCols: -1,
    lastRows: -1,
    lastWidth: -1,
    lastHeight: -1,
    gridMeasured: false,
    waitingForInitialFont: initialFont !== null,
    pendingFont: null,
    gridWaiters: new Set(),
    pendingPtyCols: -1,
    pendingPtyRows: -1,
    ptyResizeInFlight: false,
    resizeObserver: null,
    prefsUnsub: null,
    screenEl: null,
    historyOpen: false,
    menuOpen: false,
    isRemoteShell: false,
    remoteTarget: null,
    remoteReason: null,
    lastCompletedRun: null,
    recentHistory: new SessionCommandHistory(),
    promptTracker: new TerminalPromptTracker(term),
    shellCommandMarkers: new ShellCommandMarkers(),
    runReceipts: new TerminalRunReceipts(),
    cmdStartRow: null,
    currentCommand: "",
    commandStartedAt: 0,
    liveOutputTail: "",
    history: null,
    navigation: new TerminalScrollNavigation(term),
  };
  session.navigation.setActive(false);
  sessions.set(leafId, session);
  const clearPolicy = installScrollbackClearPolicy(term);
  session.unlisteners.push(() => clearPolicy.dispose());
  session.paneKey = historyOptions?.key ?? createScrollbackKey();
  session.history = createTerminalHistory(term, session.paneKey);
  // Restore inert rendered text before installing OSC/bridge handlers and
  // before starting a PTY. Shell startup clears now preserve these rows too.
  await session.history.initialize(historyOptions?.restored === true);
  if (session.disposed) return session;
  initializeTerminalWelcome(leafId);
  initializeTerminalStatus(leafId, session.workflowSessionId);
  setTerminalRunInterrupter(interruptSessionRun);
  startWakeChecks();
  const welcomeBufferListener = term.buffer.onBufferChange((buffer) => {
    if (buffer.type !== "normal") dismissTerminalWelcome(leafId);
    if (buffer.type !== "normal") observeTerminalStatusPrompt(leafId, false);
  });
  session.unlisteners.push(() => welcomeBufferListener.dispose());
  let welcomePageEnd: number | null = null;
  const scrollWelcomeWithOutput = () => {
    const buffer = term.buffer.active;
    const welcome = getTerminalWelcome(leafId);
    if (buffer.type !== "normal" || !welcome?.visible) return;
    // Before scrolling, resize can change the first page's capacity. Once it
    // begins, pin the boundary so enlarging xterm by the space freed above it
    // cannot pull the greeting back down. Absolute cursor rows survive refits.
    if (welcomePageEnd === null || (!welcome.scrollRows && buffer.baseY === 0)) {
      welcomePageEnd = term.rows - 1;
    }
    scrollTerminalWelcome(leafId, buffer.baseY + buffer.cursorY - welcomePageEnd);
  };
  const welcomeOutputListener = term.onWriteParsed(scrollWelcomeWithOutput);
  // Observe real clear/reset sequences without consuming them or changing
  // xterm's normal behavior. Shell startup clears must not retire a welcome
  // that has not reached its first verified prompt yet.
  const welcomeClearListener = term.parser.registerCsiHandler({ final: "J" }, (params) => {
    if ((params[0] === 2 || params[0] === 3) && getTerminalWelcome(leafId)?.visible) dismissTerminalWelcome(leafId);
    return false;
  });
  const welcomeResetListener = term.parser.registerEscHandler({ final: "c" }, () => {
    if (getTerminalWelcome(leafId)?.visible) dismissTerminalWelcome(leafId);
    return false;
  });
  session.unlisteners.push(() => welcomeOutputListener.dispose(), () => welcomeClearListener.dispose(), () => welcomeResetListener.dispose());

  // ── OSC Handlers ──────────────────────────────────────────────────────────
  /* A keyed terminal's own shell reports keyed (shellKey.ts). An unkeyed
     report there is text the terminal displayed, so it may not move the
     folder, end a command or say the terminal is local again. */
  const shellReport = (raw: string, keyAt: "lead" | "end"): ShellReport | null => {
    const report = keyAt === "lead" ? readLeadingKey(raw, session.shellKey) : readTrailingKey(raw, session.shellKey);
    if (report.origin === "forged") return null;
    if (report.origin === "shell") session.shellKeyed = true;
    return report;
  };
  const displayed = (report: ShellReport) => report.origin === "unkeyed" && session.shellKeyed;

  term.parser.registerOscHandler(7, (raw) => {
    const report = shellReport(raw, "end");
    // During SSH an unkeyed folder comes from the remote shell and names its
    // folder; it can neither end SSH nor reach the local workspace (below).
    if (!report || (displayed(report) && !session.isRemoteShell)) return true;
    const data = report.data;
    const cwd = parseOsc7Cwd(data);
    if (cwd) {
      session.cwd = cwd;
      session.commandOutputScope.observeCwd(data, session.isRemoteShell);
      observeStatusScope(session, cwd);
      observeTerminalWelcomeCwd(leafId, cwd, session.commandOutputScope.target(session.isRemoteShell) === null);
      if (session.active) setActiveTerminalCwd(cwd);
      /* Workspace root follows the terminal so timeline/explorer/root never
         drift — local shells only, a remote path is not a local folder. */
      if (session.active && !session.isRemoteShell) syncWorkspaceRootToCwd(cwd);
      /* The restored launch directory must also remain local. A remote shell
         may emit OSC 7 with a valid-looking `/path`, but spawning the next
         local PTY there would be incorrect. */
      if (!session.isRemoteShell) session.callbacks.onCwd?.(cwd);
    }
    return true;
  });

  term.parser.registerOscHandler(133, (raw) => {
    const report = shellReport(raw, "end");
    if (!report) return true;
    const data = report.data;
    // Prompt marks (B) stay open to themes such as Powerlevel10k, which draw
    // their own: they move no state the Guard or the Pilot reads. A command's
    // start and end (C, D) must be the shell's.
    if (displayed(report) && (data.startsWith("C") || data.startsWith("D"))) return true;
    if (session.promptTracker.observeRightPrompt(data)) return true;
    if (!session.shellCommandMarkers.accept(data)) return true;
    if (data.startsWith("B")) {
      session.runReceipts.clear();
      session.promptTracker.capture();
      // An observed remote prompt finishes the connection phase, not the SSH
      // process itself. Do not leave `ssh host` looking like a running remote
      // command merely because its alias equals the reported remote hostname.
      if (typeof session.commandOutputScope.target(session.isRemoteShell) === "string"
        && parseRemoteShellTarget(getTerminalStatus(leafId)?.command ?? "")) clearTerminalStatusActivity(leafId);
      observeTerminalStatusPrompt(leafId, session.promptTracker.position() !== null);
      session.kubeconfigCapture.completePrompt();
      session.contextCapture.completePrompt();
      // A shell whose startup output already filled the page is not empty.
      if (!getTerminalWelcome(leafId)?.visible && term.buffer.active.baseY > 0) dismissTerminalWelcome(leafId);
      observeTerminalWelcomePrompt(leafId, session.cwd,
        term.buffer.active.type === "normal" && session.commandOutputScope.target(session.isRemoteShell) === null);
    }
    // Note: OSC 133 A (prompt start) is deliberately ignored — some shell
    // frameworks emit it after B, which clears the position we just set.
    if (data.startsWith("D")) {
      const receipt = session.runReceipts.complete(session.currentCommand, runTarget(session));
      session.promptTracker.clear();
      invalidateTerminalConfig(session);
      const code = Number.parseInt(data.split(";")[1] ?? "", 10);
      const exitCode = Number.isNaN(code) ? null : code;
      session.navigation.finishCommand(exitCode);
      completeTerminalStatusCommand(leafId, exitCode, Date.now());
      if (session.active) setActiveTerminalExit(exitCode);
      /* Harvest just this command's output, using the row marked at C. Bounded on
         both axes: a build can emit tens of thousands of rows, and this runs on
         every prompt. */
      if (session.cmdStartRow != null) {
        const b = term.buffer.active;
        const endRow = b.baseY + b.cursorY;
        const startRow = Math.max(session.cmdStartRow, endRow - 500);
        const lines: string[] = [];
        let chars = 0;
        for (let i = startRow; i < endRow && chars < 8192; i += 1) {
          const line = b.getLine(i)?.translateToString(true) ?? "";
          lines.push(line);
          chars += line.length + 1;
        }
        const output = lines.join("\n").replace(/\s+$/, "");
        const command = session.currentCommand || (session.active ? getCurrentCommand() : "");
        const completedRun = {
          command,
          output,
          exitCode,
          at: Date.now(),
        };
        session.lastCompletedRun = completedRun;
        /* Pilot listens to this exact PTY completion rather than polling the
           active terminal. It remains correct when the user changes focus
           while an observed command is still running. */
        publishTerminalCommandRun({
          ...completedRun,
          ...receipt,
          terminalPtyId: session.ptyId,
          cwd: session.cwd,
        });
        /* The AI picker reflects the focused terminal, not output from a tab
           that happens to finish in the background. The per-leaf strips below
           still receive every completion. */
        if (session.active) recordCommandRun(completedRun);
        if (command.trim()) {
          session.callbacks.onCommandComplete?.({
            command,
            cwd: session.cwd,
            exitCode,
            at: completedRun.at,
          });
        }
        completeTask(session.leafId, {
          command,
          cwd: session.cwd,
          exitCode,
          at: completedRun.at,
        });
        /* Per-pane failure state for the Command Failure Assistant. Only a
           completed command with a real non-zero exit opens the strip — a
           successful next command (or a new command, below) retires it. */
        if (exitCode != null && exitCode !== 0) {
          recordFailure(session.leafId, { command, output, exitCode, cwd: session.cwd, terminalScope: getSessionHandle(session.leafId)?.getStagingScope() ?? null });
        } else if (exitCode === 0) {
          clearFailure(session.leafId);
          recordSensitiveOutput(session.leafId, { command, output, at: completedRun.at });
          recordGitActivity(session.leafId, { command, cwd: session.cwd, exitCode, at: completedRun.at });
          if (!session.isRemoteShell) {
            recordPorts(session.leafId, {
              command,
              urls: extractLocalDevUrls(command, output),
              at: completedRun.at,
            });
          }
        }
        /* Timeline: the command and its outcome — never its output. */
        if (command.trim()) {
          const safeCommand = safeTimelineCommand(command);
          const durationMs = Date.now() - (session.commandStartedAt || getCommandStartTime());
          const workspaceRoot = getWorkspaceRoot();
          const recorded = recordTimelineEvent(
            exitCode != null && exitCode !== 0 ? "command_failed" : "command",
            exitCode != null && exitCode !== 0
              ? `${safeCommand.display} failed (exit ${exitCode})`
              : `Ran ${safeCommand.display}`,
            {
              exitCode,
              cwd: session.cwd,
              terminalSessionId: session.workflowSessionId,
              ...(safeCommand.command ? { command: safeCommand.command, commandFormat: EXACT_TIMELINE_COMMAND_FORMAT } : {
                ...(safeCommand.sensitive ? { redacted: true, sensitive: true } : {}),
                ...(safeCommand.truncated ? { truncated: true } : {}),
                ...(safeCommand.unsupported ? { unsupported: true } : {}),
              }),
              ...(durationMs > 0 && durationMs < 86_400_000 ? { durationMs } : {}),
            },
            { workspaceRoot, sensitivity: safeCommand.sensitive ? 1 : 0 },
          );
          if (exitCode === 0 && safeCommand.command && workspaceRoot) {
            const workflowSessionId = session.workflowSessionId;
            void recorded.then((saved) => {
              if (saved && !session.disposed && session.workflowSessionId === workflowSessionId) {
                void refreshWorkflowSuggestion(session.leafId, workspaceRoot,
                  () => !session.disposed && session.workflowSessionId === workflowSessionId);
              }
            });
          }
        }
        session.cmdStartRow = null;
      }
      const endedRemoteShell = Boolean(parseRemoteShellTarget(session.currentCommand));
      if (endedRemoteShell) {
        session.commandOutputScope.leaveRemote();
      }
      if (session.active) clearCurrentCommand();
      session.currentCommand = "";
      session.commandStartedAt = 0;
      session.liveOutputTail = "";
      // Interactive SSH/Mosh sessions are local commands that start a remote
      // shell. When the session ends, the shell is local again.
      session.isRemoteShell = false;
      session.remoteTarget = null;
      session.remoteReason = null;
      observeStatusScope(session, undefined, endedRemoteShell);
      if (session.active) setActiveRemoteTerminal({ isRemote: false });
    }
    if (data.startsWith("C")) {
      noteTerminalWelcomeCommand(leafId);
      session.promptTracker.clear();
      invalidateTerminalConfig(session);
      const b = term.buffer.active;
      session.cmdStartRow = b.baseY + b.cursorY;
      session.liveOutputTail = "";
      if (!session.commandStartedAt) session.commandStartedAt = Date.now();
      session.navigation.startCommand(session.currentCommand, session.commandStartedAt);
      startTerminalStatusCommand(leafId, session.currentCommand, session.commandStartedAt);
      startTask(session.leafId, {
        command: session.currentCommand || (session.active ? getCurrentCommand() : ""),
        cwd: session.cwd,
        at: session.commandStartedAt,
      });
      if (session.active) markCommandStart();
    }
    return true;
  });

  term.parser.registerOscHandler(778, (raw) => {
    const report = shellReport(raw, "lead");
    if (!report || displayed(report)) return true;
    const data = report.data;
    if (!data.startsWith("husk;cmd;")) return true;
    noteTerminalWelcomeCommand(leafId);
    session.shellCommandMarkers.announceCommand();
    invalidateTerminalConfig(session);
    const rawCommand = data.slice("husk;cmd;".length).replace(/%3B/g, ";");
    // Capture before an SSH launch changes scope, while retaining leading
    // whitespace long enough to honor history exclusion conventions.
    if (session.commandOutputScope.target(session.isRemoteShell) === null) session.recentHistory.record(rawCommand);
    const cmd = rawCommand.trim();
    session.runReceipts.preexec(cmd, runTarget(session), Date.now());
    session.currentCommand = cmd;
    session.commandStartedAt = Date.now();
    recordEnvironmentWarning(session.leafId, {
      command: cmd,
      cwd: session.cwd,
      at: session.commandStartedAt,
    });
    if (session.active) setCurrentCommand(cmd);
    // Treat an interactive ssh/mosh session as remote for the duration of the
    // command. The remote shell usually doesn't have Husk integration, so the
    // only reliable signal is the local command that started it.
    const remoteShell = parseRemoteShell(cmd);
    if (remoteShell.remote) {
      dismissTerminalWelcome(leafId);
      session.commandOutputScope.enterRemote();
      session.isRemoteShell = true;
      // A session Glyph can't reproduce exactly is still remote (so commands
      // are judged as remote), but files on it stay out of reach.
      session.remoteTarget = remoteShell.label;
      session.remoteReason = remoteShell.label ? null : remoteShell.reason ?? null;
      if (session.active) setActiveRemoteTerminal(activeRemoteOf(session));
    }
    observeStatusScope(session, undefined, remoteShell.remote);
    startTerminalStatusCommand(leafId, cmd, session.commandStartedAt);
    return true;
  });

  term.parser.registerOscHandler(KUBECONFIG_OSC, (raw) => {
    const report = shellReport(raw, "lead");
    if (!report || displayed(report)) return true;
    session.kubeconfigCapture.observe(report.data, session.commandOutputScope.getGeneration(), session.cwd);
    return true;
  });

  term.parser.registerOscHandler(CONTEXT_OSC, (raw) => {
    const report = shellReport(raw, "lead");
    if (!report || displayed(report)) return true;
    session.contextCapture.observe(report.data, session.commandOutputScope.getGeneration(), session.cwd);
    return true;
  });

  term.parser.registerOscHandler(777, (raw) => {
    const report = shellReport(raw, "lead");
    if (!report) return true;
    const cmd = parseBridgeOsc(report.data);
    if (!cmd) return true;
    if (cmd.kind === "remote") {
      // Output may say the terminal is remote (more caution), never local.
      if (displayed(report) && !cmd.isRemote) return true;
      if (cmd.isRemote) dismissTerminalWelcome(leafId);
      if (cmd.isRemote) session.commandOutputScope.enterRemote();
      else session.commandOutputScope.leaveRemote();
      session.isRemoteShell = cmd.isRemote;
      if (!cmd.isRemote) { session.remoteTarget = null; session.remoteReason = null; }
      observeStatusScope(session, undefined, true);
      if (session.active) setActiveRemoteTerminal(activeRemoteOf(session));
      return true;
    }
    // Only Glyph's own `husk` function acts at once; any other request is
    // offered to the person (bridge.ts).
    dispatchBridge(cmd, report.origin === "shell" ? "shell" : "output");
    return true;
  });

  // ── Key Handler ───────────────────────────────────────────────────────────
  term.attachCustomKeyEventHandler((e) => {
    // Let TerminalView handle autocomplete keys first
    const handled = session.callbacks.onKey?.(e);
    if (handled === false) return false;

    // F6 moves to local output navigation, not the PTY. Selected terminal
    // text keeps the existing F6 selection-actions behavior.
    if (e.type === "keydown" && e.key === "F6" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey
      && session.active && session.navigation.getSnapshot().enabled && !term.hasSelection()
      && session.callbacks.onNavigationOpen) {
      e.preventDefault();
      e.stopPropagation();
      session.callbacks.onNavigationOpen();
      return false;
    }

    if (e.type === "keydown" && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      e.stopPropagation();
      if (session.active) session.callbacks.onSearchOpen?.();
      return false;
    }
    if (e.type === "keydown" && e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "r") {
      // Only a verified local shell uses Husk's shortcut. Preserve native
      // reverse search for remote/unknown scopes even if the UI flag reset.
      if (session.commandOutputScope.target(session.isRemoteShell) !== null) return true;
      e.preventDefault();
      e.stopPropagation();
      // Browsing history must not cancel jobs, clear a draft, or write to PTY.
      session.historyOpen = true;
      if (session.active) session.callbacks.onHistoryOpen?.();
      return false;
    }
    if (e.type === "keydown" && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c" && term.hasSelection()) {
      const sel = term.getSelection();
      if (sel) void writeText(sel);
      return false;
    }
    if (e.type === "keydown" && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v") {
      e.preventDefault();
      void readText().then((t) => {
        if (t) term.paste(sanitizeClipboardPaste(t));
      });
      return false;
    }
    // Cmd+D splits right, Cmd+Shift+D splits down. Meta-only (macOS) so we
    // never clash with Ctrl+D (EOF) on Linux/Windows.
    if (e.type === "keydown" && e.metaKey && e.key.toLowerCase() === "d") {
      session.callbacks.onSplit?.(e.shiftKey ? "col" : "row");
      return false;
    }
    // Cmd+Alt+Arrow navigates focus between panes (Hyprland-style)
    if (e.type === "keydown" && e.metaKey && e.altKey) {
      const dirMap: Record<string, "left" | "right" | "up" | "down" | undefined> = {
        ArrowLeft: "left",
        ArrowRight: "right",
        ArrowUp: "up",
        ArrowDown: "down",
      };
      const dir = dirMap[e.key];
      if (dir) {
        session.callbacks.onFocusDirection?.(dir);
        return false;
      }
    }
    return true;
  });

  // Register input before starting the asynchronous native connection. The
  // terminal DOM can mount immediately; startup health is published separately.
  session.typingTimer = 0;
  term.onData((data: string) => {
    // Per-session: the draft is read from, and cleared in, this terminal only.
    const out = interceptTerminalInput(data, {
      readDraft: () => session.promptTracker.position() === null ? null : readPromptDraft(session),
      write: (input) => writeSessionInput(session, input),
    });
    if (out === null) return;
    writeSessionInput(session, out);
    collapseFailure(leafId);
    clearGitActivity(leafId);
    clearEnvironmentWarning(leafId);
    if (session.active) {
      setTerminalTyping(true);
      window.clearTimeout(session.typingTimer);
      session.typingTimer = window.setTimeout(() => setTerminalTyping(false), 400);
    }
    session.callbacks.onData?.();
  });
  term.onResize(({ cols, rows }) => {
    if (cols === session.lastCols && rows === session.lastRows) return;
    session.lastCols = cols;
    session.lastRows = rows;
    queuePtyResize(session, cols, rows);
  });

  // Native output remains buffered until both listeners exist and attach is
  // acknowledged. This closes the lost-first-prompt/startup-exit race.
  session.connection = new TerminalSessionConnection({
    // Start the shell at its pane's measured size. Started at xterm's default
    // 80×24 and resized a moment later, zsh has already drawn its first prompt
    // for 80 columns, and its end-of-line mark (%) shows above it.
    spawn: async () => {
      await waitForMeasuredGrid(session);
      if (session.disposed) throw new Error("The terminal was closed before its shell started.");
      // Each shell gets its own key; reports keyed for an earlier one are refused.
      session.shellKey = createShellKey();
      session.shellKeyed = false;
      return invoke<number>("pty_spawn", buildPtySpawnArgs({
        cols: term.cols, rows: term.rows,
        cwd: session.cwd, initialCwd: session.initialCwd, isRemoteShell: session.isRemoteShell,
        shellKey: session.shellKey,
      }));
    },
    listenData: (id, callback) => listen<NativeTerminalOutput>(`pty://data/${id}`, (event) => callback(event.payload)),
    listenExit: (id, callback) => listen<NativeTerminalStatus | null>(`pty://exit/${id}`, (event) => callback(event.payload)),
    attach: (id) => invoke<NativeTerminalStatus>("pty_attach", { id }),
    acknowledge: (id, sequence) => invoke("pty_ack_output", { id, sequence }),
    status: (id) => invoke<NativeTerminalStatus>("pty_status", { id }),
    write: (id, data) => invoke("pty_write", { id, data }),
    kill: (id) => invoke("pty_kill", { id }),
  }, (bytes, parsed) => {
      const data = new Uint8Array(bytes);
      const text = session.decoder.decode(data, { stream: true });
      term.write(data, parsed);
      const publicText = session.kubeconfigOutputFilter.consume(text);
      if (publicText) emitTerminalOutput(leafId, publicText);

      /* Dev servers commonly keep the foreground command running forever,
         so waiting for OSC 133 D would never surface their local URL. Keep a
         small per-PTY sample and only recognise explicit local endpoints. */
      if (!session.isRemoteShell) {
        session.liveOutputTail = `${session.liveOutputTail}${publicText}`.slice(-8_192);
        const command = session.currentCommand || (session.active ? getCurrentCommand() : "");
        recordPorts(session.leafId, {
          command,
          urls: extractLocalDevUrls(command, session.liveOutputTail),
        });
      }

  }, () => {
    const connection = session.connection;
    if (!connection || session.disposed) return;
    const wasPtyId = session.ptyId;
    const connected = ["ready", "starting", "slow-start"].includes(connection.status.state);
    session.ptyId = connected ? connection.id : null;
    if (!connected || wasPtyId !== session.ptyId) session.runReceipts.clear();
    session.ptyOpening = connection.id === null && ["starting", "slow-start"].includes(connection.status.state);
    term.options.disableStdin = session.ptyId === null;
    if (!connected || wasPtyId !== session.ptyId) invalidateTerminalConfig(session);
    if (!connected) clearTerminalStatusActivity(leafId);
    if (session.active) setActiveTerminalPtyId(session.ptyId);
    if (session.ptyId !== null && wasPtyId !== session.ptyId) queuePtyResize(session, term.cols || 80, term.rows || 24);
    for (const callback of statusListeners.get(leafId) ?? []) callback();
  });
  void session.connection.start();

  // ── Preferences watcher ─────────────────────────────────────────────────
  // Settings notifications are global. Avoid repainting and resizing every
  // open PTY for unrelated changes, and coalesce rapid font adjustments.
  let fontFitTimer = 0;
  let fontLoadTimer = 0;
  let fontRequest = 0;
  const stageFont = (next: typeof applied, font: ReturnType<typeof prepareTerminalFont>) => {
    const request = ++fontRequest;
    window.clearTimeout(fontLoadTimer);
    window.clearTimeout(fontFitTimer);
    session.pendingFont = null;

    const useStack = (stack: string) => {
      if (session.disposed || request !== fontRequest) return;
      window.clearTimeout(fontLoadTimer);
      window.clearTimeout(fontFitTimer);
      const firstFit = session.waitingForInitialFont;
      session.waitingForInitialFont = false;
      session.pendingFont = { fontFamily: stack, fontSize: next.fontSize };
      if (firstFit) fitAttachedSession(session);
      else fontFitTimer = window.setTimeout(() => { if (session.pendingFont) fitAttachedSession(session); }, 90);
    };
    if (font) {
      // A slow or broken local asset must not hold up the shell or its input.
      // The same shell adopts the chosen face if it arrives after this grace.
      fontLoadTimer = window.setTimeout(() => useStack(font.fallback), 300);
      void font.ready.then(() => useStack(next.fontFamily));
    } else useStack(next.fontFamily);
  };
  if (initialFont) stageFont(applied, initialFont);
  // Padding is CSS (window chrome), so it changes the fit like a font does.
  let appliedPadding = getPrefs().terminalPaddingMode === "custom" ? getPrefs().terminalPadding : -1;
  const applyPreferences = () => {
    const next = buildTermOptions();
    const padding = getPrefs().terminalPaddingMode === "custom" ? getPrefs().terminalPadding : -1;
    if (next.lineHeight !== applied.lineHeight || next.fontWeight !== applied.fontWeight ||
        next.letterSpacing !== applied.letterSpacing || padding !== appliedPadding) {
      appliedPadding = padding;
      term.options.lineHeight = next.lineHeight;
      term.options.letterSpacing = next.letterSpacing;
      term.options.fontWeight = next.fontWeight;
      term.options.fontWeightBold = next.fontWeightBold;
      window.clearTimeout(fontFitTimer);
      fontFitTimer = window.setTimeout(() => fitAttachedSession(session), 90);
    }
    if (next.fontFamily !== applied.fontFamily || next.fontSize !== applied.fontSize) {
      stageFont(next, prepareTerminalFont(getPrefs().fontFamily, next.fontSize, next.fontFamily));
    }
    if (next.cursorBlink !== applied.cursorBlink) term.options.cursorBlink = next.cursorBlink;
    if (next.cursorStyle !== applied.cursorStyle) term.options.cursorStyle = next.cursorStyle;
    if (next.scrollback !== applied.scrollback) term.options.scrollback = next.scrollback;
    for (const key of Object.keys(next.theme) as (keyof typeof next.theme)[]) {
      if (next.theme[key] !== applied.theme[key]) {
        term.options.theme = next.theme;
        break;
      }
    }
    applied = next;
  };
  const unsubscribe = subscribePrefs(applyPreferences);
  session.prefsUnsub = () => {
    unsubscribe();
    window.clearTimeout(fontLoadTimer);
    window.clearTimeout(fontFitTimer);
  };
  applyPreferences(); // Catch changes during async scrollback restoration.

  return session;
}

// ─────────────────────────────────────────────────────────────────────────────
// Attach session to a DOM container
// ─────────────────────────────────────────────────────────────────────────────

export function attachSession(leafId: number, container: HTMLDivElement): void {
  const session = sessions.get(leafId);
  if (!session || session.disposed) return;

  if (session.container === container) return;
  if (session.container) detachSession(leafId);

  session.container = container;
  session.lastWidth = -1;
  session.lastHeight = -1;

  // Move existing xterm element into container (preserves buffer + scrollback)
  const element = session.term.element;
  if (element) {
    container.appendChild(element);
  } else {
    // First-time open
    session.term.open(container);
  }
  fitAttachedSession(session);
  session.screenEl = container.querySelector(".xterm-screen") as HTMLElement | null;

  const doFit = () => {
    if (!session.term || !container.clientWidth || !container.clientHeight) return;
    try {
      const width = container.clientWidth;
      const height = container.clientHeight;
      // Ignore sub-pixel / duplicate resize events. Moving a window can fire
      // ResizeObserver callbacks even when the container size hasn't changed.
      if (width === session.lastWidth && height === session.lastHeight) {
        return;
      }
      fitAttachedSession(session);
    } catch {}
  };

  session.resizeObserver = new ResizeObserver(() => {
    window.clearTimeout(session.resizeTimer);
    // One trailing fit keeps the xterm grid and native PTY synchronized without
    // sending SIGWINCH for every pixel while a divider is being dragged.
    session.resizeTimer = window.setTimeout(() => {
      session.resizeTimer = 0;
      doFit();
    }, 180);
  });
  session.resizeObserver.observe(container);

  session.lastCols = session.term.cols;
  session.lastRows = session.term.rows;
}

// ─────────────────────────────────────────────────────────────────────────────
// DOM Parking (preserve xterm element across React remounts)
// ─────────────────────────────────────────────────────────────────────────────

let parkingDiv: HTMLDivElement | null = null;

function getParkingDiv(): HTMLDivElement {
  if (!parkingDiv) {
    parkingDiv = document.createElement("div");
    parkingDiv.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;visibility:hidden;";
    document.body.appendChild(parkingDiv);
  }
  return parkingDiv;
}

// ─────────────────────────────────────────────────────────────────────────────
// Detach session from DOM (keep PTY alive, park DOM element)
// ─────────────────────────────────────────────────────────────────────────────

export function detachSession(leafId: number): void {
  const session = sessions.get(leafId);
  if (!session) return;
  session.navigation.setActive(false);

  if (session.resizeObserver) {
    session.resizeObserver.disconnect();
    session.resizeObserver = null;
  }
  window.clearTimeout(session.resizeTimer);
  session.resizeTimer = 0;

  // Park the xterm element instead of removing it
  const element = session.term.element;
  if (element) {
    getParkingDiv().appendChild(element);
  }

  session.container = null;
  session.screenEl = null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Set visibility and focus
// ─────────────────────────────────────────────────────────────────────────────

export function setSessionVisible(leafId: number, visible: boolean): void {
  const session = sessions.get(leafId);
  if (!session) return;
  const becameVisible = visible && !session.visible;
  session.visible = visible;
  if (!visible) session.navigation.setActive(false);
  if (visible && session.container) {
    fitAttachedSession(session);
  }
  if (becameVisible) void checkSessionHealth(leafId);
}

export function setSessionFocused(leafId: number, focused: boolean): void {
  const session = sessions.get(leafId);
  if (!session) return;
  session.focused = focused;
  if (focused) {
    session.term.focus();
    activeLeafId = leafId;
  }
}

export function setSessionActive(leafId: number, active: boolean): void {
  const session = sessions.get(leafId);
  if (!session) return;
  session.active = active;

  if (active) {
    syncCommandState(session.commandStartedAt ? { command: session.currentCommand, startedAt: session.commandStartedAt } : null);
    setActiveTerminalCommandReader(() => session.active && !session.disposed ? session.currentCommand : "");
    setActiveRemoteTerminal(activeRemoteOf(session));
    setActiveTerminalPromptReader(() => session.active && !session.disposed ? session.promptTracker.position() : null);
    setActiveTerminalPtyId(session.ptyId);
    setActiveTerminalPane(session.paneKey ? { key: session.paneKey, leafId } : null);
    setActiveTerminalReader(() => {
      const buf = session.term.buffer.active;
      const lines: string[] = [];
      let chars = 0;
      const maxChars = 8192;
      for (let i = buf.length - 1; i >= 0; i -= 1) {
        const line = buf.getLine(i)?.translateToString(true) ?? "";
        if (chars + line.length + 1 > maxChars && lines.length > 0) break;
        lines.push(line);
        chars += line.length + 1;
      }
      return lines.reverse().join("\n").replace(/\n+$/, "");
    });

    setActiveTerminalDraftReader(() => readPromptDraft(session));

    setActiveTerminalRunner((cmd: string) => {
      /* Never append a Run/Pilot command to a draft that exists at this prompt.
         The caller keeps the command available to copy and the user keeps their
         own in-progress input intact. */
      if (!session.active || session.disposed) return { ok: false, reason: "no-terminal" };
      if (session.runReceipts.hasPending) return { ok: false, reason: "terminal-busy" };
      const prompt = getSessionHandle(session.leafId)?.getPromptReadiness();
      if (!prompt) return { ok: false, reason: "terminal-unavailable" };
      if (!prompt.ready) return { ok: false, reason: prompt.code ?? "prompt-unverified", message: prompt.reason };
      const target = runTarget(session);
      if (!target) return { ok: false, reason: "terminal-unavailable" };
      const runId = session.runReceipts.queue(cmd, target);
      let accepted = false;
      try { accepted = writeSessionInput(session, `${cmd}\r`, true); }
      catch { /* A partial write must never be retried or keep its receipt. */ }
      if (!accepted) {
        session.runReceipts.clear();
        return { ok: false, reason: "write-failed" };
      }
      session.promptTracker.clear();
      session.term.focus();
      return { ok: true, runId };
    });

    setActiveTerminalTyper((text: string) => {
      writeSessionInput(session, text);
      session.term.focus();
    });

    setActiveTerminalSearchOpener(() => {
      if (session.active && !session.disposed) session.callbacks.onSearchOpen?.();
    });
    setActiveTerminalSearcher((q: string) => {
      if (session.active && !session.disposed) session.callbacks.onSearchOpen?.(q);
    });

    setFocusTerminalFn(() => session.term.focus());

    if (session.cwd) {
      setActiveTerminalCwd(session.cwd);
      if (!session.isRemoteShell) syncWorkspaceRootToCwd(session.cwd);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Get handle for a session (exposed to TerminalView component)
// ─────────────────────────────────────────────────────────────────────────────

function canClearSessionScreen(session: Session): boolean {
  return !session.disposed && session.ptyId !== null && session.connection?.status.state === "ready"
    && !session.currentCommand && session.term.buffer.active.type === "normal"
    && session.promptTracker.position() !== null;
}

export function getSessionHandle(leafId: number): TerminalHandle | null {
  const session = sessions.get(leafId);
  if (!session) return null;

  return {
    write: (data: string) => {
      writeSessionInput(session, data);
    },
    paste: (text: string) => {
      if (!session.disposed) session.term.paste(sanitizeClipboardPaste(text));
    },
    typeText: (text: string) => {
      // Type text character by character without sending newline (user must press Enter)
      if (session.ptyId != null) {
        // Strip any trailing newline/carriage return to prevent auto-execution
        const cleaned = text.replace(/[\r\n]+$/, "");
        writeSessionInput(session, cleaned);
      }
    },
    focus: () => session.term.focus(),
    getBuffer: (maxLines = 200): string => {
      const buf = session.term.buffer.active;
      const total = buf.length;
      const lines: string[] = [];
      const start = Math.max(0, total - maxLines);
      for (let i = start; i < total; i++) {
        lines.push(buf.getLine(i)?.translateToString(true) ?? "");
      }
      while (lines.length && lines[lines.length - 1] === "") lines.pop();
      return lines.join("\n");
    },
    getSelection: () => {
      const sel = session.term.getSelection();
      return sel.length > 0 ? sel : null;
    },
    getLastCommandRun: () => session.lastCompletedRun ? { ...session.lastCompletedRun } : null,
    getRecentHistory: () => session.disposed ? [] : session.recentHistory.snapshot(),
    getNavigation: () => session.navigation,
    canClearScreen: () => canClearSessionScreen(session),
    clear: () => {
      // Ask only a verified interactive shell to redraw. Never send Ctrl+L
      // into a running job/full-screen app, or execute a textual command.
      if (!canClearSessionScreen(session)) return;
      dismissTerminalWelcome(leafId);
      writeSessionInput(session, "\x0c");
      session.promptTracker.clear();
    },
    eraseScrollback: async () => {
      if (session.disposed || session.term.buffer.active.type !== "normal") throw new Error("Return to the normal terminal screen before erasing scrollback.");
      // Storage failure must not be presented as successful deletion.
      await session.history?.erase();
      if (session.disposed) return;
      if (session.term.buffer.active.type !== "normal") throw new Error("The terminal screen changed. Saved history was deleted; review and erase the live scrollback again.");
      dismissTerminalWelcome(leafId);
      session.promptTracker.clear();
      session.term.clear();
      // clear() retains xterm's internal user-scrolling flag. Explicitly
      // resume live following after erasure, including an empty (row 0) buffer.
      session.term.scrollToBottom();
      session.navigation.reset();
    },
    hasRestoredHistory: () => session.history?.restored === true,
    selectAll: () => session.term.selectAll(),
    hasSelection: () => session.term.hasSelection(),
    clearSelection: () => session.term.clearSelection(),
    search: (query: string) => {
      try { session.searchAddon.findNext(query, { incremental: true }); } catch {}
    },
    searchNext: (query: string) => {
      try { session.searchAddon.findNext(query); } catch {}
    },
    searchPrevious: (query: string) => {
      try { session.searchAddon.findPrevious(query); } catch {}
    },
    clearSearch: () => session.searchAddon.clearDecorations(),
    openSearch: () => { if (session.active && !session.disposed) session.callbacks.onSearchOpen?.(); },
    resize: () => fitAttachedSession(session),
    getTerm: () => session.term,
    getPtyId: () => session.ptyId,
    getStagingScope: () => {
      if (session.disposed || session.ptyOpening || session.ptyId == null || !session.cwd) return null;
      const observedHost = session.commandOutputScope.target(session.isRemoteShell);
      // OSC133 can reset the active-shell UI flag even inside integrated SSH.
      // An uncertain/mismatched scope is not permission to treat it as local.
      if (observedHost === undefined || (observedHost !== null) !== session.isRemoteShell
        || (observedHost !== null && !session.remoteTarget)) return null;
      return {
        token: `${session.workflowSessionId}:${session.ptyId}:${session.commandOutputScope.getGeneration()}`,
        ptyId: session.ptyId, cwd: session.cwd, isRemote: observedHost !== null,
        host: observedHost !== null ? session.remoteTarget : null,
      };
    },
    getPromptReadiness: () => {
      if (session.disposed || session.connection?.status.state !== "ready" || session.ptyOpening || session.ptyId == null) {
        return { ready: false, code: "terminal-unavailable", reason: "The terminal connection is not ready. Check its connection status before running a command." };
      }
      if (session.runReceipts.hasPending || session.currentCommand || session.commandStartedAt || session.cmdStartRow != null) {
        return { ready: false, code: "terminal-busy", reason: "The terminal is busy. Wait for the current command to finish before running another." };
      }
      return session.promptTracker.readiness();
    },
    isShellKeyed: () => session.shellKeyed,
    getScreenElement: () => session.screenEl,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Dispose session (only call when pane is actually closed)
// ─────────────────────────────────────────────────────────────────────────────

export function disposeSession(leafId: number): void {
  const session = sessions.get(leafId);
  if (!session) return;

  session.disposed = true;
  for (const resolve of [...session.gridWaiters]) resolve();
  session.recentHistory.clear();
  session.navigation.dispose();
  creatingSessions.delete(leafId);
  session.history?.dispose();
  disposeTerminalWelcome(leafId);
  disposeTerminalStatus(leafId);

  if (session.resizeObserver) {
    session.resizeObserver.disconnect();
    session.resizeObserver = null;
  }
  window.clearTimeout(session.resizeTimer);
  session.resizeTimer = 0;
  window.clearTimeout(session.typingTimer);

  for (const un of session.unlisteners) un();
  session.unlisteners = [];

  session.connection?.dispose();

  session.prefsUnsub?.();
  session.runReceipts.clear();
  session.promptTracker.clear();
  session.term.dispose();
  sessions.delete(leafId);
  if (!sessions.size) { stopWakeChecks?.(); stopWakeChecks = null; setTerminalRunInterrupter(null); }
  outputListeners.delete(leafId);
  logsOpeners.delete(leafId);
  clearFailure(leafId);
  clearGitActivity(leafId);
  clearPorts(leafId);
  clearSensitiveOutput(leafId);
  clearTask(leafId);
  clearEnvironmentWarning(leafId);
  dismissWorkflowSuggestion(leafId);

  const wasActiveLeaf = activeLeafId === leafId;
  if (wasActiveLeaf) activeLeafId = null;
  if (wasActiveLeaf) {
    // Global actions must not retain a disposed xterm or route input to a
    // closed tab while the replacement tab's React effects are still mounting.
    setActiveTerminalReader(null);
    setActiveTerminalRunner(null);
    setActiveTerminalTyper(null);
    setActiveTerminalSearchOpener(null);
    setActiveTerminalSearcher(null);
    setActiveTerminalCommandReader(null);
    setActiveTerminalDraftReader(null);
    setPromptPosition(null);
    setActiveTerminalPtyId(null);
    setActiveTerminalCwd("");
    setActiveTerminalExit(null);
    setActiveRemoteTerminal({ isRemote: false });
    setFocusTerminalFn(null);
    setTerminalTyping(false);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Check if session exists
// ─────────────────────────────────────────────────────────────────────────────

export function hasSession(leafId: number): boolean {
  return sessions.has(leafId);
}

// ─────────────────────────────────────────────────────────────────────────────
// Get session for internal use
// ─────────────────────────────────────────────────────────────────────────────

export function getSession(leafId: number): Session | undefined {
  return sessions.get(leafId);
}

// ─────────────────────────────────────────────────────────────────────────────
// Set callbacks
// ─────────────────────────────────────────────────────────────────────────────

export function setSessionCallbacks(leafId: number, callbacks: TerminalCallbacks): void {
  const session = sessions.get(leafId);
  if (session) session.callbacks = callbacks;
}
