// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addBookmark, getBookmarks, replaceBookmarks } from "../bookmarks/store";
import { recordCommandUse } from "../command-palette/history";
import { WorkingSet, useWorkingSetCollapsed } from "./WorkingSet";

/* What an earlier version left in storage before this module loaded (run
   ahead of the imports), and what is left of it once the module has. */
const seeded = vi.hoisted(() => {
  localStorage.setItem("husk.workingSet.height", "0.42");
  localStorage.setItem("husk.workingSet.collapsed", "1");
  localStorage.setItem("husk.workingSet.groups", '["recent"]');
  return ["husk.workingSet.height", "husk.workingSet.collapsed", "husk.workingSet.groups"].map((key) => localStorage.getItem(key));
});
const afterLoad = ["husk.workingSet.height", "husk.workingSet.collapsed", "husk.workingSet.groups"].map((key) => localStorage.getItem(key));

let host: HTMLDivElement; let root: Root;
const onOpen = vi.fn();
const KEYS = ["husk.workingSet.collapsed", "husk.workingSet.groups", "husk.workingSet.height"];
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  replaceBookmarks([]); onOpen.mockReset(); KEYS.forEach((key) => localStorage.removeItem(key));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); replaceBookmarks([]); vi.restoreAllMocks(); });

const mount = (node: ReactNode) => act(async () => root.render(node));
const render = (workspace: string | null, openFiles: string[] = [], changes: Record<string, string> = {}) =>
  mount(<WorkingSet root={workspace} openFiles={openFiles} activeFile="/relay/src/app.ts" changes={changes} onOpenFile={onOpen} />);
const groups = () => [...host.querySelectorAll('[role="group"]')].map((group) => [group.getAttribute("aria-label"), [...group.querySelectorAll(".working-set-name")].map((node) => node.textContent)]);
// Palette history and sessions outlive a test; look only at the groups set up.
const fileGroups = () => groups().filter(([label]) => label === "Pinned" || label === "Open");
const groupHead = (label: string) => host.querySelector<HTMLButtonElement>(`[role="group"][aria-label="${label}"] .working-set-group-head`)!;
const file = (path: string) => host.querySelector<HTMLButtonElement>(`[data-path="${path}"]`)!;

