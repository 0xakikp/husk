// Server-provided edits (rename, code actions, formatting, workspace/applyEdit).
// Validation here is the first gate only: paths are checked lexically, and the
// native changeset command checks them again after resolving symlinks, so a
// link inside the workspace cannot redirect a write outside it.

import type * as P from "./protocol";
import { uriToPath } from "./client";
import { isPathInWorkspace, normalizeWorkspacePath } from "../ai/workspaceScope";

export interface FileEdits {
  path: string;
  uri: string;
  edits: P.TextEdit[];
  /** The document version the server computed against, when it said. */
  version: number | null;
}

export interface ValidatedEdit {
  files: FileEdits[];
  editCount: number;
}

const MAX_EDIT_FILES = 500;
const MAX_EDITS = 20_000;
const MAX_NEW_TEXT = 16 * 1024 * 1024;
const MAX_INDEX = 2 ** 31 - 1;

function validPosition(p: unknown): p is P.Position {
  const position = p as P.Position | null;
  return !!position && typeof position === "object"
    && Number.isInteger(position.line) && Number.isInteger(position.character)
    && position.line >= 0 && position.character >= 0 && position.line <= MAX_INDEX && position.character <= MAX_INDEX;
}

function before(a: P.Position, b: P.Position) {
  return a.line < b.line || (a.line === b.line && a.character <= b.character);
}

/** A TextEdit with integer, ordered, non-negative positions and string text. */
export function validTextEdit(edit: unknown): edit is P.TextEdit {
  const e = edit as P.TextEdit | null;
  return !!e && typeof e === "object" && typeof e.newText === "string" && e.newText.length <= MAX_NEW_TEXT
    && !!e.range && validPosition(e.range.start) && validPosition(e.range.end) && before(e.range.start, e.range.end);
}

/** Accept only text edits to existing files inside the workspace. Creates,
    renames and deletes are refused, as is any path outside the root. A
    document listed twice is refused: its later ranges would refer to an
    intermediate text Glyph never reviewed. */
export function validateWorkspaceEdit(edit: P.WorkspaceEdit | null | undefined, root: string): { ok: true; edit: ValidatedEdit } | { ok: false; reason: string } {
  if (!edit || typeof edit !== "object") return { ok: false, reason: "The server returned no edit." };
  const workspace = normalizeWorkspacePath(root);
  if (!workspace) return { ok: false, reason: "No workspace folder for this edit." };
  const files: FileEdits[] = [];
  let editCount = 0;
  const add = (uri: unknown, edits: unknown, version: number | null) => {
    const path = typeof uri === "string" ? uriToPath(uri) : null;
    const normalized = path ? normalizeWorkspacePath(path) : "";
    if (!path || !normalized) throw new Error(`Unsupported location: ${String(uri).slice(0, 200)}`);
    if (!isPathInWorkspace(normalized, workspace) || normalized === workspace) throw new Error(`The edit reaches outside the workspace: ${normalized}`);
    if (!Array.isArray(edits) || !edits.every(validTextEdit)) throw new Error(`Malformed edit for ${normalized}.`);
    if (files.some((file) => file.path === normalized)) throw new Error(`The edit lists ${normalized} more than once, which Glyph does not apply.`);
    files.push({ path: normalized, uri: uri as string, edits: edits.map((e) => ({ range: e.range, newText: e.newText })), version });
    editCount += edits.length;
    if (files.length > MAX_EDIT_FILES || editCount > MAX_EDITS) throw new Error(`The edit is too large to review (${files.length} files, ${editCount} changes).`);
  };
  try {
    if (Array.isArray(edit.documentChanges)) {
      for (const change of edit.documentChanges) {
        if (!change || typeof change !== "object") throw new Error("Malformed edit.");
        if ("kind" in change) throw new Error(`Glyph does not let a language server ${String((change as { kind: unknown }).kind)} files.`);
        const document = (change as P.TextDocumentEdit).textDocument;
        if (!document || typeof document !== "object") throw new Error("Malformed edit.");
        const version = typeof document.version === "number" && Number.isInteger(document.version) ? document.version : null;
        add(document.uri, (change as P.TextDocumentEdit).edits, version);
      }
    } else if (edit.changes && typeof edit.changes === "object" && !Array.isArray(edit.changes)) {
      for (const [uri, edits] of Object.entries(edit.changes)) add(uri, edits, null);
    }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  if (!files.length) return { ok: false, reason: "The server returned no changes." };
  return { ok: true, edit: { files, editCount } };
}

/** Line start offsets with \n, \r\n and \r all ending a line (LSP 3.17). */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    if (ch === 13 /* \r */) {
      if (text.charCodeAt(i + 1) === 10) i += 1;
      starts.push(i + 1);
    } else if (ch === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

/** UTF-16 offset of an LSP position. A character past the line's end means
    the line's end; a line past the last means the end of the text. A
    position inside a surrogate pair is refused: it signals an encoding
    mismatch that would split a character. */
export function offsetAt(text: string, starts: number[], position: P.Position): number {
  if (position.line >= starts.length) return text.length;
  const start = starts[position.line];
  let end = position.line + 1 < starts.length ? starts[position.line + 1] : text.length;
  // Exclude the line terminator.
  if (end > start && text.charCodeAt(end - 1) === 10) end -= 1;
  if (end > start && text.charCodeAt(end - 1) === 13) end -= 1;
  const offset = Math.min(start + position.character, end);
  const code = text.charCodeAt(offset);
  const previous = text.charCodeAt(offset - 1);
  if (offset > start && offset < end && code >= 0xdc00 && code <= 0xdfff && previous >= 0xd800 && previous <= 0xdbff) {
    throw new Error("The server placed an edit inside a character (an encoding mismatch).");
  }
  return offset;
}

export interface ResolvedEdit { start: number; end: number; text: string; index: number }

/** Offsets for edits, checked for overlap. Several inserts may share a
    position (array order decides their order) and may precede one replace
    there; anything else touching the same text is refused. */
export function resolveTextEdits(text: string, edits: P.TextEdit[]): ResolvedEdit[] {
  const starts = lineStarts(text);
  const resolved = edits.map((edit, index) => {
    if (!validTextEdit(edit)) throw new Error("The server returned a malformed edit.");
    const start = offsetAt(text, starts, edit.range.start);
    const end = offsetAt(text, starts, edit.range.end);
    if (end < start) throw new Error("The server returned an inverted edit range.");
    return { start, end, text: edit.newText, index };
  });
  const ordered = [...resolved].sort((a, b) => a.start - b.start || a.index - b.index);
  for (let i = 1; i < ordered.length; i += 1) {
    const previous = ordered[i - 1];
    const current = ordered[i];
    if (current.start < previous.end) throw new Error("The server returned overlapping edits.");
    // A replace followed by an insert at its start reorders text the spec
    // does not define; refuse it rather than guess.
    if (current.start === previous.start && previous.end > previous.start) throw new Error("The server returned overlapping edits.");
  }
  return resolved;
}

/** Apply LSP text edits to a string. */
export function applyTextEdits(text: string, edits: P.TextEdit[]): string {
  const ordered = resolveTextEdits(text, edits).sort((a, b) => b.start - a.start || b.index - a.index);
  let out = text;
  for (const edit of ordered) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  return out;
}
