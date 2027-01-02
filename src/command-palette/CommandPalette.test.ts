// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@hugeicons/react", () => ({ HugeiconsIcon: () => null }));
const history = vi.hoisted(() => ({ recent: [] as string[], record: vi.fn() }));
vi.mock("./history", () => ({
  getCommandHistory: () => history.recent,
  getFrecencyScore: (id: string) => id === "old" ? 100 : 0,
  recordCommandUse: history.record,
}));
vi.mock("../lib/homeFolder", () => ({ useHomeFolder: () => "/Users/sam" }));
import { setWorkspaceRoot } from "../workspace/store";
import { CommandPalette, launcherHue, type Command, type LauncherKind } from "./CommandPalette";

let root: Root;
let host: HTMLDivElement;
const close = vi.fn();
const queryChanged = vi.fn();
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  history.recent = [];
  setWorkspaceRoot("");
  history.record.mockClear(); close.mockClear(); queryChanged.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

function Harness({ commands }: { commands: Command[] }) {
  const [query, setQuery] = useState("");
  return createElement(CommandPalette, {
    open: true, commands, inputValue: query,
    onInputChange: (value: string) => { setQuery(value); queryChanged(value); }, onClose: close,
  });
}
async function render(commands: Command[]) {
  await act(async () => { root.render(createElement(Harness, { commands })); });
  await settle();
}
async function settle() { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); }); }
function input() { return document.querySelector<HTMLInputElement>("[cmdk-input]")!; }
function items() { return [...document.querySelectorAll<HTMLElement>("[cmdk-item]")]; }
function item(label: string) { return items().find((row) => row.textContent?.includes(label))!; }
function button(label: string) { return [...document.querySelectorAll<HTMLButtonElement>("button")].find((row) => row.textContent === label)!; }
function footerButton(label: string) {
  return [...document.querySelectorAll<HTMLButtonElement>(".launcher-footer button")]
    .find((row) => row.textContent?.includes(label))!;
}
function sourcesButton() { return document.querySelector<HTMLButtonElement>(".launcher-sources-toggle")!; }
async function click(element: HTMLElement) { await act(async () => element.click()); await settle(); }
async function type(value: string) {
  await act(async () => {
    const field = input();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}
async function key(key: string, options: KeyboardEventInit = {}, target: EventTarget = input()) {
  await act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options })); });
  await settle();
}
function command(id: string, overrides: Partial<Command> = {}): Command {
  return { id, label: id, group: "General", run: vi.fn(), ...overrides };
}

it("lays out the search row, results and footer as siblings in one named dialog, and a press on its padding keeps the field", async () => {
  await render([command("one result")]);
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  const layout = dialog.querySelector<HTMLElement>(".search-dialog-layout")!;
  const field = layout.querySelector<HTMLElement>(".search-dialog-header")!;
  const results = layout.querySelector<HTMLElement>(".search-dialog-body")!;
  expect(dialog.classList.contains("search-dialog")).toBe(true);
  expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent).toBe("Command Center");
  expect(field.contains(input())).toBe(true);
  expect(results.contains(item("one result"))).toBe(true);
  expect(field.parentElement).toBe(layout);
  expect(results.parentElement).toBe(layout);
  // The footer is outside the scrolling body, so no result moves it.
  expect([...layout.children].filter((part) => part.tagName === "DIV").map((part) => part.className.split(" ")[0])).toEqual(["search-dialog-header", "search-dialog-body", "search-dialog-footer"]);
  expect(document.activeElement).toBe(input());
  const down = new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true });
  await act(async () => {
    layout.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
    layout.dispatchEvent(down);
    layout.click();
  });
  expect(down.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(input());
  expect(close).not.toHaveBeenCalled();
  await act(async () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" })));
  expect(close).toHaveBeenCalledOnce();
});

it("focuses search without a window overlay or scroll lock and dismisses on Escape", async () => {
  await render([command("Test")]);
  expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull();
  expect(document.body.hasAttribute("data-scroll-locked")).toBe(false);
  expect(document.activeElement).toBe(input());
  await key("Escape");
  expect(close).toHaveBeenCalledOnce();
});

it("dismisses outside the panel without running the selected command", async () => {
  const action = command("Test");
  await render([action]);
  await act(async () => {
    document.documentElement.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
  });
  expect(close).toHaveBeenCalledOnce();
  expect(action.run).not.toHaveBeenCalled();
});

it("renders Chats, Wallpaper, 2FA, and previously unknown producer groups", async () => {
  await render([
    command("Conversation", { kind: "session", group: "Chats" }),
    command("Mountain", { kind: "wallpaper", group: "Wallpaper" }),
    command("Account code", { kind: "totp", group: "2FA" }),
    command("Future result", { group: "New source" }),
  ]);
  expect(items().map((row) => row.textContent)).toEqual(["Conversation", "Account code", "Mountain", "Future result"]);
});

it("preserves every source icon while using the shared neutral Precision styling", async () => {
  const kinds: LauncherKind[] = [
    "command", "note", "file", "container", "k8s", "workflow", "job", "remote",
    "clipboard", "bookmark", "grep", "code", "totp", "session", "wallpaper", "ai",
  ];
  await render([
    ...kinds.map((kind) => command("badge-" + kind, { kind, group: kind })),
    command("default-command"),
  ]);
  for (const kind of kinds) {
    const badge = item("badge-" + kind).querySelector<HTMLElement>(".launcher-kind-icon");
    expect(badge?.tagName).toBe("SPAN");
    expect(badge?.dataset.kind).toBe(kind);
    expect(badge?.className).toBe("launcher-kind-icon");
  }
  const defaultBadge = item("default-command").querySelector<HTMLElement>(".launcher-kind-icon");
  expect(defaultBadge?.dataset.kind).toBe("command");
  expect(defaultBadge?.className).toBe("launcher-kind-icon");
});

