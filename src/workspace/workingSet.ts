/* Working set (Phase 08B): the files that matter in this workspace right now.
 *
 * Built only from existing sources, with no new store, and in this order of
 * strength (a file appears once, in the first group that holds it):
 *   pinned     file bookmarks under the workspace root (src/bookmarks/store.ts)
 *   open       editor tabs under the root
 *   suggested  files git reports as changed ("Changed"; optional)
 *   recent     palette frecency records for `file:` ids (src/command-palette/history.ts)
 *
 * Paths only: nothing here reads file contents, and nothing is sent to AI. */

export type WorkingSetKind = "pinned" | "open" | "recent" | "suggested";
/** `git` is the compact status code and its spoken label, present whenever git
 *  reports the file as changed, in any group. */
export type WorkingSetGit = { code: string; label: string };
export type WorkingSetItem = { path: string; name: string; kind: WorkingSetKind; detail: string; bookmarkId?: string; git?: WorkingSetGit };
export type WorkingSet = Record<WorkingSetKind, WorkingSetItem[]>;

export const WORKING_SET_LIMITS: Record<Exclude<WorkingSetKind, "pinned">, number> = { open: 6, recent: 6, suggested: 4 };

const GIT_CODE: Record<string, string> = { M: "M", A: "A", D: "D", R: "R", "?": "U", U: "!" };
const GIT_LABEL: Record<string, string> = { M: "Modified", A: "Added", D: "Deleted", R: "Renamed", "?": "Untracked", U: "Conflicted" };

function inside(root: string, path: string): boolean {
  const base = root.replace(/[\\/]+$/, "");
  return !!base && (path === base || path.startsWith(base + "/") || path.startsWith(base + "\\"));
}

function baseName(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
}

function relative(root: string, path: string): string {
  const base = root.replace(/[\\/]+$/, "");
  const rest = path.slice(base.length + 1);
  const parent = rest.split(/[\\/]/).slice(0, -1).join("/");
  return parent; // Files at the workspace root need no folder hint.
}

export function buildWorkingSet(input: {
  root: string | null;
  pins: { id: string; type: string; path?: string; label: string }[];
  openFiles: string[];
  recents: { path: string; lastUsed: number }[];
  changes?: Record<string, string>;
  suggestions?: boolean;
}): WorkingSet {
  const empty: WorkingSet = { pinned: [], open: [], recent: [], suggested: [] };
  const root = input.root;
  if (!root) return empty;
  const seen = new Set<string>();
  const take = (path: string) => { if (seen.has(path)) return false; seen.add(path); return true; };
  const git = (path: string): WorkingSetGit | undefined => {
    const code = input.changes?.[path];
    // Editor convention: U for untracked, ! for a conflict (git's own U).
    return code ? { code: GIT_CODE[code] ?? "•", label: GIT_LABEL[code] ?? "Changed" } : undefined;
  };

  for (const pin of input.pins) {
    if (pin.type !== "file" || !pin.path || !inside(root, pin.path) || !take(pin.path)) continue;
    empty.pinned.push({ path: pin.path, name: baseName(pin.path), kind: "pinned", detail: relative(root, pin.path), bookmarkId: pin.id, git: git(pin.path) });
  }
  for (const path of input.openFiles) {
    if (empty.open.length >= WORKING_SET_LIMITS.open) break;
    if (!inside(root, path) || !take(path)) continue;
    empty.open.push({ path, name: baseName(path), kind: "open", detail: relative(root, path), git: git(path) });
  }
  // Work in progress outranks history: a changed file you also opened
  // recently is listed under Changed, with its status.
  if (input.suggestions !== false) {
    for (const [path, code] of Object.entries(input.changes ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
      if (empty.suggested.length >= WORKING_SET_LIMITS.suggested) break;
      // A deleted file cannot be opened; suggest only files that exist.
      if (code === "D" || !inside(root, path) || !take(path)) continue;
      empty.suggested.push({ path, name: baseName(path), kind: "suggested", detail: relative(root, path), git: git(path) });
    }
  }
  for (const recent of [...input.recents].sort((a, b) => b.lastUsed - a.lastUsed)) {
    if (empty.recent.length >= WORKING_SET_LIMITS.recent) break;
    if (!inside(root, recent.path) || !take(recent.path)) continue;
    empty.recent.push({ path: recent.path, name: baseName(recent.path), kind: "recent", detail: relative(root, recent.path), git: git(recent.path) });
  }
  return empty;
}

/* Companions (Phase 08B): the notes and conversations beside the files.
 * Notes are global in Glyph, so only pinned and recently opened notes appear,
 * labelled as such. Conversations appear only when they belong to this
 * folder; general and other-folder chats stay out. Names only: no message
 * or note contents are read here. */
export type WorkingSetNote = { path: string; name: string; detail: "Pinned" | "Recent" };
/** The message count is kept for tooltips and accessible names; the row does
 *  not display it permanently. */
export type WorkingSetConversation = { id: string; name: string; messages: number; updatedAt: number };
export const WORKING_SET_COMPANION_LIMITS = { notes: 4, conversations: 4 } as const;

export function buildWorkingSetCompanions(input: {
  root: string | null;
  pinnedNotes: string[];
  recentNotes: string[];
  sessions: { id: string; name: string; workspacePath?: string; archived?: boolean; messages: unknown[]; updatedAt: number }[];
}): { notes: WorkingSetNote[]; conversations: WorkingSetConversation[] } {
  const notes: WorkingSetNote[] = [];
  const conversations: WorkingSetConversation[] = [];
  if (!input.root) return { notes, conversations };
  const seen = new Set<string>();
  const addNote = (path: string, detail: WorkingSetNote["detail"]) => {
    if (notes.length >= WORKING_SET_COMPANION_LIMITS.notes || seen.has(path)) return;
    seen.add(path);
    notes.push({ path, name: baseName(path).replace(/\.(md|markdown|txt)$/i, ""), detail });
  };
  input.pinnedNotes.forEach((path) => addNote(path, "Pinned"));
  input.recentNotes.forEach((path) => addNote(path, "Recent"));

  const root = input.root.replace(/[\\/]+$/, "");
  for (const session of [...input.sessions].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (conversations.length >= WORKING_SET_COMPANION_LIMITS.conversations) break;
    if (session.archived || !session.messages.length) continue;
    if ((session.workspacePath ?? "").replace(/[\\/]+$/, "") !== root) continue;
    conversations.push({ id: session.id, name: session.name, messages: session.messages.length, updatedAt: session.updatedAt });
  }
  return { notes, conversations };
}
