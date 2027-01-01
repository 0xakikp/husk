// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TermTab } from "../useTerminalTabs";
import type { ClosedTerminal } from "../terminal/closedTerminals";

const fx = vi.hoisted(() => ({
  prefs: { userName: "", aiEnabled: true, startupView: "home" as "home" | "workspace" | "terminal" },
  root: "",
  statuses: new Map<number, unknown>(),
  states: new Map<number, { state: string }>(),
  listeners: new Set<() => void>(),
  sessions: [] as unknown[],
  workflows: [] as unknown[],
  notes: [] as unknown[],
  connections: [] as unknown[],
  connected: [] as string[],
  projectRoots: [] as string[],
  bookmarks: [] as unknown[],
  buckets: [] as unknown[],
  git: { isRepo: vi.fn(), branchState: vi.fn(), status: vi.fn() },
  subscribe(_leafId: number, listener: () => void) {
    fx.listeners.add(listener);
    return () => { fx.listeners.delete(listener); };
  },
}));
vi.mock("../settings/preferences", () => ({ usePrefs: () => fx.prefs }));
vi.mock("../workspace/store", () => ({ useWorkspaceRoot: () => fx.root }));
vi.mock("../workspace/projectRoots", () => ({ useProjectRoots: () => fx.projectRoots }));
vi.mock("../bookmarks/store", () => ({ useBookmarks: () => fx.bookmarks }));
vi.mock("../ai/sessionStore", () => ({ useSessions: () => fx.sessions }));
vi.mock("../workflows/store", () => ({ useWorkflows: () => fx.workflows }));
vi.mock("../notes/store", () => ({ getRecentNoteEntries: () => fx.notes }));
vi.mock("../remote/connectionManager", () => ({ useConnections: () => fx.connections }));
vi.mock("../remote/connectionStore", () => ({ useConnectedHosts: () => fx.connected }));
vi.mock("../timeline/store", () => ({ listTimelineWorkspaces: () => Promise.resolve(fx.buckets), isTimelineRecordingEnabled: () => true }));
vi.mock("../git/client", () => fx.git);
vi.mock("../terminal/registry", () => ({ getSessionStatus: (id: number) => fx.states.get(id) ?? { state: "ready" }, subscribeSessionStatus: fx.subscribe }));
vi.mock("../terminal/statusBarState", () => ({ getTerminalStatus: (id: number) => fx.statuses.get(id) ?? null, subscribeTerminalStatus: fx.subscribe }));
import { HomeView, type HomeActions } from "./HomeView";
import { HomeSidebarContext } from "./HomeContext";

const SECRET = "export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789";
let root: Root, host: HTMLDivElement;
const actions = {
  onReturn: vi.fn(), onNewTerminal: vi.fn(), onOpenFolder: vi.fn<() => Promise<boolean>>(), onOpenCommandCenter: vi.fn(),
  onAskGlyph: vi.fn(), onOpenWorkspace: vi.fn(), onSelectPane: vi.fn(), onReopenClosed: vi.fn(), onOpenConversation: vi.fn(),
  onOpenNote: vi.fn(), onOpenWorkflows: vi.fn(), onOpenRemote: vi.fn(), onOpenSourceControl: vi.fn(), onChangeStartup: vi.fn(),
  onShowWalkthrough: vi.fn(),
} satisfies HomeActions;

