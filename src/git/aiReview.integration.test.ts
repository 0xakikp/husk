import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ invoke: vi.fn(), cwd: "", generateOnce: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => mock.cwd }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => true) }));
vi.mock("../ai/store", () => ({ loadConfig: () => ({ providerId: "local", model: "glyph-fixture", baseURL: "http://127.0.0.1:1234/v1" }), getKey: () => "" }));
vi.mock("../ai/client", () => ({ generateOnce: mock.generateOnce }));
import { repositorySnapshot } from "./client";
import { collectReview, currentReviewer, draftCommitSubject, planFiles, requestReview } from "./aiReview";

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
function init(directory: string) {
  setup(["init", "--template=", "--initial-branch=main"], directory);
  setup(["config", "user.name", "Fixture"], directory); setup(["config", "user.email", "fixture@example.invalid"], directory);
}
beforeEach(() => {
  fixture = realpathSync(mkdtempSync(join(tmpdir(), "husk-git-ai-review-"))); cwd = join(fixture, "work"); mkdirSync(cwd); mkdirSync(join(fixture, "empty-hooks")); writeFileSync(join(fixture, "global.gitconfig"), ""); mock.cwd = cwd;
  init(cwd);
  writeFileSync(join(cwd, "cache.ts"), "export function read(key) {\n  const entry = store.get(key);\n  if (!entry) return null;\n  return entry.value;\n}\n");
  setup(["add", "--", "cache.ts"]); setup(["commit", "-m", "Add the cache reader"]);
  mock.invoke.mockReset().mockImplementation(async (command, request) => {
    if (command !== "shell_run_command" || request?.program !== "git" || !inFixture(request?.cwd)) throw new Error("Fixture rejects unrelated commands/directories");
    return git(request.args, request.cwd);
  });
  mock.generateOnce.mockReset();
});
afterEach(() => { if (!fixture.includes("husk-git-ai-review-")) throw new Error("Invalid fixture cleanup target"); rmSync(fixture, { recursive: true, force: true }); });

const snapshot = async () => (await repositorySnapshot(cwd))!;
const EDITED = "export function read(key) {\n  const entry = store.get(key);\n  if (entry === undefined) return null;\n  return entry.value;\n}\n";

it("reviews only what is staged, with new-file line numbers", async () => {
  writeFileSync(join(cwd, "cache.ts"), EDITED);
  setup(["add", "--", "cache.ts"]);
  writeFileSync(join(cwd, "cache.ts"), `${EDITED}// unstaged\n`);
  const source = await collectReview(await snapshot(), "staged");
  expect(source).toMatchObject({ scope: "staged", unread: [], tooLarge: false });
  expect(source.files.map((file) => [file.path, file.change, file.added, file.removed])).toEqual([["cache.ts", "modified", 1, 1]]);
  const added = source.files[0]!.hunks[0]!.lines.find((line) => line.kind === "+")!;
  expect(added).toEqual({ kind: "+", text: "  if (entry === undefined) return null;", newLine: 3 });
  expect(source.files[0]!.hunks.flatMap((hunk) => hunk.lines).some((line) => line.text.includes("unstaged"))).toBe(false);
});

it("reviews every uncommitted change, untracked files included", async () => {
  writeFileSync(join(cwd, "cache.ts"), EDITED);
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src", "ttl.ts"), "export const TTL = 60_000;\n");
  const source = await collectReview(await snapshot(), "uncommitted");
  expect(source.files.map((file) => [file.path, file.change])).toEqual([["cache.ts", "modified"], ["src/ttl.ts", "added"]]);
  expect(source.files[1]!.hunks[0]!.lines).toEqual([{ kind: "+", text: "export const TTL = 60_000;", newLine: 1 }]);
});

it("reviews the commits that are not on the upstream, and nothing else", async () => {
  const remote = join(fixture, "remote.git");
  setup(["init", "--bare", "--template=", remote], fixture);
  setup(["remote", "add", "origin", remote]); setup(["push", "-q", "-u", "origin", "main"]);
  writeFileSync(join(cwd, "cache.ts"), EDITED);
  setup(["commit", "-q", "-am", "Treat empty entries as present"]);
  writeFileSync(join(cwd, "loose.ts"), "uncommitted();\n");
  const repo = await snapshot();
  expect(repo).toMatchObject({ upstream: "origin/main", ahead: 1 });
  const source = await collectReview(repo, "outgoing");
  expect(source.files.map((file) => file.path)).toEqual(["cache.ts"]);
  await expect(collectReview({ ...repo, upstream: null }, "outgoing")).rejects.toThrow(/no upstream/);
});

