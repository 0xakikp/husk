import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ invoke: vi.fn(), cwd: "" }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => mock.cwd }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => true) }));
import { addWorktree, inspectWorktreeRemoval, listWorktrees, pruneWorktrees, removeWorktree } from "./worktrees";

// Every write is isolated beneath a newly created temporary directory. Never
// load the developer's hooks, credentials or global Git config.
let fixture: string; let cwd: string;
function git(args: string[], directory = cwd) {
  const result = spawnSync("git", ["-c", `core.hooksPath=${join(fixture, "empty-hooks")}`, "-c", "core.fsmonitor=false", "-c", "commit.gpgSign=false", ...args], {
    cwd: directory, encoding: "utf8", timeout: 10000,
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(fixture, "global.gitconfig"), GIT_TERMINAL_PROMPT: "0" },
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
beforeEach(() => {
  fixture = realpathSync.native(mkdtempSync(join(tmpdir(), "husk-git-worktrees-"))); cwd = join(fixture, "work"); mkdirSync(cwd); mkdirSync(join(fixture, "empty-hooks")); writeFileSync(join(fixture, "global.gitconfig"), ""); mock.cwd = cwd;
  setup(["init", "--template=", "--initial-branch=main"]);
  setup(["config", "user.name", "Fixture"]); setup(["config", "user.email", "fixture@example.invalid"]);
  writeFileSync(join(cwd, "tracked.txt"), "initial\n"); writeFileSync(join(cwd, ".gitignore"), ".env\nbuild/\n");
  setup(["add", "--", "tracked.txt", ".gitignore"]); setup(["commit", "-m", "Initial"]);
  mock.invoke.mockReset().mockImplementation(async (command, request) => {
    if (command !== "shell_run_command" || request?.program !== "git" || !inFixture(request?.cwd)) throw new Error("Fixture rejects unrelated commands/directories");
    return git(request.args, request.cwd);
  });
});
afterEach(() => { if (!fixture.includes("husk-git-worktrees-")) throw new Error("Invalid fixture cleanup target"); rmSync(fixture, { recursive: true, force: true }); });

// Git names folders with forward slashes on Windows; expected paths use its form.
const gitPath = (path: string) => (process.platform === "win32" ? path.replace(/\\/g, "/") : path);
const beside = (folder: string) => gitPath(join(fixture, "work.worktrees", folder));

it("adds a worktree for a new branch beside the repository, lists it and removes it", async () => {
  const added = await addWorktree({ folder: "feature-login", branch: "feature/login", createBranch: true }, cwd);
  expect(added).toMatchObject({ path: beside("feature-login"), branch: "feature/login", main: false, current: false, locked: null, prunable: null });
  const list = await listWorktrees(cwd);
  expect(list.map((entry) => [entry.branch, entry.main, entry.current])).toEqual([["main", true, true], ["feature/login", false, false]]);
  expect(readFileSync(join(added.path, "tracked.txt"), "utf8")).toBe("initial\n");
  const review = await inspectWorktreeRemoval(added.path, cwd);
  expect(review).toEqual({ ignored: [], more: false });
  await removeWorktree(added.path, cwd, review);
  expect(existsSync(added.path)).toBe(false);
  expect((await listWorktrees(cwd)).length).toBe(1);
  expect(setup(["branch", "--list", "feature/login"]).trim()).toBe("feature/login");
});

it("checks out an existing branch, and refuses one already checked out elsewhere", async () => {
  setup(["branch", "topic"]);
  await addWorktree({ folder: "topic", branch: "topic", createBranch: false }, cwd);
  await expect(addWorktree({ folder: "topic-again", branch: "topic", createBranch: false }, cwd)).rejects.toThrow("already checked out");
  await expect(addWorktree({ folder: "topic", branch: "other", createBranch: true }, cwd)).rejects.toThrow("already uses this folder");
  await expect(addWorktree({ folder: "x", branch: "topic", createBranch: true }, cwd)).rejects.toThrow("already exists");
  for (const folder of ["../escape", "-x", ".hidden", "a/b", ""]) {
    await expect(addWorktree({ folder, branch: "safe", createBranch: true }, cwd)).rejects.toThrow("Name the folder");
  }
  expect(existsSync(join(fixture, "escape"))).toBe(false);
});

it("shows the ignored files Git would delete with a worktree, and removes nothing if they changed", async () => {
  const added = await addWorktree({ folder: "scratch", branch: "scratch", createBranch: true }, cwd);
  writeFileSync(join(added.path, ".env"), "SECRET=only-copy\n");
  const review = await inspectWorktreeRemoval(added.path, cwd);
  expect(review).toEqual({ ignored: [".env"], more: false });
  mkdirSync(join(added.path, "build")); writeFileSync(join(added.path, "build", "out.o"), "x");
  await expect(removeWorktree(added.path, cwd, review)).rejects.toThrow("changed. Review them again");
  expect(readFileSync(join(added.path, ".env"), "utf8")).toBe("SECRET=only-copy\n");
  const again = await inspectWorktreeRemoval(added.path, cwd);
  expect(again.ignored).toEqual([".env", "build/"]);
  await removeWorktree(added.path, cwd, again);
  expect(existsSync(added.path)).toBe(false);
});

it("refuses the main worktree, the one on screen, a locked one and one with changes", async () => {
  const added = await addWorktree({ folder: "busy", branch: "busy", createBranch: true }, cwd);
  await expect(inspectWorktreeRemoval(gitPath(cwd), cwd)).rejects.toThrow("main worktree");
  await expect(inspectWorktreeRemoval(added.path, added.path)).rejects.toThrow("Glyph is showing this worktree");
  writeFileSync(join(added.path, "tracked.txt"), "unsaved work\n");
  const review = await inspectWorktreeRemoval(added.path, cwd);
  await expect(removeWorktree(added.path, cwd, review)).rejects.toThrow(/modified or untracked/);
  expect(readFileSync(join(added.path, "tracked.txt"), "utf8")).toBe("unsaved work\n");
  setup(["worktree", "lock", "--reason", "on a USB disk", "--", added.path]);
  await expect(inspectWorktreeRemoval(added.path, cwd)).rejects.toThrow("locked (on a USB disk)");
});

it("forgets worktrees whose folders are gone, and keeps locked ones", async () => {
  const gone = await addWorktree({ folder: "gone", branch: "gone", createBranch: true }, cwd);
  const kept = await addWorktree({ folder: "kept", branch: "kept", createBranch: true }, cwd);
  setup(["worktree", "lock", "--", kept.path]);
  rmSync(gone.path, { recursive: true, force: true }); rmSync(kept.path, { recursive: true, force: true });
  expect((await listWorktrees(cwd)).find((entry) => entry.path === gone.path)?.prunable).toBeTruthy();
  await expect(inspectWorktreeRemoval(gone.path, cwd)).rejects.toThrow("Clean up");
  expect(await pruneWorktrees(cwd)).toBe(1);
  expect((await listWorktrees(cwd)).map((entry) => entry.path)).toEqual([gitPath(cwd), kept.path]);
});
