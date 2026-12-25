import type { PendingEdit } from "./pendingEdits";
import type { PendingMcpAction } from "./pendingActions";
import type { TerminalTarget } from "./terminalTarget";
import { PROTECTION_LEVEL_LABEL, type ProtectionLevel } from "../guard/policy";

export type ReviewItemKind = "edit" | "integration" | "terminal";
export type ReviewIndicatorItem = {
  id: string;
  kind: ReviewItemKind;
  label: string;
  target: string;
  detail?: string;
};

export type TerminalReviewItem = {
  id: "run" | "workspace-run" | "remote-run";
  sessionId: string;
  command: string;
  target: TerminalTarget;
  workspacePath?: string;
  productionTarget?: string | null;
  /** The Production Guard level the review resolved, when it has one. */
  protection?: ProtectionLevel;
};

/** Only live, explicitly session-owned queue entries count. Applied changes,
 * task events and historical assistant claims are not approval requests. */
export function collectReviewItems(
  sessionId: string,
  edits: readonly PendingEdit[],
  integrations: readonly PendingMcpAction[],
  terminals: readonly TerminalReviewItem[] = [],
): ReviewIndicatorItem[] {
  return [
    ...edits.filter((edit) => edit.sessionId === sessionId).map((edit) => ({
      id: edit.id,
      kind: "edit" as const,
      label: edit.operation === "create" ? "Create file" : edit.operation === "overwrite" ? "Overwrite file" : "Edit file",
      target: `${edit.remoteHost ? `SSH ${edit.remoteHost}` : "Local"} · ${edit.path}`,
    })),
    ...integrations.filter((action) => action.sessionId === sessionId && (action.status ?? "pending") === "pending").map((action) => ({
      id: action.id,
      kind: "integration" as const,
      label: "Integration action",
      // Server/tool identity is authoritative; a generated label need not be.
      target: `${action.request.serverId} · ${action.request.toolName}`,
    })),
    ...terminals.filter((action) => action.sessionId === sessionId).map((action) => ({
      id: action.id,
      kind: "terminal" as const,
      label: action.id === "workspace-run" ? "Choose run folder" : action.id === "remote-run" ? "Run on SSH host" : "Review command",
      target: `${action.target.isRemote ? `SSH ${action.target.host || "host unknown"}` : "Local terminal"} · ${action.target.cwd || "folder unknown"}${action.workspacePath ? ` → chat folder ${action.workspacePath}` : ""}${action.productionTarget ? ` · protected target ${action.productionTarget}` : ""}${action.protection ? ` · ${PROTECTION_LEVEL_LABEL[action.protection]}` : ""}`,
      detail: action.command,
    })),
  ];
}

/** Live reviews in every conversation, counted the way each conversation's
 * indicator lists them. Focus Mode shows this while Ask Glyph is hidden, so a
 * request waiting for approval is never silently out of sight. Entries with
 * no owning conversation are not approval requests here either. */
export function pendingReviewCount(
  edits: readonly PendingEdit[],
  integrations: readonly PendingMcpAction[],
  terminals: readonly TerminalReviewItem[] = [],
): number {
  const sessions = new Set<string>();
  for (const item of [...edits, ...integrations, ...terminals]) if (item.sessionId) sessions.add(item.sessionId);
  let count = 0;
  for (const id of sessions) count += collectReviewItems(id, edits, integrations, terminals).length;
  return count;
}
