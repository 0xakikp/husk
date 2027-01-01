// @vitest-environment happy-dom
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ workspace: "/repo", readDir: vi.fn(), home: vi.fn(), isRepo: vi.fn(), runGit: vi.fn(), snapshot: vi.fn(), stage: vi.fn(), unstage: vi.fn(), commit: vi.fn(), push: vi.fn(), pull: vi.fn(), fetch: vi.fn(), diff: vi.fn(), untracked: vi.fn(), copy: vi.fn(), toast: vi.fn(), provider: vi.fn(), defaults: vi.fn(), common: vi.fn(), worktree: vi.fn(), stageHunk: vi.fn(), canStage: vi.fn(), operation: vi.fn(), abort: vi.fn(), take: vi.fn(), draft: vi.fn(), aiEnabled: true, author: vi.fn(), identity: vi.fn(), setAuthor: vi.fn(), repoIdentities: vi.fn(), pushAccount: vi.fn(), settings: vi.fn(), cliInfo: vi.fn() }));
vi.mock("../settings/preferences", () => ({ usePrefs: () => ({ aiEnabled: mock.aiEnabled }) }));
vi.mock("./aiReview", () => ({ draftCommitSubject: mock.draft }));
vi.mock("./AiReviewPanel", () => ({ AiReviewPanel: ({ onClose, request, onDraftComment }: { onClose: () => void; request?: { kind: string } | null; onDraftComment?: (number: number, comment: { head: string; path: string; line: number; text: string }) => void }) => <div>Repository workflow: ai-review{request ? ` of a ${request.kind}` : ""}<button onClick={onClose}>Back to Git</button>
  {onDraftComment && <button onClick={() => onDraftComment(7, { head: "c".repeat(40), path: "src/a.ts", line: 3, text: "Finding." })}>Stand-in draft</button>}</div> }));