it("groups pinned, open, changed and recent files for this workspace, strongest first, and opens them", async () => {
  addBookmark({ type: "file", label: "router.ts", path: "/relay/src/router.ts" });
  addBookmark({ type: "file", label: "other.ts", path: "/other/other.ts" });
  recordCommandUse("file:/relay/tests/cache.test.ts");
  await render("/relay", ["/relay/src/app.ts"], { "/relay/src/cache.ts": "M" });
  expect(groups()).toEqual([
    ["Pinned", ["router.ts"]], ["Open", ["app.ts"]], ["Changed", ["cache.ts"]], ["Recent", ["cache.test.ts"]],
  ]);
  expect(host.querySelector(".working-set-row.active .working-set-name")?.textContent).toBe("app.ts");
  await act(async () => file("/relay/src/cache.ts").click());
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

it("drops the retired height proportion from storage when it loads, and keeps the rest", () => {
  expect(seeded).toEqual(["0.42", "1", '["recent"]']);
  expect(afterLoad).toEqual([null, "1", '["recent"]']);
});

it("explains the empty state, collapsed or not, and renders nothing without a local root", async () => {
  await render("/empty");
  expect(host.querySelector(".working-set-empty")?.textContent).toContain("gather here");
  // It is a view of its own now: no second heading, seam or expansion.
  expect(host.querySelector(".working-set-head, .working-set-seam, .working-set-expand, [role='separator']")).toBeNull();
  await mount(<WorkingSet root="/empty" openFiles={[]} changes={{}} onOpenFile={onOpen} collapsed />);
  expect(host.querySelector(".working-set-empty")?.textContent).toContain("gather here");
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
  await mount(<WorkingSet root="/relay" openFiles={[]} changes={{}} onOpenFile={onOpen} onOpenNote={onNote} />);
  expect(groups().filter(([label]) => label === "Notes" || label === "Conversations")).toEqual([["Notes", ["relay plan"]], ["Conversations", ["Cache bug"]]]);
  // One icon language: the file box, with the Notes view's and Ask Glyph's icons.
  expect([...host.querySelectorAll(".working-set-icon")].map((icon) => icon.getAttribute("data-entry-icon"))).toEqual(["note", "conversation"]);
  await act(async () => file("/notes/relay plan.md").click());
  expect(onNote).toHaveBeenCalledWith("/notes/relay plan.md", "relay plan");
  const conversation = () => host.querySelector<HTMLButtonElement>(`[data-conversation="${mine.id}"]`)!;
  await act(async () => conversation().click());
  // Opens through the docked composer's own opener when one is registered.
  expect(opened).toEqual([mine.id]);
  unregister();
  await act(async () => conversation().click());
  expect(sessions.getActiveSessionId()).toBe(mine.id);
  unpinNote("/notes/relay plan.md");
});

/* The contextual panel's Collapse all groups (SessionOutline.tsx). */
function Collapsible({ openFiles }: { openFiles: string[] }) {
  const [collapsed, setCollapsed] = useWorkingSetCollapsed();
  return <>
    <button type="button" data-collapse-all onClick={() => setCollapsed(!collapsed)}>Toggle</button>
    <WorkingSet root="/relay" openFiles={openFiles} changes={{}} onOpenFile={onOpen} collapsed={collapsed} onCollapsedChange={setCollapsed} />
  </>;
}

it("collapses to its group headings and counts, remembered, and a heading opens its group and the set again", async () => {
  addBookmark({ type: "file", label: "router.ts", path: "/relay/src/router.ts" });
  localStorage.setItem("husk.workingSet.groups", JSON.stringify(["pinned"]));
  await mount(<Collapsible openFiles={["/relay/src/app.ts"]} />);
  expect(fileGroups()).toEqual([["Pinned", []], ["Open", ["app.ts"]]]);
  await act(async () => host.querySelector<HTMLButtonElement>("[data-collapse-all]")!.click());
  expect(localStorage.getItem("husk.workingSet.collapsed")).toBe("1");
  expect(fileGroups()).toEqual([["Pinned", []], ["Open", []]]);
  expect(groupHead("Open").getAttribute("aria-expanded")).toBe("false");
  expect(groupHead("Open").querySelector(".working-set-group-count")?.textContent).toBe("1");
  expect(host.querySelector(".working-set")?.hasAttribute("data-collapsed")).toBe(true);
  // Remembered across launches.
  await act(async () => root.unmount());
  root = createRoot(host);
  await mount(<Collapsible openFiles={["/relay/src/app.ts"]} />);
  expect(fileGroups()).toEqual([["Pinned", []], ["Open", []]]);
  // A closed group's heading opens that group and the set; the others keep their own state.
  await act(async () => groupHead("Pinned").click());
  expect(localStorage.getItem("husk.workingSet.collapsed")).toBe("0");
  expect(fileGroups()).toEqual([["Pinned", ["router.ts"]], ["Open", ["app.ts"]]]);
  expect(JSON.parse(localStorage.getItem("husk.workingSet.groups")!)).toEqual([]);
  // The retired height split is neither read nor written.
  expect(localStorage.getItem("husk.workingSet.height")).toBeNull();
});

it("collapses each group on its own, says how many items it holds, and remembers it", async () => {
  addBookmark({ type: "file", label: "router.ts", path: "/relay/src/router.ts" });
  await render("/relay", ["/relay/src/app.ts", "/relay/src/api.ts"]);
  expect(groupHead("Open").textContent).toContain(", 2 items");
  expect(groupHead("Open").getAttribute("aria-controls")).toBe(host.querySelector('[aria-label="Open"] .working-set-rows')?.id);
  await act(async () => groupHead("Open").click());
  expect(groupHead("Open").getAttribute("aria-expanded")).toBe("false");
  expect(fileGroups()).toEqual([["Pinned", ["router.ts"]], ["Open", []]]);
  expect(JSON.parse(localStorage.getItem("husk.workingSet.groups")!)).toEqual(["open"]);
  await act(async () => root.unmount());
  root = createRoot(host);
  await render("/relay", ["/relay/src/app.ts", "/relay/src/api.ts"]);
  expect(fileGroups()).toEqual([["Pinned", ["router.ts"]], ["Open", []]]);
  await act(async () => groupHead("Open").click());
  expect(fileGroups()[1]).toEqual(["Open", ["app.ts", "api.ts"]]);
  expect(JSON.parse(localStorage.getItem("husk.workingSet.groups")!)).toEqual([]);
});

it("marks changed files with a compact code, its label as the description, and pins from the row", async () => {
  await render("/relay", ["/relay/src/app.ts"], { "/relay/src/app.ts": "M", "/relay/new.ts": "?" });
  const app = file("/relay/src/app.ts");
  expect(app.querySelector(".working-set-git")?.textContent).toBe("M");
  expect(app.getAttribute("aria-description")).toBe("Modified");
  expect(host.querySelector('[data-path="/relay/new.ts"] .working-set-git')?.textContent).toBe("U");
  // Verbose labels are not printed in the row.
  expect(host.textContent).not.toContain("Modified");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Pin app.ts in working set"]')!.click());
  expect(getBookmarks().map((bookmark) => bookmark.path)).toEqual(["/relay/src/app.ts"]);
  expect(groups()[0]).toEqual(["Pinned", ["app.ts"]]);
});

it("keeps every row's trailing columns, so a clean file's name ends where a changed one's does", async () => {
  await render("/relay", ["/relay/src/app.ts", "/relay/src/api.ts"], { "/relay/src/app.ts": "M" });
  // Icon and name, then the folder hint and the status column, on both rows.
  const trailing = (path: string) => [...file(path).children].slice(2).map((node) => node.className);
  expect(file("/relay/src/api.ts").querySelector(".working-set-git")?.textContent).toBe("");
  expect(trailing("/relay/src/api.ts")).toEqual(trailing("/relay/src/app.ts"));
});

it("names each row in full, with its relative path and status, in a tooltip that keyboard focus opens", async () => {
  await render("/relay", ["/relay/src/app.ts"], { "/relay/src/app.ts": "M" });
  const app = file("/relay/src/app.ts");
  expect(app.hasAttribute("title")).toBe(false);
  await act(async () => app.focus());
  const description = document.getElementById(app.getAttribute("aria-describedby") ?? "");
  expect(description?.textContent).toBe("src/app.ts, Modified");
  const tip = document.body.querySelector(".working-set-tip")!;
  expect([...tip.querySelectorAll('[class^="working-set-tip-"]')].map((line) => line.textContent)).toEqual(["app.ts", "src/app.ts", "Modified"]);
});

it("keeps conversation message counts out of the row while describing them to assistive tech", async () => {
  const sessions = await import("../ai/sessionStore");
  const chat = sessions.createSession({ name: "Router cache", workspacePath: "/relay" });
  sessions.appendSessionMessage(chat.id, { role: "user", content: "why" });
  sessions.appendSessionMessage(chat.id, { role: "user", content: "and" });
  await render("/relay");
  const row = host.querySelector<HTMLButtonElement>(`[data-conversation="${chat.id}"]`)!;
  expect(row.textContent).toBe("Router cache");
  expect(row.getAttribute("aria-description")).toBe("2 messages");
  expect(row.querySelector(".working-set-icon")).not.toBeNull();
});

it("shows the folder hint only in comfortable density and reserves the status and action columns", () => {
  const css = readFileSync("src/explorer/WorkingSet.css", "utf8");
  expect(css).toContain(':root[data-density="compact"] .working-set-detail { display: none; }');
  expect(css).toMatch(/\.working-set-git \{[^}]*flex: 0 0 16px;/);
  expect(css).toMatch(/\.working-set-action, \.working-set-action-slot \{ flex: 0 0 24px;/);
  // Each group's count sits in the rows' status column.
  expect(css).toMatch(/\.working-set-group-head \{[^}]*padding: 0 29px 0 var\(--glyph-side-row-pad-inline, 6px\);/);
  // No heading, seam or expansion of its own, and no share of a height.
  expect(css).not.toMatch(/\.working-set-(?:head|heading|seam|chevron|expand)\b|data-sized|max-height/);
});

it("scrolls its groups on their own under headings that stay in view, and gives each row's icon its feature's hue", () => {
  const css = readFileSync("src/explorer/WorkingSet.css", "utf8");
  expect(css).toMatch(/\.working-set-groups \{[^}]*flex: 1 1 auto;[^}]*min-height: 0;[^}]*overflow: auto;[^}]*padding: 0 var\(--glyph-space-2\) var\(--glyph-space-3\);/);
  expect(css).toMatch(/\.working-set-group-title \{[^}]*position: sticky;[^}]*top: 0;[^}]*background: var\(--chrome-surface/);
  expect(css).toContain(".working-set .working-set-open .explorer-entry-icon { color: var(--glyph-icon-neutral");
  expect(css).toContain('.working-set .working-set-icon[data-entry-icon="note"] { color: var(--glyph-hue-notes');
  expect(css).toContain('.working-set .working-set-icon[data-entry-icon="conversation"] { color: var(--glyph-hue-glyph');
  // Motion only on the shared tokens, and never on the split's geometry.
  for (const match of css.matchAll(/transition:\s*([^;]+);/g)) expect(match[1]).not.toMatch(/height|flex|max-height/);
  expect(css).not.toMatch(/\b\d+ms\b(?![^;]*var\()/);
});
