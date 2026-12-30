// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PullRequestAdapter, PullRequestContext, PullRequestDetail, RepositoryRules } from "./pullRequests";

/* Mocked provider: the adapter below stands in for GitHub, and gh's active
   account is mocked. Nothing runs gh and nothing reaches GitHub. What these
   check is that nothing is published without the confirmation, and that it
   publishes exactly what the confirmation showed. */

const mock = vi.hoisted(() => ({ active: vi.fn(), invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("../connections/connectionModel", async (importOriginal) => ({ ...await importOriginal<typeof import("../connections/connectionModel")>(), readActiveGitHubAccount: mock.active }));
vi.mock("./GitDiffView", () => ({ GitDiffView: ({ title }: { title: string }) => <pre aria-label={title} /> }));
import { PullRequestView } from "./PullRequestView";
import { resetPullRequestDrafts } from "./PullRequestComposer";
import { providerFromRemote } from "./review";

const HEAD = "a".repeat(40), OLD = "d".repeat(40);
const WORK = { host: "github.com", login: "fixture-work" };
const ASSIGNED = { host: "github.com", account: WORK, source: "repository" as const };
const GH_ACTIVE = { host: "github.com", account: null, source: "gh-active" as const };
const provider = providerFromRemote("git@github.com:team/app.git", "origin", (host) => host === "github.com");
const DIFF = "diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1 +1 @@\n-old\n+new\n";

const detail = (more: Partial<PullRequestDetail> = {}): PullRequestDetail => ({
  number: 42, title: "Change 42", url: "https://github.com/team/app/pull/42", state: "open", draft: false,
  author: { login: "fixture-dev", bot: false }, head: "feature/42", base: "main", crossRepository: false, headOwner: "team",
  createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-12T10:00:00Z", decision: "review-required", labels: [],
  body: "Plain.", bodyLimited: false, headOid: HEAD, baseOid: "b".repeat(40), additions: 3, deletions: 1, changedFiles: 1,
  mergedAt: null, closedAt: null, mergedBy: null, assignees: [], milestone: null,
  files: { items: [{ path: "src/app.ts", additions: 3, deletions: 1, change: "modified" }], limited: false, total: 1 },
  commits: { items: [], limited: false, total: null }, reviewRequests: [{ kind: "user", login: "fixture-lead" }], latestReviews: [],
  reviews: { items: [], limited: false, total: null }, comments: { items: [], limited: false, total: null },
  mergeable: "mergeable", mergeStatus: "clean", autoMerge: null, maintainerCanModify: false, partial: null,
  account: ASSIGNED, readAt: Date.now(), ...more,
});
const rules = (more: Partial<RepositoryRules> = {}): RepositoryRules => ({ permission: "write", methods: ["merge", "squash", "rebase"], defaultMethod: null, archived: false, defaultBranch: "main", readAt: Date.now(), ...more });

let page: PullRequestDetail;
let adapter: PullRequestAdapter & { load: ReturnType<typeof vi.fn>; act: ReturnType<typeof vi.fn>; rules: ReturnType<typeof vi.fn>; diff: ReturnType<typeof vi.fn> };
let container: HTMLDivElement, root: Root;
const changed = vi.fn();
beforeEach(() => {
  changed.mockReset();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  page = detail();
  adapter = {
    noun: "pull request",
    list: vi.fn(),
    load: vi.fn(async () => page),
    checks: vi.fn(async () => ({ checks: [], requiredKnown: true, readAt: Date.now() })),
    diff: vi.fn(async () => ({ text: DIFF, limited: false, headOid: HEAD, readAt: Date.now() })),
    rules: vi.fn(async () => rules()),
    act: vi.fn(async () => ({ outcome: "published" as const, said: "" })),
  };
  mock.active.mockReset().mockResolvedValue({ host: "github.com", login: "fixture-personal", envToken: null });
  mock.invoke.mockReset().mockRejectedValue(new Error("no native command in this test"));
  resetPullRequestDrafts();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

const settle = async (ms = 0) => { for (let index = 0; index < 8; index++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); }); };
const render = async (account: PullRequestContext["account"] = ASSIGNED) => {
  const context: PullRequestContext = { repoRoot: "/project", provider, account };
  await act(async () => root.render(<PullRequestView adapter={adapter} context={context} number={42} repositoryKey="/project" localBranch="main" now={Date.now()} onBack={() => {}} onChanged={changed} />));
  await settle();
  return context;
};
const buttons = () => [...container.querySelectorAll<HTMLButtonElement>("button")];
const byText = (text: string) => buttons().find((node) => node.textContent?.trim() === text || node.getAttribute("aria-label") === text);
const press = async (text: string) => { const node = byText(text); expect(node, text).toBeDefined(); await act(async () => { node!.focus(); node!.click(); }); await settle(); };
const text = () => container.textContent ?? "";
const composer = () => container.querySelector<HTMLElement>(".pr-composer");
const field = () => composer()!.querySelector<HTMLTextAreaElement | HTMLInputElement>("textarea, input")!;
const type = async (value: string) => {
  const element = field();
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value); element.dispatchEvent(new Event("input", { bubbles: true })); });
  await settle();
};
const escape = async () => { await act(async () => { (document.activeElement ?? composer()!).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); }); await settle(); };

