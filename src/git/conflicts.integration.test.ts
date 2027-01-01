import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ invoke: vi.fn(), cwd: "", checkpoint: vi.fn(), changed: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => mock.cwd }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => true) }));
vi.mock("../editor/fileChanges", () => ({ onFileChanged: mock.changed }));
vi.mock("./checkpoints", () => ({ createCheckpoint: mock.checkpoint }));
vi.mock("../fs", () => ({
  // The fixture's own folders only, read as the native command would.
  readDir: async (path: string) => {
    if (!inFixture(path)) throw new Error("Fixture rejects unrelated directories");
    return readdirSync(path, { withFileTypes: true }).map((entry) => ({ name: entry.name, path: join(path, entry.name), is_dir: entry.isDirectory() }));
  },
}));
import { abortOperation, conflictOperation, takeConflictSide } from "./conflicts";
import { readConflictVersions } from "./patches";
import { stageFiles } from "./client";

// Every write is isolated beneath a newly created temporary directory. Never
// load the developer's hooks, credentials or global Git config.
let fixture: string; let cwd: string;
function git(args: string[], directory = cwd) {
  const result = spawnSync("git", ["-c", `core.hooksPath=${join(fixture, "empty-hooks")}`, "-c", "core.fsmonitor=false", "-c", "commit.gpgSign=false", ...args], {
    cwd: directory, encoding: "utf8", timeout: 10000,
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(fixture, "global.gitconfig"), GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true" },
  });
  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", exit_code: result.status, timed_out: Boolean(result.error), truncated: false };
}
function setup(args: string[], directory = cwd) { const result = git(args, directory); if (result.exit_code !== 0) throw new Error(result.stderr); return result.stdout; }
function inFixture(directory: unknown): directory is string {
  if (typeof directory !== "string") return false;
  try {
    const within = relative(fixture, realpathSync(directory));
    return within !== "" && within !== ".." && !within.startsWith(`..${sep}`) && !isAbsolute(within);
  } catch { return false; }
}
const read = (path: string) => readFileSync(join(cwd, path), "utf8");
const write = (path: string, text: string) => writeFileSync(join(cwd, path), text);
const commitAll = (message: string) => { setup(["add", "-A"]); setup(["commit", "-q", "-m", message]); };
const unmerged = () => setup(["ls-files", "--unmerged"]).trim().split("\n").filter(Boolean).length;
const head = () => setup(["rev-parse", "HEAD"]).trim();
const branch = () => git(["symbolic-ref", "-q", "--short", "HEAD"]).stdout.trim();

beforeEach(() => {
  fixture = realpathSync.native(mkdtempSync(join(tmpdir(), "husk-git-conflicts-"))); cwd = join(fixture, "work"); mkdirSync(cwd); mkdirSync(join(fixture, "empty-hooks")); writeFileSync(join(fixture, "global.gitconfig"), ""); mock.cwd = cwd;
  setup(["init", "-q", "--template=", "--initial-branch=main"]);
  setup(["config", "user.name", "Fixture"]); setup(["config", "user.email", "fixture@example.invalid"]);
  write("a.txt", "base\n"); write("other.txt", "untouched\n"); commitAll("Base");
  mock.invoke.mockReset().mockImplementation(async (command, request) => {
    if (command !== "shell_run_command" || request?.program !== "git" || !inFixture(request?.cwd)) throw new Error("Fixture rejects unrelated commands/directories");
    return git(request.args, request.cwd);
  });
  mock.checkpoint.mockReset().mockResolvedValue({ id: "auto/1" }); mock.changed.mockReset();
});
afterEach(() => { if (!fixture.includes("husk-git-conflicts-")) throw new Error("Invalid fixture cleanup target"); rmSync(fixture, { recursive: true, force: true }); });

/** main and topic both change a.txt; topic is checked out from Base. */
function diverge() {
  setup(["checkout", "-q", "-b", "topic"]); write("a.txt", "theirs\n"); commitAll("Topic");
  setup(["checkout", "-q", "main"]); write("a.txt", "ours\n"); commitAll("Main");
}

it("names a stopped merge, uses one side after a checkpoint, and leaves the conflict to be marked resolved", async () => {
  diverge();
  expect(git(["merge", "--no-edit", "topic"]).exit_code).toBe(1);
  const marked = read("a.txt");
  expect(await conflictOperation(cwd)).toBe("merge");
  const versions = await readConflictVersions("a.txt", cwd);
  expect(versions).toMatchObject({ ours: "ours\n", theirs: "theirs\n" });
  mock.checkpoint.mockImplementationOnce(async () => { expect(read("a.txt")).toBe(marked); return { id: "auto/1" }; });

  await takeConflictSide("a.txt", "theirs", versions.oids!.theirs!, cwd);

  expect(mock.checkpoint).toHaveBeenCalledWith(cwd, "Before using theirs for a.txt", true);
  expect(read("a.txt")).toBe("theirs\n");
  expect(unmerged()).toBe(3);
  expect(mock.changed).toHaveBeenCalledWith(`${cwd}/a.txt`);
  // A version other than the one shown, or no checkpoint, changes nothing.
  await expect(takeConflictSide("a.txt", "ours", versions.oids!.theirs!, cwd)).rejects.toThrow("changed since it was shown");
  mock.checkpoint.mockRejectedValueOnce("Too many untracked files.");
  await expect(takeConflictSide("a.txt", "ours", versions.oids!.ours!, cwd)).rejects.toThrow("could not take a checkpoint first, so nothing was changed. Too many untracked files.");
  expect(read("a.txt")).toBe("theirs\n");
  // Once resolved, the file is never put back to the staged version.
  setup(["add", "--", "a.txt"]); write("a.txt", "edited after resolving\n");
  await expect(takeConflictSide("a.txt", "ours", versions.oids!.ours!, cwd)).rejects.toThrow("no longer has a conflict");
  expect(read("a.txt")).toBe("edited after resolving\n");
});

