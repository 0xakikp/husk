// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addBookmark, getBookmarks, replaceBookmarks } from "../bookmarks/store";
import { recordCommandUse } from "../command-palette/history";
import { WorkingSet } from "./WorkingSet";

let host: HTMLDivElement; let root: Root;
const onOpen = vi.fn();
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  replaceBookmarks([]); onOpen.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); replaceBookmarks([]); });

const render = (workspace: string | null, openFiles: string[] = [], changes: Record<string, string> = {}) =>
  act(async () => root.render(<WorkingSet root={workspace} openFiles={openFiles} activeFile="/relay/src/app.ts" changes={changes} onOpenFile={onOpen} />));
const groups = () => [...host.querySelectorAll('[role="group"]')].map((group) => [group.getAttribute("aria-label"), [...group.querySelectorAll(".working-set-name")].map((node) => node.textContent)]);

it("groups pinned, open, recent and changed files for this workspace and opens them", async () => {
  addBookmark({ type: "file", label: "router.ts", path: "/relay/src/router.ts" });
  addBookmark({ type: "file", label: "other.ts", path: "/other/other.ts" });
  recordCommandUse("file:/relay/tests/cache.test.ts");
  await render("/relay", ["/relay/src/app.ts"], { "/relay/src/cache.ts": "M" });
  expect(groups()).toEqual([
    ["Pinned", ["router.ts"]], ["Open", ["app.ts"]], ["Recent", ["cache.test.ts"]], ["Changed", ["cache.ts"]],
  ]);
  expect(host.querySelector(".working-set-row.active .working-set-name")?.textContent).toBe("app.ts");
  await act(async () => host.querySelector<HTMLButtonElement>('[title="/relay/src/cache.ts"]')!.click());
  expect(onOpen).toHaveBeenCalledWith("/relay/src/cache.ts", "cache.ts");
});

it("removes a pin by removing its bookmark, and offers removal only for pins", async () => {
  addBookmark({ type: "file", label: "router.ts", path: "/relay/src/router.ts" });
  await render("/relay", ["/relay/src/app.ts"]);
  expect(host.querySelectorAll(".working-set-unpin")).toHaveLength(1);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Remove router.ts from working set"]')!.click());
  expect(getBookmarks()).toEqual([]);
  expect(groups().map(([label]) => label)).not.toContain("Pinned");
});

it("collapses, explains the empty state, and renders nothing without a local root", async () => {
  await render("/empty");
  expect(host.querySelector(".working-set-empty")?.textContent).toContain("gather here");
  await act(async () => host.querySelector<HTMLButtonElement>(".working-set-head")!.click());
  expect(host.querySelector(".working-set-head")?.getAttribute("aria-expanded")).toBe("false");
  expect(host.querySelector(".working-set-empty")).toBeNull();
  await render(null);
  expect(host.querySelector(".working-set")).toBeNull();
});
