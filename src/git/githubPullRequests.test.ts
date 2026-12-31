import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
import { githubPullRequests, listArguments, MAX_LIST } from "./githubPullRequests";
import type { PullRequestContext, PullRequestFilter } from "./pullRequests";
import { providerFromRemote } from "./review";

/* Mocked provider: these tests give the adapter the JSON gh 2.92.0 writes
   (from its --help and source). No gh runs, and nothing reaches GitHub. */

const isGitHub = (host: string) => host === "github.com" || host === "github.example.invalid";
const provider = providerFromRemote("git@github.com:team/app.git", "origin", isGitHub);
const GH_ACTIVE = { host: "github.com", account: null, source: "gh-active" as const };
const ASSIGNED = { host: "github.com", account: { host: "github.com", login: "fixture-work" }, source: "repository" as const };
const context = (account: PullRequestContext["account"] = GH_ACTIVE): PullRequestContext => ({ repoRoot: "/project", provider, account });
const out = (stdout = "", exit_code: number | null = 0, stderr = "", more: Partial<{ timed_out: boolean; truncated: boolean }> = {}) =>
  ({ stdout, stderr, exit_code, timed_out: false, truncated: false, account: null, ...more });
const HEAD = "a".repeat(40), BASE = "b".repeat(40);

const row = (number: number, more: Record<string, unknown> = {}) => ({
  number, title: `Change ${number}`, url: `https://github.com/team/app/pull/${number}`, state: "OPEN", isDraft: false,
  author: { is_bot: false, login: "fixture-dev", id: "U_1", name: "Fixture Developer" },
  headRefName: `feature/${number}`, baseRefName: "main", isCrossRepository: false, headRepositoryOwner: { id: "O_1", login: "team" },
  createdAt: "2026-12-01T10:00:00Z", updatedAt: `2026-12-${String(10 + (number % 10)).padStart(2, "0")}T10:00:00Z`,
  reviewDecision: "REVIEW_REQUIRED", labels: [{ id: "L1", name: "bug", description: "", color: "D73A4A" }],
  ...more,
});
const page = (more: Record<string, unknown> = {}) => ({
  ...row(42),
  body: "Why\r\n\r\nBecause.", headRefOid: HEAD, baseRefOid: BASE, additions: 12, deletions: 3, changedFiles: 2,
  closedAt: null, mergedAt: null, mergedBy: null,
  assignees: [{ id: "U_2", login: "fixture-lead", name: "Lead" }], milestone: { number: 3, title: "v2", description: "", dueOn: null },
  mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", maintainerCanModify: true, autoMergeRequest: null,
  files: [{ path: "src/app.ts", additions: 10, deletions: 3, changeType: "MODIFIED" }, { path: "docs/new.md", additions: 2, deletions: 0, changeType: "ADDED" }],
  commits: [{ oid: HEAD, messageHeadline: "Fix the parser", messageBody: "", committedDate: "2026-12-10T09:00:00Z", authoredDate: "2026-12-10T08:00:00Z", authors: [{ name: "Fixture Developer", email: "dev@example.test", id: "U_1", login: "fixture-dev" }, { name: "Pair Person", email: "pair@example.test", id: "", login: "" }] }],
  reviewRequests: [{ __typename: "User", login: "fixture-work" }, { __typename: "Team", name: "Reviewers", slug: "team/reviewers" }],
  latestReviews: [{ id: "R1", author: { login: "fixture-lead" }, authorAssociation: "MEMBER", body: "", submittedAt: "2026-12-11T09:00:00Z", includesCreatedEdit: false, reactionGroups: [], state: "CHANGES_REQUESTED", commit: { oid: HEAD } }],
  reviews: [{ id: "R1", author: { login: "fixture-lead" }, authorAssociation: "MEMBER", body: "Please add a test.", submittedAt: "2026-12-11T09:00:00Z", includesCreatedEdit: false, reactionGroups: [], state: "CHANGES_REQUESTED", commit: { oid: HEAD } }],
  comments: [{ id: "C1", author: { login: "fixture-dev" }, authorAssociation: "MEMBER", body: "Done.", createdAt: "2026-12-12T09:00:00Z", includesCreatedEdit: false, isMinimized: false, minimizedReason: "", reactionGroups: [], url: "https://github.com/team/app/pull/42#issuecomment-900", viewerDidAuthor: false }],
  ...more,
});
const check = (name: string, bucket: string, more: Record<string, unknown> = {}) => ({
  name, state: bucket === "pass" ? "SUCCESS" : bucket === "fail" ? "FAILURE" : "IN_PROGRESS", bucket, description: "", link: `https://github.com/team/app/actions/runs/1/job/${name.length}`,
  workflow: "CI", event: "pull_request", startedAt: "2026-12-12T09:00:00Z", completedAt: "0001-01-01T00:00:00Z", ...more,
});

type Request = { args: string[]; cwd: string | null; account: { host: string; login: string } | null; timeoutSecs: number | null };
const requests = (): Request[] => mock.invoke.mock.calls.map(([, request]) => request as Request);
const answer = (respond: (args: string[]) => ReturnType<typeof out>) => mock.invoke.mockImplementation(async (name: string, request: Request) => {
  expect(name).toBe("connection_gh_run");
  return respond(request.args);
});
const ALL: PullRequestFilter = { state: "open", involvement: "all" };

beforeEach(() => { mock.invoke.mockReset(); });

it("asks gh for exactly the list each filter means, always naming the repository", () => {
  const fields = "number,title,url,state,isDraft,author,headRefName,baseRefName,isCrossRepository,headRepositoryOwner,createdAt,updatedAt,reviewDecision,labels";
  const base = (state: string) => ["pr", "list", "--repo", "github.com/team/app", "--state", state, "--limit", "31", "--json", fields];
  expect(listArguments("github.com/team/app", ALL, 31)).toEqual(base("open"));
  expect(listArguments("github.com/team/app", { state: "draft", involvement: "all" }, 31)).toEqual([...base("open"), "--draft"]);
  expect(listArguments("github.com/team/app", { state: "merged", involvement: "authored" }, 31)).toEqual([...base("merged"), "--author", "@me"]);
  expect(listArguments("github.com/team/app", { state: "closed", involvement: "assigned" }, 31)).toEqual([...base("closed"), "--assignee", "@me"]);
  expect(listArguments("github.com/team/app", { state: "all", involvement: "review-requested" }, 31)).toEqual([...base("all"), "--search", "review-requested:@me"]);
  expect(listArguments("github.com/team/app", { state: "draft", involvement: "review-requested" }, 31)).toEqual([...base("open"), "--draft", "--search", "review-requested:@me"]);
});

