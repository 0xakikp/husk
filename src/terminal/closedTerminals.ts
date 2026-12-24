import { useSyncExternalStore } from "react";
import { newLeaf, type Pane } from "../terminalPanes";
import { leafIds } from "./paneUtils";
import type { PaneOrigin } from "./paneRestore";

/**
 * Reopen Closed Terminal (Phase 10A, workspace continuation).
 *
 * Not a session manager: the terminal registry still owns every PTY and xterm.
 * Closing a tab or pane only *defers* the registry's own disposeSession for a
 * bounded window. While deferred, the shell keeps running unseen and reopening
 * remounts the same leaf ids, so the Terminal component reattaches to the
 * untouched session (the same path moveLeafToTab uses).
 *
 * When the window ends, the session is disposed exactly as an immediate close
 * would (which also deletes its saved output). Only the layout, title and
 * working directories remain, in memory, so a later reopen starts fresh local
 * shells there. Nothing is replayed and nothing reconnects to a remote host.
 */
export type ClosedTerminalRetention = "off" | "30s" | "2m" | "10m";
export const RETENTION_MS: Record<ClosedTerminalRetention, number> = { off: 0, "30s": 30_000, "2m": 120_000, "10m": 600_000 };
/** Live sessions kept at once; the oldest is ended when a new one would exceed it. */
export const MAX_LIVE = 3;
/** Closed terminals remembered for reconstruction (layout + directories only). */
export const MAX_ENTRIES = 10;

export type ClosedTerminal = {
  id: number;
  title: string;
  color?: string;
  root: Pane;
  focused: number;
  closedAt: number;
  /** True while the original shells are still running and can be reattached. */
  live: boolean;
  /** When a live entry will be ended; null once it is not live. */
  expiresAt: number | null;
  /** Directory of the focused pane, for labels. */
  cwd?: string;
  panes: number;
  /** Where a single closed split pane sat, so reopen can put it back. */
  origin?: PaneOrigin;
  /** The closed tab's id, so a reopened tab keeps it, and with it its docked
   *  chat. Absent for a single pane closed out of a split. */
  tabId?: number;
  /** The title was given by hand: a reopened tab keeps it rather than taking
   *  its folder's name again. */
  renamed?: boolean;
};

type Entry = ClosedTerminal & { timer: ReturnType<typeof setTimeout> | null };

let entries: Entry[] = [];
let seq = 0;
const listeners = new Set<() => void>();
let snapshot: readonly ClosedTerminal[] = [];
let disposer: (leafId: number) => void = () => {};

function publish() {
  snapshot = entries.map(({ timer: _timer, ...rest }) => rest);
  for (const listener of listeners) listener();
}

/** The registry's disposeSession, injected so this module stays testable. */
export function setClosedTerminalDisposer(dispose: (leafId: number) => void) { disposer = dispose; }

function findCwd(node: Pane, leafId: number): string | undefined {
  if (node.kind === "leaf") return node.id === leafId ? node.initialCwd : undefined;
  return findCwd(node.a, leafId) ?? findCwd(node.b, leafId);
}

function end(entry: Entry) {
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
  if (!entry.live) return;
  entry.live = false;
  entry.expiresAt = null;
  for (const leafId of leafIds(entry.root)) disposer(leafId);
}

/** Records a closed tab or pane. With retention off, or when the window is
 *  zero, its sessions are disposed now, exactly as before this feature. */
export function retainClosedTerminal(
  closed: { title: string; color?: string; root: Pane; focused: number; origin?: PaneOrigin; tabId?: number; renamed?: boolean },
  retention: ClosedTerminalRetention,
  now = Date.now(),
): ClosedTerminal {
  const ms = RETENTION_MS[retention] ?? 0;
  const entry: Entry = {
    id: ++seq, title: closed.title, color: closed.color, root: closed.root, focused: closed.focused,
    closedAt: now, live: ms > 0, expiresAt: ms > 0 ? now + ms : null, timer: null,
    cwd: findCwd(closed.root, closed.focused), panes: leafIds(closed.root).length, origin: closed.origin,
    ...(closed.tabId === undefined ? {} : { tabId: closed.tabId }),
    ...(closed.renamed ? { renamed: true } : {}),
  };
  entries = [entry, ...entries];
  if (entry.live) {
    entry.timer = setTimeout(() => { end(entry); publish(); }, ms);
  } else {
    for (const leafId of leafIds(entry.root)) disposer(leafId);
  }
  // Bound background shells, then bound remembered entries.
  const live = entries.filter((item) => item.live);
  for (const item of live.slice(MAX_LIVE)) end(item);
  for (const dropped of entries.slice(MAX_ENTRIES)) end(dropped);
  entries = entries.slice(0, MAX_ENTRIES);
  publish();
  return snapshot.find((item) => item.id === entry.id)!;
}

