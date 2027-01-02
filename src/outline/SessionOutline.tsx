import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDownDoubleIcon, ArrowUpDoubleIcon, Cancel01Icon, ComputerTerminal02Icon, GitBranchIcon, MinusSignIcon, Search01Icon, Tick02Icon, TimelineListIcon, WorkflowSquare01Icon } from "@hugeicons/core-free-icons";
import { askAboutFocusedTerminal, isComposerOpen, subscribeComposerOpen, toggleComposer } from "../ai/bubbleStore";
import { useActiveRemoteTerminal, useActiveTerminalCwd } from "../ai/terminalContext";
import { GlyphMark } from "../brand/GlyphLogo";
import { ExplorerEntryIcon } from "../explorer/ExplorerEntryIcon";
import { useFolderChanges } from "../explorer/folderChanges";
import { WorkingSet, useWorkingSetCollapsed } from "../explorer/WorkingSet";
import { changesLabel } from "../git/repositoryWording";
import { usePrefs } from "../settings/preferences";
import { countTerminalColumns } from "../terminal/chatWidth";
import { investigateCommand } from "../terminal/investigateCommand";
import { getSessionHandle, getSessionStatus, subscribeSessionStatus } from "../terminal/registry";
import type { ScrollNavigationCommand, ScrollNavigationSnapshot, TerminalScrollNavigation } from "../terminal/scrollNavigation";
import { getTerminalStatus, subscribeTerminalStatus } from "../terminal/statusBarState";
import { commandSummary, observedWorkflowSteps } from "../terminal/TerminalNavigation";
import { PanelHeader } from "../shell/PanelHeader";
import { toast } from "../toast";
import { requestWorkflowStepsCapture } from "../workflows/captureRequest";
import { getWorkspaceRoot, useWorkspaceRoot } from "../workspace/store";
import {
  OUTLINE_DEFAULT_WIDTH, OUTLINE_MIN_WIDTH, closeSessionOutline, outlineLayout, reportSessionOutlinePlacement,
  setSessionOutlineView, setSessionOutlineWidth, takeSessionOutlineRequest, useSessionOutline, type OutlineView,
} from "./outlineStore";
import { summarizeCommandOutput, type OutputSummary } from "./outputSummary";
import { useOutlineChanges, type OutlineChangedFile } from "./useOutlineChanges";
import "./SessionOutline.css";

/* Session outline (CORE `.outline`, design/core/workspace.js): the contextual
   panel beside the well. Its Outline view is the focused pane's session at a
   glance, a presentation over what already exists: the pane's retained
   command starts and ends (scrollNavigation), its observed location
   (statusBarState), Git's status for its folder, the existing jump, Ask Glyph
   and reviewed workflow capture paths. Its Working Set view is the files that
   matter in this workspace (src/explorer/WorkingSet.tsx), the one place it is
   shown. Everything works without AI; Ask Glyph only ever opens a draft with
   the output attached for review, and nothing is sent until the person does. */

/** Commands shown before "Show earlier": the session's recent shape. */
export const RECENT_COMMANDS = 8;
/** Changed files listed before deferring to Source Control. */
export const CHANGED_FILES_SHOWN = 12;

const NO_SNAPSHOT: ScrollNavigationSnapshot = Object.freeze({
  enabled: false, viewportRow: 0, baseRow: 0, rows: 0, atBottom: true, hasNewOutput: false,
  commands: Object.freeze([]) as readonly ScrollNavigationCommand[], currentCommandId: null, canGoBack: false, notice: null, peek: null,
});
const noSubscription = () => () => {};
const noSnapshot = () => NO_SNAPSHOT;

type CommandStatus = "passed" | "failed" | "running" | "unknown";

export function commandStatus(command: ScrollNavigationCommand, running: boolean): CommandStatus {
  if (command.endLine === null && command.durationMs === null) return running ? "running" : "unknown";
  if (command.exitCode === null) return "unknown";
  return command.exitCode === 0 ? "passed" : "failed";
}

const STATUS_WORDS: Record<CommandStatus, string> = {
  passed: "Succeeded",
  failed: "Failed",
  running: "Running",
  unknown: "Finish not reported",
};

export function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

