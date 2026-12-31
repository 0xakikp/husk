// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PullRequestAdapter, PullRequestContext } from "./pullRequests";

/* The checkout's Git steps have their own real-Git tests
   (pullRequestWorktree.integration.test.ts). Here they are mocked, to check
   that nothing happens before Check out, that the plan shown is the one
   run, and that a terminal opens only when the person asks. */

const mock = vi.hoisted(() => ({ plan: vi.fn(), checkout: vi.fn(), terminal: vi.fn() }));
vi.mock("./pullRequestWorktree", () => ({ planCheckout: mock.plan, checkOutPullRequest: mock.checkout }));
vi.mock("./WorktreesPanel", () => ({ openTerminalAt: mock.terminal }));
import { PullRequestCheckout } from "./PullRequestCheckout";

const HEAD = "a".repeat(40);
const PLAN = { number: 42, headOid: HEAD, remote: "origin", source: "refs/pull/42/head", target: "refs/glyph/pull/42", folder: "pull-42", path: "/work/app.worktrees/pull-42", repoRoot: "/work/app" };
const adapter = { checkoutRef: (number: number) => `refs/pull/${number}/head` } as PullRequestAdapter;
const context = { repoRoot: "/work/app" } as PullRequestContext;
let container: HTMLDivElement, root: Root;
const closed = vi.fn();
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  closed.mockReset();
  mock.plan.mockReset().mockResolvedValue(PLAN);
  mock.checkout.mockReset().mockResolvedValue({ path: PLAN.path, head: HEAD, detached: true });
  mock.terminal.mockReset();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

const settle = async () => { for (let index = 0; index < 6; index++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const render = async (headOid: string | null = HEAD) => { await act(async () => root.render(<PullRequestCheckout adapter={adapter} context={context} number={42} headOid={headOid} onClose={closed} />)); await settle(); };
const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.trim() === label || node.getAttribute("aria-label") === label);
const press = async (label: string) => { const node = button(label); expect(node, label).toBeDefined(); await act(async () => { node!.click(); }); await settle(); };
const text = () => container.textContent ?? "";

it("says what it fetches, which head and where, and checks out only on Check out", async () => {
  await render();
  expect(mock.plan).toHaveBeenCalledWith(adapter, context, 42, HEAD);
  expect(text()).toContain("Check out #42 in its own folder?");
  expect(text()).toContain("aaaaaaaa · the head you read");
  expect(text()).toContain("origin · refs/pull/42/head");
  expect(text()).toContain("app.worktrees/pull-42, beside the repository, detached from any branch");
  expect(text()).toContain("with its hooks off");
  expect(mock.checkout).not.toHaveBeenCalled();
  await press("Check out");
  expect(mock.checkout).toHaveBeenCalledWith(PLAN);
  expect(text()).toContain("#42 is checked out");
  // Later Git commands there run with hooks on, so the note does not promise otherwise.
  expect(text()).toContain("Git commands, Source Control’s included, when the repository keeps its hooks in its files");
  expect(mock.terminal).not.toHaveBeenCalled();
  await press("Open in new terminal");
  expect(mock.terminal).toHaveBeenCalledWith(PLAN.path);
  expect(closed).toHaveBeenCalledTimes(1);
});

it("offers nothing to run when there is no plan, and shows a failed checkout as nothing checked out", async () => {
  mock.plan.mockRejectedValueOnce(new Error("#42 is already checked out in pull-42, at aaaaaaaa."));
  await render();
  expect(text()).toContain("#42 is already checked out in pull-42");
  expect(button("Check out")!.disabled).toBe(true);
  await act(async () => root.unmount());
  root = createRoot(container);
  mock.checkout.mockRejectedValueOnce(new Error("#42’s head is now bbbbbbbb, not aaaaaaaa, the one you read. Nothing was checked out."));
  await render();
  await press("Check out");
  expect(container.querySelector("[role='alert']")!.textContent).toContain("Nothing was checked out.");
  expect(button("Check out")!.disabled).toBe(false);
  expect(mock.terminal).not.toHaveBeenCalled();
  await act(async () => { container.querySelector("section")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(closed).toHaveBeenCalledTimes(1);
});
