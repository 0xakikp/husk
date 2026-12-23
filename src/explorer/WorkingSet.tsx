import { useMemo, useState, useSyncExternalStore } from "react";
import { removeBookmark, useBookmarks } from "../bookmarks/store";
import { getCommandRecords } from "../command-palette/history";
import { buildWorkingSet, buildWorkingSetCompanions, type WorkingSetItem, type WorkingSetKind } from "../workspace/workingSet";
import { getPinnedNotes, getRecentNotes } from "../notes/store";
import { getAllSessions, setActiveSessionId, subscribeSessions } from "../ai/sessionStore";
import { openConversation } from "../ai/bubbleStore";
import { usePrefs } from "../settings/preferences";
import { ExplorerEntryIcon } from "./ExplorerEntryIcon";

const GROUPS: { kind: WorkingSetKind; label: string }[] = [
  { kind: "pinned", label: "Pinned" },
  { kind: "open", label: "Open" },
  { kind: "recent", label: "Recent" },
  { kind: "suggested", label: "Changed" },
];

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
  const [collapsed, setCollapsed] = useState(false);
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
  const total = GROUPS.reduce((count, group) => count + set[group.kind].length, 0)
    + companions.notes.length + companions.conversations.length;

  return (
    <section className="working-set" aria-label="Working set">
      <button type="button" className="working-set-head" aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)}>
        <span>Working set</span>
        {total ? <span className="working-set-count">{total}</span> : null}
      </button>
      {collapsed ? null : total === 0 ? (
        <p className="working-set-empty">Open, pin or change files and they gather here, along with pinned notes and this folder's conversations.</p>
      ) : (
        <div className="working-set-groups">
          {GROUPS.filter((group) => set[group.kind].length).map((group) => (
            <div key={group.kind} role="group" aria-label={group.label}>
              <h4>{group.label}</h4>
              {set[group.kind].map((item) => (
                <Row key={item.path} item={item} active={item.path === activeFile} onOpenFile={onOpenFile} />
              ))}
            </div>
          ))}
          {companions.notes.length && onOpenNote ? (
            <div role="group" aria-label="Notes">
              <h4>Notes</h4>
              {companions.notes.map((note) => (
                <div key={note.path} className="working-set-row">
                  <button type="button" className="working-set-open" title={note.path} onClick={() => onOpenNote(note.path, note.name)}>
                    <ExplorerEntryIcon name={`${note.name}.md`} />
                    <span className="working-set-name">{note.name}</span>
                    <span className="working-set-detail">{note.detail}</span>
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          {companions.conversations.length ? (
            <div role="group" aria-label="Conversations">
              <h4>Conversations</h4>
              {companions.conversations.map((chat) => (
                <div key={chat.id} className="working-set-row">
                  <button type="button" className="working-set-open" title={`Open ${chat.name} in Ask Glyph`} onClick={() => openConversation(chat.id, setActiveSessionId)}>
                    <span className="working-set-name">{chat.name}</span>
                    <span className="working-set-detail">{chat.detail}</span>
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

function Row({ item, active, onOpenFile }: { item: WorkingSetItem; active: boolean; onOpenFile: (path: string, name: string) => void }) {
  return (
    <div className={`working-set-row${active ? " active" : ""}`}>
      <button type="button" className="working-set-open" title={item.path} aria-current={active ? "true" : undefined} onClick={() => onOpenFile(item.path, item.name)}>
        <ExplorerEntryIcon name={item.name} />
        <span className="working-set-name">{item.name}</span>
        {item.detail ? <span className="working-set-detail">{item.detail}</span> : null}
      </button>
      {item.bookmarkId ? (
        <button type="button" className="working-set-unpin" aria-label={`Remove ${item.name} from working set`} title="Remove from working set"
          onClick={() => removeBookmark(item.bookmarkId!)}>×</button>
      ) : null}
    </div>
  );
}
