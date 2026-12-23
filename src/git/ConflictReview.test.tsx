// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ versions: vi.fn(), state: vi.fn() }));
vi.mock("./patches", () => ({ readConflictVersions: mock.versions }));
vi.mock("../editor/dirtyStore", () => ({ getFileState: mock.state }));
import { ConflictReview } from "./ConflictReview";
import { ConflictOperationBar } from "./ConflictOperation";
import type { ConflictOperation } from "./conflicts";
import type { GitFile } from "./client";

const file: GitFile = { path: "src/a.ts", index: "U", work: "U", staged: false, unstaged: true, conflicted: true };
const oids = { base: "1".repeat(40), ours: "2".repeat(40), theirs: "3".repeat(40) };
let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mock.versions.mockReset().mockResolvedValue({ base: "base\n", ours: "ours\n", theirs: "theirs\n", oids });
  mock.state.mockReset().mockReturnValue("clean");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === text);
const click = async (text: string) => { await act(async () => button(text)!.click()); };
const review = async (props: Partial<Parameters<typeof ConflictReview>[0]> = {}) => {
  await act(async () => root.render(<ConflictReview file={file} cwd="/repo" disabled={false} onClose={() => {}} onResolved={async () => {}} {...props} />));
  await act(async () => { await vi.waitFor(() => expect(host.querySelector("pre")).not.toBeNull()); });
};

it("uses the shown side for the working file, then leaves marking it resolved to the person", async () => {
  const take = vi.fn(async (_side: string, _oid: string, done: () => void) => done());
  await review({ onTakeSide: take });
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await click("Side 3 · theirs");
  await click("Use theirs for this file");
  expect(take).toHaveBeenCalledWith("theirs", oids.theirs, expect.any(Function));
  expect(host.querySelector('[role="status"]')?.textContent).toBe("The working file now has Side 3 · theirs. Check it, then mark it resolved.");
  // The earlier "I reviewed" no longer applies to the replaced file.
  expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
  expect(button("Mark resolved")!.disabled).toBe(true);
  await click("Base");
  expect(button("Use base for this file")).toBeUndefined();
});

it("never replaces a file with unsaved editor text, a side that failed or a deleted side", async () => {
  const take = vi.fn(async () => {});
  mock.state.mockReturnValue("modified");
  await review({ onTakeSide: take });
  await click("Use ours for this file");
  expect(take).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Save or discard your editor changes to this file first.");
  // No status when the action did not finish.
  mock.state.mockReturnValue("clean");
  await click("Use ours for this file");
  expect(take).toHaveBeenCalledOnce();
  expect(host.querySelector('[role="status"]')).toBeNull();

  await act(async () => root.unmount()); root = createRoot(host);
  mock.versions.mockResolvedValue({ base: "base\n", ours: null, theirs: "theirs\n", oids: { ...oids, ours: null } });
  await review({ onTakeSide: take });
  expect(button("Use ours for this file")).toBeUndefined();
  expect(host.textContent).toContain("This side deleted the file. To take that, delete the working file, then mark it resolved.");
});

it("explains the sides for the stopped operation, swapped in a rebase", async () => {
  await review({ operation: "rebase" });
  expect(host.textContent).toContain("In a rebase the sides are swapped: “ours” is the branch being rebased onto, and “theirs” is your commit being replayed.");
  // Without the action the review only compares, as before.
  expect(button("Use ours for this file")).toBeUndefined();
});

const bar = async (operation: ConflictOperation, onAbort = vi.fn(async () => {})) => {
  await act(async () => root.render(<ConflictOperationBar operation={operation} disabled={false} onAbort={onAbort} />));
  return onAbort;
};

it("aborts the stopped operation only after the person confirms what it discards", async () => {
  const onAbort = await bar("merge");
  expect(host.querySelector(".git-operation-line span")?.textContent).toBe("A merge stopped on these conflicts.");
  expect(button("Abort merge…")).toBeDefined();
  await click("Abort merge…");
  expect(host.textContent).toContain("the resolutions made so far are discarded. Glyph takes a checkpoint first");
  await click("Keep resolving");
  expect(onAbort).not.toHaveBeenCalled();
  await click("Abort merge…");
  await click("Abort merge");
  expect(onAbort).toHaveBeenCalledOnce();
});

it("leaves a patch series to the terminal", async () => {
  await bar("am");
  expect(host.textContent).toContain("Continue or abort it in the terminal with git am --continue or git am --abort.");
  expect(host.querySelector("button")).toBeNull();
});
