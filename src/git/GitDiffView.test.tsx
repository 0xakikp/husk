// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./client", () => ({ runGit: vi.fn(), runGitOutput: vi.fn(), literalGitPaths: vi.fn() }));
vi.mock("@radix-ui/react-dialog", () => ({ Root: ({ children }: { children: ReactNode }) => <div>{children}</div>, Portal: ({ children }: { children: ReactNode }) => <div>{children}</div>, Content: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>, Title: ({ children }: { children: ReactNode }) => <h2>{children}</h2>, Close: ({ children }: { children: ReactNode }) => <button>{children}</button> }));
import { GitDiffView, type GitDiffViewProps } from "./GitDiffView";
const text = "diff --git a/a.txt b/a.txt\nindex 123abcd..456abcd 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-before\n+after\n";
let host: HTMLDivElement; let root: Root;
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = async (props: Partial<GitDiffViewProps> = {}) => { await act(async () => root.render(<GitDiffView text={text} {...props} />)); };
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.trim() === label || node.getAttribute("aria-label") === label)!;
it("shows read-only colored changes and old/new line numbers without offering mutations by default", async () => {
  await render(); expect(host.textContent).toContain("Read-only review");
  expect(host.querySelector(".git-diff-line-addition")?.textContent).toContain("+after");
  expect(host.querySelector(".git-diff-line-deletion")?.textContent).toContain("-before");
  expect(host.querySelectorAll(".git-diff-stage")).toHaveLength(0);
  expect(host.querySelector('[aria-label="1 added lines, 1 removed lines"]')).not.toBeNull();
});
it("opens the full review and forwards Open file only on explicit click", async () => {
  const open = vi.fn(); await render({ onOpenFile: open, title: "a.txt" }); expect(open).not.toHaveBeenCalled();
  await act(async () => button("Open file").click()); expect(open).toHaveBeenCalledTimes(1);
  await act(async () => button("Expand diff").click()); expect(host.querySelector('[role="dialog"] h2')?.textContent).toBe("a.txt");
});
it("stages only an explicitly clicked hunk and prevents repeated clicks while pending", async () => {
  let finish!: () => void; const stage = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  await render({ onStageHunk: stage }); const target = button("Stage hunk 1");
  await act(async () => { target.click(); target.click(); }); expect(stage).toHaveBeenCalledTimes(1); expect(stage).toHaveBeenCalledWith(0); expect(target.disabled).toBe(true);
  await act(async () => finish()); expect(target.disabled).toBe(false);
});
it("shows native staging errors and keeps unsupported previews read only", async () => {
  const stage = vi.fn().mockRejectedValue(new Error("File changed; refresh")); await render({ onStageHunk: stage });
  await act(async () => button("Stage hunk 1").click()); expect(host.querySelector('[role="alert"]')?.textContent).toContain("File changed");
  await render({ text: "Binary files differ\n", onStageHunk: stage }); expect(host.querySelector('[role="alert"]')).toBeNull(); expect(host.querySelectorAll(".git-diff-stage")).toHaveLength(0);
});
it("respects parent operation guards and bounds large rendered diffs", async () => {
  const stage = vi.fn(); await render({ onStageHunk: stage, stagingDisabled: true });
  expect(button("Stage hunk 1").disabled).toBe(true); await act(async () => button("Stage hunk 1").click()); expect(stage).not.toHaveBeenCalled();
  await render({ text: "line\n".repeat(7000), onStageHunk: stage }); expect(host.querySelectorAll(".git-diff-line")).toHaveLength(6000); expect(host.textContent).toContain("hunk staging is disabled");
});

