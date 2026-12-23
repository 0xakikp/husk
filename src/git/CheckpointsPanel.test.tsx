// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Checkpoint, CheckpointChange } from "./checkpoints";

const mock = vi.hoisted(() => ({ list: vi.fn(), changes: vi.fn(), create: vi.fn(), remove: vi.fn(), restore: vi.fn(), fileState: vi.fn((_path: string) => "clean") }));
vi.mock("./checkpoints", () => ({ listCheckpoints: mock.list, checkpointChanges: mock.changes, createCheckpoint: mock.create, deleteCheckpoint: mock.remove, restoreCheckpoint: mock.restore }));
vi.mock("../editor/dirtyStore", () => ({ getFileState: mock.fileState }));

import { CheckpointsPanel } from "./CheckpointsPanel";
import type { RepositorySnapshot } from "./client";

const snapshot: RepositorySnapshot = { repoRoot: "/repo", branch: "main", unborn: false, detached: false, upstream: null, upstreamGone: false, ahead: 0, behind: 0, hasRemote: false, files: [] };
const checkpoint = (overrides: Partial<Checkpoint> = {}): Checkpoint => ({ id: "manual/1766500000000-a1b2c3", oid: "c".repeat(40), label: "Before the router", at: 1766500000, automatic: false, files: 3, ...overrides });
const automatic = checkpoint({ id: "auto/1766400000000-d4e5f6", label: "Before AI edits to 2 files", automatic: true, files: 2 });
const changes: CheckpointChange[] = [
  { path: "src/router.ts", status: "modified", binary: false, blocked: null },
  { path: "src/new-route.ts", status: "created", binary: false, blocked: null },
  { path: "logo.png", status: "deleted", binary: true, blocked: null },
  { path: "vendor/lib", status: "modified", binary: false, blocked: "Links and submodules are restored with Git in the terminal." },
];
const before = checkpoint({ id: "auto/1766500000500-0a0b0c", label: "Before restoring “Before the router”", automatic: true });

let host: HTMLDivElement; let root: Root; let onChanged: ReturnType<typeof vi.fn<() => void>>;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks();
  mock.list.mockReset().mockResolvedValue([checkpoint(), automatic]);
  mock.changes.mockReset().mockResolvedValue(changes);
  mock.create.mockReset().mockResolvedValue(checkpoint());
  mock.remove.mockReset().mockResolvedValue(undefined);
  mock.restore.mockReset().mockResolvedValue({ restored: ["logo.png", "src/router.ts"], removed: ["src/new-route.ts"], before });
  mock.fileState.mockReset().mockReturnValue("clean");
  onChanged = vi.fn<() => void>();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const render = async () => { await act(async () => root.render(<CheckpointsPanel snapshot={snapshot} onClose={() => {}} onChanged={onChanged} runAction={async (_label, action, after) => { await action(snapshot); after?.(); }} />)); };
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.startsWith(text));
const click = async (text: string) => { await act(async () => button(text)!.click()); };
const box = (path: string) => [...host.querySelectorAll<HTMLLabelElement>(".git-checkpoint-file")].find((node) => node.textContent?.includes(path))!.querySelector<HTMLInputElement>("input")!;

it("compares a checkpoint before anything is restored, and chooses only files it can restore", async () => {
  await render();
  expect(host.textContent).toContain("Automatic · ");
  expect(host.textContent).toContain("2 changed files");
  await click("Before the router");
  expect(mock.changes).toHaveBeenCalledWith("/repo", "manual/1766500000000-a1b2c3");
  expect(mock.restore).not.toHaveBeenCalled();
  expect(box("src/router.ts").checked).toBe(true);
  expect(box("vendor/lib").checked).toBe(false);
  expect(box("vendor/lib").disabled).toBe(true);
  expect(box("src/new-route.ts").closest("label")!.textContent).toBe("src/new-route.tsNew since · restoring removes it");
  expect(host.textContent).toContain("logo.pngRemoved since · restoring brings it back · binary");
  expect(host.textContent).toContain("removes 1 file created since");
  await act(async () => box("src/new-route.ts").click());
  expect(host.textContent).not.toContain("removes 1 file created since");
  expect(button("Restore 2 files")).toBeDefined();
});

it("restores the chosen files, then undoes the restore from the checkpoint taken just before it", async () => {
  await render(); await click("Before the router");
  await click("Restore 3 files");
  expect(mock.restore).toHaveBeenCalledWith("/repo", "/repo", checkpoint(), ["src/router.ts", "src/new-route.ts", "logo.png"]);
  expect(onChanged).toHaveBeenCalled();
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Restored 3 files");
  expect(host.textContent).toContain("Removed 1 file created since the checkpoint.");
  expect(host.textContent).toContain("saved as “Before restoring “Before the router””");
  await click("Undo restore");
  expect(mock.restore).toHaveBeenLastCalledWith("/repo", "/repo", before, ["src/router.ts", "src/new-route.ts", "logo.png"]);
});

it("refuses to restore over a file with unsaved editor changes", async () => {
  mock.fileState.mockImplementation((path: string) => path === "/repo/src/router.ts" ? "modified" : "clean");
  await render(); await click("Before the router"); await click("Restore 3 files");
  expect(mock.restore).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Save or discard your editor changes first: src/router.ts");
});

it("takes a named checkpoint on submit and reloads the list", async () => {
  await render();
  const input = host.querySelector<HTMLInputElement>('[aria-label="Checkpoint name"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "  Before the router  ");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(mock.create).not.toHaveBeenCalled();
  await click("Take checkpoint");
  expect(mock.create).toHaveBeenCalledWith("/repo", "Before the router");
  expect(mock.list).toHaveBeenCalledTimes(2);
  expect(input.value).toBe("");
  await click("Take checkpoint");
  expect(mock.create).toHaveBeenLastCalledWith("/repo", "Checkpoint");
});

it("deletes a checkpoint only after an inline confirmation", async () => {
  await render(); await click("Before the router");
  await click("Delete checkpoint…");
  expect(mock.remove).not.toHaveBeenCalled();
  await click("Keep");
  expect(button("Delete checkpoint…")).toBeDefined();
  await click("Delete checkpoint…"); await click("Delete");
  expect(mock.remove).toHaveBeenCalledWith("/repo", "manual/1766500000000-a1b2c3");
  expect(host.querySelector(".git-stash-preview")).toBeNull();
});

it("shows Git's refusal instead of a partial result, and shows labels safely", async () => {
  mock.list.mockResolvedValue([checkpoint({ label: "Before \u202ereverse" })]);
  mock.changes.mockRejectedValueOnce("There are too many untracked files that are not ignored (Glyph takes at most 5000).");
  await render();
  expect(host.textContent).toContain("Before \\u202ereverse");
  await click("Before \\u202ereverse");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("too many untracked files");
  expect(button("Restore")).toBeUndefined();
});