it("publishes a comment only after a confirmation that names the account, the pull request, its head and the exact text", async () => {
  const context = await render();
  await press("Review…");
  await settle(20);
  expect(document.activeElement).toBe(field());
  expect(composer()!.textContent).toContain("Publishes as fixture-work, assigned to this repository.");
  // The workspace's own account: gh's active account is not asked.
  expect(mock.active).not.toHaveBeenCalled();
  expect(byText("Continue…")!.disabled).toBe(true);
  const body = "Looks right.\n\n--approve $(touch x)";
  await type(body);
  await press("Continue…");
  expect(adapter.act).not.toHaveBeenCalled();
  const confirm = composer()!.textContent!;
  expect(confirm).toContain("Publish this comment on #42?");
  expect(confirm).toContain("Asfixture-work on github.com");
  expect(confirm).toContain("Onteam/app #42 · Change 42");
  expect(confirm).toContain("Headaaaaaaaa · as the page was read");
  expect(composer()!.querySelector(".pr-confirm-text")?.textContent).toBe(body);
  expect(document.activeElement).toBe(composer()!.querySelector(".pr-confirm"));
  await press("Publish comment");
  expect(adapter.act).toHaveBeenCalledTimes(1);
  expect(adapter.act).toHaveBeenCalledWith(context, { account: WORK, number: 42, headOid: HEAD }, { kind: "comment", body });
  expect(composer()).toBeNull();
  expect(text()).toContain("Your comment on #42 was published as fixture-work.");
  // Read again after publishing, and the list too.
  expect(adapter.load).toHaveBeenCalledTimes(2);
  expect(changed).toHaveBeenCalledTimes(1);
  // The draft is gone once published.
  await press("Review…");
  expect(field().value).toBe("");
});

it("never offers approving an account's own pull request, and keeps the draft when closed", async () => {
  mock.active.mockResolvedValue({ host: "github.com", login: "Fixture-Dev", envToken: null });
  await render(GH_ACTIVE);
  await press("Review…");
  expect(mock.active).toHaveBeenCalledWith("github.com");
  expect(composer()!.textContent).toContain("Publishes as Fixture-Dev, gh’s active account, not assigned.");
  const approve = byText("Approve")!;
  expect(approve.disabled).toBe(true);
  expect(approve.title).toContain("does not let an account approve its own pull request");
  expect(byText("Request changes")!.disabled).toBe(true);
  await type("Half written");
  await escape();
  expect(composer()).toBeNull();
  expect(document.activeElement).toBe(byText("Review…"));
  await press("Review…");
  expect(field().value).toBe("Half written");
  expect(adapter.act).not.toHaveBeenCalled();
});

it("publishes nothing as an account it cannot name", async () => {
  mock.active.mockResolvedValue({ host: "github.com", login: "fixture-personal", envToken: "GH_TOKEN" });
  await render(GH_ACTIVE);
  await press("Review…");
  await type("Anything");
  expect(composer()!.textContent).toContain("gh uses GH_TOKEN from the environment Glyph started in");
  expect(byText("Continue…")!.disabled).toBe(true);
  expect(adapter.rules).not.toHaveBeenCalled();
});