const status = (leafId: number, patch: Record<string, unknown> = {}) => ({
  leafId, scopeKey: "local", scope: "local", host: null, cwd: "/work/glyph", atPrompt: true, promptRevision: 1,
  command: "", startedAt: null, lastRun: null, ...patch,
});
const tab = (id: number, title: string, root: TermTab["root"]) => ({ id, title, root, focused: 0 }) as unknown as TermTab;
const leaf = (id: number, extra: Record<string, unknown> = {}) => ({ kind: "leaf" as const, id, ...extra });

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.assign(fx.prefs, { userName: "", aiEnabled: true, startupView: "home" });
  fx.root = "";
  for (const store of [fx.statuses, fx.states, fx.listeners]) store.clear();
  fx.sessions = []; fx.workflows = []; fx.notes = []; fx.connections = []; fx.connected = [];
  fx.projectRoots = []; fx.bookmarks = []; fx.buckets = [];
  fx.git.isRepo.mockResolvedValue(true);
  fx.git.branchState.mockResolvedValue({ branch: "main", detached: false, unborn: false, upstream: null, upstreamGone: false, ahead: 0, behind: 0 });
  fx.git.status.mockResolvedValue([]);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function render(tabs: TermTab[] = [], closed: ClosedTerminal[] = []) {
  await act(async () => root.render(<HomeView tabs={tabs} closed={closed} {...actions} />));
  await act(async () => { await Promise.resolve(); });
}
const home = () => host.querySelector<HTMLElement>('[aria-label="Home"]')!;
const button = (label: string) => Array.from(home().querySelectorAll("button")).find((el) => el.textContent?.includes(label) || el.getAttribute("aria-label") === label);
const section = (title: string) => Array.from(home().querySelectorAll("section")).find((el) => el.querySelector("h2")?.textContent === title)!;
/* Hints are the shared tooltip plus a hidden description that is always read. */
const description = (el: Element) => document.getElementById(el.getAttribute("aria-describedby") ?? "")?.textContent ?? "";
const everything = () => `${home().textContent} ${Array.from(home().querySelectorAll("*")).map((el) => Array.from(el.attributes).map((a) => a.value).join(" ")).join(" ")}`;

it("is honest when there is nothing yet, and starts nothing on its own", async () => {
  await render();
  expect(home().querySelector("h1")?.textContent).toMatch(/^Good (morning|afternoon|evening)\.$/);
  expect(home().textContent).toContain("No folder open yet");
  expect(home().textContent).toContain("No shells running");
  expect(section("Open sessions").textContent).toContain("No terminals are open.");
  expect(section("Pick up here").textContent).toContain("Conversations, tasks and notes you return to appear here.");
  expect(section("Workspaces").textContent).toContain("Open a folder to start a workspace.");
  expect(section("Connections").textContent).toContain("No saved SSH connections.");
  expect(section("Saved workflows").textContent).toContain("Workflows you save appear here.");
  expect(document.activeElement).toBe(button("Open a folder"));
  expect(fx.git.isRepo).not.toHaveBeenCalled();
  for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
});

