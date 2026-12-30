import { expect, it } from "vitest";
import { stepWorkspaceTab, workspaceActiveRef, workspaceTabKey, workspaceTabOrder } from "./previewTabs";

const state = (aiPinned: boolean) => ({
  termTabs: [{ id: 1 }, { id: 2 }], openFiles: [{ path: "/a.ts" }, { path: "/b.ts", pinned: true }],
  settingsOpen: true, aiOpen: true, aiPinned, previews: [{ id: "p1" }, { id: "p2" }],
});

it("puts previews after the files and before Settings and an unpinned Ask Glyph tab", () => {
  expect(workspaceTabOrder(state(false)).map(workspaceTabKey)).toEqual([
    "file:/b.ts", "term:1", "term:2", "file:/a.ts", "preview:p1", "preview:p2", "settings", "ai",
  ]);
  expect(workspaceTabOrder(state(true)).map(workspaceTabKey)).toEqual([
    "ai", "file:/b.ts", "term:1", "term:2", "file:/a.ts", "preview:p1", "preview:p2", "settings",
  ]);
});

it("steps through previews with the other tabs, wrapping at either end", () => {
  const order = workspaceTabOrder(state(false));
  expect(stepWorkspaceTab(order, { kind: "preview", id: "p2" }, 1)).toEqual({ kind: "settings" });
  expect(stepWorkspaceTab(order, { kind: "preview", id: "p1" }, -1)).toEqual({ kind: "file", path: "/a.ts" });
  expect(stepWorkspaceTab(order, { kind: "ai" }, 1)).toEqual({ kind: "file", path: "/b.ts" });
  expect(stepWorkspaceTab(order, null, -1)).toEqual({ kind: "ai" });
  expect(workspaceActiveRef({ kind: "preview", id: "p1" })).toEqual({ kind: "preview", id: "p1" });
  expect(workspaceActiveRef({ kind: "issues" })).toBeNull();
});
