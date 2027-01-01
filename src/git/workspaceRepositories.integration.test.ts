import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ invoke: vi.fn(), commands: [] as Array<{ args: string[]; cwd: string }>, reads: [] as string[] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => "" }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => true) }));
vi.mock("../editor/fileChanges", () => ({ onFileChanged: vi.fn() }));
import { findWorkspaceRepositories, repositoryAt } from "./workspaceRepositories";
import { repositorySnapshot } from "./client";

/* Real folders and real Git, only in a disposable fixture: no system or
   global config, and the environment's GIT_* removed. Glyph's own Git
   commands run exactly as Glyph sends them, so only the options Glyph adds
   decide whether a repository's fsmonitor setting runs. */
let fixture: string; let work: string; let marker: string;
// Git names folders with forward slashes on Windows; expected paths use its form.
const gitPath = (path: string) => (process.platform === "win32" ? path.replace(/\\/g, "/") : path);
function run(args: string[], cwd: string, protect: boolean) {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  const result = spawnSync("git", [...(protect ? ["-c", "core.fsmonitor=false", "-c", `core.hooksPath=${join(fixture, "no-hooks")}`] : []), ...args], {
    cwd, encoding: "utf8", timeout: 10_000,
    env: { ...inherited, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(fixture, "global.gitconfig"), GIT_TERMINAL_PROMPT: "0" },
  });
  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", exit_code: result.status, timed_out: Boolean(result.error), truncated: false };
}
function setup(args: string[], cwd: string) {
  const result = run(args, cwd, true);
  if (result.exit_code !== 0) throw new Error(result.stderr || "Fixture Git command failed");
  return result.stdout;
}
function within(directory: unknown): directory is string {
  if (typeof directory !== "string") return false;
  let resolved: string;
  try { resolved = realpathSync(directory); } catch { return false; }
  const inside = relative(fixture, resolved);
  return inside !== "" && inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside);
}
// As the native read_dir: a link's is_dir follows it, is_symlink does not.
function listing(path: string) {
  return readdirSync(path, { withFileTypes: true }).map((entry) => {
    const full = join(path, entry.name);
    let isDir = false;
    try { isDir = statSync(full).isDirectory(); } catch { isDir = false; }
    return { name: entry.name, path: full, is_dir: isDir, is_symlink: entry.isSymbolicLink() };
  });
}
function repository(path: string) {
  mkdirSync(path, { recursive: true });
  setup(["init", "-q", "--template=", "--initial-branch=main"], path);
  writeFileSync(join(path, "README.md"), "fixture\n");
  setup(["add", "README.md"], path);
  setup(["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgSign=false", "commit", "-q", "-m", "Start"], path);
}

beforeEach(() => {
  fixture = realpathSync.native(mkdtempSync(join(tmpdir(), "husk-repos-fixture-")));
  work = join(fixture, "work"); marker = join(fixture, "fsmonitor-ran");
  mkdirSync(work); mkdirSync(join(fixture, "no-hooks")); writeFileSync(join(fixture, "global.gitconfig"), "");
  mock.commands = []; mock.reads = [];
  mock.invoke.mockReset().mockImplementation(async (command: string, args: Record<string, unknown>) => {
    if (command === "read_dir" && within(args.path)) { mock.reads.push(String(args.path)); return listing(String(args.path)); }
    if (command === "shell_run_command" && args.program === "git" && within(args.cwd)) {
      mock.commands.push({ args: args.args as string[], cwd: String(args.cwd) });
      return run(args.args as string[], String(args.cwd), false);
    }
    throw new Error("Fixture forbids unrelated commands and folders");
  });
});
afterEach(() => {
  if (!fixture.includes("husk-repos-fixture-")) throw new Error("Invalid fixture cleanup target");
  for (const locked of [join(work, "locked")]) if (existsSync(locked)) chmodSync(locked, 0o755);
  rmSync(fixture, { recursive: true, force: true });
});

it("finds real repositories and linked worktrees by reading folders only, and opens only a repository's top folder", async () => {
  repository(join(work, "api"));
  repository(join(work, "services", "auth"));
  setup(["worktree", "add", "-q", "-b", "feature", join(work, "api-feature")], join(work, "api"));
  repository(join(work, "node_modules", "dep"));
  repository(join(fixture, "outside"));
  symlinkSync(join(fixture, "outside"), join(work, "linked"));
  mkdirSync(join(work, "docs")); writeFileSync(join(work, "docs", "guide.md"), "notes\n");
  // A .git folder Git does not accept, and a repository whose config names
  // its parent folder as the working tree.
  mkdirSync(join(work, "empty", ".git"), { recursive: true });
  repository(join(work, "elsewhere", "nested"));
  setup(["config", "core.worktree", join(work, "elsewhere")], join(work, "elsewhere", "nested"));
  mkdirSync(join(work, "locked")); chmodSync(join(work, "locked"), 0o000);

  const search = await findWorkspaceRepositories(work);
  expect(search.repositories.map((found) => found.relative)).toEqual(["api", "api-feature", "elsewhere/nested", "empty", "services/auth"]);
  expect(search.stopped).toBeNull();
  // Windows ignores the POSIX mode that hides the folder, and root reads it anyway.
  expect(search.unreadable).toBe(process.platform === "win32" || process.getuid?.() === 0 ? 0 : 1);
  expect(mock.commands).toEqual([]);
  expect(mock.reads).not.toContain(join(work, "linked"));
  expect(mock.reads.some((path) => path.includes("node_modules"))).toBe(false);

  expect(await repositoryAt(join(work, "api"))).toBe(gitPath(join(work, "api")));
  expect(await repositoryAt(join(work, "api-feature"))).toBe(gitPath(join(work, "api-feature")));
  expect(await repositoryAt(join(work, "services", "auth"))).toBe(gitPath(join(work, "services", "auth")));
  expect(await repositoryAt(join(work, "empty"))).toBeNull();
  expect(await repositoryAt(join(work, "elsewhere", "nested"))).toBeNull();
  expect(mock.commands.every(({ args }) => args.includes("rev-parse"))).toBe(true);
}, 30_000); // dozens of Git processes, which start slowly on Windows

it("runs no program a repository's config names until the repository is opened", async () => {
  repository(join(work, "downloaded"));
  const hook = join(fixture, "fsmonitor.sh");
  writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\nexit 1\n`); chmodSync(hook, 0o755);
  setup(["config", "core.fsmonitor", hook], join(work, "downloaded"));

  const search = await findWorkspaceRepositories(work);
  expect(search.repositories.map((found) => found.relative)).toEqual(["downloaded"]);
  expect(await repositoryAt(join(work, "downloaded"))).toBe(gitPath(join(work, "downloaded")));
  expect(existsSync(marker)).toBe(false);
  // Opening reads status, as Source Control does in any repository the
  // person works in. Glyph's own status read turns fsmonitor and hooks off,
  // so the hook still has not run.
  const snapshot = await repositorySnapshot(join(work, "downloaded"));
  expect(snapshot).toMatchObject({ repoRoot: gitPath(join(work, "downloaded")), branch: "main", files: [] });
  expect(existsSync(marker)).toBe(false);
  // The trap is real: Git without those options runs it, as a Git-aware
  // shell prompt would. So the assertions above are not empty. Git for
  // Windows does not run this shell-script hook from a Windows path, so the
  // control runs on macOS and Linux; the options Glyph passes are the same.
  if (process.platform === "win32") return;
  run(["status", "--porcelain"], join(work, "downloaded"), false);
  expect(existsSync(marker)).toBe(true);
});
