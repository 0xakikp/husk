import { useEffect, useRef, useState, useCallback } from "react";
import { getActiveTerminalCwd, useActiveTerminalCwd } from "./ai/terminalContext";
import { getWorkspaceRoot } from "./workspace/store";
import { getPrefs } from "./settings/preferences";
import { homeDir } from "./fs";
import { hasSession, renameSession, tabSessionId } from "./ai/sessionStore";
import {
  newLeaf,
  splitPane,
  removePane,
  setRatio,
  setLeafCheckpoint,
  setLeafCwd,
  hydratePane,
  firstLeaf,
  type Pane,
} from "./terminalPanes";
import { disposeSession } from "./terminal/registry";
import { getClosedTerminals, retainClosedTerminal, setClosedTerminalDisposer, takeClosedTerminal, type ClosedTerminal } from "./terminal/closedTerminals";
import { toast } from "./toast/store";

setClosedTerminalDisposer(disposeSession);

const RETENTION_LABEL = {
  off: undefined,
  "30s": { short: "30 sec", long: "30 seconds" },
  "2m": { short: "2 min", long: "2 minutes" },
  "10m": { short: "10 min", long: "10 minutes" },
} as const;

/** Close no longer disposes directly: the closed-terminal store either defers
 *  the registry's disposeSession for the retention window or calls it now. */
function closeIntoRecents(closed: { title: string; color?: string; root: Pane; focused: number; origin?: PaneOrigin; tabId?: number; renamed?: boolean }, reopen: (id: number) => void, announce = true): ClosedTerminal {
  const prefs = getPrefs();
  const entry = retainClosedTerminal(closed, prefs.closedTerminalRetention);
  if (announce && prefs.closedTerminalUndo) {
    const retention = entry.live ? RETENTION_LABEL[prefs.closedTerminalRetention] : undefined;
    toast({
      group: "closed-terminals",
      icon: "terminal",
      detail: retention?.short,
      title: entry.panes > 1 ? `Closed ${closed.title} (${entry.panes} panes)` : `Closed ${closed.title}`,
      message: retention
        ? `Its shell keeps running for ${retention.long}. Reopen with Cmd/Ctrl+Shift+T.`
        : "The shell was ended. Reopen starts a new shell in the same folder.",
      variant: "info",
      duration: 6000,
      action: { label: entry.live ? "Undo" : "Reopen", onClick: () => reopen(entry.id) },
    });
  }
  return entry;
}
import { findLeaf, leafIds } from "./terminal/paneUtils";
import { paneOrigin, restorePane, type PaneOrigin } from "./terminal/paneRestore";
import { resolveTerminalLaunchCwd } from "./terminal/launchOptions";

export type TermTab = {
  id: number;
  title: string;
  root: Pane;
  focused: number;
  /** Temporary view only. Persist the full split tree for session restore. */
  maximized?: boolean;
  /** Set once the user manually renames it, so cwd auto-titling stops. */
  renamed?: boolean;
  /** User-assigned color for visual grouping. */
  color?: string;
  /** Per-tab SFTP state */
  sftpHost?: string;
  sftpOpen?: boolean;
  /** Pinned tabs stay at the left and can't be closed without unpinning. */
  pinned?: boolean;
};

function makeTab(id: number, initialCwd?: string): TermTab {
  const leaf = newLeaf(initialCwd);
  return { id, title: `Terminal ${id}`, root: leaf, focused: leaf.id };
}