it("keeps the secondary action off the row, in its description and the actions menu, and runs it from the keyboard", async () => {
  const run = vi.fn(); const copy = vi.fn();
  const saved = command("Saved path", { kind: "clipboard", run, secondary: { label: "Copy path", run: copy } });
  await render([saved]);
  expect(item("Saved path").textContent).toBe("Saved path");
  expect(item("Saved path").getAttribute("aria-description")).toBe("Copy path: Control+Enter");
  await key(".", { ctrlKey: true });
  expect(item("Copy path").querySelector("kbd")?.textContent).toBe("Ctrl+Enter");
  await key(".", { ctrlKey: true });
  await key("Enter", { ctrlKey: true });
  expect(copy).toHaveBeenCalledOnce(); expect(run).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce(); expect(history.record).toHaveBeenCalledWith("Saved path");
});

it("shows shortcuts as keycaps with a spoken name, and leaves every other hint in words", async () => {
  await render([
    command("new", { label: "New terminal tab", hint: "Ctrl/Cmd+T" }),
    command("reopen", { label: "Reopen relay", hint: "running · reattach · Ctrl/Cmd+Shift+T" }),
    command("carbon", { label: "Carbon", hint: "current" }),
  ]);
  const hint = (label: string) => item(label).querySelector(".launcher-item-hint")!;
  expect(hint("New terminal tab").querySelector("kbd")?.textContent).toBe("Ctrl+T");
  expect(hint("New terminal tab").querySelector(".sr-only")?.textContent).toBe("Control+T");
  expect(hint("Reopen relay").querySelector(".truncate")?.textContent).toBe("running · reattach");
  expect(hint("Reopen relay").querySelector("kbd")?.textContent).toBe("Ctrl+Shift+T");
  expect(hint("Reopen relay").getAttribute("title")).toBe("running · reattach · Ctrl+Shift+T");
  expect(hint("Carbon").textContent).toBe("current");
  expect(hint("Carbon").querySelector("kbd")).toBeNull();
});

it.each([
  {
    path: "src/components/Button.tsx",
    filename: "Button.tsx",
    directory: "src/components",
  },
  {
    path: "C:\\workspace\\src\\App.tsx",
    filename: "App.tsx",
    directory: "C:\\workspace\\src",
  },
  {
    path: "\\\\server\\share\\docs\\README.md",
    filename: "README.md",
    directory: "\\\\server\\share\\docs",
  },
])("shows a filename and its place without changing the destination: $path", async ({ path, filename, directory }) => {
  const run = vi.fn();
  await render([command("file-path", { label: path, kind: "file", group: "Files", run })]);
  const row = items()[0];
  expect(row.querySelector(".launcher-file-name")?.textContent).toBe(filename);
  expect(row.querySelector(".launcher-file-place")?.textContent).toBe(directory);
  expect(row.getAttribute("aria-label")).toBe(path);
  expect(row.getAttribute("title")).toBe(path);
  expect(row.getAttribute("data-value")).toBe("file-path");
  await key("Enter");
  expect(run).toHaveBeenCalledOnce();
  expect(history.record).toHaveBeenCalledWith("file-path");
});

it("distinguishes open files with the same basename using their path metadata", async () => {
  await render([
    command("open-a", {
      label: "index.ts", kind: "file", group: "Files",
      file: { path: "/repo/client/index.ts" }, keywords: "/repo/client/index.ts",
    }),
    command("open-b", {
      label: "index.ts", kind: "file", group: "Files",
      file: { path: "/repo/server/index.ts" }, keywords: "/repo/server/index.ts",
    }),
  ]);
  expect(items().map((row) => row.querySelector(".launcher-file-name")?.textContent)).toEqual(["index.ts", "index.ts"]);
  expect(items().map((row) => row.querySelector(".launcher-file-place")?.textContent))
    .toEqual(["/repo/client", "/repo/server"]);
  expect(items().map((row) => row.getAttribute("aria-label")))
    .toEqual(["/repo/client/index.ts", "/repo/server/index.ts"]);
  await type("repo/server");
  expect(items().map((row) => row.getAttribute("data-value"))).toEqual(["open-b"]);
  expect(items()[0].querySelector(".launcher-file-place .cmdk-match")?.textContent).toBe("repo/server");
});

it("keeps the remote host visible when displaying a file basename", async () => {
  const path = "/srv/app/index.ts";
  await render([command("remote-file", {
    label: "index.ts", kind: "file", group: "Files",
    file: { path, host: "deploy@production" }, detail: "deploy@production:" + path,
  })]);
  const row = items()[0];
  expect(row.querySelector(".launcher-file-name")?.textContent).toBe("index.ts");
  expect(row.querySelector(".launcher-file-place")?.textContent).toContain("deploy@production");
  expect(row.querySelector(".launcher-file-place")?.textContent).toContain("/srv/app");
  expect(row.getAttribute("aria-label")).toContain("deploy@production");
  expect(row.getAttribute("aria-label")).toContain(path);
  expect(row.getAttribute("title")).toBe(row.getAttribute("aria-label"));
});

it("projects full-path query highlights into both the directory and filename", async () => {
  await render([command("component", {
    label: "src/components/Button.tsx", kind: "file", group: "Files",
  })]);
  await type("components/bu");
  const row = items()[0];
  expect(row.getAttribute("data-value")).toBe("component");
  expect(row.querySelector(".launcher-file-place .cmdk-match")?.textContent).toContain("components");
  expect(row.querySelector(".launcher-file-name .cmdk-match")?.textContent).toBe("Bu");
});