const folderName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
const parentFolder = (path: string) => path.split("/").slice(0, -1).join("/");

function insideWorkspace(path: string): boolean {
  const root = getWorkspaceRoot()?.replace(/[\\/]+$/, "");
  return Boolean(root) && path.startsWith(`${root}/`);
}

const NO_FILES: string[] = [];
const NOOP = () => {};

/** The panel's views, in tab order. */
const VIEWS: readonly { id: OutlineView; label: string }[] = [
  { id: "outline", label: "Outline" },
  { id: "working-set", label: "Working Set" },
];

const px = (value: string) => parseFloat(value) || 0;

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Where focus goes when the panel hides with no terminal in front: into the
 *  well, at the tab in front, or, where Home covers the tabs, at Home's
 *  first control. Never left on the page's body. */
function focusWell(): void {
  const well = document.querySelector<HTMLElement>(".precision-content");
  if (!well) return;
  const reachable = (element: HTMLElement) => !element.closest("[inert], [aria-hidden='true'], [hidden]");
  const tab = well.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  (tab && reachable(tab) ? tab : [...well.querySelectorAll<HTMLElement>(FOCUSABLE)].find(reachable))?.focus();
}

/** The shell gaps in the frame (Precision.css): its padding, the gap between
 *  the well and the panel, and any margins they keep. None of it is room. */
function frameGaps(frame: Element, items: readonly (Element | null | undefined)[]): number {
  const style = getComputedStyle(frame);
  let gaps = px(style.paddingLeft) + px(style.paddingRight) + px(style.columnGap);
  for (const item of items) {
    if (!item) continue;
    const own = getComputedStyle(item);
    gaps += px(own.marginLeft) + px(own.marginRight);
  }
  return gaps;
}

/** The contextual panel beside the well: the focused pane's Outline, and the
 *  Working Set, switched by the tabs in its header. It stays optional: it
 *  opens only when asked, keeps the terminal's minimum width, yields to a
 *  right-docked Ask Glyph chat and steps aside in Focus Mode, whichever view
 *  it shows. */
