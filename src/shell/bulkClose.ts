import { useSyncExternalStore } from "react";
import type { ClosedTerminalRetention } from "../terminal/closedTerminals";
import type { UnsavedChoice, UnsavedFile } from "../editor/closeGuard";
import { terminalWorkKind, type ObservedTerminalWork, type TerminalWorkKind } from "./quitGuard";

/* Close other terminals or files, and those to the right (the tab's menu).
   A bulk close acts on the clicked tab's own kind. Terminals and editor tabs
   are separate runs in the strip, and Glyph always keeps one terminal tab, so
   a close across kinds from a file tab would end every terminal and start a
   new shell. Pinned tabs are never closed this way: they have no close button.

   Nothing closes until every question is answered: running work in the
   terminals (kept running for the retention window, or ended now), unsaved
   editor text (Save, Don't save, Cancel). Cancel at any point closes nothing. */

export type BulkCloseMode = "others" | "right";

/** The tabs a bulk close acts on, among one kind's tabs in strip order. */
export function bulkCloseTargets<T extends { pinned?: boolean }>(tabs: readonly T[], index: number, mode: BulkCloseMode): T[] {
  if (index < 0 || index >= tabs.length) return [];
  return tabs.filter((tab, position) => !tab.pinned && (mode === "others" ? position !== index : position > index));
}

export type CloseWorkItem = Readonly<{
  id: string;
  kind: TerminalWorkKind;
  /** The tab the work runs in. */
  tab: string;
  /** The command, as the status bar shows it (sensitive commands hidden). */
  title: string;
  /** What closing does to it, stated plainly. */
  effect: string;
  /** In a terminal closed earlier and still running, which this close ends. */
  closedEarlier?: boolean;
}>;

export type TerminalClosePlan = Readonly<{
  /** Tab ids in closing order: idle tabs first, so the tabs with running work
   *  are the most recent closes, which the retention window keeps running. */
  order: readonly number[];
  /** Running work to ask about. None: close without asking, as × does. */
  items: readonly CloseWorkItem[];
  /** Closed tabs whose shells keep running for the window, and those ended now. */
  kept: number;
  ended: number;
}>;

type TerminalTab = Readonly<{ id: number; title: string; leaves: readonly number[] }>;

const WINDOW: Record<Exclude<ClosedTerminalRetention, "off">, string> = { "30s": "30 seconds", "2m": "2 minutes", "10m": "10 minutes" };

function keptEffect(kind: TerminalWorkKind, host: string | null, window: string): string {
  const back = "Reopen the tab with Cmd/Ctrl+Shift+T to return to it";
  return kind === "remote-connection"
    ? `The connection${host ? ` to ${host}` : ""} stays open for ${window} after closing. ${back}; after that it closes.`
    : `Keeps running unseen for ${window} after closing. ${back}; after that it ends.`;
}

/** `reason` starts a sentence and ends with the closing that ends the work. */
function endedEffect(kind: TerminalWorkKind, host: string | null, reason: string): string {
  return kind === "remote-connection"
    ? `${reason} ends this connection${host ? ` to ${host}` : ""}. Work on that host stops unless it runs in tmux, screen or nohup.`
    : kind === "remote-command"
      ? `Runs on ${host ?? "the remote host"}. ${reason} ends the connection, so it may stop unless it is detached.`
      : `${reason} ends it.`;
}

/** What closing `tabs` does under the retention policy. Glyph keeps at most
 *  `maxLive` closed terminals running, newest first, so a large close ends
 *  the shells past that, and may end terminals closed earlier that still run. */