it("aborts the merge it was asked to, after a checkpoint, and nothing else", async () => {
  diverge(); const before = head();
  expect(git(["merge", "--no-edit", "topic"]).exit_code).toBe(1);
  await expect(abortOperation(cwd, "rebase")).rejects.toThrow("A merge is in progress now, not a rebase");
  expect(git(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).exit_code).toBe(0);
  mock.checkpoint.mockRejectedValueOnce(new Error("Checkpoint refused."));
  await expect(abortOperation(cwd, "merge")).rejects.toThrow("nothing was changed");
  expect(git(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).exit_code).toBe(0);

  await abortOperation(cwd, "merge");

  expect(mock.checkpoint).toHaveBeenLastCalledWith(cwd, "Before aborting the merge", true);
  expect(git(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).exit_code).toBe(1);
  expect(head()).toBe(before);
  expect(read("a.txt")).toBe("ours\n");
  expect(unmerged()).toBe(0);
  expect(await conflictOperation(cwd)).toBeNull();
  await expect(abortOperation(cwd, "merge")).rejects.toThrow("Nothing is in progress");
});

it("names a stopped rebase, where the sides are swapped, and aborts it back to the branch", async () => {
  diverge(); setup(["checkout", "-q", "topic"]); const before = head();
  expect(git(["rebase", "main"]).exit_code).not.toBe(0);
  expect(branch()).toBe("");
  expect(await conflictOperation(cwd)).toBe("rebase");
  // "ours" is the branch being rebased onto; "theirs" is the replayed commit.
  expect(await readConflictVersions("a.txt", cwd)).toMatchObject({ ours: "ours\n", theirs: "theirs\n" });

  await abortOperation(cwd, "rebase");

  expect(branch()).toBe("topic");
  expect(head()).toBe(before);
  expect(read("a.txt")).toBe("theirs\n");
  expect(await conflictOperation(cwd)).toBeNull();
});

it("names stopped cherry-picks and reverts, and aborts them", async () => {
  diverge(); const before = head();
  expect(git(["cherry-pick", "topic"]).exit_code).not.toBe(0);
  expect(await conflictOperation(cwd)).toBe("cherry-pick");
  await abortOperation(cwd, "cherry-pick");
  expect(head()).toBe(before); expect(read("a.txt")).toBe("ours\n");

  write("a.txt", "after\n"); commitAll("After"); const tip = head();
  expect(git(["revert", "--no-edit", "HEAD~1"]).exit_code).not.toBe(0);
  expect(await conflictOperation(cwd)).toBe("revert");
  await abortOperation(cwd, "revert");
  expect(head()).toBe(tip); expect(read("a.txt")).toBe("after\n");
});

it("names a stopped patch series without aborting it, and finds nothing to abort after a stash conflict", async () => {
  diverge();
  writeFileSync(join(fixture, "topic.patch"), setup(["format-patch", "-1", "--stdout", "topic"]));
  expect(git(["am", "-3", join(fixture, "topic.patch")]).exit_code).not.toBe(0);
  expect(await conflictOperation(cwd)).toBe("am");
  await expect(abortOperation(cwd, "am")).rejects.toThrow("in the terminal");
  expect(await conflictOperation(cwd)).toBe("am");
  setup(["am", "--abort"]);

  write("a.txt", "stashed\n"); setup(["stash", "push", "-q"]); write("a.txt", "conflicting\n"); commitAll("Conflicting");
  expect(git(["stash", "pop"]).exit_code).not.toBe(0);
  expect(unmerged()).toBe(3);
  expect(await conflictOperation(cwd)).toBeNull();
});

it("lets a side that deleted the file be taken by deleting it and marking it resolved", async () => {
  setup(["checkout", "-q", "-b", "topic"]); write("a.txt", "theirs\n"); commitAll("Topic edits");
  setup(["checkout", "-q", "main"]); setup(["rm", "-q", "--", "a.txt"]); setup(["commit", "-q", "-m", "Main deletes"]);
  expect(git(["merge", "--no-edit", "topic"]).exit_code).toBe(1);
  expect(await readConflictVersions("a.txt", cwd)).toMatchObject({ ours: null, theirs: "theirs\n", oids: { ours: null } });
  // What the review says to do, with Mark resolved's own staging call.
  rmSync(join(cwd, "a.txt"));
  await stageFiles(["a.txt"], cwd);
  expect(unmerged()).toBe(0);
  expect(setup(["ls-files", "--", "a.txt"])).toBe("");
  expect(setup(["status", "--porcelain"])).toBe("");
});

