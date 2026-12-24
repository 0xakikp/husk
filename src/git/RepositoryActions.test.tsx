// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ branches: vi.fn(), remotes: vi.fn(), stashes: vi.fn(), create: vi.fn(), switch: vi.fn(), publish: vi.fn(), upstream: vi.fn(), save: vi.fn(), inspect: vi.fn(), apply: vi.fn(), defaults: vi.fn(), common: vi.fn(), checkName: vi.fn(), identities: vi.fn(), pushAccount: vi.fn() }));
vi.mock("./workspaceActions", () => ({ listBranches: mock.branches, listRemotes: mock.remotes, listStashes: mock.stashes, createBranch: mock.create, switchBranch: mock.switch, publishBranch: mock.publish, setBranchUpstream: mock.upstream, saveStash: mock.save, inspectStash: mock.inspect, applyStash: mock.apply, displayRemoteUrl: (url: string) => url, recordedDefaultBranches: mock.defaults, checkBranchName: mock.checkName }));
vi.mock("./client", async (original) => ({ ...await original<typeof import("./client")>(), repositoryCommonDir: mock.common }));
vi.mock("./repositoryIdentities", async (original) => ({ ...await original<typeof import("./repositoryIdentities")>(), readRepositoryIdentities: mock.identities, checkPushAccount: mock.pushAccount }));
import { RepositoryActions, type RepositoryActionsProps } from "./RepositoryActions";
import { namedBranches } from "./publishGuard";
import type { RepositorySnapshot } from "./client";
const clean: RepositorySnapshot = { repoRoot: "/repo", branch: "main", unborn: false, detached: false, upstream: null, upstreamGone: false, ahead: 0, behind: 0, hasRemote: true, files: [] };
const branch = (name: string, worktreePath: string | null = null) => ({ ref: `refs/heads/${name}`, name, oid: "a".repeat(40), kind: "local", upstream: null, worktreePath });
const stash = { oid: "b".repeat(40), selector: "stash@{0}", subject: "Saved work", date: "2026-11-07" };
let host: HTMLDivElement; let root: Root; let snapshot: RepositorySnapshot; let clone = 0;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks(); snapshot = { ...clean };
  mock.branches.mockReset().mockResolvedValue([branch("main", "/repo"), branch("feature"), branch("elsewhere", "/other-worktree")]);
  mock.remotes.mockReset().mockResolvedValue([{ name: "origin", fetchUrls: ["https://example.test/repo"], pushUrls: ["https://example.test/repo"] }]);
  mock.stashes.mockReset().mockResolvedValue([stash]); mock.inspect.mockReset().mockResolvedValue("+restored content");
  for (const fn of [mock.create, mock.switch, mock.publish, mock.upstream, mock.save, mock.apply]) fn.mockReset().mockResolvedValue("");
  // Each test gets its own repository, so branches named in one never ask in another.
  mock.defaults.mockReset().mockResolvedValue(new Map()); mock.common.mockReset().mockResolvedValue(`/repo/.git#${++clone}`); mock.checkName.mockReset().mockResolvedValue(undefined);
  mock.identities.mockReset().mockImplementation(async (repoRoot: string) => ({ repoRoot, key: null, keyRemoteName: null, otherRemotes: true, transport: null, active: [] }));
  mock.pushAccount.mockReset().mockResolvedValue(null);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = async (kind: RepositoryActionsProps["kind"]) => { await act(async () => root.render(<RepositoryActions snapshot={snapshot} kind={kind} onClose={() => {}} onChanged={() => {}} runAction={async (_label, action, after) => { await action(snapshot); after?.(); }} />)); };
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === text)!;
const change = async (selector: string, value: string) => { const node = host.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!; await act(async () => {
  Object.getOwnPropertyDescriptor(node.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(node, value);
  node.dispatchEvent(new Event(node.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
}); };
it("requires reviewed destination approval and clears it when destination changes", async () => {
  await render("publish"); expect(mock.publish).not.toHaveBeenCalled(); expect(button("Publish branch").disabled).toBe(true);
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await change('[aria-label="Publish destination branch"]', "feature/review"); expect(button("Publish branch").disabled).toBe(true);
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await act(async () => button("Publish branch").click());
  expect(mock.publish).toHaveBeenCalledWith({ branch: "main", remote: "origin", destination: "feature/review", expectedPushUrls: ["https://example.test/repo"] }, "/repo");
});
it("blocks branch switching with worktree changes and labels other-worktree branches", async () => {
  snapshot = { ...clean, files: [{ path: "a", index: " ", work: "M", staged: false, unstaged: true, conflicted: false }] }; await render("branches");
  const select = host.querySelector<HTMLSelectElement>('[aria-label="Switch local branch"]')!;
  expect(select.disabled).toBe(true); expect([...select.options].find((option) => option.value.endsWith("elsewhere"))?.disabled).toBe(true);
  expect(mock.switch).not.toHaveBeenCalled();
});
it("creates a branch only after explicit form submission", async () => {
  await render("branches"); await change('[aria-label="New branch name"]', "feature/new"); expect(mock.create).not.toHaveBeenCalled();
  await act(async () => button("Create & switch").click()); expect(mock.create).toHaveBeenCalledWith("feature/new", "/repo", undefined);
});
it("inspects a stash before applying its stable OID and keeps the saved copy", async () => {
  await render("stash"); await act(async () => host.querySelector<HTMLButtonElement>('.git-stash-list button')!.click());
  expect(mock.inspect).toHaveBeenCalledWith(stash.oid, "/repo"); expect(mock.apply).not.toHaveBeenCalled();
  expect(host.textContent).toContain("stash is kept"); await act(async () => button("Apply & keep stash").click());
  expect(mock.apply).toHaveBeenCalledWith(stash.oid, "/repo");
});
it("keeps reads failing visibly disabled until an explicit retry succeeds", async () => {
  mock.remotes.mockRejectedValueOnce(new Error("Cannot read remotes")); await render("publish");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Cannot read remotes"); expect(button("Publish branch").disabled).toBe(true);
  await act(async () => button("Refresh list").click()); expect(host.querySelector('[role="alert"]')).toBeNull();
});
it("prevents repeated publish submissions while a request is pending", async () => {
  let finish!: () => void; mock.publish.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
  await render("publish"); await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await act(async () => { button("Publish branch").click(); button("Publish branch").click(); });
  expect(mock.publish).toHaveBeenCalledTimes(1); await act(async () => finish());
});
const guard = () => host.querySelector<HTMLElement>('[aria-label="Ask before publishing"]')!;
const review = () => host.querySelector<HTMLElement>(".git-action-review")!;
it("warns and relabels publishing to the remote's recorded default branch only", async () => {
  mock.defaults.mockResolvedValue(new Map([["origin", "main"]])); await render("publish");
  expect(review().textContent).toContain("main is origin's default branch, as this clone recorded it (refs/remotes/origin/HEAD). Publishing adds this branch's commits to it.");
  expect(button("Publish to main")).toBeDefined(); expect(button("Publish branch")).toBeUndefined();
  expect(guard().textContent).toContain("origin's default branch, as recorded in refs/remotes/origin/HEAD"); expect(guard().textContent).not.toContain("no record");
  expect(button("Ask before publishing to main")).toBeUndefined();
  await change('[aria-label="Publish destination branch"]', "feature/review");
  expect(review().textContent).not.toContain("default branch"); expect(button("Publish branch")).toBeDefined();
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await act(async () => button("Publish branch").click());
  expect(mock.publish).toHaveBeenCalledWith(expect.objectContaining({ destination: "feature/review" }), "/repo");
});
it("says the default is unknown, and asks about a branch named for this repository until it is removed", async () => {
  await render("publish");
  expect(guard().textContent).toContain("This clone has no record of a remote's default branch"); expect(review().textContent).not.toContain("default branch");
  await act(async () => button("Ask before publishing to main").click());
  expect(mock.checkName).toHaveBeenCalledWith("main", "/repo"); expect(namedBranches(`/repo/.git#${clone}`)).toEqual(["main"]);
  expect(review().textContent).toContain("You asked Glyph to check with you before publishing to main in this repository.");
  expect(button("Publish to main")).toBeDefined(); expect(button("Ask before publishing to main")).toBeUndefined();
  const remove = guard().querySelector<HTMLButtonElement>('button[aria-label="Stop asking before publishing to main"]')!;
  expect(remove.textContent).toBe("Remove"); await act(async () => remove.click());
  expect(namedBranches(`/repo/.git#${clone}`)).toEqual([]); expect(button("Publish branch")).toBeDefined(); expect(review().textContent).not.toContain("You asked");
});
it("names another branch from the form, and shows a rejected name there without locking the panel", async () => {
  await render("publish");
  mock.checkName.mockRejectedValueOnce(new Error("Enter a valid branch name without spaces or control characters."));
  await change('[aria-label="Branch to ask about before publishing"]', "two words"); await act(async () => button("Ask before publishing").click());
  expect(guard().querySelector('[role="alert"]')?.textContent).toContain("Enter a valid branch name");
  expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.disabled).toBe(false); expect(namedBranches(`/repo/.git#${clone}`)).toEqual([]);
  await change('[aria-label="Branch to ask about before publishing"]', "release"); expect(guard().querySelector('[role="alert"]')).toBeNull();
  await act(async () => button("Ask before publishing").click());
  expect(namedBranches(`/repo/.git#${clone}`)).toEqual(["release"]); expect(host.querySelector<HTMLInputElement>('[aria-label="Branch to ask about before publishing"]')!.value).toBe("");
  await change('[aria-label="Publish destination branch"]', "release"); expect(button("Publish to release")).toBeDefined();
});
it("stops a publish whose destination became important after the list loaded, and shows why", async () => {
  await render("publish"); await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  mock.defaults.mockResolvedValue(new Map([["origin", "main"]]));
  await act(async () => button("Publish branch").click());
  expect(mock.publish).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("main is origin's default branch, as this clone recorded it (refs/remotes/origin/HEAD). Review the destination again before publishing.");
  expect(review().textContent).toContain("Publishing adds this branch's commits to it."); expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
});
it("publishes to an important branch the person already saw, without a second question", async () => {
  mock.defaults.mockResolvedValue(new Map([["origin", "main"]])); await render("publish");
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await act(async () => button("Publish to main").click());
  expect(mock.publish).toHaveBeenCalledWith(expect.objectContaining({ remote: "origin", destination: "main" }), "/repo");
});
it("offers no branch to name while the checkout is detached", async () => {
  snapshot = { ...clean, detached: true, branch: "a1b2c3d4" }; await render("publish");
  expect(host.textContent).toContain("Create or switch to a branch"); expect([...host.querySelectorAll("button")].some((node) => node.textContent?.includes("a1b2c3d4"))).toBe(false);
});
it("keeps branch names exactly as typed: no autocorrect, capitals or spelling marks", async () => {
  const exact = (node: Element | null) => [node?.getAttribute("autocorrect"), node?.getAttribute("autocapitalize"), node?.getAttribute("spellcheck")];
  await render("publish");
  for (const label of ["Publish destination branch", "Branch to ask about before publishing"]) expect(exact(host.querySelector(`[aria-label="${label}"]`))).toEqual(["off", "off", "false"]);
  await render("branches"); expect(exact(host.querySelector('[aria-label="New branch name"]'))).toEqual(["off", "off", "false"]);
  // A stash message is prose and keeps the system's help.
  await render("stash"); expect(exact(host.querySelector('[aria-label="Stash message"]'))).toEqual([null, null, null]);
});

/* PHASE10B §12: who a publish signs in as. Fixture accounts; the identities
   are given, and nothing contacts GitHub. */
const WORK = { host: "github.com", login: "fixture-work" };
const githubIdentities = async (repoRoot: string) => {
  const { summarizeRemote } = await import("./commitIdentity");
  const key = { repository: "/repo/.git", root: "/repo", remote: { host: "github.com", owner: "team", name: "app" } };
  return { repoRoot, key, keyRemoteName: "origin", otherRemotes: false, active: [{ host: "github.com", login: "fixture-personal", envToken: null }],
    transport: { remote: "origin", address: summarizeRemote("https://github.com/team/app.git"), github: key.remote, more: 0, helpers: [{ kind: "gh" as const }], username: null, sshCommand: false } };
};
const mismatch = { assigned: WORK, source: { host: "github.com", account: WORK, source: "repository" as const }, uses: "fixture-personal", reason: "other-account" as const };
it("says who the publish signs in as, and that it is not the assigned account", async () => {
  const { assignAccount, recordAccountCheck, resetAccountStore } = await import("../connections/accountAssignments");
  resetAccountStore(); recordAccountCheck([{ ...WORK, active: false, state: "ok", storage: "keyring" }], 1);
  assignAccount({ repository: "/repo/.git", root: "/repo", remote: { host: "github.com", owner: "team", name: "app" } }, WORK, 2);
  mock.identities.mockImplementation(githubIdentities); mock.pushAccount.mockResolvedValue(mismatch);
  await render("publish");
  expect(mock.identities).toHaveBeenCalledWith("/repo", "origin");
  const review = host.querySelector(".git-action-review")!;
  expect(review.textContent).toContain("Pushes to origin (github.com) over HTTPS sign in as fixture-personal, gh’s active account, through gh’s Git credential helper.");
  expect(review.textContent).toContain("This push signs in as fixture-personal, gh’s active account, not as fixture-work (assigned to this repository).");
  expect(host.textContent).toContain("I reviewed the remote, destination and the account it signs in as.");
  // Reviewed as shown: it publishes, after reading the account again.
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await act(async () => button("Publish branch").click());
  expect(mock.pushAccount).toHaveBeenCalledWith("/repo", "origin"); expect(mock.publish).toHaveBeenCalledTimes(1);
  resetAccountStore();
});
it("stops a publish whose sign-in changed after it was reviewed", async () => {
  await render("publish");
  expect(host.textContent).toContain("I reviewed the remote and destination.");
  mock.pushAccount.mockResolvedValue(mismatch);
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await act(async () => button("Publish branch").click());
  expect(mock.publish).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("This push signs in as fixture-personal, gh’s active account, not as fixture-work (assigned to this repository). Review the account again before publishing.");
  expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
  // An account that cannot be checked publishes nothing either.
  mock.pushAccount.mockRejectedValue(new Error("Git could not read its configuration."));
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await act(async () => button("Publish branch").click());
  expect(mock.publish).not.toHaveBeenCalled();
});
