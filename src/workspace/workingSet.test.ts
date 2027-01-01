import { describe, expect, it } from "vitest";
import { buildWorkingSet, buildWorkingSetCompanions, WORKING_SET_LIMITS } from "./workingSet";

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
    // A changed file keeps its compact status in whichever group it lands.
    expect(set.pinned[0].git).toEqual({ code: "M", label: "Modified" });
    expect(set.open.map((item) => [item.name, item.detail])).toEqual([["README.md", ""]]);
    expect(set.recent.map((item) => [item.name, item.detail])).toEqual([["cache.test.ts", "tests"]]);
    // Compact git codes with spoken labels; the detail is the folder, as elsewhere.
    expect(set.suggested.map((item) => [item.name, item.git])).toEqual([["new.ts", { code: "U", label: "Untracked" }], ["cache.ts", { code: "M", label: "Modified" }]]);
  });

  it("lists a changed file you also opened recently under Changed, where its status belongs", () => {
    const set = buildWorkingSet({
      root, pins: [], openFiles: [],
      recents: [{ path: `${root}/src/cache.ts`, lastUsed: 9 }, { path: `${root}/src/api.ts`, lastUsed: 5 }],
      changes: { [`${root}/src/cache.ts`]: "M" },
    });
    expect(set.suggested.map((item) => [item.name, item.git?.code])).toEqual([["cache.ts", "M"]]);
    expect(set.recent.map((item) => item.name)).toEqual(["api.ts"]);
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

describe("buildWorkingSetCompanions", () => {
  const chat = (id: string, workspacePath: string | undefined, updatedAt: number, extra: object = {}) =>
    ({ id, name: `Chat ${id}`, workspacePath, messages: [{}, {}], updatedAt, ...extra });

  it("lists pinned then recent notes once, and only this folder's non-empty conversations", () => {
    const result = buildWorkingSetCompanions({
      root: "/w/relay/",
      pinnedNotes: ["/n/plan.md"],
      recentNotes: ["/n/plan.md", "/n/log.md"],
      sessions: [
        chat("a", "/w/relay", 1),
        chat("b", "/w/other", 5),
        chat("c", undefined, 6),
        chat("d", "/w/relay", 9),
        chat("e", "/w/relay", 10, { archived: true }),
        chat("f", "/w/relay", 11, { messages: [] }),
      ],
    });
    expect(result.notes).toEqual([
      { path: "/n/plan.md", name: "plan", detail: "Pinned" },
      { path: "/n/log.md", name: "log", detail: "Recent" },
    ]);
    expect(result.conversations.map((c) => c.id)).toEqual(["d", "a"]);
    expect(result.conversations[0].messages).toBe(2);
    expect(result.conversations[0]).not.toHaveProperty("detail");
  });

  it("is empty without a workspace", () => {
    expect(buildWorkingSetCompanions({ root: null, pinnedNotes: ["/n/a.md"], recentNotes: [], sessions: [chat("a", "/w", 1)] }))
      .toEqual({ notes: [], conversations: [] });
  });
});
