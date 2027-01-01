import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ invoke: vi.fn(), cwd: "", env: {} as Record<string, string>, commands: [] as string[][] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => mock.cwd }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => true) }));
import { readCommitAuthor, readCommitIdentity, removeRemoteCredentials, setRepositoryAuthor, signingWithoutKey } from "./commitIdentity";

// Real Git, only in disposable repositories: the global config is a fixture
// file, no system config, hooks or network remotes, and the environment's
// EMAIL and GIT_* are removed unless a test sets them.
let fixture: string; let cwd: string; let global: string;
function git(args: string[], directory = cwd) {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_") && key !== "EMAIL"));
  const result = spawnSync("git", ["-c", `core.hooksPath=${join(fixture, "empty-hooks")}`, "-c", "core.fsmonitor=false", ...args], {
    cwd: directory, encoding: "utf8", timeout: 10_000,
    env: { ...inherited, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: global, GIT_TERMINAL_PROMPT: "0", ...mock.env },
  });
  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", exit_code: result.status, timed_out: Boolean(result.error), truncated: false };
}
function setup(args: string[], directory = cwd) { const result = git(args, directory); if (result.exit_code !== 0) throw new Error(result.stderr || "Fixture Git command failed"); return result.stdout; }
// Git names folders with forward slashes on Windows; expected paths use its form.
const gitPath = (path: string) => (process.platform === "win32" ? path.replace(/\\/g, "/") : path);
function inFixture(directory: unknown): directory is string {
  if (typeof directory !== "string") return false;
  let resolved: string;
  try { resolved = realpathSync(directory); } catch { return false; }
  const within = relative(fixture, resolved);
  return within !== "" && within !== ".." && !within.startsWith(`..${sep}`) && !isAbsolute(within);
}
beforeEach(() => {
  fixture = realpathSync.native(mkdtempSync(join(tmpdir(), "husk-git-fixture-"))); cwd = join(fixture, "work"); global = gitPath(join(fixture, "global.gitconfig"));
  mkdirSync(cwd); mkdirSync(join(fixture, "empty-hooks")); writeFileSync(global, ""); mock.cwd = cwd; mock.env = {}; mock.commands = [];
  setup(["init", "-q", "--template=", "--initial-branch=main"]);
  mock.invoke.mockReset().mockImplementation(async (command, args) => {
    if (command !== "shell_run_command" || args?.program !== "git" || !inFixture(args?.cwd)) throw new Error("Fixture forbids unrelated commands and directories");
    mock.commands.push(args.args);
    return git(args.args, args.cwd);
  });
});
afterEach(() => { if (!fixture.includes("husk-git-fixture-")) throw new Error("Invalid fixture cleanup target"); rmSync(fixture, { recursive: true, force: true }); });

it("says where the author comes from: this repository, global config, or a file global config includes for this folder", async () => {
  writeFileSync(global, `[user]\n\tname = Global Person\n\temail = global@example.invalid\n`);
  expect((await readCommitAuthor(cwd)).author).toEqual({
    status: "set", name: "Global Person", email: "global@example.invalid",
    nameSource: { kind: "config", key: "user.name", scope: "global", origin: global },
    emailSource: { kind: "config", key: "user.email", scope: "global", origin: global },
  });
  const work = gitPath(join(fixture, "work.gitconfig"));
  writeFileSync(work, `[user]\n\temail = work@example.invalid\n`);
  writeFileSync(global, `[user]\n\tname = Global Person\n\temail = global@example.invalid\n[includeIf "gitdir:${gitPath(cwd)}/"]\n\tpath = ${work}\n`);
  expect((await readCommitAuthor(cwd)).author).toMatchObject({ status: "set", email: "work@example.invalid", emailSource: { kind: "config", scope: "global", origin: work }, nameSource: { origin: global } });
  setup(["config", "user.email", "  local@example.invalid "]);
  expect((await readCommitAuthor(cwd)).author).toMatchObject({ email: "local@example.invalid", emailSource: { kind: "config", key: "user.email", scope: "local" } });
  // author.email outranks user.email for the author.
  setup(["config", "author.email", "author@example.invalid"]);
  expect((await readCommitAuthor(cwd)).author).toMatchObject({ email: "author@example.invalid", emailSource: { kind: "config", key: "author.email", scope: "local" } });
  // Read-only: git var and git config, nothing else.
  expect(new Set(mock.commands.map((args) => args.find((arg) => !arg.startsWith("-") && !arg.includes("=")) ))).toEqual(new Set(["var", "config"]));
});

it("tells an author from the environment, Git's fallback email, and no author at all", async () => {
  writeFileSync(global, `[user]\n\tname = Global Person\n`);
  mock.env = { GIT_AUTHOR_EMAIL: "env@example.invalid" };
  expect((await readCommitAuthor(cwd)).author).toMatchObject({ status: "set", email: "env@example.invalid", emailSource: { kind: "environment" }, nameSource: { kind: "config" } });
  // The environment outranks a set author.email, and user.email is then not
  // where the address came from, even when it holds the same one.
  writeFileSync(global, `[user]\n\tname = Global Person\n\temail = env@example.invalid\n[author]\n\temail = author@example.invalid\n`);
  expect((await readCommitAuthor(cwd)).author).toMatchObject({ status: "set", email: "env@example.invalid", emailSource: { kind: "environment" } });
  writeFileSync(global, `[user]\n\tname = Global Person\n`);
  // EMAIL is not Git config: Git falls back to it, and would guess without it.
  mock.env = { EMAIL: "mail@example.invalid" };
  expect((await readCommitAuthor(cwd)).author).toMatchObject({ status: "fallback", email: "mail@example.invalid", emailSource: { kind: "fallback" }, nameSource: { kind: "config" } });
  mock.env = {};
  writeFileSync(global, `[user]\n\tuseConfigOnly = true\n`);
  expect((await readCommitAuthor(cwd)).author).toEqual({ status: "missing" });
});