it("continues the real workspace: branch, live shells and changes, and never an exited shell as running", async () => {
  fx.root = "/work/glyph";
  fx.prefs.userName = "Jules";
  fx.git.status.mockResolvedValue(["src/a.ts", "src/b.ts", "src/c.ts", "README.md"].map((path) => ({ path, index: " ", work: "M", staged: false, unstaged: true, conflicted: false })));
  fx.statuses.set(1, status(1, { atPrompt: false, command: "npm test", startedAt: 10 }));
  fx.statuses.set(2, status(2, { atPrompt: false, command: "npm run dev", startedAt: 10 }));
  fx.states.set(2, { state: "exited" });
  await render([tab(1, "glyph", { kind: "split", id: 9, dir: "row", ratio: 0.5, a: leaf(1), b: leaf(2) })]);

  expect(home().querySelector("h1")?.textContent).toContain(", Jules.");
  expect(home().textContent).toContain("main · 1 shell · 4 changes");
  // Changed files as the Working Set lists them: the file's icon, its name,
  // its folder and its letter; the words are in the control's name.
  const changes = home().querySelector<HTMLButtonElement>(".glyph-home__changes")!;
  expect(changes.getAttribute("aria-label")).toBe("Changed files: src/a.ts, modified; src/b.ts, modified; src/c.ts, modified; and 1 more in Source Control");
  expect([...changes.querySelectorAll(".glyph-home__change")].map((row) => [
    row.querySelector(".explorer-entry-icon")?.getAttribute("data-entry-icon"),
    row.querySelector(".glyph-home__change-name")?.textContent,
    row.querySelector(".glyph-home__change-folder")?.textContent,
    row.querySelector(".glyph-home__change-git")?.textContent,
  ])).toEqual([["code", "a.ts", "src", "M"], ["code", "b.ts", "src", "M"], ["code", "c.ts", "src", "M"]]);
  expect(changes.textContent).toContain("and 1 more in Source Control");
  expect(everything()).not.toContain("README.md");
  await act(async () => changes.click());
  expect(actions.onOpenSourceControl).toHaveBeenCalledOnce();
  const previews = home().querySelectorAll(".glyph-home__shell");
  expect(previews).toHaveLength(1);
  expect(previews[0].textContent).toContain("npm test");
  expect(previews[0].textContent).toContain("Running");
  expect(home().textContent).not.toContain("npm run dev");
  const rows = Array.from(section("Open sessions").querySelectorAll("li")).map((li) => li.textContent);
  expect(rows).toEqual(["glyph · pane 1Running", "glyph · pane 2Exited"]);
  expect(document.activeElement).toBe(button("Return to workspace"));

  // The running shell exits while Home is open: the preview stops claiming it runs.
  fx.states.set(1, { state: "exited" });
  await act(async () => { for (const listener of [...fx.listeners]) listener(); });
  expect(home().textContent).toContain("No shells running");
  expect(home().textContent).not.toContain("npm test");
});

it("never shows sensitive command text or any terminal output", async () => {
  fx.root = "/work/glyph";
  fx.statuses.set(1, status(1, { atPrompt: false, command: SECRET, startedAt: 10 }));
  fx.statuses.set(2, status(2, { lastRun: { command: "mysql --password=hunter2 app", exitCode: 0, durationMs: 40, at: 5 } }));
  await render([tab(1, "one", leaf(1)), tab(2, "two", leaf(2))]);
  const text = everything();
  expect(text).toContain("Sensitive command hidden");
  expect(text).not.toContain("ghp_");
  expect(text).not.toContain("hunter2");
  expect(text).not.toMatch(/GITHUB_TOKEN|password=/);
});

it("marks restored panes as new shells and closed terminals as reopenable, never replayed", async () => {
  fx.root = "/work/glyph";
  fx.statuses.set(1, status(1));
  const closed = [
    { id: 40, title: "server", root: leaf(5), focused: 5, closedAt: 0, live: true, expiresAt: Date.now() + 60_000, cwd: "/work/glyph", panes: 1 },
    { id: 41, title: "old", root: leaf(6), focused: 6, closedAt: 0, live: false, expiresAt: null, cwd: "/work/web", panes: 2 },
  ] as ClosedTerminal[];
  await render([tab(1, "glyph", leaf(1, { restored: true, initialCwd: "/work/glyph" }))], closed);
  expect(home().querySelector(".glyph-home__shell")?.textContent).toContain("new shell in the saved folder");
  const rows = Array.from(section("Open sessions").querySelectorAll("button"));
  expect(rows.map((row) => row.textContent)).toEqual(["glyphAt prompt", "serverClosed · still running", "oldSaved layout"]);
  expect(description(rows[0])).toContain("Commands are never replayed");
  expect(description(rows[2])).toContain("starts new shells");
  await act(async () => rows[2].click());
  expect(actions.onReopenClosed).toHaveBeenCalledWith(41);
  expect(actions.onSelectPane).not.toHaveBeenCalled();
});

