// @vitest-environment happy-dom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
vi.mock("@tauri-apps/api/core", async importOriginal => ({
  ...await importOriginal<typeof import("@tauri-apps/api/core")>(), invoke: vi.fn(async () => null),
}));
const mock = vi.hoisted(() => ({
  workspace: "/repo", cwd: "/elsewhere", remote: { isRemote: false, host: undefined as string | undefined }, prefs: { showHidden: false },
  read: vi.fn(), home: vi.fn(), createFile: vi.fn(), createDir: vi.fn(), copy: vi.fn(), rename: vi.fn(), trash: vi.fn(),
  sshRead: vi.fn(), sshHome: vi.fn(), sshCreate: vi.fn(), sshRename: vi.fn(), sshDelete: vi.fn(), run: vi.fn(), toast: vi.fn(), ask: vi.fn(), snapshot: vi.fn(), unsaved: vi.fn(),
}));
vi.mock("../fs", () => ({ readDir: mock.read, homeDir: mock.home, createFile: mock.createFile, createDir: mock.createDir, copyPath: mock.copy, renamePath: mock.rename, trashPath: mock.trash }));
vi.mock("../remote/remoteFs", () => ({
  sshReadDir: mock.sshRead, sshHomeDir: mock.sshHome, sshCreateFile: mock.sshCreate, sshCreateDir: mock.sshCreate, sshCopyPath: mock.copy, sshRenamePath: mock.sshRename, sshDeletePath: mock.sshDelete }));
vi.mock("../remote/remoteFileProperties", () => ({ sshFileProperties: vi.fn(async () => ({})) }));
vi.mock("../workspace/store", () => ({ useWorkspaceRoot: () => mock.workspace }));
vi.mock("../ai/terminalContext", () => ({ useActiveTerminalCwd: () => mock.cwd, useActiveRemoteTerminal: () => mock.remote, getActiveRemoteTerminal: () => mock.remote, runInActiveTerminalResult: mock.run }));
vi.mock("../settings/preferences", () => ({ usePrefs: () => mock.prefs, setPrefs: (patch: Partial<typeof mock.prefs>) => Object.assign(mock.prefs, patch) }));
vi.mock("../editor/dirtyStore", () => ({ getFileState: () => "clean", getUnsavedPathWithin: mock.unsaved, subscribeDirty: () => () => {} }));
vi.mock("../git/client", () => ({ repositorySnapshot: mock.snapshot }));
vi.mock("../toast", () => ({ toast: mock.toast }));
vi.mock("../remote/store", () => ({ setActiveSshHost: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: mock.ask }));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn().mockResolvedValue(undefined) }));
vi.mock("./FilesSearch", () => ({ FilesSearch: ({ root, active }: { root: string; active: boolean }) => <div>Recursive search: {root} · {String(active)}<input autoFocus aria-label="Find files by name or path" /></div> }));
import { FileExplorer, treeIndentPx } from "./FileExplorer";
import { CommandCenterContext, commandCenterShortcut } from "../shell/menuShortcuts";
import { onFileChanged, onRepositoryFilesChanged } from "../editor/fileChanges";
const entry = (path: string, is_dir = false) => ({ path, name: path.split("/").pop()!, is_dir });
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>((yes) => { resolve = yes; }); return { promise, resolve }; };
let host: HTMLDivElement; let root: Root;
let props: Partial<ComponentProps<typeof FileExplorer>>;
const onOpen = vi.fn();
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks();
  mock.workspace = "/repo"; mock.cwd = "/elsewhere"; mock.remote = { isRemote: false, host: undefined }; mock.prefs.showHidden = false;
  mock.read.mockReset().mockImplementation(async (path: string) => path === "/repo" ? [entry("/repo/src", true), entry("/repo/.env"), entry("/repo/readme.md")] : path === "/repo/src" ? [entry("/repo/src/app.ts")] : []);
  mock.home.mockReset().mockResolvedValue("/home/local"); mock.snapshot.mockReset().mockResolvedValue(null); mock.unsaved.mockReset().mockReturnValue(null);
  mock.sshHome.mockReset().mockImplementation(async (name: string) => `/home/${name}`); mock.sshRead.mockReset().mockResolvedValue([]);
  for (const fn of [mock.createFile, mock.createDir, mock.rename, mock.copy, mock.trash, mock.sshDelete, mock.sshCreate, mock.sshRename]) fn.mockReset().mockResolvedValue(undefined);
  mock.ask.mockReset().mockResolvedValue(true); mock.run.mockReset().mockReturnValue({ ok: true }); onOpen.mockReset(); props = {};
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); });
const render = async (next: Partial<ComponentProps<typeof FileExplorer>> = {}) => { props = { ...props, ...next }; await act(async () => root.render(<FileExplorer onOpenFile={onOpen} {...props} />)); };
const button = (label: string) => [...document.querySelectorAll<HTMLElement>('button,[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]')].find((node) => node.getAttribute("aria-label") === label || node.textContent?.trim() === label)!;
const click = async (label: string) => { const node = button(label); expect(node, label).toBeDefined(); await act(async () => node.click()); };
const row = (path: string) => [...host.querySelectorAll<HTMLButtonElement>("[data-explorer-node]")].find((node) => node.dataset.explorerNode === path)!;
const key = async (node: Element, key: string, patch: KeyboardEventInit = {}) => { await act(async () => node.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key, ...patch }))); };
const input = async (node: HTMLInputElement, value: string) => { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(node, value); node.dispatchEvent(new Event("input", { bubbles: true })); }); };
const context = async (path: string) => { await act(async () => row(path).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 30, clientY: 40 }))); };
const settleMenuFocus = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const options = async () => {
  await settleMenuFocus(); await act(async () => button("Files options").focus());
  await key(button("Files options"), "ArrowDown"); await settleMenuFocus();
};
const option = async (label: string) => { await options(); await click(label); await settleMenuFocus(); };