/** Fresh leaf ids with the same split shape, ratios and directories. Saved
 *  output was deleted on close, so these are plain new shells. */
export function reconstructPane(node: Pane): Pane {
  // `restored` reuses the relaunch notice: "layout restored · fresh shell".
  if (node.kind === "leaf") return { ...(newLeaf(node.initialCwd) as Extract<Pane, { kind: "leaf" }>), restored: true };
  return { ...node, a: reconstructPane(node.a), b: reconstructPane(node.b) };
}

/** A live reopen reattaches running shells, so it must not claim a restore. */
function liveRoot(node: Pane): Pane {
  if (node.kind === "leaf") return { ...node, restored: false };
  return { ...node, a: liveRoot(node.a), b: liveRoot(node.b) };
}

export type Reopened = { title: string; color?: string; root: Pane; focused: number; live: boolean; origin?: PaneOrigin; tabId?: number; renamed?: boolean };

/** Removes an entry (the newest by default) and returns what to reopen. Live
 *  entries return their original root so the same sessions reattach. */
export function takeClosedTerminal(id?: number): Reopened | null {
  const entry = id === undefined ? entries[0] : entries.find((item) => item.id === id);
  if (!entry) return null;
  entries = entries.filter((item) => item !== entry);
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
  let result: Reopened;
  if (entry.live) {
    result = { title: entry.title, color: entry.color, root: liveRoot(entry.root), focused: entry.focused, live: true, origin: entry.origin, tabId: entry.tabId, renamed: entry.renamed };
  } else {
    const root = reconstructPane(entry.root);
    const ids = leafIds(root);
    result = { title: entry.title, color: entry.color, root, focused: ids[0], live: false, origin: entry.origin, tabId: entry.tabId, renamed: entry.renamed };
  }
  publish();
  return result;
}

/** Explicit termination of one retained session (Background jobs). The
 *  entry stays available for reconstruction, like endRetainedTerminals. */
export function endClosedTerminal(id: number): boolean {
  const entry = entries.find((item) => item.id === id && item.live);
  if (!entry) return false;
  end(entry);
  publish();
  return true;
}

/** Explicit permanent termination of every retained session. Entries stay
 *  available for reconstruction. */
export function endRetainedTerminals(): number {
  const live = entries.filter((item) => item.live);
  for (const entry of live) end(entry);
  if (live.length) publish();
  return live.length;
}

/** Applies a shorter (or off) retention to sessions already retained. */
export function applyClosedTerminalRetention(retention: ClosedTerminalRetention, now = Date.now()) {
  const ms = RETENTION_MS[retention] ?? 0;
  let changed = false;
  for (const entry of entries) {
    if (!entry.live || entry.expiresAt === null) continue;
    const deadline = entry.closedAt + ms;
    if (ms === 0 || deadline <= now) { end(entry); changed = true; }
    else if (deadline < entry.expiresAt) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.expiresAt = deadline;
      entry.timer = setTimeout(() => { end(entry); publish(); }, deadline - now);
      changed = true;
    }
  }
  if (changed) publish();
}

export function getClosedTerminals(): readonly ClosedTerminal[] { return snapshot; }

export function subscribeClosedTerminals(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useClosedTerminals(): readonly ClosedTerminal[] {
  return useSyncExternalStore(subscribeClosedTerminals, getClosedTerminals, getClosedTerminals);
}

/** Tests only. */
export function resetClosedTerminalsForTests() {
  for (const entry of entries) if (entry.timer) clearTimeout(entry.timer);
  entries = [];
  publish();
}
