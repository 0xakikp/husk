// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CommitEntry, RepositorySnapshot } from "./client";
import type { PullRequestAdapter, PullRequestContext, RepositoryRules } from "./pullRequests";

/* Mocked provider and mocked Git: the adapter stands in for GitHub, and the
   folder's snapshot and last commit are fixtures. Nothing runs gh or Git.
   What these check is that nothing is created without the confirmation,
   that it creates exactly what the confirmation showed, and that a branch
   GitHub does not have as it is here is never proposed. */

const mock = vi.hoisted(() => ({ active: vi.fn(), invoke: vi.fn(), snapshot: vi.fn(), log: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("../connections/connectionModel", async (importOriginal) => ({ ...await importOriginal<typeof import("../connections/connectionModel")>(), readActiveGitHubAccount: mock.active }));
vi.mock("./client", async (importOriginal) => ({ ...await importOriginal<typeof import("./client")>(), repositorySnapshot: mock.snapshot, structuredLog: mock.log }));
import { PullRequestCreator, proposalProblem, resetPullRequestProposals } from "./PullRequestCreator";
import { providerFromRemote } from "./review";

const HEAD = "a".repeat(40), MOVED = "e".repeat(40);
const WORK = { host: "github.com", login: "fixture-work" };
const ASSIGNED = { host: "github.com", account: WORK, source: "repository" as const };
const provider = providerFromRemote("git@github.com:team/app.git", "origin", (host) => host === "github.com");
const snap = (more: Partial<RepositorySnapshot> = {}): RepositorySnapshot => ({
  repoRoot: "/project", branch: "feature/cache", detached: false, unborn: false, upstream: "origin/feature/cache", upstreamGone: false,
  ahead: 0, behind: 0, upstreamRemote: "origin", upstreamRef: "refs/heads/feature/cache", hasRemote: true, files: [], ...more,
});
const commit = (hash = HEAD): CommitEntry => ({ hash, shortHash: hash.slice(0, 7), subject: "Cache the index", authorName: "Fixture Dev", authorEmail: "dev@example.invalid", date: "2026-12-20", filesChanged: 1, insertions: 2, deletions: 0 });
const rules = (more: Partial<RepositoryRules> = {}): RepositoryRules => ({ permission: "write", methods: ["merge"], defaultMethod: null, archived: false, defaultBranch: "main", readAt: Date.now(), ...more });

let adapter: PullRequestAdapter & { rules: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> };
let container: HTMLDivElement, root: Root;
const closed = vi.fn(), created = vi.fn(), folderChanged = vi.fn();
beforeEach(() => {
  closed.mockReset(); created.mockReset(); folderChanged.mockReset();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  adapter = {
    noun: "pull request", list: vi.fn(), load: vi.fn(), checks: vi.fn(), diff: vi.fn(),
    rules: vi.fn(async () => rules()),
    create: vi.fn(async () => ({ outcome: "published" as const, said: "", number: 7 })),
  };
  mock.active.mockReset().mockResolvedValue({ host: "github.com", login: "fixture-personal", envToken: null });
  mock.invoke.mockReset().mockRejectedValue(new Error("no native command in this test"));
  mock.snapshot.mockReset().mockImplementation(async () => snap());
  mock.log.mockReset().mockImplementation(async () => [commit()]);
  resetPullRequestProposals();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

const settle = async () => { for (let index = 0; index < 8; index++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const render = async (snapshot = snap()) => {
  const context: PullRequestContext = { repoRoot: "/project", provider, account: ASSIGNED };
  await act(async () => root.render(<PullRequestCreator adapter={adapter} context={context} snapshot={snapshot} branch={snapshot.branch} draftKey={"/project\0feature/cache"} onClose={closed} onFolderChanged={folderChanged} onCreated={created} />));
  await settle();
  return context;
};
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.trim() === label || node.getAttribute("aria-label") === label);
const press = async (label: string) => { const node = button(label); expect(node, label).toBeDefined(); await act(async () => { node!.click(); }); await settle(); };
const type = async (selector: string, value: string) => {
  const element = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value); element.dispatchEvent(new Event("input", { bubbles: true })); });
  await settle();
};
const key = async (name: string) => { await act(async () => { (document.activeElement ?? container).dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })); }); await settle(); };

it("creates nothing until the person has read exactly what will be created", async () => {
  const context = await render();
  expect(container.querySelector<HTMLInputElement>(".pr-creator-base")!.value).toBe("main");
  expect(container.querySelector<HTMLInputElement>("[aria-label='Title']")!.value).toBe("Cache the index");
  expect(text()).toContain("Creates as fixture-work");
  await type("[aria-label='Description']", "Reads the index once.");
  await act(async () => { container.querySelector<HTMLInputElement>("input[type='checkbox']")!.click(); });
  await press("Continue…");
  expect(adapter.create).not.toHaveBeenCalled();
  const summary = container.querySelector(".pr-confirm")!.textContent ?? "";
  expect(summary).toContain("Create this draft pull request on team/app?");
  expect(summary).toMatch(/As\s*fixture-work on github\.com/);
  expect(summary).toContain("main");
  expect(summary).toContain(`feature/cache at ${HEAD.slice(0, 7)}`);
  expect(summary).toContain("Reads the index once.");
  expect(document.activeElement).toBe(container.querySelector(".pr-confirm"));
  await press("Create pull request");
  expect(adapter.create).toHaveBeenCalledTimes(1);
  expect(adapter.create).toHaveBeenCalledWith(context, WORK, { base: "main", head: "feature/cache", title: "Cache the index", body: "Reads the index once.", draft: true });
  expect(created).toHaveBeenCalledWith({ number: 7, note: "Pull request #7 was created as fixture-work." });
});