it("keeps every folder level indented past its parent", () => {
  const levels = Array.from({ length: 11 }, (_, depth) => treeIndentPx(depth));
  expect(levels.slice(0, 6)).toEqual([0, 12, 24, 36, 48, 60]);
  for (let depth = 1; depth < levels.length; depth++) expect(levels[depth]).toBeGreaterThan(levels[depth - 1]);
  // The default 220px sidebar caps the indent at 60% of the row.
  expect(levels[10]).toBeLessThan(0.6 * 200);
});

it("defaults to the workspace, exposes hidden files and can follow a local terminal", async () => {
  await render(); expect(mock.read).toHaveBeenCalledWith("/repo"); expect(row("/repo/.env")).toBeUndefined();
  expect(host.querySelector("select")).toBeNull(); expect(host.querySelector('input[type="checkbox"]')).toBeNull();
  expect(host.querySelector(".files-scope")).toBeNull();
  expect(host.querySelector(".explorer")?.children[1]?.classList.contains("files-tree")).toBe(true);
  expect(button("Files options").getAttribute("aria-description")).toBe("Workspace folder: /repo");
  await options(); expect(button("Follow local terminal").getAttribute("aria-checked")).toBe("false");
  await key(document.activeElement!, "Escape"); await settleMenuFocus();
  await option("Show hidden files"); await render();
  expect(row("/repo/.env")).toBeDefined();
  await option("Follow local terminal");
  expect(mock.read).toHaveBeenCalledWith("/elsewhere");
  expect(button("Files options").getAttribute("aria-description")).toBe("Terminal folder: /elsewhere");
  await options(); expect(button("Follow local terminal").getAttribute("aria-checked")).toBe("true");
});

it("keeps the full location in Files options without a second header", async () => {
  mock.workspace = "/Users/dev/relay";
  await render();
  expect(host.querySelector(".files-scope")).toBeNull();
  expect(host.textContent).not.toContain("/Users/dev/");
  expect(button("Files options").getAttribute("title")).toContain("/Users/dev/relay");
  await options();
  expect(document.querySelector(".files-options-location")?.textContent).toBe("/Users/dev/relay");
});
it("gives Files header actions readable 16px glyphs and shared compact targets", async () => {
  await render();
  for (const label of ["Files options"]) {
    const action = button(label);
    expect(action.classList.contains("panel-header-action")).toBe(true);
    expect(action.querySelector("svg")?.getAttribute("width")).toBe("16");
    expect(action.querySelector("svg")?.getAttribute("height")).toBe("16");
  }
});

it("never uses a remote terminal cwd as a local filesystem root", async () => {
  mock.workspace = ""; mock.cwd = "/remote-only"; mock.remote = { isRemote: true, host: "prod" }; await render();
  expect(mock.read).toHaveBeenCalledWith("/home/local"); expect(mock.read).not.toHaveBeenCalledWith("/remote-only");
});

