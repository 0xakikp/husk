import { tabRefKey, visualTabOrder, type TabRef, type TabStripState } from "../shell/tabOrder";
import type { ActiveTab } from "../shell/types";

/**
 * Previews in the workspace strip's order. The strip, ⌘1–9, Ctrl+Tab and the
 * Tab Navigator all read this one order, so previews sit where they show:
 * after the files, before Settings and an unpinned Ask Glyph tab.
 */

export type PreviewTabRef = { kind: "preview"; id: string };
export type WorkspaceTabRef = TabRef | PreviewTabRef;

export function workspaceTabOrder(state: TabStripState & { previews: readonly { id: string }[] }): WorkspaceTabRef[] {
  const order: WorkspaceTabRef[] = visualTabOrder(state);
  const tail: WorkspaceTabRef[] = [];
  // Settings and an unpinned Ask Glyph tab end the strip; previews go before them.
  while (order.length) {
    const last = order[order.length - 1];
    if (last.kind === "settings" || (last.kind === "ai" && !state.aiPinned)) tail.unshift(order.pop()!);
    else break;
  }
  return [...order, ...state.previews.map((preview): PreviewTabRef => ({ kind: "preview", id: preview.id })), ...tail];
}

export function workspaceTabKey(ref: WorkspaceTabRef): string {
  return ref.kind === "preview" ? `preview:${ref.id}` : tabRefKey(ref);
}

/** The tab that owns the active view, previews included. */
export function workspaceActiveRef(active: ActiveTab): WorkspaceTabRef | null {
  switch (active.kind) {
    case "term": return { kind: "term", id: active.id };
    case "file": return { kind: "file", path: active.path };
    case "settings": return { kind: "settings" };
    case "ai": return { kind: "ai" };
    case "preview": return { kind: "preview", id: active.id };
    default: return null;
  }
}

/** The tab `delta` places from `current`, wrapping at either end. */
export function stepWorkspaceTab(order: readonly WorkspaceTabRef[], current: WorkspaceTabRef | null, delta: 1 | -1): WorkspaceTabRef | null {
  if (!order.length) return null;
  const key = current ? workspaceTabKey(current) : null;
  const index = key === null ? -1 : order.findIndex((ref) => workspaceTabKey(ref) === key);
  if (index < 0) return delta === 1 ? order[0] : order[order.length - 1];
  return order[(index + delta + order.length) % order.length];
}

/** The tab visited most recently, other than the preview `leaving`: where
 *  the workspace goes when that preview's tab closes or moves beside it. */
export function tabBefore(order: readonly WorkspaceTabRef[], leaving: string, rank: (key: string) => number): WorkspaceTabRef | null {
  let best: WorkspaceTabRef | null = null;
  for (const ref of order) {
    if (ref.kind === "preview" && ref.id === leaving) continue;
    if (!best || rank(workspaceTabKey(ref)) > rank(workspaceTabKey(best))) best = ref;
  }
  return best;
}
