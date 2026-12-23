import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingEdit } from "./pendingEdits";

const fixtures = vi.hoisted(() => ({
  content: "prefix old suffix",
  session: { id: "chat", workspacePath: "/workspace", workspaceEditAccess: true, remoteWorkspace: undefined as undefined | { kind: "ssh"; host: string; path: string } },
  remote: { isRemote: false, host: "server" },
  fileToolsEnabled: true,
  /** For changesets: file text by path (null = use `content` for any path). */
  disk: null as Map<string, string> | null,
}));
vi.mock("../settings/preferences", () => ({ getPrefs: () => ({ aiEnabled: true, aiFileToolsEnabled: fixtures.fileToolsEnabled }) }));
vi.mock("./sessionStore", () => ({ getAllSessions: () => [fixtures.session] }));
vi.mock("./terminalContext", () => ({ getActiveRemoteTerminal: () => fixtures.remote }));
vi.mock("../fs", () => ({
  readFileScoped: vi.fn(async (path: string) => {
    if (!fixtures.disk) return fixtures.content;
    if (!fixtures.disk.has(path)) throw new Error("No such file");
    return fixtures.disk.get(path)!;
  }),
  // Mirrors the native checks: every file must still hold `expected` (null:
  // must not exist) before anything is written.
  applyChangesetScoped: vi.fn(async (_root: string, files: Array<{ path: string; expected: string | null; contents: string | null }>) => {
    const disk = fixtures.disk!;
    for (const file of files) {
      if ((disk.get(file.path) ?? null) !== file.expected) throw new Error(`${file.path} changed after it was reviewed; nothing was written`);
    }
    for (const file of files) {
      if (file.contents === null) disk.delete(file.path);
      else disk.set(file.path, file.contents);
    }
    return files.map((file) => file.path);
  }),
  writeFileScoped: vi.fn(async (_path: string, content: string) => { fixtures.content = content; }),
  writeNewFileScoped: vi.fn(async (_path: string, content: string) => { fixtures.content = content; }),
  deleteFileScoped: vi.fn(async () => {}),
  createDirScoped: vi.fn(async () => {}),
}));
vi.mock("../git/checkpoints", () => ({ checkpointBefore: vi.fn(async () => null) }));
vi.mock("../remote/remoteFs", () => ({
  sshReadFileScoped: vi.fn(async () => fixtures.content),
  sshWriteFileScoped: vi.fn(async (_host: string, _root: string, _path: string, content: string) => { fixtures.content = content; }),
  sshCreateFileScoped: vi.fn(async () => {}),
  sshDeleteFileScoped: vi.fn(async () => {}),
}));

import { applyPendingEdit, applyPendingEditSet, getAppliedEdits, replaceVerifiedEdit, undoAppliedEdit, undoAppliedEditGroup } from "./pendingEdits";
import { applyChangesetScoped, createDirScoped, readFileScoped, writeFileScoped, writeNewFileScoped } from "../fs";
import { sshReadFileScoped, sshWriteFileScoped } from "../remote/remoteFs";
import { checkpointBefore } from "../git/checkpoints";

let sequence = 0;
function edit(overrides: Partial<PendingEdit> = {}): PendingEdit {
  return { id: "edit", sessionId: fixtures.session.id, workspaceRoot: "/workspace", path: "/workspace/file.txt", operation: "edit", search: "old", replace: "new", timestamp: 1, ...overrides };
}

beforeEach(() => {
  fixtures.content = "prefix old suffix";
  fixtures.fileToolsEnabled = true;
  fixtures.session = { id: `edit-chat-${sequence++}`, workspacePath: "/workspace", workspaceEditAccess: true, remoteWorkspace: undefined };
  fixtures.remote = { isRemote: false, host: "server" };
  fixtures.disk = null;
});

