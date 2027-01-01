// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addBookmark, getBookmarks, replaceBookmarks } from "../bookmarks/store";
import { recordCommandUse } from "../command-palette/history";
import { WorkingSet } from "./WorkingSet";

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

/* happy-dom has no layout: give the tree, the set and the set's rows sizes. */
function layout(heights: Record<string, number>, rows = 0) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const height = Object.entries(heights).find(([name]) => this.classList.contains(name))?.[1] ?? 0;
    return { x: 0, y: 0, top: 0, left: 0, width: 240, height, right: 240, bottom: height, toJSON: () => ({}) } as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("working-set-groups") ? rows : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("working-set-groups") ? Math.max(0, (heights["working-set"] ?? 0) - 40) : 0;
  });
}
const explorer = (openFiles = ["/relay/src/app.ts"]) => mount(<div className="explorer"><div className="files-tree" />
  <WorkingSet root="/relay" openFiles={openFiles} changes={{}} onOpenFile={onOpen} /></div>);

it("resizes against the tree from its seam, by keyboard and pointer, and fits again on double-click", async () => {
  layout({ "files-tree": 400, "working-set": 120 });
  await explorer();
  const section = host.querySelector<HTMLElement>(".working-set")!;
  const seam = host.querySelector<HTMLElement>('[role="separator"]')!;
  expect(seam.getAttribute("aria-orientation")).toBe("horizontal");
  // The tree keeps 96px: 120 + 400 - 96. Naturally the set is as tall as its
  // rows, up to 40% of the 520px the two share.
  expect([seam.getAttribute("aria-valuenow"), seam.getAttribute("aria-valuemin"), seam.getAttribute("aria-valuemax")]).toEqual(["120", "88", "424"]);
  expect([section.style.height, section.style.maxHeight]).toEqual(["", "208px"]);
  const key = (name: string) => act(async () => { seam.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })); });
  await key("ArrowUp");
  // The size is remembered as the set's share of the space, in the same key.
  expect([section.style.height, localStorage.getItem("husk.workingSet.height")]).toEqual(["144px", "0.277"]);
  expect(section.hasAttribute("data-sized")).toBe(true);
  await key("End");
  expect(section.style.height).toBe("424px");
  await key("Home");
  expect(section.style.height).toBe("88px");
  await act(async () => {
    seam.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: 300, pointerId: 1 }));
    seam.dispatchEvent(new PointerEvent("pointermove", { clientY: 260, pointerId: 1 }));
    seam.dispatchEvent(new PointerEvent("pointerup", { clientY: 260, pointerId: 1 }));
  });
  // Dragging up by 40px grows the measured 120px section to 160px.
  expect([section.style.height, localStorage.getItem("husk.workingSet.height")]).toEqual(["160px", "0.308"]);
  // A press on the seam without a drag keeps the size.
  await act(async () => {
    seam.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: 300, pointerId: 1 }));
    seam.dispatchEvent(new PointerEvent("pointerup", { clientY: 300, pointerId: 1 }));
  });
  expect(localStorage.getItem("husk.workingSet.height")).toBe("0.308");
  await act(async () => { seam.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); });
  expect([section.style.height, localStorage.getItem("husk.workingSet.height")]).toEqual(["", null]);
  // Collapsed, the section is only its heading and offers no seam.
  await act(async () => host.querySelector<HTMLButtonElement>(".working-set-head")!.click());
  expect(host.querySelector('[role="separator"]')).toBeNull();
  expect([section.style.height, section.style.maxHeight]).toEqual(["", ""]);
});

it("keeps a remembered proportion when the sidebar's height changes, and honours an earlier height in pixels", async () => {
  localStorage.setItem("husk.workingSet.height", "0.25");
  const heights = { "files-tree": 400, "working-set": 120 };
  layout(heights);
  await explorer();
  const section = host.querySelector<HTMLElement>(".working-set")!;
  expect(section.style.height).toBe("130px");
  // A taller window: the set keeps a quarter of the space.
  heights["files-tree"] = 920;
  await explorer();
  expect(section.style.height).toBe("260px");
  // A short one: never under the set's minimum, nor over the tree's.
  heights["files-tree"] = 100;
  await explorer();
  expect(section.style.height).toBe("88px");
  await act(async () => root.unmount());
  root = createRoot(host);
  localStorage.setItem("husk.workingSet.height", "300");
  heights["files-tree"] = 400;
  await explorer();
  expect(host.querySelector<HTMLElement>(".working-set")!.style.height).toBe("300px");
});

