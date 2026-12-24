import { useEffect, useState } from "react";
import { homeDir, readDir, type DirEntry } from "../fs";
import { isRepo, runGit } from "./client";

/* The repositories in a workspace folder that is not one itself (PHASE10B
   §11). Finding them reads folders and nothing else. Git runs in one only
   once it is opened: a repository's own config can name programs Git runs
   even to report status (an fsmonitor hook, a clean filter, a hook on
   writing the index), and a folder that holds repositories may hold one
   that was downloaded rather than cloned. */

/** The workspace's folders and the folders inside them. */
export const SEARCH_DEPTH = 2;
export const REPOSITORY_LIMIT = 50;
export const FOLDER_LIMIT = 400;
const BATCH = 8;
/** Dependencies and build output, which can hold Git checkouts of their own. */
const SKIPPED = new Set(["node_modules", "bower_components", "vendor", "target", "dist", "build", "out", "Pods", "DerivedData", "__pycache__", "venv"]);
/** Folders whose folders are drives, each searched in full otherwise. */
const DRIVES = new Set(["/Volumes", "/mnt", "/media", "/run/media"]);

export type FoundRepository = { path: string; relative: string };
export type RepositorySearch = {
  repositories: FoundRepository[];
  /** Where the search stopped early, if it did. */
  stopped: "repositories" | "folders" | null;
  /** Folders that could not be read, such as ones without permission. */
  unreadable: number;
};
type Folder = { path: string; relative: string };
type Read = (path: string) => Promise<DirEntry[]>;

// A `.git` file is a linked worktree's or a submodule's.
const isGitEntry = (entry: DirEntry) => entry.name === ".git" && !entry.is_symlink;
// Links are not followed: they can leave the workspace or loop.
const searchable = (entry: DirEntry) => entry.is_dir && !entry.is_symlink && !entry.name.startsWith(".") && !SKIPPED.has(entry.name);
const byPath = (a: FoundRepository, b: FoundRepository) =>
  a.relative.localeCompare(b.relative, undefined, { sensitivity: "base", numeric: true }) || (a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0);

/** Breadth first, so the workspace's own folders come before theirs. A
 *  repository's folders are not searched: what is inside belongs to it. */
export async function findWorkspaceRepositories(root: string, signal?: AbortSignal, read: Read = readDir): Promise<RepositorySearch> {
  const found: FoundRepository[] = [];
  let reads = 0;
  let unreadable = 0;
  let stopped: RepositorySearch["stopped"] = null;
  let level: Folder[] = [{ path: root, relative: "" }];
  for (let depth = 0; depth <= SEARCH_DEPTH && level.length > 0 && !stopped; depth++) {
    const next: Folder[] = [];
    let start = 0;
    while (start < level.length) {
      if (signal?.aborted) throw new DOMException("The search was stopped.", "AbortError");
      if (found.length >= REPOSITORY_LIMIT) { stopped = "repositories"; break; }
      // One check for the limit and the batch, so every pass reads a folder.
      const room = Math.min(BATCH, FOLDER_LIMIT - reads);
      if (room <= 0) { stopped = "folders"; break; }
      const batch = level.slice(start, start + room);
      start += batch.length;
      reads += batch.length;
      // The workspace itself must be readable; a folder inside it need not be.
      const listings = await Promise.all(batch.map((folder) => read(folder.path).catch((error: unknown) => {
        if (depth === 0) throw error;
        return null;
      })));
      batch.forEach((folder, index) => {
        const entries = listings[index];
        if (!entries) { unreadable += 1; return; }
        if (depth > 0 && entries.some(isGitEntry)) { found.push(folder); return; }
        if (depth === SEARCH_DEPTH) return;
        for (const entry of entries) {
          if (searchable(entry)) next.push({ path: entry.path, relative: folder.relative ? `${folder.relative}/${entry.name}` : entry.name });
        }
      });
    }
    level = next;
  }
  found.sort(byPath);
  if (found.length > REPOSITORY_LIMIT) { found.length = REPOSITORY_LIMIT; stopped = "repositories"; }
  return { repositories: found, stopped, unreadable };
}

export type SearchRefusal = "home" | "drives";

/** The home folder and the folders above it are not searched: they hold
 *  everything, and on macOS reading Desktop, Documents or Downloads asks
 *  for permission. Nor is a folder of drives. */
export function searchRefusal(root: string, home: string): SearchRefusal | null {
  const folder = root.replace(/\/+$/, "");
  const homeFolder = home.replace(/\/+$/, "");
  if (!folder) return "home";
  if (homeFolder && (folder === homeFolder || homeFolder.startsWith(`${folder}/`))) return "home";
  return DRIVES.has(folder) ? "drives" : null;
}

/** The repository whose top folder is `folder`, by Git's account: the top
 *  folder as Git prints it (links resolved), or null when `folder` is in no
 *  working tree or only inside one, as when a repository's config names
 *  another folder as its working tree. Run when a repository is opened. */
export async function repositoryAt(folder: string): Promise<string | null> {
  if (!(await isRepo(folder))) return null;
  const [top = "", prefix = ""] = (await runGit(["rev-parse", "--show-toplevel", "--show-prefix"], folder)).split(/\r?\n/);
  return top && !prefix ? top : null;
}

/* The last search is kept, so returning from an opened repository shows
   the list at once. A new workspace folder, or Refresh, searches again. */
let last: { workspace: string; search: RepositorySearch } | null = null;
let home: Promise<string> | null = null;
const homeFolder = () => (home ??= homeDir().catch(() => ""));

export type SearchState = { search: RepositorySearch | null; error: string | null; refused: SearchRefusal | null; loading: boolean };
const LOADING: SearchState = { search: null, error: null, refused: null, loading: true };

/** `again` counts the person's Refresh presses; the 10 s status refresh
 *  never searches. */
export function useRepositorySearch(workspace: string, again: number): SearchState {
  const [state, setState] = useState<SearchState & { workspace: string; again: number } | null>(null);
  useEffect(() => {
    const base = { workspace, again };
    if (again === 0 && last?.workspace === workspace) {
      setState({ ...base, search: last.search, error: null, refused: null, loading: false });
      return;
    }
    const controller = new AbortController();
    setState({ ...base, ...LOADING });
    void (async () => {
      const refused = searchRefusal(workspace, await homeFolder());
      if (controller.signal.aborted) return;
      if (refused) { setState({ ...base, search: null, error: null, refused, loading: false }); return; }
      try {
        const search = await findWorkspaceRepositories(workspace, controller.signal);
        if (controller.signal.aborted) return;
        last = { workspace, search };
        setState({ ...base, search, error: null, refused: null, loading: false });
      } catch (error) {
        if (!controller.signal.aborted) setState({ ...base, search: null, error: error instanceof Error ? error.message : String(error), refused: null, loading: false });
      }
    })();
    return () => controller.abort();
  }, [workspace, again]);
  return state?.workspace === workspace && state.again === again ? state : LOADING;
}

/** For tests: forget the kept search and the home folder. */
export function resetRepositorySearch(): void {
  last = null;
  home = null;
}
