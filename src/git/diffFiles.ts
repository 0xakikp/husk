import type { DiffLine } from "./patches";

/* A diff of several files, as `git diff` and a provider's pull request diff
   print it, taken apart for display (PHASE10B §13): one section per file,
   and the rows of a side-by-side view. Display only. A path here is what the
   diff says, which is untrusted text: nothing opens, writes or runs it. */

export type DiffFileKind = "added" | "deleted" | "renamed" | "copied" | "modified";
export type DiffFileSection = {
  /** The path after the change; for a deleted file, the path it had. */
  path: string;
  /** The path before, for a rename or a copy. */
  oldPath: string | null;
  kind: DiffFileKind;
  binary: boolean;
  /** This file's part of the diff, ending with a newline. */
  text: string;
  additions: number;
  deletions: number;
};

const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

/** Git writes an unusual path in quotes, with C escapes and octal bytes. */
export function unquoteGitPath(value: string): string {
  if (value.length < 2 || !value.startsWith("\"") || !value.endsWith("\"")) return value;
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  const inner = value.slice(1, -1);
  const simple: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, "\"": 34, "\\": 92 };
  for (let index = 0; index < inner.length; index++) {
    const character = inner[index]!;
    if (character !== "\\") { bytes.push(...encoder.encode(character)); continue; }
    const octal = /^[0-3][0-7]{2}/.exec(inner.slice(index + 1));
    if (octal) { bytes.push(Number.parseInt(octal[0], 8)); index += 3; continue; }
    const next = inner[index + 1];
    if (next !== undefined && next in simple) { bytes.push(simple[next]!); index++; continue; }
    return value;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(bytes));
}

/** The path of a `--- a/x` or `+++ b/x` line; null for /dev/null. Git adds
 *  a tab after a path with spaces. */
function sidePath(rest: string, prefix: "a/" | "b/"): string | null {
  const value = unquoteGitPath(rest.replace(/\t$/, ""));
  if (value === "/dev/null") return null;
  return value.startsWith(prefix) ? value.slice(2) : value;
}

/** Both paths of `diff --git a/x b/y` when they are the same path, which is
 *  every case that has no rename or `---`/`+++` line to read instead. */
function headerPath(rest: string): string | null {
  if (rest.startsWith("\"")) {
    const match = /^("(?:[^"\\]|\\.)*") ("(?:[^"\\]|\\.)*")$/.exec(rest);
    const first = match ? unquoteGitPath(match[1]!) : null;
    return first?.startsWith("a/") ? first.slice(2) : null;
  }
  const length = (rest.length - 5) / 2;
  if (!Number.isInteger(length) || length < 1) return null;
  const path = rest.slice(2, 2 + length);
  return rest === `a/${path} b/${path}` ? path : null;
}

/** Walks diff lines, telling a hunk's content from everything else. Inside
 *  a hunk a line is content whatever it looks like: a removed line "-- a/x"
 *  reads "--- a/x". The hunk's own counts say where it ends. */
function walk(lines: readonly string[], header: (line: string) => void, content: (line: string, sign: "+" | "-" | " " | "\\") => void): void {
  let remainingOld = 0, remainingNew = 0;
  for (const line of lines) {
    if (remainingOld > 0 || remainingNew > 0) {
      if (line.startsWith("+") && remainingNew > 0) { remainingNew--; content(line, "+"); continue; }
      if (line.startsWith("-") && remainingOld > 0) { remainingOld--; content(line, "-"); continue; }
      if (line.startsWith("\\")) { content(line, "\\"); continue; }
      if ((line.startsWith(" ") || line === "") && remainingOld > 0 && remainingNew > 0) { remainingOld--; remainingNew--; content(line, " "); continue; }
      // Not what the hunk promised: read on as headers.
      remainingOld = 0; remainingNew = 0;
    }
    const hunk = HUNK.exec(line);
    if (hunk) { remainingOld = Number(hunk[1] ?? 1); remainingNew = Number(hunk[2] ?? 1); }
    header(line);
  }
}

