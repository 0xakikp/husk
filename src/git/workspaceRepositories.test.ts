import { beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ isRepo: vi.fn(), runGit: vi.fn() }));
vi.mock("./client", () => ({ isRepo: mock.isRepo, runGit: mock.runGit }));
vi.mock("../fs", () => ({ readDir: vi.fn(), homeDir: vi.fn() }));
import type { DirEntry } from "../fs";
import { FOLDER_LIMIT, REPOSITORY_LIMIT, findWorkspaceRepositories, repositoryAt, searchRefusal } from "./workspaceRepositories";

/* A folder tree in memory. An object is a folder; "file" a file; "link" a
   link to a folder; "denied" a folder that cannot be read. */
type Tree = { [name: string]: Tree | "file" | "link" | "denied" };
function reader(tree: Tree, root = "/w") {
  const reads: string[] = [];
  const read = async (path: string): Promise<DirEntry[]> => {
    reads.push(path);
    let node: Tree[string] = tree;
    for (const part of path.slice(root.length).split("/").filter(Boolean)) node = typeof node === "object" ? node[part] : undefined!;
    if (typeof node !== "object") throw new Error(`Cannot read ${path}`);
    return Object.entries(node).map(([name, value]) => ({ name, path: `${path}/${name}`, is_dir: value !== "file", is_symlink: value === "link" }));
  };
  return { read, reads };
}
const repo = (extra: Tree = {}): Tree => ({ ".git": {}, src: { "index.ts": "file" }, ...extra });
const paths = (search: { repositories: Array<{ relative: string }> }) => search.repositories.map((repository) => repository.relative);

beforeEach(() => { mock.isRepo.mockReset(); mock.runGit.mockReset(); });

it("finds repositories in the workspace's folders and the folders inside them, by their path from the workspace", async () => {
  const { read } = reader({
    web: repo(), api: repo(),
    services: { auth: repo(), billing: { ".git": "file" }, notes: { "todo.md": "file" } },
    "Zeta 10": repo(), "zeta 9": repo(),
    docs: { "guide.md": "file" }, "README.md": "file",
  });
  const search = await findWorkspaceRepositories("/w", undefined, read);
  // A .git file is a linked worktree's or a submodule's. Sorted as people
  // read them: case aside, numbers by value.
  expect(paths(search)).toEqual(["api", "services/auth", "services/billing", "web", "zeta 9", "Zeta 10"]);
  expect(search.repositories[1]).toEqual({ path: "/w/services/auth", relative: "services/auth" });
  expect(search).toMatchObject({ stopped: null, unreadable: 0 });
});

it("does not search inside a repository, two folders down, or in hidden, dependency, build or linked folders", async () => {
  const { read, reads } = reader({
    app: repo({ packages: { inner: repo() } }),
    deep: { one: { two: repo() } },
    ".config": { tool: repo() },
    node_modules: { dep: repo() }, vendor: { lib: repo() }, target: { x: repo() }, dist: { x: repo() }, build: { x: repo() },
    linked: "link",
    "linked-git": { ".git": "link" },
    ".git": {},
  });
  const search = await findWorkspaceRepositories("/w", undefined, read);
  expect(paths(search)).toEqual(["app"]);
  expect(reads).toEqual(["/w", "/w/app", "/w/deep", "/w/linked-git", "/w/deep/one"]);
});

it("counts folders it could not read, but fails when the workspace itself cannot be read", async () => {
  const { read } = reader({ private: "denied", api: repo(), group: { locked: "denied", web: repo() } });
  expect(await findWorkspaceRepositories("/w", undefined, read)).toEqual({
    repositories: [{ path: "/w/api", relative: "api" }, { path: "/w/group/web", relative: "group/web" }], stopped: null, unreadable: 2,
  });
  await expect(findWorkspaceRepositories("/w/private", undefined, reader({ private: "denied" }).read)).rejects.toThrow("Cannot read /w/private");
});

