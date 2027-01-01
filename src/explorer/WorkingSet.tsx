import { useCallback, useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, File02Icon, Message01Icon, PinIcon, PinOffIcon } from "@hugeicons/core-free-icons";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { addBookmark, removeBookmark, useBookmarks } from "../bookmarks/store";
import { getCommandRecords } from "../command-palette/history";
import { buildWorkingSet, buildWorkingSetCompanions, type WorkingSetItem, type WorkingSetKind } from "../workspace/workingSet";
import { getNotesDirectory, getPinnedNotes, getRecentNotes } from "../notes/store";
import { getAllSessions, setActiveSessionId, subscribeSessions } from "../ai/sessionStore";
import { openConversation } from "../ai/bubbleStore";
import { usePrefs } from "../settings/preferences";
import { ExplorerEntryIcon } from "./ExplorerEntryIcon";
import "./WorkingSet.css";

type GroupKey = WorkingSetKind | "notes" | "conversations";

/* Strongest first, as buildWorkingSet ranks them: what you pinned, what is
   open, work in progress, then history. */
const FILE_GROUPS: { kind: WorkingSetKind; label: string }[] = [
  { kind: "pinned", label: "Pinned" },
  { kind: "open", label: "Open" },
  { kind: "suggested", label: "Changed" },
  { kind: "recent", label: "Recent" },
];
const GROUP_KEYS: readonly GroupKey[] = ["pinned", "open", "recent", "suggested", "notes", "conversations"];

/* UI state stays where the working set already kept it (this browser's
   storage, as the sidebar width does): whether it is collapsed to its group
   headings, and which groups are closed. The items themselves come from the
   existing stores only. */
const COLLAPSED_KEY = "husk.workingSet.collapsed";
const GROUPS_KEY = "husk.workingSet.groups";
/* Under the Files tree it also kept its share of the tree's height; in the
   contextual panel it has the whole view, so nothing reads that value and
   a stored one is dropped when the app loads. */
const RETIRED_HEIGHT_KEY = "husk.workingSet.height";
try { localStorage.removeItem(RETIRED_HEIGHT_KEY); } catch { /* storage unavailable */ }

function readCollapsed(): boolean {
  try { return localStorage.getItem(COLLAPSED_KEY) === "1"; } catch { return false; }
}
function readClosedGroups(): Set<GroupKey> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((key): key is GroupKey => GROUP_KEYS.includes(key as GroupKey)) : []);
  } catch { return new Set(); }
}

/** Whether the set shows only its group headings: the contextual panel's
 *  Collapse all groups, remembered across launches. */
