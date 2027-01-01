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
import { collectReview, currentReviewer, draftCommitSubject, planFiles, requestReview, reviewChoices } from "./aiReview";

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
  fixture = realpathSync.native(mkdtempSync(join(tmpdir(), "husk-git-ai-review-"))); cwd = join(fixture, "work"); mkdirSync(cwd); mkdirSync(join(fixture, "empty-hooks")); writeFileSync(join(fixture, "global.gitconfig"), ""); mock.cwd = cwd;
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
  // Windows forbids a double quote in a file name.
  const unusual = process.platform === "win32" ? "café 'menu'.txt" : "café \"menu\".txt";
  writeFileSync(join(cwd, unusual), "soup\n");
  writeFileSync(join(cwd, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1, 2, 3]));
  setup(["add", "--", unusual, "logo.png"]);
  setup(["mv", "cache.ts", "store-cache.ts"]);
  const source = await collectReview(await snapshot(), "staged");
  expect(source.files.map((file) => [file.path, file.change, file.binary, file.originalPath])).toEqual([
    [unusual, "added", false, undefined],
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

const head = () => setup(["rev-parse", "HEAD"]).trim();
const paths = (source: { files: { path: string; change: string }[] }) => source.files.map((file) => [file.path, file.change]);

it("reviews one commit against its parent, a first commit against nothing, and a merge against what it brought in", async () => {
  const first = head();
  writeFileSync(join(cwd, "cache.ts"), EDITED);
  setup(["commit", "-q", "-am", "Treat only undefined as missing"]);
  const second = head();
  // Later work in the tree does not change what a commit holds.
  writeFileSync(join(cwd, "cache.ts"), `${EDITED}// uncommitted\n`);
  writeFileSync(join(cwd, "loose.ts"), "uncommitted();\n");
  const repo = await snapshot();
  const one = await collectReview(repo, { scope: "commit", commit: second });
  expect(paths(one)).toEqual([["cache.ts", "modified"]]);
  expect(one.files[0]!.hunks.flatMap((hunk) => hunk.lines).find((line) => line.kind === "+")).toMatchObject({ text: "  if (entry === undefined) return null;", newLine: 3 });
  expect(one.heading).toBe(`Review commit ${second.slice(0, 8)} (Treat only undefined as missing). Line numbers are as of that commit.`);
  expect(one.linesAt).toBe(second.slice(0, 8));
  expect(paths(await collectReview(repo, { scope: "commit", commit: first }))).toEqual([["cache.ts", "added"]]);

  setup(["checkout", "-q", "--", "cache.ts"]); rmSync(join(cwd, "loose.ts"));
  setup(["switch", "-q", "-c", "side"]);
  writeFileSync(join(cwd, "side.ts"), "export const side = compute();\n");
  setup(["add", "--", "side.ts"]); setup(["commit", "-q", "-m", "Add the side module"]);
  setup(["switch", "-q", "main"]);
  writeFileSync(join(cwd, "other.ts"), "export const other = compute();\n");
  setup(["add", "--", "other.ts"]); setup(["commit", "-q", "-m", "Add the other module"]);
  setup(["merge", "-q", "--no-ff", "-m", "Merge side", "side"]);
  expect(paths(await collectReview(await snapshot(), { scope: "commit", commit: head() }))).toEqual([["side.ts", "added"]]);
});

it("refuses a commit that is not a full hash or not in this repository", async () => {
  const repo = await snapshot();
  await expect(collectReview(repo, { scope: "commit", commit: "HEAD" })).rejects.toThrow("Choose a commit to review.");
  await expect(collectReview(repo, { scope: "commit", commit: "--output=/tmp/x" })).rejects.toThrow("Choose a commit to review.");
  await expect(collectReview(repo, { scope: "commit", commit: "0123456789abcdef0123456789abcdef01234567" })).rejects.toThrow("That commit is not in this repository.");
});

it("compares this branch with another from where they diverged, and says when it cannot", async () => {
  setup(["switch", "-q", "-c", "feature"]);
  writeFileSync(join(cwd, "cache.ts"), EDITED);
  setup(["commit", "-q", "-am", "Treat only undefined as missing"]);
  setup(["switch", "-q", "main"]);
  writeFileSync(join(cwd, "other.ts"), "export const other = compute();\n");
  setup(["add", "--", "other.ts"]); setup(["commit", "-q", "-m", "Add the other module on main"]);
  setup(["switch", "-q", "feature"]);
  const repo = await snapshot();
  const source = await collectReview(repo, { scope: "branch", base: "refs/heads/main" });
  // main's later commit is not this branch's change.
  expect(paths(source)).toEqual([["cache.ts", "modified"]]);
  expect(source.heading).toBe("Review the changes on branch feature since it diverged from main.");
  expect(source.linesAt).toBe(head().slice(0, 8));

  await expect(collectReview(repo, { scope: "branch", base: "main" })).rejects.toThrow("Choose a branch to compare with.");
  await expect(collectReview(repo, { scope: "branch", base: "refs/remotes/origin/main" })).rejects.toThrow("origin/main is not in this repository. Fetch it, then try again.");
  setup(["switch", "-q", "--orphan", "unrelated"]);
  writeFileSync(join(cwd, "alone.ts"), "export const alone = true;\n");
  setup(["add", "--", "alone.ts"]); setup(["commit", "-q", "-m", "Start over"]);
  setup(["switch", "-q", "feature"]);
  await expect(collectReview(await snapshot(), { scope: "branch", base: "refs/heads/unrelated" })).rejects.toThrow("This branch and unrelated share no history.");
});

it("reviews a pull request at exactly the head that was read, whatever is checked out", async () => {
  setup(["switch", "-q", "-c", "feature"]);
  writeFileSync(join(cwd, "cache.ts"), EDITED);
  setup(["commit", "-q", "-am", "Treat only undefined as missing"]);
  const read = head();
  // Where the pull request view fetches it, then the branch moves on.
  setup(["update-ref", "refs/glyph/pull/7", read]);
  writeFileSync(join(cwd, "later.ts"), "export const later = true;\n");
  setup(["add", "--", "later.ts"]); setup(["commit", "-q", "-m", "A later commit"]);
  setup(["switch", "-q", "main"]);
  writeFileSync(join(cwd, "other.ts"), "export const other = compute();\n");
  setup(["add", "--", "other.ts"]); setup(["commit", "-q", "-m", "Add the other module on main"]);
  const repo = await snapshot();
  const source = await collectReview(repo, { scope: "pull", number: 7, head: read, base: "refs/heads/main" });
  // The head read, not the branch's later commit, and not main's change.
  expect(paths(source)).toEqual([["cache.ts", "modified"]]);
  expect(source.heading).toBe(`Review pull request #7 at its head ${read.slice(0, 8)}: its changes since it diverged from main. Line numbers are as of that head.`);
  expect(source.linesAt).toBe(read.slice(0, 8));

  const missing = "0123456789abcdef0123456789abcdef01234567";
  await expect(collectReview(repo, { scope: "pull", number: 7, head: missing, base: "refs/heads/main" })).rejects.toThrow(`#7's head ${missing.slice(0, 8)} is not in this repository. Open the review from the pull request again.`);
  // An annotated tag's id names the commit it points at, not itself: never that commit in its place.
  setup(["tag", "-a", "-m", "Tagged", "fixture-tag", read]);
  const tag = setup(["rev-parse", "--verify", "refs/tags/fixture-tag"]).trim();
  expect(tag).not.toBe(read);
  await expect(collectReview(repo, { scope: "pull", number: 7, head: tag, base: "refs/heads/main" })).rejects.toThrow(`#7's head ${tag.slice(0, 8)} is not in this repository. Open the review from the pull request again.`);
  await expect(collectReview(repo, { scope: "pull", number: 7, head: "main", base: "refs/heads/main" })).rejects.toThrow("Glyph did not read this pull request's head commit. Read it again.");
  await expect(collectReview(repo, { scope: "pull", number: 7, head: read, base: "main" })).rejects.toThrow("Glyph cannot name this pull request's base branch.");
});

it("lists recent commits and the branches to compare with, preferring the remote's default branch", async () => {
  writeFileSync(join(cwd, "cache.ts"), EDITED);
  setup(["commit", "-q", "-am", "Treat only undefined as missing"]);
  setup(["branch", "release"]);
  setup(["switch", "-q", "-c", "feature"]);
  // A remote-tracking branch and the remote's HEAD, without a network.
  setup(["update-ref", "refs/remotes/origin/main", "main"]);
  setup(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
  const choices = await reviewChoices(await snapshot());
  expect(choices.commits.map((commit) => commit.subject)).toEqual(["Treat only undefined as missing", "Add the cache reader"]);
  expect(choices.commits[0]).toEqual({ hash: head(), short: head().slice(0, 8), subject: "Treat only undefined as missing" });
  expect(choices.branches.map((branch) => [branch.ref, branch.kind])).toEqual([["refs/heads/main", "local"], ["refs/heads/release", "local"], ["refs/remotes/origin/main", "remote"]]);
  expect(choices.defaultBase).toBe("refs/remotes/origin/main");
  setup(["update-ref", "-d", "refs/remotes/origin/HEAD"]); setup(["update-ref", "-d", "refs/remotes/origin/main"]);
  expect((await reviewChoices(await snapshot())).defaultBase).toBe("refs/heads/main");
});

it("reviews selected code as it is, without Git, and keeps a finding that quotes one of its lines", async () => {
  const repo = await snapshot();
  mock.invoke.mockClear();
  const source = await collectReview(repo, { scope: "selection", path: "cache.ts", startLine: 2, text: "  const entry = store.get(key);\r\n  if (!entry) return null;\r\n" });
  expect(mock.invoke).not.toHaveBeenCalled();
  expect(source.files[0]!.hunks[0]!.lines).toEqual([
    { kind: " ", text: "  const entry = store.get(key);", newLine: 2 },
    { kind: " ", text: "  if (!entry) return null;", newLine: 3 },
  ]);
  mock.generateOnce.mockResolvedValue(JSON.stringify({ findings: [
    { severity: "medium", path: "cache.ts", line: 3, title: "A falsy value reads as missing", explanation: "0 and empty strings return null.", evidence: "if (!entry) return null;", suggestion: "" },
    { severity: "high", path: "cache.ts", line: 4, title: "Not selected", explanation: "", evidence: "return entry.value;", suggestion: "" },
  ] }));
  const result = await requestReview(currentReviewer(repo.repoRoot), source, repo.branch, source.files);
  const prompt = mock.generateOnce.mock.calls[0]![2] as string;
  expect(prompt.split("\n")[0]).toBe("Review lines 2–3 of cache.ts as they are now. This is existing code, not a change, so every line is marked unchanged.");
  expect(prompt).toContain("=== File: cache.ts (selected lines 2–3, unchanged) ===\n    2     const entry = store.get(key);\n    3     if (!entry) return null;\n");
  expect(result.findings.map((finding) => [finding.line, finding.title])).toEqual([[3, "A falsy value reads as missing"]]);
  expect(result.dropped.ungrounded).toBe(1);
  await expect(collectReview(repo, { scope: "selection", path: "cache.ts", startLine: 1, text: " \n\t\n" })).rejects.toThrow("Select some code to review.");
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
