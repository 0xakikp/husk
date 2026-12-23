import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ invoke: vi.fn(), cwd: "" }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => mock.cwd }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => true) }));
import { repositoryCommonDir, repositorySnapshot } from "./client";
import { listBranches, listRemotes, createBranch, switchBranch, publishBranch, setBranchUpstream, listStashes, saveStash, inspectStash, applyStash, recordedDefaultBranches } from "./workspaceActions";
import { checkPublish, setNamedBranch } from "./publishGuard";

// Every write is isolated beneath a newly-created temporary directory. Never
// load the developer's hooks, credentials, global Git config or network remotes.
let fixture: string; let cwd: string; let gitRepoRoot: string;
function git(args: string[], directory = cwd) {
  const result = spawnSync("git", ["-c", `core.hooksPath=${join(fixture, "empty-hooks")}`, "-c", "core.fsmonitor=false", "-c", "commit.gpgSign=false", ...args], {
    cwd: directory, encoding: "utf8", timeout: 10000,
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(fixture, "global.gitconfig"), GIT_TERMINAL_PROMPT: "0" },
  });
  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", exit_code: result.status, timed_out: Boolean(result.error), truncated: false };
}
function setup(args: string[], directory = cwd) { const result = git(args, directory); if (result.exit_code !== 0) throw new Error(result.stderr); return result.stdout; }
function isFixtureDirectory(directory: unknown): directory is string {
  if (typeof directory !== "string") return false;
  // Git for Windows can report its root in a different path form than Node's
  // realpathSync. Accept only the exact root reported by this fixture's Git.
  if (gitRepoRoot && directory === gitRepoRoot) return true;
  try {
    const pathWithinFixture = relative(fixture, realpathSync(directory));
    return pathWithinFixture !== "" && pathWithinFixture !== ".." && !pathWithinFixture.startsWith(`..${sep}`) && !isAbsolute(pathWithinFixture);
  } catch { return false; }
}
beforeEach(() => {
  fixture = realpathSync(mkdtempSync(join(tmpdir(), "husk-git-actions-"))); cwd = join(fixture, "work"); mkdirSync(cwd); mkdirSync(join(fixture, "empty-hooks")); writeFileSync(join(fixture, "global.gitconfig"), ""); mock.cwd = cwd;
  setup(["init", "--template=", "--initial-branch=main"]);
  gitRepoRoot = setup(["rev-parse", "--show-toplevel"]).replace(/\r?\n$/, "");
  if (!gitRepoRoot) throw new Error("Fixture Git returned no repository root");
  setup(["config", "user.name", "Fixture"]); setup(["config", "user.email", "fixture@example.invalid"]);
  writeFileSync(join(cwd, "tracked.txt"), "initial\n"); setup(["add", "--", "tracked.txt"]); setup(["commit", "-m", "Initial"]);
  mock.invoke.mockReset().mockImplementation(async (command, request) => {
    if (command !== "shell_run_command" || request?.program !== "git" || !isFixtureDirectory(request?.cwd)) throw new Error("Fixture rejects unrelated commands/directories");
    return git(request.args, request.cwd);
  });
});
afterEach(() => { if (!fixture.includes("husk-git-actions-")) throw new Error("Invalid fixture cleanup target"); rmSync(fixture, { recursive: true, force: true }); });

