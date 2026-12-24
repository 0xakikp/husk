import { expect, it } from "vitest";
import { activeTabRef, stepTab, stripFiles, tabRefKey, visualTabOrder, type TabStripState } from "./tabOrder";

const strip = (overrides: Partial<TabStripState> = {}): TabStripState => ({
  termTabs: [{ id: 3 }, { id: 1 }],
  openFiles: [{ path: "/w/a.ts" }, { path: "/w/pinned.ts", pinned: true }, { path: "/w/b.ts" }],
  settingsOpen: true,
  aiOpen: true,
  aiPinned: false,
  ...overrides,
});
const keys = (state: TabStripState) => visualTabOrder(state).map(tabRefKey);

it("orders tabs as the strip shows them: pinned files, terminals, other files, Settings, Ask Glyph", () => {
  expect(keys(strip())).toEqual(["file:/w/pinned.ts", "term:3", "term:1", "file:/w/a.ts", "file:/w/b.ts", "settings", "ai"]);
  // A pinned Ask Glyph comes first; closed views are absent.
  expect(keys(strip({ aiPinned: true, settingsOpen: false }))).toEqual(["ai", "file:/w/pinned.ts", "term:3", "term:1", "file:/w/a.ts", "file:/w/b.ts"]);
  expect(keys(strip({ aiOpen: false, openFiles: [] }))).toEqual(["term:3", "term:1", "settings"]);
});

it("steps through every tab in that order, wrapping at both ends", () => {
  const order = visualTabOrder(strip());
  expect(tabRefKey(stepTab(order, { kind: "term", id: 1 }, 1)!)).toBe("file:/w/a.ts");
  expect(tabRefKey(stepTab(order, { kind: "term", id: 3 }, -1)!)).toBe("file:/w/pinned.ts");
  expect(tabRefKey(stepTab(order, { kind: "ai" }, 1)!)).toBe("file:/w/pinned.ts");
  expect(tabRefKey(stepTab(order, { kind: "file", path: "/w/pinned.ts" }, -1)!)).toBe("ai");
  // A view without its own tab starts from either end.
  expect(tabRefKey(stepTab(order, null, 1)!)).toBe("file:/w/pinned.ts");
  expect(tabRefKey(stepTab(order, null, -1)!)).toBe("ai");
  expect(tabRefKey(stepTab(order, { kind: "term", id: 99 }, 1)!)).toBe("file:/w/pinned.ts");
  expect(stepTab([], { kind: "ai" }, 1)).toBeNull();
});

it("names the tab that owns the active view, and none for views without a tab", () => {
  expect(activeTabRef({ kind: "term", id: 2 })).toEqual({ kind: "term", id: 2 });
  expect(activeTabRef({ kind: "file", path: "/w/a.ts" })).toEqual({ kind: "file", path: "/w/a.ts" });
  expect(activeTabRef({ kind: "settings" })).toEqual({ kind: "settings" });
  expect(activeTabRef({ kind: "ai" })).toEqual({ kind: "ai" });
  expect(activeTabRef({ kind: "git-graph" })).toBeNull();
  expect(activeTabRef({ kind: "issues" })).toBeNull();
});

it("lists editor tabs as the strip shows them, pinned first, each group in open order", () => {
  const files = [{ path: "/w/a.ts" }, { path: "/w/p1.ts", pinned: true }, { path: "/w/b.ts" }, { path: "/w/p2.ts", pinned: true }];
  expect(stripFiles(files).map((file) => file.path)).toEqual(["/w/p1.ts", "/w/p2.ts", "/w/a.ts", "/w/b.ts"]);
  // The same objects, so callers can find a tab by identity.
  expect(stripFiles(files)[0]).toBe(files[1]);
  expect(stripFiles([])).toEqual([]);
});
