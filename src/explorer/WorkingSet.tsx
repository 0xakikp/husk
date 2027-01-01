import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowRight01Icon, File02Icon, Layers01Icon, Message01Icon, PinIcon, PinOffIcon } from "@hugeicons/core-free-icons";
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

const FILE_GROUPS: { kind: WorkingSetKind; label: string }[] = [
  { kind: "pinned", label: "Pinned" },
  { kind: "open", label: "Open" },
  { kind: "recent", label: "Recent" },
  { kind: "suggested", label: "Changed" },
];
const GROUP_KEYS: readonly GroupKey[] = ["pinned", "open", "recent", "suggested", "notes", "conversations"];

/* UI state stays where the working set already kept it (this browser's
   storage, as the sidebar width does): whether the section is collapsed,
   which groups are, and the height a person dragged it to. The items
   themselves come from the existing stores only. */
const COLLAPSED_KEY = "husk.workingSet.collapsed";
const GROUPS_KEY = "husk.workingSet.groups";
const HEIGHT_KEY = "husk.workingSet.height";
/** The section keeps its heading and about two rows; the tree keeps this much. */
const MIN_SET_HEIGHT = 88;
const MIN_TREE_HEIGHT = 96;
const KEY_STEP = 24;

function readCollapsed(): boolean {
  try { return localStorage.getItem(COLLAPSED_KEY) === "1"; } catch { return false; }
}
function readClosedGroups(): Set<GroupKey> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((key): key is GroupKey => GROUP_KEYS.includes(key as GroupKey)) : []);
  } catch { return new Set(); }
}
function readHeight(): number | null {
  try {
    const value = Number(localStorage.getItem(HEIGHT_KEY));
    return Number.isFinite(value) && value >= MIN_SET_HEIGHT ? Math.round(value) : null;
  } catch { return null; }
}
function writeHeight(value: number | null) {
  try {
    if (value === null) localStorage.removeItem(HEIGHT_KEY);
    else localStorage.setItem(HEIGHT_KEY, String(Math.round(value)));
  } catch { /* storage unavailable */ }
}

function baseName(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
}

/** Working set (E3): the files that matter in this workspace, under the tree
 *  as in CORE. It reads existing stores only: file bookmarks are its pins,
 *  editor tabs are open files, palette history supplies recents and git
 *  status supplies suggestions. Removing a pin removes that bookmark. */