it("does not turn file status, retry, code, or grep rows into filename results", async () => {
  const entries = [
    command("files:status", { label: "Could not search /workspace", kind: "file", group: "Files", status: true }),
    command("files:retry", { label: "Retry /workspace search", kind: "file", group: "Files", keepOpen: true }),
    command("code:result", { label: "src/parser.ts", kind: "code", group: "Code" }),
    command("grep:result", { label: "src/parser.ts:42", kind: "grep", group: "Files" }),
  ];
  await render(entries);
  expect(document.querySelector(".launcher-file-name")).toBeNull();
  for (const entry of entries) {
    const row = items().find((result) => result.getAttribute("data-value") === entry.id)!;
    expect(row.textContent).toBe(entry.label);
  }
  expect(item("Could not search /workspace").getAttribute("aria-disabled")).toBe("true");
});

it("shows workspace files by their folder there, apart from files elsewhere, and keeps each full path", async () => {
  setWorkspaceRoot("/Users/sam/code/relay");
  const file = (id: string, label: string, path: string, overrides: Partial<Command> = {}) =>
    command(id, { label, kind: "file", group: "Files", file: { path }, keywords: path, ...overrides });
  await render([
    file("a", "README.md", "README.md"),
    file("b", "src/cache/index.ts", "src/cache/index.ts"),
    file("c", "index.ts", "/Users/sam/code/relay/src/server/index.ts", { hint: "open" }),
    file("d", "todo.md", "/Users/sam/notes/todo.md", { hint: "open" }),
    file("e", "README.md", "/Users/sam/code/relay/relay/README.md"),
  ]);
  const row = (id: string) => items().find((entry) => entry.getAttribute("data-value") === id)!;
  const shown = (id: string) => [".launcher-file-name", ".launcher-file-state", ".launcher-file-place"].map((part) => row(id).querySelector(part)?.textContent);
  expect(shown("b")).toEqual(["index.ts", undefined, "src/cache"]);
  expect(shown("c")).toEqual(["index.ts", "open", "src/server"]);
  expect(shown("d")).toEqual(["todo.md", "open", "~/notes"]);
  // Both would read "README.md, relay".
  expect(shown("a")).toEqual(["README.md", undefined, "~/code/relay"]);
  expect(shown("e")).toEqual(["README.md", undefined, "relay/relay"]);
  expect(row("b").title).toBe("/Users/sam/code/relay/src/cache/index.ts");
  expect(row("c").getAttribute("aria-label")).toBe("/Users/sam/code/relay/src/server/index.ts, open");
  await type("src/ser");
  expect(row("c").querySelector(".launcher-file-place .cmdk-match")?.textContent).toBe("src/ser");
});

it("shows available Recent results newest-first, independently of frequency, with no duplicates", async () => {
  history.recent = ["missing", "new", "old"];
  await render([command("old"), command("new"), command("other")]);
  const recent = [...document.querySelectorAll("[cmdk-group]")].find((group) => group.textContent?.startsWith("Recent"))!;
  expect([...recent.querySelectorAll("[cmdk-item]")].map((row) => row.textContent)).toEqual(["new", "old"]);
  expect(items().map((row) => row.textContent)).toEqual(["new", "old", "other"]);
});

it("walks history newest-first with Alt+Up, skips missing rows, and returns with Alt+Down", async () => {
  history.recent = ["missing", "new", "gone", "old"];
  await render([command("old"), command("new")]);
  await key("ArrowUp", { altKey: true }); expect(input().value).toBe("new");
  await key("ArrowUp", { altKey: true }); expect(input().value).toBe("old");
  await key("ArrowDown", { altKey: true }); expect(input().value).toBe("new");
  await key("ArrowDown", { altKey: true }); expect(input().value).toBe("");
});

it("switches clickable scope filters without losing text, including clicking the active filter", async () => {
  await render([command("config", { kind: "file", group: "Files" })]);
  expect(sourcesButton().getAttribute("aria-expanded")).toBe("false");
  await type("notes: config");
  expect(document.querySelector('[aria-label="Clear Notes filter"]')?.classList.contains("launcher-scope-pill")).toBe(true);
  await click(sourcesButton());
  await click(button("Files")); expect(input().value).toBe("files: config");
  expect(sourcesButton().getAttribute("aria-expanded")).toBe("false");
  await click(sourcesButton());
  await click(button("Files")); expect(input().value).toBe("files: config");
  await click(sourcesButton());
  await click(button("All")); expect(input().value).toBe("config");
});

it("reaches source filters with Alt+S and never executes a result when activating a filter", async () => {
  const entry = command("config", { kind: "file", group: "Files" });
  await render([entry]); await type("config");
  await key("s", { altKey: true, code: "KeyS" });
  expect(sourcesButton().getAttribute("aria-expanded")).toBe("true");
  expect(sourcesButton().getAttribute("aria-controls")).toBe("launcher-source-filters");
  expect(document.activeElement).toBe(button("All"));
  await key("ArrowRight", {}, document.activeElement!);
  expect(document.activeElement).toBe(button("Command"));
  await key("ArrowRight", {}, document.activeElement!);
  await key("ArrowRight", {}, document.activeElement!);
  expect(document.activeElement).toBe(button("Files"));
  await key("Enter", {}, document.activeElement!);
  expect(entry.run).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
  // happy-dom does not synthesize the native button click after a keydown.
  await click(button("Files")); expect(input().value).toBe("files: config");
  expect(document.activeElement).toBe(input());
  await key("s", { altKey: true, code: "KeyS" });
  expect(document.activeElement).toBe(button("Files"));
  await key("Escape", {}, document.activeElement!);
  expect(document.activeElement).toBe(input()); expect(close).not.toHaveBeenCalled();
  expect(sourcesButton().getAttribute("aria-expanded")).toBe("false");
  const footerButton = document.querySelector<HTMLButtonElement>(".launcher-footer button")!;
  await key("Enter", {}, footerButton);
  expect(entry.run).not.toHaveBeenCalled();
});

