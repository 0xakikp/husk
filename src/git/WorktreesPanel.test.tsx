// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WorktreeEntry } from "./worktrees";

const mock = vi.hoisted(() => ({ list: vi.fn(), branches: vi.fn(), add: vi.fn(), inspect: vi.fn(), remove: vi.fn(), prune: vi.fn(), terminals: vi.fn() }));
vi.mock("./worktrees", async (original) => ({ ...await original<typeof import("./worktrees")>(), listWorktrees: mock.list, addWorktree: mock.add, inspectWorktreeRemoval: mock.inspect, removeWorktree: mock.remove, pruneWorktrees: mock.prune }));
vi.mock("./workspaceActions", () => ({ listBranches: mock.branches }));
vi.mock("../terminal/registry", () => ({ localTerminalsIn: mock.terminals }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { WorktreesPanel } from "./WorktreesPanel";
import type { RepositorySnapshot } from "./client";

const snapshot: RepositorySnapshot = { repoRoot: "/src/app", branch: "main", unborn: false, detached: false, upstream: null, upstreamGone: false, ahead: 0, behind: 0, hasRemote: true, files: [] };
const entry = (overrides: Partial<WorktreeEntry>): WorktreeEntry => ({ path: "/src/app", head: "a".repeat(40), branch: "main", detached: false, bare: false, locked: null, prunable: null, main: false, current: false, ...overrides });
const worktrees = [
  entry({ main: true, current: true }),
  entry({ path: "/src/app.worktrees/feature-login", branch: "feature/login" }),
  entry({ path: "/src/app.worktrees/usb", branch: null, detached: true, locked: "on a USB disk" }),
  entry({ path: "/src/app.worktrees/gone", branch: "old", prunable: "gitdir file points to non-existent location" }),
];
const branch = (name: string, kind: "local" | "remote" = "local", worktreePath: string | null = null) => ({ ref: kind === "local" ? `refs/heads/${name}` : `refs/remotes/${name}`, name, kind, oid: "b".repeat(40), upstream: null, worktreePath });

let host: HTMLDivElement; let root: Root; let opened: string[];
const onOpen = (event: Event) => { opened.push((event as CustomEvent<{ cwd: string }>).detail.cwd); };
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks(); opened = [];
  mock.list.mockReset().mockResolvedValue(worktrees);
  mock.branches.mockReset().mockResolvedValue([branch("main", "local", "/src/app"), branch("topic"), branch("origin/release", "remote")]);
  mock.add.mockReset().mockResolvedValue(worktrees[1]);
  mock.inspect.mockReset().mockResolvedValue({ ignored: [".env", "build/"], more: false });
  mock.remove.mockReset().mockResolvedValue(undefined);
  mock.prune.mockReset().mockResolvedValue(1);
  mock.terminals.mockReset().mockReturnValue([]);
  window.addEventListener("husk:open-terminal-at", onOpen);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { window.removeEventListener("husk:open-terminal-at", onOpen); await act(async () => root.unmount()); host.remove(); });

const render = async () => { await act(async () => root.render(<WorktreesPanel snapshot={snapshot} onClose={() => {}} onChanged={() => {}} runAction={async (_label, action, after) => { await action(snapshot); after?.(); }} />)); };
const item = (folder: string) => [...host.querySelectorAll<HTMLLIElement>(".git-worktree")].find((node) => node.querySelector("strong")?.textContent === folder)!;
const buttonIn = (scope: ParentNode, text: string) => [...scope.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === text);
const type = async (label: string, value: string) => {
  const input = host.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(input.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
};

it("lists every worktree with what Git reports, and opens one in a new terminal", async () => {
  await render();
  expect(item("app").textContent).toContain("MainShown here");
  expect(buttonIn(item("app"), "Remove…")).toBeUndefined();
  expect(buttonIn(item("app"), "Open in new terminal")).toBeUndefined();
  expect(item("usb").textContent).toContain(`Detached at ${"a".repeat(8)}`); expect(item("usb").textContent).not.toContain("a".repeat(9));
  expect(item("usb").textContent).toContain("Locked: on a USB disk");
  expect(buttonIn(item("usb"), "Remove…")).toBeUndefined();
  expect(item("gone").textContent).toContain("Folder missing");
  expect(buttonIn(item("gone"), "Open in new terminal")).toBeUndefined();
  await act(async () => buttonIn(item("feature-login"), "Open in new terminal")!.click());
  expect(opened).toEqual(["/src/app.worktrees/feature-login"]);
});

it("adds a worktree for a new branch in a folder named after it, beside the repository", async () => {
  await render();
  expect(buttonIn(host, "Add worktree")!.disabled).toBe(true);
  await type("New branch name", "feature/search");
  expect(host.querySelector<HTMLInputElement>('[aria-label="Worktree folder name"]')!.value).toBe("feature-search");
  expect(host.textContent).toContain("Created at /src/app.worktrees/feature-search");
  await type("Start from", "refs/remotes/origin/release");
  expect(mock.add).not.toHaveBeenCalled();
  await act(async () => buttonIn(host, "Add worktree")!.click());
  expect(mock.add).toHaveBeenCalledWith({ folder: "feature-search", branch: "feature/search", createBranch: true, startRef: "refs/remotes/origin/release" }, "/src/app");
  // A folder name the person typed is kept when the branch changes.
  await type("Worktree folder name", "search");
  await type("New branch name", "feature/other");
  expect(host.querySelector<HTMLInputElement>('[aria-label="Worktree folder name"]')!.value).toBe("search");
  // Branch and folder names stay exactly as typed: no autocorrect, capitals or spelling marks.
  for (const label of ["New branch name", "Worktree folder name"]) {
    const field = host.querySelector(`[aria-label="${label}"]`)!;
    expect([field.getAttribute("autocorrect"), field.getAttribute("autocapitalize"), field.getAttribute("spellcheck")]).toEqual(["off", "off", "false"]);
  }
});

it("offers only local branches not checked out elsewhere as existing branches", async () => {
  await render();
  await act(async () => [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')][1].click());
  const options = [...host.querySelectorAll<HTMLOptionElement>('[aria-label="Existing branch"] option')].map((option) => option.value);
  expect(options).toEqual(["", "topic"]);
  await type("Existing branch", "topic");
  await act(async () => buttonIn(host, "Add worktree")!.click());
  expect(mock.add).toHaveBeenCalledWith({ folder: "topic", branch: "topic", createBranch: false, startRef: undefined }, "/src/app");
});

it("shows the ignored files Git would delete before removing, and passes on what was shown", async () => {
  await render();
  await act(async () => buttonIn(item("feature-login"), "Remove…")!.click());
  expect(mock.inspect).toHaveBeenCalledWith("/src/app.worktrees/feature-login", "/src/app");
  const review = item("feature-login").querySelector('[role="group"]')!;
  expect(review.textContent).toContain("Git deletes these ignored files with the worktree");
  expect([...review.querySelectorAll("code")].map((node) => node.textContent)).toEqual([".env", "build/"]);
  expect(mock.remove).not.toHaveBeenCalled();
  await act(async () => buttonIn(review, "Keep")!.click());
  expect(item("feature-login").querySelector('[role="group"]')).toBeNull();
  await act(async () => buttonIn(item("feature-login"), "Remove…")!.click());
  await act(async () => buttonIn(item("feature-login"), "Remove worktree")!.click());
  expect(mock.remove).toHaveBeenCalledWith("/src/app.worktrees/feature-login", "/src/app", { ignored: [".env", "build/"], more: false });
});

it("warns about Glyph terminals in the folder, and leaves the choice to the person", async () => {
  mock.terminals.mockReturnValue([{ leafId: 1, running: false }, { leafId: 2, running: true }]);
  await render();
  await act(async () => buttonIn(item("feature-login"), "Remove…")!.click());
  expect(mock.terminals).toHaveBeenCalledWith("/src/app.worktrees/feature-login");
  const review = item("feature-login").querySelector('[role="group"]')!;
  expect(review.textContent).toContain("2 terminals in Glyph are in this folder. Their shells stay open in the deleted folder. A command is running there and may fail.");
  await act(async () => buttonIn(review, "Remove worktree")!.click());
  expect(mock.remove).toHaveBeenCalledWith("/src/app.worktrees/feature-login", "/src/app", { ignored: [".env", "build/"], more: false });
  // No terminal there: no warning.
  mock.terminals.mockReturnValue([]);
  await act(async () => buttonIn(item("feature-login"), "Remove…")!.click());
  expect(item("feature-login").querySelector('[role="group"]')!.textContent).not.toContain("terminal");
});

it("cleans up missing worktrees on request, and shows Git's refusal", async () => {
  await render();
  await act(async () => buttonIn(host, "Clean up 1 missing worktree")!.click());
  expect(mock.prune).toHaveBeenCalledWith("/src/app");
  mock.inspect.mockRejectedValueOnce(new Error("Save or close unsaved editor files in this worktree first."));
  await act(async () => buttonIn(item("feature-login"), "Remove…")!.click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Save or close unsaved editor files in this worktree first.");
  expect(item("feature-login").querySelector('[role="group"]')).toBeNull();
});
