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
  replaceBookmarks([]); onOpen.mockReset(); localStorage.removeItem("husk.workingSet.collapsed");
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
  expect(localStorage.getItem("husk.workingSet.collapsed")).toBe("1");
  await render(null);
  expect(host.querySelector(".working-set")).toBeNull();
});

it("lists pinned notes and this folder's conversations beside the files, and opens them", async () => {
  const { pinNote, unpinNote } = await import("../notes/store");
  const sessions = await import("../ai/sessionStore");
  const bubble = await import("../ai/bubbleStore");
  const opened: string[] = [];
  const unregister = bubble.registerConversationOpener((id) => opened.push(id));
  pinNote("/notes/relay plan.md");
  const mine = sessions.createSession({ name: "Cache bug", workspacePath: "/relay" });
  sessions.appendSessionMessage(mine.id, { role: "user", content: "why" });
  const other = sessions.createSession({ name: "Elsewhere", workspacePath: "/other" });
  sessions.appendSessionMessage(other.id, { role: "user", content: "hi" });
  const onNote = vi.fn();
  await act(async () => root.render(<WorkingSet root="/relay" openFiles={[]} changes={{}} onOpenFile={onOpen} onOpenNote={onNote} />));
  expect(groups().filter(([label]) => label === "Notes" || label === "Conversations")).toEqual([["Notes", ["relay plan"]], ["Conversations", ["Cache bug"]]]);
  await act(async () => host.querySelector<HTMLButtonElement>('[title="/notes/relay plan.md"]')!.click());
  expect(onNote).toHaveBeenCalledWith("/notes/relay plan.md", "relay plan");
  await act(async () => host.querySelector<HTMLButtonElement>('[title="Open Cache bug in Ask Glyph"]')!.click());
  // Opens through the docked composer's own opener when one is registered.
  expect(opened).toEqual([mine.id]);
  unregister();
  await act(async () => host.querySelector<HTMLButtonElement>('[title="Open Cache bug in Ask Glyph"]')!.click());
  expect(sessions.getActiveSessionId()).toBe(mine.id);
  unpinNote("/notes/relay plan.md");
});

it("remembers collapse, and shows the count only while collapsed", async () => {
  recordCommandUse("file:/relay/README.md");
  await render("/relay", ["/relay/src/app.ts"]);
  expect(host.querySelector(".working-set-count")).toBeNull();
  const rows = host.querySelectorAll(".working-set-row").length;
  expect(rows).toBeGreaterThanOrEqual(2);
  await act(async () => host.querySelector<HTMLButtonElement>(".working-set-head")!.click());
  expect(host.querySelector(".working-set-count")?.textContent).toBe(String(rows));
  await act(async () => root.unmount());
  root = createRoot(host);
  await render("/relay", ["/relay/src/app.ts"]);
  expect(host.querySelector(".working-set-head")?.getAttribute("aria-expanded")).toBe("false");
});

it("marks changed files with a compact code, its label as the description, and pins from the row", async () => {
  await render("/relay", ["/relay/src/app.ts"], { "/relay/src/app.ts": "M", "/relay/new.ts": "?" });
  const app = host.querySelector<HTMLButtonElement>('[title="/relay/src/app.ts"]')!;
  expect(app.querySelector(".working-set-git")?.textContent).toBe("M");
  expect(app.getAttribute("aria-description")).toBe("Modified");
  expect(host.querySelector('[title="/relay/new.ts"] .working-set-git')?.textContent).toBe("U");
  // Verbose labels are not printed in the row.
  expect(host.textContent).not.toContain("Modified");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Pin app.ts in working set"]')!.click());
  expect(getBookmarks().map((bookmark) => bookmark.path)).toEqual(["/relay/src/app.ts"]);
  expect(groups()[0]).toEqual(["Pinned", ["app.ts"]]);
});

it("keeps conversation message counts out of the row while describing them to assistive tech", async () => {
  const sessions = await import("../ai/sessionStore");
  const chat = sessions.createSession({ name: "Router cache", workspacePath: "/relay" });
  sessions.appendSessionMessage(chat.id, { role: "user", content: "why" });
  sessions.appendSessionMessage(chat.id, { role: "user", content: "and" });
  await render("/relay");
  const row = host.querySelector<HTMLButtonElement>('[title="Open Router cache in Ask Glyph"]')!;
  expect(row.textContent).toBe("Router cache");
  expect(row.getAttribute("aria-description")).toBe("2 messages");
  expect(row.querySelector(".working-set-icon")).not.toBeNull();
});
