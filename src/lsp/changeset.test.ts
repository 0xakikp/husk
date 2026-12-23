import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

const env = vi.hoisted(() => ({ models: new Map<string, unknown>() }));
const fs = vi.hoisted(() => ({ applyChangesetScoped: vi.fn(), readFileScoped: vi.fn() }));

vi.mock("../editor/monacoEnv", () => ({
  monaco: {
    Uri: { file: (path: string) => ({ path }) },
    editor: { getModel: (uri: { path: string }) => env.models.get(uri.path) ?? null },
  },
}));
vi.mock("../fs", () => fs);

import { clearState, getFileState, markModified } from "../editor/dirtyStore";
import type { EditReview } from "./bridge";
import {
  applyPendingChangeset, dismissChangeset, lineDelta, pendingChangeset, prepareChangeset, reviewChangeset, type ChangesetDeps,
} from "./changeset";
import { lineStarts, offsetAt } from "./edits";
import type { LanguageServerManager } from "./manager";
import type * as P from "./protocol";

type MonacoRange = { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number };

class FakeModel {
  version = 1;
  remote = false;
  constructor(public value: string, private eol = "\n") {}
  getValue() { return this.value; }
  getEOL() { return this.eol; }
  getAlternativeVersionId() { return this.version; }
  pushStackElement() {}
  pushEditOperations(_selections: unknown, operations: Array<{ range: MonacoRange; text: string }>) {
    const starts = lineStarts(this.value);
    const at = (line: number, column: number) => offsetAt(this.value, starts, { line: line - 1, character: column - 1 });
    const resolved = operations
      .map((op, index) => ({ start: at(op.range.startLineNumber, op.range.startColumn), end: at(op.range.endLineNumber, op.range.endColumn), text: op.text, index }))
      .sort((a, b) => b.start - a.start || b.index - a.index);
    for (const edit of resolved) this.value = this.value.slice(0, edit.start) + edit.text + this.value.slice(edit.end);
    this.version += 1;
    return null;
  }
}

const range = (line: number, from: number, to: number): P.Range => ({ start: { line, character: from }, end: { line, character: to } });
const rename = (line: number, from: number, to: number, newText: string): P.TextEdit => ({ range: range(line, from, to), newText });

let disk: Map<string, string>;
let notify: Mock<ChangesetDeps["notify"]>;
let serverNotify: Mock<(method: string, params?: unknown) => void>;
let generation: number;
let clientVersions: Map<string, number>;

const client = {
  root: "/w",
  adapter: { name: "Fake LS" },
  isOpen: (uri: string) => clientVersions.has(uri),
  version: (uri: string) => clientVersions.get(uri) ?? 0,
  get notify() { return serverNotify; },
};

function deps(): ChangesetDeps {
  const manager = {
    get editGeneration() { return generation; },
    editorRoot: () => "/w",
    toEditorPath: (_key: string, path: string) => path,
    runningClients: () => [client],
  } as unknown as LanguageServerManager;
  return { manager, isRemote: (model) => (model as unknown as FakeModel).remote, notify };
}

function review(files: Array<{ path: string; edits: P.TextEdit[]; version?: number | null }>): EditReview {
  return {
    title: "Rename count", key: "k", generation: 0, client: client as unknown as EditReview["client"],
    edit: { files: files.map((f) => ({ path: f.path, uri: `file://${f.path}`, edits: f.edits, version: f.version ?? null })), editCount: files.length },
  };
}

function open(path: string, text: string, state: "clean" | "dirty" = "clean", eol = "\n") {
  const model = new FakeModel(text, eol);
  env.models.set(path, model);
  if (state === "dirty") markModified(path, 5);
  return model;
}

beforeEach(() => {
  disk = new Map([["/w/a.ts", "let count = 1;\n"], ["/w/b.ts", "count += 1;\n"]]);
  fs.readFileScoped.mockImplementation(async (path: string) => {
    if (!disk.has(path)) throw new Error("No such file");
    return disk.get(path)!;
  });
  fs.applyChangesetScoped.mockImplementation(async (_root: string, files: Array<{ path: string; expected: string; contents: string }>) => {
    for (const file of files) if (disk.get(file.path) !== file.expected) throw new Error(`${file.path} changed on disk since review`);
    for (const file of files) disk.set(file.path, file.contents);
    return files.map((file) => file.path);
  });
  notify = vi.fn();
  serverNotify = vi.fn();
  generation = 0;
  clientVersions = new Map();
});

afterEach(() => {
  dismissChangeset();
  for (const path of env.models.keys()) clearState(path);
  env.models.clear();
});

