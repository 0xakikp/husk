import type { ActiveTab } from "./types";

/** One tab in the workspace strip. */
export type TabRef =
  | { kind: "term"; id: number }
  | { kind: "file"; path: string }
  | { kind: "settings" }
  | { kind: "ai" };

export type TabStripState = {
  termTabs: readonly { id: number }[];
  openFiles: readonly { path: string; pinned?: boolean }[];
  settingsOpen: boolean;
  aiOpen: boolean;
  aiPinned: boolean;
};

/** The order the strip shows tabs in (TabBar renders in this order):
 *  pinned Ask Glyph, pinned files, terminals (pinned first), other files,
 *  Settings, then Ask Glyph. ⌘1–9, Ctrl+Tab and the Tab Navigator use it, so
 *  "the third tab" is the third one the person sees. */
export function visualTabOrder(state: TabStripState): TabRef[] {
  const order: TabRef[] = [];
  if (state.aiOpen && state.aiPinned) order.push({ kind: "ai" });
  const files = stripFiles(state.openFiles);
  const pinned = files.filter((file) => file.pinned).length;
  for (const file of files.slice(0, pinned)) order.push({ kind: "file", path: file.path });
  for (const tab of state.termTabs) order.push({ kind: "term", id: tab.id });
  for (const file of files.slice(pinned)) order.push({ kind: "file", path: file.path });
  if (state.settingsOpen) order.push({ kind: "settings" });
  if (state.aiOpen && !state.aiPinned) order.push({ kind: "ai" });
  return order;
}

/** Editor tabs in the order the strip shows them: pinned files sit before
 *  the terminals and the others after them, each in open order. */
export function stripFiles<T extends { pinned?: boolean }>(files: readonly T[]): T[] {
  return [...files.filter((file) => file.pinned), ...files.filter((file) => !file.pinned)];
}

export function tabRefKey(ref: TabRef): string {
  return ref.kind === "term" ? `term:${ref.id}` : ref.kind === "file" ? `file:${ref.path}` : ref.kind;
}

/** The tab that owns the active view. Views without a tab of their own, such
 *  as History or Issues, have none. */
export function activeTabRef(active: ActiveTab): TabRef | null {
  switch (active.kind) {
    case "term": return { kind: "term", id: active.id };
    case "file": return { kind: "file", path: active.path };
    case "settings": return { kind: "settings" };
    case "ai": return { kind: "ai" };
    default: return null;
  }
}

/** The tab `delta` places from `current`, wrapping at either end. With no
 *  current tab in the strip, forward starts at the first tab and back at the
 *  last. */
export function stepTab(order: readonly TabRef[], current: TabRef | null, delta: 1 | -1): TabRef | null {
  if (!order.length) return null;
  const key = current ? tabRefKey(current) : null;
  const index = key === null ? -1 : order.findIndex((ref) => tabRefKey(ref) === key);
  if (index < 0) return delta === 1 ? order[0] : order[order.length - 1];
  return order[(index + delta + order.length) % order.length];
}
