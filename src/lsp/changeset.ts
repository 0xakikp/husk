// Reviewed multi-file changes from language servers (rename, code actions,
// workspace/applyEdit). Prepared against the exact text Glyph will replace,
// shown as a diff, and applied all or nothing:
//   - files not open in the editor are written natively in one changeset;
//   - open files without unsaved changes are written and their editor updated;
//   - open files with unsaved changes are updated in the editor only, never
//     saved behind the person's back.
// The native command refuses if any file on disk changed since the review,
// and rolls back what it wrote if a later file fails. A short-lived Undo puts
// the reviewed text back the same way.

import { useSyncExternalStore } from "react";
import { monaco } from "../editor/monacoEnv";
import { getFileState, markSaved } from "../editor/dirtyStore";
import { applyChangesetScoped, readFileScoped } from "../fs";
import { pathToUri } from "./client";
import * as C from "./convert";
import { applyTextEdits } from "./edits";
import { isWithin, type LanguageServerManager } from "./manager";
import type { EditOutcome, EditReview } from "./bridge";
import type * as P from "./protocol";

const MAX_REVIEW_FILE_BYTES = 2 * 1024 * 1024;

export type ChangeTarget = "disk" | "saved" | "draft";

export interface ChangeFile {
  /** The editor's spelling of the path. */
  path: string;
  /** The canonical path the server and the native command use. */
  serverPath: string;
  before: string;
  after: string;
  target: ChangeTarget;
  edits: P.TextEdit[];
}

export interface PendingChangeset {
  id: number;
  title: string;
  serverName: string;
  /** Canonical trusted root; the native command re-checks every path in it. */
  root: string;
  editorRoot: string;
  key: string;
  generation: number;
  files: ChangeFile[];
  /** Edits that changed nothing once applied. */
  unchanged: number;
  /** Why Glyph doubts the change is complete (EditReview.note). */
  note: string | null;
  state: "ready" | "applying";
  error: string | null;
}

export interface ChangesetDeps {
  manager: LanguageServerManager;
  /** True for a model that belongs to a remote tab (same file: URI space). */
  isRemote(model: monaco.editor.ITextModel): boolean;
  notify(title: string, message: string, variant: "info" | "success" | "warning" | "error", undo?: () => void): void;
}

let current: PendingChangeset | null = null;
let resolver: ((outcome: EditOutcome) => void) | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function emit() { for (const listener of listeners) { try { listener(); } catch { /* listener bug */ } } }
function set(next: PendingChangeset | null) { current = next; emit(); }

export function usePendingChangeset(): PendingChangeset | null {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => current, () => null);
}
export function pendingChangeset() { return current; }

function modelFor(path: string) { return monaco.editor.getModel(monaco.Uri.file(path)); }

/** The text the edit applies to and where the result goes, per file. */
export async function prepareChangeset(review: EditReview, deps: ChangesetDeps): Promise<PendingChangeset> {
  const { manager } = deps;
  const editorRoot = manager.editorRoot(review.key) ?? review.client.root;
  const files: ChangeFile[] = [];
  let unchanged = 0;
  for (const file of review.edit.files) {
    if (!isWithin(file.path, review.client.root)) throw new Error(`The change reaches outside ${review.client.root}.`);
    const path = manager.toEditorPath(review.key, file.path);
    const model = modelFor(path);
    let before: string;
    let target: ChangeTarget;
    let edits = file.edits;
    if (model) {
      if (deps.isRemote(model)) throw new Error(`${path} is open from a remote host; Glyph will not change it with a local server.`);
      const uri = pathToUri(file.path);
      if (file.version !== null && review.client.isOpen(uri) && file.version !== review.client.version(uri)) {
        throw new Error(`${path.split("/").pop()} changed after the server computed this change. Run it again.`);
      }
      before = model.getValue();
      target = getFileState(path) === "clean" ? "saved" : "draft";
      // The editor stores one line ending; match it so editor and disk agree.
      const eol = model.getEOL();
      edits = file.edits.map((edit) => ({ range: edit.range, newText: edit.newText.replace(/\r\n|\r|\n/g, eol) }));
    } else {
      try {
        before = await readFileScoped(file.path, review.client.root, MAX_REVIEW_FILE_BYTES);
      } catch (error) {
        const reason = String(error);
        throw new Error(/limit|exceeds/i.test(reason)
          ? `${file.path} is larger than 2 MB, which Glyph does not change from a language server.`
          : `Could not read ${file.path}: ${reason}`);
      }
      target = "disk";
    }
    const after = applyTextEdits(before, edits);
    if (after === before) { unchanged += 1; continue; }
    files.push({ path, serverPath: file.path, before, after, target, edits });
  }
  return {
    id: nextId++, title: review.title, serverName: review.client.adapter.name, root: review.client.root, editorRoot,
    key: review.key, generation: review.generation, files, unchanged, note: review.note ?? null, state: "ready", error: null,
  };
}

/** Bridge hook: prepare and show a change for review. One at a time. */
export async function reviewChangeset(review: EditReview, deps: ChangesetDeps): Promise<EditOutcome> {
  if (current) return { applied: false, reason: "Another change is waiting for review." };
  let prepared: PendingChangeset;
  try {
    prepared = await prepareChangeset(review, deps);
  } catch (error) {
    return { applied: false, reason: error instanceof Error ? error.message : String(error) };
  }
  if (!prepared.files.length) return { applied: true };
  if (current) return { applied: false, reason: "Another change is waiting for review." };
  return new Promise<EditOutcome>((resolve) => {
    resolver = resolve;
    set(prepared);
  });
}

