/** Pending edit queue — AI proposes edits, user reviews before applying. */
import { canAutoApplySubscriptionEdits } from "./subscriptionAutoApplySafety";
import { autoApplyPolicy, autoApplyPolicyChecked } from "../guard/autoApply";
import { isPathInWorkspace, normalizeWorkspacePath } from "./workspaceScope";

export interface PendingEdit {
  id: string;
  path: string;
  search: string;
  replace: string;
  /** `create` is a new file; `edit` replaces exactly one verified match. */
  operation?: "create" | "edit" | "overwrite";
  /** The chat that proposed this edit. Older in-memory edits may not have one. */
  sessionId?: string;
  /** The chat scope enforced again when this reviewed edit is applied. */
  workspaceRoot?: string;
  /** Present only for an explicitly enabled SSH workspace. */
  remoteHost?: string;
  timestamp: number;
}

/** In-memory evidence for an approved edit. Keeping the exact before/after
 * lets Undo refuse safely if a file changed again after Husk applied it. */
export interface AppliedEdit {
  id: string;
  sourceEditId?: string;
  path: string;
  operation: "create" | "edit";
  workspaceRoot: string;
  remoteHost?: string;
  sessionId?: string;
  before: string | null;
  after: string;
  /** Files applied together as one change share this, and Undo restores them together. */
  groupId?: string;
  /** Every proposal that produced this file's text (several edits to one file). */
  sourceEditIds?: string[];
  timestamp: number;
}

let pendingEdits: PendingEdit[] = [];
let appliedEdits: AppliedEdit[] = [];
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

export function addPendingEdit(edit: Omit<PendingEdit, "id" | "timestamp">): PendingEdit {
  const item: PendingEdit = {
    ...edit,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: Date.now(),
  };
  pendingEdits.push(item);
  notify();
  return item;
}

export function removePendingEdit(id: string): void {
  pendingEdits = pendingEdits.filter((e) => e.id !== id);
  notify();
}

export function getPendingEdits(): PendingEdit[] {
  return [...pendingEdits];
}

export function clearPendingEdits(): void {
  pendingEdits = [];
  notify();
}

export function getAppliedEdits(sessionId?: string): AppliedEdit[] {
  return appliedEdits.filter((edit) => !sessionId || edit.sessionId === sessionId);
}

/** Keep the newest `keep` entries, dropping a group whole rather than in part,
 * so its Undo never restores only some of its files. */
function trimApplied(list: AppliedEdit[], keep = 40): AppliedEdit[] {
  if (list.length <= keep) return list;
  const dropped = new Set(list.slice(0, list.length - keep).flatMap((edit) => edit.groupId ? [edit.groupId] : []));
  return list.slice(-keep).filter((edit) => !edit.groupId || !dropped.has(edit.groupId));
}

function recordAppliedEdit(edit: PendingEdit, before: string | null, after: string): void {
  if (!edit.workspaceRoot) return;
  appliedEdits = trimApplied([
    ...appliedEdits,
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sourceEditId: edit.id,
      path: edit.path,
      operation: edit.operation === "create" ? "create" as const : "edit" as const,
      workspaceRoot: edit.workspaceRoot,
      remoteHost: edit.remoteHost,
      sessionId: edit.sessionId,
      before,
      after,
      timestamp: Date.now(),
    },
  ]);
  notify();
}