export function WorkingSet({ root, openFiles, activeFile, changes, onOpenFile, onOpenNote }: {
  root: string | null;
  openFiles: string[];
  activeFile?: string | null;
  changes: Record<string, string>;
  onOpenFile: (path: string, name: string) => void;
  /** Opens a note in the Notes view; without it notes are not listed. */
  onOpenNote?: (path: string, name: string) => void;
}) {
  const prefs = usePrefs();
  const sessions = useSyncExternalStore(subscribeSessions, getAllSessions);
  const bookmarks = useBookmarks();
  const groupsId = useId();
  // Remembered across launches; the count shows only while collapsed.
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = () => setCollapsed((value) => {
    try { localStorage.setItem(COLLAPSED_KEY, value ? "0" : "1"); } catch { /* storage unavailable */ }
    return !value;
  });
  const [closedGroups, setClosedGroups] = useState(readClosedGroups);
  const toggleGroup = (key: GroupKey) => setClosedGroups((current) => {
    const next = new Set(current);
    if (!next.delete(key)) next.add(key);
    try { localStorage.setItem(GROUPS_KEY, JSON.stringify([...next])); } catch { /* storage unavailable */ }
    return next;
  });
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
  const boundary = useBoundary(!!root && !collapsed);
  if (!root) return null;
  const total = FILE_GROUPS.reduce((count, group) => count + set[group.kind].length, 0)
    + companions.notes.length + companions.conversations.length;
  const sized = !collapsed && boundary.height !== null;

  const group = (key: GroupKey, label: string, count: number, rows: ReactNode) => {
    const open = !closedGroups.has(key);
    const listId = `${groupsId}-${key}`;
    return (
      <div key={key} role="group" aria-label={label} className="working-set-group">
        <h4 className="working-set-group-title">
          <button type="button" className="working-set-group-head" aria-expanded={open} aria-controls={open ? listId : undefined}
            onClick={() => toggleGroup(key)}>
            <span className="working-set-caret" aria-hidden><HugeiconsIcon icon={open ? ArrowDown01Icon : ArrowRight01Icon} size={12} strokeWidth={1.5} /></span>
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
      <section ref={boundary.sectionRef} className="working-set" aria-label="Working set" data-sized={sized ? "" : undefined}
        style={sized ? { height: boundary.height! } : undefined}>
        {collapsed ? null : (
          <div className="working-set-seam husk-resize-seam husk-resize-seam-horizontal absolute" role="separator" tabIndex={0}
            aria-label="Resize working set" aria-orientation="horizontal"
            aria-valuemin={MIN_SET_HEIGHT} aria-valuemax={boundary.range.max} aria-valuenow={boundary.range.now}
            title="Drag or use the arrow keys to resize · double-click to fit"
            data-dragging={boundary.dragging ? "true" : undefined}
            onPointerDown={boundary.onPointerDown} onKeyDown={boundary.onKeyDown} onDoubleClick={boundary.reset} />
        )}
        <button type="button" className="working-set-head" aria-expanded={!collapsed} aria-controls={collapsed ? undefined : groupsId} onClick={toggle}>
          <HugeiconsIcon icon={Layers01Icon} size={16} strokeWidth={1.5} className="working-set-head-icon" aria-hidden />
          <span className="working-set-title">Working set</span>
          {collapsed && total ? <span className="working-set-count" aria-label={`${total} item${total === 1 ? "" : "s"}`}>{total}</span> : null}
        </button>
        {collapsed ? null : total === 0 ? (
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
      </section>
    </TooltipProvider>
  );
}

/** The Notes view's note and Ask Glyph's conversation icon, in the file
 *  icons' 16px box, stroke and colour. */
function RowIcon({ kind }: { kind: "note" | "conversation" }) {
  return (
    <span className="explorer-entry-icon working-set-icon" data-entry-icon={kind} aria-hidden>
      <HugeiconsIcon icon={kind === "note" ? File02Icon : Message01Icon} size={16} strokeWidth={1.5} aria-hidden focusable="false" />
    </span>
  );
}

/** Full name and place, on hover and on keyboard focus; `label` is what
 *  assistive technology hears as the row's description. */
function RowTip({ children, name, path, meta, label }: { children: ReactNode; name: string; path?: string; meta?: string; label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={10} collisionPadding={8} className="working-set-tip" aria-label={label}>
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
      <TooltipContent side="right" sideOffset={8} collisionPadding={8}>{label}</TooltipContent>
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

/** The boundary between the tree and the working set: drag its seam, or
 *  focus it and use the arrow keys, Home and End. A double-click returns the
 *  section to its natural height. Only the split inside the sidebar moves, so
 *  the sidebar's width and the terminal never resize. */
function useBoundary(enabled: boolean) {
  const sectionRef = useRef<HTMLElement>(null);
  const [height, setHeight] = useState<number | null>(readHeight);
  const [range, setRange] = useState({ now: MIN_SET_HEIGHT, max: MIN_SET_HEIGHT });
  const [dragging, setDragging] = useState(false);

  /** Live limits: the section may grow until the tree keeps its minimum. */
  const measure = () => {
    const section = sectionRef.current;
    const tree = section?.parentElement ? [...section.parentElement.children].find((node) => node.classList.contains("files-tree")) : undefined;
    const own = section?.getBoundingClientRect().height ?? 0;
    const treeHeight = tree?.getBoundingClientRect().height ?? 0;
    return { now: Math.round(own), max: Math.max(MIN_SET_HEIGHT, Math.floor(own + treeHeight - MIN_TREE_HEIGHT)) };
  };
  const clamp = (value: number, max: number) => Math.round(Math.min(max, Math.max(MIN_SET_HEIGHT, value)));

  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!enabled || !section) return;
    const update = () => setRange((current) => {
      const next = measure();
      return next.now === current.now && next.max === current.max ? current : next;
    });
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(section);
    if (section.parentElement) observer.observe(section.parentElement);
    return () => observer.disconnect();
  }, [enabled]);

  const commit = (value: number | null) => { setHeight(value); writeHeight(value); };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const section = sectionRef.current;
    if (event.button !== 0 || !section) return;
    event.preventDefault();
    const seam = event.currentTarget;
    const startY = event.clientY;
    const { now, max } = measure();
    let next = now;
    seam.setPointerCapture?.(event.pointerId);
    setDragging(true);
    // Dragging up grows the section, so the delta is inverted.
    const move = (moveEvent: PointerEvent) => { next = clamp(now + (startY - moveEvent.clientY), max); setHeight(next); };
    const end = () => {
      seam.removeEventListener("pointermove", move);
      seam.removeEventListener("pointerup", end);
      seam.removeEventListener("pointercancel", end);
      setDragging(false);
      commit(next);
    };
    seam.addEventListener("pointermove", move);
    seam.addEventListener("pointerup", end);
    seam.addEventListener("pointercancel", end);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const { now, max } = measure();
    commit(event.key === "Home" ? MIN_SET_HEIGHT : event.key === "End" ? max
      : clamp(now + (event.key === "ArrowUp" ? KEY_STEP : -KEY_STEP), max));
  };

  return { sectionRef, height, range, dragging, onPointerDown, onKeyDown, reset: () => commit(null) };
}
