// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RepositorySnapshot } from "./client";

/* Mocked provider: the GitHub adapter is real, and the native runner below
   answers as gh 2.92.0 would. No gh runs and nothing reaches GitHub. */

const mock = vi.hoisted(() => ({ workspace: "/project", remote: "git@github.com:team/app.git", snapshot: vi.fn(), account: vi.fn(), invoke: vi.fn(), openUrl: vi.fn(), git: vi.fn(), aiEnabled: true }));
vi.mock("../workspace/store", () => ({ useWorkspaceRoot: () => mock.workspace, getWorkspaceRoot: () => mock.workspace }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: mock.openUrl }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("./client", () => ({
  repositorySnapshot: mock.snapshot,
  currentBranch: async () => "feature/42",
  runGit: (...args: unknown[]) => mock.git(...args),
}));
vi.mock("../settings/preferences", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../settings/preferences")>();
  return { ...actual, usePrefs: () => ({ ...actual.getPrefs(), aiEnabled: mock.aiEnabled }) };
});
vi.mock("./githubCli", async (importOriginal) => ({ ...await importOriginal<typeof import("./githubCli")>(), repositoryRequestAccount: mock.account }));
vi.mock("./GitDiffView", () => ({ GitDiffView: ({ text, title, layout }: { text: string; title: string; layout?: string }) => <pre aria-label={title} data-layout={layout ?? "unified"}>{text}</pre> }));
// The creator has its own tests; here it stands in, to check the workspace's wiring.
vi.mock("./PullRequestCreator", () => ({
  PullRequestCreator: ({ branch, onCreated }: { branch: string; onCreated: (created: { number: number | null; note: string } | null) => void }) =>
    <section aria-label="New pull request" data-branch={branch}><button type="button" onClick={() => onCreated({ number: 42, note: "Pull request #42 was created as fixture-work." })}>Stand-in create</button></section>,
}));
import { PullRequestsPanel, resetPullRequestFilters } from "./PullRequestsPanel";
import { requestPullRequests, takePullRequestRequest } from "./pullRequestRequests";
import { takeAiReviewRequest } from "./aiReviewRequests";
import { ISOLATED } from "./pullRequestWorktree";

const HEAD = "a".repeat(40), NEXT = "c".repeat(40);
const snapshot: RepositorySnapshot = { repoRoot: "/project", branch: "feature/42", detached: false, unborn: false, upstream: "origin/feature/42", upstreamRemote: "origin", upstreamRef: "refs/heads/feature/42", upstreamGone: false, ahead: 0, behind: 0, hasRemote: true, files: [] };
const GH_ACTIVE = { host: "github.com", account: null, source: "gh-active" as const };

const row = (number: number, more: Record<string, unknown> = {}) => ({
  number, title: `Change ${number}`, url: `https://github.com/team/app/pull/${number}`, state: "OPEN", isDraft: false,
  author: { is_bot: false, login: "fixture-dev", id: "U_1", name: "Dev" }, headRefName: `feature/${number}`, baseRefName: "main",
  isCrossRepository: false, headRepositoryOwner: { login: "team" }, createdAt: "2026-12-01T10:00:00Z", updatedAt: `2026-12-${10 + (number % 10)}T10:00:00Z`,
  reviewDecision: "REVIEW_REQUIRED", labels: [], ...more,
});
const page = (more: Record<string, unknown> = {}) => ({
  ...row(42), body: "<script>alert(1)</script>\nPlain text.", headRefOid: HEAD, baseRefOid: "b".repeat(40), additions: 3, deletions: 1, changedFiles: 1,
  closedAt: null, mergedAt: null, mergedBy: null, assignees: [], milestone: null, mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", maintainerCanModify: false, autoMergeRequest: null,
  files: [{ path: "src/app.ts", additions: 3, deletions: 1, changeType: "MODIFIED" }],
  commits: [{ oid: HEAD, messageHeadline: "Fix it", committedDate: "2026-12-10T09:00:00Z", authors: [{ name: "Dev", email: "dev@example.test", login: "fixture-dev" }] }],
  reviewRequests: [{ __typename: "User", login: "fixture-work" }], latestReviews: [{ author: { login: "fixture-lead" }, state: "CHANGES_REQUESTED", body: "", submittedAt: "2026-12-11T09:00:00Z", commit: { oid: HEAD } }],
  reviews: [{ author: { login: "fixture-lead" }, state: "CHANGES_REQUESTED", body: "Please add a test.", submittedAt: "2026-12-11T09:00:00Z", commit: { oid: HEAD } }],
  comments: [{ author: { login: "fixture-dev" }, body: "Added.", createdAt: "2026-12-12T09:00:00Z", isMinimized: false, url: "https://github.com/team/app/pull/42#issuecomment-1" }],
  ...more,
});
const checkRow = (name: string, bucket: string, link = `https://github.com/team/app/actions/runs/${name.length}`) => ({ name, state: bucket === "pass" ? "SUCCESS" : "FAILURE", bucket, description: "", link, workflow: "CI", startedAt: "2026-12-12T09:00:00Z", completedAt: "2026-12-12T09:05:00Z" });
const DIFF = "diff --git a/src/app.ts b/src/app.ts\nindex 1..2 100644\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1 +1 @@\n-old\n+new\n";
const out = (stdout: string, exit_code = 0, stderr = "") => ({ stdout, stderr, exit_code, timed_out: false, truncated: false, account: null });