it("never proposes a branch GitHub does not have as it is here", async () => {
  const cases: [Partial<RepositorySnapshot>, string][] = [
    [{ unborn: true }, "no commits yet"],
    [{ detached: true }, "No branch is checked out"],
    [{ upstream: null, upstreamRemote: undefined, upstreamRef: undefined }, "is not on GitHub yet. Publish it to origin first"],
    [{ upstream: "fork/feature/cache", upstreamRemote: "fork" }, "not a branch of team/app"],
    [{ upstreamGone: true }, "is gone from origin"],
    [{ ahead: 2 }, "2 commits on feature/cache are not on origin yet. Push first"],
    [{ behind: 1 }, "has 1 commit that this folder does not. Pull first"],
  ];
  for (const [more, words] of cases) expect(proposalProblem(snap(more), provider)).toContain(words);
  expect(proposalProblem(snap(), provider)).toBeNull();
  await render(snap({ ahead: 1 }));
  expect(text()).toContain("1 commit on feature/cache is not on origin yet");
  expect(container.querySelector("[aria-label='Title']")).toBeNull();
  expect(button("Continue…")!.disabled).toBe(true);
  expect(mock.log).not.toHaveBeenCalled();
  expect(adapter.create).not.toHaveBeenCalled();
});

it("creates nothing when the branch moved after it was confirmed", async () => {
  await render();
  await press("Continue…");
  mock.log.mockImplementation(async () => [commit(MOVED)]);
  await press("Create pull request");
  expect(adapter.create).not.toHaveBeenCalled();
  expect(container.querySelector("[role='alert']")!.textContent).toBe("feature/cache moved since you confirmed it. Nothing was created. Read it again, then create the pull request.");
  // The workspace reads the folder again, so the form shows what is there now.
  expect(folderChanged).toHaveBeenCalledTimes(1);
  mock.log.mockImplementation(async () => [commit()]);
  mock.snapshot.mockImplementation(async () => snap({ ahead: 1 }));
  await press("Continue…");
  await press("Create pull request");
  expect(adapter.create).not.toHaveBeenCalled();
  expect(container.querySelector("[role='alert']")!.textContent).toContain("Push first");
  expect(created).not.toHaveBeenCalled();
});

it("offers nothing GitHub would refuse: a base it cannot name, the branch itself, an archived repository", async () => {
  await render();
  for (const [base, words] of [["a..b", "“a..b” is not a branch name Git allows."], ["feature/cache", "needs a base other than feature/cache itself"], ["", "Name the branch to propose feature/cache into."]]) {
    await type(".pr-creator-base", base);
    expect(text()).toContain(words);
    expect(button("Continue…")!.disabled).toBe(true);
  }
  await type(".pr-creator-base", "release/1");
  await type("[aria-label='Title']", "two\tcolumns");
  expect(button("Continue…")!.disabled).toBe(true);
  await type("[aria-label='Title']", "Ship it");
  expect(button("Continue…")!.disabled).toBe(false);
  await act(async () => root.unmount());
  root = createRoot(container);
  adapter.rules.mockResolvedValue(rules({ archived: true }));
  resetPullRequestProposals();
  await render();
  expect(text()).toContain("archived on GitHub, so it takes no new pull requests");
  expect(button("Continue…")!.disabled).toBe(true);
});

it("says when it cannot tell whether GitHub created it, and shows a refusal as nothing created", async () => {
  adapter.create.mockResolvedValueOnce({ outcome: "unknown", said: "The GitHub CLI said: “HTTP 502”", number: null });
  await render();
  await press("Continue…");
  await press("Create pull request");
  expect(container.querySelector("[role='alert']")!.textContent).toContain("Glyph could not tell whether GitHub created it. The GitHub CLI said: “HTTP 502” The list is being read again");
  expect(created).toHaveBeenCalledWith(null);
  adapter.create.mockRejectedValueOnce(new Error("GitHub did not accept it, so nothing was created. The GitHub CLI said: “already exists”"));
  await press("Continue…");
  await press("Create pull request");
  expect(container.querySelector("[role='alert']")!.textContent).toContain("so nothing was created");
  expect(created).toHaveBeenCalledTimes(1);
});

it("keeps the draft, steps back with Escape and closes without creating", async () => {
  await render();
  await type("[aria-label='Title']", "Cache the index, once");
  await press("Continue…");
  await key("Escape");
  expect(container.querySelector(".pr-confirm")).toBeNull();
  expect(closed).not.toHaveBeenCalled();
  await key("Escape");
  expect(closed).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
  root = createRoot(container);
  await render();
  expect(container.querySelector<HTMLInputElement>("[aria-label='Title']")!.value).toBe("Cache the index, once");
  expect(adapter.create).not.toHaveBeenCalled();
});