it(`stops at ${REPOSITORY_LIMIT} repositories or ${FOLDER_LIMIT} folders read, and says which`, async () => {
  const many = (count: number, make: () => Tree) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`r${String(index).padStart(3, "0")}`, make()]));
  const exact = await findWorkspaceRepositories("/w", undefined, reader(many(REPOSITORY_LIMIT, repo)).read);
  expect(exact.repositories).toHaveLength(REPOSITORY_LIMIT);
  expect(exact.stopped).toBeNull();
  const crowded = reader({ ...many(REPOSITORY_LIMIT + 7, repo), zz: { deep: repo() } });
  const more = await findWorkspaceRepositories("/w", undefined, crowded.read);
  // It stops reading once it has enough, not only showing fewer.
  expect(crowded.reads).not.toContain("/w/zz");
  expect(more.repositories).toHaveLength(REPOSITORY_LIMIT);
  expect(more.repositories[more.repositories.length - 1]?.relative).toBe("r049");
  expect(more.stopped).toBe("repositories");
  const plain = reader(many(FOLDER_LIMIT + 20, () => ({ "notes.md": "file" })));
  const folders = await findWorkspaceRepositories("/w", undefined, plain.read);
  expect(plain.reads).toHaveLength(FOLDER_LIMIT);
  expect(folders).toEqual({ repositories: [], stopped: "folders", unreadable: 0 });
  // The workspace and every folder in it, exactly the limit: not stopped.
  expect((await findWorkspaceRepositories("/w", undefined, reader(many(FOLDER_LIMIT - 1, () => ({}))).read)).stopped).toBeNull();
});

it("reads a few folders at a time and stops when asked", async () => {
  let open = 0; let most = 0;
  const { read: inner } = reader(Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`f${index}`, {}])));
  const read = async (path: string) => {
    open += 1; most = Math.max(most, open);
    await new Promise((resolve) => setTimeout(resolve, 1));
    open -= 1;
    return inner(path);
  };
  await findWorkspaceRepositories("/w", undefined, read);
  expect(most).toBe(8);
  const controller = new AbortController();
  const stopping = findWorkspaceRepositories("/w", controller.signal, async (path) => { const entries = await read(path); controller.abort(); return entries; });
  await expect(stopping).rejects.toMatchObject({ name: "AbortError" });
});

it("does not search the home folder, the folders above it, or a folder of drives", () => {
  const home = "/Users/dev";
  for (const folder of ["/Users/dev", "/Users/dev/", "/Users", "/", ""]) expect(searchRefusal(folder, home)).toBe("home");
  for (const folder of ["/Volumes", "/mnt", "/media/"]) expect(searchRefusal(folder, home)).toBe("drives");
  for (const folder of ["/Users/dev/projects", "/Users/devx", "/Users/de", "/Volumes/Work/code", "/opt/src"]) expect(searchRefusal(folder, home)).toBeNull();
  // Without a known home folder, only the filesystem's root is refused as one.
  expect(searchRefusal("/", "")).toBe("home");
  expect(searchRefusal("/Users", "")).toBeNull();
});

it("opens a folder only when Git reads it as the top folder of a repository", async () => {
  mock.isRepo.mockResolvedValue(false);
  expect(await repositoryAt("/w/docs")).toBeNull();
  expect(mock.runGit).not.toHaveBeenCalled();
  mock.isRepo.mockResolvedValue(true);
  mock.runGit.mockResolvedValue("/private/w/api\n\n");
  expect(await repositoryAt("/w/api")).toBe("/private/w/api");
  expect(mock.runGit).toHaveBeenCalledWith(["rev-parse", "--show-toplevel", "--show-prefix"], "/w/api");
  // Inside another working tree, as when a config names a parent folder.
  mock.runGit.mockResolvedValue("/w\napi/\n");
  expect(await repositoryAt("/w/api")).toBeNull();
  mock.runGit.mockResolvedValue("\n\n");
  expect(await repositoryAt("/w/api")).toBeNull();
});