type Responder = (args: string[]) => ReturnType<typeof out> | Promise<ReturnType<typeof out>>;
let respond: Responder;
const fakeGh: Responder = (args) => {
  if (args[1] === "list") return out(JSON.stringify([row(41), row(42), row(43, { isDraft: true })]));
  if (args[1] === "view") return out(JSON.stringify(page()));
  if (args[1] === "checks") return out(JSON.stringify(args.includes("--required") ? [checkRow("build", "pass")] : [checkRow("build", "pass"), checkRow("lint", "fail")]));
  if (args[1] === "diff") return out(DIFF);
  throw new Error(`unexpected gh ${args.join(" ")}`);
};
const localGit = async (args: string[]) => args[0] === "remote" ? (args[1] === "get-url" ? `${mock.remote}\n` : "origin\n") : "";
// The gh runner's calls; the conversations' fixed read is counted apart.
const calls = () => mock.invoke.mock.calls.filter(([name]) => name === "connection_gh_run").map(([, request]) => (request as { args: string[] }).args);
const threadReads = () => mock.invoke.mock.calls.filter(([name]) => name === "connection_gh_pr_threads").length;
const last = () => calls()[calls().length - 1];
const kinds = () => calls().map((args) => `${args[1]}${args.includes("--required") ? " required" : ""}`);

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mock.workspace = "/project"; mock.remote = "git@github.com:team/app.git";
  mock.snapshot.mockReset().mockResolvedValue(snapshot);
  mock.account.mockReset().mockResolvedValue(GH_ACTIVE);
  mock.openUrl.mockReset().mockResolvedValue(undefined);
  mock.git.mockReset().mockImplementation(localGit);
  mock.aiEnabled = true;
  respond = fakeGh;
  mock.invoke.mockReset().mockImplementation(async (name: string, request: { args: string[]; request?: { number: number } }) => {
    if (name === "connection_gh_pr_threads") return out(JSON.stringify({ data: { repository: { pullRequest: { number: request.request!.number, headRefOid: HEAD, reviewThreads: { totalCount: 0, nodes: [] } } } } }));
    expect(name).toBe("connection_gh_run");
    return respond(request.args);
  });
  resetPullRequestFilters();
  takePullRequestRequest();
  takeAiReviewRequest();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });

const settle = async () => { for (let index = 0; index < 8; index++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const render = async (active = true) => { await act(async () => root.render(<PullRequestsPanel onClose={() => {}} active={active} />)); await settle(); };
const buttons = () => [...container.querySelectorAll<HTMLButtonElement>("button")];
const byText = (text: string) => buttons().find((node) => node.textContent?.trim() === text || node.getAttribute("aria-label") === text);
const press = async (text: string) => { const node = byText(text); expect(node, text).toBeDefined(); await act(async () => node!.click()); await settle(); };
const row$ = (number: number) => buttons().find((node) => node.classList.contains("pr-row") && node.textContent?.startsWith(`#${number} `));
const text = () => container.textContent ?? "";

it("lists the repository's open pull requests when opened, as the account it names", async () => {
  await render();
  expect(calls()).toEqual([["pr", "list", "--repo", "github.com/team/app", "--state", "open", "--limit", "31", "--json", expect.any(String)]]);
  expect(text()).toContain("Reads as gh’s active account, not assigned.");
  expect(text()).toMatch(/3 open pull requests · read just now/);
  expect(container.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("Open");
  // Most recently updated first; the branch checked out here is marked.
  expect(buttons().filter((node) => node.classList.contains("pr-row")).map((node) => node.textContent?.slice(0, 3))).toEqual(["#43", "#42", "#41"]);
  expect([...row$(42)!.querySelectorAll(".pr-row-branches > span:not([aria-hidden]):not(.sr-only)")].map((node) => node.textContent)).toEqual(["feature/42", "main"]);
  expect(row$(42)!.textContent).toContain("this branch");
  expect(row$(41)!.textContent).not.toContain("this branch");
  expect(row$(43)!.querySelector(".pr-state")?.textContent).toBe("Draft");
  expect(text()).toContain("Choose a pull request to read its description, changes, checks and reviews.");
  expect(mock.openUrl).not.toHaveBeenCalled();
});

it("names a fork's branch with its owner, and never calls it this branch", async () => {
  respond = (args) => args[1] === "list" ? out(JSON.stringify([row(42), row(44, { isCrossRepository: true, headRepositoryOwner: { login: "fork-owner" }, headRefName: "feature/42" })])) : fakeGh(args);
  await render();
  const fork = row$(44)!;
  expect(fork.querySelector(".pr-row-branches > span")?.textContent).toBe("fork-owner:feature/42");
  expect(fork.textContent).not.toContain("this branch");
  expect(row$(42)!.textContent).toContain("this branch");
});

it("reads nothing from GitHub while it is not the active view", async () => {
  requestPullRequests({ filter: { state: "open", involvement: "authored" } });
  await render(false);
  // Nothing is read, and the request waits, until the panel is shown.
  expect(mock.invoke).not.toHaveBeenCalled();
  await render(true);
  expect(calls()).toHaveLength(1);
  expect(calls()[0]).toEqual(expect.arrayContaining(["--author", "@me"]));
  expect(takePullRequestRequest()).toBeNull();
});

it("asks GitHub again for each filter, and remembers the filter for the repository", async () => {
  await render();
  await press("Draft");
  expect(last()).toEqual(expect.arrayContaining(["--state", "open", "--draft"]));
  await press("Needs my review");
  expect(last()).toEqual(expect.arrayContaining(["--draft", "--search", "review-requested:@me"]));
  await press("Merged");
  expect(last()).toEqual(expect.arrayContaining(["--state", "merged", "--search", "review-requested:@me"]));
  expect(last()).not.toContain("--draft");
  await press("Created by me");
  expect(last()).toEqual(expect.arrayContaining(["--state", "merged", "--author", "@me"]));
  // Reopened, the workspace keeps the repository's filter.
  await act(async () => root.unmount());
  root = createRoot(container);
  mock.invoke.mockClear();
  await render();
  expect(calls()).toHaveLength(1);
  expect(calls()[0]).toEqual(expect.arrayContaining(["--state", "merged", "--author", "@me"]));
  expect([...container.querySelectorAll('[role="radio"][aria-checked="true"]')].map((node) => node.textContent)).toEqual(["Merged", "Created by me"]);
});

it("filters only what is loaded, and says so", async () => {
  await render();
  const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  const type = async (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, value);
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await type("#42");
  expect(buttons().filter((node) => node.classList.contains("pr-row")).map((node) => node.textContent?.slice(0, 3))).toEqual(["#42"]);
  expect(text()).toContain("· 1 match");
  await type("nothing like it");
  expect(text()).toContain("Nothing loaded matches “nothing like it”. The filter looks only at what is loaded.");
  expect(calls()).toHaveLength(1);
});

it("never shows a failed read as an empty list, and keeps an earlier read with the error", async () => {
  respond = () => out("", 1, "HTTP 502: Bad Gateway");
  await render();
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/^Glyph could not read this repository’s pull requests from GitHub\./);
  expect(text()).not.toMatch(/No open pull requests/);
  respond = fakeGh;
  await press("Try again");
  expect(row$(42)).toBeDefined();
  respond = () => out("", 1, "HTTP 502: Bad Gateway");
  await press("Refresh pull requests");
  expect(row$(42)).toBeDefined();
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/^Could not read the pull requests again, so this list is an earlier read\. Glyph could not read/);
  respond = () => out("[]");
  await press("Closed");
  expect(text()).toContain("No closed pull requests in team/app.");
});

it("opens a pull request with its page and checks, and leaves its changes until they are asked for", async () => {
  await render();
  mock.invoke.mockClear();
  await act(async () => row$(42)!.click()); await settle();
  expect(kinds().sort()).toEqual(["checks", "checks required", "view"]);
  expect(row$(42)!.getAttribute("aria-current")).toBe("true");
  const view = container.querySelector<HTMLElement>('[aria-label="Pull request #42"]')!;
  expect(view.querySelector("h3")?.textContent).toBe("#42 Change 42");
  expect(view.textContent).toContain("Blocked by the repository’s rules");
  expect(view.textContent).toContain("Review required · fixture-lead: requested changes");
  expect(view.textContent).toContain("fixture-work");
  expect(view.textContent).toContain("1 failed · 1 passed");
  // The description is text, never markup.
  expect(view.querySelector("script")).toBeNull();
  expect(view.querySelector(".pr-body-text")?.textContent).toBe("<script>alert(1)</script>\nPlain text.");
  expect(view.textContent).toContain("Read as gh’s active account, not assigned.");
  expect(view.textContent).toContain("Glyph publishes only what you confirm, as the account it names before you do.");
  expect(mock.openUrl).not.toHaveBeenCalled();
  await press("Open on GitHub ↗");
  expect(mock.openUrl).toHaveBeenCalledWith("https://github.com/team/app/pull/42");
});
it("keeps the listed row in the header while the page is read, and when it cannot be", async () => {
  await render();
  const pending: Array<(value: ReturnType<typeof out>) => void> = [];
  respond = (args) => args[1] === "view" ? new Promise((resolve) => { pending.push(resolve); }) : fakeGh(args);
  await act(async () => row$(42)!.click()); await settle();
  const view = () => container.querySelector<HTMLElement>('[aria-label="Pull request #42"]')!;
  // Reading: the row's title, state and branches, not "Reading…".
  expect(view().querySelector("h3")?.textContent).toBe("#42 Change 42");
  expect(view().querySelector(".pr-view-meta")?.textContent).toContain("feature/42");
  // Neither read of the page works: the header stays, with the error, and the page on GitHub.
  respond = (args) => args[1] === "view" ? out("", 1, "HTTP 502: Bad Gateway") : fakeGh(args);
  await act(async () => pending.shift()!(out("", 1, "HTTP 502: Bad Gateway"))); await settle();
  expect(view().querySelector("h3")?.textContent).toBe("#42 Change 42");
  expect(view().querySelector('[role="alert"]')?.textContent).toContain("HTTP 502: Bad Gateway");
  await press("Open on GitHub ↗");
  expect(mock.openUrl).toHaveBeenCalledWith("https://github.com/team/app/pull/42");
});

it("reads the changes once, lays them out either way, and says when the pull request moved on", async () => {
  await render();
  await act(async () => row$(42)!.click()); await settle();
  mock.invoke.mockClear();
  const tab = (name: string) => container.querySelector<HTMLButtonElement>(`[role="tab"][data-tab="${name}"]`)!;
  await act(async () => tab("files").click()); await settle();
  // The changes, then the head again, so they are shown as that head's only
  // if it did not move meanwhile (Phase 12 audit).
  expect(kinds()).toEqual(["diff", "view"]);
  expect(calls()[0]).toEqual(["pr", "diff", "42", "--repo", "github.com/team/app", "--color", "never"]);
  expect(calls()[1]).toEqual(["pr", "view", "42", "--repo", "github.com/team/app", "--json", "headRefOid"]);
  // And the conversations, to place them on their lines.
  expect(threadReads()).toBe(1);
  expect(tab("files").getAttribute("aria-selected")).toBe("true");
  expect(container.querySelector('pre[aria-label="Changes to src/app.ts"]')?.getAttribute("data-layout")).toBe("unified");
  await press("Side by side");
  expect(container.querySelector('pre[aria-label="Changes to src/app.ts"]')?.getAttribute("data-layout")).toBe("split");
  // Back and forth: nothing is read again.
  await act(async () => tab("commits").click()); await settle();
  expect(text()).toContain("Fix it");
  await act(async () => tab("files").click()); await settle();
  expect(kinds()).toEqual(["diff", "view"]);
  // A push since: the page now names another head, and the changes say so.
  respond = (args) => args[1] === "view" ? out(JSON.stringify(page({ headRefOid: NEXT }))) : args[1] === "diff" ? new Promise(() => {}) : fakeGh(args);
  await press("Read this pull request again");
  expect(text()).toContain(`These changes were read at ${HEAD.slice(0, 8)}; the pull request is now at ${NEXT.slice(0, 8)}.`);
});

it("lists checks failures first, marks the required ones, and opens details only when asked", async () => {
  await render();
  await act(async () => row$(42)!.click()); await settle();
  const tab = container.querySelector<HTMLButtonElement>('[role="tab"][data-tab="checks"]')!;
  expect(tab.textContent).toBe("Checks1 failed");
  await act(async () => tab.click()); await settle();
  const checks = [...container.querySelectorAll<HTMLElement>(".pr-check")];
  expect(checks.map((node) => node.dataset.bucket)).toEqual(["fail", "pass"]);
  expect(checks[1]!.textContent).toContain("Required");
  expect(checks[0]!.textContent).not.toContain("Required");
  expect(mock.openUrl).not.toHaveBeenCalled();
  await act(async () => checks[0]!.querySelector("button")!.click());
  expect(mock.openUrl).toHaveBeenCalledWith("https://github.com/team/app/actions/runs/4");
  expect(checks[0]!.querySelector("button")!.textContent).toBe("Details on github.com ↗");
});
it("says a check's state only when it adds to its label", async () => {
  respond = (args) => args[1] === "checks" && !args.includes("--required")
    ? out(JSON.stringify([{ ...checkRow("lint", "fail"), state: "TIMED_OUT" }, checkRow("test", "fail"), checkRow("build", "pass")])) : fakeGh(args);
  await render();
  await act(async () => row$(42)!.click()); await settle();
  await act(async () => container.querySelector<HTMLButtonElement>('[role="tab"][data-tab="checks"]')!.click()); await settle();
  const meta = Object.fromEntries([...container.querySelectorAll<HTMLElement>(".pr-check")].map((node) => [node.querySelector(".pr-check-name")?.textContent ?? node.textContent, node.querySelector(".pr-check-meta")!.textContent]));
  const of = (name: string) => Object.entries(meta).find(([key]) => key.includes(name))![1]!;
  expect(of("lint")).toContain("Failed (timed out)");
  expect(of("test")).not.toContain("(failure)");
  expect(of("build")).toContain("Passed");
  expect(of("build")).not.toContain("(success)");
});

it("shows parts GitHub did not return as unavailable, not as none", async () => {
  respond = (args) => {
    if (args[1] === "view" && args[args.length - 1]!.includes("files")) return out("", 1, "GraphQL: Resource not accessible by integration");
    if (args[1] === "view") { const { files: _f, commits: _c, reviewRequests: _r, latestReviews: _l, reviews: _v, comments: _m, ...core } = page(); return out(JSON.stringify(core)); }
    if (args[1] === "checks") return out("", 1, "HTTP 403: Resource not accessible by integration");
    return fakeGh(args);
  };
  await render();
  await act(async () => row$(42)!.click()); await settle();
  expect(text()).toContain("GitHub did not return this pull request’s files, commits, reviews and comments, so they are shown as unavailable. The GitHub CLI said: “GraphQL: Resource not accessible by integration”");
  expect(text()).toMatch(/RequestedUnavailable/);
  expect(text()).toMatch(/ChecksUnavailable: could not be read\./);
  // The page still says how many files; only their list is unavailable.
  expect(text()).toMatch(/Changes1 file · \+3 −1/);
  expect(container.querySelector('[role="tab"][data-tab="files"]')?.textContent).toContain("1");
  expect(text()).not.toContain("No review requested");
  await act(async () => container.querySelector<HTMLButtonElement>('[role="tab"][data-tab="discussion"]')!.click()); await settle();
  expect(text()).not.toContain("No comments or reviews yet.");
  await act(async () => container.querySelector<HTMLButtonElement>('[role="tab"][data-tab="checks"]')!.click()); await settle();
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/^GitHub did not show the checks of pull request #42 to this account/);
  expect(text()).not.toContain("No checks were reported");
});

it("takes requests from the Command Center and Source Control, and opens a number only in its own repository", async () => {
  requestPullRequests({ filter: { state: "open", involvement: "review-requested" } });
  await render();
  // One read, with the filter asked for.
  expect(calls()).toHaveLength(1);
  expect(calls()[0]).toEqual(expect.arrayContaining(["--search", "review-requested:@me"]));
  await act(async () => requestPullRequests({ number: 42, root: "/elsewhere" })); await settle();
  expect(text()).toContain("Pull request #42 belongs to another repository than the one shown here, so it was not opened.");
  expect(container.querySelector('[aria-label="Pull request #42"]')).toBeNull();
  await act(async () => requestPullRequests({ number: 42, root: "/project" })); await settle();
  expect(container.querySelector('[aria-label="Pull request #42"]')).not.toBeNull();
  expect(text()).not.toContain("belongs to another repository");
});

it("says when a read may be out of date", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(Date.UTC(2026, 11, 25, 12, 0, 0));
  await render();
  expect(text()).toMatch(/read just now(?!\. It may)/);
  await act(async () => { vi.advanceTimersByTime(6 * 60_000); });
  expect(text()).toContain("read 6 min ago. It may be out of date.");
  expect(container.querySelector('.pr-list-status [data-stale="true"]')).not.toBeNull();
  expect(calls()).toHaveLength(1);
});

