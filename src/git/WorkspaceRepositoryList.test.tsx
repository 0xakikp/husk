// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ workspace: "/w", cwd: "", remote: false, readDir: vi.fn(), home: vi.fn(), isRepo: vi.fn(), runGit: vi.fn() }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => mock.workspace, useWorkspaceRoot: () => mock.workspace }));
vi.mock("../ai/terminalContext", () => ({ useActiveTerminalCwd: () => mock.cwd, useActiveRemoteTerminal: () => ({ isRemote: mock.remote }) }));
vi.mock("../fs", () => ({ readDir: mock.readDir, homeDir: mock.home }));
vi.mock("./client", () => ({ isRepo: mock.isRepo, runGit: mock.runGit }));
import { WorkspaceRepositoryList } from "./WorkspaceRepositoryList";
import { getGitRoot, resetOpenedRepositories } from "./openedRepository";
import { resetRepositorySearch } from "./workspaceRepositories";

type Tree = { [name: string]: Tree | "file" };
let tree: Tree;
const listing = async (path: string) => {
  let node: Tree | "file" | undefined = tree;
  for (const part of path.slice(mock.workspace.length).split("/").filter(Boolean)) node = typeof node === "object" ? node[part] : undefined;
  if (typeof node !== "object") throw new Error(`Cannot read ${path}`);
  return Object.entries(node).map(([name, value]) => ({ name, path: `${path}/${name}`, is_dir: value !== "file", is_symlink: false }));
};
let host: HTMLDivElement; let root: Root; let again = 0; const onSearchAgain = vi.fn(() => { again += 1; });
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mock.workspace = "/w"; mock.cwd = ""; mock.remote = false; again = 0; onSearchAgain.mockClear();
  tree = { api: { ".git": {} }, services: { auth: { ".git": "file" } }, docs: { "guide.md": "file" } };
  mock.readDir.mockReset().mockImplementation(listing);
  mock.home.mockReset().mockResolvedValue("/home/dev");
  mock.isRepo.mockReset().mockResolvedValue(true);
  mock.runGit.mockReset().mockImplementation(async (_args: string[], cwd: string) => `/real${cwd}\n\n`);
  resetRepositorySearch(); resetOpenedRepositories();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = async () => { await act(async () => root.render(<WorkspaceRepositoryList workspace={mock.workspace} again={again} onSearchAgain={onSearchAgain} />)); };
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.getAttribute("aria-label") === label || node.textContent === label);
const text = () => host.textContent ?? "";

it("lists the repositories by their path from the workspace, marks the terminal's, and runs no Git until one is opened", async () => {
  mock.cwd = "/w/services/auth/src";
  await render();
  expect(host.querySelector("section")?.getAttribute("aria-labelledby")).toBeTruthy();
  expect(text()).toContain("Repositories in w 2");
  const rows = [...host.querySelectorAll("li")].map((row) => row.textContent);
  expect(rows).toEqual(["api", "services/authTerminal"]);
  expect(host.querySelector(".git-repository-parent")?.textContent).toBe("services/");
  expect(button("Open services/auth, where the terminal is")).toBeDefined();
  expect(text()).toContain("Glyph runs Git only in the repository you open.");
  expect(mock.isRepo).not.toHaveBeenCalled(); expect(mock.runGit).not.toHaveBeenCalled();
  // A remote terminal's folder is on another computer.
  mock.remote = true; await render();
  expect(text()).not.toContain("Terminal");
});

it("opens a repository at the top folder Git reports, or says why not", async () => {
  await render();
  mock.runGit.mockResolvedValueOnce("/w\napi/\n");
  await act(async () => button("Open api")!.click());
  expect(text()).toContain("Git doesn’t read api as the top folder of a repository, so Glyph didn’t open it.");
  expect(getGitRoot()).toBe("/w");
  mock.runGit.mockRejectedValueOnce(new Error("fatal: not a git repository"));
  await act(async () => button("Open api")!.click());
  expect(text()).toContain("Could not open api: fatal: not a git repository");
  await act(async () => button("Open api")!.click());
  expect(getGitRoot()).toBe("/real/w/api");
  expect(text()).not.toContain("Could not open");
});

it("does not open a repository for a workspace folder that has changed meanwhile", async () => {
  await render();
  let finish!: (value: string) => void;
  mock.runGit.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await act(async () => button("Open api")!.click());
  expect(text()).toContain("Opening…");
  expect(button("Open services/auth")?.disabled).toBe(true);
  mock.workspace = "/elsewhere";
  await act(async () => finish("/real/w/api\n\n"));
  mock.workspace = "/w";
  expect(getGitRoot()).toBe("/w");
});