it("lists pull requests, most recently updated first, and knows when there are more", async () => {
  answer(() => out(JSON.stringify([row(1), row(5), row(3), row(2)])));
  const result = await githubPullRequests.list(context(), ALL, 3);
  expect(requests()).toHaveLength(1);
  expect(requests()[0]).toMatchObject({ cwd: "/project", account: null, timeoutSecs: 45 });
  // One more than is shown is asked for.
  expect(requests()[0]!.args.slice(0, 8)).toEqual(["pr", "list", "--repo", "github.com/team/app", "--state", "open", "--limit", "4"]);
  // The fourth row only says there are more; the three shown are sorted.
  expect(result.items.map((item) => item.number)).toEqual([5, 3, 1]);
  expect(result.more).toBe(true);
  expect(result.filter).toBe(ALL);
  expect(result.account).toBe(GH_ACTIVE);
  expect(result.items[0]).toEqual({
    number: 5, title: "Change 5", url: "https://github.com/team/app/pull/5", state: "open", draft: false,
    author: { login: "fixture-dev", bot: false }, head: "feature/5", base: "main", crossRepository: false, headOwner: "team",
    createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-15T10:00:00Z", decision: "review-required", labels: [{ name: "bug", color: "#d73a4a" }],
  });
});

it("runs as the assigned account, and as gh's own choice when nothing is assigned", async () => {
  answer(() => out("[]"));
  await githubPullRequests.list(context(ASSIGNED), ALL, 30);
  await githubPullRequests.list(context(GH_ACTIVE), ALL, 30);
  expect(requests().map((request) => request.account)).toEqual([{ host: "github.com", login: "fixture-work" }, null]);
  expect((await githubPullRequests.list(context(ASSIGNED), ALL, 30)).account).toBe(ASSIGNED);
});

it("bounds the list it asks for", async () => {
  answer(() => out("[]"));
  await githubPullRequests.list(context(), ALL, 10_000);
  await githubPullRequests.list(context(), ALL, 0);
  await githubPullRequests.list(context(), ALL, 30.7);
  expect(requests().map((request) => request.args[7])).toEqual([String(MAX_LIST + 1), "2", "31"]);
  expect((await githubPullRequests.list(context(), ALL, 30))).toMatchObject({ items: [], more: false });
});

it("reads each row's fields on their own and never trusts their text", async () => {
  answer(() => out(JSON.stringify([
    row(7, {
      title: "Rename \u202Egnp.exe\u202C to image", url: "https://evil.example.test/team/app/pull/7", isDraft: true, state: "OPEN",
      author: { is_bot: true, login: "app/dependabot" }, isCrossRepository: true, headRepositoryOwner: { login: "someone-else" },
      headRefName: "patch\u200B-1", reviewDecision: "", createdAt: "0001-01-01T00:00:00Z", updatedAt: "nonsense",
      labels: [{ name: "ok", color: "zzzzzz" }, { name: 5 }, "label", { name: "x".repeat(200), color: "ABCDEF" }],
    }),
    row(8, { state: "MERGED", isDraft: true, author: null, url: "https://github.com/team/app/pull/8?tab=files", reviewDecision: "APPROVED", labels: null }),
    row(9, { state: "CLOSED", author: { login: "not a login" }, url: "https://github.com/team/app/pull/90", reviewDecision: "CHANGES_REQUESTED" }),
  ])));
  const { items } = await githubPullRequests.list(context(), ALL, 30);
  const byNumber = new Map(items.map((item) => [item.number, item]));
  expect(byNumber.get(7)).toMatchObject({
    title: "Rename \ufffdgnp.exe\ufffd to image", url: null, draft: true, state: "open",
    author: { login: "app/dependabot", bot: true }, crossRepository: true, headOwner: "someone-else",
    head: "patch\ufffd-1", decision: null, createdAt: null, updatedAt: null,
  });
  expect(byNumber.get(7)!.labels).toEqual([{ name: "ok", color: null }, { name: "x".repeat(60), color: "#abcdef" }]);
  // A merged pull request is not a draft, whatever the flag says.
  expect(byNumber.get(8)).toMatchObject({ state: "merged", draft: false, author: null, url: null, decision: "approved", labels: [] });
  // A link to another pull request's page is not this one's.
  expect(byNumber.get(9)).toMatchObject({ state: "closed", author: null, url: null, decision: "changes-requested" });
});

it("refuses a whole list that holds something that is not a pull request", async () => {
  for (const bad of [{ ...row(1), number: 0 }, { ...row(1), number: "1" }, { ...row(1), state: "LOCKED" }, { ...row(1), isDraft: "no" }, { ...row(1), headRefName: "" }, { ...row(1), baseRefName: null }, { ...row(1), title: 5 }, "row", null]) {
    answer(() => out(JSON.stringify([row(2), bad])));
    await expect(githubPullRequests.list(context(), ALL, 30)).rejects.toThrow("GitHub returned a pull request Glyph cannot read. Nothing was assumed.");
  }
  for (const text of ["{}", "\"text\"", "not json", "[1,"]) {
    answer(() => out(text));
    await expect(githubPullRequests.list(context(), ALL, 30)).rejects.toThrow(/in a form Glyph cannot read\. Nothing was assumed\./);
  }
});