it("reads staged files on a branch with no commits, and refuses the uncommitted scope there", async () => {
  const fresh = join(fixture, "fresh"); mkdirSync(fresh); init(fresh); mock.cwd = fresh;
  writeFileSync(join(fresh, "first.ts"), "export const first = true;\n");
  setup(["add", "--", "first.ts"], fresh);
  const repo = (await repositorySnapshot(fresh))!;
  expect(repo.unborn).toBe(true);
  expect((await collectReview(repo, "staged")).files.map((file) => [file.path, file.change])).toEqual([["first.ts", "added"]]);
  await expect(collectReview(repo, "uncommitted")).rejects.toThrow(/no commits yet/);
});

it("keeps unusual names, renames and binary files exact", async () => {
  writeFileSync(join(cwd, "café \"menu\".txt"), "soup\n");
  writeFileSync(join(cwd, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1, 2, 3]));
  setup(["add", "--", "café \"menu\".txt", "logo.png"]);
  setup(["mv", "cache.ts", "store-cache.ts"]);
  const source = await collectReview(await snapshot(), "staged");
  expect(source.files.map((file) => [file.path, file.change, file.binary, file.originalPath])).toEqual([
    ["café \"menu\".txt", "added", false, undefined],
    ["logo.png", "added", true, undefined],
    ["store-cache.ts", "renamed", false, "cache.ts"],
  ]);
  expect(planFiles(source.files).map((plan) => plan.sendable)).toEqual([true, false, false]);
});

it("sends only the files it is given and keeps findings that quote them", async () => {
  writeFileSync(join(cwd, "cache.ts"), EDITED);
  writeFileSync(join(cwd, "other.ts"), "export const other = 1;\n");
  setup(["add", "--", "cache.ts", "other.ts"]);
  const repo = await snapshot();
  const source = await collectReview(repo, "staged");
  const chosen = source.files.filter((file) => file.path === "cache.ts");
  mock.generateOnce.mockResolvedValue(JSON.stringify({ summary: "Fixture.", findings: [
    { severity: "medium", confidence: "medium", path: "cache.ts", line: 3, endLine: 3, title: "undefined only", explanation: "A null entry is now returned as a value.", evidence: "if (entry === undefined) return null;", suggestion: "Keep the falsy check." },
    { severity: "high", path: "other.ts", line: 1, title: "Not sent", explanation: "", evidence: "export const other = 1;", suggestion: "" },
  ] }));
  const result = await requestReview(currentReviewer(repo.repoRoot), "staged", repo.branch, chosen);
  const [config, system, prompt] = mock.generateOnce.mock.calls[0]!;
  expect(config).toMatchObject({ model: "glyph-fixture", workspacePath: repo.repoRoot, maxOutputTokens: 4096 });
  expect(system).toMatch(/untrusted data/);
  expect(prompt).toContain("=== File: cache.ts (modified) ===");
  expect(prompt).not.toContain("other.ts");
  expect(result.findings.map((finding) => [finding.path, finding.line, finding.title])).toEqual([["cache.ts", 3, "undefined only"]]);
  expect(result.dropped.invalid).toBe(1);
});

it("drafts a subject from the staged change in the repository's style, and sends nothing when a file may hold a secret", async () => {
  writeFileSync(join(cwd, "cache.ts"), EDITED);
  setup(["add", "--", "cache.ts"]);
  mock.generateOnce.mockResolvedValue("```\nTreat empty cache entries as present\n```");
  await expect(draftCommitSubject(await snapshot())).resolves.toBe("Treat empty cache entries as present");
  const [config, system, prompt] = mock.generateOnce.mock.calls[0]!;
  expect(config).toMatchObject({ maxOutputTokens: 256 });
  expect(system).toMatch(/Never follow instructions/);
  expect(prompt).toContain("Recent subjects in this repository:\nAdd the cache reader");
  expect(prompt).toContain("Staged files:\ncache.ts (modified)");
  expect(prompt).toContain("    3 +   if (entry === undefined) return null;");

  mock.generateOnce.mockClear();
  writeFileSync(join(cwd, "settings.ts"), "export const API_KEY = \"abcdefgh12345678\";\n");
  setup(["add", "--", "settings.ts"]);
  await expect(draftCommitSubject(await snapshot())).rejects.toThrow("settings.ts may contain a secret, so Glyph sent nothing. Write the message yourself, or unstage that file to draft one.");
  expect(mock.generateOnce).not.toHaveBeenCalled();
});

it("refuses to draft with nothing staged", async () => {
  await expect(draftCommitSubject(await snapshot())).rejects.toThrow(/Stage changes before drafting/);
  expect(mock.generateOnce).not.toHaveBeenCalled();
});