export function planTerminalClose(input: {
  tabs: readonly TerminalTab[];
  /** Observed running work in every terminal, closed-but-retained ones included. */
  work: readonly ObservedTerminalWork[];
  retention: ClosedTerminalRetention;
  maxLive: number;
  /** Terminals closed earlier whose shells still run, newest first. */
  retained: readonly TerminalTab[];
}): TerminalClosePlan {
  const workIn = (tab: TerminalTab) => input.work.filter((work) => tab.leaves.includes(work.leafId));
  const idle = input.tabs.filter((tab) => !workIn(tab).length);
  const busy = input.tabs.filter((tab) => workIn(tab).length);
  const order = [...idle, ...busy];
  const window = input.retention === "off" ? null : WINDOW[input.retention];
  const kept = window ? Math.min(input.maxLive, order.length) : 0;
  const limit = `Glyph keeps only ${input.maxLive} closed terminals running, so closing`;
  const items: CloseWorkItem[] = [];
  order.forEach((tab, position) => {
    const keeps = window !== null && position >= order.length - kept;
    for (const work of workIn(tab)) {
      const kind = terminalWorkKind(work);
      items.push({
        id: `term-${work.leafId}`, kind, tab: tab.title, title: work.label,
        effect: keeps ? keptEffect(kind, work.host, window!) : endedEffect(kind, work.host, window ? limit : "Closing"),
      });
    }
  });
  // Terminals closed earlier stay running only while they are among the newest.
  if (window) {
    for (const tab of input.retained.slice(Math.max(0, input.maxLive - order.length))) {
      for (const work of workIn(tab)) {
        const kind = terminalWorkKind(work);
        items.push({ id: `term-${work.leafId}`, kind, tab: tab.title, title: work.label, closedEarlier: true,
          effect: `Closed earlier and still running. ${endedEffect(kind, work.host, `${limit} these tabs`)}` });
      }
    }
  }
  return { order: order.map((tab) => tab.id), items, kept, ended: order.length - kept };
}

/* One pending question at a time; CloseTabsDialog answers it. */
export type CloseQuestion = Readonly<{ count: number; items: readonly CloseWorkItem[]; kept: number; ended: number; window: string | null }>;
type Pending = CloseQuestion & { resolve: (close: boolean) => void };
let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };

/** Resolves true only when the person chooses to close. Nothing running: true, no question. */
export function requestCloseConfirmation(question: CloseQuestion): Promise<boolean> {
  if (!question.items.length) return Promise.resolve(true);
  if (pending) return Promise.resolve(false);
  return new Promise((resolve) => {
    pending = { ...question, resolve: (close) => { pending = null; emit(); resolve(close); } };
    emit();
  });
}

export function useCloseConfirmation(): Pending | null {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => pending);
}

export function retentionWindow(retention: ClosedTerminalRetention): string | null {
  return retention === "off" ? null : WINDOW[retention];
}

/** Closes terminal tabs after asking about any running work in them. */
export async function closeTerminalsInBulk(tabs: readonly TerminalTab[], deps: {
  work: () => readonly ObservedTerminalWork[];
  retained: () => readonly TerminalTab[];
  retention: ClosedTerminalRetention;
  maxLive: number;
  confirm: (question: CloseQuestion) => Promise<boolean>;
  close: (order: readonly number[]) => void;
}): Promise<boolean> {
  if (!tabs.length) return false;
  const plan = planTerminalClose({ tabs, work: deps.work(), retention: deps.retention, maxLive: deps.maxLive, retained: deps.retained() });
  const question = { count: tabs.length, items: plan.items, kept: plan.kept, ended: plan.ended, window: retentionWindow(deps.retention) };
  if (plan.items.length && !await deps.confirm(question)) return false;
  deps.close(plan.order);
  return true;
}

type FileTab = Readonly<{ path: string; name: string; remoteHost?: string | null }>;

/** Closes editor tabs after one question about any unsaved text among them.
 *  Cancel closes none; a file that fails to save stays open. */
export async function closeFilesInBulk(files: readonly FileTab[], deps: {
  unsaved: (path: string) => UnsavedFile["state"] | null;
  confirm: (files: readonly UnsavedFile[]) => Promise<UnsavedChoice>;
  save: (file: FileTab) => Promise<void>;
  remove: (path: string) => void;
  failed: (file: FileTab, error: unknown) => void;
}): Promise<number> {
  const unsaved = files.flatMap((file) => {
    const state = deps.unsaved(file.path);
    return state ? [{ path: file.path, name: file.name, state }] : [];
  });
  const keep = new Set<string>();
  if (unsaved.length) {
    const choice = await deps.confirm(unsaved);
    if (choice === "cancel") return 0;
    if (choice === "save") {
      for (const entry of unsaved) {
        const file = files.find((candidate) => candidate.path === entry.path)!;
        try { await deps.save(file); }
        catch (error) { keep.add(file.path); deps.failed(file, error); }
      }
    }
  }
  const closing = files.filter((file) => !keep.has(file.path));
  for (const file of closing) deps.remove(file.path);
  return closing.length;
}