vi.mock("../workspace/store", () => ({ useWorkspaceRoot: () => mock.workspace, getWorkspaceRoot: () => mock.workspace }));
vi.mock("../toast", () => ({ toast: mock.toast }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: mock.copy }));
vi.mock("../components/Modal", () => ({ Modal: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("./GitGraphPanel", () => ({ GitGraphPanel: ({ onClose }: { onClose: () => void }) => <div>Local history view<button onClick={onClose}>Back</button></div> }));
vi.mock("./IssuesPanel", () => ({ IssuesPanel: () => <div>Local issues view</div> }));
vi.mock("./review", () => ({ detectReviewProvider: mock.provider }));
vi.mock("./patches", () => ({ canStageDiffHunks: mock.canStage, stageDiffHunk: mock.stageHunk, readConflictVersions: async () => ({ base: "base", ours: "ours", theirs: "theirs", oids: { base: "1".repeat(40), ours: "2".repeat(40), theirs: "3".repeat(40) } }) }));
vi.mock("./conflicts", () => ({ conflictOperation: mock.operation, abortOperation: mock.abort, takeConflictSide: mock.take,
  OPERATION_NAME: { merge: "merge", rebase: "rebase", "cherry-pick": "cherry-pick", revert: "revert", am: "patch series" } }));
vi.mock("./GitDiffView", () => ({ GitDiffView: ({ text, onOpenFile, onStageHunk }: { text: string; onOpenFile?: () => void; onStageHunk?: (index: number) => Promise<void> }) => <div><pre>{text}</pre>{onOpenFile && <button onClick={onOpenFile}>Open file</button>}{onStageHunk && <button onClick={() => void onStageHunk(0)}>Stage change</button>}</div> }));
vi.mock("./RepositoryActions", () => ({ RepositoryActions: ({ kind, onClose }: { kind: string; onClose: () => void }) => <div>Repository workflow: {kind}<button onClick={onClose}>Back to Git</button></div> }));
vi.mock("./CheckpointsPanel", () => ({ CheckpointsPanel: ({ onClose }: { onClose: () => void }) => <div>Repository workflow: checkpoints<button onClick={onClose}>Back to Git</button></div> }));
vi.mock("./WorktreesPanel", () => ({ WorktreesPanel: ({ onClose }: { onClose: () => void }) => <div>Repository workflow: worktrees<button onClick={onClose}>Back to Git</button></div> }));
vi.mock("./GitReviewPanel", () => ({ GitReviewPanel: ({ mode, onClose, onAiReview, onOpenPullRequest }: { mode: string; onClose: () => void; onAiReview?: (request: { kind: "branch"; base: string }) => void; onOpenPullRequest?: (number: number) => void }) => <div>Review workflow: {mode}<button onClick={onClose}>Back to Git</button>{onAiReview && <button onClick={() => onAiReview({ kind: "branch", base: "refs/remotes/origin/main" })}>Review with AI…</button>}{onOpenPullRequest && <button onClick={() => onOpenPullRequest(42)}>Open in Glyph</button>}</div> }));
vi.mock("./workspaceActions", () => ({ recordedDefaultBranches: mock.defaults }));
// The repository's identities are read through Git elsewhere; here they are given.
vi.mock("./repositoryIdentities", async (importOriginal) => ({ ...await importOriginal<typeof import("./repositoryIdentities")>(), readRepositoryIdentities: mock.repoIdentities, checkPushAccount: mock.pushAccount }));
vi.mock("../settings/settingsNavigation", () => ({ openSettingsTo: mock.settings }));
// gh --version, given: whether a chosen account can be used at all.
vi.mock("../connections/connectionModel", async (importOriginal) => ({ ...await importOriginal<typeof import("../connections/connectionModel")>(), cliInfo: mock.cliInfo }));
vi.mock("./commitIdentity", async (importOriginal) => ({ ...await importOriginal<typeof import("./commitIdentity")>(), readCommitAuthor: mock.author, readCommitIdentity: mock.identity, setRepositoryAuthor: mock.setAuthor }));
vi.mock("../fs", async (importOriginal) => ({ ...await importOriginal<typeof import("../fs")>(), readDir: mock.readDir, homeDir: mock.home }));
vi.mock("./client", () => ({ isRepo: mock.isRepo, runGit: mock.runGit, repositoryCommonDir: mock.common, worktreeLink: mock.worktree, repositorySnapshot: mock.snapshot, stageFiles: mock.stage, unstageFiles: mock.unstage, commit: mock.commit, push: mock.push, pull: mock.pull, fetch: mock.fetch, diffFile: mock.diff, diffUntrackedFile: mock.untracked,
  filePaths: (file: { path: string; originalPath?: string }) => file.originalPath ? [file.path, file.originalPath] : [file.path], stagePaths: (file: { path: string }) => [file.path],
}));
import { SourceControlPanel } from "./SourceControlPanel";
import { CommandCenterContext, commandCenterShortcut } from "../shell/menuShortcuts";
import { clearState, markModified } from "../editor/dirtyStore";
import { requestAiReview, takeAiReviewRequest } from "./aiReviewRequests";
import type { GitFile, RepositorySnapshot } from "./client";
import { setNamedBranch } from "./publishGuard";
import { resetOpenedRepositories } from "./openedRepository";
import { resetRepositorySearch } from "./workspaceRepositories";
import { forgetAccount, getAccountStore, recordAccountCheck, resetAccountStore, setAccountLabel } from "../connections/accountAssignments";
import { summarizeRemote, type RemoteAddress } from "./commitIdentity";
import type { PushMismatch, RepositoryIdentities } from "./repositoryIdentities";
const file = (path: string, index = " ", work = "M"): GitFile => ({ path, index, work, staged: index !== " " && index !== "?" && index !== "U", unstaged: work !== " ", conflicted: index === "U" || work === "U" });
const repo = (files: GitFile[] = [file("modified.ts")], patch: Partial<RepositorySnapshot> = {}): RepositorySnapshot => ({ repoRoot: "/repo", branch: "feature", detached: false, unborn: false, upstream: "team/review", upstreamGone: false, ahead: 2, behind: 0, hasRemote: true, files, ...patch });
const AUTHOR = { status: "set", name: "Test Dev", email: "test@example.invalid", nameSource: { kind: "config", key: "user.name", scope: "global", origin: "/home/.gitconfig" }, emailSource: { kind: "config", key: "user.email", scope: "global", origin: "/home/.gitconfig" } } as const;
const FALLBACK = { status: "fallback", name: "Dev", email: "dev@host.invalid", nameSource: { kind: "fallback" }, emailSource: { kind: "fallback" } } as const;
const deferred = <T,>() => { let resolve!: (value: T) => void; let reject!: (cause: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
let host: HTMLDivElement; let root: Root; let clone = 0;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); mock.workspace = "/repo"; vi.clearAllMocks();
  mock.snapshot.mockReset().mockResolvedValue(repo());
  for (const fn of [mock.stage, mock.unstage, mock.commit, mock.push, mock.pull, mock.fetch, mock.copy]) fn.mockReset().mockResolvedValue("");
  mock.diff.mockReset().mockResolvedValue("-before\n+after"); mock.untracked.mockReset().mockResolvedValue("+new file");
  mock.provider.mockReset().mockResolvedValue({ kind: "none", supportsIssues: false });
  mock.stageHunk.mockReset().mockResolvedValue(undefined); mock.canStage.mockReset().mockReturnValue(false);
  mock.operation.mockReset().mockResolvedValue(null); mock.abort.mockReset().mockResolvedValue(undefined); mock.take.mockReset().mockResolvedValue(undefined);
  mock.draft.mockReset(); mock.aiEnabled = true;
  mock.defaults.mockReset().mockResolvedValue(new Map()); mock.common.mockReset().mockResolvedValue(`/repo/.git#${++clone}`);
  mock.worktree.mockReset().mockResolvedValue({ linked: false, commonDir: "/repo/.git" });
  mock.author.mockReset().mockResolvedValue({ author: AUTHOR, signing: { on: false } });
  mock.identity.mockReset().mockImplementation(async () => ({ author: AUTHOR, signing: { on: false }, remotes: [] }));
  mock.setAuthor.mockReset().mockResolvedValue(undefined);
  mock.repoIdentities.mockReset().mockImplementation(async (repoRoot: string) => ({ repoRoot, key: null, keyRemoteName: null, otherRemotes: false, transport: null, active: [] }));
  mock.pushAccount.mockReset().mockResolvedValue(null);
  resetAccountStore(); mock.cliInfo.mockReset().mockResolvedValue({ tool: "gh", installed: true, path: "/fixture/bin/gh", version: "2.92.0", signIn: "found" });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); });
const render = async (props: Partial<ComponentProps<typeof SourceControlPanel>> = {}) => { await act(async () => root.render(<SourceControlPanel inline {...props} />)); };
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.trim() === label || node.getAttribute("aria-label") === label)!;
const click = async (label: string) => {
  const target = button(label); expect(target).toBeDefined();
  const menu = target.closest<HTMLDetailsElement>("details.git-more");
  if (menu && !menu.open) await act(async () => menu.querySelector<HTMLElement>("summary")!.click());
  await act(async () => target.click());
};
const input = async (value: string, selector = "textarea") => {
  const node = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  await act(async () => { Object.getOwnPropertyDescriptor(selector === "textarea" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(node, value); node.dispatchEvent(new Event("input", { bubbles: true })); });
};

it("shows actual upstream and separately exposes both sides of a partially staged file", async () => {
  mock.snapshot.mockResolvedValue(repo([file("partial.ts", "M", "M")])); await render();
  const filter = host.querySelector('[aria-label="Filter changed files"]')!;
  expect([filter.getAttribute("autocorrect"), filter.getAttribute("spellcheck")]).toEqual(["off", "false"]);
  expect(host.textContent).toContain("team/review · ↑2 ↓0"); expect(host.textContent).not.toContain("origin/");
  expect(host.textContent).toContain("1 staged · 1 unstaged");
  await click("View staged diff for partial.ts"); expect(mock.diff).toHaveBeenLastCalledWith("partial.ts", true, "/repo", undefined);
  await click("View working diff for partial.ts"); expect(mock.diff).toHaveBeenLastCalledWith("partial.ts", false, "/repo", undefined);
  expect(mock.stage).not.toHaveBeenCalled();
});
it("shows loading and real errors instead of a clean working tree", async () => {
  const pending = deferred<RepositorySnapshot>(); mock.snapshot.mockReturnValueOnce(pending.promise); await render();
  expect(host.textContent).toContain("Loading repository"); expect(host.textContent).not.toContain("Working tree clean");
  await act(async () => pending.reject(new Error("Cannot read Git index")));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Cannot read Git index");
  await click("Retry"); expect(host.textContent).toContain("modified.ts");
});
it("does not probe a fallback cwd without an open project", async () => {
  mock.workspace = ""; await render(); expect(mock.snapshot).not.toHaveBeenCalled(); expect(host.textContent).toContain("Open a local folder"); expect(button("Push")).toBeUndefined();
});
it("preserves commit drafts by workspace and ignores late reads from another folder", async () => {
  await render(); await input("Repo A draft"); const pending = deferred<RepositorySnapshot>(); mock.snapshot.mockReturnValueOnce(pending.promise);
  await click("Refresh Git"); mock.workspace = "/other"; mock.snapshot.mockResolvedValue(repo([], { repoRoot: "/other", branch: "other" })); await render();
  expect(host.querySelector("textarea")?.value).toBe(""); await input("Repo B draft");
  await act(async () => pending.resolve(repo([file("stale.ts")]))); expect(host.textContent).not.toContain("stale.ts");
  mock.workspace = "/repo"; mock.snapshot.mockResolvedValue(repo()); await render(); expect(host.querySelector("textarea")?.value).toBe("Repo A draft");
});
it("stages one bounded list atomically and locks repeated clicks", async () => {
  mock.snapshot.mockResolvedValue(repo([file("one.ts"), file("two.ts")])); const pending = deferred<string>(); mock.stage.mockReturnValue(pending.promise);
  await render(); const stage = button("Stage all"); await act(async () => { stage.click(); stage.click(); });
  expect(mock.stage).toHaveBeenCalledTimes(1); expect(mock.stage).toHaveBeenCalledWith(["one.ts", "two.ts"], "/repo");
  expect(button("Stage all").disabled).toBe(true); await act(async () => pending.resolve(""));
});
it("aborts a mutation if the workspace changes during its preflight", async () => {
  await render(); const pending = deferred<RepositorySnapshot>(); mock.snapshot.mockReturnValueOnce(pending.promise);
  await click("Stage modified.ts"); mock.workspace = "/other"; mock.snapshot.mockResolvedValue(repo([], { repoRoot: "/other" })); await render();
  await act(async () => pending.resolve(repo())); expect(mock.stage).not.toHaveBeenCalled();
});
it("refuses to silently apply an action to a branch checked out after the UI loaded", async () => {
  await render(); mock.snapshot.mockResolvedValue(repo([file("modified.ts")], { branch: "different" })); await click("Stage modified.ts");
  expect(mock.stage).not.toHaveBeenCalled(); expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("branch changed") }));
});
it("applies button guards to the keyboard commit shortcut too", async () => {
  await render(); await input("A message"); const area = host.querySelector("textarea")!;
  await act(async () => area.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })));
  expect(mock.commit).not.toHaveBeenCalled();
  mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")])); await click("Refresh Git");
  await act(async () => area.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, isComposing: true, bubbles: true })));
  expect(mock.commit).not.toHaveBeenCalled();
  await act(async () => area.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })));
  expect(mock.commit).toHaveBeenCalledWith("A message", "/repo"); expect(host.querySelector("textarea")?.value).toBe("");
});
it("does not erase a new message typed while a commit is running", async () => {
  mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")])); const pending = deferred<string>(); mock.commit.mockReturnValueOnce(pending.promise);
  await render(); await input("First message"); await click("Commit staged"); await input("Next message");
  await act(async () => pending.resolve("")); expect(host.querySelector("textarea")?.value).toBe("Next message");
});
it("checks the staged list again immediately before committing", async () => {
  mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")])); await render(); await input("Message");
  mock.snapshot.mockResolvedValue(repo([file("unexpected.ts", "A", " ")])); await click("Commit staged");
  expect(mock.commit).not.toHaveBeenCalled(); expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("staged file list changed") }));
});
it("isolates conflicts from bulk staging and requires explicit resolution review", async () => {
  mock.snapshot.mockResolvedValue(repo([file("conflict.ts", "U", "U"), file("safe.ts")])); await render(); await input("Blocked commit");
  expect(button("Commit staged").disabled).toBe(true); await click("Stage all"); expect(mock.stage).toHaveBeenCalledWith(["safe.ts"], "/repo");
  mock.stage.mockClear(); await click("Resolve conflict.ts"); expect(mock.stage).not.toHaveBeenCalled();
  await act(async () => { await vi.waitFor(() => expect(host.textContent).toContain("remove the conflict markers")); });
  await click("Cancel"); expect(mock.stage).not.toHaveBeenCalled();
  await click("Resolve conflict.ts"); expect(button("Mark resolved").disabled).toBe(true);
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await click("Mark resolved"); expect(mock.stage).toHaveBeenCalledWith(["conflict.ts"], "/repo");
});
it("names the stopped operation and aborts it only once confirmed, after rechecking the repository", async () => {
  // A fresh snapshot per refresh, as repositorySnapshot returns.
  mock.snapshot.mockImplementation(async () => repo([file("conflict.ts", "U", "U")]));
  await render();
  expect(mock.operation).toHaveBeenCalledWith("/repo");
  expect(host.textContent).not.toContain("stopped on these conflicts");
  mock.operation.mockResolvedValue("merge");
  await click("Refresh local status");
  await act(async () => { await vi.waitFor(() => expect(host.textContent).toContain("A merge stopped on these conflicts.")); });
  await click("Abort merge…"); expect(mock.abort).not.toHaveBeenCalled();
  // Unsaved editor text inside the repository stops it, as a pull would be.
  markModified("/repo/notes.md", 2);
  await click("Abort merge"); expect(mock.abort).not.toHaveBeenCalled();
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Aborting the merge failed", message: "Save or close unsaved editor files before changing the working tree." }));
  clearState("/repo/notes.md");
  await click("Abort merge…");
  const snapshots = mock.snapshot.mock.calls.length;
  await click("Abort merge");
  expect(mock.abort).toHaveBeenCalledWith("/repo", "merge");
  expect(mock.snapshot.mock.calls.length).toBeGreaterThan(snapshots);
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Aborting the merge completed" }));
  // No conflicts: nothing is read and nothing is offered.
  mock.operation.mockClear(); mock.snapshot.mockImplementation(async () => repo());
  await click("Refresh local status");
  expect(mock.operation).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("stopped on these conflicts");
});