export function subscribePendingEdits(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export type ApplyResult =
  | { ok: true; path: string }
  | { ok: false; path: string; reason: string };

/** Shared by native tools and CLI proposals. Whole-file overwrites and remote
 * writes always need review; the existing protected-path/size policy applies
 * equally to both proposal formats. */
export function isAutoApplyEligible(edit: Omit<PendingEdit, "id" | "timestamp">): boolean {
  if (!edit.workspaceRoot || edit.remoteHost || edit.operation === "overwrite") return false;
  if (edit.operation !== "create" && (!edit.search || !edit.replace)) return false;
  // Production Guard: only Trusted development folders auto-apply.
  if (!autoApplyPolicy(edit.workspaceRoot, [edit.path]).allowed) return false;
  return canAutoApplySubscriptionEdits([edit.operation === "create"
    ? { kind: "create", path: edit.path, content: edit.replace }
    : { kind: "edit", path: edit.path, search: edit.search, replace: edit.replace }]).ok;
}

/** isAutoApplyEligible, and then the same policy with symbolic links
 *  resolved (autoApplyPolicyChecked): what decides before an edit applies
 *  itself. */
export async function isAutoApplyEligibleChecked(edit: Omit<PendingEdit, "id" | "timestamp">): Promise<boolean> {
  if (!isAutoApplyEligible(edit)) return false;
  return (await autoApplyPolicyChecked(edit.workspaceRoot, [edit.path])).allowed;
}

/** Return a literal replacement only when its complete target is unambiguous. */
export function replaceVerifiedEdit(current: string, edit: Pick<PendingEdit, "operation" | "search" | "replace">): string {
  if (edit.operation === "overwrite") {
    if (current !== edit.search) throw new Error("the file changed since this overwrite was proposed");
    return edit.replace;
  }
  if (!edit.search) throw new Error("empty search text is not a valid edit");
  const start = current.indexOf(edit.search);
  if (start < 0) throw new Error("the file changed since this edit was proposed");
  if (current.indexOf(edit.search, start + 1) >= 0) throw new Error("search text matches more than once; request a unique edit");
  return current.slice(0, start) + edit.replace + current.slice(start + edit.search.length);
}

/** Re-check the live permission and scope at application time, including after
 * asynchronous reads. A queued proposal cannot outlive a revoked permission. */
async function requireEditAuthority(edit: Pick<PendingEdit, "sessionId" | "workspaceRoot" | "remoteHost">, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new Error("the request was cancelled");
  if (!edit.sessionId || !edit.workspaceRoot) throw new Error("this edit has no chat scope; discard it and ask again");
  const { getPrefs } = await import("../settings/preferences");
  const prefs = getPrefs();
  if (!prefs.aiEnabled || !prefs.aiFileToolsEnabled) throw new Error("workspace actions are disabled in Settings → Agents");
  const { getAllSessions } = await import("./sessionStore");
  const session = getAllSessions().find((item) => item.id === edit.sessionId);
  if (!session?.workspaceEditAccess) throw new Error("workspace edits are disabled for this chat");
  if (edit.remoteHost) {
    if (session.remoteWorkspace?.host !== edit.remoteHost || session.remoteWorkspace?.path !== edit.workspaceRoot) {
      throw new Error("the chat's remote workspace changed; discard this proposal and ask again");
    }
    const { getActiveRemoteTerminal } = await import("./terminalContext");
    const active = getActiveRemoteTerminal();
    if (!active.isRemote || active.host !== edit.remoteHost) throw new Error("the active SSH host changed; review this edit again in the intended terminal");
  } else {
    const current = normalizeWorkspacePath(session.workspacePath);
    if (session.remoteWorkspace || !isPathInWorkspace(current, edit.workspaceRoot) || !isPathInWorkspace(edit.workspaceRoot, current)) {
      throw new Error("the chat's workspace changed; discard this proposal and ask again");
    }
  }
  if (signal?.aborted) throw new Error("the request was cancelled");
}

/**
 * Write one queued edit to disk.
 *
 * Until this existed, "Accept all pending edits" and "Reject all pending edits"
 * were byte-for-byte identical — both merely dropped the queue and toasted
 * success — so no proposed edit was ever applied while the AI reported that it
 * had edited the file. Nothing anywhere performed the search/replace.
 *
 * The search text is re-checked against the file at apply time, because the file
 * may have changed since the model proposed the edit. Only the first occurrence
 * is replaced: `search` comes from a model that was told to include surrounding
 * whitespace for uniqueness, and a blind replace-all could rewrite unintended
 * matches.
 */
export async function applyPendingEdit(edit: PendingEdit, options: { signal?: AbortSignal } = {}): Promise<ApplyResult> {
  try {
    await requireEditAuthority(edit, options.signal);
  } catch (error) {
    return { ok: false, path: edit.path, reason: error instanceof Error ? error.message : String(error) };
  }
  if (edit.remoteHost) {
    if (!edit.workspaceRoot) {
      return { ok: false, path: edit.path, reason: "this remote edit has no workspace scope; discard it and ask again" };
    }
    const remoteRoot = edit.workspaceRoot;
    const { getActiveRemoteTerminal } = await import("./terminalContext");
    const active = getActiveRemoteTerminal();
    if (!active.isRemote || active.host !== edit.remoteHost) {
      return { ok: false, path: edit.path, reason: `focus the SSH terminal for ${edit.remoteHost} before applying this change` };
    }
    const { sshCreateFileScoped, sshReadFileScoped, sshWriteFileScoped } = await import("../remote/remoteFs");
    try {
      if (edit.operation === "create") {
        const existing = await sshReadFileScoped(edit.remoteHost, remoteRoot, edit.path).catch(() => null);
        if (existing !== null) {
          return { ok: false, path: edit.path, reason: "the remote file now exists; review it before replacing anything" };
        }
        await requireEditAuthority(edit, options.signal);
        await sshCreateFileScoped(edit.remoteHost, remoteRoot, edit.path, edit.replace);
        recordAppliedEdit(edit, null, edit.replace);
        return { ok: true, path: edit.path };
      }
      const current = await sshReadFileScoped(edit.remoteHost, remoteRoot, edit.path);
      const after = replaceVerifiedEdit(current, edit);
      await requireEditAuthority(edit, options.signal);
      await sshWriteFileScoped(edit.remoteHost, remoteRoot, edit.path, after);
      recordAppliedEdit(edit, current, after);
      return { ok: true, path: edit.path };
    } catch (error) {
      return { ok: false, path: edit.path, reason: error instanceof Error ? error.message : String(error) };
    }
  }
  const { createDirScoped, readFileScoped, writeFileScoped, writeNewFileScoped } = await import("../fs");
  const workspaceRoot = edit.workspaceRoot;
  if (!workspaceRoot) {
    return {
      ok: false,
      path: edit.path,
      reason: "this proposed edit has no workspace scope; discard it and ask again from a scoped chat",
    };
  }
  try {
    if (edit.operation === "create") {
      const parent = edit.path.slice(0, edit.path.lastIndexOf("/"));
      await requireEditAuthority(edit, options.signal);
      if (parent) await createDirScoped(parent, workspaceRoot).catch(() => {});
      await requireEditAuthority(edit, options.signal);
      await writeNewFileScoped(edit.path, edit.replace, workspaceRoot);
      recordAppliedEdit(edit, null, edit.replace);
      return { ok: true, path: edit.path };
    }
    const current = await readFileScoped(edit.path, workspaceRoot);
    const after = replaceVerifiedEdit(current, edit);
    await requireEditAuthority(edit, options.signal);
    await writeFileScoped(edit.path, after, workspaceRoot);
    recordAppliedEdit(edit, current, after);
    return { ok: true, path: edit.path };
  } catch (e) {
    return { ok: false, path: edit.path, reason: e instanceof Error ? e.message : String(e) };
  }
}

export type ApplySetResult =
  | { ok: true; files: number; edits: number }
  | { ok: false; reason: string };

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Apply one chat's proposed local edits as a single change (Phase 10A §18).
 *
 * Each file's new text comes from its current text and every edit proposed
 * for it, in order, with the same unique-match rules as a single edit. The
 * native changeset then writes every file or none: it refuses if any file
 * changed after it was read here, and puts back what it already wrote if a
 * later file fails. Undo restores the whole set the same way.
 */
export async function applyPendingEditSet(edits: PendingEdit[], options: { signal?: AbortSignal } = {}): Promise<ApplySetResult> {
  if (edits.length === 0) return { ok: true, files: 0, edits: 0 };
  const first = edits[0];
  const root = first.workspaceRoot;
  if (!root || edits.some((edit) => edit.remoteHost || edit.workspaceRoot !== root || edit.sessionId !== first.sessionId)) {
    return { ok: false, reason: "these edits do not belong to one chat's local workspace; apply them one at a time" };
  }
  try {
    await requireEditAuthority(first, options.signal);
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
  const { applyChangesetScoped, createDirScoped, readFileScoped } = await import("../fs");
  const byPath = new Map<string, PendingEdit[]>();
  for (const edit of edits) byPath.set(edit.path, [...(byPath.get(edit.path) ?? []), edit]);
  const files: Array<{ path: string; before: string | null; after: string; sources: string[] }> = [];
  try {
    for (const [path, list] of byPath) {
      const name = path.split("/").pop() || path;
      let before: string | null = null;
      let text: string;
      if (list[0].operation === "create") {
        const existing = await readFileScoped(path, root).then((value) => value, () => null);
        if (existing !== null) throw new Error(`${name} already exists; review it before replacing anything`);
        text = list[0].replace;
      } else {
        before = await readFileScoped(path, root);
        text = replaceVerifiedEdit(before, list[0]);
      }
      for (const edit of list.slice(1)) {
        if (edit.operation === "create") throw new Error(`${name} is created after other edits to it; ask again`);
        try { text = replaceVerifiedEdit(text, edit); } catch (error) { throw new Error(`${name}: ${reasonOf(error)}`); }
      }
      files.push({ path, before, after: text, sources: list.map((edit) => edit.id) });
    }
    for (const file of files) {
      const parent = file.path.slice(0, file.path.lastIndexOf("/"));
      if (file.before === null && parent) await createDirScoped(parent, root).catch(() => {});
    }
    const changed = files.filter((file) => file.before !== file.after);
    // A checkpoint of the repository first (PHASE10B §3), so the whole set
    // can be put back from Source Control even after Undo is gone. It is best
    // effort: outside a repository, or if Git refuses, the set still applies.
    // Permission is checked again after it, right before the write.
    if (changed.length > 0) {
      const { checkpointBefore } = await import("../git/checkpoints");
      await checkpointBefore(root, `Before AI edits to ${changed.length} file${changed.length === 1 ? "" : "s"}`);
    }
    await requireEditAuthority(first, options.signal);
    await applyChangesetScoped(root, changed.map((file) => ({ path: file.path, expected: file.before, contents: file.after })), changed.map((file) => file.path));
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
  const groupId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const now = Date.now();
  appliedEdits = trimApplied([
    ...appliedEdits,
    ...files.map((file) => ({
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      sourceEditId: file.sources[0],
      sourceEditIds: file.sources,
      path: file.path,
      operation: file.before === null ? "create" as const : "edit" as const,
      workspaceRoot: root,
      sessionId: first.sessionId,
      before: file.before,
      after: file.after,
      groupId,
      timestamp: now,
    })),
  ], Math.max(40, files.length));
  notify();
  return { ok: true, files: files.length, edits: edits.length };
}

/** Undo a change applied by applyPendingEditSet, all or nothing: only if
 * every file still holds exactly the text Glyph wrote. */
export async function undoAppliedEditGroup(groupId: string): Promise<ApplySetResult> {
  const group = appliedEdits.filter((edit) => edit.groupId === groupId);
  if (group.length === 0) return { ok: false, reason: "this change is no longer available to undo" };
  const { applyChangesetScoped } = await import("../fs");
  const changed = group.filter((edit) => edit.before !== edit.after);
  try {
    await applyChangesetScoped(group[0].workspaceRoot, changed.map((edit) => ({ path: edit.path, expected: edit.after, contents: edit.before })), changed.map((edit) => edit.path));
  } catch (error) {
    return { ok: false, reason: reasonOf(error).replace("changed after it was reviewed; nothing was written", "changed after Glyph applied it; nothing was undone") };
  }
  appliedEdits = appliedEdits.filter((edit) => edit.groupId !== groupId);
  notify();
  return { ok: true, files: group.length, edits: group.reduce((sum, edit) => sum + (edit.sourceEditIds?.length ?? 1), 0) };
}

/** Undo only if the exact file content Husk wrote is still present. This makes
 * Undo safe around a subsequent user save or a different tool changing it. */
export async function undoAppliedEdit(edit: AppliedEdit): Promise<ApplyResult> {
  if (edit.remoteHost) {
    const { getActiveRemoteTerminal } = await import("./terminalContext");
    const active = getActiveRemoteTerminal();
    if (!active.isRemote || active.host !== edit.remoteHost) {
      return { ok: false, path: edit.path, reason: `focus the SSH terminal for ${edit.remoteHost} before undoing this change` };
    }
    const { sshDeleteFileScoped, sshReadFileScoped, sshWriteFileScoped } = await import("../remote/remoteFs");
    try {
      const current = await sshReadFileScoped(edit.remoteHost, edit.workspaceRoot, edit.path);
      if (current !== edit.after) {
        return { ok: false, path: edit.path, reason: "the remote file changed after Glyph applied this edit, so it cannot be undone safely" };
      }
      if (edit.operation === "create") await sshDeleteFileScoped(edit.remoteHost, edit.workspaceRoot, edit.path);
      else if (edit.before !== null) await sshWriteFileScoped(edit.remoteHost, edit.workspaceRoot, edit.path, edit.before);
      appliedEdits = appliedEdits.filter((item) => item.id !== edit.id);
      notify();
      return { ok: true, path: edit.path };
    } catch (error) {
      return { ok: false, path: edit.path, reason: error instanceof Error ? error.message : String(error) };
    }
  }
  const { deleteFileScoped, readFileScoped, writeFileScoped } = await import("../fs");
  try {
    const current = await readFileScoped(edit.path, edit.workspaceRoot);
    if (current !== edit.after) {
      return {
        ok: false,
        path: edit.path,
        reason: "the file changed after Glyph applied this edit, so it cannot be undone safely",
      };
    }
    if (edit.operation === "create") {
      await deleteFileScoped(edit.path, edit.workspaceRoot);
    } else if (edit.before !== null) {
      await writeFileScoped(edit.path, edit.before, edit.workspaceRoot);
    }
    appliedEdits = appliedEdits.filter((item) => item.id !== edit.id);
    notify();
    return { ok: true, path: edit.path };
  } catch (error) {
    return {
      ok: false,
      path: edit.path,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}