it("keeps expanded folders through refresh and exposes loading, error and retry states", async () => {
  const pending = deferred<ReturnType<typeof entry>[]>(); mock.read.mockReturnValueOnce(pending.promise); await render();
  expect(host.textContent).toContain("Loading folder…"); await act(async () => pending.resolve([entry("/repo/src", true)]));
  await act(async () => row("/repo/src").click()); expect(row("/repo/src/app.ts")).toBeDefined();
  await option("Refresh files"); expect(row("/repo/src/app.ts")).toBeDefined(); expect(row("/repo/src").getAttribute("aria-expanded")).toBe("true");
  mock.read.mockRejectedValue(new Error("Permission denied")); await option("Refresh files");
  expect(host.textContent).toContain("Could not refresh"); expect(host.textContent).toContain("Permission denied"); expect(host.textContent).not.toContain("This folder is empty");
  mock.read.mockResolvedValue([]); await click("Retry folder"); expect(host.textContent).toContain("This folder is empty");
});

it("refreshes for relevant file/repository changes and window focus, but not while inactive", async () => {
  vi.useFakeTimers(); await render(); mock.read.mockClear();
  await act(async () => { onFileChanged("/other/file"); vi.advanceTimersByTime(100); }); expect(mock.read).not.toHaveBeenCalled();
  await act(async () => { onFileChanged("/repo/file"); onRepositoryFilesChanged("/repo"); vi.advanceTimersByTime(100); }); expect(mock.read).toHaveBeenCalledTimes(1);
  await render({ active: false }); mock.read.mockClear(); mock.snapshot.mockClear();
  await act(async () => { window.dispatchEvent(new Event("focus")); onFileChanged("/repo/file"); vi.advanceTimersByTime(11_000); });
  expect(mock.read).not.toHaveBeenCalled(); expect(mock.snapshot).not.toHaveBeenCalled();
});

it("supports keyboard tree navigation, collapse and revealing a nested active file", async () => {
  await render({ activeFile: "/repo/src/app.ts" }); await act(async () => row("/repo/src").focus());
  await key(row("/repo/src"), "ArrowRight"); expect(row("/repo/src/app.ts")).toBeDefined();
  await key(row("/repo/src"), "ArrowDown"); expect(document.activeElement).toBe(row("/repo/src/app.ts"));
  await key(row("/repo/src/app.ts"), "ArrowLeft"); expect(document.activeElement).toBe(row("/repo/src"));
  await key(row("/repo/src"), "End"); expect(document.activeElement).toBe(row("/repo/readme.md"));
  await key(row("/repo/readme.md"), "Home"); expect(document.activeElement).toBe(row("/repo/src"));
  await option("Collapse all"); expect(row("/repo/src/app.ts")).toBeUndefined();
  await option("Reveal active file"); expect(document.activeElement).toBe(row("/repo/src/app.ts"));
  await option("Collapse all"); expect(row("/repo/src/app.ts")).toBeUndefined();
});

it("fetches metadata only for the clicked entry and expands properties without opening it", async () => {
  await render();
  expect(invoke).not.toHaveBeenCalledWith("file_properties", expect.anything());
  vi.mocked(invoke).mockResolvedValueOnce({ size: 1536, mode: "0644", modified: 1700000000 });
  await context("/repo/readme.md");
  expect(invoke).toHaveBeenCalledWith("file_properties", { path: "/repo/readme.md" });
  const menu = document.querySelector('[role="menu"]')!;
  expect(menu.textContent).toContain("1.5 KiB");
  await click("Properties");
  expect(menu.textContent).toContain("/repo/readme.md");
  expect(menu.textContent).toContain("0644");
  expect(menu.textContent).toContain("Modified");
  expect(onOpen).not.toHaveBeenCalled();
});

it("leaves actions available when a file disappears before its metadata arrives", async () => {
  await render();
  vi.mocked(invoke).mockRejectedValueOnce(new Error("missing"));
  await context("/repo/readme.md");
  await click("Properties");
  expect(document.querySelector('[role="menu"]')?.textContent).toContain("Unavailable");
  await click("Open");
  expect(onOpen).toHaveBeenCalledWith("/repo/readme.md", "readme.md");
});

it("opens a keyboard context menu and returns focus on Escape without running actions", async () => {
  await render(); await act(async () => row("/repo/readme.md").focus());
  await key(row("/repo/readme.md"), "F10", { shiftKey: true }); expect(document.querySelector('[role="menu"]')).not.toBeNull();
  expect(document.activeElement?.textContent).toBe("Open"); await key(document.activeElement!, "End"); expect(document.activeElement?.textContent).toBe("Move to Trash…");
  await key(document.activeElement!, "Escape"); expect(document.querySelector('[role="menu"]')).toBeNull(); expect(document.activeElement).toBe(row("/repo/readme.md"));
  expect(mock.trash).not.toHaveBeenCalled(); expect(onOpen).not.toHaveBeenCalled();
});

