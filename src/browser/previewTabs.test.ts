import { expect, it } from "vitest";
import { stepWorkspaceTab, tabBefore, workspaceActiveRef, workspaceTabKey, workspaceTabOrder } from "./previewTabs";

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

it("returns to the tab visited last when a preview's tab closes or moves beside the workspace", () => {
  const order = workspaceTabOrder(state(false));
  const visits: Record<string, number> = { "term:2": 3, "preview:p1": 9, "file:/a.ts": 5 };
  const rank = (key: string) => visits[key] ?? 0;
  expect(tabBefore(order, "p1", rank)).toEqual({ kind: "file", path: "/a.ts" });
  expect(tabBefore(order, "p2", rank)).toEqual({ kind: "preview", id: "p1" });
  // Never visited: the first tab in the strip.
  expect(tabBefore(order, "p1", () => 0)).toEqual({ kind: "file", path: "/b.ts" });
  expect(tabBefore([{ kind: "preview", id: "p1" }], "p1", rank)).toBeNull();
});
