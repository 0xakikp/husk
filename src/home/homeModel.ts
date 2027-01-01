import { safeTimelineCommand } from "../timeline/commandMetadata";
import { leafIds, findLeaf } from "../terminal/paneUtils";
import type { TerminalStatusSnapshot } from "../terminal/statusBarState";
import type { TerminalSessionStatus } from "../terminal/sessionLifecycle";
import type { ClosedTerminal } from "../terminal/closedTerminals";
import type { TermTab } from "../useTerminalTabs";
import type { AiSession } from "../ai/sessionStore";
import type { Workflow } from "../workflows/store";
import type { RecentNote } from "../notes/store";
import type { GitFile } from "../git/client";

/* Home (Phase 12, the CORE Home composition) is a view over what Glyph
   already knows locally. Everything here is pure: the view reads the stores
   and these functions decide what may be shown. Rules:
   - a pane is live only while its shell runs; an exited or disconnected
     shell says so, and a saved layout is never presented as running;
   - commands pass through the timeline's redaction, and no terminal output
     is ever shown;
   - nothing here starts, replays or connects anything. */

const MAX_NAME = 48;

/** "Good afternoon, Jules." The display name is optional and may be a
 *  malformed legacy value; it is never more than a short label. */
export function greeting(now: Date, name: unknown): string {
  const hour = now.getHours();
  const part = hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed) return `${part}.`;
  const short = trimmed.length > MAX_NAME ? `${trimmed.slice(0, MAX_NAME - 1)}…` : trimmed;
  return `${part}, ${short}.`;
}