describe("prepare", () => {
  it("decides per file where the result goes and skips edits that change nothing", async () => {
    open("/w/open.ts", "count;\n");
    open("/w/draft.ts", "count; // typing\n", "dirty");
    disk.set("/w/same.ts", "same\n");
    const prepared = await prepareChangeset(review([
      { path: "/w/a.ts", edits: [rename(0, 4, 9, "total")] },
      { path: "/w/open.ts", edits: [rename(0, 0, 5, "total")] },
      { path: "/w/draft.ts", edits: [rename(0, 0, 5, "total")] },
      { path: "/w/same.ts", edits: [rename(0, 0, 4, "same")] },
    ]), deps());
    expect(prepared.files.map((f) => [f.path, f.target, f.after])).toEqual([
      ["/w/a.ts", "disk", "let total = 1;\n"],
      ["/w/open.ts", "saved", "total;\n"],
      ["/w/draft.ts", "draft", "total; // typing\n"],
    ]);
    expect(prepared.unchanged).toBe(1);
    expect(prepared.note).toBeNull();
    expect(fs.readFileScoped).toHaveBeenCalledWith("/w/a.ts", "/w", 2 * 1024 * 1024);
    const noted = await prepareChangeset({ ...review([{ path: "/w/a.ts", edits: [rename(0, 4, 9, "total")] }]), note: "Only a.ts changes." }, deps());
    expect(noted.note).toBe("Only a.ts changes.");
  });

  it("matches inserted line endings to the open document", async () => {
    open("/w/crlf.ts", "a\r\nb\r\n", "clean", "\r\n");
    const prepared = await prepareChangeset(review([{ path: "/w/crlf.ts", edits: [{ range: range(1, 0, 0), newText: "x\ny\n" }] }]), deps());
    expect(prepared.files[0].after).toBe("a\r\nx\r\ny\r\nb\r\n");
  });

  it("refuses remote documents, paths outside the root, stale versions and large files", async () => {
    open("/w/remote.ts", "count", "clean").remote = true;
    await expect(prepareChangeset(review([{ path: "/w/remote.ts", edits: [rename(0, 0, 5, "x")] }]), deps())).rejects.toThrow(/remote host/);
    await expect(prepareChangeset(review([{ path: "/etc/hosts", edits: [rename(0, 0, 1, "x")] }]), deps())).rejects.toThrow(/outside \/w/);
    open("/w/open.ts", "count");
    clientVersions.set("file:///w/open.ts", 4);
    await expect(prepareChangeset(review([{ path: "/w/open.ts", edits: [rename(0, 0, 5, "x")], version: 3 }]), deps())).rejects.toThrow(/changed after the server computed/);
    fs.readFileScoped.mockRejectedValueOnce("File exceeds the 2097152 byte limit");
    await expect(prepareChangeset(review([{ path: "/w/a.ts", edits: [rename(0, 0, 1, "x")] }]), deps())).rejects.toThrow(/larger than 2 MB/);
    await expect(prepareChangeset(review([{ path: "/w/missing.ts", edits: [rename(0, 0, 1, "x")] }]), deps())).rejects.toThrow(/Could not read \/w\/missing.ts/);
  });
});