export function SessionOutline({
  leafId, tabTitle, paneIndex, paneCount, focusMode, viewActive, chatHere = viewActive, dock, onExitFocus, onOpenSourceControl,
  openFiles = NO_FILES, activeFile = null, onOpenFile = NOOP, onOpenNote,
}: {
  /** The active terminal tab's focused pane, when there is a terminal. */
  leafId: number | null;
  tabTitle: string;
  /** 1-based position among the tab's panes, as pane headers number them. */
  paneIndex: number;
  paneCount: number;
  focusMode: boolean;
  /** The terminal is the tab in front, the one the Outline describes. */
  viewActive: boolean;
  /** The Ask Glyph side chat stands beside the tab in front when open: a
   *  terminal, or files in the editor. */
  chatHere?: boolean;
  /** The side the Ask Glyph chat docks to. */
  dock: "left" | "right";
  onExitFocus?: () => void;
  onOpenSourceControl: () => void;
  /** The Working Set's sources, as the Files sidebar had them: local editor
   *  tabs, the active file and the openers. */
  openFiles?: string[];
  activeFile?: string | null;
  onOpenFile?: (path: string, name: string) => void;
  onOpenNote?: (path: string, name: string) => void;
}) {
  const outline = useSessionOutline();
  const aiEnabled = usePrefs().aiEnabled;
  const composerOpen = useSyncExternalStore(subscribeComposerOpen, isComposerOpen);
  const [room, setRoom] = useState({ width: 0, columns: 1 });
  const [groupsCollapsed, setGroupsCollapsed] = useWorkingSetCollapsed();
  const asideRef = useRef<HTMLElement>(null);
  const ids = useId();
  const view = outline.view;
  const terminal = viewActive && leafId !== null;

  /* Room is measured on the frame the panel shares with the well: App.tsx
     renders it into a `display: contents` slot beside the well, so the frame
     is that slot's parent (in a test, its own parent). The frame keeps its
     size whether or not the panel is showing, so showing it never makes it
     hide again. The gaps around the well and the panel are not room. The
     parent is read through the panel's own element: a parent's ref is not
     attached yet when a child's layout effect runs in the same commit, as on
     a launch that restores it. */
  useLayoutEffect(() => {
    const aside = asideRef.current;
    const parent = aside?.parentElement ?? null;
    const frame = parent?.style.display === "contents" ? parent.parentElement : parent;
    if (!aside || !frame) return;
    const measure = () => {
      const well = [...frame.children].find((child) => child.classList.contains("precision-content"));
      const next = {
        width: Math.max(0, frame.clientWidth - frameGaps(frame, [aside, well])),
        columns: viewActive ? countTerminalColumns(frame.querySelector(".precision-surface-row"), aside) : 1,
      };
      setRoom((old) => old.width === next.width && old.columns === next.columns ? old : next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [paneCount, viewActive]);

  const chatBeside = composerOpen && chatHere;
  const layoutFor = (focus: boolean) => outlineLayout({
    open: outline.open, focusMode: focus, composerOpen: chatBeside, composerDock: dock,
    frameWidth: room.width, outlineWidth: outline.width, columns: room.columns,
  });
  const layout = layoutFor(focusMode);
  const placement = layout.placement;
  const shown = placement === "shown";

  useEffect(() => { reportSessionOutlinePlacement(placement); }, [placement]);
  useEffect(() => () => reportSessionOutlinePlacement("closed"), []);

  /* An explicit request to show the panel wins the right column back: it
     ends Focus Mode and closes a right-docked chat beside the tab in front
     (its conversation, draft and attachments stay; reopening it shows them).
     Restoring an open panel on launch is not a request and changes nothing
     else. Whether there is room is known only once the frame is measured,
     which comes after the first commit when the request is what mounts the
     panel: until then the frame reads as 0 wide, so the answer waits for a
     measured width. */
  const roomAsked = useRef(false);
  useEffect(() => {
    if (!takeSessionOutlineRequest()) return;
    if (focusMode) onExitFocus?.();
    if (chatBeside && dock === "right") { toggleComposer(); return; }
    roomAsked.current = true;
  }, [outline.request]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!roomAsked.current || !(room.width > 0)) return;
    roomAsked.current = false;
    if (layoutFor(false).placement === "narrow") {
      toast({ title: "No room for the session outline", message: `The ${viewActive ? "terminal" : "workspace"} needs its minimum width. Widen the window or hide the sidebar to show the panel beside it.`, variant: "info" });
    }
  }, [outline.request, room.width, room.columns]); // eslint-disable-line react-hooks/exhaustive-deps

  const focusTerminal = () => { if (leafId !== null) getSessionHandle(leafId)?.focus(); };

  /* Escape returns to the terminal when the terminal is in front; a view's
     own Escape (clearing the command filter) comes first. */
  function panelKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape" || event.defaultPrevented || !terminal) return;
    event.preventDefault();
    focusTerminal();
  }

  /* The views are tabs: the arrow keys move between them (wrapping), Home
     and End go to the first and last, and moving selects. */
  function tabKey(event: KeyboardEvent<HTMLDivElement>) {
    const index = VIEWS.findIndex((item) => item.id === view);
    const next = event.key === "ArrowRight" ? (index + 1) % VIEWS.length
      : event.key === "ArrowLeft" ? (index - 1 + VIEWS.length) % VIEWS.length
        : event.key === "Home" ? 0 : event.key === "End" ? VIEWS.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    setSessionOutlineView(VIEWS[next]!.id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  /* Resizing: the seam on the inner edge, by pointer or keyboard, as the
     sidebar's seam. The width is saved when a drag ends, and never past what
     the frame can give while the well keeps its minimum, so a resize cannot
     push the panel aside. */
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  function startResize(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: layout.width };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* the pointer may already be gone */ }
    event.currentTarget.dataset.dragging = "true";
  }
  function moveResize(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    // The seam is on the panel's left edge: moving left widens it.
    setSessionOutlineWidth(Math.min(layout.maxWidth, current.startWidth + (current.startX - event.clientX)), false);
  }
  function endResize(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    drag.current = null;
    delete event.currentTarget.dataset.dragging;
    setSessionOutlineWidth(Math.min(layout.maxWidth, outline.width));
  }
  function resizeKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 64 : 16;
    const next = event.key === "ArrowLeft" ? layout.width + step : event.key === "ArrowRight" ? layout.width - step
      : event.key === "Home" ? OUTLINE_MIN_WIDTH : event.key === "End" ? layout.maxWidth
        : event.key === "Enter" || event.key === " " ? OUTLINE_DEFAULT_WIDTH : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    setSessionOutlineWidth(Math.min(layout.maxWidth, next));
  }

  const tabId = (id: OutlineView) => `${ids}-tab-${id}`;
  const panelId = (id: OutlineView) => `${ids}-view-${id}`;

  return (
    <aside
      ref={asideRef}
      className="session-outline"
      aria-label="Session outline"
      hidden={!shown}
      data-view={view}
      style={{ width: layout.width }}
      onKeyDown={panelKey}
    >
      <div
        className="session-outline-resize"
        role="separator"
        tabIndex={shown ? 0 : -1}
        aria-label="Resize session outline"
        aria-orientation="vertical"
        aria-valuemin={OUTLINE_MIN_WIDTH}
        aria-valuemax={layout.maxWidth}
        aria-valuenow={layout.width}
        title="Drag or use the arrow keys to resize · Enter restores the default width"
        onPointerDown={startResize}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onLostPointerCapture={(event) => { if (drag.current?.pointerId === event.pointerId) endResize(event); }}
        onDoubleClick={() => setSessionOutlineWidth(OUTLINE_DEFAULT_WIDTH)}
        onKeyDown={resizeKey}
      ><span className="husk-resize-grip" aria-hidden="true" /></div>

      {/* The shell's docked header (PanelHeader): the panel's capsule names
          the open view; the views' switch, still a tablist, leads the
          controls on the right, then the view's one action and Hide. */}
      <PanelHeader className="session-outline-head" icon={TimelineListIcon} title={VIEWS.find((item) => item.id === view)!.label} actions={<>
        <div className="session-outline-tabs" role="tablist" aria-label="Session outline views" onKeyDown={tabKey}>
          {VIEWS.map((item) => (
            <button key={item.id} type="button" role="tab" id={tabId(item.id)} className="session-outline-tab"
              aria-selected={view === item.id} aria-controls={panelId(item.id)} tabIndex={view === item.id ? 0 : -1}
              onClick={() => setSessionOutlineView(item.id)}>{item.label}</button>
          ))}
        </div>
        {view === "outline" && aiEnabled && terminal && <button type="button" className="session-outline-icon" aria-label={`Ask Glyph about ${tabTitle}`}
          title="Ask Glyph about this pane: opens a draft with its output attached for review. Nothing is sent until you do."
          onClick={() => { focusTerminal(); askAboutFocusedTerminal(); }}>
          <GlyphMark size={16} className="session-outline-glyph" />
        </button>}
        {view === "working-set" && <button type="button" className="session-outline-icon"
          aria-label={groupsCollapsed ? "Expand all groups" : "Collapse all groups"} title={groupsCollapsed ? "Expand all groups" : "Collapse all groups"}
          aria-controls={panelId("working-set")} onClick={() => setGroupsCollapsed(!groupsCollapsed)}>
          <HugeiconsIcon icon={groupsCollapsed ? ArrowDownDoubleIcon : ArrowUpDoubleIcon} size={16} strokeWidth={1.75} aria-hidden />
        </button>}
        <button type="button" className="session-outline-icon" aria-label="Hide session outline" title="Hide session outline"
          onClick={() => { closeSessionOutline(); if (terminal) focusTerminal(); else focusWell(); }}>
          <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </>} />

      <div role="tabpanel" id={panelId("outline")} aria-labelledby={tabId("outline")} className="session-outline-view" hidden={view !== "outline"}>
        {/* Kept mounted while another tab is in front, so the pane's filter
            and selection are there on return. */}
        {leafId !== null && <OutlineView leafId={leafId} tabTitle={tabTitle} paneIndex={paneIndex} paneCount={paneCount}
          hidden={!terminal} visible={shown && view === "outline" && terminal} onOpenSourceControl={onOpenSourceControl} />}
        {!terminal && <p className="session-outline-empty">Open a terminal to see its outline.</p>}
      </div>

      <div role="tabpanel" id={panelId("working-set")} aria-labelledby={tabId("working-set")} className="session-outline-view" hidden={view !== "working-set"}>
        <WorkingSetView visible={shown && view === "working-set"} openFiles={openFiles} activeFile={activeFile}
          onOpenFile={onOpenFile} onOpenNote={onOpenNote} collapsed={groupsCollapsed} onCollapsedChange={setGroupsCollapsed} />
      </div>
    </aside>
  );
}