it("merges only with a method the repository allows, and says when GitHub may have merged it", async () => {
  adapter.rules.mockResolvedValue(rules({ methods: ["squash", "rebase"], defaultMethod: "rebase" }));
  const context = await render();
  await press("Merge…");
  expect(adapter.rules).toHaveBeenCalledWith(context, WORK, expect.anything());
  const radios = [...composer()!.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  expect(radios.map((node) => `${node.textContent}:${node.getAttribute("aria-checked")}`)).toEqual(["Squash and merge:false", "Rebase and merge:true"]);
  await press("Squash and merge");
  await press("Continue…");
  expect(composer()!.textContent).toContain("Squash and merge #42 into main?");
  expect(composer()!.textContent).toContain("GitHub merges it only while its head is aaaaaaaa");
  // Escape steps back from the confirmation; it never publishes.
  await escape();
  expect(byText("Continue…")).toBeDefined();
  await press("Continue…");
  adapter.act.mockResolvedValue({ outcome: "unknown", said: "The GitHub CLI said: “HTTP 502: Bad Gateway”" });
  await press("Squash and merge");
  expect(adapter.act).toHaveBeenCalledWith(context, { account: WORK, number: 42, headOid: HEAD }, { kind: "merge", method: "squash" });
  expect(composer()!.textContent).toContain("Glyph could not tell whether GitHub published it. The GitHub CLI said: “HTTP 502: Bad Gateway” The pull request is being read again");
  expect(adapter.load).toHaveBeenCalledTimes(2);
});

it("does not offer merging without write access or while the repository's rules block it", async () => {
  page = detail({ mergeStatus: "blocked" });
  await render();
  expect(byText("Merge…")).toBeUndefined();
  await act(async () => root.unmount());
  container.remove(); container = document.createElement("div"); document.body.append(container); root = createRoot(container);

  page = detail();
  adapter.rules.mockResolvedValue(rules({ permission: "read" }));
  await render();
  await press("Merge…");
  expect(composer()!.textContent).toContain("fixture-work has read access to this repository, which does not let it merge.");
  expect(composer()!.querySelectorAll('[role="radio"]')).toHaveLength(0);
  expect(byText("Continue…")!.disabled).toBe(true);
});

it("confirms on the head of the changes the person read, and keeps the draft when GitHub refuses", async () => {
  adapter.diff.mockResolvedValue({ text: DIFF, limited: false, headOid: OLD, readAt: Date.now() });
  adapter.act.mockRejectedValue(new Error("Pull request #42 changed since you read it: its head is now aaaaaaa, not ddddddd. Nothing was published. Read it again, then review the new changes."));
  const context = await render();
  for (const name of ["files", "discussion"]) await act(async () => container.querySelector<HTMLButtonElement>(`[data-tab="${name}"]`)!.click());
  await settle();
  await press("Comment…");
  await type("Ship it");
  await press("Continue…");
  expect(composer()!.textContent).toContain("Headdddddddd · the changes you read");
  await press("Publish comment");
  expect(adapter.act).toHaveBeenCalledWith(context, { account: WORK, number: 42, headOid: OLD }, { kind: "comment", body: "Ship it" });
  // Refused: nothing changed, so nothing is read again.
  expect(changed).not.toHaveBeenCalled();
  expect(composer()!.querySelector('[role="alert"]')?.textContent).toContain("changed since you read it");
  expect(field().value).toBe("Ship it");
});

it("requests reviews only from names written exactly", async () => {
  adapter.rules.mockResolvedValue(rules({ permission: "triage" }));
  const context = await render();
  await press("Request…");
  expect(composer()!.textContent).toContain("Already requested: fixture-lead.");
  await type("octo; rm -rf");
  expect(composer()!.textContent).toContain("“octo;” is not a GitHub login or an org/team name.");
  expect(byText("Continue…")!.disabled).toBe(true);
  await type("octo, @team/core Octo");
  await press("Continue…");
  expect(composer()!.textContent).toContain("Request reviews on #42 from octo and team/core?");
  await press("Request reviews");
  expect(adapter.act).toHaveBeenCalledWith(context, { account: WORK, number: 42, headOid: HEAD }, { kind: "request-reviewers", reviewers: ["octo", "team/core"] });
});

it("offers no actions on a pull request that is not open", async () => {
  page = detail({ state: "merged", mergeStatus: null });
  await render();
  expect(byText("Review…")).toBeUndefined();
  expect(byText("Request…")).toBeUndefined();
  expect(text()).toContain("Glyph publishes only what you confirm, as the account it names before you do.");
  expect(adapter.rules).not.toHaveBeenCalled();
});

it("offers Check out… on an open pull request, for the head that was read, and closes the composer for it", async () => {
  adapter.checkoutRef = (number: number) => `refs/pull/${number}/head`;
  await render();
  await press("Review…");
  expect(composer()).not.toBeNull();
  await press("Check out…");
  expect(container.querySelector("section[aria-label='Check out #42']")).not.toBeNull();
  expect(container.querySelector("section[aria-label='Review #42']")).toBeNull();
  // Reading the worktrees is local Git, which this test has none of: nothing is planned or run.
  expect(text()).toContain("Check out #42 in its own folder?");
  expect(byText("Check out")!.disabled).toBe(true);
  await act(async () => root.unmount());
  root = createRoot(container);
  page = detail({ state: "merged" });
  await render();
  expect(byText("Check out…")).toBeUndefined();
});