it("says in its own words why GitHub could not be read, and assumes nothing", async () => {
  const fail = async (stderr: string, exit = 1, account: PullRequestContext["account"] = GH_ACTIVE) => {
    answer(() => out("", exit, stderr));
    return githubPullRequests.list(context(account), ALL, 30).then(() => "resolved", (error: Error) => error.message);
  };
  expect(await fail("To get started with GitHub CLI, please run:  gh auth login", 4)).toBe("GitHub needs a sign-in for this repository. Sign in with gh auth login, or choose an account for this repository in Source Control.");
  // gh's exit code 4 is "authentication required", whatever it printed.
  expect(await fail("", 4)).toBe("GitHub needs a sign-in for this repository. Sign in with gh auth login, or choose an account for this repository in Source Control.");
  expect(await fail("HTTP 401: Bad credentials", 1, ASSIGNED)).toBe("GitHub did not accept fixture-work for this repository. Check that account in Settings → Connections, or choose another in Source Control.");
  expect(await fail("HTTP 403: API rate limit exceeded for user ID 1.")).toBe("GitHub’s rate limit for this account was reached. Nothing was assumed; try again later.");
  expect(await fail("GraphQL: Could not resolve to a Repository with the name 'team/app'. (repository)"))
    .toBe("GitHub did not show this repository’s pull requests to this account: it does not exist, or the account cannot see it. The GitHub CLI said: “GraphQL: Could not resolve to a Repository with the name 'team/app'. (repository)”");
  // gh's own line is shown as plain text, bounded, with nothing hidden in it.
  const odd = await fail(`\n\nerror connecting\u202E to api\u0007 ${"x".repeat(400)}`);
  expect(odd).toMatch(/^Glyph could not read this repository’s pull requests from GitHub\. Check the network and this account’s access, then try again\. The GitHub CLI said: “error connecting\ufffd to api\ufffd x+”$/);
  expect(odd.length).toBeLessThan(420);
  expect(await fail("")).toBe("Glyph could not read this repository’s pull requests from GitHub. Check the network and this account’s access, then try again.");

  answer(() => out("", null, "", { timed_out: true }));
  await expect(githubPullRequests.list(context(), ALL, 30)).rejects.toThrow("GitHub did not answer in time. Nothing was assumed; try again.");
  answer(() => out("[", 0, "", { truncated: true }));
  await expect(githubPullRequests.list(context(), ALL, 30)).rejects.toThrow("GitHub returned more than Glyph reads at once. Narrow the list with a filter.");
  mock.invoke.mockRejectedValue("The GitHub CLI has no sign-in for fixture-work on github.com. Add it again in Settings → Connections, or choose another account. Nothing was sent to GitHub.");
  await expect(githubPullRequests.list(context(ASSIGNED), ALL, 30)).rejects.toThrow(/^The GitHub CLI has no sign-in for fixture-work on github\.com\./);
});

it("reads only GitHub repositories and stops when cancelled", async () => {
  const gitlab = providerFromRemote("git@gitlab.com:team/app.git", "origin", isGitHub);
  await expect(githubPullRequests.list({ ...context(), provider: gitlab }, ALL, 30)).rejects.toThrow("Glyph reads pull requests only from GitHub repositories.");
  await expect(githubPullRequests.load({ ...context(), provider: gitlab }, 1)).rejects.toThrow("Glyph reads pull requests only from GitHub repositories.");
  expect(mock.invoke).not.toHaveBeenCalled();
  for (const number of [0, -1, 1.5, Number.NaN, 2 ** 60]) {
    await expect(githubPullRequests.load(context(), number)).rejects.toThrow("That is not a pull request number.");
    await expect(githubPullRequests.checks(context(), number)).rejects.toThrow("That is not a pull request number.");
    await expect(githubPullRequests.diff(context(), number, null)).rejects.toThrow("That is not a pull request number.");
  }
  expect(mock.invoke).not.toHaveBeenCalled();
  const before = new AbortController(); before.abort();
  await expect(githubPullRequests.list(context(), ALL, 30, before.signal)).rejects.toThrow("The request was cancelled.");
  expect(mock.invoke).not.toHaveBeenCalled();
  // Cancelled while gh runs: its answer is not used.
  const during = new AbortController();
  answer(() => { during.abort(); return out(JSON.stringify([row(1)])); });
  await expect(githubPullRequests.list(context(), ALL, 30, during.signal)).rejects.toThrow("The request was cancelled.");
});

it("reads a pull request's page in one request", async () => {
  answer(() => out(JSON.stringify(page())));
  const before = Date.now();
  const result = await githubPullRequests.load(context(ASSIGNED), 42);
  expect(requests()).toHaveLength(1);
  expect(requests()[0]!.account).toEqual({ host: "github.com", login: "fixture-work" });
  expect(requests()[0]!.args.slice(0, 6)).toEqual(["pr", "view", "42", "--repo", "github.com/team/app", "--json"]);
  expect(requests()[0]!.args[6]!.split(",")).toEqual(expect.arrayContaining(["headRefOid", "mergeable", "mergeStateStatus", "files", "commits", "reviewRequests", "latestReviews", "reviews", "comments"]));
  expect(result).toMatchObject({
    number: 42, title: "Change 42", state: "open", draft: false, head: "feature/42", base: "main",
    body: "Why\n\nBecause.", bodyLimited: false, headOid: HEAD, baseOid: BASE, additions: 12, deletions: 3,
    mergedAt: null, closedAt: null, mergedBy: null, assignees: ["fixture-lead"], milestone: "v2",
    mergeable: "mergeable", mergeStatus: "blocked", autoMerge: null, maintainerCanModify: true, partial: null, account: ASSIGNED,
  });
  expect(result.readAt).toBeGreaterThanOrEqual(before);
  expect(result.files).toEqual({ items: [{ path: "src/app.ts", additions: 10, deletions: 3, change: "modified" }, { path: "docs/new.md", additions: 2, deletions: 0, change: "added" }], limited: false, total: 2 });
  // A login when there is one, else the commit's name; never an address.
  expect(result.commits).toEqual({ items: [{ oid: HEAD, headline: "Fix the parser", authors: ["fixture-dev", "Pair Person"], committedAt: "2026-12-10T09:00:00Z" }], limited: false, total: null });
  expect(JSON.stringify(result)).not.toMatch(/example\.test|@/);
  expect(result.reviewRequests).toEqual([{ kind: "user", login: "fixture-work" }, { kind: "team", name: "team/reviewers" }]);
  expect(result.latestReviews).toEqual([{ author: "fixture-lead", state: "changes-requested", body: "", submittedAt: "2026-12-11T09:00:00Z", commit: HEAD }]);
  expect(result.reviews).toEqual({ items: [{ author: "fixture-lead", state: "changes-requested", body: "Please add a test.", submittedAt: "2026-12-11T09:00:00Z", commit: HEAD }], limited: false, total: null });
  expect(result.comments).toEqual({ items: [{ author: "fixture-dev", body: "Done.", createdAt: "2026-12-12T09:00:00Z", url: "https://github.com/team/app/pull/42#issuecomment-900", minimized: false }], limited: false, total: null });
});