it("preserves provider relevance scores instead of re-ranking indexed results by their labels", async () => {
  await render([
    command("strong", { label: "src/parser.ts", kind: "code", group: "Code", alwaysShow: true, searchScore: 40 }),
    command("weak", { label: "pod name parsing.ts", kind: "code", group: "Code", alwaysShow: true, searchScore: 2 }),
  ]);
  await type("code: pod name parsing");
  expect(items().map((row) => row.getAttribute("data-value"))).toEqual(["strong", "weak"]);
});

it("caps and counts matching rows only, and Show more preserves the query", async () => {
  const commands = [
    ...Array.from({ length: 12 }, (_, index) => command("file" + index, { label: "config " + index, kind: "file", group: "Files" })),
    ...Array.from({ length: 25 }, (_, index) => command("unrelated" + index, { kind: "file", group: "Files" })),
  ];
  await render(commands); await type("config");
  expect(items()).toHaveLength(9);
  expect(item("Show 4 more results")).toBeDefined();
  await click(item("Show 4 more results"));
  expect(input().value).toBe("files: config");
  expect(items()).toHaveLength(12); expect(close).not.toHaveBeenCalled();
});

it("Show more infers grep from Files results instead of changing it to filename search", async () => {
  await render(Array.from({ length: 10 }, (_, index) => command("hit" + index, { kind: "grep", group: "Files", alwaysShow: true })));
  await type("actual content");
  await click(item("Show 2 more results"));
  expect(input().value).toBe("grep: actual content");
  expect(items()).toHaveLength(10);
});

it("expands mixed-kind groups in place and shows a real empty state", async () => {
  await render(Array.from({ length: 10 }, (_, index) => command("zebra " + index, { kind: index % 2 ? "note" : "file", group: "Mixed" })));
  await click(item("Show 2 more results")); expect(items()).toHaveLength(10);
  await type("xxxxxxxxxx"); expect(items()).toHaveLength(0);
  expect(document.querySelector("[cmdk-empty]")?.textContent).toContain("No results found.");
  expect(document.querySelector("[cmdk-empty]")?.textContent).toContain("Try a command, file name");
});

