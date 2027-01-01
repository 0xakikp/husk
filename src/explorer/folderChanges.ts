import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { repositorySnapshot } from "../git/client";
import { watchFileChanges, watchRepositoryChanges } from "../editor/fileChanges";
import { isExplorerPathWithin } from "./pathOperations";

/* Git's status for a local folder: one letter for each changed path, keyed
   by its absolute path, the work tree's status over the index's. The Files
   tree's letters and the Working Set's Changed group read this one map, so
   the two never disagree and Git is read once however many surfaces show
   the folder. A folder is read while a surface showing it is in view: on
   arrival, every 10 seconds while the window is visible, and shortly after
   its files or repository change, the window regains focus or a surface asks
   (Refresh files). Nothing is kept once no surface shows the folder. */

export type FolderChanges = Readonly<Record<string, string>>;

const NONE: FolderChanges = Object.freeze({});
const POLL_MS = 10_000;
/** Bursts of change events, and the surfaces that refresh on the same
 *  events, settle into one read. */
const SETTLE_MS = 100;

type Folder = {
  map: FolderChanges;
  listeners: Set<() => void>;
  /** Surfaces in view that show this folder. */
  watching: number;
  stop: (() => void) | null;
  reading: boolean;
  again: boolean;
  settle: number | undefined;
};

const folders = new Map<string, Folder>();

function folderFor(root: string): Folder {
  let folder = folders.get(root);
  if (!folder) {
    folder = { map: NONE, listeners: new Set(), watching: 0, stop: null, reading: false, again: false, settle: undefined };
    folders.set(root, folder);
  }
  return folder;
}

function release(root: string, folder: Folder): void {
  if (folder.listeners.size || folder.watching || folders.get(root) !== folder) return;
  folder.stop?.();
  folders.delete(root);
}

const joinPath = (dir: string, name: string) => `${dir.replace(/\/+$/, "")}/${name}`;

function same(a: FolderChanges, b: FolderChanges): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

async function read(root: string, folder: Folder): Promise<void> {
  if (folder.reading) { folder.again = true; return; }
  if (document.visibilityState === "hidden") return;
  folder.reading = true;
  let map: FolderChanges = NONE;
  try {
    const snapshot = await repositorySnapshot(root);
    const next: Record<string, string> = {};
    for (const file of snapshot?.files ?? []) next[joinPath(snapshot!.repoRoot, file.path)] = file.work !== " " ? file.work : file.index;
    map = next;
  } catch { /* an unreadable folder shows no changes */ }
  folder.reading = false;
  if (folders.get(root) !== folder) return;
  if (!same(folder.map, map)) {
    folder.map = map;
    for (const listener of folder.listeners) listener();
  }
  if (folder.again) {
    folder.again = false;
    if (folder.watching) void read(root, folder);
  }
}

function soon(root: string, folder: Folder): void {
  if (!folder.watching) return;
  window.clearTimeout(folder.settle);
  folder.settle = window.setTimeout(() => void read(root, folder), SETTLE_MS);
}

function watch(root: string): () => void {
  const folder = folderFor(root);
  folder.watching += 1;
  if (folder.watching === 1) {
    void read(root, folder);
    const timer = window.setInterval(() => void read(root, folder), POLL_MS);
    const relevant = (path: string) => {
      if (isExplorerPathWithin(path, root) || isExplorerPathWithin(root, path)) soon(root, folder);
    };
    const refresh = () => soon(root, folder);
    const stopFiles = watchFileChanges(relevant);
    const stopRepositories = watchRepositoryChanges(relevant);
    window.addEventListener("focus", refresh);
    folder.stop = () => {
      window.clearInterval(timer);
      window.clearTimeout(folder.settle);
      stopFiles();
      stopRepositories();
      window.removeEventListener("focus", refresh);
      folder.stop = null;
    };
  }
  return () => {
    folder.watching -= 1;
    if (!folder.watching) folder.stop?.();
    release(root, folder);
  };
}

/** The changes under `root` while `active` (a surface in view that shows
 *  the folder), otherwise none. A new `refreshKey` asks for a fresh read. */
export function useFolderChanges(root: string | null, active: boolean, refreshKey = 0): FolderChanges {
  const key = active && root ? root : null;
  const subscribe = useCallback((listener: () => void) => {
    if (!key) return () => {};
    const folder = folderFor(key);
    folder.listeners.add(listener);
    return () => { folder.listeners.delete(listener); release(key, folder); };
  }, [key]);
  const changes = useSyncExternalStore(subscribe, () => (key ? folders.get(key)?.map ?? NONE : NONE));
  useEffect(() => (key ? watch(key) : undefined), [key]);
  const asked = useRef(refreshKey);
  useEffect(() => {
    if (asked.current === refreshKey) return;
    asked.current = refreshKey;
    if (key) soon(key, folderFor(key));
  }, [key, refreshKey]);
  return changes;
}