it("moves between rows and tabs with the arrow keys", async () => {
  await render();
  row$(43)!.focus();
  await act(async () => { row$(43)!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); });
  expect(document.activeElement).toBe(row$(42));
  await act(async () => row$(42)!.click()); await settle();
  const tab = (name: string) => container.querySelector<HTMLButtonElement>(`[role="tab"][data-tab="${name}"]`)!;
  tab("overview").focus();
  await act(async () => { tab("overview").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })); }); await settle();
  expect(tab("discussion").getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(tab("discussion"));
  expect(text()).toContain("Please add a test.");
  expect(text()).toContain("Added.");
});

it("offers the provider's website for GitLab, and reads nothing", async () => {
  mock.remote = "git@gitlab.com:team/app.git";
  await render();
  expect(container.querySelector("h2")?.textContent).toBe("Merge requests");
  expect(text()).toContain("Glyph does not read GitLab merge requests yet. Open them on GitLab.");
  expect(mock.invoke).not.toHaveBeenCalled();
  await press("Open merge requests ↗");
  expect(mock.openUrl).toHaveBeenCalledWith("https://gitlab.com/team/app/-/merge_requests");
});

it("says when the folder is not a repository", async () => {
  mock.snapshot.mockResolvedValue(null);
  await render();
  expect(text()).toContain("This folder is not a Git repository, so it has no pull requests.");
  expect(mock.invoke).not.toHaveBeenCalled();
});

