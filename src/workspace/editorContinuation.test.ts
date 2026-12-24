// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import { continuedEditorTabs, createEditorTabsRecorder, EDITOR_CONTINUATION_KEY, rememberEditorTabs, restorableEditorTabs } from "./editorContinuation";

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

it("never forgets a folder's tabs because a terminal arrived there, and records once its own tabs change", () => {
  rememberEditorTabs("/work/api", [{ path: "/work/api/a.ts" }, { path: "/work/api/b.ts", pinned: true }], "/work/api/a.ts", 1);
  const record = createEditorTabsRecorder();
  const web = [{ path: "/work/web/index.ts" }];
  // Glyph starts in web; a terminal then changes to api, whose files are not open.
  record("/work/web", web, "/work/web/index.ts");
  record("/work/api", web, "/work/web/index.ts");
  // Files outside api open and close: api is untouched.
  record("/work/api", [...web, { path: "/work/web/other.ts" }], "/work/web/other.ts");
  record("/work/api", web, "/work/web/index.ts");
  expect(continuedEditorTabs("/work/api")?.files).toEqual([{ path: "/work/api/a.ts" }, { path: "/work/api/b.ts", pinned: true }]);
  // A file under api opens: api now remembers what is open there.
  record("/work/api", [...web, { path: "/work/api/c.ts" }], "/work/api/c.ts");
  expect(continuedEditorTabs("/work/api")).toMatchObject({ files: [{ path: "/work/api/c.ts" }], active: "/work/api/c.ts" });
  // Back in web, closing its last file forgets web, as before.
  record("/work/web", [...web, { path: "/work/api/c.ts" }], "/work/web/index.ts");
  rememberEditorTabs("/work/web", web, "/work/web/index.ts", 2);
  record("/work/web", [{ path: "/work/api/c.ts" }], "/work/api/c.ts");
  expect(continuedEditorTabs("/work/web")).toBeNull();
  expect(continuedEditorTabs("/work/api")?.files).toEqual([{ path: "/work/api/c.ts" }]);
});

it("records a change of active file or pin among the folder's own tabs, and nothing for the first observation", () => {
  const writes: string[] = [];
  const record = createEditorTabsRecorder((root) => { writes.push(String(root)); });
  const tabs = [{ path: "/work/api/a.ts" }, { path: "/work/api/b.ts" }];
  record("/work/api", tabs, "/work/api/a.ts");
  expect(writes).toEqual([]);
  record("/work/api", tabs, "/work/api/b.ts");
  record("/work/api", [tabs[0], { ...tabs[1], pinned: true }], "/work/api/b.ts");
  // The same tabs again, or a remote file under the same path, record nothing.
  record("/work/api", [tabs[0], { ...tabs[1], pinned: true }, { path: "/work/api/z.ts", remoteHost: "devbox" }], "/work/api/b.ts");
  expect(writes).toEqual(["/work/api", "/work/api"]);
});