describe("review and apply", () => {
  it("shows one change at a time and dismissing declines it", async () => {
    const first = reviewChangeset(review([{ path: "/w/a.ts", edits: [rename(0, 4, 9, "total")] }]), deps());
    await vi.waitFor(() => expect(pendingChangeset()).not.toBeNull());
    expect(await reviewChangeset(review([{ path: "/w/b.ts", edits: [rename(0, 0, 5, "x")] }]), deps())).toEqual({ applied: false, reason: "Another change is waiting for review." });
    dismissChangeset();
    expect(await first).toEqual({ applied: false, reason: "Dismissed." });
    expect(pendingChangeset()).toBeNull();
    expect(fs.applyChangesetScoped).not.toHaveBeenCalled();
  });

  it("reports a change that alters nothing as applied without asking", async () => {
    expect(await reviewChangeset(review([{ path: "/w/a.ts", edits: [rename(0, 4, 9, "count")] }]), deps())).toEqual({ applied: true });
    expect(pendingChangeset()).toBeNull();
  });

  it("writes disk and clean files natively in one changeset, updates editors and never saves drafts", async () => {
    disk.set("/w/open.ts", "count;\n");
    const openModel = open("/w/open.ts", "count;\n");
    const draftModel = open("/w/draft.ts", "count; // typing\n", "dirty");
    const outcome = reviewChangeset(review([
      { path: "/w/a.ts", edits: [rename(0, 4, 9, "total")] },
      { path: "/w/open.ts", edits: [rename(0, 0, 5, "total")] },
      { path: "/w/draft.ts", edits: [rename(0, 0, 5, "total")] },
    ]), deps());
    await vi.waitFor(() => expect(pendingChangeset()).not.toBeNull());
    await applyPendingChangeset(deps());
    expect(await outcome).toEqual({ applied: true });

    expect(fs.applyChangesetScoped).toHaveBeenCalledTimes(1);
    const [root, files, changed] = fs.applyChangesetScoped.mock.calls[0];
    expect(root).toBe("/w");
    expect(files).toEqual([
      { path: "/w/a.ts", expected: "let count = 1;\n", contents: "let total = 1;\n" },
      { path: "/w/open.ts", expected: "count;\n", contents: "total;\n" },
    ]);
    expect(changed).toEqual(["/w/a.ts", "/w/open.ts"]);
    expect(openModel.getValue()).toBe("total;\n");
    expect(getFileState("/w/open.ts")).toBe("clean");
    expect(draftModel.getValue()).toBe("total; // typing\n");
    expect(getFileState("/w/draft.ts")).toBe("modified");
    expect(disk.has("/w/draft.ts")).toBe(false);
    // Servers hear about files changed behind their open documents.
    expect(serverNotify).toHaveBeenCalledWith("workspace/didChangeWatchedFiles", { changes: [{ uri: "file:///w/a.ts", type: 2 }] });
    expect(notify).toHaveBeenCalledWith("Rename count", "3 files changed · 1 open with unsaved changes was updated in the editor, not saved", "success", expect.any(Function));
  });

  it("refuses to apply after the workspace moved, an edit during review, or a file opened during review", async () => {
    const run = async (before: () => void) => {
      const outcome = reviewChangeset(review([{ path: "/w/a.ts", edits: [rename(0, 4, 9, "total")] }, { path: "/w/open.ts", edits: [rename(0, 0, 5, "total")] }]), deps());
      await vi.waitFor(() => expect(pendingChangeset()).not.toBeNull());
      before();
      await applyPendingChangeset(deps());
      const error = pendingChangeset()?.error;
      dismissChangeset();
      await outcome;
      return error;
    };
    disk.set("/w/open.ts", "count;\n");
    const model = open("/w/open.ts", "count;\n");
    expect(await run(() => { generation = 1; })).toMatch(/workspace changed/);
    generation = 0;
    expect(await run(() => { model.value = "count; // more\n"; })).toBe("open.ts changed during review. Nothing was written.");
    model.value = "count;\n";
    expect(await run(() => { open("/w/a.ts", "let count = 1;\n"); })).toBe("a.ts was opened during review. Run the change again.");
    expect(fs.applyChangesetScoped).not.toHaveBeenCalled();
  });

  it("keeps the review open with the reason when the native write refuses", async () => {
    const outcome = reviewChangeset(review([{ path: "/w/a.ts", edits: [rename(0, 4, 9, "total")] }]), deps());
    await vi.waitFor(() => expect(pendingChangeset()).not.toBeNull());
    disk.set("/w/a.ts", "let count = 2;\n");
    await applyPendingChangeset(deps());
    expect(pendingChangeset()).toMatchObject({ state: "ready", error: expect.stringMatching(/changed on disk since review/) });
    expect(disk.get("/w/a.ts")).toBe("let count = 2;\n");
    dismissChangeset();
    expect(await outcome).toEqual({ applied: false, reason: "Dismissed." });
  });
});

describe("undo", () => {
  async function applied() {
    disk.set("/w/open.ts", "count;\n");
    const model = open("/w/open.ts", "count;\n");
    const outcome = reviewChangeset(review([{ path: "/w/a.ts", edits: [rename(0, 4, 9, "total")] }, { path: "/w/open.ts", edits: [rename(0, 0, 5, "total")] }]), deps());
    await vi.waitFor(() => expect(pendingChangeset()).not.toBeNull());
    await applyPendingChangeset(deps());
    await outcome;
    const undo = notify.mock.calls[0][3] as () => void;
    return { model, undo };
  }

  it("puts the reviewed text back on disk and in the editor", async () => {
    const { model, undo } = await applied();
    undo();
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith("Change undone", "2 files restored", "info"));
    expect(disk.get("/w/a.ts")).toBe("let count = 1;\n");
    expect(disk.get("/w/open.ts")).toBe("count;\n");
    expect(model.getValue()).toBe("count;\n");
    expect(getFileState("/w/open.ts")).toBe("clean");
  });

  it("restores nothing if anything changed since", async () => {
    const { model, undo } = await applied();
    model.value = "total; // later typing\n";
    undo();
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith("Could not undo", "open.ts was edited after the change. Nothing was restored.", "error"));
    expect(disk.get("/w/a.ts")).toBe("let total = 1;\n");
  });

  it("restores nothing when a file on disk changed since", async () => {
    const { undo } = await applied();
    disk.set("/w/a.ts", "let total = 99;\n");
    undo();
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith("Could not undo", expect.stringMatching(/changed on disk since review.*Nothing was restored/), "error"));
    expect(disk.get("/w/open.ts")).toBe("total;\n");
  });
});

describe("lineDelta", () => {
  it("counts the changed middle of two texts", () => {
    expect(lineDelta("a\nb\nc", "a\nB\nc")).toEqual({ added: 1, removed: 1 });
    expect(lineDelta("a\nc", "a\nb\nc")).toEqual({ added: 1, removed: 0 });
    expect(lineDelta("a\r\nb", "a\nb")).toEqual({ added: 0, removed: 0 });
  });
});
