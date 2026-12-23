import type { TerminalReviewItem } from "./reviewIndicatorItems";

/**
 * Pending terminal-run approvals, keyed by the composer that holds them.
 * The composer stays the source of truth (its approval cards run the command);
 * this mirror only lets "Needs you" list and navigate to approvals waiting in
 * other conversations. It carries no permission and cannot run anything.
 */
const byOwner = new Map<string, readonly TerminalReviewItem[]>();
const listeners = new Set<() => void>();
let snapshot: readonly TerminalReviewItem[] = [];

function emit() {
  snapshot = [...byOwner.values()].flat();
  listeners.forEach((listener) => listener());
}

export function publishTerminalRuns(owner: string, items: readonly TerminalReviewItem[]): void {
  const previous = byOwner.get(owner) ?? [];
  if (previous.length === items.length && previous.every((item, index) => item === items[index])) return;
  if (items.length) byOwner.set(owner, items); else byOwner.delete(owner);
  emit();
}

export function getPendingTerminalRuns(): readonly TerminalReviewItem[] {
  return snapshot;
}

export function subscribePendingTerminalRuns(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/* A reveal requested before switching conversations, consumed once by the
   indicator of the conversation it targets. */
let queuedReveal: { sessionId: string; id: string; kind: string } | null = null;
export function queueReviewReveal(next: { sessionId: string; id: string; kind: string }): void { queuedReveal = next; }
export function takeQueuedReveal(sessionId: string): { id: string; kind: string } | null {
  if (!queuedReveal || queuedReveal.sessionId !== sessionId) return null;
  const value = queuedReveal;
  queuedReveal = null;
  return value;
}
