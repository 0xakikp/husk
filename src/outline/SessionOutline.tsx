import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, ComputerTerminal02Icon, GitBranchIcon, MinusSignIcon, Search01Icon, Tick02Icon, WorkflowSquare01Icon } from "@hugeicons/core-free-icons";
import { askAboutFocusedTerminal, isComposerOpen, subscribeComposerOpen, toggleComposer } from "../ai/bubbleStore";
import { GlyphMark } from "../brand/GlyphLogo";
import { ExplorerEntryIcon } from "../explorer/ExplorerEntryIcon";
import { changesLabel } from "../git/repositoryWording";
import { usePrefs } from "../settings/preferences";
import { countTerminalColumns } from "../terminal/chatWidth";
import { investigateCommand } from "../terminal/investigateCommand";
import { getSessionHandle, getSessionStatus, subscribeSessionStatus } from "../terminal/registry";
import type { ScrollNavigationCommand, ScrollNavigationSnapshot, TerminalScrollNavigation } from "../terminal/scrollNavigation";
import { getTerminalStatus, subscribeTerminalStatus } from "../terminal/statusBarState";
import { commandSummary, observedWorkflowSteps } from "../terminal/TerminalNavigation";
import { toast } from "../toast";
import { requestWorkflowStepsCapture } from "../workflows/captureRequest";
import { getWorkspaceRoot } from "../workspace/store";
import {
  OUTLINE_DEFAULT_WIDTH, OUTLINE_MIN_WIDTH, closeSessionOutline, outlineLayout,
  reportSessionOutlinePlacement, setSessionOutlineWidth, takeSessionOutlineRequest, useSessionOutline,
} from "./outlineStore";
import { summarizeCommandOutput, type OutputSummary } from "./outputSummary";
import { useOutlineChanges, type OutlineChangedFile } from "./useOutlineChanges";
import "./SessionOutline.css";