export function useWorkingSetCollapsed(): [boolean, (collapsed: boolean) => void] {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const change = useCallback((next: boolean) => {
    try { localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0"); } catch { /* storage unavailable */ }
    setCollapsed(next);
  }, []);
  return [collapsed, change];
}

function baseName(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
}

/** Working set (E3): the files that matter in this workspace, the
 *  contextual panel's second view. It reads existing stores only: file
 *  bookmarks are its pins, editor tabs are open files, palette history
 *  supplies recents and git status supplies suggestions. Removing a pin
 *  removes that bookmark. */
export function WorkingSet({ root, openFiles, activeFile, changes, onOpenFile, onOpenNote, collapsed = false, onCollapsedChange }: {
  root: string | null;
  openFiles: string[];
  activeFile?: string | null;
  changes: Readonly<Record<string, string>>;
  onOpenFile: (path: string, name: string) => void;
  /** Opens a note in the Notes view; without it notes are not listed. */
  onOpenNote?: (path: string, name: string) => void;
  /** Only the group headings show (useWorkingSetCollapsed). */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
}) {
  const prefs = usePrefs();
  const sessions = useSyncExternalStore(subscribeSessions, getAllSessions);
  const bookmarks = useBookmarks();
  const groupsId = useId();
  const [closedGroups, setClosedGroups] = useState(readClosedGroups);
  const setGroupOpen = (key: GroupKey, open: boolean) => setClosedGroups((current) => {
    const next = new Set(current);
    if (open) next.delete(key); else next.add(key);
    try { localStorage.setItem(GROUPS_KEY, JSON.stringify([...next])); } catch { /* storage unavailable */ }
    return next;
  });
  /* Each group opens and closes on its own; while the set is collapsed to its
     headings, a heading opens its group and the set with it. */
  const toggleGroup = (key: GroupKey) => {
    if (collapsed) { onCollapsedChange?.(false); setGroupOpen(key, true); return; }
    setGroupOpen(key, closedGroups.has(key));
  };
  // Tooltips name a note by its place in the notes folder.
  const [notesDirectory, setNotesDirectory] = useState<string | null>(null);
  useEffect(() => {
    if (!onOpenNote) return;
    let live = true;
    getNotesDirectory()
      .then((directory) => { if (live && typeof directory === "string") setNotesDirectory(directory.replace(/[\\/]+$/, "")); })
      .catch(() => { /* the tooltip falls back to the file name */ });
    return () => { live = false; };
  }, [onOpenNote, prefs.notesDirectory]);
  // Palette history has no subscription; reading it whenever the active file
  // or tabs change is enough, because opening a file is what updates it.
  const recents = useMemo(
    () => getCommandRecords("file:").map((record) => ({ path: record.id.slice(5), lastUsed: record.lastUsed })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeFile, openFiles.length],
  );
  const set = useMemo(
    () => buildWorkingSet({ root, pins: bookmarks, openFiles, recents, changes }),
    [root, bookmarks, openFiles, recents, changes],
  );
  const companions = useMemo(
    () => buildWorkingSetCompanions({
      root,
      pinnedNotes: onOpenNote ? getPinnedNotes() : [],
      recentNotes: onOpenNote ? getRecentNotes() : [],
      sessions: prefs.aiEnabled ? sessions : [],
    }),
    // Notes have no subscription; they refresh with the files, like recents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [root, sessions, prefs.aiEnabled, onOpenNote, activeFile, openFiles.length],
  );
  if (!root) return null;
  const total = FILE_GROUPS.reduce((count, group) => count + set[group.kind].length, 0)
    + companions.notes.length + companions.conversations.length;

  const group = (key: GroupKey, label: string, count: number, rows: ReactNode) => {
    const open = !collapsed && !closedGroups.has(key);
    const listId = `${groupsId}-${key}`;
    return (
      <div key={key} role="group" aria-label={label} className="working-set-group">
        <h4 className="working-set-group-title">
          <button type="button" className="working-set-group-head" aria-expanded={open} aria-controls={open ? listId : undefined}
            onClick={() => toggleGroup(key)}>
            <span className="working-set-caret" aria-hidden><HugeiconsIcon icon={ArrowRight01Icon} size={12} strokeWidth={1.6} /></span>
            <span className="working-set-group-label">{label}</span>
            <span className="working-set-group-count" aria-hidden>{count}</span>
            <span className="sr-only">, {count} item{count === 1 ? "" : "s"}</span>
          </button>
        </h4>
        {open ? <div id={listId} className="working-set-rows">{rows}</div> : null}
      </div>
    );
  };

  return (
    <TooltipProvider delayDuration={450} skipDelayDuration={250}>
      <div className="working-set" data-collapsed={collapsed ? "" : undefined}>
        {total === 0 ? (
          <p className="working-set-empty">Open, pin or change files and they gather here, along with pinned notes and this folder's conversations.</p>
        ) : (
          <div id={groupsId} className="working-set-groups">
            {FILE_GROUPS.filter(({ kind }) => set[kind].length).map(({ kind, label }) => group(kind, label, set[kind].length,
              set[kind].map((item) => <FileRow key={item.path} item={item} active={item.path === activeFile} onOpenFile={onOpenFile} />)))}
            {companions.notes.length && onOpenNote ? group("notes", "Notes", companions.notes.length, companions.notes.map((note) => {
              const place = notesDirectory && note.path.startsWith(`${notesDirectory}/`) ? note.path.slice(notesDirectory.length + 1) : baseName(note.path);
              const kindLabel = note.detail === "Pinned" ? "Pinned note" : "Recently opened note";
              return (
                <div key={note.path} className="working-set-row">
                  <RowTip name={baseName(note.path)} path={place === baseName(note.path) ? undefined : place} meta={kindLabel}
                    label={`${place}, ${kindLabel}`}>
                    <button type="button" className="working-set-open" data-path={note.path} onClick={() => onOpenNote(note.path, note.name)}>
                      <RowIcon kind="note" />
                      <span className="working-set-name">{note.name}</span>
                      <span className="working-set-detail">{note.detail}</span>
                      <span className="working-set-git" aria-hidden />
                    </button>
                  </RowTip>
                  <span className="working-set-action-slot" aria-hidden />
                </div>
              );
            })) : null}
            {companions.conversations.length ? group("conversations", "Conversations", companions.conversations.length, companions.conversations.map((chat) => {
              const messages = `${chat.messages} message${chat.messages === 1 ? "" : "s"}`;
              return (
                <div key={chat.id} className="working-set-row">
                  <RowTip name={chat.name} meta={`Ask Glyph · ${messages}`} label={`Open in Ask Glyph, ${messages}`}>
                    <button type="button" className="working-set-open" data-conversation={chat.id} aria-description={messages}
                      onClick={() => openConversation(chat.id, setActiveSessionId)}>
                      <RowIcon kind="conversation" />
                      <span className="working-set-name">{chat.name}</span>
                      <span className="working-set-git" aria-hidden />
                    </button>
                  </RowTip>
                  <span className="working-set-action-slot" aria-hidden />
                </div>
              );
            })) : null}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}

/** The Notes view's note and Ask Glyph's conversation icon, in the file
 *  icons' 16px box and stroke; each takes its feature's hue (WorkingSet.css). */
function RowIcon({ kind }: { kind: "note" | "conversation" }) {
  return (
    <span className="explorer-entry-icon working-set-icon" data-entry-icon={kind} aria-hidden>
      <HugeiconsIcon icon={kind === "note" ? File02Icon : Message01Icon} size={16} strokeWidth={1.5} aria-hidden focusable="false" />
    </span>
  );
}

/** Full name and place, on hover and on keyboard focus, toward the well the
 *  panel stands beside; `label` is what assistive technology hears as the
 *  row's description. */
function RowTip({ children, name, path, meta, label }: { children: ReactNode; name: string; path?: string; meta?: string; label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="left" sideOffset={10} collisionPadding={8} className="working-set-tip" aria-label={label}>
        <span className="working-set-tip-name">{name}</span>
        {path ? <span className="working-set-tip-path">{path}</span> : null}
        {meta ? <span className="working-set-tip-meta">{meta}</span> : null}
      </TooltipContent>
    </Tooltip>
  );
}

function ActionTip({ children, label }: { children: ReactNode; label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="left" sideOffset={8} collisionPadding={8}>{label}</TooltipContent>
    </Tooltip>
  );
}

function FileRow({ item, active, onOpenFile }: { item: WorkingSetItem; active: boolean; onOpenFile: (path: string, name: string) => void }) {
  const relativePath = item.detail ? `${item.detail}/${item.name}` : item.name;
  return (
    <div className={`working-set-row${active ? " active" : ""}`}>
      <RowTip name={item.name} path={item.detail ? relativePath : undefined} meta={item.git?.label}
        label={[relativePath, item.git?.label].filter(Boolean).join(", ")}>
        <button type="button" className="working-set-open" data-path={item.path} aria-current={active ? "true" : undefined}
          aria-description={item.git?.label} onClick={() => onOpenFile(item.path, item.name)}>
          <ExplorerEntryIcon name={item.name} />
          <span className="working-set-name">{item.name}</span>
          {item.detail ? <span className="working-set-detail">{item.detail}</span> : null}
          {/* Always present, so names end at the same place with or without a status. */}
          <span className="working-set-git" data-git={item.git?.code} aria-hidden>{item.git?.code ?? ""}</span>
        </button>
      </RowTip>
      {item.bookmarkId ? (
        <ActionTip label="Unpin from working set">
          <button type="button" className="working-set-action working-set-unpin" aria-label={`Remove ${item.name} from working set`}
            onClick={() => removeBookmark(item.bookmarkId!)}>
            <HugeiconsIcon icon={PinOffIcon} size={14} strokeWidth={1.6} aria-hidden />
          </button>
        </ActionTip>
      ) : (
        <ActionTip label="Pin to working set">
          <button type="button" className="working-set-action working-set-pin" aria-label={`Pin ${item.name} in working set`}
            onClick={() => addBookmark({ type: "file", label: item.name, path: item.path })}>
            <HugeiconsIcon icon={PinIcon} size={14} strokeWidth={1.6} aria-hidden />
          </button>
        </ActionTip>
      )}
    </div>
  );
}