it("starts a pull request when asked for the repository shown, never for another, and opens it once created", async () => {
  requestPullRequests({ create: true, root: "/elsewhere" });
  await render();
  expect(container.querySelector("section[aria-label='New pull request']")).toBeNull();
  expect(text()).toContain("That branch belongs to another repository than the one shown here, so no pull request was started.");
  await act(async () => requestPullRequests({ create: true, root: "/project" }));
  await settle();
  expect(container.querySelector("section[aria-label='New pull request']")!.getAttribute("data-branch")).toBe("feature/42");
  expect(container.querySelector(".pr-workspace")!.getAttribute("data-detail")).toBe("true");
  const lists = kinds().filter((kind) => kind === "list").length;
  await press("Stand-in create");
  expect(container.querySelector("section[aria-label='New pull request']")).toBeNull();
  expect(text()).toContain("Pull request #42 was created as fixture-work.");
  expect(kinds().filter((kind) => kind === "list").length).toBe(lists + 1);
  expect(kinds()).toContain("view");
  await press("New pull request");
  expect(container.querySelector("section[aria-label='New pull request']")).not.toBeNull();
  expect(text()).not.toContain("was created as");
});

it("fetches exactly the head that was read for an AI review, and asks for none when it moved or could not be fetched", async () => {
  let fetched = HEAD;
  let fetchFails = false;
  mock.git.mockImplementation(async (args: string[]) => {
    if (args.includes("fetch")) { if (fetchFails) throw new Error("could not read from remote"); return ""; }
    if (args[0] === "rev-parse") return `${fetched}\n`;
    return localGit(args);
  });
  await render();
  await act(async () => row$(42)!.click()); await settle();
  mock.invoke.mockClear(); mock.git.mockClear();
  await press("Review with AI…");
  // The head read, to Glyph's own ref, with nothing from the pull request run.
  expect(mock.git.mock.calls.map(([args, cwd]) => [args, cwd])).toEqual([
    [[...ISOLATED, "fetch", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "--", "origin", "+refs/pull/42/head:refs/glyph/pull/42"], "/project"],
    [["rev-parse", "--verify", "--quiet", "--end-of-options", "refs/glyph/pull/42^{commit}"], "/project"],
  ]);
  expect(takeAiReviewRequest()).toEqual({ kind: "pull", number: 42, head: HEAD, base: "refs/remotes/origin/main" });
  // Nothing went to GitHub, and nothing to a model: Source Control sends only when asked.
  expect(mock.invoke).not.toHaveBeenCalled();
  const problem = () => container.querySelector('.pr-problem[role="alert"]')?.textContent;
  expect(problem()).toBeUndefined();
  // Pushed since it was read: what was not read is not reviewed.
  fetched = NEXT;
  await press("Review with AI…");
  expect(problem()).toBe(`#42’s head is now ${NEXT.slice(0, 8)}, not ${HEAD.slice(0, 8)}, the one you read. Nothing was sent. Read it again, then review the new changes.`);
  expect(takeAiReviewRequest()).toBeNull();
  fetchFails = true;
  await press("Review with AI…");
  expect(problem()).toContain("Git could not fetch #42 from origin. Nothing was sent.");
  expect(takeAiReviewRequest()).toBeNull();
  // A good fetch clears the problem.
  fetchFails = false; fetched = HEAD;
  await press("Review with AI…");
  expect(problem()).toBeUndefined();
  expect(takeAiReviewRequest()).toEqual({ kind: "pull", number: 42, head: HEAD, base: "refs/remotes/origin/main" });
  // Its changes read, then a push: the head is the one the changes were read at.
  await act(async () => container.querySelector<HTMLButtonElement>('[role="tab"][data-tab="files"]')!.click()); await settle();
  respond = (args) => args[1] === "view" ? out(JSON.stringify(page({ headRefOid: NEXT }))) : args[1] === "diff" ? new Promise(() => {}) : fakeGh(args);
  await press("Read this pull request again");
  fetched = NEXT;
  await press("Review with AI…");
  expect(problem()).toBe(`#42’s head is now ${NEXT.slice(0, 8)}, not ${HEAD.slice(0, 8)}, the one you read. Nothing was sent. Read it again, then review the new changes.`);
  expect(takeAiReviewRequest()).toBeNull();
});