describe("verified edit application", () => {
  it("refuses existing proposals after file tools are disabled globally", async () => {
    fixtures.fileToolsEnabled = false;
    expect(await applyPendingEdit(edit())).toMatchObject({ ok: false, reason: expect.stringContaining("disabled") });
    expect(writeFileScoped).not.toHaveBeenCalled();
  });

  it("rechecks the SSH host after reading a remote file", async () => {
    fixtures.remote.isRemote = true;
    fixtures.session.remoteWorkspace = { kind: "ssh", host: "server", path: "/workspace" };
    vi.mocked(sshReadFileScoped).mockImplementationOnce(async () => { fixtures.remote.host = "other-server"; return fixtures.content; });
    expect(await applyPendingEdit(edit({ remoteHost: "server" }))).toMatchObject({ ok: false, reason: expect.stringContaining("SSH host changed") });
    expect(sshWriteFileScoped).not.toHaveBeenCalled();
  });
  it.each([false, true])("inserts replacement text literally, including JavaScript replacement tokens (remote=%s)", async (remote) => {
    const replacement = "echo $$ '$&' '$`' \"$'\" '$1'";
    const proposal = edit({ replace: replacement, ...(remote ? { remoteHost: "server" } : {}) });
    if (remote) {
      fixtures.remote.isRemote = true;
      fixtures.session.remoteWorkspace = { kind: "ssh", host: "server", path: "/workspace" };
    }
    expect(await applyPendingEdit(proposal)).toMatchObject({ ok: true });
    expect(fixtures.content).toBe(`prefix ${replacement} suffix`);
    expect(getAppliedEdits(fixtures.session.id)[0]).toMatchObject({ before: "prefix old suffix", after: `prefix ${replacement} suffix` });
    expect(await undoAppliedEdit(getAppliedEdits(fixtures.session.id)[0])).toMatchObject({ ok: true });
    expect(fixtures.content).toBe("prefix old suffix");
  });

  it.each([
    { content: "old and old", search: "old", reason: "more than once" },
    { content: "aaa", search: "aa", reason: "more than once" },
    { content: "unchanged", search: "", reason: "empty search" },
    { content: "newer version", search: "old", reason: "file changed" },
  ])("refuses an unsafe surgical replacement: $reason ($content)", async ({ content, search, reason }) => {
    fixtures.content = content;
    expect(await applyPendingEdit(edit({ search }))).toMatchObject({ ok: false, reason: expect.stringContaining(reason) });
    expect(writeFileScoped).not.toHaveBeenCalled();
    expect(sshWriteFileScoped).not.toHaveBeenCalled();
  });

  it("only permits a full overwrite when the complete reviewed original still matches", () => {
    expect(replaceVerifiedEdit("", { operation: "overwrite", search: "", replace: "echo $$" })).toBe("echo $$");
    expect(() => replaceVerifiedEdit("new content", { operation: "overwrite", search: "old content", replace: "replacement" })).toThrow("file changed");
  });

  it("rechecks permission after a read and refuses writes when the user disabled edits", async () => {
    vi.mocked(readFileScoped).mockImplementationOnce(async () => { fixtures.session.workspaceEditAccess = false; return fixtures.content; });
    expect(await applyPendingEdit(edit())).toMatchObject({ ok: false, reason: expect.stringContaining("disabled") });
    expect(writeFileScoped).not.toHaveBeenCalled();
  });

  it("refuses a queued edit after the chat changes to another workspace", async () => {
    const proposal = edit();
    fixtures.session.workspacePath = "/other-project";
    expect(await applyPendingEdit(proposal)).toMatchObject({ ok: false, reason: expect.stringContaining("workspace changed") });
    expect(readFileScoped).not.toHaveBeenCalled();
    expect(writeFileScoped).not.toHaveBeenCalled();
  });

  it("stops before writing when cancellation arrives during the file read", async () => {
    const controller = new AbortController();
    vi.mocked(readFileScoped).mockImplementationOnce(async () => { controller.abort(); return fixtures.content; });
    expect(await applyPendingEdit(edit(), { signal: controller.signal })).toMatchObject({ ok: false, reason: expect.stringContaining("cancelled") });
    expect(writeFileScoped).not.toHaveBeenCalled();
  });

  it("stops new-file creation when cancellation arrives while preparing the parent folder", async () => {
    const controller = new AbortController();
    vi.mocked(createDirScoped).mockImplementationOnce(async () => { controller.abort(); });
    expect(await applyPendingEdit(edit({ operation: "create", search: "", replace: "new file" }), { signal: controller.signal })).toMatchObject({ ok: false, reason: expect.stringContaining("cancelled") });
    expect(writeNewFileScoped).not.toHaveBeenCalled();
  });

  it("does not write back a remote file if the native layer rejects a truncated/oversized read", async () => {
    fixtures.remote.isRemote = true;
    fixtures.session.remoteWorkspace = { kind: "ssh", host: "server", path: "/workspace" };
    vi.mocked(sshReadFileScoped).mockRejectedValueOnce(new Error("File exceeds maximum read size"));
    expect(await applyPendingEdit(edit({ remoteHost: "server" }))).toMatchObject({ ok: false, reason: expect.stringContaining("maximum read size") });
    expect(sshWriteFileScoped).not.toHaveBeenCalled();
    expect(getAppliedEdits(fixtures.session.id)).toEqual([]);
  });

  it("does not undo over a user's subsequent file change", async () => {
    expect(await applyPendingEdit(edit())).toMatchObject({ ok: true });
    fixtures.content = "user changed this afterward";
    vi.mocked(writeFileScoped).mockClear();
    expect(await undoAppliedEdit(getAppliedEdits(fixtures.session.id)[0])).toMatchObject({ ok: false, reason: expect.stringContaining("cannot be undone safely") });
    expect(writeFileScoped).not.toHaveBeenCalled();
  });
});