it("uses one side of a conflict and keeps the review open for marking it resolved", async () => {
  mock.snapshot.mockResolvedValue(repo([file("conflict.ts", "U", "U")]));
  await render(); await click("Resolve conflict.ts");
  await act(async () => { await vi.waitFor(() => expect(button("Use ours for this file")).toBeDefined()); });
  await click("Use ours for this file");
  expect(mock.take).toHaveBeenCalledWith("conflict.ts", "ours", "2".repeat(40), "/repo");
  expect(host.textContent).toContain("The working file now has Side 2 · ours. Check it, then mark it resolved.");
  expect(mock.stage).not.toHaveBeenCalled();
  await act(async () => host.querySelector<HTMLInputElement>(".git-resolution-check input")!.click());
  await click("Mark resolved"); expect(mock.stage).toHaveBeenCalledWith(["conflict.ts"], "/repo");
  // A failed attempt says so and claims nothing.
  mock.take.mockRejectedValueOnce(new Error("This side of the conflict changed since it was shown."));
  await click("Resolve conflict.ts");
  await act(async () => { await vi.waitFor(() => expect(button("Use ours for this file")).toBeDefined()); });
  await click("Use ours for this file");
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Using ours failed", message: "This side of the conflict changed since it was shown." }));
  expect(host.textContent).not.toContain("The working file now has");
});

it("refuses to bulk-stage a file that became conflicted after it was displayed", async () => {
  await render();
  mock.snapshot.mockResolvedValue(repo([file("modified.ts", "U", "U")]));
  await click("Stage all");
  expect(mock.stage).not.toHaveBeenCalled();
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("now has conflicts") }));
  expect(host.textContent).toContain("Resolve conflicts before committing");
});
it("provides explicit untracked previews and ignores stale diff results", async () => {
  mock.snapshot.mockResolvedValue(repo([file("new.txt", "?", "?"), file("modified.ts")])); await render();
  const old = deferred<string>(); mock.diff.mockReturnValueOnce(old.promise); await click("View working diff for modified.ts");
  await click("View working diff for new.txt"); expect(mock.untracked).toHaveBeenCalledWith("new.txt", "/repo");
  await act(async () => old.resolve("stale diff")); expect(host.querySelector("pre")?.textContent).toBe("+new file");
  await click("Copy path"); expect(mock.copy).toHaveBeenCalledWith("new.txt");
});
it("gates push/pull on actual upstream and a clean working tree, not a fabricated origin", async () => {
  await render(); expect(button("Push ↑2").disabled).toBe(false); expect(button("Pull").disabled).toBe(true);
  mock.snapshot.mockResolvedValue(repo([], { upstream: null, ahead: 0 })); await click("Refresh Git");
  expect(host.querySelector(".git-upstream")?.textContent).toBe("No upstream"); expect(button("Push")).toBeUndefined(); expect(button("Publish branch").disabled).toBe(false); expect(button("Pull").disabled).toBe(true);
});
it("stops polling hidden panels and refreshes when made active", async () => {
  vi.useFakeTimers(); await render({ active: false }); expect(mock.snapshot).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTime(15_000)); expect(mock.snapshot).not.toHaveBeenCalled();
  await render({ active: true }); expect(mock.snapshot).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTime(10_000)); expect(mock.snapshot).toHaveBeenCalledTimes(2);
  await render({ active: false }); await act(async () => vi.advanceTimersByTime(15_000)); expect(mock.snapshot).toHaveBeenCalledTimes(2);
});
it("opens a read-only history view when no parent navigation callback exists", async () => {
  await render(); await input("Keep draft"); await click("Commit history"); expect(host.textContent).toContain("Local history view");
  expect(mock.stage).not.toHaveBeenCalled(); expect(mock.commit).not.toHaveBeenCalled(); await click("Back"); expect(host.querySelector("textarea")?.value).toBe("Keep draft");
});
it("filters the displayed files without changing the bulk action's explicit all-files meaning", async () => {
  mock.snapshot.mockResolvedValue(repo([file("one.ts"), file("two.ts")])); await render(); await input("one", 'input[type="search"]');
  expect(host.textContent).toContain("one.ts"); expect(host.textContent).not.toContain("two.ts");
});
it("summarises the repository and keeps its folder and remote in details that start closed", async () => {
  mock.snapshot.mockResolvedValue(repo([file("src/git/panel.ts"), file("README.md", "M", " ")], { upstream: "origin/main", upstreamRemote: "origin", upstreamRef: "refs/heads/main" }));
  await render();
  const summary = host.querySelector('section[aria-label="Repository"]')!;
  expect(summary.querySelector(".git-repo-name")?.textContent).toBe("repo"); expect(summary.querySelector(".git-repo-name")?.getAttribute("title")).toBe("/repo");
  expect(summary.querySelector(".git-worktree-state")?.textContent).toBe("2 changes");
  const details = summary.querySelector<HTMLDetailsElement>("details.git-repo-details")!;
  expect(details.open).toBe(false); expect(details.querySelector(".git-repo-path")?.textContent).toBe("Local · /repo");
  expect(details.textContent).toContain("origin/main · ↑2 ↓0 as of the last fetch"); expect(details.textContent).toContain("Remote origin · refs/heads/main");
  // The commit author heads the composer, apart from the repository.
  expect(host.querySelector(".git-identity-toggle")?.closest('section[aria-label="Commit"]')).not.toBeNull();
  expect(mock.stage).not.toHaveBeenCalled(); expect(mock.commit).not.toHaveBeenCalled(); expect(mock.push).not.toHaveBeenCalled();
});
it("groups the changed files by folder on request, keeps that choice, and stages exactly what it did before", async () => {
  localStorage.removeItem("glyph.git.changesView.v1");
  mock.snapshot.mockResolvedValue(repo([file("src/git/a.ts"), file("src/b.ts"), file("README.md"), file("src/git/c.ts", "M", " ")]));
  await render();
  const changes = () => host.querySelector('section[aria-label="Changes"]')!;
  const folders = () => [...changes().querySelectorAll('[role="group"]')].map((node) => node.getAttribute("aria-label"));
  // A list by default, each name with its folder beside it, in Git's order.
  expect(button("As a list").getAttribute("aria-pressed")).toBe("true"); expect(folders()).toEqual([]);
  expect([...changes().querySelectorAll(".git-file-name")].map((node) => node.getAttribute("aria-label"))).toEqual(["View working diff for src/git/a.ts", "View working diff for src/b.ts", "View working diff for README.md"]);
  expect(changes().querySelector(".git-file-folder")?.textContent).toBe("src/git");
  await click("By folder");
  expect(button("By folder").getAttribute("aria-pressed")).toBe("true"); expect(localStorage.getItem("glyph.git.changesView.v1")).toBe("folders");
  // The top folder's files first, then each folder; rows keep their names and actions.
  expect(folders()).toEqual(["src", "src/git"]);
  expect([...changes().querySelectorAll(".git-file-name")].map((node) => node.getAttribute("aria-label"))).toEqual(["View working diff for README.md", "View working diff for src/b.ts", "View working diff for src/git/a.ts"]);
  expect(changes().querySelector(".git-file-folder")).toBeNull();
  await click("Stage src/git/a.ts"); expect(mock.stage).toHaveBeenLastCalledWith(["src/git/a.ts"], "/repo");
  // The filter still applies, and Stage all still means every file in the group.
  await input("git/", 'input[type="search"]'); expect(folders()).toEqual(["src/git"]);
  await click("Stage all"); expect(mock.stage).toHaveBeenLastCalledWith(["src/git/a.ts", "src/b.ts", "README.md"], "/repo");
  // Kept on this device for the next repository or restart.
  await act(async () => { root.unmount(); root = createRoot(host); }); await render();
  expect(button("By folder").getAttribute("aria-pressed")).toBe("true");
  await click("As a list"); expect(folders()).toEqual([]); expect(localStorage.getItem("glyph.git.changesView.v1")).toBe("list");
  localStorage.removeItem("glyph.git.changesView.v1");
});
it("shows the commit shortcut on Commit, announces it on the message box, and keeps Draft with AI in the message's footer", async () => {
  mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")])); await render();
  const key = button("Commit staged").querySelector("kbd")!;
  expect(["⌘↵", "Ctrl+Enter"]).toContain(key.textContent); expect(key.getAttribute("aria-hidden")).toBe("true");
  expect(host.querySelector("textarea")?.getAttribute("aria-keyshortcuts")).toBe(key.textContent === "⌘↵" ? "Meta+Enter" : "Control+Enter");
  expect(button("Draft with AI").closest(".git-message")).not.toBeNull();
  expect(host.querySelector(".git-message .git-commit-meta")?.textContent).toBe("1 staged · 0 unstaged");
});
it("opens branch, publishing, stash, checkpoint and worktree workflows without performing writes", async () => {
  await render(); await input("Keep my draft");
  await click("Branches: feature"); expect(host.textContent).toContain("Repository workflow: branches"); await click("Back to Git");
  await click("Publish / tracking…"); expect(host.textContent).toContain("Repository workflow: publish"); await click("Back to Git");
  await click("Stashes…"); expect(host.textContent).toContain("Repository workflow: stash"); await click("Back to Git");
  await click("Checkpoints…"); expect(host.textContent).toContain("Repository workflow: checkpoints"); await click("Back to Git");
  await click("Worktrees…"); expect(host.textContent).toContain("Repository workflow: worktrees"); await click("Back to Git");
  expect(host.querySelector("textarea")?.value).toBe("Keep my draft"); expect(mock.push).not.toHaveBeenCalled(); expect(mock.stage).not.toHaveBeenCalled();
});
it("provides incoming/outgoing review and shows issues only for a supported provider", async () => {
  mock.snapshot.mockResolvedValue(repo([], { ahead: 2, behind: 3 })); await render();
  expect(button("GitHub issues")).toBeUndefined(); await click("Review 2 outgoing"); expect(host.textContent).toContain("Review workflow: outgoing"); await click("Back to Git");
  await click("Review 3 incoming"); expect(host.textContent).toContain("Review workflow: incoming"); await click("Back to Git");
  expect(button("Push ↑2").disabled).toBe(true); expect(button("Pull ↓3").disabled).toBe(false);
  mock.provider.mockResolvedValue({ kind: "github", supportsIssues: true }); mock.snapshot.mockResolvedValue(repo([], { branch: "next" })); await click("Refresh Git");
  expect(button("GitHub issues")).toBeDefined();
});