it("clears an empty search, restores input focus, and never executes a result", async () => {
  const run = vi.fn();
  await render([command("Open Settings", { run })]);
  expect(input().placeholder).toBe("Search commands, files, and more…");
  await type("xxxxxxxxxx");
  expect(items()).toHaveLength(0);
  const clear = button("Clear search");
  expect(clear).toBeDefined();
  await key("Enter", {}, clear);
  expect(run).not.toHaveBeenCalled();
  await click(clear);
  expect(input().value).toBe("");
  expect(queryChanged).toHaveBeenLastCalledWith("");
  expect(document.activeElement).toBe(input());
  expect(items()).toHaveLength(1);
  expect(run).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it("keeps action-menu empty states recoverable without leaving the action menu", async () => {
  const run = vi.fn();
  await render([command("Settings", { run })]);
  await key(".", { ctrlKey: true });
  await type("xxxxxxxxxx");
  expect(document.querySelector("[cmdk-empty]")?.textContent).toContain("No matching actions.");
  await click(button("Clear search"));
  expect(input().placeholder).toContain("Filter actions");
  expect(items()).toHaveLength(1);
  expect(run).not.toHaveBeenCalled();
});

it("updates selection on pointer movement without executing, and allows keyboard navigation afterward", async () => {
  const first = command("first");
  const second = command("second");
  await render([first, second]);
  await act(async () => item("second").dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse", clientX: 30, clientY: 80 })));
  await settle();
  expect(item("second").getAttribute("aria-selected")).toBe("true");
  expect(second.run).not.toHaveBeenCalled();
  await key("ArrowUp");
  expect(item("first").getAttribute("aria-selected")).toBe("true");
});

it("supports real Arrow, Tab, Shift+Tab and Enter navigation without reordering the groups", async () => {
  const first = command("first", { group: "Notes", kind: "note" });
  const second = command("second", { group: "Files", kind: "file" });
  await render([second, first]);
  expect(items()[0].getAttribute("aria-selected")).toBe("true");
  await key("ArrowDown"); expect(items()[1].getAttribute("aria-selected")).toBe("true");
  await key("Tab", { shiftKey: true }); expect(items()[0].getAttribute("aria-selected")).toBe("true");
  await key("Tab"); await key("Enter");
  expect(second.run).toHaveBeenCalledOnce(); expect(first.run).not.toHaveBeenCalled(); expect(close).toHaveBeenCalledOnce();
});

it("does not execute during IME composition", async () => {
  const run = vi.fn(); const secondary = vi.fn();
  await render([command("thing", { run, secondary: { label: "Copy", run: secondary } })]);
  await key("Enter", { isComposing: true });
  await key("Enter", { isComposing: true, metaKey: true });
  expect(run).not.toHaveBeenCalled(); expect(secondary).not.toHaveBeenCalled();
});

const footer = () => document.querySelector<HTMLElement>(".launcher-footer")!;
const footerContext = () => footer().querySelector<HTMLElement>(".launcher-footer-context")!;

it("names the keys on the left of the footer and the result's actions on the right", async () => {
  await render([command("thing", { primaryLabel: "Stage command", secondary: { label: "Copy path", run: vi.fn() } })]);
  expect(footer().getAttribute("aria-live")).toBe("polite");
  const end = footer().querySelector(".search-dialog-footer-end")!;
  expect(sourcesButton().textContent).toBe("SourcesAlt+S");
  expect(end.contains(sourcesButton())).toBe(false);
  expect(footerContext().textContent).toBe("↑↓Navigate");
  expect(end.querySelector("button")?.textContent).toBe("ActionsCtrl+.");
  expect(end.querySelector(".launcher-primary kbd")?.textContent).toBe("Enter");
  expect(end.querySelector(".launcher-primary")?.textContent).toContain("Stage command");
  expect(footer().textContent).not.toContain("Copy path");
  // Recall of recent commands works from the field; its keys are in a tooltip.
  expect(footer().textContent).not.toContain("Recent");
  expect(footerContext().title).toBe("Recent commands (Alt+↑ / Alt+↓)");
  expect(input().getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown");
});

it("says in the footer what the selected row does not, and keeps a local file's path for its actions", async () => {
  const detail = "Docker colima · postgres:16 · a1b2c3d4e5f6";
  await render([
    command("db", { kind: "container", group: "Docker", detail }),
    command("file", { label: "README.md", kind: "file", group: "Files", file: { path: "/repo/README.md" }, detail: "/repo/README.md" }),
    command("remote", { label: "app.conf", kind: "file", group: "Files", file: { path: "/srv/app.conf", host: "prod" }, detail: "prod:/srv/app.conf" }),
    command("note", { label: "Plan", kind: "note", group: "Notes", detail: "/Users/sam/Notes/work/Plan.md" }),
    command("hit", { label: "src/a.ts:4", kind: "grep", group: "Grep", detail: "/repo/src/a.ts:4 · const answer = 42", context: "const answer = 42" }),
  ]);
  const select = async (id: string) => {
    const row = items().find((entry) => entry.getAttribute("data-value") === id)!;
    await act(async () => row.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" })));
    await settle();
  };
  await select("db");
  expect(footerContext().textContent).toBe(detail); expect(footerContext().title).toBe(detail);
  expect(footerContext().classList.contains("truncate")).toBe(true);
  await select("remote"); expect(footerContext().textContent).toBe("prod:/srv/app.conf");
  await select("note"); expect(footerContext().textContent).toBe("~/Notes/work"); expect(footerContext().title).toBe("/Users/sam/Notes/work/Plan.md");
  await select("hit"); expect(footerContext().textContent).toBe("const answer = 42"); expect(footerContext().title).toContain("/repo/src/a.ts:4");
  await select("file"); expect(footerContext().textContent).toBe("↑↓Navigate");
  expect(footer().textContent).not.toContain("/repo");
  await key(".", { ctrlKey: true });
  expect(document.querySelector(".launcher-target-name")?.textContent).toBe("README.md");
  expect(document.querySelector(".launcher-target-detail")?.textContent).toBe("/repo/README.md");
});

it("names no action when nothing can be run", async () => {
  await render([command("Settings")]);
  await type("xxxxxxxxxx");
  expect(footer().querySelector(".launcher-primary")).toBeNull();
  expect(footerButton("Actions")).toBeUndefined();
  expect(sourcesButton()).not.toBeNull();
});

it("lets an error and the action target's path be selected, unlike the dialog's own padding", async () => {
  await render([command("async", { detail: "/repo/a.ts", run: vi.fn().mockRejectedValue(new Error("Target disconnected")) })]);
  const press = async (selector: string) => {
    const down = new MouseEvent("mousedown", { bubbles: true, button: 0, cancelable: true });
    await act(async () => { document.querySelector(selector)!.dispatchEvent(down); });
    return down.defaultPrevented;
  };
  expect(await press("[cmdk-group-heading]")).toBe(true);
  await key("Enter");
  expect(await press('[role="alert"]')).toBe(false);
  await key(".", { ctrlKey: true });
  expect(await press(".launcher-target-detail")).toBe(false);
});

it("opens Actions and returns with Back without executing or losing the query", async () => {
  const run = vi.fn(); const copy = vi.fn();
  await render([command("configuration", { run, secondary: { label: "Copy path", run: copy } })]);
  await type("config");
  const actions = footerButton("Actions");
  expect(actions).toBeDefined();
  expect(actions.querySelector("kbd")).not.toBeNull();
  await key("Enter", {}, actions);
  expect(run).not.toHaveBeenCalled();
  expect(copy).not.toHaveBeenCalled();
  // happy-dom does not synthesize a native button click after keydown.
  await act(async () => actions.focus());
  await click(actions);
  expect(input().placeholder).toContain("Filter actions");
  expect(input().value).toBe("");
  expect(document.activeElement).toBe(input());
  expect(item("Copy path")).toBeDefined();
  const back = footerButton("Back");
  expect(back).toBeDefined();
  expect(back.querySelector("kbd")?.textContent).toMatch(/^esc$/i);
  await key("Enter", {}, back);
  expect(run).not.toHaveBeenCalled();
  expect(copy).not.toHaveBeenCalled();
  await click(back);
  expect(input().value).toBe("config");
  expect(input().placeholder).not.toContain("Filter actions");
  expect(document.activeElement).toBe(input());
  expect(run).not.toHaveBeenCalled();
  expect(copy).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it("opening confirmation runs nothing and focuses Cancel, never the destructive button", async () => {
  const run = vi.fn();
  await render([command("danger", { run, confirmation: { title: "Review command", description: "Terminal A\nrestart exact-service", confirmLabel: "Stage command" } })]);
  await key("Enter");
  expect(run).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Terminal A\nrestart exact-service");
  const surface = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  expect(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).toHaveLength(1);
  expect(document.getElementById(surface.getAttribute("aria-labelledby")!)?.textContent).toBe("Review command");
  expect(surface.querySelector(".search-dialog-body")?.textContent).toBe("Review commandTerminal A\nrestart exact-service");
  expect(surface.querySelector(".search-dialog-footer")?.contains(button("Cancel"))).toBe(true);
  expect(document.activeElement).toBe(button("Cancel"));
  await key("Enter", {}, document.activeElement!);
  expect(run).not.toHaveBeenCalled();
  await click(button("Cancel"));
  expect(input()).not.toBeNull(); expect(run).not.toHaveBeenCalled();
});

it("Escape cancels confirmation, then backs out of the action menu without running anything", async () => {
  const run = vi.fn();
  await render([command("danger", { run, confirmation: { title: "Confirm", description: "Exact target", confirmLabel: "Proceed" } })]);
  await key(".", { ctrlKey: true }); await key("Enter");
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  await key("Escape", {}, document.activeElement!);
  expect(input().placeholder).toContain("Filter actions"); expect(run).not.toHaveBeenCalled();
  await key("Escape"); expect(input().placeholder).not.toContain("Filter actions"); expect(close).not.toHaveBeenCalled();
});

it("supports confirmation on secondary keyboard actions and additional action-menu verbs", async () => {
  const secondary = vi.fn(); const extra = vi.fn();
  await render([command("thing", {
    secondary: { label: "Delete", run: secondary, confirmation: { title: "Delete?", description: "one target", confirmLabel: "Delete now" } },
    actions: [{ label: "Stage command", hint: "Restart", run: extra, confirmation: { title: "Restart?", description: "exact restart text", confirmLabel: "Stage" } }],
  })]);
  await key("Enter", { ctrlKey: true }); expect(secondary).not.toHaveBeenCalled();
  await click(button("Cancel")); await key(".", { metaKey: true });
  await type("Restart"); await key("Enter"); expect(extra).not.toHaveBeenCalled();
  await click(button("Stage")); expect(extra).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
});

it("waits for asynchronous success, records only success, and exposes retryable errors", async () => {
  let reject!: (reason: Error) => void;
  const run = vi.fn().mockImplementationOnce(() => new Promise<void>((_resolve, rejectPromise) => { reject = rejectPromise; })).mockResolvedValue(undefined);
  await render([command("async", { run })]); await key("Enter");
  expect(close).not.toHaveBeenCalled(); expect(history.record).not.toHaveBeenCalled(); expect(input().disabled).toBe(true);
  await act(async () => reject(new Error("Target disconnected"))); await settle();
  expect(document.querySelector('[role="alert"]')?.textContent).toBe("Target disconnected"); expect(input().disabled).toBe(false);
  expect(close).not.toHaveBeenCalled(); expect(history.record).not.toHaveBeenCalled();
  await click(item("async")); expect(close).toHaveBeenCalledOnce(); expect(history.record).toHaveBeenCalledWith("async");
});

it("failed confirmed actions keep the confirmation and error available", async () => {
  await render([command("async", { run: vi.fn().mockRejectedValue(new Error("Permission denied")), confirmation: { title: "Confirm", description: "one target", confirmLabel: "Proceed" } })]);
  await key("Enter"); await click(button("Proceed"));
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  expect(document.querySelector('[role="alert"]')?.textContent).toBe("Permission denied");
  expect(close).not.toHaveBeenCalled(); expect(history.record).not.toHaveBeenCalled();
});

it("keepOpen scope rows also stay open when invoked through their actions menu", async () => {
  const run = vi.fn();
  await render([command("scope", { label: "Search Files", keepOpen: true, run })]);
  await key(".", { ctrlKey: true }); await key("Enter");
  expect(run).toHaveBeenCalledOnce(); expect(close).not.toHaveBeenCalled(); expect(history.record).not.toHaveBeenCalled();
  expect(input().placeholder).not.toContain("Filter actions");
});

it.each(["resolve", "reject"])("ignores a stale async %s after closing and reopening", async (outcome) => {
  let resolve!: () => void;
  let reject!: (reason: Error) => void;
  const commands = [command("async", { run: () => new Promise<void>((yes, no) => { resolve = yes; reject = no; }) })];
  const show = async (open: boolean) => {
    await act(async () => root.render(createElement(CommandPalette, { open, commands, onClose: close })));
    await settle();
  };
  await show(true);
  await key("Enter");
  expect(input().disabled).toBe(true);
  await show(false);
  await show(true);
  await type("async");
  await act(async () => outcome === "resolve" ? resolve() : reject(new Error("Old failure")));
  await settle();
  expect(close).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(input().disabled).toBe(false);
  expect(input().value).toBe("async");
  expect(document.activeElement).toBe(input());
});

it("orders groups by their best match while typing and keeps scopes last", async () => {
  const { orderPaletteGroups } = await import("./CommandPalette");
  const ranks: Record<string, number> = { Wallpaper: 40, General: 90, Files: 10, Scopes: 99, "Ask AI": 99 };
  const rank = (name: string) => ranks[name] ?? 0;
  expect(orderPaletteGroups(["Wallpaper", "Scopes", "Files", "General", "Ask AI"], rank, true))
    .toEqual(["General", "Wallpaper", "Files", "Scopes", "Ask AI"]);
  expect(orderPaletteGroups(["Wallpaper", "Scopes", "Files", "General", "Mystery"], rank, false))
    .toEqual(["Files", "General", "Wallpaper", "Mystery", "Scopes"]);
});

it("reveals a programmatic selection in the result list and leaves manual scrolling alone", async () => {
  const hits = Array.from({ length: 20 }, (_, i) => command("terminal-" + i, { label: "Terminal " + i, group: "Terminals" }));
  await render(hits);
  const list = document.querySelector<HTMLElement>("[cmdk-list]")!;
  const layout = document.querySelector<HTMLElement>(".search-dialog-layout")!;
  const bounds = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 400, width: 400, x: 0, y: top, toJSON: () => ({}) } as DOMRect);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this === list) return bounds(160, 200);
    if (this.matches("[cmdk-group-heading]")) return bounds(168 - list.scrollTop, 20);
    if (this.matches("[cmdk-item]")) return bounds(188 + 40 * items().indexOf(this as HTMLElement) - list.scrollTop, 40);
    return bounds(0, 0);
  });
  // The list's own 8px padding counts, so the first result brings back the very top.
  list.style.scrollPaddingTop = "8px";
  list.scrollTop = 480;
  await type("terminal");
  expect(list.scrollTop).toBe(0);
  const selected = list.querySelector<HTMLElement>('[aria-selected="true"]')!;
  expect(selected.getBoundingClientRect().top).toBeGreaterThanOrEqual(160);
  expect(selected.getBoundingClientRect().bottom).toBeLessThanOrEqual(360);
  expect(layout.scrollTop).toBe(0);

  // A file can arrive ahead of the selected result while the user browses later rows.
  await act(async () => list.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 90 })));
  list.scrollTop = 240;
  await render([command("file:first", { label: "terminal", group: "Files", kind: "file", searchScore: 1000 }), ...hits]);
  expect(list.scrollTop).toBe(240);
  expect(input()).toBe(document.activeElement);
});