it("reports signing as configured, and SSH signing without a key as the failure Git would hit", async () => {
  writeFileSync(global, `[user]\n\tname = A\n\temail = a@example.invalid\n`);
  expect((await readCommitAuthor(cwd)).signing).toEqual({ on: false });
  setup(["config", "commit.gpgSign", "true"]);
  expect((await readCommitAuthor(cwd)).signing).toMatchObject({ on: true, format: "openpgp", key: null });
  setup(["config", "gpg.format", "ssh"]);
  const signing = (await readCommitAuthor(cwd)).signing;
  expect(signingWithoutKey(signing)).toBe(true);
  // The failure is Git's own: a commit is refused.
  writeFileSync(join(cwd, "a.txt"), "a\n"); setup(["add", "a.txt"]);
  expect(git(["commit", "-q", "-m", "x"]).exit_code).not.toBe(0);
  setup(["config", "user.signingKey", join(fixture, "id.pub")]);
  expect((await readCommitAuthor(cwd)).signing).toMatchObject({ on: true, format: "ssh", key: join(fixture, "id.pub"), keySource: { kind: "config", scope: "local" } });
  // A value-less key is true.
  setup(["config", "--unset", "commit.gpgSign"]);
  writeFileSync(join(cwd, ".git", "config"), `${readFileSync(join(cwd, ".git", "config"), "utf8")}[commit]\n\tgpgsign\n`);
  expect((await readCommitAuthor(cwd)).signing.on).toBe(true);
});

it("summarises remotes without their credentials, and removes a password or token only from the address shown", async () => {
  writeFileSync(global, `[user]\n\tname = A\n\temail = a@example.invalid\n`);
  setup(["remote", "add", "origin", "https://someone:not-a-real-token@example.invalid/org/repo.git"]);
  setup(["remote", "add", "mirror", join(fixture, "mirror.git")]);
  setup(["config", "remote.mirror.pushurl", "https://ghp_notreal@example.invalid/org/mirror.git"]);
  const identity = await readCommitIdentity(cwd);
  expect(identity.remotes).toEqual([
    { name: "mirror", fetch: [{ host: null, transport: "local", credentials: false }], push: [{ host: "example.invalid", transport: "https", credentials: true }], pushConfigured: true },
    { name: "origin", fetch: [{ host: "example.invalid", transport: "https", credentials: true }], push: [{ host: "example.invalid", transport: "https", credentials: true }], pushConfigured: false },
  ]);
  expect(JSON.stringify(identity)).not.toMatch(/not-a-real-token|ghp_notreal/);

  // origin has no push address of its own: cleaning one would add it.
  await expect(removeRemoteCredentials(cwd, "origin", true)).rejects.toThrow("no separate push address");
  await removeRemoteCredentials(cwd, "origin", false);
  expect(setup(["remote", "get-url", "origin"]).trim()).toBe("https://example.invalid/org/repo.git");
  await removeRemoteCredentials(cwd, "mirror", true);
  expect(setup(["remote", "get-url", "--push", "mirror"]).trim()).toBe("https://example.invalid/org/mirror.git");
  expect(setup(["remote", "get-url", "mirror"]).trim()).toBe(join(fixture, "mirror.git"));
  expect(JSON.stringify(await readCommitIdentity(cwd))).not.toContain("\"credentials\":true");

  // Several addresses are left to the terminal.
  setup(["remote", "set-url", "--add", "origin", "https://a:b@example.invalid/second.git"]);
  await expect(removeRemoteCredentials(cwd, "origin", false)).rejects.toThrow("several addresses");
  await expect(removeRemoteCredentials(cwd, "gone", false)).rejects.toThrow("no longer exists");
});

it("sets the author in this repository only, never in global config", async () => {
  writeFileSync(global, `[user]\n\tuseConfigOnly = true\n`);
  await expect(setRepositoryAuthor(cwd, "Ada", "not an address")).rejects.toThrow();
  await setRepositoryAuthor(cwd, " Ada Lovelace ", "ada@example.invalid");
  expect((await readCommitAuthor(cwd)).author).toMatchObject({ status: "set", name: "Ada Lovelace", email: "ada@example.invalid", emailSource: { scope: "local" } });
  expect(readFileSync(global, "utf8")).toBe(`[user]\n\tuseConfigOnly = true\n`);
  // A linked worktree shares it.
  writeFileSync(join(cwd, "a.txt"), "a\n"); setup(["add", "a.txt"]); setup(["commit", "-q", "-m", "First"]);
  const linked = join(fixture, "linked");
  setup(["worktree", "add", "-q", "--detach", linked]);
  expect((await readCommitAuthor(linked)).author).toMatchObject({ status: "set", email: "ada@example.invalid" });
});
