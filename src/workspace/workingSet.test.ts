import { describe, expect, it } from "vitest";
import { buildWorkingSet, WORKING_SET_LIMITS } from "./workingSet";

const root = "/work/relay";

describe("buildWorkingSet", () => {
  it("is empty without a local workspace root", () => {
    const set = buildWorkingSet({ root: null, pins: [{ id: "a", type: "file", path: `${root}/a.ts`, label: "a" }], openFiles: [`${root}/a.ts`], recents: [] });
    expect(Object.values(set).flat()).toEqual([]);
  });

  it("keeps only files inside this workspace, each in its strongest group", () => {
    const set = buildWorkingSet({
      root,
      pins: [
        { id: "p1", type: "file", path: `${root}/src/router.ts`, label: "router" },
        { id: "p2", type: "file", path: "/elsewhere/notes.md", label: "notes" },
        { id: "p3", type: "directory", path: `${root}/src`, label: "src" },
        { id: "p4", type: "command", label: "make" },
      ],
      openFiles: [`${root}/src/router.ts`, `${root}/README.md`, "/elsewhere/x.ts", "/work/relay-other/y.ts"],
      recents: [{ path: `${root}/README.md`, lastUsed: 5 }, { path: `${root}/tests/cache.test.ts`, lastUsed: 9 }],
      changes: { [`${root}/src/router.ts`]: "M", [`${root}/src/cache.ts`]: "M", [`${root}/old.ts`]: "D", [`${root}/new.ts`]: "?" },
    });
    expect(set.pinned.map((item) => [item.name, item.detail, item.bookmarkId])).toEqual([["router.ts", "src", "p1"]]);
    expect(set.open.map((item) => [item.name, item.detail])).toEqual([["README.md", ""]]);
    expect(set.recent.map((item) => [item.name, item.detail])).toEqual([["cache.test.ts", "tests"]]);
    expect(set.suggested.map((item) => [item.name, item.detail])).toEqual([["new.ts", "Untracked"], ["cache.ts", "Modified"]]);
  });

  it("orders recents newest first, caps each group and can omit suggestions", () => {
    const recents = Array.from({ length: 10 }, (_, index) => ({ path: `${root}/r${index}.ts`, lastUsed: index }));
    const changes = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`${root}/c${index}.ts`, "M"]));
    const set = buildWorkingSet({ root: `${root}/`, pins: [], openFiles: [], recents, changes });
    expect(set.recent).toHaveLength(WORKING_SET_LIMITS.recent);
    expect(set.recent[0].name).toBe("r9.ts");
    expect(set.suggested).toHaveLength(WORKING_SET_LIMITS.suggested);
    expect(buildWorkingSet({ root, pins: [], openFiles: [], recents: [], changes, suggestions: false }).suggested).toEqual([]);
  });
});