it("invokes only the action that was chosen", async () => {
  fx.root = "/work/glyph";
  fx.connections = [{ id: "c1", name: "staging", host: "staging.example.test", user: "deploy", port: 22, password: "never-shown" }];
  fx.connected = [];
  fx.workflows = [{ id: "w1", name: "Release", steps: ["npm test"] }];
  fx.notes = [{ path: "/notes/Plan.md" }];
  fx.projectRoots = ["/work/api"];
  await render();
  expect(everything()).not.toContain("never-shown");
  await act(async () => button("staging")!.click());
  expect(actions.onOpenRemote).toHaveBeenCalledWith("staging.example.test");
  await act(async () => button("api")!.click());
  expect(actions.onOpenWorkspace).toHaveBeenCalledWith("/work/api");
  await act(async () => button("Plan")!.click());
  expect(actions.onOpenNote).toHaveBeenCalledWith("/notes/Plan.md");
  await act(async () => button("Release")!.click());
  expect(actions.onOpenWorkflows).toHaveBeenCalledOnce();
  await act(async () => button("New terminal")!.click());
  await act(async () => button("Command Center")!.click());
  await act(async () => button("Take the walkthrough")!.click());
  for (const [name, action] of Object.entries(actions)) {
    const expected = ["onOpenRemote", "onOpenWorkspace", "onOpenNote", "onOpenWorkflows", "onNewTerminal", "onOpenCommandCenter", "onShowWalkthrough"].includes(name);
    expect(action, name).toHaveBeenCalledTimes(expected ? 1 : 0);
  }
  home().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(actions.onReturn).toHaveBeenCalledOnce();
});

it("leaves Ask Glyph, tasks and conversations out when AI is off", async () => {
  fx.prefs.aiEnabled = false;
  fx.sessions = [{ id: "s1", name: "Secret plan chat", messages: [{ role: "user", content: "x" }], source: "ai-tab", createdAt: 0, updatedAt: Date.now() }];
  await render();
  expect(button("Ask Glyph")).toBeUndefined();
  expect(home().textContent).not.toContain("Secret plan chat");
  expect(section("Pick up here").textContent).toContain("Notes you return to appear here.");
  fx.prefs.aiEnabled = true;
  await render();
  expect(button("Ask Glyph")).toBeDefined();
  expect(section("Pick up here").textContent).toContain("Secret plan chat");
});

it("guards the folder picker: one request at a time, and a generic error", async () => {
  let finish!: (chosen: boolean) => void;
  actions.onOpenFolder.mockImplementationOnce(() => new Promise<boolean>((resolve) => { finish = resolve; }));
  await render();
  await act(async () => button("Open a folder")!.click());
  expect(button("Opening picker…")!.disabled).toBe(true);
  await act(async () => button("Opening picker…")!.click());
  expect(actions.onOpenFolder).toHaveBeenCalledOnce();
  await act(async () => finish(false));
  expect(button("Open a folder")!.disabled).toBe(false);
  expect(home().querySelector('[role="alert"]')).toBeNull();

  actions.onOpenFolder.mockRejectedValueOnce(new Error("/Users/private/path: native failure"));
  await act(async () => button("Open folder")!.click());
  expect(home().querySelector('[role="alert"]')?.textContent).toBe("Could not open the folder picker. Please try again.");
  expect(home().textContent).not.toContain("native failure");
});

it("leaves workspaces, connections and workflows to the sidebar while it is showing them", async () => {
  fx.projectRoots = ["/work/api"];
  fx.workflows = [{ id: "w1", name: "Release", steps: ["npm test"] }];
  await act(async () => root.render(<HomeView tabs={[]} closed={[]} contextInSidebar {...actions} />));
  for (const title of ["Workspaces", "Connections", "Saved workflows"]) expect(section(title), title).toBeUndefined();
  expect(section("Open sessions")).toBeDefined();
  expect(section("Pick up here")).toBeDefined();
  expect(button("api")).toBeUndefined();
  expect(button("Release")).toBeUndefined();
});