it("validates rename basenames and supports F2 without writing on invalid input", async () => {
  await render(); await key(row("/repo/readme.md"), "F2");
  const field = host.querySelector<HTMLInputElement>('[aria-label="Rename item"]')!;
  await input(field, "../outside"); await key(field, "Enter"); expect(mock.rename).not.toHaveBeenCalled(); expect(host.textContent).toContain("Use a name, not a path");
  await input(field, "renamed.md"); await key(field, "Enter"); expect(mock.rename).toHaveBeenCalledWith("/repo/readme.md", "/repo/renamed.md");
});

it("preserves intentional spaces in valid names rather than silently trimming them", async () => {
  await render(); await key(row("/repo/readme.md"), "F2");
  const field = host.querySelector<HTMLInputElement>('[aria-label="Rename item"]')!;
  await input(field, " spaced name.md "); await key(field, "Enter");
  expect(mock.rename).toHaveBeenCalledWith("/repo/readme.md", "/repo/ spaced name.md ");
});

it("uses local Trash only after confirmation and protects unsaved files", async () => {
  await render(); mock.unsaved.mockReturnValue("/repo/readme.md"); await context("/repo/readme.md"); await click("Move to Trash…");
  expect(mock.ask).toHaveBeenCalledWith(expect.stringContaining("restore it using your system Trash"), expect.anything()); expect(mock.trash).not.toHaveBeenCalled();
  mock.unsaved.mockReturnValue(null); await context("/repo/readme.md"); await click("Move to Trash…"); expect(mock.trash).toHaveBeenCalledWith("/repo/readme.md"); expect(mock.sshDelete).not.toHaveBeenCalled();
});

it("does not delete after the Files scope changes during confirmation", async () => {
  await render(); const answer = deferred<boolean>(); mock.ask.mockReturnValue(answer.promise); await context("/repo/readme.md"); await click("Move to Trash…");
  mock.workspace = "/new"; await render(); await act(async () => answer.resolve(true)); expect(mock.trash).not.toHaveBeenCalled();
});

it("rejects mismatched terminal hosts and reports idle-prompt refusals", async () => {
  await render(); mock.remote = { isRemote: true, host: "prod" }; await context("/repo/src"); await click("Use folder in active terminal"); expect(mock.run).not.toHaveBeenCalled();
  mock.remote = { isRemote: false, host: undefined }; mock.run.mockReturnValue({ ok: false, reason: "input-present", message: "Clear the prompt first" });
  await context("/repo/src"); await click("Use folder in active terminal"); expect(mock.run).toHaveBeenCalledWith("cd '/repo/src'");
  expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ message: "Clear the prompt first" }));
});

it("binds remote home requests to the host and never displays a late previous-host result", async () => {
  const first = deferred<string>(); mock.sshHome.mockImplementation((name: string) => name === "one" ? first.promise : Promise.resolve("/home/two"));
  await render({ remoteHost: "one" }); expect(host.textContent).toContain("Loading Files"); await render({ remoteHost: "two" });
  expect(mock.sshRead).toHaveBeenCalledWith("two", "/home/two"); await act(async () => first.resolve("/home/one"));
  expect(button("Files options").getAttribute("aria-description")).toBe("SSH folder: two:/home/two");
  expect(button("Files options").getAttribute("title")).toContain("two:/home/two");
  await options(); expect(document.querySelector(".files-options-location")?.textContent).toBe("two:/home/two");
  expect(mock.sshRead).not.toHaveBeenCalledWith("two", "/home/one");
});

it("makes remote permanent deletion and local-only search scope explicit", async () => {
  mock.sshRead.mockResolvedValue([entry("/home/prod/log.txt")]); await render({ remoteHost: "prod" });
  await options(); expect(document.body.textContent).toContain("recursive search is local only");
  await key(document.activeElement!, "Escape"); await settleMenuFocus(); await context("/home/prod/log.txt"); await click("Delete permanently…");
  expect(mock.ask).toHaveBeenCalledWith(expect.stringContaining("cannot be undone in Glyph"), expect.anything()); expect(mock.sshDelete).toHaveBeenCalledWith("prod", "/home/prod/log.txt");
});

