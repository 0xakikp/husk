// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import { continuedEditorTabs, EDITOR_CONTINUATION_KEY, rememberEditorTabs, restorableEditorTabs } from "./editorContinuation";

beforeEach(() => localStorage.clear());

it("remembers only local tabs inside the workspace, paths and pins only", () => {
  rememberEditorTabs("/work/relay", [
    { path: "/work/relay/src/router.ts", pinned: true },
    { path: "/work/relay/README.md" },
    { path: "/srv/app/main.go", remoteHost: "prod" },
    { path: "/work/relay/remote.ts", remoteHost: "devbox" },
    { path: "/elsewhere/notes.md" },
  ], "/work/relay/README.md", 10);
  expect(continuedEditorTabs("/work/relay")).toEqual({
    files: [{ path: "/work/relay/src/router.ts", pinned: true }, { path: "/work/relay/README.md" }], active: "/work/relay/README.md", at: 10,
  });
  expect(localStorage.getItem(EDITOR_CONTINUATION_KEY)).not.toContain("devbox");
  expect(continuedEditorTabs("/work/other")).toBeNull();
  expect(continuedEditorTabs(null)).toBeNull();
});

it("forgets a workspace when its last tab closes and ignores an active file that is not open", () => {
  rememberEditorTabs("/work/relay", [{ path: "/work/relay/a.ts" }], "/work/relay/missing.ts", 1);
  expect(continuedEditorTabs("/work/relay")?.active).toBeNull();
  rememberEditorTabs("/work/relay", [], null, 2);
  expect(continuedEditorTabs("/work/relay")).toBeNull();
});

it("keeps the most recent 20 workspaces and survives malformed storage", () => {
  for (let index = 0; index < 25; index++) rememberEditorTabs(`/w${index}`, [{ path: `/w${index}/a.ts` }], null, index);
  expect(continuedEditorTabs("/w4")).toBeNull();
  expect(continuedEditorTabs("/w5")).not.toBeNull();
  localStorage.setItem(EDITOR_CONTINUATION_KEY, "{not json");
  expect(continuedEditorTabs("/w5")).toBeNull();
  localStorage.setItem(EDITOR_CONTINUATION_KEY, JSON.stringify({ "/r": { files: [{ path: "/r/a.ts" }, { path: "/x/escape.ts" }, 7], active: "/x/escape.ts" } }));
  expect(continuedEditorTabs("/r")).toEqual({ files: [{ path: "/r/a.ts" }], active: null, at: 0 });
});

it("restores only files that still exist, keeping order and a surviving active file", async () => {
  const entry = { files: [{ path: "/r/a.ts" }, { path: "/r/gone.ts" }, { path: "/r/b.ts", pinned: true }], active: "/r/gone.ts", at: 1 };
  const restored = await restorableEditorTabs(entry, async (path) => {
    if (path === "/r/b.ts") throw new Error("permission denied");
    return path !== "/r/gone.ts";
  });
  expect(restored).toEqual({ files: [{ path: "/r/a.ts" }], active: null, at: 1 });
});