it("lays changes out side by side, never offering to stage there", async () => {
  // A diff whose hunk could be staged, in the unified layout.
  const changed = "diff --git a/a.txt b/a.txt\nindex 123abcd..456abcd 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,2 @@\n keep\n-before\n-gone\n+after\n";
  await render({ text: changed, layout: "split", onStageHunk: vi.fn(async () => {}), actions: <button type="button">Layout choice</button> });
  const region = host.querySelector('[role="region"]')!;
  expect(region.getAttribute("aria-label")).toBe("Changes side by side: the old lines on the left, the new lines on the right");
  const rows = [...host.querySelectorAll(".git-diff-split-row")].map((row) => [...row.querySelectorAll(".git-diff-split-side")].map((side) => side.textContent));
  expect(rows).toEqual([["1 keep\n", "1 keep\n"], ["2-before\n", "2+after\n"], ["3-gone\n", "\n"]]);
  expect(host.querySelector(".git-diff-split-row:last-child .git-diff-split-side:last-child")?.classList.contains("git-diff-line-absent")).toBe(true);
  expect(host.querySelector(".git-diff-line-hunk")?.textContent).toBe("@@ -1,3 +1,2 @@\n");
  // Staging belongs to the unified layout.
  expect(host.querySelectorAll(".git-diff-stage")).toHaveLength(0);
  expect(host.textContent).not.toContain("Stage a hunk");
  expect(button("Layout choice")).toBeDefined();
  expect(host.querySelector('[aria-label="2 added lines, 2 removed lines"]')).toBeNull();
  expect(host.querySelector('[aria-label="1 added lines, 2 removed lines"]')).not.toBeNull();
  await render({ text: changed, layout: "unified", onStageHunk: vi.fn(async () => {}) });
  expect(host.querySelectorAll(".git-diff-split-row")).toHaveLength(0);
  expect(host.querySelectorAll(".git-diff-stage")).toHaveLength(1);
});

it("offers a comment on every line, one tab stop at a time, and shows notes under their own line", async () => {
  const changed = "diff --git a/a.txt b/a.txt\nindex 123abcd..456abcd 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,2 @@\n keep\n-before\n-gone\n+after\n";
  const onComment = vi.fn();
  const at = (side: string, line: number) => side === "RIGHT" && line === 2 ? <span>note on line 2</span> : side === "LEFT" && line === 3 ? <span>note on old line 3</span> : null;
  await render({ text: changed, lineNotes: { at, onComment } });
  const comments = () => [...host.querySelectorAll<HTMLButtonElement>(".git-diff-comment")];
  expect(comments().map((node) => node.getAttribute("aria-label"))).toEqual(["Comment on line 1", "Comment on old line 2", "Comment on old line 3", "Comment on line 2"]);
  // One tab stop in the diff; the arrow keys move along the lines.
  expect(comments().map((node) => node.tabIndex)).toEqual([0, -1, -1, -1]);
  const key = async (node: HTMLElement, name: string) => { await act(async () => { node.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })); }); };
  comments()[0]!.focus();
  await key(comments()[0]!, "ArrowDown");
  expect(document.activeElement).toBe(comments()[1]);
  expect(comments().map((node) => node.tabIndex)).toEqual([-1, 0, -1, -1]);
  await key(comments()[1]!, "End");
  expect(document.activeElement).toBe(comments()[3]);
  await act(async () => comments()[3]!.click());
  expect(onComment).toHaveBeenCalledExactlyOnceWith("RIGHT", 2, "after");
  // Each note under the line it names; none where there is none.
  const notes = [...host.querySelectorAll(".git-diff-notes")];
  expect(notes.map((node) => node.textContent)).toEqual(["note on old line 3", "note on line 2"]);
  expect(notes.map((node) => node.previousElementSibling?.querySelector(".git-diff-source")?.textContent)).toEqual(["-gone\n", "+after\n"]);
  // Side by side: each side its own line, the notes under the row.
  await render({ text: changed, layout: "split", lineNotes: { at, onComment } });
  expect(comments().map((node) => node.getAttribute("aria-label"))).toEqual(["Comment on old line 1", "Comment on line 1", "Comment on old line 2", "Comment on line 2", "Comment on old line 3"]);
  expect([...host.querySelectorAll(".git-diff-notes")].map((node) => node.textContent)).toEqual(["note on line 2", "note on old line 3"]);
  // Without the person able to comment, notes only.
  await render({ text: changed, lineNotes: { at } });
  expect(comments()).toHaveLength(0);
  expect(host.querySelectorAll(".git-diff-notes")).toHaveLength(2);
});