it("marks what the provider cut short, and drops what it cannot read", async () => {
  const many = <T,>(make: (index: number) => T) => Array.from({ length: 100 }, (_, index) => make(index));
  answer(() => out(JSON.stringify(page({
    body: "x".repeat(50_000), changedFiles: 250, mergedAt: "2026-12-13T09:00:00Z", closedAt: "2026-12-13T09:00:00Z", state: "MERGED",
    mergedBy: { is_bot: false, login: "fixture-lead", id: "U_2", name: "Lead" }, mergeable: "UNKNOWN", mergeStateStatus: "SOMETHING_NEW",
    autoMergeRequest: { mergeMethod: "SQUASH", enabledAt: "2026-12-12T09:00:00Z" }, maintainerCanModify: "yes", milestone: null, assignees: [{ login: "bad login" }, "x", { login: "ok-1" }],
    files: [...many((index) => ({ path: `src/f${index}.ts`, additions: 1, deletions: 0, changeType: "ADDED" })).slice(0, 96), { path: "../outside", additions: 1, deletions: 0 }, { path: "/abs", additions: 1, deletions: 0 }, { path: "a//b" }, { path: "ok/new-kind.bin", additions: -1, deletions: "2", changeType: "TYPE_CHANGED" }],
    commits: [{ oid: "short", messageHeadline: "skipped" }, { oid: BASE, messageHeadline: "Subject\u202E", committedDate: "0001-01-01T00:00:00Z", authors: [{ name: "", login: "" }, { name: 5 }] }],
    reviewRequests: [{ __typename: "Team", name: "Name only", slug: "" }, { __typename: "Bot", login: "app/review-bot" }, { __typename: "User", login: "" }, 7],
    latestReviews: [{ state: "APPROVED", author: null, body: 5, submittedAt: null, commit: {} }, { state: "MYSTERY", author: { login: "x" } }],
    reviews: many(() => ({ state: "COMMENTED", author: { login: "fixture-lead" }, body: "ok", submittedAt: "2026-12-11T09:00:00Z", commit: { oid: HEAD } })),
    comments: [{ author: { login: "fixture-dev" }, body: "left\u202Eright", createdAt: "2026-12-12T09:00:00Z", isMinimized: true, url: "https://github.com/team/app/pull/43#issuecomment-1" }, { author: {}, body: "b", url: "https://github.com/team/app/pull/42#issuecomment-1&x=<script>" }, "comment"],
  }))));
  const result = await githubPullRequests.load(context(), 42);
  expect(result.body).toHaveLength(40_000);
  expect(result.bodyLimited).toBe(true);
  expect(result).toMatchObject({ state: "merged", mergedAt: "2026-12-13T09:00:00Z", closedAt: "2026-12-13T09:00:00Z", mergedBy: { login: "fixture-lead", bot: false }, mergeable: "unknown", mergeStatus: null, autoMerge: "squash", maintainerCanModify: null, milestone: null, assignees: ["ok-1"] });
  // 100 rows came, so there may be more; 97 could be read, of 250 files.
  expect(result.files).toMatchObject({ limited: true, total: 250 });
  expect(result.files!.items).toHaveLength(97);
  expect(result.files!.items[96]).toEqual({ path: "ok/new-kind.bin", additions: 0, deletions: 0, change: null });
  expect(result.commits).toEqual({ items: [{ oid: BASE, headline: "Subject\ufffd", authors: [], committedAt: null }], limited: false, total: null });
  expect(result.reviewRequests).toEqual([{ kind: "team", name: "Name only" }, { kind: "user", login: "app/review-bot" }]);
  expect(result.latestReviews).toEqual([{ author: null, state: "approved", body: "", submittedAt: null, commit: null }]);
  expect(result.reviews).toMatchObject({ limited: true, total: null });
  expect(result.reviews!.items).toHaveLength(100);
  // A link to another pull request's page, or a malformed one, is dropped.
  expect(result.comments!.items).toEqual([
    { author: "fixture-dev", body: "left\ufffdright", createdAt: "2026-12-12T09:00:00Z", url: null, minimized: true },
    { author: null, body: "b", createdAt: null, url: null, minimized: false },
  ]);
});

it("shows the page with its parts unavailable when GitHub refuses the whole of it", async () => {
  const { files: _files, commits: _commits, reviewRequests: _requests, latestReviews: _latest, reviews: _reviews, comments: _comments, ...core } = page();
  answer((args) => args[6]!.includes("files") ? out("", 1, "GraphQL: Your token has not been granted the required scopes to execute this query.") : out(JSON.stringify(core)));
  const result = await githubPullRequests.load(context(), 42);
  expect(requests().map((request) => request.args[6]!.includes("comments"))).toEqual([true, false]);
  // Unavailable, not empty.
  expect(result).toMatchObject({ title: "Change 42", headOid: HEAD, mergeStatus: "blocked", files: null, commits: null, reviewRequests: null, latestReviews: null, reviews: null, comments: null });
  // The count the page gave stays, without the list.
  expect(result.changedFiles).toBe(2);
  expect(result.partial).toBe("GitHub did not return this pull request’s files, commits, reviews and comments, so they are shown as unavailable. The GitHub CLI said: “GraphQL: Your token has not been granted the required scopes to execute this query.”");

  mock.invoke.mockReset();
  answer((args) => args[6]!.includes("files") ? out("{", 0, "", { truncated: true }) : out(JSON.stringify(core)));
  expect((await githubPullRequests.load(context(), 42)).partial).toBe("This pull request’s files, commits, reviews and comments are more than Glyph reads at once, so they are shown as unavailable.");

  // A section that is not a list is unavailable too, without a second request.
  mock.invoke.mockReset();
  answer(() => out(JSON.stringify(page({ files: null, reviews: "none", comments: {} }))));
  const loose = await githubPullRequests.load(context(), 42);
  expect(requests()).toHaveLength(1);
  expect(loose).toMatchObject({ files: null, reviews: null, comments: null, partial: null });
  expect(loose.commits!.items).toHaveLength(1);
});