it("moves the highlight to a better result that arrives later, until the person navigates", async () => {
  const wallpaper = command("wallpaper:midnight", { label: "Midnight Circuit", group: "Wallpaper", alwaysShow: true });
  const readme = command("file:README.md", { label: "README.md", group: "Files", kind: "file", searchScore: 1000 });
  const extra = command("wallpaper:bloom", { label: "Signal Bloom", group: "Wallpaper", alwaysShow: true });
  await render([wallpaper, extra]);
  await type("README");
  expect(item("Midnight Circuit").getAttribute("aria-selected")).toBe("true");
  await render([readme, wallpaper, extra]);
  expect(item("README.md").getAttribute("aria-selected")).toBe("true");

  await key("ArrowDown");
  const chosen = items().find((row) => row.getAttribute("aria-selected") === "true")!.textContent;
  expect(chosen).not.toContain("README.md");
  await render([readme, command("file:a.md", { label: "a.md", group: "Files", kind: "file", searchScore: 2000 }), wallpaper, extra]);
  expect(items().find((row) => row.getAttribute("aria-selected") === "true")!.textContent).toBe(chosen);
});

function SeededHarness({ commands, initialInput }: { commands: Command[]; initialInput: string }) {
  const [query, setQuery] = useState("");
  return createElement(CommandPalette, { open: true, commands, inputValue: query, onInputChange: setQuery, onClose: close, initialInput });
}
const tabRow = (id: string, overrides: Partial<Command> = {}) =>
  command(id, { kind: "tab", group: "Tabs", transient: true, scopeOnly: true, ...overrides });