/** The Working Set of the workspace folder (or, with none, a local
 *  terminal's folder), with Git's changes from the map the Files tree reads,
 *  read only while the view is in sight. */
function WorkingSetView({ visible, openFiles, activeFile, onOpenFile, onOpenNote, collapsed, onCollapsedChange }: {
  visible: boolean;
  openFiles: string[];
  activeFile: string | null;
  onOpenFile: (path: string, name: string) => void;
  onOpenNote?: (path: string, name: string) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}) {
  const workspace = useWorkspaceRoot();
  const cwd = useActiveTerminalCwd();
  const remote = useActiveRemoteTerminal();
  const root = workspace || (remote.isRemote ? "" : cwd) || null;
  const changes = useFolderChanges(root, visible);
  if (!root) return <p className="session-outline-empty">Open a workspace folder and the files that matter in it gather here.</p>;
  return <WorkingSet root={root} openFiles={openFiles} activeFile={activeFile} changes={changes} onOpenFile={onOpenFile}
    onOpenNote={onOpenNote} collapsed={collapsed} onCollapsedChange={onCollapsedChange} />;
}

/** The Outline view: the focused pane's session at a glance. */
function OutlineView({ leafId, tabTitle, paneIndex, paneCount, hidden, visible, onOpenSourceControl }: {
  leafId: number;
  tabTitle: string;
  paneIndex: number;
  paneCount: number;
  /** Another tab is in front: the view waits, mounted. */
  hidden: boolean;
  /** In sight now: Git is read and summaries are taken only then. */
  visible: boolean;
  onOpenSourceControl: () => void;
}) {
  const aiEnabled = usePrefs().aiEnabled;
  const listRef = useRef<HTMLOListElement>(null);
  const connection = useSyncExternalStore((listener) => subscribeSessionStatus(leafId, listener), () => getSessionStatus(leafId));
  const status = useSyncExternalStore((listener) => subscribeTerminalStatus(leafId, listener), () => getTerminalStatus(leafId));
  // Read after the session status so a session that starts is picked up.
  const navigation: TerminalScrollNavigation | null = getSessionHandle(leafId)?.getNavigation() ?? null;
  const snapshot = useSyncExternalStore(navigation?.subscribe ?? noSubscription, navigation?.getSnapshot ?? noSnapshot);
  const busy = Boolean(status?.command) || status?.startedAt != null;
  const changes = useOutlineChanges({
    leafId, scopeKey: status?.scopeKey ?? null, scope: status?.scope ?? null, cwd: status?.cwd ?? null,
    busy, completedAt: status?.lastRun?.at ?? null, active: visible,
  });

  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // A pane's selection and filter belong to that pane.
  useEffect(() => { setQuery(""); setShowAll(false); setSelectedId(null); }, [leafId]);

  const commands = snapshot.commands;
  const lastId = commands.length ? commands[commands.length - 1]!.id : null;
  const needle = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => needle ? commands.filter((command) => command.label.toLocaleLowerCase().includes(needle)) : commands, [commands, needle]);
  const visibleCommands = needle || showAll ? matches : matches.slice(-RECENT_COMMANDS);
  const hiddenEarlier = matches.length - visibleCommands.length;
  const workflowSteps = useMemo(() => observedWorkflowSteps(matches), [matches]);
  const statusOf = (command: ScrollNavigationCommand) => commandStatus(command, busy && command.id === lastId);

  /* Summaries are read from the end of a finished command's own output, once
     per command; a running command or dropped output has none. */
  const summaries = useRef(new Map<string, OutputSummary | null>());
  const summaryOf = (command: ScrollNavigationCommand): OutputSummary | null => {
    if (!navigation || !visible || command.endLine === null) return null;
    const key = `${leafId}:${command.id}`;
    if (!summaries.current.has(key)) {
      if (summaries.current.size >= 64) summaries.current.clear();
      const tail = navigation.commandOutputTail(command.id);
      summaries.current.set(key, tail ? summarizeCommandOutput(tail) : null);
    }
    return summaries.current.get(key) ?? null;
  };
  const latestFinished = [...commands].reverse().find((command) => command.endLine !== null) ?? null;
  const rovingId = visibleCommands.some((command) => command.id === selectedId) ? selectedId : visibleCommands.length ? visibleCommands[visibleCommands.length - 1]!.id : null;

  function retained(id: number) {
    const run = navigation?.commandOutput(id) ?? null;
    if (!run) toast({ title: "That output is no longer retained", message: "It has left terminal scrollback.", variant: "info" });
    return run;
  }
  function ask(command: ScrollNavigationCommand, investigate: boolean) {
    const run = retained(command.id);
    if (!run) return;
    investigateCommand({ command: run.label, output: run.output, exitCode: run.exitCode, at: run.at }, investigate ? undefined : null);
  }
  function jump(command: ScrollNavigationCommand, end = false) {
    setSelectedId(command.id);
    if (!navigation || !snapshot.enabled) return;
    if (end) navigation.jumpCommandEnd(command.id);
    else navigation.jumpCommand(command.id);
  }

  function listKey(event: KeyboardEvent<HTMLOListElement>) {
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>(".session-outline-command") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const target = event.key === "ArrowDown" ? buttons[Math.min(buttons.length - 1, index + 1)]
      : event.key === "ArrowUp" ? buttons[Math.max(0, index - 1)]
        : event.key === "Home" ? buttons[0] : event.key === "End" ? buttons[buttons.length - 1] : null;
    if (!target) return;
    event.preventDefault();
    target.focus({ preventScroll: false });
    const id = Number(target.dataset.commandId);
    if (Number.isFinite(id)) setSelectedId(id);
  }

  const scope = status?.scope ?? "unknown";
  const location = scope === "local" ? "Local" : scope === "remote" ? `Remote${status?.host ? ` · ${status.host}` : ""}` : "Location unverified";
  const locationTitle = scope === "local" ? "Observed local terminal"
    : scope === "remote" ? "Observed remote shell: its files and Git are on the other machine"
      : "The terminal has not reported enough to establish where it runs";
  const lifecycle = connection.state === "ready" ? null
    : connection.state === "starting" || connection.state === "slow-start" ? "Starting…"
      : connection.state === "exited" ? "Exited" : connection.state === "disconnected" ? "Disconnected" : connection.state === "unresponsive" ? "Not responding" : "Unavailable";

  return (
    <>
      <div className="session-outline-body" hidden={hidden}>
        <section className="session-outline-pane" aria-label="Pane">
          <HugeiconsIcon icon={ComputerTerminal02Icon} size={16} strokeWidth={1.65} className="session-outline-pane-icon" aria-hidden />
          <div className="session-outline-pane-text">
            <strong title={tabTitle}>{tabTitle}</strong>
            <span>
              {paneCount > 1 && <>Terminal {paneIndex} of {paneCount} · </>}
              <span title={locationTitle}>{location}</span>
              {status?.cwd && <> · <span title={status.cwd}>{folderName(status.cwd)}</span></>}
              {lifecycle && <> · <span className="session-outline-lifecycle">{lifecycle}</span></>}
            </span>
          </div>
        </section>

        <section className="session-outline-section" aria-labelledby={`session-outline-commands-${leafId}`}>
          <div className="session-outline-section-head">
            <h3 id={`session-outline-commands-${leafId}`}>Commands</h3>
            {commands.length > 0 && <span>{needle ? `${matches.length} of ${commands.length}` : commands.length}</span>}
          </div>
          {commands.length > 0 && <label className="session-outline-search" data-field="">
            <HugeiconsIcon icon={Search01Icon} size={14} strokeWidth={1.7} aria-hidden />
            <input type="search" value={query} placeholder="Find a command…" aria-label="Find a command in this pane"
              spellCheck={false} autoComplete="off" onChange={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => { if (event.key === "Escape" && query) { event.preventDefault(); setQuery(""); } }} />
          </label>}
          {!commands.length ? (
            <p className="session-outline-empty">{connection.state === "ready"
              ? "Commands appear here as they run. Glyph tracks them through the shell's prompt marks; restored output has none."
              : "Commands appear here once the shell is ready."}</p>
          ) : !visibleCommands.length ? (
            <p className="session-outline-empty">No retained command matches “{query.trim()}”.</p>
          ) : (
            <>
              {hiddenEarlier > 0 && <button type="button" className="session-outline-more" onClick={() => setShowAll(true)}>
                Show {hiddenEarlier} earlier {hiddenEarlier === 1 ? "command" : "commands"}
              </button>}
              <ol ref={listRef} className="session-outline-commands" onKeyDown={listKey}>
                {visibleCommands.map((command) => {
                  const state = statusOf(command);
                  const selected = command.id === selectedId;
                  const summary = selected || command.id === latestFinished?.id ? summaryOf(command) : null;
                  const meta = commandSummary(command);
                  return (
                    <li key={command.id} className="session-outline-command-item" data-selected={selected || undefined}>
                      <button type="button" className="session-outline-command" data-status={state} data-command-id={command.id}
                        tabIndex={command.id === rovingId ? 0 : -1}
                        aria-current={command.id === snapshot.currentCommandId ? "location" : undefined}
                        aria-expanded={selected}
                        aria-description={`${STATUS_WORDS[state]}${state === "failed" ? `, exit ${command.exitCode}` : ""}${meta ? `, ${meta}` : ""}. Enter jumps to the start of its output; Shift+Enter to its end.`}
                        title={`${command.label}\n${new Date(command.at).toLocaleString()}`}
                        onClick={() => jump(command)}
                        onKeyDown={(event) => { if (event.key === "Enter" && event.shiftKey) { event.preventDefault(); jump(command, true); } }}>
                        <StatusIcon status={state} />
                        <span className="session-outline-command-label">{command.label}</span>
                        {state === "failed" && <span className="session-outline-exit">exit {command.exitCode}</span>}
                        {state === "running" && <span className="session-outline-running">running</span>}
                        <time dateTime={new Date(command.at).toISOString()}>{clockTime(command.at)}</time>
                      </button>
                      {summary && <Insight summary={summary} ask={aiEnabled && !selected
                        ? { label: state === "failed" || summary.outcome === "failed" ? "Investigate" : "Ask Glyph", onClick: () => ask(command, state === "failed" || summary.outcome === "failed") }
                        : null} />}
                      {selected && <div className="session-outline-detail">
                        <p>{[STATUS_WORDS[state] + (state === "failed" ? ` · exit ${command.exitCode}` : ""), meta].filter(Boolean).join(" · ")}</p>
                        <div className="session-outline-actions">
                          <button type="button" disabled={!snapshot.enabled} title={snapshot.enabled ? "Show where this command's output starts" : "Output navigation is unavailable now: a full-screen program is running or all output fits on screen."}
                            onClick={() => jump(command)}>Output start</button>
                          {command.endLine !== null && <button type="button" disabled={!snapshot.enabled} title="Show where this command's output ends"
                            onClick={() => jump(command, true)}>Output end</button>}
                          {aiEnabled && command.endLine !== null && <button type="button" className="session-outline-ask"
                            title="Open Ask Glyph with this command and its retained output attached. Nothing is sent until you review it."
                            onClick={() => ask(command, state === "failed")}>
                            <GlyphMark size={12} className="session-outline-glyph" />{state === "failed" ? "Investigate" : "Ask Glyph"}
                          </button>}
                        </div>
                      </div>}
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </section>

        <ChangedFiles state={changes} onOpenSourceControl={onOpenSourceControl} />
      </div>

      {!hidden && workflowSteps.length > 0 && <footer className="session-outline-foot" data-keep-clear="">
        <button type="button" className="session-outline-workflow"
          title="Review these successful commands as a workflow draft. Nothing runs or saves until you choose."
          onClick={() => requestWorkflowStepsCapture(workflowSteps, "terminal-history")}>
          <HugeiconsIcon icon={WorkflowSquare01Icon} size={16} strokeWidth={1.7} aria-hidden />
          <span>Save as workflow…</span>
          <small>{workflowSteps.length} {workflowSteps.length === 1 ? "command" : "commands"}</small>
        </button>
      </footer>}
    </>
  );
}

function StatusIcon({ status }: { status: CommandStatus }) {
  if (status === "running") return <span className="session-outline-status session-outline-dot" aria-hidden />;
  const icon = status === "passed" ? Tick02Icon : status === "failed" ? Cancel01Icon : MinusSignIcon;
  return <HugeiconsIcon icon={icon} size={14} strokeWidth={1.9} className="session-outline-status" aria-hidden />;
}

/** CORE's insight: a tool's own counts, quoted lines on hover, and CORE's
 *  Ask action, which opens a draft with this command's output attached. */
function Insight({ summary, ask }: { summary: OutputSummary; ask: { label: string; onClick: () => void } | null }) {
  return (
    <div className="session-outline-insight" data-outcome={summary.outcome}
      title={`Read from ${summary.tool}'s summary in this command's output:\n${summary.evidence.join("\n")}`}>
      <strong>{summary.headline}</strong>
      {summary.detail && <span>{summary.detail}</span>}
      {ask && <button type="button" className="session-outline-ask"
        title="Open Ask Glyph with this command and its retained output attached. Nothing is sent until you review it."
        onClick={ask.onClick}><GlyphMark size={12} className="session-outline-glyph" />{ask.label}</button>}
    </div>
  );
}

function ChangedFiles({ state, onOpenSourceControl }: { state: ReturnType<typeof useOutlineChanges>; onOpenSourceControl: () => void }) {
  const files = state.state === "ready" ? state.changes.files : [];
  return (
    <section className="session-outline-section" aria-label="Changed files">
      <div className="session-outline-section-head">
        <h3>Changed files</h3>
        {state.state === "ready" && <span title={state.changes.repoRoot}>
          <HugeiconsIcon icon={GitBranchIcon} size={12} strokeWidth={1.75} className="session-outline-branch" aria-hidden />{state.changes.head} · {changesLabel(files.length)}
        </span>}
      </div>
      {state.state === "ready" ? (
        files.length ? <>
          <ul className="session-outline-files">
            {files.slice(0, CHANGED_FILES_SHOWN).map((file) => <ChangedFileRow key={file.path} file={file} />)}
          </ul>
          <button type="button" className="session-outline-more" onClick={onOpenSourceControl}>
            {files.length > CHANGED_FILES_SHOWN ? `${files.length - CHANGED_FILES_SHOWN} more in Source Control` : "Open Source Control"}
          </button>
        </> : <p className="session-outline-empty">Git reports no changes in this repository.</p>
      ) : (
        <p className="session-outline-empty">{
          state.state === "loading" ? "Reading Git status…"
            : state.state === "not-repository" ? "This folder is not in a Git repository."
              : state.state === "error" ? "Git status could not be read for this folder."
                : state.reason === "remote" ? "Not read on a remote shell: its files are on the other machine."
                  : state.reason === "no-folder" ? "This shell has not reported its folder."
                    : "Shown once the terminal confirms it runs on this computer."
        }</p>
      )}
    </section>
  );
}

function ChangedFileRow({ file }: { file: OutlineChangedFile }) {
  const name = file.path.split("/").pop() || file.path;
  const parent = parentFolder(file.path);
  const content = <>
    <ExplorerEntryIcon name={name} />
    <span className="session-outline-file-name">{name}</span>
    {parent && <span className="session-outline-file-folder">{parent}</span>}
    <span className="session-outline-file-code" data-code={file.code} aria-hidden>{file.code}</span>
  </>;
  // Opening goes through the editor's own workspace check (husk:open-ai-file in App).
  const openable = file.code !== "D" && insideWorkspace(file.absolute);
  return (
    <li>
      {openable ? <button type="button" className="session-outline-file" title={`${file.path} · ${file.label}`} aria-description={file.label}
        onClick={() => window.dispatchEvent(new CustomEvent("husk:open-ai-file", { detail: { path: file.absolute } }))}>{content}</button>
        : <span className="session-outline-file" title={`${file.path} · ${file.label}${file.code === "D" ? "" : " · outside the open workspace"}`}>{content}</span>}
    </li>
  );
}
