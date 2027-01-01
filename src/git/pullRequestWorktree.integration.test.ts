import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ invoke: vi.fn(), excluded: [] as { folder: string; files: string[] }[] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => "" }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => true) }));
import { checkOutPullRequest, planCheckout } from "./pullRequestWorktree";
import { providerFromRemote } from "./review";
import type { PullRequestAdapter, PullRequestContext } from "./pullRequests";

/* Real Git, in a new temporary folder: a bare repository stands in for
   GitHub, holding a pull request's head under refs/pull/7/head as GitHub
   does. The pull request carries husky-style hooks, and the clone points
   core.hooksPath at them as husky does, so any hook Git ran would leave a
   mark. Unlike the other Git harnesses, this one does not turn hooks off
   itself: the code under test has to. No developer configuration, hook or
   credential is loaded. */

let fixture: string, work: string, head: string;
// Git names folders with forward slashes on Windows; expected paths use its form.
const gitPath = (path: string) => (process.platform === "win32" ? path.replace(/\\/g, "/") : path);
const env = () => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(fixture, "global.gitconfig"), GIT_TERMINAL_PROMPT: "0", HOME: fixture,
});
function git(args: string[], cwd: string) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 15000, env: env() });
  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", exit_code: result.status, timed_out: Boolean(result.error), truncated: false };
}
function setup(args: string[], cwd = work): string {
  const result = git(["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgSign=false", ...args], cwd);
  if (result.exit_code !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}
function inFixture(directory: unknown): directory is string {
  if (typeof directory !== "string") return false;
  try {
    const within = relative(fixture, realpathSync(directory));
    return within !== "" && within !== ".." && !within.startsWith(`..${sep}`) && !isAbsolute(within);
  } catch { return false; }
}
const marks = () => readdirSync(fixture).filter((name) => name.startsWith("RAN-"));
const adapter = { checkoutRef: (number: number) => `refs/pull/${number}/head` } as PullRequestAdapter;
const provider = providerFromRemote("git@github.com:team/app.git", "origin", () => true);
let context: PullRequestContext;

beforeEach(() => {
  fixture = realpathSync.native(mkdtempSync(join(tmpdir(), "glyph-pr-checkout-")));
  writeFileSync(join(fixture, "global.gitconfig"), "");
  setup(["init", "-q", "--bare", "--template=", "remote.git"], fixture);
  work = join(fixture, "app"); mkdirSync(work);
  setup(["init", "-q", "--template=", "--initial-branch=main"]);
  writeFileSync(join(work, "README.md"), "app\n");
  setup(["add", "README.md"]); setup(["commit", "-qm", "Base"]);
  setup(["remote", "add", "origin", join(fixture, "remote.git")]); setup(["push", "-q", "origin", "main"]);
  setup(["switch", "-qc", "pr"]); mkdirSync(join(work, ".husky"));
  for (const hook of ["post-checkout", "reference-transaction", "post-index-change"]) {
    writeFileSync(join(work, ".husky", hook), `#!/bin/sh\ntouch "${join(fixture, `RAN-${hook}`)}"\n`);
    chmodSync(join(work, ".husky", hook), 0o755);
  }
  writeFileSync(join(work, "feature.txt"), "from the pull request\n");
  setup(["add", "-A"]); setup(["commit", "-qm", "Pull request"]);
  head = setup(["rev-parse", "HEAD"]);
  setup(["push", "-q", "origin", "pr:refs/pull/7/head"]);
  setup(["switch", "-q", "main"]); setup(["branch", "-qD", "pr"]);
  setup(["config", "core.hooksPath", ".husky"]);
  context = { repoRoot: work, provider, account: { host: "github.com", account: null, source: "gh-active" } } as PullRequestContext;
  mock.excluded = [];
  mock.invoke.mockReset().mockImplementation(async (command: string, request: { program?: string; args: string[]; cwd?: string; folder: string }) => {
    if (command === "lsp_trust_exclude") { mock.excluded.push({ folder: request.folder, files: readdirSync(request.folder).sort() }); return request.folder; }
    if (command !== "shell_run_command" || request.program !== "git" || !inFixture(request.cwd)) throw new Error("Fixture rejects unrelated commands/directories");
    return git(request.args, request.cwd);
  });
  expect(marks()).toEqual([]);
});
afterEach(() => { rmSync(fixture, { recursive: true, force: true }); });

it("checks out the head the person read in its own folder, untrusted before it has files, and runs none of its hooks", async () => {
  const plan = await planCheckout(adapter, context, 7, head);
  expect(plan).toMatchObject({ path: gitPath(join(fixture, "app.worktrees", "pull-7")), source: "refs/pull/7/head", target: "refs/glyph/pull/7", remote: "origin" });
  const entry = await checkOutPullRequest(plan);
  expect(entry).toMatchObject({ path: plan.path, head, detached: true, branch: null });
  expect(readFileSync(join(plan.path, "feature.txt"), "utf8")).toBe("from the pull request\n");
  expect(mock.excluded).toEqual([{ folder: plan.path, files: [".git"] }]);
  expect(marks()).toEqual([]);
  expect(git(["status", "--porcelain"], plan.path).stdout).toBe("");
  // The person's own worktree is untouched.
  expect(setup(["branch", "--show-current"])).toBe("main");
  expect(existsSync(join(work, "feature.txt"))).toBe(false);
});

it("checks out nothing when the head on the remote is not the one read", async () => {
  const plan = await planCheckout(adapter, context, 7, "f".repeat(40));
  await expect(checkOutPullRequest(plan)).rejects.toThrow(`#7’s head is now ${head.slice(0, 8)}, not ffffffff, the one you read. Nothing was checked out.`);
  expect(existsSync(plan.path)).toBe(false);
  expect(mock.excluded).toEqual([]);
  await expect(checkOutPullRequest(await planCheckout(adapter, context, 8, head))).rejects.toThrow("Git could not fetch #8 from origin. Nothing was checked out. Git said:");
  expect(marks()).toEqual([]);
});

it("removes the new folder when it cannot be taken out of trust", async () => {
  const run = mock.invoke.getMockImplementation()!;
  mock.invoke.mockImplementation(async (command: string, request: never) => {
    if (command === "lsp_trust_exclude") throw new Error("No app data folder for the trust list.");
    return run(command, request);
  });
  const plan = await planCheckout(adapter, context, 7, head);
  await expect(checkOutPullRequest(plan)).rejects.toThrow("Glyph could not keep language servers out of the new folder, so it removed it. Nothing was checked out. No app data folder for the trust list.");
  expect(existsSync(plan.path)).toBe(false);
  expect(setup(["worktree", "list", "--porcelain"])).not.toContain("pull-7");
  expect(marks()).toEqual([]);
});

it("refuses a second checkout, an unread head and a remote it cannot name", async () => {
  await checkOutPullRequest(await planCheckout(adapter, context, 7, head));
  await expect(planCheckout(adapter, context, 7, head)).rejects.toThrow(`#7 is already checked out in pull-7, at ${head.slice(0, 8)}.`);
  await expect(planCheckout(adapter, context, 7, null)).rejects.toThrow("did not read this pull request’s head commit");
  // Only a full object id is fetched and compared: never a branch name, an abbreviation or an option.
  for (const name of ["main", head.slice(0, 12), "--upload-pack=x", `${head}\n`]) await expect(planCheckout(adapter, context, 7, name)).rejects.toThrow("did not read this pull request’s head commit");
  for (const remote of ["-c", "a/../b", ""]) {
    await expect(planCheckout(adapter, { ...context, provider: { ...provider, remote } }, 9, head)).rejects.toThrow("cannot name this repository’s remote exactly");
  }
  await expect(planCheckout({} as PullRequestAdapter, context, 7, head)).rejects.toThrow("cannot check out this provider’s requests");
});