/* Session outline (CORE `.outline`, design/core/workspace.js): the focused
   pane's session at a glance, beside the terminal. A presentation over what
   already exists: the pane's retained command starts and ends
   (scrollNavigation), its observed location (statusBarState), Git's status
   for its folder, the existing jump, Ask Glyph and reviewed workflow capture
   paths. Everything works without AI; Ask Glyph only ever opens a draft with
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

export function SessionOutline({ leafId, tabTitle, paneIndex, paneCount, focusMode, viewActive, dock, onExitFocus, onOpenSourceControl }: {
  leafId: number;
  tabTitle: string;
  /** 1-based position among the tab's panes, as pane headers number them. */
  paneIndex: number;
  paneCount: number;
  focusMode: boolean;
  /** The terminal layer is the one showing. */
  viewActive: boolean;
  /** The side the Ask Glyph chat docks to. */
  dock: "left" | "right";
  onExitFocus?: () => void;
  onOpenSourceControl: () => void;
}) {
  const outline = useSessionOutline();
  const aiEnabled = usePrefs().aiEnabled;
  const composerOpen = useSyncExternalStore(subscribeComposerOpen, isComposerOpen);
  const [room, setRoom] = useState({ width: 0, columns: 1 });
  const asideRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  /* Room is measured on the frame the outline shares with the terminal row
     (its parent), which keeps its size whether or not the outline is showing,
     so showing it never makes it hide again. The parent is read through the
     outline's own element: a parent's ref is not attached yet when a child's
     layout effect runs in the same commit, as on a launch that restores it. */
  useLayoutEffect(() => {
    const element = asideRef.current?.parentElement;
    if (!element) return;
    const measure = () => {
      const row = element.querySelector(".precision-surface-row");
      const next = { width: element.clientWidth, columns: countTerminalColumns(row, asideRef.current) };
      setRoom((old) => old.width === next.width && old.columns === next.columns ? old : next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [paneCount]);

  const layoutFor = (focus: boolean) => outlineLayout({
    open: outline.open, viewActive, focusMode: focus, composerOpen, composerDock: dock,
    frameWidth: room.width, outlineWidth: outline.width, columns: room.columns,
  });
  const layout = layoutFor(focusMode);
  const placement = layout.placement;
  const shown = placement === "shown";

  useEffect(() => { reportSessionOutlinePlacement(placement); }, [placement]);
  useEffect(() => () => reportSessionOutlinePlacement("closed"), []);

  /* An explicit request to show the outline wins the right column back: it
     ends Focus Mode and closes a right-docked chat (its conversation, draft
     and attachments stay; reopening it shows them). Restoring an open outline
     on launch is not a request and changes nothing else. Whether there is
     room is known only once the frame is measured, which comes after the
     first commit when the request is what mounts the outline: until then the
     frame reads as 0 wide, so the answer waits for a measured width. */
  const roomAsked = useRef(false);
  useEffect(() => {
    if (!takeSessionOutlineRequest()) return;
    if (focusMode) onExitFocus?.();
    if (composerOpen && dock === "right") { toggleComposer(); return; }
    roomAsked.current = true;
  }, [outline.request]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!roomAsked.current || !(room.width > 0)) return;
    roomAsked.current = false;
    if (layoutFor(false).placement === "narrow") {
      toast({ title: "No room for the session outline", message: "The terminal needs its minimum width. Widen the window or hide the sidebar to show the outline beside it.", variant: "info" });
    }
  }, [outline.request, room.width, room.columns]); // eslint-disable-line react-hooks/exhaustive-deps

  const connection = useSyncExternalStore((listener) => subscribeSessionStatus(leafId, listener), () => getSessionStatus(leafId));
  const status = useSyncExternalStore((listener) => subscribeTerminalStatus(leafId, listener), () => getTerminalStatus(leafId));
  // Read after the session status so a session that starts is picked up.
  const navigation: TerminalScrollNavigation | null = getSessionHandle(leafId)?.getNavigation() ?? null;
  const snapshot = useSyncExternalStore(navigation?.subscribe ?? noSubscription, navigation?.getSnapshot ?? noSnapshot);
  const busy = Boolean(status?.command) || status?.startedAt != null;
  const changes = useOutlineChanges({
    leafId, scopeKey: status?.scopeKey ?? null, scope: status?.scope ?? null, cwd: status?.cwd ?? null,
    busy, completedAt: status?.lastRun?.at ?? null, active: shown,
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
  const visible = needle || showAll ? matches : matches.slice(-RECENT_COMMANDS);
  const hiddenEarlier = matches.length - visible.length;
  const workflowSteps = useMemo(() => observedWorkflowSteps(matches), [matches]);
  const statusOf = (command: ScrollNavigationCommand) => commandStatus(command, busy && command.id === lastId);

  /* Summaries are read from the end of a finished command's own output, once
     per command; a running command or dropped output has none. */
  const summaries = useRef(new Map<string, OutputSummary | null>());
  const summaryOf = (command: ScrollNavigationCommand): OutputSummary | null => {
    if (!navigation || !shown || command.endLine === null) return null;
    const key = `${leafId}:${command.id}`;
    if (!summaries.current.has(key)) {
      if (summaries.current.size >= 64) summaries.current.clear();
      const tail = navigation.commandOutputTail(command.id);
      summaries.current.set(key, tail ? summarizeCommandOutput(tail) : null);
    }
    return summaries.current.get(key) ?? null;
  };
  const latestFinished = [...commands].reverse().find((command) => command.endLine !== null) ?? null;
  const rovingId = visible.some((command) => command.id === selectedId) ? selectedId : visible.length ? visible[visible.length - 1]!.id : null;

  const focusTerminal = () => getSessionHandle(leafId)?.focus();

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

  function panelKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    if (event.target === searchRef.current && query) { setQuery(""); return; }
    focusTerminal();
  }

  /* Resizing: the seam on the inner edge, by pointer or keyboard, as the
     sidebar's seam. The width is saved when a drag ends, and never past what
     the frame can give while the terminal keeps its minimum, so a resize
     cannot push the outline aside. */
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
    // The seam is on the outline's left edge: moving left widens it.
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

  const scope = status?.scope ?? "unknown";
  const location = scope === "local" ? "Local" : scope === "remote" ? `Remote${status?.host ? ` · ${status.host}` : ""}` : "Location unverified";
  const locationTitle = scope === "local" ? "Observed local terminal"
    : scope === "remote" ? "Observed remote shell: its files and Git are on the other machine"
      : "The terminal has not reported enough to establish where it runs";
  const lifecycle = connection.state === "ready" ? null
    : connection.state === "starting" || connection.state === "slow-start" ? "Starting…"
      : connection.state === "exited" ? "Exited" : connection.state === "disconnected" ? "Disconnected" : connection.state === "unresponsive" ? "Not responding" : "Unavailable";

  return (
    <aside
      ref={asideRef}
      className="session-outline"
      aria-label="Session outline"
      hidden={!shown}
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
      />

      <header className="session-outline-head">
        <h2>Session outline</h2>
        {aiEnabled && <button type="button" className="session-outline-icon" aria-label={`Ask Glyph about ${tabTitle}`}
          title="Ask Glyph about this pane: opens a draft with its output attached for review. Nothing is sent until you do."
          onClick={() => { focusTerminal(); askAboutFocusedTerminal(); }}>
          <GlyphMark size={16} className="session-outline-glyph" />
        </button>}
        <button type="button" className="session-outline-icon" aria-label="Hide session outline" title="Hide session outline"
          onClick={() => { closeSessionOutline(); focusTerminal(); }}>
          <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </header>

      <div className="session-outline-body">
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
            <input ref={searchRef} type="search" value={query} placeholder="Find a command…" aria-label="Find a command in this pane"
              spellCheck={false} autoComplete="off" onChange={(event) => setQuery(event.currentTarget.value)} />
          </label>}
          {!commands.length ? (
            <p className="session-outline-empty">{connection.state === "ready"
              ? "Commands appear here as they run. Glyph tracks them through the shell's prompt marks; restored output has none."
              : "Commands appear here once the shell is ready."}</p>
          ) : !visible.length ? (
            <p className="session-outline-empty">No retained command matches “{query.trim()}”.</p>
          ) : (
            <>
              {hiddenEarlier > 0 && <button type="button" className="session-outline-more" onClick={() => setShowAll(true)}>
                Show {hiddenEarlier} earlier {hiddenEarlier === 1 ? "command" : "commands"}
              </button>}
              <ol ref={listRef} className="session-outline-commands" onKeyDown={listKey}>
                {visible.map((command) => {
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

      {workflowSteps.length > 0 && <footer className="session-outline-foot" data-keep-clear="">
        <button type="button" className="session-outline-workflow"
          title="Review these successful commands as a workflow draft. Nothing runs or saves until you choose."
          onClick={() => requestWorkflowStepsCapture(workflowSteps, "terminal-history")}>
          <HugeiconsIcon icon={WorkflowSquare01Icon} size={16} strokeWidth={1.7} aria-hidden />
          <span>Save as workflow…</span>
          <small>{workflowSteps.length} {workflowSteps.length === 1 ? "command" : "commands"}</small>
        </button>
      </footer>}
    </aside>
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