export function longDate(now: Date): string {
  return now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

/** "just now", "5 min ago", "3 h ago", "Yesterday", "4 days ago", "12 Mar". */
export function relativeTime(at: number, now: number): string {
  const diff = Math.max(0, now - at);
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  const then = new Date(at);
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  if (at >= startOfToday) return `${Math.floor(diff / 3_600_000)} h ago`;
  if (at >= startOfToday - 86_400_000) return "Yesterday";
  if (at >= startOfToday - 6 * 86_400_000) return `${Math.ceil((startOfToday - at) / 86_400_000)} days ago`;
  return then.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export const basename = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;

/** A changed file's one-letter status as Files and the Working Set show it:
 *  the work tree's change before the index's, U for an untracked file and !
 *  for a conflict. */
export function changedFileCode(file: Pick<GitFile, "index" | "work" | "conflicted">): string {
  if (file.conflicted) return "!";
  const code = file.work !== " " ? file.work : file.index;
  return code === "?" ? "U" : code.trim() || "M";
}

/* ── Terminal sessions ─────────────────────────────────────────────────── */

export type PaneState = "running" | "prompt" | "open" | "starting" | "exited" | "disconnected" | "unresponsive" | "error";

export type CommandPreview = {
  /** Redacted display text; null when the command is sensitive. */
  text: string | null;
  sensitive: boolean;
  outcome: "running" | "succeeded" | "failed" | "finished";
  exitCode: number | null;
  durationMs: number | null;
  at: number | null;
};

export type PaneSession = {
  tabId: number;
  leafId: number;
  title: string;
  /** Where the shell is, as the status bar observed it. */
  scope: "local" | "remote" | "unknown";
  host: string | null;
  cwd: string | null;
  state: PaneState;
  stateLabel: string;
  /** Started fresh from the saved layout at launch: a new shell, not the old one. */
  restored: boolean;
  command: CommandPreview | null;
};

const STATE_LABEL: Record<PaneState, string> = {
  running: "Running",
  prompt: "At prompt",
  open: "Open",
  starting: "Starting…",
  exited: "Exited",
  disconnected: "Disconnected",
  unresponsive: "Not responding",
  error: "Could not start",
};

function paneState(status: TerminalStatusSnapshot | null, session: TerminalSessionStatus): PaneState {
  switch (session.state) {
    case "exited": return "exited";
    case "disconnected": return "disconnected";
    case "unresponsive": return "unresponsive";
    case "error": return "error";
    case "starting":
    case "slow-start": return "starting";
    case "ready":
      if (status?.command && status.startedAt !== null) return "running";
      return status?.atPrompt ? "prompt" : "open";
  }
}

/** The command a preview may show: through the timeline's redaction, so a
 *  sensitive command shows no text at all. Never any output. */
export function commandPreview(raw: string, outcome: CommandPreview["outcome"], extra: Partial<CommandPreview> = {}): CommandPreview | null {
  if (!raw.trim()) return null;
  const safe = safeTimelineCommand(raw);
  return {
    text: safe.sensitive ? null : safe.display,
    sensitive: safe.sensitive,
    outcome,
    exitCode: null,
    durationMs: null,
    at: null,
    ...extra,
  };
}

export function describePane(tab: Pick<TermTab, "id" | "title" | "root">, leafId: number, status: TerminalStatusSnapshot | null, session: TerminalSessionStatus): PaneSession {
  const state = paneState(status, session);
  const leaves = leafIds(tab.root);
  const title = leaves.length > 1 ? `${tab.title} · pane ${leaves.indexOf(leafId) + 1}` : tab.title;
  let command: CommandPreview | null = null;
  // A running command is shown only while the shell itself is live.
  if (state === "running" && status) {
    command = commandPreview(status.command, "running", { at: status.startedAt });
  } else if (status?.lastRun) {
    const run = status.lastRun;
    command = commandPreview(run.command, run.exitCode === null ? "finished" : run.exitCode === 0 ? "succeeded" : "failed", {
      exitCode: run.exitCode, durationMs: run.durationMs, at: run.at,
    });
  }
  return {
    tabId: tab.id,
    leafId,
    title,
    scope: status?.scope ?? "unknown",
    host: status?.scope === "remote" ? status.host : null,
    cwd: status?.cwd ?? findLeaf(tab.root, leafId)?.initialCwd ?? null,
    state,
    stateLabel: STATE_LABEL[state],
    restored: Boolean(findLeaf(tab.root, leafId)?.restored),
    command,
  };
}

export function paneSessions(
  tabs: readonly Pick<TermTab, "id" | "title" | "root">[],
  readStatus: (leafId: number) => TerminalStatusSnapshot | null,
  readSession: (leafId: number) => TerminalSessionStatus,
): PaneSession[] {
  return tabs.flatMap((tab) => leafIds(tab.root).map((leafId) => describePane(tab, leafId, readStatus(leafId), readSession(leafId))));
}

/** Live means a shell process is there now; an exited one is not. */
export const isLive = (pane: PaneSession) => pane.state !== "exited" && pane.state !== "disconnected" && pane.state !== "error";

/** "✓ 2.4 s", "Exit 1", "Running"… for a preview's second line. */
export function outcomeLabel(command: CommandPreview): string {
  const seconds = command.durationMs !== null ? ` · ${command.durationMs < 1000 ? `${Math.max(1, Math.round(command.durationMs))} ms` : `${(command.durationMs / 1000).toFixed(command.durationMs < 10_000 ? 1 : 0)} s`}` : "";
  switch (command.outcome) {
    case "running": return "Running";
    case "succeeded": return `Succeeded${seconds}`;
    case "failed": return `Exit ${command.exitCode}${seconds}`;
    case "finished": return `Finished${seconds}`;
  }
}

export type ClosedSession = {
  id: number;
  title: string;
  /** True while the original shells still run and can be reattached. */
  live: boolean;
  panes: number;
  folder: string | null;
  detail: string;
};

/** Closed terminals: still running for a while (reattached exactly), or a
 *  saved layout whose reopening starts new shells. */
export function closedSessions(closed: readonly ClosedTerminal[], now: number): ClosedSession[] {
  return closed.map((entry) => {
    const live = entry.live && (entry.expiresAt === null || entry.expiresAt > now);
    const folder = entry.cwd ? basename(entry.cwd) : null;
    const remaining = live && entry.expiresAt !== null ? Math.max(1, Math.ceil((entry.expiresAt - now) / 1000)) : null;
    const detail = live
      ? `Closed · still running${remaining !== null ? ` for ${remaining >= 60 ? `${Math.ceil(remaining / 60)} min` : `${remaining} s`}` : ""}`
      : `Saved layout · ${entry.panes} ${entry.panes === 1 ? "pane" : "panes"}${folder ? ` · ${folder}` : ""} · starts new shells`;
    return { id: entry.id, title: entry.title, live, panes: entry.panes, folder, detail };
  });
}

/* ── Workspaces ────────────────────────────────────────────────────────── */

export type WorkspaceEntry = { path: string; name: string; lastUsed: number | null; current: boolean };

/** Pinned project roots and folder bookmarks first, as the person ordered
 *  them; then the recently used ones, newest first. A workspace whose
 *  timeline is switched off contributes nothing from its timeline. */
export function workspaceLists({
  current, pinned, buckets, sessions, recordingEnabled, limit = 5,
}: {
  current: string;
  pinned: readonly string[];
  buckets: readonly { workspace_id: string; last_ts: number }[];
  sessions: readonly Pick<AiSession, "workspacePath" | "updatedAt" | "archived">[];
  recordingEnabled: (path: string) => boolean;
  limit?: number;
}): { pinned: WorkspaceEntry[]; recent: WorkspaceEntry[] } {
  const seenPinned = new Set<string>();
  const pinnedEntries: WorkspaceEntry[] = [];
  for (const path of pinned) {
    if (!path || seenPinned.has(path)) continue;
    seenPinned.add(path);
    pinnedEntries.push({ path, name: basename(path), lastUsed: null, current: path === current });
  }
  const last = new Map<string, number>();
  const note = (path: string | undefined, at: number) => {
    if (!path || seenPinned.has(path) || !Number.isFinite(at)) return;
    last.set(path, Math.max(last.get(path) ?? 0, at));
  };
  for (const bucket of buckets) if (recordingEnabled(bucket.workspace_id)) note(bucket.workspace_id, bucket.last_ts * 1000);
  for (const session of sessions) if (!session.archived) note(session.workspacePath, session.updatedAt);
  const recent: WorkspaceEntry[] = [...last.entries()]
    .map(([path, lastUsed]) => ({ path, name: basename(path), lastUsed, current: path === current }))
    .sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0));
  // The current folder is always reachable, even before anything recorded it.
  if (current && !seenPinned.has(current) && !recent.some((entry) => entry.path === current)) {
    recent.unshift({ path: current, name: basename(current), lastUsed: null, current: true });
  }
  return { pinned: pinnedEntries, recent: recent.slice(0, limit) };
}