it("keeps the last search for the folder, and searches again only when asked", async () => {
  await render();
  const reads = mock.readDir.mock.calls.length;
  expect(reads).toBe(5);
  await act(async () => root.unmount()); root = createRoot(host);
  await render();
  expect(mock.readDir).toHaveBeenCalledTimes(reads);
  tree.web = { ".git": {} };
  await act(async () => button("Search again")!.click());
  expect(onSearchAgain).toHaveBeenCalledTimes(1);
  await render();
  expect(mock.readDir.mock.calls.length).toBeGreaterThan(reads);
  expect([...host.querySelectorAll("li")].map((row) => row.textContent)).toEqual(["api", "services/auth", "web"]);
  // Another workspace folder is searched afresh, and replaces the kept one.
  mock.workspace = "/v"; tree = { app: { ".git": {} } }; again = 0;
  await render();
  expect(text()).toContain("Repositories in v 1");
});

it("does not search the home folder, and says when nothing was found or the folder could not be read", async () => {
  mock.workspace = "/home/dev"; await render();
  expect(text()).toContain("Open a folder inside a local repository, or the folder that holds your repositories, to review changes. Glyph doesn’t search your home folder or the folders above it.");
  expect(mock.readDir).not.toHaveBeenCalled();
  mock.workspace = "/Volumes"; await render();
  expect(text()).toContain("Glyph doesn’t search every mounted drive.");
  mock.workspace = "/w"; tree = { docs: { "guide.md": "file" } }; await render();
  expect(text()).toContain("No repositories in w or two folders down.");
  expect(button("Search again")).toBeDefined();
  tree = { docs: {} }; mock.readDir.mockImplementation(async (path: string) => path === "/w/docs" ? Promise.reject(new Error("denied")) : listing(path));
  again += 1; await render();
  expect(text()).toContain("1 folder inside it could not be read.");
  mock.readDir.mockRejectedValue(new Error("Permission denied")); again += 1; await render();
  expect(host.querySelector("[role=alert]")?.textContent).toContain("Could not look for repositories");
  expect(text()).toContain("Permission denied");
});

it("marks the repository the terminal is in, not one whose name begins the same", async () => {
  tree = { api: { ".git": {} }, "api-v2": { ".git": {} } };
  mock.cwd = "/w/api-v2/src"; await render();
  expect([...host.querySelectorAll("li")].map((row) => row.textContent)).toEqual(["api", "api-v2Terminal"]);
  mock.cwd = "/w/api"; await render();
  expect([...host.querySelectorAll("li")].map((row) => row.textContent)).toEqual(["apiTerminal", "api-v2"]);
});

it("never shows one folder's list while another folder is being searched", async () => {
  await render();
  expect(text()).toContain("Repositories in w 2");
  let finish!: () => void;
  mock.readDir.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve([]); }));
  mock.workspace = "/v"; await render();
  expect(text()).toContain("Looking for repositories in v…");
  expect(text()).not.toContain("api");
  await act(async () => finish());
  expect(text()).toContain("No repositories in v or two folders down.");
});

it("never returns one folder's search for another, not even for the first render", async () => {
  const { useRepositorySearch } = await import("./workspaceRepositories");
  const seen: Array<{ workspace: string; first?: string }> = [];
  function Probe({ workspace }: { workspace: string }) {
    const state = useRepositorySearch(workspace, 0);
    seen.push({ workspace, first: state.search?.repositories[0]?.path });
    return null;
  }
  await act(async () => root.render(<Probe workspace="/w" />));
  tree = { app: { ".git": {} } }; mock.workspace = "/v";
  await act(async () => root.render(<Probe workspace="/v" />));
  expect(seen.filter((entry) => entry.first && !entry.first.startsWith(`${entry.workspace}/`))).toEqual([]);
  expect(seen[seen.length - 1]).toEqual({ workspace: "/v", first: "/v/app" });
});

it("shows folder names with control characters spelled out", async () => {
  tree = { "evil\u202egpj.exe": { ".git": {} } };
  await render();
  expect(host.querySelector("li")?.textContent).toBe("evil\\u202egpj.exe");
  expect(button("Open evil\\u202egpj.exe")).toBeDefined();
});