export function dismissChangeset() {
  if (!current || current.state === "applying") return;
  const resolve = resolver;
  resolver = null;
  set(null);
  resolve?.({ applied: false, reason: "Dismissed." });
}

/** Open models still hold exactly the reviewed (or, for undo, the applied) text. */
function checkModels(files: ChangeFile[], phase: "review" | "undo" = "review") {
  for (const file of files) {
    const name = file.path.split("/").pop();
    if (file.target === "disk") {
      if (modelFor(file.path)) throw new Error(`${name} was opened during review. Run the change again.`);
      continue;
    }
    const model = modelFor(file.path);
    if (!model || model.getValue() !== file.before) {
      throw new Error(phase === "undo" ? `${name} was edited after the change.` : `${name} changed during review. Nothing was written.`);
    }
  }
}

function applyToModels(files: ChangeFile[]): string[] {
  const diverged: string[] = [];
  for (const file of files) {
    if (file.target === "disk") continue;
    const model = modelFor(file.path);
    if (!model || model.getValue() !== file.before) { diverged.push(file.path); continue; }
    model.pushStackElement();
    model.pushEditOperations([], file.edits.map((edit) => ({ range: C.toRange(edit.range), text: edit.newText })), () => null);
    model.pushStackElement();
    if (model.getValue() !== file.after) diverged.push(file.path);
    else if (file.target === "saved") markSaved(file.path, model.getAlternativeVersionId());
  }
  return diverged;
}

/** Tell servers about files changed on disk outside their open documents. */
function announce(manager: LanguageServerManager, files: ChangeFile[], type: 1 | 2 | 3 = 2) {
  const disk = files.filter((file) => file.target === "disk");
  if (!disk.length) return;
  for (const client of manager.runningClients()) {
    const changes = disk.filter((file) => isWithin(file.serverPath, client.root)).map((file) => ({ uri: pathToUri(file.serverPath), type }));
    if (changes.length) client.notify("workspace/didChangeWatchedFiles", { changes });
  }
}

export async function applyPendingChangeset(deps: ChangesetDeps): Promise<void> {
  const pending = current;
  if (!pending || pending.state === "applying") return;
  const fail = (reason: string) => set({ ...pending, state: "ready", error: reason });
  if (deps.manager.editGeneration !== pending.generation) {
    fail("The workspace changed (Git, branch or worktree) since this was computed. Close and run it again.");
    return;
  }
  try { checkModels(pending.files); } catch (error) { fail(error instanceof Error ? error.message : String(error)); return; }
  set({ ...pending, state: "applying", error: null });
  const writes = pending.files.filter((file) => file.target !== "draft");
  try {
    if (writes.length) {
      await applyChangesetScoped(pending.root, writes.map((file) => ({ path: file.serverPath, expected: file.before, contents: file.after })), writes.map((file) => file.path));
    }
  } catch (error) {
    set({ ...pending, state: "ready", error: String(error) });
    return;
  }
  const diverged = applyToModels(pending.files);
  announce(deps.manager, pending.files);
  const resolve = resolver;
  resolver = null;
  set(null);
  resolve?.({ applied: true });
  const drafts = pending.files.filter((file) => file.target === "draft").length;
  const parts = [
    `${pending.files.length} file${pending.files.length === 1 ? "" : "s"} changed`,
    drafts ? `${drafts} open with unsaved changes ${drafts === 1 ? "was" : "were"} updated in the editor, not saved` : "",
    diverged.length ? `the editor copy of ${diverged.map((p) => p.split("/").pop()).join(", ")} kept your newer typing` : "",
  ].filter(Boolean);
  deps.notify(pending.title, parts.join(" · "), diverged.length ? "warning" : "success", () => { void undoChangeset(pending, deps); });
}

/** Put the reviewed text back, with the same all-or-nothing rules. */
export async function undoChangeset(applied: PendingChangeset, deps: ChangesetDeps): Promise<void> {
  // Where each file is now decides how it goes back: a file opened since is
  // restored in the editor, and written only if it has no unsaved changes.
  const reversed = applied.files.map((file): ChangeFile => {
    const model = modelFor(file.path);
    const target: ChangeTarget = !model ? "disk" : getFileState(file.path) === "clean" ? "saved" : "draft";
    return {
      ...file, before: file.after, after: file.before, target,
      edits: [{ range: { start: { line: 0, character: 0 }, end: endOf(file.after) }, newText: file.before }],
    };
  });
  try {
    checkModels(reversed, "undo");
    const writes = reversed.filter((file) => file.target !== "draft");
    if (writes.length) await applyChangesetScoped(applied.root, writes.map((file) => ({ path: file.serverPath, expected: file.before, contents: file.after })), writes.map((file) => file.path));
    applyToModels(reversed);
    announce(deps.manager, reversed);
    deps.notify("Change undone", `${applied.files.length} file${applied.files.length === 1 ? "" : "s"} restored`, "info");
  } catch (error) {
    deps.notify("Could not undo", `${error instanceof Error ? error.message : String(error)} Nothing was restored.`, "error");
  }
}

function endOf(text: string): P.Position {
  const lines = text.split(/\r\n|\r|\n/);
  return { line: lines.length - 1, character: lines[lines.length - 1].length };
}

/** Lines added and removed, for the file list (a quick line diff). */
export function lineDelta(before: string, after: string): { added: number; removed: number } {
  const a = before.split(/\r\n|\r|\n/), b = after.split(/\r\n|\r|\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length - 1, endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) { endA -= 1; endB -= 1; }
  return { added: Math.max(0, endB - start + 1), removed: Math.max(0, endA - start + 1) };
}