it("opens the pull request workspace for a GitHub repository, and this branch's pull request in it", async () => {
  const open = vi.fn();
  // Without a workspace to open (the dialog), and for another provider, there is no entry.
  await render();
  expect(button("Pull requests…")).toBeUndefined();
  mock.provider.mockResolvedValue({ kind: "gitlab", supportsIssues: false }); await render({ onOpenPullRequests: open }); await click("Refresh Git");
  expect(button("Pull requests…")).toBeUndefined();
  expect(button("Pull / merge request…")).toBeDefined();
  // The provider is read again for another branch.
  mock.provider.mockResolvedValue({ kind: "github", supportsIssues: true }); mock.snapshot.mockResolvedValue(repo([], { branch: "next" })); await click("Refresh Git");
  expect(open).not.toHaveBeenCalled();
  await click("Pull requests…");
  expect(open).toHaveBeenCalledWith();
  await click("This branch’s pull request…");
  expect(host.textContent).toContain("Review workflow: provider");
  await click("Open in Glyph");
  expect(open).toHaveBeenLastCalledWith({ number: 42, root: "/repo" });
});
it("reads the provider again when Glyph learns or forgets the hosts of its accounts, and not for a label", async () => {
  const open = vi.fn();
  mock.provider.mockResolvedValue({ kind: "unsupported", supportsIssues: false });
  await render({ onOpenPullRequests: open });
  expect(button("Pull requests…")).toBeUndefined();
  const reads = mock.provider.mock.calls.length;
  // A check in Settings finds an account on this Enterprise Server host: it is GitHub now.
  mock.provider.mockResolvedValue({ kind: "github", supportsIssues: true });
  await act(async () => recordAccountCheck([{ host: "ghe.example.test", login: "fixture-ops", active: true, state: "ok", storage: "keyring" }], 1));
  expect(mock.provider).toHaveBeenCalledTimes(reads + 1);
  expect(button("Pull requests…")).toBeDefined();
  // A label changes no host, so nothing is read again.
  await act(async () => setAccountLabel({ host: "ghe.example.test", login: "fixture-ops" }, "Ops"));
  expect(mock.provider).toHaveBeenCalledTimes(reads + 1);
  // Removed from Glyph: the host is no longer known as GitHub.
  mock.provider.mockResolvedValue({ kind: "unsupported", supportsIssues: false });
  await act(async () => forgetAccount({ host: "ghe.example.test", login: "fixture-ops" }));
  expect(mock.provider).toHaveBeenCalledTimes(reads + 2);
  expect(button("Pull requests…")).toBeUndefined();
});
it("opens the reviewed local file and stages only the chosen hunk through preflight", async () => {
  const onOpenFile = vi.fn(); mock.canStage.mockReturnValue(true); await render({ onOpenFile });
  await click("View working diff for modified.ts"); await click("Open file"); expect(onOpenFile).toHaveBeenCalledWith("/repo/modified.ts", "modified.ts");
  await click("Stage change"); expect(mock.stageHunk).toHaveBeenCalledWith(expect.objectContaining({ path: "modified.ts" }), "-before\n+after", 0, "/repo");
  expect(mock.stage).not.toHaveBeenCalled();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

it("offers an AI review and a drafted message only while AI features are on", async () => {
  mock.aiEnabled = false; mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")])); await render();
  expect(button("Review changes with AI…")).toBeUndefined(); expect(button("Draft with AI")).toBeUndefined();
  mock.aiEnabled = true; await render();
  expect(button("Draft with AI")).toBeDefined();
  /* Not beside the ⌘↩ hint, which would read as the draft's shortcut; ⌘↩ commits. */
  expect(button("Draft with AI").closest(".git-commit-meta")).toBeNull();
  await click("Review changes with AI…"); expect(host.textContent).toContain("Repository workflow: ai-review");
  await click("Back to Git"); expect(host.textContent).toContain("staged.ts");
  expect(mock.draft).not.toHaveBeenCalled();
});

it("drafts a subject into an empty message box and offers it beside one already written", async () => {
  mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")])); mock.draft.mockResolvedValue("Treat empty cache entries as present"); await render();
  await click("Draft with AI"); await settle();
  expect(mock.draft).toHaveBeenCalledWith(expect.objectContaining({ repoRoot: "/repo", branch: "feature" }), expect.any(AbortSignal));
  expect(host.querySelector("textarea")!.value).toBe("Treat empty cache entries as present");
  expect(host.querySelector(".git-draft-note")?.textContent).toBe("Drafted by AI from the staged changes. Read and edit it before committing.");
  expect(mock.commit).not.toHaveBeenCalled();
  await input("My own words"); mock.draft.mockResolvedValue("A second draft");
  await click("Draft with AI"); await settle();
  expect(host.querySelector("textarea")!.value).toBe("My own words");
  expect(host.querySelector('[aria-label="AI draft"]')?.textContent).toContain("AI draft: A second draft");
  await click("Replace message");
  expect(host.querySelector("textarea")!.value).toBe("A second draft");
  expect(host.querySelector('[aria-label="AI draft"]')).toBeNull();
  expect(mock.commit).not.toHaveBeenCalled();
});

it("needs staged changes to draft, and says why a draft was refused", async () => {
  await render();
  expect(button("Draft with AI").disabled).toBe(true);
  mock.snapshot.mockImplementation(async () => repo([file("settings.ts", "M", " ")])); await click("Refresh Git"); await settle();
  mock.draft.mockRejectedValue(new Error("settings.ts may contain a secret, so Glyph sent nothing."));
  await click("Draft with AI"); await settle();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("settings.ts may contain a secret, so Glyph sent nothing.");
  expect(host.querySelector("textarea")!.value).toBe("");
});

it("opens an AI review asked for in the editor or a pull request, and drops one asked for while AI is off", async () => {
  // Asked for before Source Control was showing.
  requestAiReview({ kind: "commit", commit: "a".repeat(40) });
  await render(); await settle();
  expect(host.textContent).toContain("Repository workflow: ai-review of a commit");
  await click("Back to Git");
  await act(async () => requestAiReview({ kind: "selection", file: "/repo/modified.ts", startLine: 1, text: "after();" }));
  expect(host.textContent).toContain("Repository workflow: ai-review of a selection");
  await click("Back to Git");
  await click("Pull / merge request…");
  await click("Review with AI…");
  expect(host.textContent).toContain("Repository workflow: ai-review of a branch");
  await click("Back to Git");
  // The menu's own entry carries no request.
  await click("Review changes with AI…");
  expect(host.textContent).toMatch(/Repository workflow: ai-review(?! of)/);
  await click("Back to Git");

  mock.aiEnabled = false; await render();
  await act(async () => requestAiReview({ kind: "commit", commit: "b".repeat(40) }));
  expect(host.textContent).not.toContain("Repository workflow: ai-review");
  await click("Pull / merge request…");
  expect(button("Review with AI…")).toBeUndefined();
  await click("Back to Git");
  mock.aiEnabled = true; await render(); await settle();
  expect(host.textContent).not.toContain("Repository workflow: ai-review");
  expect(takeAiReviewRequest()).toBeNull();
});
const tracked = (patch: Partial<RepositorySnapshot> = {}) => repo([], { upstream: "origin/main", upstreamRemote: "origin", upstreamRef: "refs/heads/main", ...patch });
const ask = () => host.querySelector<HTMLElement>(".git-push-ask");
it("asks before pushing to the upstream's recorded default branch, and Cancel pushes nothing", async () => {
  mock.snapshot.mockResolvedValue(tracked()); mock.defaults.mockResolvedValue(new Map([["origin", "main"]])); await render();
  expect(host.querySelector(".git-upstream")?.textContent).toBe("origin/main · ↑2 ↓0 · asks before push");
  expect(button("Push ↑2…").title).toContain("main is origin's default branch, as this clone recorded it (refs/remotes/origin/HEAD). Glyph asks first.");
  await click("Push ↑2…");
  expect(mock.push).not.toHaveBeenCalled(); expect(ask()?.getAttribute("role")).toBe("group"); expect(document.activeElement).toBe(ask());
  const label = document.getElementById(ask()!.getAttribute("aria-labelledby")!)!;
  expect(label.textContent).toBe("Push 2 commits to origin/main? main is origin's default branch, as this clone recorded it (refs/remotes/origin/HEAD).");
  expect(button("Push ↑2…").disabled).toBe(true);
  await click("Cancel");
  expect(ask()).toBeNull(); expect(mock.push).not.toHaveBeenCalled(); expect(document.activeElement).toBe(button("Push ↑2…"));
});
it("pushes to an important branch once the person confirms it", async () => {
  mock.snapshot.mockResolvedValue(tracked()); mock.defaults.mockResolvedValue(new Map([["origin", "main"]])); await render();
  await click("Push ↑2…"); await click("Push to origin/main");
  expect(mock.push).toHaveBeenCalledTimes(1); expect(mock.push).toHaveBeenCalledWith("/repo"); expect(ask()).toBeNull();
});
it("closes the question with Escape before anything else sees the key", async () => {
  mock.snapshot.mockResolvedValue(tracked()); mock.defaults.mockResolvedValue(new Map([["origin", "main"]])); await render();
  // React listens on its root (host), so the outside listener sits above it.
  const outer = vi.fn(); document.body.addEventListener("keydown", outer);
  await click("Push ↑2…");
  await act(async () => ask()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
  document.body.removeEventListener("keydown", outer);
  expect(ask()).toBeNull(); expect(outer).not.toHaveBeenCalled(); expect(mock.push).not.toHaveBeenCalled(); expect(document.activeElement).toBe(button("Push ↑2…"));
});
it("pushes straight away when the upstream is neither the recorded default nor named", async () => {
  mock.snapshot.mockResolvedValue(tracked({ upstream: "origin/feature", upstreamRef: "refs/heads/feature" })); mock.defaults.mockResolvedValue(new Map([["origin", "main"]])); await render();
  expect(host.querySelector(".git-upstream")?.textContent).not.toContain("asks before push");
  await click("Push ↑2"); expect(mock.push).toHaveBeenCalledWith("/repo"); expect(ask()).toBeNull();
});
it("does not push when the record cannot be read at the moment Push is pressed", async () => {
  mock.snapshot.mockResolvedValue(tracked()); await render();
  mock.defaults.mockRejectedValueOnce(new Error("cannot lock ref")); await click("Push ↑2");
  expect(mock.push).not.toHaveBeenCalled(); expect(ask()).toBeNull();
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pushing failed", message: "Glyph could not check origin/main before pushing: cannot lock ref", variant: "error" }));
});
it("asks about a branch named for this repository, and reads the record again when Push is pressed", async () => {
  mock.snapshot.mockResolvedValue(tracked()); await render();
  expect(host.querySelector(".git-upstream")?.textContent).not.toContain("asks before push");
  await act(async () => setNamedBranch(`/repo/.git#${clone}`, "main", true));
  expect(host.querySelector(".git-upstream")?.textContent).toContain("asks before push");
  await act(async () => setNamedBranch(`/repo/.git#${clone}`, "main", false));
  // Recorded after the panel read it: pressing Push still asks.
  mock.defaults.mockResolvedValue(new Map([["origin", "main"]])); await click("Push ↑2");
  expect(mock.push).not.toHaveBeenCalled(); expect(ask()?.textContent).toContain("main is origin's default branch");
});
it("pushes only to the upstream it checked", async () => {
  mock.snapshot.mockResolvedValue(tracked()); await render();
  mock.snapshot.mockResolvedValue(tracked({ upstreamRef: "refs/heads/elsewhere" })); await click("Push ↑2");
  expect(mock.push).not.toHaveBeenCalled();
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pushing failed", message: "Upstream changed. Review the refreshed status and try again." }));
});
it("lets push() explain an upstream that is not a remote branch", async () => {
  mock.push.mockRejectedValueOnce(new Error("A valid upstream branch is required.")); await render();
  await click("Push ↑2"); expect(mock.defaults).not.toHaveBeenCalled(); expect(mock.push).toHaveBeenCalledTimes(1);
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pushing failed", message: "A valid upstream branch is required." }));
});
it("spells out characters in the branch name that could disguise where the push goes", async () => {
  const branch = "ma\u202eniarts"; mock.snapshot.mockResolvedValue(tracked({ upstream: `origin/${branch}`, upstreamRef: `refs/heads/${branch}` }));
  mock.defaults.mockResolvedValue(new Map([["origin", branch]])); await render();
  await click("Push ↑2…");
  expect(ask()?.textContent).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/); expect(ask()?.textContent).toContain("origin/ma\\u202eniarts?");
  expect(button("Push to origin/ma\\u202eniarts")).toBeDefined();
});
it("names the branch, a detached HEAD and a branch without commits as the status bar does", async () => {
  mock.snapshot.mockResolvedValue(repo([], { branch: "1a2b3c4d", detached: true, upstream: null, ahead: 0 })); await render();
  expect(button("Branches: Detached at 1a2b3c4d")).toBeDefined(); expect(host.querySelector(".git-upstream")?.textContent).toBe("No upstream");
  mock.snapshot.mockResolvedValue(repo([], { branch: "main", unborn: true, upstream: null, ahead: 0, hasRemote: false })); await click("Refresh Git");
  expect(button("Branches: main")).toBeDefined(); expect(host.querySelector(".git-branch")?.textContent).toContain("no commits yet");
  expect(host.querySelector(".git-upstream")?.textContent).toBe("Local only · no remote");
  mock.snapshot.mockResolvedValue(repo([], { upstreamGone: true, ahead: 0 })); await click("Refresh Git");
  expect(host.querySelector(".git-upstream")?.textContent).toBe("team/review · unavailable");
});
it("marks a linked worktree beside the branch, read when the repository changes and not on each refresh", async () => {
  // Each refresh brings a new snapshot, as Git does.
  mock.worktree.mockResolvedValue({ linked: true, commonDir: "/main-checkout/.git" }); mock.snapshot.mockImplementation(async () => repo()); await render();
  const marker = [...host.querySelectorAll(".git-branch-marks > span")].find((node) => node.textContent === "Linked worktree");
  expect(marker?.getAttribute("title")).toBe("Shares its history with /main-checkout");
  await click("Refresh Git"); await click("Refresh Git"); expect(mock.snapshot.mock.calls.length).toBeGreaterThanOrEqual(3);
  expect(mock.worktree).toHaveBeenCalledTimes(1); expect(mock.worktree).toHaveBeenCalledWith("/repo");
  // The folder's repository changes (a `git init` in it): no mark carried over while its own read is pending.
  mock.worktree.mockReturnValue(new Promise(() => {}));
  mock.snapshot.mockImplementation(async () => repo([], { repoRoot: "/repo/nested" })); await click("Refresh Git");
  expect(mock.worktree).toHaveBeenLastCalledWith("/repo/nested"); expect(host.textContent).toContain("Local · /repo/nested"); expect(host.textContent).not.toContain("Linked worktree");
});
it("keeps a linked worktree without commits as one group of marks at the end of the branch line", async () => {
  // `git worktree add --orphan`: both marks at once. Each mark with its own
  // auto margin would split the free space and leave the first mid-line.
  mock.worktree.mockResolvedValue({ linked: true, commonDir: "/main-checkout/.git" });
  mock.snapshot.mockImplementation(async () => repo([], { branch: "fresh", unborn: true, upstream: null, ahead: 0 })); await render();
  const line = host.querySelector(".git-branch")!;
  expect([...line.children].filter((node) => node.tagName === "SPAN").map((node) => node.className)).toEqual(["git-branch-marks"]);
  const marks = [...line.querySelectorAll(".git-branch-marks > span")];
  expect(marks.map((node) => node.textContent)).toEqual(["no commits yet", "·", "Linked worktree"]);
  expect(marks[1].getAttribute("aria-hidden")).toBe("true"); expect(marks[0].getAttribute("aria-hidden")).toBeNull();
  // One mark alone has no separator.
  mock.snapshot.mockImplementation(async () => repo([], { branch: "fresh", unborn: false, upstream: null, ahead: 0 })); await click("Refresh Git");
  expect([...host.querySelectorAll(".git-branch-marks > span")].map((node) => node.textContent)).toEqual(["Linked worktree"]);
});
it("says who commits are recorded as, read with the repository, after a commit and on opening, never on each refresh", async () => {
  mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")])); await render();
  const toggle = () => host.querySelector<HTMLButtonElement>(".git-identity-toggle")!;
  // The line names the author; the address is in its title and the details.
  expect(toggle().querySelector(".git-identity-text")?.textContent).toBe("Commits as Test Dev"); expect(toggle().getAttribute("aria-expanded")).toBe("false");
  expect(toggle().title).toContain("Commits as Test Dev <test@example.invalid>.");
  expect(mock.identity).toHaveBeenCalledTimes(1); expect(mock.identity).toHaveBeenCalledWith("/repo");
  await click("Refresh Git"); await click("Refresh Git"); expect(mock.identity).toHaveBeenCalledTimes(1);
  // The commit itself reads the author first, then the line reads again.
  await input("A message"); await click("Commit staged");
  expect(mock.author).toHaveBeenCalledWith("/repo"); expect(mock.author.mock.invocationCallOrder[0]).toBeLessThan(mock.commit.mock.invocationCallOrder[0]);
  expect(mock.identity).toHaveBeenCalledTimes(2);
  await act(async () => toggle().click()); expect(mock.identity).toHaveBeenCalledTimes(3);
  const details = host.querySelector('[role="region"][aria-label="Commit identity"]')!;
  expect(toggle().getAttribute("aria-controls")).toBe(details.id);
  expect(details.textContent).toContain("From global config (/home/.gitconfig)"); expect(details.textContent).toContain("Not signed");
  expect(details.textContent).toContain("Test Dev <test@example.invalid>");
});
it("asks before committing with an email Git would take from outside its config, and commits only that one", async () => {
  mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")])); mock.author.mockResolvedValue({ author: FALLBACK, signing: { on: false } });
  await render(); await input("A message"); await click("Commit staged");
  const ask = () => host.querySelector<HTMLElement>('[role="group"][aria-labelledby]');
  expect(mock.commit).not.toHaveBeenCalled(); expect(mock.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Committed" }));
  expect(ask()?.textContent).toContain("Commit as Dev <dev@host.invalid>?"); expect(document.activeElement).toBe(ask());
  expect(button("Commit staged").disabled).toBe(true);
  // Escape stays in the question; Cancel returns to Commit.
  const outside = vi.fn(); document.body.addEventListener("keydown", outside);
  await act(async () => ask()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  document.body.removeEventListener("keydown", outside); expect(outside).not.toHaveBeenCalled();
  expect(ask()).toBeNull(); expect(document.activeElement).toBe(button("Commit staged"));
  await click("Commit staged"); await click("Cancel"); expect(ask()).toBeNull(); expect(mock.commit).not.toHaveBeenCalled();
  // Agreed to one address; a different one by then is asked about again.
  await click("Commit staged");
  mock.author.mockResolvedValue({ author: { ...FALLBACK, email: "other@host.invalid" }, signing: { on: false } });
  await click("Commit anyway"); expect(mock.commit).not.toHaveBeenCalled(); expect(ask()?.textContent).toContain("other@host.invalid");
  await click("Commit anyway"); expect(mock.commit).toHaveBeenCalledTimes(1); expect(mock.commit).toHaveBeenCalledWith("A message", "/repo");
  expect(host.querySelector("textarea")?.value).toBe("");
});
it("opens the author form from the question, and refuses to commit without an author", async () => {
  mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")])); mock.author.mockResolvedValue({ author: FALLBACK, signing: { on: false } });
  await render(); await input("A message"); await click("Commit staged"); await click("Set an author…");
  const form = host.querySelector('form[aria-label="Author for this repository"]')!;
  expect(form).not.toBeNull(); expect(document.activeElement).toBe(form.querySelector("input"));
  // The name may be kept; a fallback address is never offered back.
  mock.identity.mockImplementation(async () => ({ author: FALLBACK, signing: { on: false }, remotes: [] }));
  mock.author.mockResolvedValue({ author: { status: "missing" }, signing: { on: false } });
  await click("Commit staged");
  expect(mock.commit).not.toHaveBeenCalled();
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Committing failed", message: expect.stringContaining("No commit author is set") }));
});
it("opens the identity details when the Command Center asks, before or after Source Control mounts, and never again by itself", async () => {
  const { requestCommitIdentity } = await import("./identityRequests");
  mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")]));
  const details = () => host.querySelector('[role="region"][aria-label="Commit identity"]');
  const toggle = () => host.querySelector<HTMLButtonElement>(".git-identity-toggle");
  // Asked for before Source Control is on screen: taken when it mounts.
  requestCommitIdentity(); await render();
  expect(details()).not.toBeNull();
  await act(async () => toggle()!.click()); expect(details()).toBeNull();
  // Asked for while it is showing.
  await act(async () => requestCommitIdentity()); expect(details()).not.toBeNull();
  await act(async () => toggle()!.click());
  // A folder Git cannot read, then the repository again: the line comes back closed.
  mock.snapshot.mockRejectedValue(new Error("fatal: not a git repository")); await click("Refresh Git");
  expect(toggle()).toBeNull();
  mock.snapshot.mockResolvedValue(repo([file("staged.ts", "M", " ")])); await click("Refresh Git");
  expect(toggle()).not.toBeNull(); expect(details()).toBeNull();
});

/* The GitHub account for this repository (PHASE10B §12). Fixture accounts
   only; the identities are given, and nothing contacts GitHub. */
const KEY = { repository: "/repo/.git", root: "/repo", remote: { host: "github.com", owner: "team", name: "app" } };
const WORK = { host: "github.com", login: "fixture-work" };
const ghTransport = (address: RemoteAddress = summarizeRemote("https://github.com/team/app.git")) => ({ remote: "origin", address, github: KEY.remote, more: 0, helpers: [{ kind: "gh" as const }], username: null, sshCommand: false });
const githubRepo = (patch: Partial<RepositoryIdentities> = {}): RepositoryIdentities => ({ repoRoot: "/repo", key: KEY, keyRemoteName: "origin", otherRemotes: false, transport: ghTransport(), active: [{ host: "github.com", login: "fixture-personal", envToken: null }], ...patch });
const otherAccount = (uses: string | null = "fixture-personal"): PushMismatch => ({ assigned: WORK, source: { host: "github.com", account: WORK, source: "repository" }, uses, reason: uses ? "other-account" : "unknown-active" });
const knowAccounts = () => recordAccountCheck([{ ...WORK, active: false, state: "ok", storage: "keyring" }, { host: "github.com", login: "fixture-personal", active: true, state: "ok", storage: "keyring" }], 1);
const accountLine = () => host.querySelector<HTMLButtonElement>(".git-account .git-identity-toggle");
const accountRegion = () => host.querySelector('[role="region"][aria-label="GitHub account for this repository"]');
const choice = (name: string) => [...host.querySelectorAll<HTMLButtonElement>(".git-account-choice")].find((node) => node.firstElementChild?.textContent === name)!;
it("shows which GitHub account a GitHub repository uses, and nothing for one without a GitHub remote", async () => {
  await render();
  expect(accountLine()).toBeNull();
  knowAccounts(); mock.repoIdentities.mockResolvedValue(githubRepo());
  await act(async () => { root.unmount(); root = createRoot(host); }); await render();
  expect(accountLine()?.textContent).toBe("GitHub as fixture-personal · gh’s active account, not assigned⌄");
  expect(mock.repoIdentities).toHaveBeenLastCalledWith("/repo", null);
  // gh's active account unknown: said so, never guessed.
  mock.repoIdentities.mockResolvedValue(githubRepo({ active: [{ host: "github.com", login: null, envToken: null }] }));
  await act(async () => { root.unmount(); root = createRoot(host); }); await render();
  expect(accountLine()?.textContent).toBe("GitHub as gh’s active account · not assigned⌄");
});
it("reads the repository again when accounts on a new host arrive, so the line appears without reopening", async () => {
  await render();
  expect(accountLine()).toBeNull();
  const reads = mock.repoIdentities.mock.calls.length;
  mock.repoIdentities.mockResolvedValue(githubRepo());
  await act(async () => { knowAccounts(); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(mock.repoIdentities.mock.calls.length).toBe(reads + 1);
  expect(accountLine()?.textContent).toBe("GitHub as fixture-personal · gh’s active account, not assigned⌄");
  // Another check on the same hosts reads nothing again.
  await act(async () => { knowAccounts(); });
  expect(mock.repoIdentities.mock.calls.length).toBe(reads + 1);
});
it("assigns an account to this repository only, from its header, and changes nothing else", async () => {
  knowAccounts(); setAccountLabel(WORK, "Work"); mock.repoIdentities.mockResolvedValue(githubRepo());
  await render();
  await act(async () => accountLine()!.click());
  expect(accountRegion()).not.toBeNull();
  expect(choice("No assignment").getAttribute("aria-pressed")).toBe("true");
  expect(choice("fixture-personal").textContent).toContain("gh’s active account");
  await act(async () => choice("Work (fixture-work)").click());
  expect(getAccountStore().assignments).toEqual([{ repository: "/repo/.git", remote: "github.com/team/app", account: WORK, at: expect.any(Number) }]);
  expect(choice("Work (fixture-work)").getAttribute("aria-pressed")).toBe("true");
  expect(accountLine()?.textContent).toContain("GitHub as Work (fixture-work) · assigned");
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Glyph’s GitHub requests for team/app now use Work (fixture-work).");
  // gh's helper still pushes as gh's active account: said on the line and below.
  expect(accountLine()?.textContent).toContain("pushes as fixture-personal");
  expect(accountRegion()?.textContent).toContain("This push signs in as fixture-personal, gh’s active account, not as Work (fixture-work) (assigned to this repository).");
  expect(mock.setAuthor).not.toHaveBeenCalled(); expect(mock.push).not.toHaveBeenCalled();
  await act(async () => choice("No assignment").click());
  expect(getAccountStore().assignments).toEqual([]);
  // Escape closes the choice and returns to the line.
  await act(async () => accountRegion()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(accountRegion()).toBeNull(); expect(document.activeElement).toBe(accountLine());
  await act(async () => accountLine()!.click());
  await click("Manage GitHub accounts in Settings…"); expect(mock.settings).toHaveBeenCalledWith("connections");
});
it("assigns nothing it cannot honour when gh is missing or keeps one account per host", async () => {
  knowAccounts(); mock.repoIdentities.mockResolvedValue(githubRepo());
  mock.cliInfo.mockResolvedValue({ tool: "gh", installed: true, path: "/fixture/bin/gh", version: "2.39.2", signIn: "found" });
  await render(); await act(async () => accountLine()!.click());
  expect(mock.cliInfo).toHaveBeenCalledWith("gh");
  expect(accountRegion()?.textContent).toContain("This GitHub CLI (2.39.2) keeps one account per host, so Glyph can use only gh’s active account. Glyph needs gh 2.40 or later to use a chosen one.");
  expect(choice("fixture-work").disabled).toBe(true); expect(choice("No assignment").disabled).toBe(false);
  await act(async () => choice("fixture-work").click());
  expect(getAccountStore().assignments).toEqual([]);
  mock.cliInfo.mockResolvedValue({ tool: "gh", installed: false, path: null, version: null, signIn: "unknown" });
  await act(async () => accountLine()!.click()); await act(async () => accountLine()!.click());
  expect(accountRegion()?.textContent).toContain("The GitHub CLI is not installed, so Glyph cannot make GitHub requests or use a chosen account.");
  expect(choice("fixture-work").disabled).toBe(true);
});
it("asks before a push that signs in as another account, and asks again if that changed by the time it is confirmed", async () => {
  mock.snapshot.mockResolvedValue(tracked({ upstream: "origin/feature", upstreamRef: "refs/heads/feature" })); mock.pushAccount.mockResolvedValue(otherAccount());
  await render(); await click("Push ↑2");
  expect(mock.pushAccount).toHaveBeenCalledWith("/repo", "origin"); expect(mock.push).not.toHaveBeenCalled();
  const label = () => document.getElementById(ask()!.getAttribute("aria-labelledby")!)!.textContent;
  expect(label()).toBe("Push 2 commits to origin/feature as fixture-personal? This push signs in as fixture-personal, gh’s active account, not as fixture-work (assigned to this repository).");
  expect(ask()?.textContent).toContain("Glyph does not change how Git signs in.");
  expect(document.activeElement).toBe(ask());
  // Confirmed, but gh's active account changed meanwhile: asked again, nothing pushed.
  mock.pushAccount.mockResolvedValue(otherAccount("fixture-octocat"));
  await click("Push as fixture-personal");
  expect(mock.push).not.toHaveBeenCalled(); expect(label()).toContain("as fixture-octocat?");
  await click("Push as fixture-octocat");
  expect(mock.push).toHaveBeenCalledTimes(1); expect(ask()).toBeNull();
});
it("asks once about both an important branch and another account", async () => {
  mock.snapshot.mockResolvedValue(tracked()); mock.defaults.mockResolvedValue(new Map([["origin", "main"]])); mock.pushAccount.mockResolvedValue(otherAccount(null));
  await render(); await click("Push ↑2…");
  expect(ask()?.textContent).toContain("Push 2 commits to origin/main? main is origin's default branch, as this clone recorded it (refs/remotes/origin/HEAD). This push signs in as gh’s active account, which Glyph could not read, so it may not be fixture-work (assigned to this repository).");
  await click("Push to origin/main anyway"); expect(mock.push).toHaveBeenCalledTimes(1);
});
it("does not push when the account cannot be checked, and opens the choice when asked to", async () => {
  mock.snapshot.mockResolvedValue(tracked({ upstream: "origin/feature", upstreamRef: "refs/heads/feature" }));
  mock.pushAccount.mockRejectedValueOnce(new Error("Git could not read its configuration.")); await render(); await click("Push ↑2");
  expect(mock.push).not.toHaveBeenCalled(); expect(ask()).toBeNull();
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pushing failed", message: "Glyph could not check origin/feature before pushing: Git could not read its configuration." }));
  knowAccounts(); mock.repoIdentities.mockResolvedValue(githubRepo()); mock.pushAccount.mockResolvedValue(otherAccount());
  await act(async () => { root.unmount(); root = createRoot(host); }); await render();
  await click("Push ↑2"); await click("Choose the account…");
  expect(ask()).toBeNull(); expect(accountRegion()).not.toBeNull(); expect(mock.push).not.toHaveBeenCalled();
});
it("opens the account choice or the author form when the Command Center asks", async () => {
  const { requestCommitIdentity } = await import("./identityRequests");
  knowAccounts(); mock.repoIdentities.mockResolvedValue(githubRepo());
  requestCommitIdentity("account"); await render();
  expect(accountRegion()).not.toBeNull();
  await act(async () => requestCommitIdentity("form"));
  expect(host.querySelector('form[aria-label="Author for this repository"]')).not.toBeNull();
  // The details name the GitHub account and how pushes sign in, apart from the author.
  const details = host.querySelector('[role="region"][aria-label="Commit identity"]')!;
  expect(details.textContent).toContain("GitHubfixture-personalGh’s active account, not assigned. Used for Glyph’s GitHub requests only.");
  expect(details.textContent).toContain("Pushes to origin (github.com) over HTTPS sign in as fixture-personal, gh’s active account, through gh’s Git credential helper.");
});
it("opens the Context Bar’s account choice only for the repository it names, and says so when Source Control shows another", async () => {
  const { requestCommitIdentity, takeCommitIdentityRequest } = await import("./identityRequests");
  knowAccounts(); mock.repoIdentities.mockResolvedValue(githubRepo());
  const note = () => host.querySelector(".git-account-elsewhere");
  // The terminal is in another repository: nothing opens, nothing is assigned.
  requestCommitIdentity("account", "/elsewhere/tools"); await render();
  expect(accountRegion()).toBeNull(); expect(getAccountStore().assignments).toEqual([]);
  expect(note()?.querySelector('[role="status"]')?.textContent).toBe("The terminal is in tools, but Source Control shows repo, so nothing was opened or changed. Open tools as the workspace to choose its account.");
  expect(takeCommitIdentityRequest("/repo")).toBeNull();
  await click("Dismiss the note about the terminal’s repository"); expect(note()).toBeNull();
  // Two repositories with one name are told apart by their paths.
  await act(async () => requestCommitIdentity("account", "/elsewhere/repo"));
  expect(note()?.textContent).toContain("The terminal is in /elsewhere/repo, but Source Control shows /repo,");
  // The repository Source Control shows: the choice opens and the note goes.
  await act(async () => requestCommitIdentity("account", "/repo"));
  expect(accountRegion()).not.toBeNull(); expect(note()).toBeNull();
});

/* A workspace folder that holds several repositories (PHASE10B §11). */
type Tree = { [name: string]: Tree | "file" };
let tree: Tree = {};
const listing = async (path: string) => {
  let node: Tree | "file" | undefined = tree;
  for (const part of path.slice(mock.workspace.length).split("/").filter(Boolean)) node = typeof node === "object" ? node[part] : undefined;
  if (typeof node !== "object") throw new Error(`Cannot read ${path}`);
  return Object.entries(node).map(([name, value]) => ({ name, path: `${path}/${name}`, is_dir: value !== "file", is_symlink: false }));
};
beforeEach(() => {
  tree = {};
  mock.readDir.mockReset().mockImplementation(listing); mock.home.mockReset().mockResolvedValue("/home/dev");
  mock.isRepo.mockReset().mockResolvedValue(true);
  mock.runGit.mockReset().mockImplementation(async (_args: string[], cwd: string) => `${cwd}\n\n`);
  resetRepositorySearch(); resetOpenedRepositories();
});
const several = () => {
  mock.workspace = "/w";
  tree = { api: { ".git": {} }, web: { ".git": {} }, docs: { "guide.md": "file" } };
  mock.snapshot.mockImplementation(async (cwd: string) => cwd === "/w/api" ? repo([file("server.ts")], { repoRoot: "/w/api", branch: "main" })
    : cwd === "/w/web" ? repo([], { repoRoot: "/w/web", branch: "login" }) : null);
};
it("lists the repositories in a workspace folder that is not one, opens one, and goes back without searching again", async () => {
  several(); await render();
  expect(host.textContent).toContain("Repositories in w 2");
  const reads = mock.readDir.mock.calls.length;
  await click("Open api");
  expect(mock.snapshot).toHaveBeenLastCalledWith("/w/api");
  expect(host.textContent).toContain("Local · /w/api");
  expect(host.textContent).toContain("server.ts");
  expect(host.querySelector(".git-parent-name")?.textContent).toBe("api");
  await click("Back to the repositories in w");
  expect(host.textContent).toContain("Repositories in w 2");
  expect(mock.readDir).toHaveBeenCalledTimes(reads);
});
it("searches the folder again on Refresh while the list shows, never on the 10 s status refresh", async () => {
  several(); vi.useFakeTimers(); await render();
  const reads = mock.readDir.mock.calls.length; const snapshots = mock.snapshot.mock.calls.length;
  await act(async () => vi.advanceTimersByTime(10_000));
  expect(mock.snapshot.mock.calls.length).toBeGreaterThan(snapshots);
  expect(mock.readDir).toHaveBeenCalledTimes(reads);
  tree.mobile = { ".git": "file" };
  await click("Refresh Git");
  expect(mock.readDir.mock.calls.length).toBeGreaterThan(reads);
  expect(host.textContent).toContain("Repositories in w 3");
  // In an opened repository, Refresh reads its status and searches nothing.
  await click("Open api"); const searched = mock.readDir.mock.calls.length;
  await click("Refresh Git"); expect(mock.readDir).toHaveBeenCalledTimes(searched);
});
it("keeps each repository's commit message apart", async () => {
  several(); await render();
  await click("Open api"); await input("API change");
  await click("Back to the repositories in w"); await click("Open web");
  expect(host.querySelector("textarea")!.value).toBe("");
  expect(host.textContent).toContain("login");
  await click("Back to the repositories in w"); await click("Open api");
  expect(host.querySelector("textarea")!.value).toBe("API change");
});
it("says when an opened repository is no longer one, and leads back to the list", async () => {
  several(); await render(); await click("Open api");
  mock.snapshot.mockResolvedValue(null); await click("Refresh Git");
  expect(host.textContent).toContain("api is no longer a Git repository.");
  const back = [...host.querySelectorAll<HTMLButtonElement>(".git-panel-empty button")].find((node) => node.textContent === "Back to the repositories in w")!;
  await act(async () => back.click());
  expect(host.textContent).toContain("Repositories in w 2");
});
it("checks unsaved editor files under both the folder it found and the top folder Git reports", async () => {
  several(); mock.runGit.mockImplementation(async (_args: string[], cwd: string) => `/real${cwd}\n\n`);
  mock.snapshot.mockImplementation(async (cwd: string) => cwd === "/real/w/api" ? repo([], { repoRoot: "/real/w/api", behind: 1, ahead: 0 }) : null);
  await render(); await click("Open api");
  expect(host.textContent).toContain("Local · /real/w/api");
  const { watchRepositoryChanges } = await import("../editor/fileChanges");
  const changed: string[] = []; const unwatch = watchRepositoryChanges((path) => { changed.push(path); });
  markModified("/w/api/notes.md", 2);
  await click("Pull");
  expect(mock.pull).not.toHaveBeenCalled();
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pulling failed", message: "Save or close unsaved editor files before changing the working tree." }));
  clearState("/w/api/notes.md");
  await click("Pull"); expect(mock.pull).toHaveBeenCalledWith("/real/w/api");
  // Editors hear of it by both names, and nothing outside the repository.
  unwatch();
  expect(new Set(changed)).toEqual(new Set(["/real/w/api", "/w/api"]));
});
it("keeps the Context Bar’s account request for a repository in the workspace until one is shown, and opens the choice only in that one", async () => {
  const { requestCommitIdentity } = await import("./identityRequests");
  several(); knowAccounts();
  mock.repoIdentities.mockImplementation(async (root: string) => githubRepo({ repoRoot: root, key: { ...KEY, repository: `${root}/.git`, root } }));
  const note = () => host.querySelector(".git-account-elsewhere [role='status']");
  // Asked while the list shows: it waits, and another repository opens nothing.
  requestCommitIdentity("account", "/w/api"); await render();
  expect(host.textContent).toContain("Repositories in w 2");
  await click("Open web");
  expect(accountRegion()).toBeNull(); expect(getAccountStore().assignments).toEqual([]);
  expect(note()?.textContent).toBe("The terminal is in api, but Source Control shows web, so nothing was opened or changed. Go back to the repositories in w and open api to choose its account.");
  // Answered once: opening api afterwards opens nothing by itself.
  await click("Back to the repositories in w"); await click("Open api");
  expect(accountRegion()).toBeNull();
  // Asked again while the list shows: opening api answers it.
  await click("Back to the repositories in w");
  await act(async () => requestCommitIdentity("account", "/w/api"));
  expect(accountRegion()).toBeNull();
  await click("Open api");
  expect(accountRegion()).not.toBeNull(); expect(note()).toBeNull();
});
it("does not go back to the list while a Git action runs", async () => {
  several(); await render(); await click("Open api");
  const fetching = deferred<string>(); mock.fetch.mockReturnValue(fetching.promise);
  await click("Fetch");
  expect(button("Back to the repositories in w").disabled).toBe(true);
  await act(async () => fetching.resolve(""));
  expect(button("Back to the repositories in w").disabled).toBe(false);
});

it("sends a finding to draft to the pull request it reviewed, in this repository, only where pull requests open", async () => {
  const open = vi.fn();
  await render({ onOpenPullRequests: open }); await settle();
  await act(async () => requestAiReview({ kind: "pull", number: 7, head: "c".repeat(40), base: "refs/remotes/origin/main" })); await settle();
  expect(host.textContent).toContain("Repository workflow: ai-review of a pull");
  await click("Stand-in draft");
  expect(open).toHaveBeenCalledExactlyOnceWith({ number: 7, root: "/repo", comment: { head: "c".repeat(40), path: "src/a.ts", line: 3, text: "Finding." } });
  await click("Back to Git");
  await render(); await settle();
  await act(async () => requestAiReview({ kind: "pull", number: 7, head: "c".repeat(40), base: "refs/remotes/origin/main" })); await settle();
  expect(button("Stand-in draft")).toBeUndefined();
});

it("ends a changed file's menu with the Command Center when the workspace offers it, and never with Recall", async () => {
  const open = vi.fn();
  await act(async () => root.render(<CommandCenterContext.Provider value={open}><SourceControlPanel inline /></CommandCenterContext.Provider>));
  const row = host.querySelector<HTMLElement>(".git-file-row");
  expect(row).not.toBeNull();
  await act(async () => row!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
  // The label without the shortcut hint, which is aria-hidden.
  const label = (node: Element) => [...node.childNodes]
    .filter((child) => !(child instanceof Element && child.getAttribute("aria-hidden") === "true")).map((child) => child.textContent).join("").trim();
  const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  expect(items.map(label)).toEqual(["View diff", "Stage file", "Copy relative path", "Command Center…"]);
  const center = items.slice(-1)[0];
  expect(center.previousElementSibling?.getAttribute("role")).toBe("separator");
  expect(center.getAttribute("aria-keyshortcuts")).toBe(commandCenterShortcut().aria);
  expect(center.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe(commandCenterShortcut().label);
  await act(async () => center.click());
  expect(open).toHaveBeenCalledExactlyOnceWith();
  expect(mock.stage).not.toHaveBeenCalled(); expect(mock.copy).not.toHaveBeenCalled();
});