it("creates and switches branches while protecting dirty files and other worktrees", async () => {
  await createBranch("feature", cwd); expect((await repositorySnapshot(cwd))?.branch).toBe("feature");
  await switchBranch("refs/heads/main", cwd); expect((await repositorySnapshot(cwd))?.branch).toBe("main");
  setup(["worktree", "add", "--", join(fixture, "second"), "feature"]);
  const worktreePath = (await listBranches(cwd)).find((branch) => branch.name === "feature")?.worktreePath;
  expect(worktreePath).toBeTruthy();
  // Git for Windows may return the long form of the same 8.3 temporary path.
  const expectedWorktree = statSync(join(fixture, "second"));
  expect(statSync(worktreePath!)).toMatchObject({ dev: expectedWorktree.dev, ino: expectedWorktree.ino });
  await expect(switchBranch("refs/heads/feature", cwd)).rejects.toThrow("another worktree");
  writeFileSync(join(cwd, "tracked.txt"), "work\n"); await expect(createBranch("blocked", cwd)).rejects.toThrow("Commit or stash");
  expect(readFileSync(join(cwd, "tracked.txt"), "utf8")).toBe("work\n");
});
it("publishes only to a reviewed local bare remote and can configure existing upstream", async () => {
  const remotePath = join(fixture, "remote.git"); mkdirSync(remotePath); setup(["init", "--bare", "--template=", "--initial-branch=main"], remotePath);
  setup(["remote", "add", "team", remotePath]);
  const remotes = await listRemotes(cwd); expect(remotes[0].pushUrls).toEqual([remotePath]);
  await publishBranch({ branch: "main", remote: "team", destination: "published", expectedPushUrls: remotes[0].pushUrls }, cwd);
  expect((await repositorySnapshot(cwd))?.upstream).toBe("team/published");
  await createBranch("second", cwd); await setBranchUpstream("second", "refs/remotes/team/published", cwd);
  expect((await repositorySnapshot(cwd))?.upstream).toBe("team/published");
  expect(setup(["for-each-ref", "--format=%(refname)", "refs/heads"], remotePath)).toBe("refs/heads/published\n");
});
it("knows a remote's default branch only from the clone's own record, shared by its worktrees", async () => {
  const remotePath = join(fixture, "remote.git"); mkdirSync(remotePath); setup(["init", "--bare", "--template=", "--initial-branch=trunk"], remotePath);
  setup(["remote", "add", "team", remotePath]); setup(["push", "team", "main:refs/heads/trunk", "main:refs/heads/develop", "main:refs/heads/feature/HEAD"]);
  // Adding a remote records no default, and none is guessed from "main".
  expect(await recordedDefaultBranches(cwd)).toEqual(new Map());
  expect(await checkPublish({ remote: "team", branch: "main" }, cwd)).toBeNull();
  // Clones record the remote's HEAD, also for remotes with a slash in their name.
  const clone = join(fixture, "clone"); setup(["clone", "--template=", "--", remotePath, clone], fixture);
  setup(["remote", "add", "team/mirror", remotePath], clone); setup(["fetch", "team/mirror"], clone); setup(["remote", "set-head", "team/mirror", "develop"], clone);
  expect(setup(["for-each-ref", "--format=%(refname) %(symref)", "refs/remotes/origin/feature/HEAD"], clone)).toBe("refs/remotes/origin/feature/HEAD \n");
  expect(await recordedDefaultBranches(clone)).toEqual(new Map([["origin", "trunk"], ["team/mirror", "develop"]]));
  expect(await checkPublish({ remote: "origin", branch: "trunk" }, clone)).toEqual({ kind: "default", remote: "origin", branch: "trunk" });
  // The record belongs to one remote: trunk on the mirror, and develop on origin, do not ask.
  expect(await checkPublish({ remote: "team/mirror", branch: "trunk" }, clone)).toBeNull();
  expect(await checkPublish({ remote: "origin", branch: "develop" }, clone)).toBeNull();
  // Every worktree of the clone shares one Git directory, so a named branch asks in all of them.
  const linked = join(fixture, "linked"); setup(["worktree", "add", "-b", "linked", "--", linked], clone);
  const common = await repositoryCommonDir(clone);
  expect(statSync(common)).toMatchObject({ dev: statSync(join(clone, ".git")).dev, ino: statSync(join(clone, ".git")).ino });
  expect(await repositoryCommonDir(linked)).toBe(common);
  setNamedBranch(common, "develop", true);
  expect(await checkPublish({ remote: "origin", branch: "develop" }, linked)).toEqual({ kind: "named", remote: "origin", branch: "develop" });
  setNamedBranch(common, "develop", false);
  expect(await checkPublish({ remote: "origin", branch: "develop" }, linked)).toBeNull();
  // Deleting the record makes the default unknown again.
  setup(["remote", "set-head", "origin", "-d"], clone);
  expect(await recordedDefaultBranches(linked)).toEqual(new Map([["team/mirror", "develop"]]));
  expect(await checkPublish({ remote: "origin", branch: "trunk" }, clone)).toBeNull();
  // Only local reads ran: nothing fetched, pushed or asked a remote.
  const verbs = mock.invoke.mock.calls.map(([, request]) => (request as { args: string[] }).args.find((arg) => !arg.startsWith("-")));
  expect(new Set(verbs)).toEqual(new Set(["for-each-ref", "rev-parse"]));
});
it("refuses to overwrite ignored local files when switching branches", async () => {
  writeFileSync(join(cwd, ".gitignore"), "ignored.txt\n"); setup(["add", "--", ".gitignore"]); setup(["commit", "-m", "Ignore local file"]);
  await createBranch("with-file", cwd); writeFileSync(join(cwd, "ignored.txt"), "tracked in other branch\n"); setup(["add", "-f", "--", "ignored.txt"]); setup(["commit", "-m", "Track file"]);
  await switchBranch("refs/heads/main", cwd); writeFileSync(join(cwd, "ignored.txt"), "private local contents\n");
  await expect(switchBranch("refs/heads/with-file", cwd)).rejects.toThrow();
  expect(readFileSync(join(cwd, "ignored.txt"), "utf8")).toBe("private local contents\n");
});
it("saves tracked/untracked changes explicitly and applies by OID while preserving the stash", async () => {
  writeFileSync(join(cwd, "tracked.txt"), "edited\n"); setup(["add", "--", "tracked.txt"]); writeFileSync(join(cwd, "new.txt"), "untracked\n");
  // Brackets are valid filenames on Windows but are still Git pathspec syntax.
  writeFileSync(join(cwd, "[ab].txt"), "literal pathspec filename\n"); writeFileSync(join(cwd, "a.txt"), "matching glob filename\n");
  // Windows forbids ':' and '*'; retain the stronger magic-pathspec case where supported.
  if (process.platform !== "win32") writeFileSync(join(cwd, ":(glob)*"), "magic pathspec filename\n");
  await saveStash({ message: "Review | later", includeUntracked: true }, cwd);
  const stashes = await listStashes(cwd); expect(stashes).toHaveLength(1); expect(stashes[0].subject).toContain("Review | later");
  expect((await repositorySnapshot(cwd))?.files).toEqual([]);
  expect(await inspectStash(stashes[0].oid, cwd)).toContain("+untracked");
  await applyStash(stashes[0].oid, cwd);
  expect(readFileSync(join(cwd, "tracked.txt"), "utf8")).toBe("edited\n"); expect(readFileSync(join(cwd, "new.txt"), "utf8")).toBe("untracked\n");
  expect(readFileSync(join(cwd, "[ab].txt"), "utf8")).toBe("literal pathspec filename\n");
  expect(readFileSync(join(cwd, "a.txt"), "utf8")).toBe("matching glob filename\n");
  if (process.platform !== "win32") expect(readFileSync(join(cwd, ":(glob)*"), "utf8")).toBe("magic pathspec filename\n");
  expect((await repositorySnapshot(cwd))?.files.find((file) => file.path === "tracked.txt")?.staged).toBe(true);
  expect((await listStashes(cwd))[0].oid).toBe(stashes[0].oid);
});
