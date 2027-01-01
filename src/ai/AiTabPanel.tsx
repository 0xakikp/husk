import { useState, useEffect, useLayoutEffect, useRef, useMemo, useId } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  PlusSignIcon,
  MessageMultiple02Icon,
  Archive02Icon,
  Delete02Icon,
  Search01Icon,
  Settings01Icon,
  PencilEdit01Icon,
  SidebarLeftIcon,
  Cancel01Icon,
  Message01Icon,
  ArrowRight01Icon,
  PinIcon,
  PinOffIcon,
  Folder01Icon,
  MoreHorizontalIcon,
} from "@hugeicons/core-free-icons";
import { GlyphMark } from "../brand/GlyphLogo";
import { cn } from "../lib/utils";
import { compactSessionAge } from "./conversationAge";
import { huskContextMenuContentClass, huskContextMenuItemClass, huskContextMenuDangerClass } from "../components/HuskContextMenu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../components/ui/tooltip";
import { TerminalAiComposer } from "../terminal/TerminalAiComposer";
import { usePrefs, setPrefs } from "../settings/preferences";
import {
  useSessions,
  useActiveSessionId,
  setActiveSessionId,
  createSession,
  deleteSession,
  archiveSession,
  unarchiveSession,
  setSessionPinned,
  getSession,
  ensureSession,
  updateSession,
  isTabSessionId,
  type AiSession,
} from "./sessionStore";
import { getPendingEdits, subscribePendingEdits } from "./pendingEdits";
import { getPendingMcpActions, subscribePendingMcpActions } from "./pendingActions";
import "./AiTabPanel.css";

function groupDate(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  const startOfWeek = startOfToday - now.getDay() * 86400000;

  if (ts >= startOfToday) return "Today";
  if (ts >= startOfYesterday) return "Yesterday";
  if (ts >= startOfWeek) return "This week";
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString(undefined, { month: "long" });
  return d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

/** Workspace group label: the folder name, or the SSH host for a remote
 * folder. The full path stays in the group's title attribute. */
export function workspaceGroup(session: Pick<AiSession, "workspacePath" | "remoteWorkspace">): { key: string; label: string; title: string } {
  if (session.remoteWorkspace) {
    const { host, path } = session.remoteWorkspace;
    const name = path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
    return { key: `ssh:${host}:${path}`, label: `${name} · ${host}`, title: `SSH ${host}:${path}` };
  }
  if (session.workspacePath) {
    const name = session.workspacePath.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || session.workspacePath;
    return { key: `local:${session.workspacePath}`, label: name, title: session.workspacePath };
  }
  return { key: "none", label: "No workspace", title: "Conversations without a workspace" };
}

function fuzzyMatch(query: string, text: string): boolean {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  let ti = 0;
  for (let i = 0; i < q.length; i++) {
    const idx = t.indexOf(q[i], ti);
    if (idx === -1) return false;
    ti = idx + 1;
  }
  return true;
}

const searchText = new WeakMap<object, string>();
function messageSearchText(message: { content: string }): string {
  const cached = searchText.get(message);
  if (cached !== undefined) return cached;
  const text = message.content.toLocaleLowerCase();
  searchText.set(message, text);
  return text;
}

/** Search every message, not the truncated preview. Cache immutable message
 * text so typing a query does not copy a whole archive on every keystroke. */
export function sessionMatchesQuery(session: Pick<AiSession, "name" | "messages">, query: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  if (!q || fuzzyMatch(q, session.name)) return true;
  const words = q.split(/\s+/);
  return session.messages.some((message) => {
    const text = messageSearchText(message);
    return words.every((word) => text.includes(word));
  });
}

function sessionPreview(messages: { role: string; content: string }[]): string {
  let last: typeof messages[number] | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].content.trim()) { last = messages[i]; break; }
  }
  if (!last) return "No messages yet";
  const text = last.content.trim().split("\n")[0].slice(0, 100);
  return text.length < last.content.trim().length ? text + "…" : text;
}