it("opens on its initial input, so the Tab Navigator opens scoped to open tabs", async () => {
  const commands = [command("Reload window"), tabRow("tab:term:1", { label: "relay" }), tabRow("tab:term:2", { label: "prod" })];
  await act(async () => { root.render(createElement(SeededHarness, { commands, initialInput: "tabs: " })); });
  await settle();
  expect(input().value).toBe("tabs: ");
  expect(document.querySelector('[aria-label="Clear Tabs filter"]')).not.toBeNull();
  expect(items().map((row) => row.textContent)).toEqual(["relay", "prod"]);
});

it("keeps scope-only rows out of all results, even when their words match", async () => {
  await render([command("Relay settings"), tabRow("tab:term:1", { label: "relay" })]);
  expect(items().map((row) => row.textContent)).toEqual(["Relay settings"]);
  await type("relay");
  expect(items().map((row) => row.getAttribute("data-value"))).toEqual(["Relay settings"]);
  await type("t: relay");
  expect(items().map((row) => row.getAttribute("data-value"))).toEqual(["tab:term:1"]);
});

it("sorts by the provider's order when nothing is typed, ahead of how often a row was used", async () => {
  // The history mock gives "old" a high frecency score.
  await render([tabRow("old", { order: 2 }), tabRow("b", { order: 1 }), tabRow("a", { order: 0 })]);
  await type("tabs: ");
  expect(items().map((row) => row.getAttribute("data-value"))).toEqual(["a", "b", "old"]);
  expect(items()[0].getAttribute("aria-selected")).toBe("true");
  // A better match still comes first while typing.
  await type("tabs: old");
  expect(items()[0].getAttribute("data-value")).toBe("old");
});

it("leaves navigation rows out of the palette's history", async () => {
  const row = tabRow("tab:term:2", { label: "prod" });
  await render([row]);
  await type("tabs: ");
  await key("Enter");
  expect(row.run).toHaveBeenCalledOnce();
  expect(history.record).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});

it("keeps a file row's visible hint in its accessible name", async () => {
  const path = "/repo/src/index.ts";
  await render([tabRow("tab:file:" + path, { label: "index.ts", file: { path }, hint: "unsaved · current" })]);
  await type("tabs: ");
  const row = items()[0];
  expect(row.querySelector(".launcher-file-name")?.textContent).toBe("index.ts");
  expect(row.getAttribute("aria-label")).toBe(`${path}, unsaved · current`);
  expect(row.getAttribute("title")).toBe(path);
});