function basename(p: string): string {
  const parts = p.split(/[/\\]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "/";
}

/* ── Session persistence ─────────────────────────────────────────── */

const SESSION_KEY = "huskv2.session.v1";

type SavedTab = {
  /** The tab's id, kept across restarts because a terminal's docked chat is
   *  saved under it (`tab-N`). Absent in sessions saved before ids were kept. */
  id?: number;
  /** v1 fallback: first pane's initial directory. */
  cwd?: string;
  /** v2: full pane arrangement, current pane directories, and checkpoints. */
  root?: unknown;
  focused?: number;
  title?: string;
  renamed?: boolean;
  color?: string;
  sftpHost?: string;
  sftpOpen?: boolean;
  pinned?: boolean;
};
/** nextId: the next id never used, so a new tab never takes the id, and the
 *  saved chat, of a tab closed in an earlier run. */
type SavedSession = { tabs: SavedTab[]; activeIndex: number; nextId?: number };

function saveSession(tabs: TermTab[], activeId: number, nextId: number) {
  const saved: SavedTab[] = [];
  for (const t of tabs) {
    saved.push({
      id: t.id,
      root: t.root,
      focused: t.focused,
      // The title it shows, renamed or taken from its folder, so a restart
      // brings back the names the strip and the Tab Navigator showed.
      title: t.title,
      renamed: t.renamed,
      color: t.color,
      sftpHost: t.sftpHost,
      sftpOpen: t.sftpOpen,
      pinned: t.pinned,
    });
  }
  const activeIndex = tabs.findIndex((t) => t.id === activeId);
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ tabs: saved, activeIndex, nextId }));
  } catch { /* storage full or unavailable */ }
}

function loadSession(): SavedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      const session = parsed as { tabs?: unknown; activeIndex?: unknown; nextId?: unknown };
      if (!Array.isArray(session.tabs)) return null;
      return {
        tabs: session.tabs.filter((tab): tab is SavedTab => Boolean(tab) && typeof tab === "object"),
        activeIndex: typeof session.activeIndex === "number" && Number.isFinite(session.activeIndex)
          ? Math.trunc(session.activeIndex)
          : 0,
        nextId: validTabId(session.nextId) ? session.nextId : undefined,
      };
    }
  } catch { /* corrupt or unavailable */ }
  return null;
}

function validTabId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isSafeCheckpointCommand(command: string): boolean {
  /* A restart marker is convenience UI, not a terminal-history vault. Avoid
     persisting commands that look like credentials or bearer material. */
  return !/\b(?:token|password|passwd|secret|authorization|bearer|api[_-]?key)\b|\b(?:gh[pousr]_|github_pat_|sk-|AKIA)[\w-]+/i.test(command);
}

export type TerminalTabsApi = ReturnType<typeof useTerminalTabs>;

/**
 * Terminal-tab state lifted out of the old TerminalTabs component so the tab
 * strip can live in the top titlebar (alongside file tabs) while the panes
 * render in the body — both reading this one source of truth.
 */
