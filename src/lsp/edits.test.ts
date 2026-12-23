import { describe, expect, it } from "vitest";
import { applyTextEdits, lineStarts, offsetAt, resolveTextEdits, validateWorkspaceEdit } from "./edits";
import type * as P from "./protocol";

const range = (sl: number, sc: number, el: number, ec: number): P.Range => ({ start: { line: sl, character: sc }, end: { line: el, character: ec } });
const edit = (sl: number, sc: number, el: number, ec: number, newText: string): P.TextEdit => ({ range: range(sl, sc, el, ec), newText });
const ROOT = "/work/app";

describe("validateWorkspaceEdit", () => {
  it("accepts text edits to files inside the workspace, preferring documentChanges", () => {
    const result = validateWorkspaceEdit({
      changes: { "file:///work/app/ignored.ts": [edit(0, 0, 0, 0, "x")] },
      documentChanges: [{ textDocument: { uri: "file:///work/app/src/a.ts", version: 3 }, edits: [edit(0, 0, 0, 1, "b")] }],
    }, ROOT);
    expect(result).toEqual({ ok: true, edit: { files: [{ path: "/work/app/src/a.ts", uri: "file:///work/app/src/a.ts", edits: [edit(0, 0, 0, 1, "b")], version: 3 }], editCount: 1 } });
  });

  it("decodes percent-encoded paths and keeps null versions", () => {
    const result = validateWorkspaceEdit({ changes: { "file:///work/app/my%20file.ts": [edit(0, 0, 0, 0, "x")] } }, ROOT);
    expect(result.ok && result.edit.files[0]).toMatchObject({ path: "/work/app/my file.ts", version: null });
  });

  it.each([
    ["outside the root", { changes: { "file:///etc/passwd": [edit(0, 0, 0, 0, "x")] } }, /outside the workspace/],
    ["a sibling with the root as prefix", { changes: { "file:///work/app-evil/a.ts": [edit(0, 0, 0, 0, "x")] } }, /outside the workspace/],
    ["a dot-dot escape", { changes: { "file:///work/app/../other/a.ts": [edit(0, 0, 0, 0, "x")] } }, /outside the workspace/],
    ["the root itself", { changes: { "file:///work/app": [edit(0, 0, 0, 0, "x")] } }, /outside the workspace/],
    ["a remote host", { changes: { "file://evil.example/work/app/a.ts": [edit(0, 0, 0, 0, "x")] } }, /Unsupported location/],
    ["another scheme", { changes: { "untitled:Untitled-1": [edit(0, 0, 0, 0, "x")] } }, /Unsupported location/],
    ["a create", { documentChanges: [{ kind: "create" as const }] }, /create files/],
    ["a rename", { documentChanges: [{ kind: "rename" as const }] }, /rename files/],
    ["a delete", { documentChanges: [{ kind: "delete" as const }] }, /delete files/],
    ["an inverted range", { changes: { "file:///work/app/a.ts": [edit(2, 0, 1, 0, "x")] } }, /Malformed/],
    ["a fractional position", { changes: { "file:///work/app/a.ts": [{ range: range(0, 0.5, 0, 1), newText: "" }] } }, /Malformed/],
    ["a negative position", { changes: { "file:///work/app/a.ts": [edit(-1, 0, 0, 0, "")] } }, /Malformed/],
    ["non-string text", { changes: { "file:///work/app/a.ts": [{ range: range(0, 0, 0, 0), newText: 1 as unknown as string }] } }, /Malformed/],
  ])("refuses %s", (_name, edit, reason) => {
    const result = validateWorkspaceEdit(edit as P.WorkspaceEdit, ROOT);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(reason);
  });

  it("refuses a document listed twice", () => {
    const result = validateWorkspaceEdit({ documentChanges: [
      { textDocument: { uri: "file:///work/app/a.ts", version: 1 }, edits: [edit(0, 0, 0, 0, "x")] },
      { textDocument: { uri: "file:///work/app/a.ts", version: 1 }, edits: [edit(1, 0, 1, 0, "y")] },
    ] }, ROOT);
    expect(!result.ok && result.reason).toMatch(/more than once/);
  });

  it("refuses an edit too large to review", () => {
    const changes: Record<string, P.TextEdit[]> = {};
    for (let i = 0; i < 501; i += 1) changes[`file:///work/app/f${i}.ts`] = [edit(0, 0, 0, 0, "x")];
    expect(validateWorkspaceEdit({ changes }, ROOT).ok).toBe(false);
  });

  it("refuses an empty or missing edit", () => {
    expect(validateWorkspaceEdit(null, ROOT).ok).toBe(false);
    expect(validateWorkspaceEdit({ changes: {} }, ROOT).ok).toBe(false);
    expect(validateWorkspaceEdit({ changes: { "file:///work/app/a.ts": [] } }, ROOT)).toMatchObject({ ok: true });
  });
});

describe("positions", () => {
  it("ends lines at \\n, \\r\\n and \\r", () => {
    expect(lineStarts("a\nb\r\nc\rd")).toEqual([0, 2, 5, 7]);
  });

  it("clamps past the end of a line and of the text, excluding the terminator", () => {
    const text = "ab\r\ncd";
    const starts = lineStarts(text);
    expect(offsetAt(text, starts, { line: 0, character: 99 })).toBe(2);
    expect(offsetAt(text, starts, { line: 5, character: 0 })).toBe(text.length);
  });

  it("refuses a position inside a surrogate pair", () => {
    const text = "a😀b";
    const starts = lineStarts(text);
    expect(offsetAt(text, starts, { line: 0, character: 3 })).toBe(3);
    expect(() => offsetAt(text, starts, { line: 0, character: 2 })).toThrow(/inside a character/);
  });
});

describe("applying", () => {
  it("applies edits against the original text regardless of their order", () => {
    expect(applyTextEdits("let a = 1;\nlet b = a;", [edit(1, 8, 1, 9, "c"), edit(0, 4, 0, 5, "c")])).toBe("let c = 1;\nlet b = c;");
  });

  it("orders inserts at one position by array order, before a replace there", () => {
    expect(applyTextEdits("abc", [edit(0, 1, 0, 1, "1"), edit(0, 1, 0, 1, "2"), edit(0, 1, 0, 2, "X")])).toBe("a12Xc");
  });

  it("refuses overlaps, and a replace followed by an insert at its start", () => {
    expect(() => resolveTextEdits("abcdef", [edit(0, 0, 0, 3, "x"), edit(0, 2, 0, 4, "y")])).toThrow(/overlapping/);
    expect(() => resolveTextEdits("abcdef", [edit(0, 1, 0, 3, "x"), edit(0, 1, 0, 1, "y")])).toThrow(/overlapping/);
  });

  it("keeps Windows and old Mac line endings intact", () => {
    expect(applyTextEdits("one\r\ntwo\r\n", [edit(1, 0, 1, 3, "2")])).toBe("one\r\n2\r\n");
    expect(applyTextEdits("one\rtwo", [edit(1, 0, 1, 3, "2")])).toBe("one\r2");
  });

  it("handles astral characters in UTF-16 columns", () => {
    expect(applyTextEdits("😀 x", [edit(0, 3, 0, 4, "y")])).toBe("😀 y");
  });
});