const opened = { open: () => {} };
function OpenClose({ commands }: { commands: Command[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  opened.open = () => setOpen(true);
  return createElement(CommandPalette, { open, commands, inputValue: query, onInputChange: setQuery, onClose: () => { close(); setOpen(false); } });
}
async function runFrom(opener: HTMLElement, run: () => void) {
  opener.focus();
  await act(async () => { root.render(createElement(OpenClose, { commands: [command("Act", { run })] })); });
  await act(async () => opened.open());
  await settle();
  expect(document.activeElement).toBe(input());
  await key("Enter");
}
function onScreen(element: HTMLElement, shown = true) {
  vi.spyOn(element, "getClientRects").mockReturnValue((shown ? [{}] : []) as unknown as DOMRectList);
  return element;
}

it("returns keyboard focus to where it was opened from when a command leaves it nowhere", async () => {
  const terminal = onScreen(document.body.appendChild(document.createElement("textarea")));
  const run = vi.fn();
  await runFrom(terminal, run);
  expect(run).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(terminal);
  terminal.remove();
});

it("keeps focus where a command moved it, and never returns it to an opener the command hid or removed", async () => {
  const terminal = onScreen(document.body.appendChild(document.createElement("textarea")));
  const editor = document.body.appendChild(document.createElement("textarea"));
  await runFrom(terminal, () => editor.focus());
  expect(document.activeElement).toBe(editor);

  await runFrom(terminal, () => { onScreen(terminal, false); });
  expect(document.activeElement).not.toBe(terminal);

  onScreen(terminal);
  await runFrom(terminal, () => terminal.remove());
  expect(document.activeElement).not.toBe(terminal);
  expect(terminal.isConnected).toBe(false);
  editor.remove();
});

it("treats focus left in the closing palette or another inert surface as lost", async () => {
  const terminal = onScreen(document.body.appendChild(document.createElement("textarea")));
  for (const leftover of ["launcher-palette", "inert"]) {
    const surface = document.body.appendChild(document.createElement("div"));
    const field = surface.appendChild(document.createElement("input"));
    await runFrom(terminal, () => {
      // WebKit keeps the palette mounted and inert while it animates out.
      field.focus();
      if (leftover === "inert") surface.setAttribute("inert", ""); else surface.className = leftover;
    });
    expect(document.activeElement).toBe(terminal);
    surface.remove();
  }
  terminal.remove();
});

/* With motion off, the host drops the palette in the same render that closes
   it (useExitPresence), so the palette never sees itself close. */
function Dropping({ commands }: { commands: Command[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  opened.open = () => setOpen(true);
  return open ? createElement(CommandPalette, { open, commands, inputValue: query, onInputChange: setQuery, onClose: () => { close(); setOpen(false); } }) : null;
}

it("returns the keyboard when its host removes it as it closes, as it does with motion off", async () => {
  const terminal = onScreen(document.body.appendChild(document.createElement("textarea")));
  terminal.focus();
  await act(async () => { root.render(createElement(Dropping, { commands: [command("Act")] })); });
  await act(async () => opened.open());
  await settle();
  expect(document.activeElement).toBe(input());
  await key("Escape");
  await settle();
  expect(close).toHaveBeenCalledOnce();
  expect(document.querySelector(".launcher-palette")).toBeNull();
  expect(document.activeElement).toBe(terminal);
  terminal.remove();
});

it("never takes the keyboard from a palette that is open again", async () => {
  const terminal = onScreen(document.body.appendChild(document.createElement("textarea")));
  const surface = document.body.appendChild(document.createElement("div"));
  surface.className = "launcher-palette";
  surface.dataset.state = "open";
  const field = surface.appendChild(document.createElement("input"));
  try {
    await runFrom(terminal, () => field.focus());
    expect(document.activeElement).toBe(field);
  } finally {
    surface.remove();
    terminal.remove();
  }
});

it("drops from the Focus Capsule when anchored, and keeps where it opened until it has closed", async () => {
  const surface = () => document.querySelector<HTMLElement>(".launcher-palette")!;
  const show = (open: boolean, anchored: boolean) =>
    act(async () => { root.render(createElement(CommandPalette, { open, anchored, commands: [command("Act")], onClose: close })); });
  await show(true, true);
  await settle();
  expect(surface().classList.contains("launcher-palette-anchored")).toBe(true);
  // Leaving Focus from the palette: it closes where it was, never moving mid-exit.
  await show(true, false);
  expect(surface().classList.contains("launcher-palette-anchored")).toBe(true);
  await show(false, false);
  // The next opening takes its place from what holds then.
  await show(true, false);
  await settle();
  expect(surface().classList.contains("launcher-palette-anchored")).toBe(false);
  await show(false, true);
  await show(true, true);
  expect(surface().classList.contains("launcher-palette-anchored")).toBe(true);
});

it("gives every result the identity its feature wears everywhere, and statuses none", () => {
  expect(launcherHue("git-history", "command")).toBe("scm");
  expect(launcherHue("source-control", "command")).toBe("scm");
  expect(launcherHue("open-folder", "command")).toBe("files");
  expect(launcherHue("preview-file", "command")).toBe("files");
  expect(launcherHue("working-set", "command")).toBe("files");
  expect(launcherHue("docker", "command")).toBe("connect");
  expect(launcherHue("remotes", "command")).toBe("connect");
  expect(launcherHue("runbooks", "command")).toBe("flow");
  expect(launcherHue("ai-ask-pane", "command")).toBe("glyph");
  expect(launcherHue("home", "command")).toBe("glyph");
  // Utilities, settings and terminals are slate; an inherited name is not a feature.
  for (const id of ["settings", "new-terminal", "open-clipboard", "session-outline", "constructor", "to-string"]) expect(launcherHue(id, "command"), id).toBeUndefined();
  expect(launcherHue("tab:file:/work/readme.md", "tab")).toBe("files");
  expect(launcherHue("tab:ai", "tab")).toBe("glyph");
  expect(launcherHue("tab:3", "tab")).toBeUndefined();
  expect(launcherHue("note:1", "note")).toBe("notes");
  expect(launcherHue("session:7", "session")).toBe("glyph");
  expect(launcherHue("k8s:pod", "k8s")).toBe("connect");
  expect(launcherHue("grep:status", "grep", true)).toBeUndefined();
});