/* ── Pick up here ──────────────────────────────────────────────────────── */

export type PickUpItem =
  | { kind: "task"; id: string; title: string; detail: string; at: number }
  | { kind: "conversation"; id: string; title: string; detail: string; at: number }
  | { kind: "note"; id: string; title: string; detail: string; at: number | null }
  | { kind: "workflow"; id: string; title: string; detail: string; at: null };

const TASK_STATUS: Record<string, string> = { running: "Running", paused: "Paused" };

/** Supervised tasks that are not finished. Running tasks restore paused
 *  after a restart, so a task here is never resumed by being shown. */
export function unfinishedTasks(sessions: readonly AiSession[], now: number): PickUpItem[] {
  return sessions
    .filter((session) => !session.archived && session.task && (session.task.status === "running" || session.task.status === "paused"))
    .sort((a, b) => b.task!.updatedAt - a.task!.updatedAt)
    .map((session) => ({
      kind: "task" as const,
      id: session.id,
      title: session.task!.objective.trim() || session.name,
      detail: `Task · ${TASK_STATUS[session.task!.status]} · ${relativeTime(session.task!.updatedAt, now)}`,
      at: session.task!.updatedAt,
    }));
}

/** Conversations with at least one message, newest first; a conversation
 *  already listed as a task is not repeated. Titles only, never messages. */
export function recentConversations(sessions: readonly AiSession[], now: number, limit = 3): PickUpItem[] {
  return sessions
    .filter((session) => !session.archived && session.messages.length > 0 && !(session.task && (session.task.status === "running" || session.task.status === "paused")))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, limit)
    .map((session) => ({
      kind: "conversation" as const,
      id: session.id,
      title: session.name,
      detail: `${session.workspacePath ? basename(session.workspacePath) : session.source === "terminal" ? "Terminal chat" : "Ask Glyph"} · ${relativeTime(session.updatedAt, now)}`,
      at: session.updatedAt,
    }));
}

export function recentNotes(entries: readonly RecentNote[], now: number, limit = 2): PickUpItem[] {
  return entries.slice(0, limit).map((entry) => ({
    kind: "note" as const,
    id: entry.path,
    title: basename(entry.path).replace(/\.md$/i, ""),
    detail: entry.openedAt ? `Note · ${relativeTime(entry.openedAt, now)}` : "Note",
    at: entry.openedAt ?? null,
  }));
}

/** Saved workflows (not single saved commands), as the library orders them. */
export function savedWorkflows(workflows: readonly Workflow[], limit = 4): PickUpItem[] {
  return workflows
    .filter((workflow) => workflow.kind !== "command")
    .slice(0, limit)
    .map((workflow) => ({
      kind: "workflow" as const,
      id: workflow.id,
      title: workflow.name,
      detail: `${workflow.steps.length} ${workflow.steps.length === 1 ? "step" : "steps"}`,
      at: null,
    }));
}