function section(lines: string[]): DiffFileSection | null {
  const header = lines[0]!.slice("diff --git ".length);
  // Kept in one object: the callbacks below assign to it.
  const found: { oldSide?: string | null; newSide?: string | null; from: string | null; to: string | null; kind: DiffFileKind; binary: boolean; additions: number; deletions: number } =
    { from: null, to: null, kind: "modified", binary: false, additions: 0, deletions: 0 };
  walk(lines.slice(1), (line) => {
    if (line.startsWith("--- ")) found.oldSide = sidePath(line.slice(4), "a/");
    else if (line.startsWith("+++ ")) found.newSide = sidePath(line.slice(4), "b/");
    else if (line.startsWith("rename from ")) { found.from = unquoteGitPath(line.slice(12)); found.kind = "renamed"; }
    else if (line.startsWith("rename to ")) { found.to = unquoteGitPath(line.slice(10)); found.kind = "renamed"; }
    else if (line.startsWith("copy from ")) { found.from = unquoteGitPath(line.slice(10)); found.kind = "copied"; }
    else if (line.startsWith("copy to ")) { found.to = unquoteGitPath(line.slice(8)); found.kind = "copied"; }
    else if (line.startsWith("new file mode ")) found.kind = "added";
    else if (line.startsWith("deleted file mode ")) found.kind = "deleted";
    else if (line.startsWith("Binary files ") || line === "GIT binary patch") found.binary = true;
  }, (_line, sign) => {
    if (sign === "+") found.additions++;
    else if (sign === "-") found.deletions++;
  });
  const { kind, oldSide, newSide, from, to } = found;
  const path = (kind === "deleted" ? oldSide ?? newSide : newSide ?? oldSide) ?? to ?? headerPath(header) ?? from;
  if (!path) return null;
  const before = kind === "renamed" || kind === "copied" ? from ?? oldSide ?? null : null;
  return { path, oldPath: before && before !== path ? before : null, kind, binary: found.binary, text: `${lines.join("\n")}\n`, additions: found.additions, deletions: found.deletions };
}

/** One section per file. `limited`: there were more than `maxFiles`, or text
 *  Glyph could not place in a file. */
export function splitDiffFiles(text: string, maxFiles = 500): { files: DiffFileSection[]; limited: boolean } {
  const rows = text.split("\n");
  if (rows[rows.length - 1] === "") rows.pop();
  const files: DiffFileSection[] = [];
  let limited = false;
  let current: string[] | null = null;
  const close = () => {
    if (!current) return;
    const parsed = section(current);
    if (parsed && files.length < maxFiles) files.push(parsed);
    else limited = true;
    current = null;
  };
  walk(rows, (line) => {
    if (line.startsWith("diff --git ")) { close(); current = [line]; }
    else if (current) current.push(line);
    else if (line.trim()) limited = true;
  }, (line) => {
    if (current) current.push(line);
    else limited = true;
  });
  close();
  return { files, limited };
}

export type SplitRow =
  | { kind: "hunk" | "meta"; text: string }
  | { kind: "pair"; left: DiffLine | null; right: DiffLine | null };

/** The rows of a side-by-side view: context on both sides, and each run of
 *  removed lines beside the added lines that follow it. */
export function splitRows(lines: readonly DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (line.kind === "hunk" || line.kind === "meta") { rows.push({ kind: line.kind, text: line.text }); index++; continue; }
    if (line.kind === "context") { rows.push({ kind: "pair", left: line, right: line }); index++; continue; }
    const removed: DiffLine[] = [], added: DiffLine[] = [];
    while (lines[index]?.kind === "deletion") removed.push(lines[index++]!);
    while (lines[index]?.kind === "addition") added.push(lines[index++]!);
    for (let row = 0; row < Math.max(removed.length, added.length); row++) rows.push({ kind: "pair", left: removed[row] ?? null, right: added[row] ?? null });
  }
  return rows;
}
