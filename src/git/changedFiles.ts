/* How Source Control shows its changed files, and nothing more: one list, or
   grouped by the folder that holds each file. Staging, the filter and every
   other action mean the same in both views, and nothing here runs Git. The
   explorer reads folders lazily from disk, so it has no tree to lend a list
   of paths; the grouping is this small one, one folder level deep. */

export type ChangesView = "list" | "folders";

const VIEW_KEY = "glyph.git.changesView.v1";

export function readChangesView(): ChangesView {
  try { return localStorage.getItem(VIEW_KEY) === "folders" ? "folders" : "list"; } catch { return "list"; }
}

export function saveChangesView(view: ChangesView): void {
  try { localStorage.setItem(VIEW_KEY, view); } catch { /* Kept for this session only. */ }
}

/** A repository path's folder ("" for the top folder) and its file name. */
export function splitPath(path: string): { folder: string; name: string } {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? { folder: "", name: path } : { folder: path.slice(0, cut), name: path.slice(cut + 1) };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Folder by folder, so a parent comes before the folders inside it. */
function compareFolders(a: string, b: string): number {
  const left = a.split("/");
  const right = b.split("/");
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const one = left[index] ?? "";
    const other = right[index] ?? "";
    const order = collator.compare(one, other) || (one < other ? -1 : one > other ? 1 : 0);
    if (order) return order;
  }
  return left.length - right.length;
}

export type FolderGroup<T> = { folder: string; files: T[] };

/** The files by folder: the top folder's first, then each folder in path
 *  order. Inside a folder, the order they came in is kept. */
export function groupByFolder<T extends { path: string }>(files: readonly T[]): FolderGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const file of files) {
    const { folder } = splitPath(file.path);
    const group = groups.get(folder);
    if (group) group.push(file);
    else groups.set(folder, [file]);
  }
  return [...groups].map(([folder, grouped]) => ({ folder, files: grouped }))
    .sort((a, b) => a.folder === b.folder ? 0 : !a.folder ? -1 : !b.folder ? 1 : compareFolders(a.folder, b.folder));
}

/* The Working set's words for the same one-letter codes (workingSet.ts):
   U is an untracked file and ! a conflict, as in the editor. */
const STATUS: Readonly<Record<string, string>> = {
  M: "Modified", A: "Added", D: "Deleted", R: "Renamed", C: "Copied", T: "Type changed", U: "Untracked", "!": "Conflict",
};

export function statusWord(code: string): string {
  return STATUS[code] ?? "Changed";
}