it("keeps Files options keyboard-accessible and closes them when the sidebar is hidden", async () => {
  await render(); await options();
  expect(document.querySelector('[role="menuitemcheckbox"]')?.getAttribute("aria-checked")).toBe("false");
  expect(document.body.textContent).not.toContain("Reveal active file");
  await key(document.activeElement!, "Escape");
  expect(document.querySelector('[role="menu"]')).toBeNull();
  await options(); expect(document.querySelector('[role="menu"]')).not.toBeNull();
  await render({ active: false }); expect(document.querySelector('[role="menu"]')).toBeNull();
  await render({ active: true }); expect(document.querySelector('[role="menu"]')).toBeNull();
});

it("unmounts recursive search when closed so its previous filter cannot hide files", async () => {
  await render(); await option("Search files and contents"); expect(host.textContent).toContain("Recursive search: /repo");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Find files by name or path");
  await option("Close search and clear query"); expect(host.textContent).not.toContain("Recursive search:"); expect(row("/repo/readme.md")).toBeDefined();
});

it("locks repeated root creation and does not open its result in a newly selected workspace", async () => {
  const pending = deferred<void>(); mock.createFile.mockReturnValue(pending.promise); await render(); await option("New file");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("New file name");
  const field = host.querySelector<HTMLInputElement>('[aria-label="New file name"]')!; await input(field, "draft.ts");
  await act(async () => {
    field.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
    field.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
  });
  expect(mock.createFile).toHaveBeenCalledTimes(1); expect(mock.createFile).toHaveBeenCalledWith("/repo/draft.ts");
  mock.workspace = "/new"; await render(); await act(async () => pending.resolve()); expect(onOpen).not.toHaveBeenCalled();
});

it("keeps the header quiet: one accessible options menu, and no second sidebar toggle", async () => {
  await render();
  const actions = host.querySelector(".panel-header-actions")!;
  // The title bar's sidebar toggle, ⌘B / Ctrl+B and the rail hide the sidebar.
  expect([...actions.querySelectorAll("button")].map((node) => node.getAttribute("aria-label"))).toEqual(["Files options"]);
  expect(onOpen).not.toHaveBeenCalled();
  await option("New folder");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("New folder name");
  expect(host.querySelector('.enode-edit [data-entry-icon="folder"]')).not.toBeNull();
});

it("uses outline icons in both local and remote trees without replacing accessible names", async () => {
  await render();
  expect(row("/repo/src").querySelector('[data-entry-icon="folder"]')).not.toBeNull();
  expect(row("/repo/readme.md").querySelector('[data-entry-icon="document"]')).not.toBeNull();
  expect(row("/repo/readme.md").textContent).toBe("readme.md");
  expect(host.querySelector(".files-tree img")).toBeNull();
  await act(async () => row("/repo/src").click());
  expect(row("/repo/src").querySelector('[data-entry-icon="folder-open"]')).not.toBeNull();
  expect(row("/repo/src/app.ts").querySelector('[data-entry-icon="code"]')).not.toBeNull();
  mock.sshRead.mockResolvedValue([entry("/home/prod/config.json")]);
  await render({ remoteHost: "prod" });
  expect(row("/home/prod/config.json").querySelector('[data-entry-icon="config"]')).not.toBeNull();
  await options();
  expect(button("Search files and contents")).toBeUndefined();
  expect(button("New file")).toBeDefined();
  expect(button("New folder")).toBeDefined();
});

it("ignores a stale directory read when a newer refresh finishes first", async () => {
  const old = deferred<ReturnType<typeof entry>[]>(); mock.read.mockReturnValueOnce(old.promise); await render();
  mock.read.mockResolvedValue([entry("/repo/current.txt")]); await option("Refresh files"); expect(row("/repo/current.txt")).toBeDefined();
  await act(async () => old.resolve([entry("/repo/stale.txt")]));
  expect(row("/repo/current.txt")).toBeDefined(); expect(row("/repo/stale.txt")).toBeUndefined();
});

it("only sends remote folder changes to the exact known host", async () => {
  mock.sshRead.mockResolvedValue([entry("/home/prod/project", true)]); mock.remote = { isRemote: true, host: "other" };
  await render({ remoteHost: "prod" }); await context("/home/prod/project"); await click("Use folder in active terminal"); expect(mock.run).not.toHaveBeenCalled();
  mock.remote = { isRemote: true, host: "prod" }; await context("/home/prod/project"); await click("Use folder in active terminal");
  expect(mock.run).toHaveBeenCalledExactlyOnceWith("cd '/home/prod/project'");
});