it("offers no AI review while AI is off", async () => {
  mock.aiEnabled = false;
  await render();
  await act(async () => row$(42)!.click()); await settle();
  expect(container.querySelector('[aria-label="Pull request #42"] h3')?.textContent).toBe("#42 Change 42");
  expect(byText("Review with AI…")).toBeUndefined();
});

it("takes a finding to draft only with its pull request, in the repository it was reviewed in", async () => {
  await render();
  // From another repository: neither opened nor drafted.
  await act(async () => requestPullRequests({ number: 42, root: "/elsewhere", comment: { head: HEAD, path: "src/app.ts", line: 1, text: "Finding." } })); await settle();
  expect(text()).toContain("Pull request #42 belongs to another repository than the one shown here, so it was not opened.");
  expect(container.querySelector(".pr-composer")).toBeNull();
  // Without the repository it was reviewed in: opened, nothing drafted.
  await act(async () => requestPullRequests({ number: 42, comment: { head: HEAD, path: "src/app.ts", line: 1, text: "Finding." } })); await settle();
  expect(row$(42)!.getAttribute("aria-current")).toBe("true");
  expect(container.querySelector(".pr-composer")).toBeNull();
  await act(async () => row$(41)!.click()); await settle();
  // From this one: #42 opens on Files, with the finding drafted on its line.
  await act(async () => requestPullRequests({ number: 42, root: "/project", comment: { head: HEAD, path: "src/app.ts", line: 1, text: "Finding." } })); await settle();
  const tab = container.querySelector<HTMLButtonElement>('[role="tab"][data-tab="files"]');
  expect(tab?.getAttribute("aria-selected")).toBe("true");
  expect(container.querySelector<HTMLTextAreaElement>(".pr-composer textarea")?.value).toBe("Finding.");
  // Opening another pull request and coming back drafts nothing again.
  await act(async () => row$(41)!.click()); await settle();
  await act(async () => row$(42)!.click()); await settle();
  expect(container.querySelector(".pr-composer")).toBeNull();
});