export function AiTabPanel({
  onReturnToTerminal,
  onClose,
  maximized = false,
  onToggleMaximize,
}: {
  onReturnToTerminal: (session: AiSession) => void;
  onClose: () => void;
  /** Ask Glyph has the whole window (Focus Mode). Independent of the chat list. */
  maximized?: boolean;
  onToggleMaximize?: () => void;
}) {
  const sessions = useSessions();
  const activeId = useActiveSessionId();
  const prefs = usePrefs();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [showUnstarted, setShowUnstarted] = useState(false);
  const [query, setQuery] = useState("");
  const [chatsHidden, setChatsHidden] = useState(false);
  const [compact, setCompact] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [containerWidth, setContainerWidth] = useState(1000);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [pendingEdits, setPendingEdits] = useState(getPendingEdits);
  const [pendingActions, setPendingActions] = useState(getPendingMcpActions);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);
  const sidebarOpenerRef = useRef<HTMLElement | null>(null);
  const renameCancelledRef = useRef(false);
  /* Rename and Delete move focus on purpose (to the name field, to Cancel):
     the More menu then must not hand it back to its trigger as it closes. */
  const menuKeepsFocusRef = useRef(false);
  const sidebarId = useId();
  const deleteDescriptionId = useId();

  // Resizable session sidebar
  const sidebarRef = useRef<HTMLDivElement>(null);
  const sidebarDragRef = useRef(false);
  const sidebarWidthRef = useRef(prefs.aiSidebarWidth ?? 240);
  const [sidebarWidth, setSidebarWidth] = useState(sidebarWidthRef.current);
  const maxSidebarWidth = Math.max(160, Math.min(380, containerWidth - 360));
  const visibleSidebarWidth = Math.min(sidebarWidth, maxSidebarWidth);
  const sidebarVisible = compact ? drawerOpen : !chatsHidden;
  const maxSidebarWidthRef = useRef(maxSidebarWidth);
  maxSidebarWidthRef.current = maxSidebarWidth;

  // Observe this panel, not the window: Files also changes the usable width.
  // The composer stays mounted while Chats opens, preserving its draft.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    let wasCompact = false;
    const update = (width: number) => {
      if (width <= 0) return;
      setContainerWidth(width);
      const nextCompact = width < 680;
      if (nextCompact && !wasCompact && sidebarRef.current?.contains(document.activeElement)) {
        requestAnimationFrame(() => panel.querySelector<HTMLButtonElement>(".composer-session-list-btn")?.focus());
      }
      wasCompact = nextCompact;
      setCompact(nextCompact);
    };
    update(panel.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width));
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (compact && drawerOpen) inputRef.current?.focus();
    if (!compact) setDrawerOpen(false);
  }, [compact, drawerOpen]);

  useLayoutEffect(() => { if (deleteId) cancelDeleteRef.current?.focus(); }, [deleteId]);

  const focusComposer = () => {
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLTextAreaElement>(".composer-textarea")?.focus());
  };
  const closeSidebar = () => {
    setDrawerOpen(false);
    if (!compact) setChatsHidden(true);
    setDeleteId(null);
    setEditingId(null);
    requestAnimationFrame(() => {
      const opener = sidebarOpenerRef.current;
      if (opener?.isConnected && !sidebarRef.current?.contains(opener)) opener.focus();
      else panelRef.current?.querySelector<HTMLButtonElement>(".composer-session-list-btn")?.focus();
    });
  };
  const showSidebar = () => {
    const opener = document.activeElement;
    sidebarOpenerRef.current = opener instanceof HTMLElement && opener !== document.body && opener !== document.documentElement ? opener : null;
    setChatsHidden(false);
    if (compact) setDrawerOpen(true);
    else requestAnimationFrame(() => inputRef.current?.focus());
  };
  const selectSession = (id: string) => {
    setActiveSessionId(id);
    if (compact) { setDrawerOpen(false); focusComposer(); }
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!sidebarDragRef.current || !sidebarRef.current) return;
      const left = sidebarRef.current.getBoundingClientRect().left;
      const next = Math.min(maxSidebarWidthRef.current, Math.max(160, Math.round(e.clientX - left)));
      sidebarWidthRef.current = next;
      setSidebarWidth(next);
    };
    const onUp = () => {
      if (!sidebarDragRef.current) return;
      sidebarDragRef.current = false;
      setPrefs({ aiSidebarWidth: sidebarWidthRef.current });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  useEffect(() => subscribePendingEdits(() => setPendingEdits(getPendingEdits())), []);
  useEffect(() => subscribePendingMcpActions(() => setPendingActions(getPendingMcpActions())), []);

  // Ensure a global session exists for the AI tab itself
  useEffect(() => {
    ensureSession("global", { name: "AI Chat", source: "ai-tab" });
    if (!activeId) {
      setActiveSessionId("global");
    }
  }, [activeId]);

  const activeSession = activeId ? getSession(activeId) : getSession("global");

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return sessions;
    return sessions.filter((s) => sessionMatchesQuery(s, q));
  }, [sessions, query]);

  /* Empty pane/workspace chats are created automatically. They stay one click
     away under "Not started", not listed as chat history. A draft, task or the
     current selection keeps a chat in the main list. */
  const isUnstarted = (s: typeof sessions[0]) => s.messages.length === 0 && !s.input?.trim() && !s.task && s.id !== activeSession.id;
  const pinnedList = filtered.filter((s) => !s.archived && s.pinned);
  const unstartedList = filtered.filter((s) => !s.archived && !s.pinned && isUnstarted(s));
  const activeList = filtered.filter((s) => !s.archived && !s.pinned && !isUnstarted(s));
  const grouping = prefs.aiSidebarGrouping === "workspace" ? "workspace" : "date";
  const archivedList = filtered.filter((s) => s.archived);

  /* Date grouping is the default. Workspace grouping is optional and keeps the
     same recency order inside each group; groups follow their newest chat. */
  const groupedActive = useMemo(() => {
    const groups = new Map<string, { label: string; title?: string; items: typeof activeList }>();
    for (const s of activeList) {
      const g = grouping === "workspace" ? workspaceGroup(s) : { key: groupDate(s.updatedAt), label: groupDate(s.updatedAt), title: undefined };
      if (!groups.has(g.key)) groups.set(g.key, { label: g.label, title: g.title, items: [] });
      groups.get(g.key)!.items.push(s);
    }
    return Array.from(groups.entries());
  }, [activeList, grouping]);

  const startRename = (id: string, name: string) => {
    renameCancelledRef.current = false;
    setEditingId(id);
    setEditName(name);
  };

  const focusSessionRow = (id: string) => requestAnimationFrame(() => {
    Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>("[data-session-id]") ?? [])
      .find((row) => row.dataset.sessionId === id)?.querySelector<HTMLButtonElement>("button")?.focus();
  });

  const commitRename = (restoreFocus = false) => {
    if (!renameCancelledRef.current && editingId && editName.trim()) {
      updateSession(editingId, (s) => ({ ...s, name: editName.trim() }));
    }
    if (restoreFocus && editingId) focusSessionRow(editingId);
    setEditingId(null);
  };

  const deleteTarget = sessions.find((session) => session.id === deleteId);
  const deleteBlocked = deleteTarget && (
    deleteTarget.messages.some((message) => message.streaming) || deleteTarget.task?.status === "running"
      ? "Stop the active response or task before deleting this chat."
      : pendingEdits.some((edit) => edit.sessionId === deleteTarget.id) || pendingActions.some((action) => action.sessionId === deleteTarget.id)
        ? "Review or dismiss this chat’s pending changes and actions before deleting it."
        : deleteTarget.id === "global" && sessions.length === 1
          ? "The default chat cannot be deleted while it is the only chat."
          : ""
  );
  const cancelDelete = () => {
    setDeleteId(null);
    requestAnimationFrame(() => deleteTriggerRef.current?.isConnected ? deleteTriggerRef.current.focus() : inputRef.current?.focus());
  };

  const sessionRow = (s: typeof sessions[0], isArchived = false) => {
    const isActive = activeSession.id === s.id;
    const isTerminal = isTabSessionId(s.id);
    const preview = sessionPreview(s.messages);
    const streaming = s.messages.some((message) => message.streaming);
    const proposedEdits = pendingEdits.filter((edit) => edit.sessionId === s.id).length;
    const hasFailureEvidence = s.messages.some((message) =>
      message.trace?.context.some((item) => /\bexit\s+[1-9]\d*\b/i.test(item.label)),
    );
    const state = streaming
      ? { label: "Thinking", tone: "thinking", title: "A response is streaming" }
      : proposedEdits > 0
        ? { label: `${proposedEdits} edit${proposedEdits > 1 ? "s" : ""}`, tone: "edits", title: "Proposed edits waiting for review" }
        : hasFailureEvidence
          ? { label: "Failure", tone: "failure", title: "This chat included failed terminal output as context" }
          : null;
    /* Secondary line: what the chat is attached to and how long it is, from
       the session alone. The workspace is left out when groups already name it. */
    const messageCount = s.messages.filter((message) => message.content.trim()).length;
    const place = workspaceGroup(s);
    const meta = [
      isTerminal ? "Terminal" : "",
      grouping === "workspace" || place.key === "none" ? "" : place.label,
      messageCount ? `${messageCount} message${messageCount === 1 ? "" : "s"}` : "No messages",
    ].filter(Boolean).join(" · ");
    const keepFocus = (event: Event) => { if (menuKeepsFocusRef.current) { event.preventDefault(); menuKeepsFocusRef.current = false; } };
    const moreTrigger = () => Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>("[data-session-id]") ?? [])
      .find((row) => row.dataset.sessionId === s.id)?.querySelector<HTMLButtonElement>(".ai-session-more") ?? null;
    return (
      <div
        key={s.id}
        data-session-id={s.id}
        className={cn("ai-session-row group", isActive && "is-active", s.pinned && !isArchived && "is-pinned")}
      >
        {editingId === s.id ? (
          <input
            autoFocus
            aria-label={`Rename ${s.name}`}
            maxLength={120}
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            onBlur={() => commitRename()}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); commitRename(true); }
              if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); renameCancelledRef.current = true; setEditingId(null); focusSessionRow(s.id); }
            }}
            className="ai-session-rename"
          />
        ) : (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => selectSession(s.id)}
                  aria-current={isActive ? "true" : undefined}
                  aria-label={`${s.name}${s.pinned ? ", pinned" : ""}${isArchived ? ", archived" : ""}`}
                  className="ai-session-row-main"
                >
                  {/* One conversation icon for every chat; a terminal's chat
                      says so in the quiet line beneath its title. */}
                  <span className="ai-session-row-icon" aria-hidden="true">
                    <HugeiconsIcon icon={Message01Icon} size={18} strokeWidth={1.6} />
                  </span>
                  <span className="ai-session-row-text">
                    <span className="ai-session-row-title">
                      <span className="ai-session-row-name">{s.name}</span>
                    </span>
                    <span className="ai-session-row-meta">
                      <span className="ai-session-row-where">{meta}</span>
                      {state && <span className={cn("ai-session-state-badge", `is-${state.tone}`)} title={state.title}>{state.label}</span>}
                      <time className="ai-session-row-time" dateTime={new Date(s.updatedAt).toISOString()}>{compactSessionAge(s.updatedAt)}</time>
                    </span>
                  </span>
                  <span className="ai-session-preview sr-only">{preview}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" align="start" sideOffset={10} className="ai-session-tooltip">
                <strong>{s.name}</strong>
                {/* What it belongs to, also where compact rows leave it out. */}
                <small>{meta}</small>
                {preview && preview !== "No messages yet" ? <span>{preview}</span> : null}
              </TooltipContent>
            </Tooltip>

            {/* Pin stays one click away; the rest share one menu, over the
                time slot, so the title never moves or is covered. */}
            <div className="ai-session-row-actions">
              {!isArchived && <button
                type="button"
                onClick={() => setSessionPinned(s.id, !s.pinned)}
                className="ai-session-action"
                title={s.pinned ? "Unpin" : "Pin"}
                aria-label={`${s.pinned ? "Unpin" : "Pin"} ${s.name}`}
                aria-pressed={Boolean(s.pinned)}
              >
                <HugeiconsIcon icon={s.pinned ? PinOffIcon : PinIcon} size={16} strokeWidth={1.75} />
              </button>}
              {/* Not modal: Rename and Delete hand focus to the name field and
                  to Cancel, which a trapped menu would pull back. */}
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="ai-session-action ai-session-more" title="More" aria-label={`More actions for ${s.name}`}>
                    <HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={1.75} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={4} className={cn(huskContextMenuContentClass, "ai-session-menu")} onCloseAutoFocus={keepFocus}>
                  <DropdownMenuItem
                    className={huskContextMenuItemClass}
                    aria-label={`Rename ${s.name}`}
                    onSelect={() => { menuKeepsFocusRef.current = true; startRename(s.id, s.name); }}
                  >
                    <HugeiconsIcon icon={PencilEdit01Icon} size={14} strokeWidth={1.7} aria-hidden="true" />Rename
                  </DropdownMenuItem>
                  {isArchived ? (
                    <DropdownMenuItem className={huskContextMenuItemClass} aria-label={`Unarchive ${s.name}`} onSelect={() => unarchiveSession(s.id)}>
                      <HugeiconsIcon icon={Archive02Icon} size={14} strokeWidth={1.7} aria-hidden="true" />Unarchive
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      className={huskContextMenuItemClass}
                      aria-label={`Archive ${s.name}`}
                      onSelect={() => { archiveSession(s.id); if (isActive) setShowArchived(true); }}
                    >
                      <HugeiconsIcon icon={Archive02Icon} size={14} strokeWidth={1.7} aria-hidden="true" />Archive
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator className="husk-context-menu-separator" />
                  <DropdownMenuItem
                    variant="destructive"
                    className={cn(huskContextMenuItemClass, huskContextMenuDangerClass)}
                    aria-label={`Delete ${s.name}`}
                    onSelect={() => { menuKeepsFocusRef.current = true; deleteTriggerRef.current = moreTrigger(); setDeleteId(s.id); }}
                  >
                    <HugeiconsIcon icon={Delete02Icon} size={14} strokeWidth={1.7} aria-hidden="true" />Delete…
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <TooltipProvider delayDuration={450} skipDelayDuration={150}>
    <div ref={panelRef} className="ai-tab-panel relative flex h-full w-full overflow-hidden" data-compact={compact || undefined}>
      {compact && sidebarVisible && <button type="button" className="ai-session-backdrop" onClick={closeSidebar} tabIndex={-1} aria-label="Close chats" />}
      {/* Session sidebar */}
      {sidebarVisible && <div
        key="sessions"
        id={sidebarId}
        ref={sidebarRef}
        className="ai-session-sidebar relative flex h-full shrink-0 flex-col border-r border-border/50 bg-background/95"
        style={{ width: compact ? undefined : visibleSidebarWidth }}
        role={compact ? "dialog" : "complementary"}
        aria-modal={compact ? true : undefined}
        aria-label="Chats"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault(); event.stopPropagation();
            if (deleteId) cancelDelete(); else closeSidebar();
          }
          if (compact && event.key === "Tab") {
            const controls = Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), [tabindex='0']") ?? []);
            const first = controls[0], last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
          }
        }}
      >
        {/* drag-to-resize handle */}
        {!compact && <div
          className="husk-resize-seam husk-resize-seam-vertical absolute -right-[6px] top-0 bottom-0 z-30 w-3 cursor-ew-resize touch-none"
          role="separator"
          aria-label="Chats sidebar width"
          aria-orientation="vertical"
          aria-valuemin={160}
          aria-valuemax={maxSidebarWidth}
          aria-valuenow={visibleSidebarWidth}
          aria-controls={sidebarId}
          tabIndex={0}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? 160 : event.key === "End" ? maxSidebarWidth
              : Math.max(160, Math.min(maxSidebarWidth, visibleSidebarWidth + (event.key === "ArrowRight" ? 16 : -16)));
            sidebarWidthRef.current = next; setSidebarWidth(next); setPrefs({ aiSidebarWidth: next });
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            sidebarDragRef.current = true;
          }}
          title="Drag or use arrow keys to resize"
        />}
        <div className="ai-session-heading flex h-9 shrink-0 items-center justify-between border-b border-border/50 px-3">
          <span className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-foreground tracking-tight">
            <HugeiconsIcon icon={MessageMultiple02Icon} size={13} strokeWidth={1.75} />
            Chats
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setPrefs({ aiSidebarGrouping: grouping === "workspace" ? "date" : "workspace" })}
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors aria-pressed:text-primary"
              title={grouping === "workspace" ? "Group by date" : "Group by workspace"}
              aria-label="Group by workspace"
              aria-pressed={grouping === "workspace"}
            >
              <HugeiconsIcon icon={Folder01Icon} size={16} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={closeSidebar}
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              title={compact ? "Close chats" : "Hide the chat list; Chats in the header shows it again"}
              aria-label={compact ? "Close chats" : "Hide chats"}
            >
              <HugeiconsIcon icon={compact ? Cancel01Icon : SidebarLeftIcon} size={16} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => {
                const s = createSession({ source: "ai-tab" });
                selectSession(s.id);
              }}
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors"
              title="New chat"
              aria-label="New chat"
            >
              <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.75} />
            </button>
          </div>
        </div>
        <div className="ai-session-search px-2 pt-2">
          <div className="relative">
            <HugeiconsIcon icon={Search01Icon} size={14} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 -translate-y-1/2" />
            <input
              ref={inputRef}
              type="text"
              aria-label="Search chats and messages"
              maxLength={256}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats and messages…"
              className="w-full box-border border border-border/50 bg-muted/20 text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:bg-muted/40 transition-colors"
            />
          </div>
        </div>
        <div className="ai-session-list flex-1 overflow-y-auto p-2" aria-label="Conversations">
          {groupedActive.length === 0 && pinnedList.length === 0 && archivedList.length === 0 && unstartedList.length === 0 ? (
            <div className="ai-session-empty px-2 py-6 text-center text-[11.5px] text-muted-foreground/40" role="status">
              {query.trim() ? "No matching chats" : "No chats yet"}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {pinnedList.length > 0 && (
                <div className="flex flex-col gap-0.5" role="group" aria-label="Pinned">
                  <div className="ai-session-date"><HugeiconsIcon icon={PinIcon} size={12} strokeWidth={1.8} aria-hidden="true" />Pinned</div>
                  {pinnedList.map((s) => sessionRow(s))}
                </div>
              )}
              {groupedActive.map(([key, group]) => (
                <div key={key} className="flex flex-col gap-0.5" role="group" aria-label={group.label}>
                  <div className="ai-session-date" title={group.title}>
                    {group.label}
                  </div>
                  {group.items.map((s) => sessionRow(s))}
                </div>
              ))}
            </div>
          )}

          {unstartedList.length > 0 && <div className="ai-session-unstarted">
            <button type="button" className="ai-session-section-toggle" aria-expanded={showUnstarted} onClick={() => setShowUnstarted((value) => !value)}>
              <span>Not started</span><span className="ai-session-section-count">{unstartedList.length}</span>
              <HugeiconsIcon icon={ArrowRight01Icon} size={11} strokeWidth={1.8} aria-hidden="true" style={{ transform: showUnstarted ? "rotate(90deg)" : undefined }} />
            </button>
            {showUnstarted && <div className="flex flex-col gap-0.5 mt-1">{unstartedList.map((session) => sessionRow(session))}</div>}
          </div>}

          {archivedList.length > 0 && (
            <div className="mt-3 pt-2 border-t border-border/30">
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                aria-expanded={Boolean(query.trim()) || showArchived}
                disabled={Boolean(query.trim())}
                className="flex w-full items-center justify-between px-2 py-1 text-[11.5px] text-muted-foreground/60 hover:text-foreground transition-colors"
              >
                <span>Archived ({archivedList.length})</span>
                <HugeiconsIcon icon={ArrowRight01Icon} size={11} strokeWidth={1.8} aria-hidden="true" style={{ transform: query.trim() || showArchived ? "rotate(90deg)" : undefined }} />
              </button>
              {(query.trim() || showArchived) && (
                <div className="flex flex-col gap-0.5 mt-1 opacity-70">
                  {archivedList.map((s) => sessionRow(s, true))}
                </div>
              )}
            </div>
          )}
        </div>
        {deleteTarget && <div className="ai-session-delete-confirm" role="group" aria-label={`Delete ${deleteTarget.name}?`} aria-describedby={deleteDescriptionId}>
          <strong>Delete “{deleteTarget.name}”?</strong>
          <p id={deleteDescriptionId}>{deleteBlocked || "This removes the conversation and its unsent draft. This cannot be undone."}</p>
          <div>
            <button ref={cancelDeleteRef} type="button" onClick={cancelDelete}>Cancel</button>
            <button type="button" className="ai-session-delete-accept" disabled={Boolean(deleteBlocked)} onClick={() => {
              // Re-check live queues at confirmation, not only the render that
              // opened this prompt. New proposals must not be orphaned.
              const current = getSession(deleteTarget.id);
              if (current.id !== deleteTarget.id || current.messages.some((message) => message.streaming) || current.task?.status === "running"
                || getPendingEdits().some((edit) => edit.sessionId === current.id)
                || getPendingMcpActions().some((action) => action.sessionId === current.id)) return;
              deleteSession(current.id); setDeleteId(null); inputRef.current?.focus();
            }}>Delete chat</button>
          </div>
        </div>}
      </div>}

      {/* Chat area */}
      {/* This is a vertical flex boundary for the full composer. Without
          min-h-0, a long transcript can make the composer grow past this pane
          and the AI tab's outer overflow clips its connection footer. */}
      <div key="conversation" className="ai-tab-conversation flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" inert={compact && sidebarVisible ? true : undefined} aria-hidden={compact && sidebarVisible ? true : undefined}>
        {prefs.aiEnabled ? (
          <TerminalAiComposer
            key={activeSession.id}
            sessionId={activeSession.id}
            variant="full"
            registerToggle={false}
            registerOpen={false}
            registerSend={false}
            onShowSessionList={!sidebarVisible ? showSidebar : undefined}
            onReturnToTerminal={() => onReturnToTerminal(activeSession)}
            onCloseFull={onClose}
            maximized={maximized}
            onToggleMaximize={onToggleMaximize}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
            {!sidebarVisible && <button type="button" className="composer-session-list-btn" onClick={showSidebar}>Chats</button>}
            <div className="composer-avatar-lg opacity-40"><GlyphMark size={22} /></div>
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold text-foreground">AI is disabled</h3>
              <p className="max-w-[260px] text-[11px] text-muted-foreground">
                Enable AI in Settings to use Ask Glyph chat, command suggestions, and inline assistance.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent("husk:open-settings"));
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-3 py-1.5 text-[11px] font-medium text-primary hover:bg-primary/15"
            >
              <HugeiconsIcon icon={Settings01Icon} size={12} strokeWidth={1.75} />
              Open Settings
            </button>
          </div>
        )}
      </div>
    </div>
    </TooltipProvider>
  );
}