describe("edit sets applied as one change", () => {
  const a = "/workspace/src/a.ts";
  const b = "/workspace/src/b.ts";
  const c = "/workspace/src/new/c.ts";
  const original = new Map([[a, "const a = 1;\nconst b = 2;\n"], [b, "export {};\n"]]);
  const proposals = () => [
    edit({ id: "e1", path: a, search: "a = 1", replace: "a = 10" }),
    edit({ id: "e2", path: a, search: "b = 2", replace: "b = 20" }),
    edit({ id: "e3", path: c, operation: "create", search: "", replace: "export const c = 3;\n" }),
    edit({ id: "e4", path: b, search: "export {};", replace: "export { c } from \"./new/c\";" }),
  ];

  beforeEach(() => {
    fixtures.disk = new Map(original);
    vi.mocked(applyChangesetScoped).mockClear();
    vi.mocked(createDirScoped).mockClear();
    vi.mocked(checkpointBefore).mockClear();
  });

  it("takes a checkpoint of the repository before writing, and checks permission again after it", async () => {
    const order: string[] = [];
    vi.mocked(checkpointBefore).mockImplementationOnce(async (root: string, label: string) => {
      order.push(`checkpoint ${root} ${label}`);
      return null;
    });
    vi.mocked(applyChangesetScoped).mockImplementationOnce(async (_root, files) => {
      order.push("write");
      for (const file of files) fixtures.disk!.set(file.path, file.contents!);
      return files.map((file) => file.path);
    });
    expect(await applyPendingEditSet(proposals())).toMatchObject({ ok: true, files: 3 });
    expect(order).toEqual(["checkpoint /workspace Before AI edits to 3 files", "write"]);

    // Permission withdrawn while the checkpoint was taken: nothing is written.
    vi.mocked(applyChangesetScoped).mockClear();
    fixtures.disk = new Map(original);
    vi.mocked(checkpointBefore).mockImplementationOnce(async () => { fixtures.session.workspaceEditAccess = false; return null; });
    expect(await applyPendingEditSet(proposals())).toMatchObject({ ok: false });
    expect(applyChangesetScoped).not.toHaveBeenCalled();
    expect([...fixtures.disk!.entries()]).toEqual([...original.entries()]);
  });

  it("takes no checkpoint when the set is refused before writing", async () => {
    const stale = proposals();
    stale[1] = { ...stale[1], search: "b = 3" };
    expect(await applyPendingEditSet(stale)).toMatchObject({ ok: false });
    fixtures.fileToolsEnabled = false;
    expect(await applyPendingEditSet(proposals())).toMatchObject({ ok: false });
    expect(checkpointBefore).not.toHaveBeenCalled();
  });

  it("writes every file in one native change, and Undo restores them together", async () => {
    expect(await applyPendingEditSet(proposals())).toEqual({ ok: true, files: 3, edits: 4 });
    expect(applyChangesetScoped).toHaveBeenCalledTimes(1);
    expect(vi.mocked(applyChangesetScoped).mock.calls[0][1]).toEqual([
      { path: a, expected: original.get(a), contents: "const a = 10;\nconst b = 20;\n" },
      { path: c, expected: null, contents: "export const c = 3;\n" },
      { path: b, expected: original.get(b), contents: "export { c } from \"./new/c\";\n" },
    ]);
    expect(createDirScoped).toHaveBeenCalledWith("/workspace/src/new", "/workspace");
    const applied = getAppliedEdits(fixtures.session.id);
    expect(applied.map((item) => [item.path, item.operation, item.sourceEditIds])).toEqual([[a, "edit", ["e1", "e2"]], [c, "create", ["e3"]], [b, "edit", ["e4"]]]);
    expect(new Set(applied.map((item) => item.groupId)).size).toBe(1);

    expect(await undoAppliedEditGroup(applied[0].groupId!)).toMatchObject({ ok: true, files: 3 });
    expect([...fixtures.disk!.entries()]).toEqual([...original.entries()]);
    expect(getAppliedEdits(fixtures.session.id)).toEqual([]);
  });

  it("writes nothing when one edit no longer matches its file", async () => {
    const stale = proposals();
    stale[1] = { ...stale[1], search: "b = 3" };
    expect(await applyPendingEditSet(stale)).toMatchObject({ ok: false, reason: expect.stringMatching(/^a\.ts: .*file changed/) });
    expect(applyChangesetScoped).not.toHaveBeenCalled();
    expect([...fixtures.disk!.entries()]).toEqual([...original.entries()]);
    expect(getAppliedEdits(fixtures.session.id)).toEqual([]);
  });

  it("refuses a create over an existing file, and a file that changed before the write", async () => {
    fixtures.disk!.set(c, "already here\n");
    expect(await applyPendingEditSet(proposals())).toMatchObject({ ok: false, reason: expect.stringContaining("c.ts already exists") });
    fixtures.disk!.delete(c);
    vi.mocked(readFileScoped).mockImplementationOnce(async (path: string) => {
      const text = fixtures.disk!.get(path)!;
      fixtures.disk!.set(path, `${text}// saved meanwhile\n`);
      return text;
    });
    expect(await applyPendingEditSet(proposals())).toMatchObject({ ok: false, reason: expect.stringContaining("changed after it was reviewed; nothing was written") });
    expect(fixtures.disk!.has(c)).toBe(false);
    expect(getAppliedEdits(fixtures.session.id)).toEqual([]);
  });

  it("undoes nothing once a file changed after Glyph applied it", async () => {
    expect(await applyPendingEditSet(proposals())).toMatchObject({ ok: true });
    const [first] = getAppliedEdits(fixtures.session.id);
    fixtures.disk!.set(b, "edited by hand\n");
    expect(await undoAppliedEditGroup(first.groupId!)).toMatchObject({ ok: false, reason: expect.stringContaining("changed after Glyph applied it; nothing was undone") });
    expect(fixtures.disk!.get(c)).toBe("export const c = 3;\n");
    expect(getAppliedEdits(fixtures.session.id)).toHaveLength(3);
  });

  it("applies only one chat's local edits, with its permission checked first", async () => {
    expect(await applyPendingEditSet([edit({ id: "x" }), edit({ id: "y", sessionId: "other" })])).toMatchObject({ ok: false, reason: expect.stringContaining("one chat's local workspace") });
    expect(await applyPendingEditSet([edit({ id: "x" }), edit({ id: "y", remoteHost: "server" })])).toMatchObject({ ok: false });
    fixtures.fileToolsEnabled = false;
    expect(await applyPendingEditSet(proposals())).toMatchObject({ ok: false, reason: expect.stringContaining("disabled") });
    expect(applyChangesetScoped).not.toHaveBeenCalled();
  });
});
