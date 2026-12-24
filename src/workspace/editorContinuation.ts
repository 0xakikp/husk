/* Workspace continuation (Phase 08B): reopen a workspace's editor tabs.
 *
 * Stores paths and pin state only, never contents, per local workspace root
 * in this device's localStorage, next to the terminal session snapshot
 * (huskv2.session.v1). Remote (SSH) files are never stored. Unsaved edits
 * keep their own recovery path; this only remembers which tabs were open. */

export const EDITOR_CONTINUATION_KEY = "huskv2.editor-continuation.v1";
const MAX_WORKSPACES = 20;
const MAX_FILES = 12;

export type ContinuedFile = { path: string; pinned?: boolean };
export type ContinuedEditor = { files: ContinuedFile[]; active: string | null; at: number };
type Store = Record<string, ContinuedEditor>;

function inside(root: string, path: string): boolean {
  const base = root.replace(/[\\/]+$/, "");
  return !!base && (path.startsWith(base + "/") || path.startsWith(base + "\\"));
}

function read(): Store {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(EDITOR_CONTINUATION_KEY) ?? "null");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const store: Store = {};
    for (const [root, entry] of Object.entries(value as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object") continue;
      const candidate = entry as Partial<ContinuedEditor>;
      const files = Array.isArray(candidate.files)
        ? candidate.files.filter((file): file is ContinuedFile => !!file && typeof file.path === "string" && inside(root, file.path))
          .slice(0, MAX_FILES).map((file) => (file.pinned ? { path: file.path, pinned: true } : { path: file.path }))
        : [];
      const active = typeof candidate.active === "string" && files.some((file) => file.path === candidate.active) ? candidate.active : null;
      store[root] = { files, active, at: Number.isFinite(candidate.at) ? Number(candidate.at) : 0 };
    }
    return store;
  } catch {
    return {};
  }
}

function write(store: Store): void {
  try { localStorage.setItem(EDITOR_CONTINUATION_KEY, JSON.stringify(store)); }
  catch { /* Continuation is a convenience; a full or blocked store loses nothing else. */ }
}

/** Remember the local tabs under `root`. An empty list forgets the workspace. */
export function rememberEditorTabs(root: string | null, tabs: readonly { path: string; remoteHost?: string | null; pinned?: boolean }[], active: string | null, now = Date.now()): void {
  if (!root) return;
  const files = tabs.filter((tab) => !tab.remoteHost && inside(root, tab.path)).slice(0, MAX_FILES)
    .map((tab) => (tab.pinned ? { path: tab.path, pinned: true } : { path: tab.path }));
  const store = read();
  const previous = store[root];
  const nextActive = active && files.some((file) => file.path === active) ? active : null;
  if (!files.length) {
    if (!previous) return;
    delete store[root];
  } else {
    if (previous && previous.active === nextActive && previous.files.length === files.length
      && previous.files.every((file, index) => file.path === files[index].path && !!file.pinned === !!files[index].pinned)) return;
    store[root] = { files, active: nextActive, at: now };
  }
  const roots = Object.keys(store).sort((left, right) => store[right].at - store[left].at);
  for (const stale of roots.slice(MAX_WORKSPACES)) delete store[stale];
  write(store);
}

type EditorTab = { path: string; remoteHost?: string | null; pinned?: boolean };

/** What `root` would remember: its own local tabs, in order, and which is active. */
function ownTabsKey(root: string | null, tabs: readonly EditorTab[], active: string | null): string {
  if (!root) return "";
  const own = tabs.filter((tab) => !tab.remoteHost && inside(root, tab.path)).slice(0, MAX_FILES);
  return JSON.stringify([own.map((tab) => [tab.path, !!tab.pinned]), own.some((tab) => tab.path === active) ? active : null]);
}

/** Records the workspace's tabs when they change while it stays current, and
 *  never just because it became current. The workspace follows the terminal,
 *  and arriving at a folder whose files are not open would otherwise record
 *  an empty list for it, which forgets the tabs remembered there. Once a file
 *  under it opens or closes, it remembers what is open, as before. */
export function createEditorTabsRecorder(remember: typeof rememberEditorTabs = rememberEditorTabs) {
  let last: { root: string | null; key: string } | null = null;
  return (root: string | null, tabs: readonly EditorTab[], active: string | null): void => {
    const key = ownTabsKey(root, tabs, active);
    const previous = last;
    last = { root, key };
    if (!previous || previous.root !== root || previous.key === key) return;
    remember(root, tabs, active);
  };
}

export function continuedEditorTabs(root: string | null): ContinuedEditor | null {
  if (!root) return null;
  const entry = read()[root];
  return entry?.files.length ? entry : null;
}

/** Keep only files that still exist, checked with `exists` (one directory
 *  read per parent), preserving order and the active file when it survives. */
export async function restorableEditorTabs(entry: ContinuedEditor, exists: (path: string) => Promise<boolean>): Promise<ContinuedEditor> {
  const checks = await Promise.all(entry.files.map(async (file) => {
    try { return await exists(file.path); } catch { return false; }
  }));
  const files = entry.files.filter((_, index) => checks[index]);
  return { files, active: entry.active && files.some((file) => file.path === entry.active) ? entry.active : null, at: entry.at };
}