it("does not grow on ArrowDown or Home when its rows are shorter than the minimum", async () => {
  layout({ "files-tree": 400, "working-set": 60 });
  await explorer();
  const seam = host.querySelector<HTMLElement>('[role="separator"]')!;
  for (const name of ["ArrowDown", "Home"]) {
    await act(async () => { seam.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })); });
  }
  expect(localStorage.getItem("husk.workingSet.height")).toBeNull();
  expect(host.querySelector<HTMLElement>(".working-set")!.style.height).toBe("");
});

it("expands over the tree for a while and restores, without remembering the expansion", async () => {
  localStorage.setItem("husk.workingSet.height", "0.25");
  layout({ "files-tree": 400, "working-set": 120 }, 600);
  await explorer();
  const section = host.querySelector<HTMLElement>(".working-set")!;
  const expand = () => host.querySelector<HTMLButtonElement>(".working-set-expand")!;
  expect(expand().getAttribute("aria-label")).toBe("Expand working set");
  await act(async () => expand().click());
  // All the room the tree can give, keeping its 96px.
  expect([section.style.height, section.hasAttribute("data-expanded")]).toEqual(["424px", true]);
  expect(expand().getAttribute("aria-label")).toBe("Restore working set size");
  expect(localStorage.getItem("husk.workingSet.height")).toBe("0.25");
  await act(async () => expand().click());
  expect([section.style.height, section.hasAttribute("data-expanded")]).toEqual(["130px", false]);
  // Escape inside the set restores it too, and goes no further.
  await act(async () => expand().click());
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  await act(async () => { host.querySelector<HTMLElement>(".working-set-open")!.dispatchEvent(escape); });
  expect([section.style.height, escape.defaultPrevented]).toEqual(["130px", true]);
  // So does collapsing: the set reopens at its remembered size.
  await act(async () => expand().click());
  await act(async () => host.querySelector<HTMLButtonElement>(".working-set-head")!.click());
  await act(async () => host.querySelector<HTMLButtonElement>(".working-set-head")!.click());
  expect(section.style.height).toBe("130px");
  expect(localStorage.getItem("husk.workingSet.height")).toBe("0.25");
});

it("offers expansion only while the rows overflow, in the action column the rows reserve", async () => {
  layout({ "files-tree": 400, "working-set": 120 }, 60);
  await explorer();
  expect(host.querySelector(".working-set-expand")).toBeNull();
  const heading = host.querySelector(".working-set-heading")!;
  expect([...heading.children].map((node) => node.className)).toEqual(["working-set-head", "working-set-action-slot"]);
  // Escape with nothing expanded is left to the rest of the app.
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  await act(async () => { host.querySelector<HTMLElement>(".working-set-open")!.dispatchEvent(escape); });
  expect(escape.defaultPrevented).toBe(false);
});

it("shows the folder hint only in comfortable density and reserves the status and action columns", () => {
  const css = readFileSync("src/explorer/WorkingSet.css", "utf8");
  expect(css).toContain(':root[data-density="compact"] .working-set-detail { display: none; }');
  expect(css).toMatch(/\.working-set-git \{[^}]*flex: 0 0 16px;/);
  expect(css).toMatch(/\.working-set-action, \.working-set-action-slot \{ flex: 0 0 24px;/);
  // The heading's chevron sits in the status column and each group's count too.
  expect(css).toMatch(/\.working-set-chevron \{[^}]*flex: 0 0 16px;/);
  expect(css).toMatch(/\.working-set-group-head \{[^}]*padding: 0 29px 0 var\(--glyph-side-row-pad-inline, 6px\);/);
});

it("keeps group headings in view over their rows, and gives each row's icon its feature's hue", () => {
  const css = readFileSync("src/explorer/WorkingSet.css", "utf8");
  expect(css).toMatch(/\.working-set-group-title \{[^}]*position: sticky;[^}]*top: 0;[^}]*background: var\(--chrome-surface/);
  expect(css).toContain(".working-set .working-set-open .explorer-entry-icon { color: var(--glyph-hue-files");
  expect(css).toContain('.working-set .working-set-icon[data-entry-icon="note"] { color: var(--glyph-hue-notes');
  expect(css).toContain('.working-set .working-set-icon[data-entry-icon="conversation"] { color: var(--glyph-hue-glyph');
  // Motion only on the shared tokens, and never on the split's geometry.
  for (const match of css.matchAll(/transition:\s*([^;]+);/g)) expect(match[1]).not.toMatch(/height|flex|max-height/);
  expect(css).not.toMatch(/\b\d+ms\b(?![^;]*var\()/);
});