it("displays control characters explicitly and never sends such paths to a terminal", async () => {
  mock.read.mockResolvedValue([entry("/repo/line\nfolder", true)]); await render();
  expect(host.textContent).toContain("line\\u000afolder"); await context("/repo/line\nfolder"); await click("Use folder in active terminal");
  expect(mock.run).not.toHaveBeenCalled(); expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "This path contains terminal control characters" }));
});

it("pins a local file into the working set from its menu and unpins it again, holding no Working Set of its own", async () => {
  const { getBookmarks, replaceBookmarks } = await import("../bookmarks/store");
  replaceBookmarks([]);
  await render();
  // The Working Set is the contextual panel's view now (src/outline): one
  // place, and the tree keeps the sidebar's whole height with no divider.
  expect(host.querySelector(".working-set")).toBeNull();
  expect(host.querySelector('[role="separator"]')).toBeNull();
  expect(host.querySelector(".explorer")?.lastElementChild?.classList.contains("files-tree")).toBe(true);
  await context("/repo/readme.md");
  await click("Add to working set");
  expect(getBookmarks().map((bookmark) => [bookmark.type, bookmark.path])).toEqual([["file", "/repo/readme.md"]]);
  await context("/repo/readme.md");
  await click("Remove from working set");
  expect(getBookmarks()).toEqual([]);
  await context("/repo/src");
  expect(button("Add to working set")).toBeUndefined();
  expect(host.querySelector(".working-set")).toBeNull();
});

it("ends tree rows with the Working Set's git letters, U for untracked and ! for a conflict, named in words", async () => {
  mock.read.mockImplementation(async (path: string) => path === "/repo" ? [entry("/repo/new.ts"), entry("/repo/clash.ts"), entry("/repo/edit.ts"), entry("/repo/clean.ts")] : []);
  mock.snapshot.mockResolvedValue({ repoRoot: "/repo", files: [
    { path: "new.ts", index: "?", work: "?" }, { path: "clash.ts", index: "U", work: "U" }, { path: "edit.ts", index: " ", work: "M" },
  ] });
  await render();
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const letter = (path: string) => row(path).querySelector<HTMLElement>(".enode-git");
  expect(["new", "clash", "edit"].map((name) => letter(`/repo/${name}.ts`)?.textContent)).toEqual(["U", "!", "M"]);
  expect(["new", "clash", "edit"].map((name) => letter(`/repo/${name}.ts`)?.dataset.git)).toEqual(["U", "!", "M"]);
  expect(["new", "clash", "edit"].map((name) => letter(`/repo/${name}.ts`)?.title)).toEqual(["Git: Untracked", "Git: Conflict", "Git: Modified"]);
  expect(letter("/repo/clean.ts")).toBeNull();
});

it("ends each entry's menu with the Command Center as its own group when the workspace offers it, and never with Recall", async () => {
  const open = vi.fn();
  await act(async () => root.render(<CommandCenterContext.Provider value={open}><FileExplorer onOpenFile={onOpen} /></CommandCenterContext.Provider>));
  // The label without the shortcut hint, which is aria-hidden.
  const label = (node: Element) => [...node.childNodes]
    .filter((child) => !(child instanceof Element && child.getAttribute("aria-hidden") === "true")).map((child) => child.textContent).join("").trim();
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')];
  await context("/repo/readme.md");
  let labels = items().map(label);
  // The Properties toggle heads every entry menu; the entry's own actions follow it.
  expect(labels.slice(0, 2)).toEqual(["Properties", "Open"]);
  expect(labels.slice(-1)[0]).toBe("Command Center…");
  expect(labels.filter((entry) => entry === "Command Center…")).toHaveLength(1);
  expect(labels).not.toContain("Search command history…");
  const center = items().slice(-1)[0];
  expect(center.classList.contains("files-menu-group")).toBe(true);
  expect(center.getAttribute("aria-keyshortcuts")).toBe(commandCenterShortcut().aria);
  expect(center.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe(commandCenterShortcut().label);
  await act(async () => center.click());
  expect(open).toHaveBeenCalledExactlyOnceWith();
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(onOpen).not.toHaveBeenCalled(); expect(mock.run).not.toHaveBeenCalled();
  await context("/repo/src");
  labels = items().map(label);
  expect(labels.slice(0, 2)).toEqual(["Properties", "New File"]);
  expect(labels.slice(-1)[0]).toBe("Command Center…");
});