it("gives the sidebar Home's workspaces, connections and saved workflows, each opening only its own destination", async () => {
  fx.root = "/work/glyph";
  fx.projectRoots = ["/work/glyph", "/work/api"];
  fx.connections = [{ id: "c1", name: "staging", host: "staging.example.test", user: "deploy", port: 22, password: "never-shown" }];
  fx.connected = ["staging.example.test"];
  fx.workflows = [{ id: "w1", name: "Release", steps: ["npm test"] }];
  await act(async () => root.render(<HomeSidebarContext {...actions} />));
  await act(async () => { await Promise.resolve(); });
  const panel = host.querySelector<HTMLElement>(".glyph-home-context")!;
  expect(Array.from(panel.querySelectorAll("h2")).map((heading) => heading.textContent)).toEqual(["Workspaces", "Connections", "Saved workflows"]);
  expect(panel.querySelector(".glyph-home-context__shelf h2")?.textContent).toBe("Saved workflows");
  const row = (label: string) => Array.from(panel.querySelectorAll<HTMLButtonElement>(".glyph-home__row")).find((el) => el.textContent?.includes(label))!;
  expect(row("glyph").textContent).toContain("Current");
  expect(row("staging").textContent).toContain("Connected");
  expect(description(row("api"))).toBe("/work/api");
  expect(panel.textContent).not.toContain("never-shown");
  for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();

  await act(async () => row("glyph").click());
  expect(actions.onReturn).toHaveBeenCalledOnce();
  await act(async () => row("api").click());
  expect(actions.onOpenWorkspace).toHaveBeenCalledWith("/work/api");
  await act(async () => row("staging").click());
  expect(actions.onOpenRemote).toHaveBeenCalledWith("staging.example.test");
  await act(async () => row("Release").click());
  expect(actions.onOpenWorkflows).toHaveBeenCalledOnce();
  await act(async () => panel.querySelector<HTMLButtonElement>('[aria-label="Open a folder"]')!.click());
  expect(actions.onOpenFolder).toHaveBeenCalledOnce();
  expect(actions.onNewTerminal).not.toHaveBeenCalled();
});

it("names untracked and conflicted changes as Files and the Working Set do, and gives every icon its feature's hue", async () => {
  fx.root = "/work/glyph";
  fx.git.status.mockResolvedValue([
    { path: "notes.md", index: "?", work: "?", staged: false, unstaged: true, conflicted: false },
    { path: "src/merge.ts", index: "U", work: "U", staged: false, unstaged: true, conflicted: true },
  ]);
  fx.statuses.set(1, status(1, { scope: "remote", host: "prod-1", cwd: "/srv/app" }));
  fx.notes = [{ path: "/notes/Plan.md" }];
  await render([tab(1, "deploy", leaf(1))]);
  const changes = home().querySelector<HTMLButtonElement>(".glyph-home__changes")!;
  expect(changes.getAttribute("aria-label")).toBe("Changed files: notes.md, untracked; src/merge.ts, conflict");
  expect([...changes.querySelectorAll(".glyph-home__change-git")].map((letter) => letter.getAttribute("data-git"))).toEqual(["U", "!"]);
  // A file at the top of the repository has an empty folder column, so the letters stay in line.
  expect(changes.querySelector(".glyph-home__change-folder")?.textContent).toBe("");
  const hue = (selector: string) => home().querySelector(selector)?.getAttribute("data-hue") ?? null;
  expect(hue(".glyph-home__meta .glyph-home__icon")).toBe("scm");
  expect(hue(".glyph-home__shell-head .glyph-home__icon")).toBe("connect");
  // Generic actions stay slate; Open folder is a Files action and Ask Glyph carries its mark.
  const actionHue = (label: string) => {
    const action = button(label)!;
    return action.querySelector(".glyph-home__mark") ? "mark" : action.querySelector(".glyph-home__icon")?.getAttribute("data-hue") ?? null;
  };
  expect(["New terminal", "Open folder", "Command Center", "Ask Glyph"].map(actionHue)).toEqual([null, "folder", null, "mark"]);
  expect(section("Pick up here").querySelector(".glyph-home__icon")?.getAttribute("data-hue")).toBe("notes");
});