it("refuses a page it cannot stand behind", async () => {
  answer(() => out("", 1, "GraphQL: Could not resolve to a PullRequest with the number of 42. (repository.pullRequest)"));
  await expect(githubPullRequests.load(context(), 42)).rejects.toThrow(/^GitHub did not show pull request #42 to this account: it does not exist, or the account cannot see it\./);
  expect(requests()).toHaveLength(2);
  // Another pull request than the one asked for.
  answer(() => out(JSON.stringify(page({ number: 43, url: "https://github.com/team/app/pull/43" }))));
  await expect(githubPullRequests.load(context(), 42)).rejects.toThrow("GitHub answered with another pull request than the one asked for. Nothing was shown.");
  answer(() => out("{}"));
  await expect(githubPullRequests.load(context(), 42)).rejects.toThrow("GitHub returned a pull request Glyph cannot read. Nothing was assumed.");
  answer(() => out("<html>"));
  await expect(githubPullRequests.load(context(), 42)).rejects.toThrow("GitHub returned pull request #42 in a form Glyph cannot read. Nothing was assumed.");
  answer((args) => args[6]!.includes("files") ? out("", 1, "boom") : out("{", 0, "", { truncated: true }));
  await expect(githubPullRequests.load(context(), 42)).rejects.toThrow("GitHub returned more than Glyph reads at once for this pull request. Open it on GitHub instead.");
});

it("reads checks and which of them the base branch requires", async () => {
  answer((args) => args.includes("--required")
    ? out(JSON.stringify([check("build", "pass")]))
    : out(JSON.stringify([check("build", "pass", { completedAt: "2026-12-12T09:05:00Z" }), check("lint", "fail", { description: "2 errors\u202E", state: "ACTION_REQUIRED" }), check("deploy preview", "pending", { workflow: "", link: "http://insecure.example.test/x" }), check("external", "skipping", { link: "https://ci.example.test/job/9", state: "NEUTRAL" }), check("old", "cancel", { state: "CANCELLED", link: 5 })]), 8));
  const result = await githubPullRequests.checks(context(ASSIGNED), 42);
  expect(requests().map((request) => request.args)).toEqual([
    ["pr", "checks", "42", "--repo", "github.com/team/app", "--json", "name,state,bucket,description,link,workflow,startedAt,completedAt"],
    ["pr", "checks", "42", "--repo", "github.com/team/app", "--json", "name,state,bucket,description,link,workflow,startedAt,completedAt", "--required"],
  ]);
  expect(requests().every((request) => request.account?.login === "fixture-work")).toBe(true);
  expect(result.requiredKnown).toBe(true);
  expect(result.checks).toEqual([
    { name: "build", workflow: "CI", state: "success", bucket: "pass", description: "", link: "https://github.com/team/app/actions/runs/1/job/5", linkHost: "github.com", startedAt: "2026-12-12T09:00:00Z", completedAt: "2026-12-12T09:05:00Z", required: true },
    { name: "lint", workflow: "CI", state: "action required", bucket: "fail", description: "2 errors\ufffd", link: "https://github.com/team/app/actions/runs/1/job/4", linkHost: "github.com", startedAt: "2026-12-12T09:00:00Z", completedAt: null, required: false },
    { name: "deploy preview", workflow: "", state: "in progress", bucket: "pending", description: "", link: null, linkHost: null, startedAt: "2026-12-12T09:00:00Z", completedAt: null, required: false },
    { name: "external", workflow: "CI", state: "neutral", bucket: "skipping", description: "", link: "https://ci.example.test/job/9", linkHost: "ci.example.test", startedAt: "2026-12-12T09:00:00Z", completedAt: null, required: false },
    { name: "old", workflow: "CI", state: "cancelled", bucket: "cancel", description: "", link: null, linkHost: null, startedAt: "2026-12-12T09:00:00Z", completedAt: null, required: false },
  ]);
});

it("tells no checks from checks it could not read, and never guesses what is required", async () => {
  // gh's error for a pull request without checks is an answer: there are none.
  answer(() => out("", 1, "no checks reported on the 'feature/42' branch\n"));
  expect(await githubPullRequests.checks(context(), 42)).toMatchObject({ checks: [], requiredKnown: true });
  expect(requests()).toHaveLength(1);

  // None required is known; a failed read of them is not.
  mock.invoke.mockReset();
  answer((args) => args.includes("--required") ? out("", 1, "no required checks reported on the 'feature/42' branch") : out(JSON.stringify([check("build", "pass")])));
  expect(await githubPullRequests.checks(context(), 42)).toMatchObject({ requiredKnown: true, checks: [{ name: "build", required: false }] });
  for (const required of [out("", 1, "HTTP 502"), out("not json"), out("[", 0, "", { truncated: true }), out("", null, "", { timed_out: true }), out(JSON.stringify([{ name: "build", bucket: "new-bucket" }]))]) {
    mock.invoke.mockReset();
    answer((args) => args.includes("--required") ? required : out(JSON.stringify([check("build", "pass")])));
    expect(await githubPullRequests.checks(context(), 42)).toMatchObject({ requiredKnown: false, checks: [{ name: "build", required: null }] });
  }
  // A check with the same name in another workflow is not the required one.
  mock.invoke.mockReset();
  answer((args) => args.includes("--required") ? out(JSON.stringify([check("test", "pass", { workflow: "CI" })])) : out(JSON.stringify([check("test", "pass", { workflow: "CI" }), check("test", "fail", { workflow: "Nightly" })])));
  expect((await githubPullRequests.checks(context(), 42)).checks.map((item) => item.required)).toEqual([true, false]);

  // Anything else is a failure to read, never "no checks".
  for (const [response, message] of [
    [out("", 1, "HTTP 502: Bad Gateway"), /^Glyph could not read the checks of pull request #42 from GitHub\./],
    [out("", 0, ""), /^Glyph could not read the checks of pull request #42 from GitHub\./],
    // Only gh's own sentence means there are none.
    [out("", 1, "error fetching checks: no checks endpoint answered"), /^Glyph could not read the checks of pull request #42 from GitHub\./],
    [out("not json", 0), /GitHub returned the checks in a form Glyph cannot read/],
    [out(JSON.stringify([{ name: "build", bucket: "pass" }, { name: "", bucket: "pass" }])), /GitHub returned a check Glyph cannot read/],
    [out(JSON.stringify([{ name: "build", bucket: "success" }])), /GitHub returned a check Glyph cannot read/],
    [out("[", 0, "", { truncated: true }), /more checks than Glyph reads at once/],
  ] as const) {
    mock.invoke.mockReset();
    answer(() => response);
    await expect(githubPullRequests.checks(context(), 42)).rejects.toThrow(message);
  }
});

it("reads the changes as one diff and says when it was cut short", async () => {
  const text = "diff --git a/src/app.ts b/src/app.ts\r\n--- a/src/app.ts\r\n+++ b/src/app.ts\r\n@@ -1 +1 @@\r\n-old\r\n+new\r\n";
  answer((args) => args[1] === "view" ? out(JSON.stringify({ headRefOid: HEAD })) : out(text));
  const result = await githubPullRequests.diff(context(ASSIGNED), 42, HEAD);
  expect(requests()[0]).toMatchObject({ args: ["pr", "diff", "42", "--repo", "github.com/team/app", "--color", "never"], account: { login: "fixture-work" } });
  // The head is read again after, as the same account (Phase 12 audit).
  expect(requests()[1]).toMatchObject({ args: ["pr", "view", "42", "--repo", "github.com/team/app", "--json", "headRefOid"], account: { login: "fixture-work" } });
  expect(result).toMatchObject({ text: text.replace(/\r\n/g, "\n"), limited: false, headOid: HEAD });
  // Pushed to while it was read: not shown as the head that was read.
  answer((args) => args[1] === "view" ? out(JSON.stringify({ headRefOid: "b".repeat(40) })) : out(text));
  await expect(githubPullRequests.diff(context(ASSIGNED), 42, HEAD)).rejects.toThrow(/changed while Glyph read its changes/);
  answer((args) => args[1] === "view" ? out("", 1, "HTTP 502") : out(text));
  await expect(githubPullRequests.diff(context(ASSIGNED), 42, HEAD)).rejects.toThrow(/could not read the head of pull request #42/);
  answer(() => out(text, 0, "", { truncated: true }));
  expect((await githubPullRequests.diff(context(), 42, null)).limited).toBe(true);
  answer(() => out("x".repeat(1_000_050)));
  expect(await githubPullRequests.diff(context(), 42, null)).toMatchObject({ limited: true, text: expect.any(String) });
  answer(() => out("", 1, "HTTP 406: Sorry, the diff exceeded the maximum number of lines (20000)"));
  await expect(githubPullRequests.diff(context(), 42, null)).rejects.toThrow(/^Glyph could not read the changes of pull request #42 from GitHub\..*The GitHub CLI said: “HTTP 406: Sorry, the diff exceeded the maximum number of lines \(20000\)”$/);
});

// ── Acting (PHASE10B §14) ──────────────────────────────────────────────────

const WORK = { host: "github.com", login: "fixture-work" };

it("reads what the publishing account may do in the repository, as that account", async () => {
  mock.invoke.mockReset().mockResolvedValue(out(JSON.stringify({ viewerPermission: "WRITE", mergeCommitAllowed: false, squashMergeAllowed: true, rebaseMergeAllowed: true, viewerDefaultMergeMethod: "REBASE", isArchived: false, defaultBranchRef: { name: "main" } })));
  const rules = await githubPullRequests.rules!(context(), WORK);
  expect(mock.invoke).toHaveBeenCalledTimes(1);
  const [name, request] = mock.invoke.mock.calls[0];
  expect(name).toBe("connection_gh_run");
  // Named account even when the workspace reads as gh's active one.
  expect(request).toMatchObject({ args: ["repo", "view", "github.com/team/app", "--json", "viewerPermission,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed,viewerDefaultMergeMethod,isArchived,defaultBranchRef"], cwd: "/project", account: WORK });
  expect(rules).toMatchObject({ permission: "write", methods: ["squash", "rebase"], defaultMethod: "rebase", archived: false, defaultBranch: "main" });

  mock.invoke.mockReset().mockResolvedValue(out(JSON.stringify({ viewerPermission: "constructor", mergeCommitAllowed: "yes", squashMergeAllowed: true, rebaseMergeAllowed: false, viewerDefaultMergeMethod: "MERGE", isArchived: true, defaultBranchRef: { name: "--force" } })));
  // Unknown words are unknown; a default the repository refuses is dropped.
  // A default branch that could read as an option is not one.
  expect(await githubPullRequests.rules!(context(), WORK)).toMatchObject({ permission: null, methods: ["squash"], defaultMethod: null, archived: true, defaultBranch: null });

  mock.invoke.mockReset().mockResolvedValue(out("", 4, "HTTP 401: Bad credentials"));
  await expect(githubPullRequests.rules!(context(), WORK)).rejects.toThrow("GitHub did not accept fixture-work for this repository.");
  mock.invoke.mockReset().mockResolvedValue(out("", 1, "HTTP 404: Not Found"));
  await expect(githubPullRequests.rules!(context(), WORK)).rejects.toThrow("Glyph could not read what fixture-work may do in this repository. The GitHub CLI said: “HTTP 404: Not Found”");
  mock.invoke.mockReset();
  await expect(githubPullRequests.rules!(context(), { host: "github.example.invalid", login: "fixture-work" })).rejects.toThrow("another host");
  expect(mock.invoke).not.toHaveBeenCalled();
});

it("sends one confirmed action as typed fields, as the named account, at the reviewed head", async () => {
  mock.invoke.mockReset().mockResolvedValue({ ...out("https://github.com/team/app/pull/42#issuecomment-1"), account: WORK });
  const result = await githubPullRequests.act!(context(ASSIGNED), { account: WORK, number: 42, headOid: HEAD }, { kind: "comment", body: "--approve\n$(no)" });
  expect(result).toEqual({ outcome: "published", said: "" });
  expect(mock.invoke).toHaveBeenCalledTimes(1);
  expect(mock.invoke.mock.calls[0]).toEqual(["connection_gh_pr_act", { request: { account: WORK, repository: "team/app", number: 42, headOid: HEAD, action: { kind: "comment", body: "--approve\n$(no)" } } }]);
});

describe("conversations on the code (PHASE10B §17)", () => {
  const thread = (id: string, more: Record<string, unknown> = {}) => ({
    id, isResolved: false, isOutdated: false, path: "src/app.ts", line: 12, originalLine: 11, startLine: null, diffSide: "RIGHT", resolvedBy: null,
    comments: { totalCount: 2, nodes: [
      { author: { login: "fixture-lead" }, body: "Why this?", createdAt: "2026-12-12T09:00:00Z", url: "https://github.com/team/app/pull/42#discussion_r1", isMinimized: false, originalCommit: { oid: HEAD } },
      { author: { login: "fixture-dev" }, body: "Because.", createdAt: "2026-12-12T10:00:00Z", url: "https://evil.example.test/x#discussion_r2", isMinimized: true, originalCommit: null },
    ] },
    ...more,
  });
  const answerThreads = (pull: unknown) => mock.invoke.mockResolvedValue(out(JSON.stringify({ data: { repository: { pullRequest: pull } } })));

  it("reads them with the fixed native query, as the workspace's account, and drops what it cannot name", async () => {
    answerThreads({ number: 42, headRefOid: HEAD, reviewThreads: { totalCount: 4, nodes: [
      thread("PRRT_1"),
      thread("PRRT_2", { isResolved: true, isOutdated: true, line: null, diffSide: "LEFT", resolvedBy: { login: "fixture-lead" }, startLine: 9 }),
      thread("not an id!"), thread("PRRT_4", { path: "../outside" }), thread("PRRT_5", { diffSide: "BOTH" }),
    ] } });
    const result = await githubPullRequests.threads!(context(ASSIGNED), 42);
    expect(mock.invoke.mock.calls).toEqual([["connection_gh_pr_threads", { request: { account: WORK, host: "github.com", repository: "team/app", number: 42 } }]]);
    expect(result).toMatchObject({ headOid: HEAD, total: 4, limited: true });
    expect(result.threads.map((item) => item.id)).toEqual(["PRRT_1", "PRRT_2"]);
    expect(result.threads[0]).toEqual({
      id: "PRRT_1", path: "src/app.ts", line: 12, originalLine: 11, startLine: null, side: "RIGHT", resolved: false, outdated: false, resolvedBy: null,
      comments: { total: 2, limited: false, items: [
        { author: "fixture-lead", body: "Why this?", createdAt: "2026-12-12T09:00:00Z", url: "https://github.com/team/app/pull/42#discussion_r1", minimized: false, commit: HEAD },
        // A link elsewhere is dropped; the text stays.
        { author: "fixture-dev", body: "Because.", createdAt: "2026-12-12T10:00:00Z", url: null, minimized: true, commit: null },
      ] },
    });
    expect(result.threads[1]).toMatchObject({ line: null, startLine: 9, side: "LEFT", resolved: true, outdated: true, resolvedBy: "fixture-lead" });
    mock.invoke.mockClear();
    await githubPullRequests.threads!(context(GH_ACTIVE), 42);
    expect(mock.invoke.mock.calls[0]).toEqual(["connection_gh_pr_threads", { request: { account: null, host: "github.com", repository: "team/app", number: 42 } }]);
  });

  it("refuses an answer about another pull request, or one it cannot read, and assumes nothing", async () => {
    answerThreads({ number: 43, headRefOid: HEAD, reviewThreads: { totalCount: 0, nodes: [] } });
    await expect(githubPullRequests.threads!(context(), 42)).rejects.toThrow("another pull request");
    answerThreads(null);
    await expect(githubPullRequests.threads!(context(), 42)).rejects.toThrow("cannot read");
    mock.invoke.mockResolvedValue(out("", 1, "HTTP 404: Not Found"));
    await expect(githubPullRequests.threads!(context(), 42)).rejects.toThrow("did not show the conversations on pull request #42");
    mock.invoke.mockResolvedValue(out("{", 0, "", { truncated: true }));
    await expect(githubPullRequests.threads!(context(), 42)).rejects.toThrow("more than Glyph reads at once");
    mock.invoke.mockRejectedValue("The GitHub CLI is not installed. Nothing was run.");
    await expect(githubPullRequests.threads!(context(), 42)).rejects.toThrow("not installed");
  });

  it("sends a reply, a resolution and a comment on a line as typed fields", async () => {
    mock.invoke.mockReset().mockResolvedValue({ ...out("{}"), account: WORK });
    const seen = { id: "PRRT_1", comments: 2, resolved: false };
    await githubPullRequests.act!(context(ASSIGNED), { account: WORK, number: 42, headOid: HEAD }, { kind: "reply", thread: seen, body: "--web" });
    await githubPullRequests.act!(context(ASSIGNED), { account: WORK, number: 42, headOid: HEAD }, { kind: "resolve", thread: seen });
    await githubPullRequests.act!(context(ASSIGNED), { account: WORK, number: 42, headOid: HEAD }, { kind: "line-comment", path: "src/app.ts", line: 12, side: "RIGHT", body: "Fine." });
    expect(mock.invoke.mock.calls.map(([name, request]) => [name, (request as { request: { action: unknown } }).request.action])).toEqual([
      ["connection_gh_pr_act", { kind: "reply", thread: seen, body: "--web" }],
      ["connection_gh_pr_act", { kind: "resolve", thread: seen }],
      ["connection_gh_pr_act", { kind: "line-comment", path: "src/app.ts", line: 12, side: "RIGHT", body: "Fine." }],
    ]);
  });
});

it("says when GitHub may have published it, and throws only when nothing was", async () => {
  const send = (reply: unknown) => {
    mock.invoke.mockReset().mockImplementation(async () => { if (reply instanceof Error || typeof reply === "string") throw reply; return reply; });
    return githubPullRequests.act!(context(ASSIGNED), { account: WORK, number: 42, headOid: HEAD }, { kind: "merge", method: "squash" });
  };
  expect(await send(out("", null, "", { timed_out: true }))).toEqual({ outcome: "unknown", said: "" });
  expect(await send(out("", null, "pipe closed"))).toEqual({ outcome: "unknown", said: "The GitHub CLI said: “pipe closed”" });
  expect(await send(out("", 1, "HTTP 502: Bad Gateway"))).toEqual({ outcome: "unknown", said: "The GitHub CLI said: “HTTP 502: Bad Gateway”" });
  // Go's HTTP client after the request went out (Phase 12 audit).
  for (const said of ['Post "https://api.github.com/graphql": EOF', "http2: client connection lost", "http2: server sent GOAWAY and closed the connection",
    "context deadline exceeded (Client.Timeout exceeded while awaiting headers)", "net/http: request canceled", "read tcp: use of closed network connection"]) {
    expect((await send(out("", 1, said))).outcome).toBe("unknown");
  }
  await expect(send(out("", 1, "GraphQL: Head branch was modified. Review and try the merge again."))).rejects.toThrow("GitHub did not accept it, so nothing was published. The GitHub CLI said: “GraphQL: Head branch was modified. Review and try the merge again.”");
  // The native side's refusals are its own words.
  await expect(send("Pull request #42 changed since you read it: its head is now fffffff, not aaaaaaa. Nothing was published. Read it again, then review the new changes.")).rejects.toThrow("changed since you read it");
  await expect(send(new Error(""))).rejects.toThrow("Glyph could not run the GitHub CLI. Nothing was published.");
});

it("refuses before the native command when it cannot name the target exactly", async () => {
  mock.invoke.mockReset();
  const act = (target: { account: { host: string; login: string }; number: number; headOid: string }) => githubPullRequests.act!(context(ASSIGNED), target, { kind: "approve", body: "" });
  await expect(act({ account: { host: "github.example.invalid", login: "fixture-work" }, number: 42, headOid: HEAD })).rejects.toThrow("Nothing was published.");
  await expect(act({ account: WORK, number: 0, headOid: HEAD })).rejects.toThrow("not a pull request number");
  await expect(act({ account: WORK, number: 42, headOid: "abc" })).rejects.toThrow("head commit");
  expect(mock.invoke).not.toHaveBeenCalled();
});

it("names where GitHub keeps a pull request's head, and only for a pull request number", () => {
  expect(githubPullRequests.checkoutRef!(7)).toBe("refs/pull/7/head");
  for (const bad of [0, -1, 1.5, Number.NaN]) expect(() => githubPullRequests.checkoutRef!(bad)).toThrow("not a pull request number");
});

describe("creating a pull request (PHASE10B §15)", () => {
  const proposal = { base: "main", head: "feature/cache", title: "  Cache the index  ", body: "--draft\n$(no)", draft: true };

  it("asks the native command with typed fields only, as the named account, and opens the number gh printed", async () => {
    mock.invoke.mockReset().mockResolvedValue(out("https://github.com/team/app/pull/43\n"));
    const created = await githubPullRequests.create!(context(), WORK, proposal);
    expect(mock.invoke.mock.calls).toEqual([["connection_gh_pr_create", { request: { account: WORK, repository: "team/app", base: "main", head: "feature/cache", title: "Cache the index", body: "--draft\n$(no)", draft: true } }]]);
    expect(created).toEqual({ outcome: "published", said: "", number: 43 });
    // An address for another repository is no number of this one.
    mock.invoke.mockReset().mockResolvedValue(out("https://github.com/elsewhere/app/pull/9\n"));
    expect((await githubPullRequests.create!(context(), WORK, proposal)).number).toBeNull();
    // Nor is anything after the number.
    for (const tail of ["9/files", "9#top", "9x", ""]) {
      mock.invoke.mockReset().mockResolvedValue(out(`https://github.com/team/app/pull/${tail}\n`));
      expect((await githubPullRequests.create!(context(), WORK, proposal)).number).toBeNull();
    }
  });

  it("says it cannot tell when GitHub may have created it, and throws when GitHub refused", async () => {
    mock.invoke.mockReset().mockResolvedValue(out("", null, "", { timed_out: true }));
    expect(await githubPullRequests.create!(context(), WORK, proposal)).toMatchObject({ outcome: "unknown", number: null });
    mock.invoke.mockReset().mockResolvedValue(out("", 1, "HTTP 502: Bad Gateway"));
    expect((await githubPullRequests.create!(context(), WORK, proposal)).outcome).toBe("unknown");
    mock.invoke.mockReset().mockResolvedValue(out("", 1, "a pull request for branch \"feature/cache\" into branch \"main\" already exists"));
    await expect(githubPullRequests.create!(context(), WORK, proposal)).rejects.toThrow("GitHub did not accept it, so nothing was created. The GitHub CLI said:");
  });

  it("sends nothing for another host, unnameable branches or a title GitHub would not take", async () => {
    mock.invoke.mockReset();
    await expect(githubPullRequests.create!(context(), { host: "github.example.test", login: "fixture-work" }, proposal)).rejects.toThrow("Nothing was created");
    for (const bad of [{ head: "-draft" }, { head: "main" }, { base: "a..b" }, { title: " " }, { title: "two\nlines" }, { title: "t".repeat(257) }, { body: "\u0000" }]) {
      await expect(githubPullRequests.create!(context(), WORK, { ...proposal, ...bad })).rejects.toThrow("Nothing was created");
    }
    expect(mock.invoke).not.toHaveBeenCalled();
  });
});