export function useTerminalTabs() {
  const [tabs, setTabs] = useState<TermTab[]>([]);
  const [activeId, setActiveId] = useState(1);
  const [home, setHome] = useState<string>("");
  const nextId = useRef(2);
  const restoredRef = useRef(false);

  // Refs so callback helpers always see fresh state.
  const tabsRef = useRef(tabs);
  const activeIdRef = useRef(activeId);
  /** An id for a new tab: never one used before, and never one a saved
   *  terminal chat already has, so a new terminal opens with an empty chat. */
  const allocateId = () => {
    let id = nextId.current;
    while (hasSession(tabSessionId(id))) id++;
    nextId.current = id + 1;
    return id;
  };
  useEffect(() => { tabsRef.current = tabs; }, [tabs]);
  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);

  // Fetch home directory once on mount so we can use it for explicit CWD.
  useEffect(() => {
    void homeDir().then(setHome).catch(() => setHome(""));
  }, []);

  // Initialise tabs once home is known (or immediately if already cached).
  useEffect(() => {
    if (restoredRef.current) return;
    const prefs = getPrefs();
    // "A fresh terminal" at startup starts one new shell instead of the saved layout.
    if (prefs.sessionRestoreEnabled && prefs.startupView !== "terminal") {
      const saved = loadSession();
      if (saved && saved.tabs.length > 0) {
        const out: TermTab[] = [];
        /* Pane IDs identify live xterm registry sessions, so they must be
           unique across every restored tab, not merely inside one split tree. */
        const restoredPaneIds = new Set<number>();
        const restoredHistoryKeys = new Set<string>();
        /* Each tab keeps its saved id, so its docked chat (`tab-N`) follows it.
           Sessions saved before ids were kept number their tabs 1…n, as then.
           A missing or repeated id gets one past every id used before. */
        const keepIds = saved.tabs.some((tab) => validTabId(tab.id));
        let unused = Math.max(saved.nextId ?? 1, ...saved.tabs.map((tab) => (validTabId(tab.id) ? tab.id + 1 : 1)));
        const taken = new Set<number>();
        for (const [index, t] of saved.tabs.entries()) {
          const id = !keepIds ? index + 1 : validTabId(t.id) && !taken.has(t.id) ? t.id : unused++;
          taken.add(id);
          const restoredRoot = hydratePane(t.root, restoredPaneIds, 0, restoredHistoryKeys);
          const fallback = makeTab(id, resolveTerminalLaunchCwd(t.cwd, home));
          const root = restoredRoot ?? fallback.root;
          const leaves = leafIds(root);
          out.push({
            ...fallback,
            root,
            focused: typeof t.focused === "number" && leaves.includes(t.focused) ? t.focused : firstLeaf(root),
          });
          if (typeof t.title === "string" && t.title.trim()) {
            out[out.length - 1].title = t.title;
            if (t.renamed) out[out.length - 1].renamed = true;
          }
          if (t.color) {
            out[out.length - 1].color = t.color;
          }
          if (t.sftpHost) {
            out[out.length - 1].sftpHost = t.sftpHost;
            out[out.length - 1].sftpOpen = t.sftpOpen ?? false;
          }
          if (t.pinned) {
            out[out.length - 1].pinned = true;
          }
        }
        nextId.current = keepIds ? unused : out.length + 1;
        setTabs(out);
        setActiveId(out[Math.max(0, Math.min(saved.activeIndex, out.length - 1))].id);
        restoredRef.current = true;
        return;
      }
    }
    // Fresh start — workspace root, then home, then let Rust decide.
    const initialCwd = resolveTerminalLaunchCwd(getWorkspaceRoot(), home);
    setTabs([makeTab(1, initialCwd)]);
    setActiveId(1);
    nextId.current = 2;
    restoredRef.current = true;
  }, [home]);

  // Auto-save whenever tabs or active tab change.
  useEffect(() => {
    if (!restoredRef.current) return;
    saveSession(tabs, activeId, nextId.current);
  }, [tabs, activeId]);

  const updateTab = (tabId: number, fn: (t: TermTab) => TermTab) =>
    setTabs((prev) => prev.map((t) => (t.id === tabId ? fn(t) : t)));

  const addTab = (initialCwd?: string) => {
    const id = allocateId();
    const cwd = resolveTerminalLaunchCwd(initialCwd, getActiveTerminalCwd(), home);
    setTabs((prev) => [...prev, makeTab(id, cwd)]);
    setActiveId(id);
    return id;
  };

  const closeTab = useCallback((id: number) => {
    const currentTabs = tabsRef.current;
    const currentActive = activeIdRef.current;
    const idx = currentTabs.findIndex((t) => t.id === id);
    const tab = currentTabs[idx];
    // Its terminals are retained for reopening, or disposed now when retention is off.
    if (tab) closeIntoRecents({ title: tab.title, color: tab.color, root: tab.root, focused: tab.focused, tabId: tab.id, renamed: tab.renamed }, (entryId) => reopenRef.current(entryId));
    const remaining = currentTabs.filter((t) => t.id !== id);
    if (remaining.length === 0) {
      const fresh = allocateId();
      setTabs([makeTab(fresh, home || undefined)]);
      setActiveId(fresh);
    } else {
      setTabs(remaining);
      if (currentActive === id) {
        setActiveId(remaining[Math.max(0, idx - 1)].id);
      }
    }
  }, [home]);

  /** Closes several tabs at once (Close other terminals, Close terminals to
   *  the right), in the order given: each goes to Recently closed under the
   *  retention policy, exactly as ×, with one notice for them all. */
  const closeTabs = useCallback((ids: readonly number[]) => {
    const currentTabs = tabsRef.current;
    const closing = currentTabs.filter((tab) => ids.includes(tab.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    if (!closing.length) return;
    // One tab gets the notice × gives it.
    const single = closing.length === 1;
    const entries = closing.map((tab) =>
      closeIntoRecents({ title: tab.title, color: tab.color, root: tab.root, focused: tab.focused, tabId: tab.id, renamed: tab.renamed }, (entryId) => reopenRef.current(entryId), single));
    const gone = new Set(closing.map((tab) => tab.id));
    const remaining = currentTabs.filter((tab) => !gone.has(tab.id));
    if (!remaining.length) {
      const fresh = allocateId();
      const tab = makeTab(fresh, home || undefined);
      tabsRef.current = [tab];
      setTabs([tab]);
      setActiveId(fresh);
    } else {
      // Later calls in this tick, before the effect catches up, see the result.
      tabsRef.current = remaining;
      setTabs(remaining);
      const active = activeIdRef.current;
      if (gone.has(active)) {
        const index = currentTabs.findIndex((tab) => tab.id === active);
        const before = currentTabs.slice(0, index).reverse().find((tab) => !gone.has(tab.id));
        setActiveId((before ?? remaining[0]).id);
      }
    }
    const prefs = getPrefs();
    if (single || !prefs.closedTerminalUndo) return;
    const live = entries.filter((entry) => getClosedTerminals().some((closed) => closed.id === entry.id && closed.live)).length;
    // Reopen puts them back in strip order and leaves the current tab current.
    const position = (tabId?: number) => currentTabs.findIndex((tab) => tab.id === tabId);
    const remembered = entries.filter((entry) => getClosedTerminals().some((closed) => closed.id === entry.id))
      .sort((a, b) => position(a.tabId) - position(b.tabId));
    const retention = RETENTION_LABEL[prefs.closedTerminalRetention];
    toast({
      group: "closed-terminals",
      icon: "terminal",
      detail: live === entries.length ? retention?.short : undefined,
      title: `Closed ${entries.length} terminals`,
      message: retention && live === entries.length ? `Their shells keep running for ${retention.long}. Reopen with Cmd/Ctrl+Shift+T.`
        : retention && live ? `${live} of their shells keep running for ${retention.long}; the rest were ended. Reopen starts new shells for those.`
          : "Their shells were ended. Reopen starts new shells in the same folders.",
      variant: "info",
      duration: 6000,
      ...(remembered.length ? { action: { label: "Reopen", onClick: () => {
        const current = activeIdRef.current;
        let reopened = false;
        for (const entry of remembered) reopened = reopenRef.current(entry.id) || reopened;
        if (reopened) setActiveId(current);
      } } } : {}),
    });
  }, [home]);

  const splitLeaf = (tabId: number, leafId: number, dir: "row" | "col") =>
    updateTab(tabId, (t) => {
      if (!findLeaf(t.root, leafId)) return t;
      const leaf = newLeaf(getActiveTerminalCwd() || home || undefined);
      return { ...t, root: splitPane(t.root, leafId, dir, () => leaf), focused: leaf.id, maximized: false };
    });

  const toggleMaximizeLeaf = (tabId: number, leafId: number) =>
    updateTab(tabId, (t) => {
      if (t.root.kind !== "split" || !findLeaf(t.root, leafId)) return t;
      return { ...t, focused: leafId, maximized: !(t.maximized && t.focused === leafId) };
    });

  const moveLeafToTab = (tabId: number, leafId: number) => {
    const source = tabsRef.current.find(t => t.id === tabId);
    if (!source || source.root.kind !== "split" || !findLeaf(source.root, leafId)) return;
    const id = allocateId();
    setTabs(prev => {
      const tab = prev.find(t => t.id === tabId);
      if (!tab || tab.root.kind !== "split") return prev;
      const leaf = findLeaf(tab.root, leafId);
      if (!leaf) return prev;
      // Reparent the live leaf, never close it: closeLeaf disposes the PTY.
      const root = removePane(tab.root, leafId)!;
      const focused = tab.focused === leafId ? firstLeaf(root) : tab.focused;
      const remaining = prev.map(t => t === tab ? { ...t, root, focused, maximized: false } : t);
      return [...remaining, { id, title: leaf.initialCwd ? basename(leaf.initialCwd) : `Terminal ${id}`, root: leaf, focused: leafId }];
    });
    setActiveId(id);
  };

  const closeLeaf = useCallback((tabId: number, leafId: number) => {
    const tab = tabsRef.current.find((t) => t.id === tabId);
    if (!tab || !findLeaf(tab.root, leafId)) return;
    const root = removePane(tab.root, leafId);
    const leaf = findLeaf(tab.root, leafId)!;
    closeIntoRecents({
      title: root === null ? tab.title : `${tab.title} pane`, color: tab.color, root: leaf, focused: leafId,
      origin: root === null ? undefined : paneOrigin(tab.root, leafId, tabId) ?? undefined,
      // Closing the last pane closes the tab: reopening it keeps its id.
      ...(root === null ? { tabId, renamed: tab.renamed } : {}),
    }, (entryId) => reopenRef.current(entryId));
    if (root === null) {
      // last pane in the tab — close the tab
      const idx = tabsRef.current.findIndex((t) => t.id === tabId);
      const remaining = tabsRef.current.filter((t) => t.id !== tabId);
      if (remaining.length === 0) {
        const fresh = allocateId();
        setTabs([makeTab(fresh, home || undefined)]);
        setActiveId(fresh);
      } else {
        setTabs(remaining);
        if (activeIdRef.current === tabId) {
          setActiveId(remaining[Math.max(0, idx - 1)].id);
        }
      }
      return;
    }
    updateTab(tabId, (t) => ({
      ...t,
      root,
      maximized: false,
      focused: t.focused === leafId ? firstLeaf(root) : t.focused,
    }));
  }, [home]);

  /** Reopens the newest closed terminal, or a specific one. A live entry
   *  remounts its original leaf ids, so the running shells reattach. */
  const reopenClosed = useCallback((entryId?: number): boolean => {
    const reopened = takeClosedTerminal(entryId);
    if (!reopened) return false;
    // A closed split pane goes back where it was when its tab and a sibling
    // survive (paneRestore.ts); otherwise it opens as its own tab.
    const home = reopened.origin && tabsRef.current.find((tab) => tab.id === reopened.origin!.tabId);
    const restored = home ? restorePane(home.root, reopened.origin!, reopened.root) : null;
    if (home && restored) {
      setTabs((prev) => prev.map((tab) => tab.id === home.id ? { ...tab, root: restored.root, focused: reopened.focused, maximized: false } : tab));
      setActiveId(home.id);
      return true;
    }
    // A reopened tab takes back its id, and with it its docked chat, unless
    // another open tab has it.
    const id = reopened.tabId !== undefined && !tabsRef.current.some((tab) => tab.id === reopened.tabId)
      ? reopened.tabId : allocateId();
    setTabs((prev) => [...prev, { id, title: reopened.title, color: reopened.color, root: reopened.root, focused: reopened.focused, ...(reopened.renamed ? { renamed: true } : {}) }]);
    setActiveId(id);
    return true;
  }, []);
  const reopenRef = useRef(reopenClosed);
  reopenRef.current = reopenClosed;

  const focusLeaf = (tabId: number, leafId: number) =>
    updateTab(tabId, (t) => (t.focused === leafId ? t : { ...t, focused: leafId }));

  /** Find the geometric sibling of a leaf in the pane tree.
   *  dir: which direction to look — 'left' means the leaf that is
   *  visually to the left (i.e. in the same row split, the 'a' sibling).
   */
  const findSiblingLeaf = (node: Pane, leafId: number, dir: "left" | "right" | "up" | "down"): number | null => {
    if (node.kind === "leaf") return null;
    // Check if leafId is in left/top child
    const inA = findLeaf(node.a, leafId);
    const inB = findLeaf(node.b, leafId);
    if (!inA && !inB) return null;

    // If we're looking for a sibling in the same split
    if (node.dir === "row" && (dir === "left" || dir === "right")) {
      if (inA && dir === "right") return firstLeaf(node.b);
      if (inB && dir === "left") return firstLeaf(node.a);
    }
    if (node.dir === "col" && (dir === "up" || dir === "down")) {
      if (inA && dir === "down") return firstLeaf(node.b);
      if (inB && dir === "up") return firstLeaf(node.a);
    }

    // Recurse into the child that contains leafId
    const child = inA ? node.a : node.b;
    const sibling = findSiblingLeaf(child, leafId, dir);
    if (sibling) return sibling;

    // If no sibling found deeper, and we're at the top level where
    // the split direction matches, return the other branch's first leaf
    if (node.dir === "row" && (dir === "left" || dir === "right")) {
      if (inA && dir === "right") return firstLeaf(node.b);
      if (inB && dir === "left") return firstLeaf(node.a);
    }
    if (node.dir === "col" && (dir === "up" || dir === "down")) {
      if (inA && dir === "down") return firstLeaf(node.b);
      if (inB && dir === "up") return firstLeaf(node.a);
    }
    return null;
  };

  const focusLeafDirection = (tabId: number, dir: "left" | "right" | "up" | "down") => {
    const tab = tabsRef.current.find((t) => t.id === tabId);
    if (!tab) return;
    const sibling = findSiblingLeaf(tab.root, tab.focused, dir);
    if (sibling) {
      updateTab(tabId, (t) => ({ ...t, focused: sibling }));
    }
  };

  const ratioLeaf = (tabId: number, splitId: number, ratio: number) =>
    updateTab(tabId, (t) => ({ ...t, root: setRatio(t.root, splitId, ratio) }));

  const updateLeafCwd = (tabId: number, leafId: number, cwd: string) =>
    updateTab(tabId, (t) => ({ ...t, root: setLeafCwd(t.root, leafId, cwd) }));

  const updateLeafCheckpoint = (
    tabId: number,
    leafId: number,
    checkpoint: { cwd?: string; command?: string; exitCode?: number | null; at?: number },
  ) =>
    updateTab(tabId, (t) => {
      const safe = checkpoint.command && !isSafeCheckpointCommand(checkpoint.command)
        ? { ...checkpoint, command: undefined }
        : checkpoint;
      return { ...t, root: setLeafCheckpoint(t.root, leafId, safe) };
    });

  const renameTab = (id: number, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    updateTab(id, (t) => ({ ...t, title: trimmed, renamed: true }));
    renameSession(tabSessionId(id), trimmed);
  };

  const setTabColor = (id: number, color: string | undefined) =>
    updateTab(id, (t) => ({ ...t, color }));

  const moveTab = (fromIndex: number, toIndex: number) => {
    setTabs((prev) => {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= prev.length || toIndex >= prev.length) return prev;
      const next = [...prev];
      const [removed] = next.splice(fromIndex, 1);
      // Prevent moving a pinned tab after an unpinned tab
      const pinnedCount = next.filter((t) => t.pinned).length;
      if (removed.pinned && toIndex > pinnedCount) {
        next.splice(pinnedCount, 0, removed);
      } else if (!removed.pinned && toIndex < pinnedCount) {
        next.splice(pinnedCount, 0, removed);
      } else {
        next.splice(toIndex, 0, removed);
      }
      return next;
    });
  };

  const pinTab = (id: number) => {
    setTabs((prev) => {
      const tab = prev.find((t) => t.id === id);
      if (!tab || tab.pinned) return prev;
      const next = prev.filter((t) => t.id !== id);
      // Insert pinned tab at the beginning of pinned section
      const pinnedCount = next.filter((t) => t.pinned).length;
      next.splice(pinnedCount, 0, { ...tab, pinned: true });
      return next;
    });
  };

  const unpinTab = (id: number) => {
    setTabs((prev) => {
      const tab = prev.find((t) => t.id === id);
      if (!tab || !tab.pinned) return prev;
      const next = prev.filter((t) => t.id !== id);
      // Insert unpinned tab after all pinned tabs
      const pinnedCount = next.filter((t) => t.pinned).length;
      next.splice(pinnedCount, 0, { ...tab, pinned: false });
      return next;
    });
  };

  // Auto-title the active tab from the active terminal's cwd (husk v1), unless
  // it was manually renamed.
  const cwd = useActiveTerminalCwd();
  useEffect(() => {
    if (!cwd) return;
    const title = basename(cwd);
    setTabs((prev) =>
      prev.map((t) => (t.id === activeId && !t.renamed && t.title !== title ? { ...t, title } : t)),
    );
  }, [cwd, activeId]);

  return {
    tabs,
    activeId,
    /** The home folder, once the native side reports it; empty until then. */
    home,
    setActiveId,
    addTab,
    closeTab,
    closeTabs,
    splitLeaf,
    toggleMaximizeLeaf,
    moveLeafToTab,
    closeLeaf,
    reopenClosed,
    focusLeaf,
    focusLeafDirection,
    ratioLeaf,
    updateLeafCwd,
    updateLeafCheckpoint,
    renameTab,
    setTabColor,
    updateTab,
    moveTab,
    pinTab,
    unpinTab,
  };
}
