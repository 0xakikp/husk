/**
 * Conversation scope (Phase 08B).
 *
 * What a conversation belongs to. It decides where the conversation is
 * offered and which terminal output it may attach; it never moves the
 * conversation by itself:
 *
 * - standalone: general chat, no workspace.
 * - workspace: a project folder (any tab or pane in it).
 * - tab: one terminal tab's docked chat (`tab-N`).
 * - pane: one terminal pane, identified by its persisted history key so the
 *   binding survives restarts while the layout does. Output from any other
 *   pane is never attached automatically.
 *
 * Existing conversations get a scope derived from fields they already have,
 * so ids, history, drafts, attachments and tasks are untouched.
 */
export type ConversationScope =
  | { kind: "standalone" }
  | { kind: "workspace"; workspacePath: string }
  | { kind: "tab"; tabId: number }
  | { kind: "pane"; paneKey: string; label: string; tabId?: number };

type ScopeSource = {
  id: string;
  source?: "terminal" | "ai-tab";
  tabId?: number;
  workspacePath?: string;
  scope?: unknown;
};

const TAB_ID = /^tab-(\d+)$/;

export function normalizeScope(value: unknown): ConversationScope | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  switch (raw.kind) {
    case "standalone": return { kind: "standalone" };
    case "workspace": return typeof raw.workspacePath === "string" && raw.workspacePath ? { kind: "workspace", workspacePath: raw.workspacePath } : undefined;
    case "tab": return typeof raw.tabId === "number" && Number.isFinite(raw.tabId) ? { kind: "tab", tabId: raw.tabId } : undefined;
    case "pane":
      return typeof raw.paneKey === "string" && raw.paneKey
        ? { kind: "pane", paneKey: raw.paneKey, label: typeof raw.label === "string" && raw.label ? raw.label : "Terminal pane", ...(typeof raw.tabId === "number" ? { tabId: raw.tabId } : {}) }
        : undefined;
    default: return undefined;
  }
}

/** The stored scope, or one derived from the conversation's existing fields. */
export function conversationScope(session: ScopeSource): ConversationScope {
  const stored = normalizeScope(session.scope);
  if (stored) return stored;
  const tab = TAB_ID.exec(session.id);
  if (tab) return { kind: "tab", tabId: Number(tab[1]) };
  if (session.source === "terminal" && typeof session.tabId === "number") return { kind: "tab", tabId: session.tabId };
  if (session.workspacePath) return { kind: "workspace", workspacePath: session.workspacePath };
  return { kind: "standalone" };
}

function folderName(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** Short, human labels: "This pane · Terminal 2", "Workspace · relay". */
export function scopeLabel(scope: ConversationScope, tabName?: (tabId: number) => string | undefined): { kind: string; name: string } {
  switch (scope.kind) {
    case "standalone": return { kind: "Standalone", name: "General" };
    case "workspace": return { kind: "Workspace", name: folderName(scope.workspacePath) };
    case "tab": return { kind: "Tab", name: tabName?.(scope.tabId) ?? `Tab ${scope.tabId}` };
    // Early pane chats stored "Pane · relay"; the kind is shown separately.
    case "pane": return { kind: "Pane", name: scope.label.replace(/^Pane · /, "") || "Terminal" };
  }
}

export type ScopeSurface = {
  tabId?: number;
  paneKey?: string;
  workspacePath?: string;
};

/** Whether terminal output from the focused pane may be attached to this
 *  conversation. A pane conversation accepts only its own pane; others accept
 *  the focused pane as before (their own workspace checks still apply). */
export function mayAttachFocusedPane(scope: ConversationScope, surface: ScopeSurface): boolean {
  if (scope.kind !== "pane") return true;
  return !!surface.paneKey && surface.paneKey === scope.paneKey;
}

/** Ordering for navigation: closest to what is focused first. */
export function scopeRank(scope: ConversationScope, surface: ScopeSurface): number {
  if (scope.kind === "pane") return scope.paneKey === surface.paneKey ? 0 : 4;
  if (scope.kind === "tab") return scope.tabId === surface.tabId ? 1 : 4;
  if (scope.kind === "workspace") return surface.workspacePath && scope.workspacePath === surface.workspacePath ? 2 : 4;
  return 3;
}

export const SCOPE_GROUPS = ["This pane", "This tab", "This workspace", "Standalone", "Elsewhere"] as const;
