import { ContextPanel } from "./ContextPanel";
import { closeContextInspector, useContextInspectorOpen } from "../workspace/contextInspector";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { TerminalStack } from "../TerminalStack";
import { FailureStrip } from "../terminal/FailureStrip";
import { PortDetectedStrip } from "../terminal/PortDetectedStrip";
import { GitActivityStrip } from "../terminal/GitActivityStrip";
import { SensitiveOutputStrip } from "../terminal/SensitiveOutputStrip";
import { EnvironmentWarningStrip } from "../terminal/EnvironmentWarningStrip";
import { WorkflowSuggestionStrip } from "../workflows/WorkflowSuggestionStrip";
import { SessionOutline } from "../outline/SessionOutline";
import { useSessionOutlineOpen } from "../outline/outlineStore";
import { leafIds } from "../terminal/paneUtils";
import { tabSessionId, type AiSession } from "../ai/sessionStore";
import { focusActiveTerminal } from "../ai/terminalContext";
import { SETTINGS_FOCUS_EVENT } from "../settings/settingsNavigation";
import { TerminalLogs } from "../terminal/TerminalLogs";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { toast } from "../toast";
import { lazyPanel } from "./lazy";
import { BRAND } from "@/brand/brand";
import { WorkspaceDock, WorkspaceToolTab } from "./WorkspaceDock";
import { PersistentEditor } from "./PersistentEditor";
import { NotesEditorControls, NotesOpenTabs } from "../notes/NotesEditorChrome";
import { getFileState } from "../editor/dirtyStore";
import type { NotesDockApi, NotesOpeningMode } from "../notes/useNotesDock";
import type { Prefs } from "../settings/preferences";
import type { EditorRevealTarget, OpenFile } from "../editor/EditorArea";
import type { TerminalTabsApi } from "../useTerminalTabs";
import type { OpenPanelKind } from "../git/types";
import type { K8sResourceSelection } from "../kubernetes/KubernetesView";
import type { DockerResourceSelection } from "../docker/DockerDetailPanel";
import type { ActiveKind } from "./types";
import type { Preview, PreviewSource } from "../browser/previewStore";

const EditorArea = lazy(() => import("../editor/EditorArea").then((m) => ({ default: m.EditorArea })));
const SettingsPage = lazy(() => import("../settings/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const DockerDetailPanel = lazy(() => import("../docker/DockerDetailPanel").then((m) => ({ default: m.DockerDetailPanel })));
const K8sResourceDetailPanel = lazy(() => import("../kubernetes/K8sResourceDetailPanel"));
const GitGraphPanel = lazy(() => import("../git/GitGraphPanel").then((m) => ({ default: m.GitGraphPanel })));
const IssuesPanel = lazy(() => import("../git/IssuesPanel").then((m) => ({ default: m.IssuesPanel })));
const PullRequestsPanel = lazy(() => import("../git/PullRequestsPanel").then((m) => ({ default: m.PullRequestsPanel })));
const SftpView = lazy(() => import("../remotes/SftpView").then((m) => ({ default: m.SftpView })));
const AiTabPanel = lazy(() => import("../ai/AiTabPanel").then((m) => ({ default: m.AiTabPanel })));
const PreviewWorkspace = lazy(() => import("../browser/PreviewWorkspace").then((m) => ({ default: m.PreviewWorkspace })));
const TerminalAiComposer = lazy(() => import("../terminal/TerminalAiComposer").then((m) => ({ default: m.TerminalAiComposer })));

export function WorkspacePanels({
  term,
  activeKind,
  selectedK8sResource,
  setSelectedK8sResource,
  selectedDockerResource,
  setSelectedDockerResource,
  prefs,
  openFiles,
  activeFile,
  notesDock,
  onOpenNote,
  contextSlot = null,
  openFilePaths = NO_PATHS,
  onOpenFile,
  settingsOpen,
  openPanel,
  closeSettings,
  closeGitGraph,
  closeIssues,
  closePullRequests,
  closeSftp,
  onOpenBrowser,
  previews = NO_PREVIEWS,
  activePreviewId = null,
  onOpenPreview,
  onClosePreview,
  onSidePreviewShowing,
  onOpenSourceControl,
  onDockChat,
  onOpenAi,
  onReturnFromAi,
  onCloseAi,
  chromeOccluded,
  focusMode = false,
  onExitFocus,
  onToggleFocus,
}: {
  term: TerminalTabsApi;
  activeKind: ActiveKind;
  selectedK8sResource: K8sResourceSelection | null;
  setSelectedK8sResource: (sel: K8sResourceSelection | null) => void;
  selectedDockerResource: DockerResourceSelection | null;
  setSelectedDockerResource: (sel: DockerResourceSelection | null) => void;
  prefs: Prefs;
  bgDataUrl: string | null;
  openFiles: OpenFile[];
  activeFile: string | null;
  notesDock: NotesDockApi;
  onOpenNote: (path: string, name: string, line?: number, mode?: NotesOpeningMode) => void;
  /** Where the contextual panel (the Session outline and the Working Set)
   *  stands: beside the well, outside it, so Home covering the well leaves it
   *  in view (App.tsx). */
  contextSlot?: HTMLElement | null;
  /** The Working Set's sources, as the Files sidebar had them: the local
   *  editor tabs' paths and a local file opener. */
  openFilePaths?: string[];
  onOpenFile?: (path: string, name: string) => void;
  settingsOpen: boolean;
  openPanel: OpenPanelKind;
  closeSettings: () => void;
  closeGitGraph: () => void;
  closeIssues: () => void;
  closePullRequests: () => void;
  closeSftp: () => void;
  onOpenBrowser: (url: string) => void;
  /** Open previews (src/browser/previewStore.ts) and the one whose tab is active. */
  previews?: readonly Preview[];
  activePreviewId?: string | null;
  onOpenPreview?: (source: PreviewSource, options?: { quick?: boolean }) => void;
  onClosePreview?: (id: string) => void;
  /** Whether a preview stands beside the workspace now (wide enough, not Focus Mode). */
  onSidePreviewShowing?: (showing: boolean) => void;
  onOpenSourceControl: () => void;
  onDockChat?: (route: string, kind: "term" | "file") => void;
  onOpenAi: () => void;
  onReturnFromAi: (session: AiSession) => void;
  onCloseAi: () => void;
  /** True when a React surface (palette, switcher, settings, detail panels)
      can cover the browser — the native webview must be parked. */
  chromeOccluded: boolean;
  /** True terminal Focus Mode: the dock is parked (kept mounted) and the
   *  suggestion strips are hidden. Asking for the dock ends Focus. */
  focusMode?: boolean;
  onExitFocus?: () => void;
  /** Enter or leave Focus Mode: Ask Glyph's Maximize and Restore. */
  onToggleFocus?: () => void;
}) {
  const aiLeft = prefs.aiPanelDock === "left";
  /* A request for the dock (Open logs, a note, details) while Focus hides it
     ends Focus, so what was asked for is shown rather than parked unseen. */
  const focusRef = useRef({ on: focusMode, exit: onExitFocus });
  focusRef.current = { on: focusMode, exit: onExitFocus };
  const endFocus = () => { if (focusRef.current.on) focusRef.current.exit?.(); };
  const [logsLeafId, setLogsLeafId] = useState<number | null>(null);
  const [dockTab, setDockTab] = useState<"notes" | "logs" | "details">("notes");
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [dockExpanded, setDockExpanded] = useState(false);
  // Search navigation can arrive before the lazy editor's first mount. Keep
  // the latest request in the always-mounted workspace, not only in Monaco.
  const [revealTarget, setRevealTarget] = useState<EditorRevealTarget | null>(notesDock.revealTarget);
  const revealSequence = useRef(0);
  // Inactive layers stay mounted but invisible. Focus restored into one (for
  // example by a closing dialog returning to a hidden terminal) would send
  // keystrokes somewhere the user cannot see, so move it to the active layer.
  const activeKindRef = useRef(activeKind);
  activeKindRef.current = activeKind;
  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('[data-workspace-layer][aria-hidden="true"]')) return;
      const kind = activeKindRef.current;
      if (kind === "term") { focusActiveTerminal(); return; }
      if (target instanceof HTMLElement) target.blur();
      if (kind === "settings") window.dispatchEvent(new Event(SETTINGS_FOCUS_EVENT));
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);
  useEffect(() => {
    const onReveal = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: unknown; line?: unknown }>).detail;
      if (typeof detail?.path !== "string" || !detail.path || typeof detail.line !== "number"
        || !Number.isSafeInteger(detail.line) || detail.line < 1) return;
      setRevealTarget({ path: detail.path, line: detail.line, requestId: `search:${++revealSequence.current}` });
    };
    window.addEventListener("husk:reveal-line", onReveal);
    return () => window.removeEventListener("husk:reveal-line", onReveal);
  }, []);
  useEffect(() => { setRevealTarget(notesDock.revealTarget); }, [notesDock.revealTarget]);
  const terminalColumnRef = useRef<HTMLDivElement>(null);
  const fileColumnRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const terminalDockRef = useRef<HTMLDivElement>(null);
  const fileDockRef = useRef<HTMLDivElement>(null);
  const otherDockRef = useRef<HTMLDivElement>(null);
  const parkingRef = useRef<HTMLDivElement>(null);
  const previewTabRef = useRef<HTMLDivElement>(null);
  const previewSideRef = useRef<HTMLDivElement>(null);
  const noteEditorRef = useRef<HTMLDivElement>(null);
  const fullEditorRef = useRef<HTMLDivElement>(null);
  const activeRoot = term.tabs.find((tab) => tab.id === term.activeId)?.root;
  const fileRoot = useMemo(() => ({ kind: "leaf" as const, id: -1 }), []);
  const editorFiles = useMemo(() => {
    const files = [...openFiles];
    for (const file of notesDock.files) if (!files.some((item) => item.path === file.path)) files.push(file);
    return files;
  }, [openFiles, notesDock.files]);
  // Let empty-files cleanup run on last close so no global Monaco model is orphaned.
  const editorStarted = useRef(false);
  if (editorFiles.length > 0) editorStarted.current = true;
  const contextOpen = useContextInspectorOpen();
  const hasResource = !!(selectedK8sResource || selectedDockerResource);
  /* The details slot adapts: a selected resource first, otherwise the
     Context page for the focused pane, conversation and project. */
  const hasDetails = hasResource || contextOpen;
  const hasDock = (!!notesDock.activePath && notesDock.panelRequestId > 0) || logsLeafId !== null || hasDetails;
  // A closed tool falls back to another retained tool without clearing notes.
  const activeDockTab = dockTab === "notes" && notesDock.activePath ? "notes"
    : dockTab === "logs" && logsLeafId !== null ? "logs"
      : dockTab === "details" && hasDetails ? "details"
        : notesDock.activePath ? "notes" : logsLeafId !== null ? "logs" : "details";
  const showingContext = activeDockTab === "details" && !hasResource && contextOpen;
  const showDock = hasDock && !focusMode && (activeKind === "term" || activeDockTab !== "notes");
  const dockContainerRef = activeKind === "term" ? terminalColumnRef : activeKind === "file" && openFiles.length ? fileColumnRef : workspaceRef;
  const dockTargetRef = !showDock ? parkingRef : activeKind === "term" ? terminalDockRef : activeKind === "file" && openFiles.length ? fileDockRef : otherDockRef;
  const editorVisible = activeKind === "file" || (!focusMode && hasDock && activeKind === "term" && activeDockTab === "notes" && dockExpanded && !dockCollapsed);
  const editorPath = activeKind === "file" ? activeFile : notesDock.activePath;
  const fullTabNote = activeKind === "file" ? notesDock.files.find((file) => file.path === activeFile) : undefined;

  /* One shared dock: switching tools never stacks panels or discards drafts. */
  useEffect(() => {
    if (selectedK8sResource || selectedDockerResource || contextOpen) {
      setDockTab("details");
      setDockCollapsed(false);
      endFocus();
    }
  }, [selectedK8sResource, selectedDockerResource, contextOpen]);

  const openLogs = useCallback((leafId: number) => {
    setLogsLeafId(leafId);
    setDockTab("logs");
    setDockCollapsed(false);
    endFocus();
  }, []);

  useEffect(() => {
    if (notesDock.panelRequestId === 0) return;
    setDockTab("notes");
    setDockCollapsed(false);
    endFocus();
  }, [notesDock.panelRequestId]);

  useEffect(() => {
    // A full-tab note should not also spring open below the terminal on return.
    // The explicit "Move note below terminal" action issues a new panel request.
    if (fullTabNote && activeDockTab === "notes") setDockCollapsed(true);
  }, [fullTabNote?.path, activeDockTab]);

  const selectDockTab = (tab: typeof dockTab) => {
    if (tab === "notes" && notesDock.activePath) {
      const file = notesDock.files.find((item) => item.path === notesDock.activePath)!;
      onOpenNote(file.path, file.name, undefined, "panel");
    }
    setDockTab(tab);
    setDockCollapsed(false);
  };

  const closeDockNote = (path: string) => {
    if (getFileState(path) !== "clean") {
      toast({ title: "This note has unsaved changes", message: "Save it with Cmd+S / Ctrl+S before closing. Collapsing the panel keeps your draft.", variant: "info" });
      return;
    }
    notesDock.deletePath(path); // Removes the panel tab only; never deletes a file.
  };

  const activeTermTab = term.tabs.find((tab) => tab.id === term.activeId);
  const activeLeafId = activeTermTab?.focused ?? null;
  /* The contextual panel (src/outline): the Session outline and the Working
     Set, beside the well rather than in it, so the row the Ask Glyph chat
     measures for its width never includes it, and Home or another tab in
     front leaves it where it is. Mounted only while it is wanted. */
  const outlineOpen = useSessionOutlineOpen();
  const outlinePanes = activeTermTab ? leafIds(activeTermTab.root) : [];
  const contextPanel = outlineOpen && contextSlot ? createPortal(
    <SessionOutline
      leafId={activeLeafId}
      tabTitle={activeTermTab?.title || "Terminal"}
      paneIndex={activeLeafId === null ? 1 : Math.max(1, outlinePanes.indexOf(activeLeafId) + 1)}
      paneCount={outlinePanes.length}
      focusMode={focusMode}
      viewActive={activeKind === "term"}
      chatHere={activeKind === "term" || (activeKind === "file" && openFiles.length > 0)}
      dock={aiLeft ? "left" : "right"}
      onExitFocus={endFocus}
      onOpenSourceControl={onOpenSourceControl}
      openFiles={openFilePaths}
      activeFile={activeFile}
      onOpenFile={onOpenFile}
      onOpenNote={onOpenNote}
    />,
    contextSlot,
  ) : null;

  /* Single inspector slot. The two selections used to render as two independent
     overlays at the same z-index, so both could stack on top of each other; one
     slot removes that by construction.
     Content only — each panel brings its own header, title and close. */
  const inspected = selectedK8sResource
    ? lazyPanel(
        <K8sResourceDetailPanel
          selection={selectedK8sResource}
          onNavigate={setSelectedK8sResource}
          onClose={() => setSelectedK8sResource(null)}
        />,
        "Kubernetes",
      )
    : selectedDockerResource
      ? lazyPanel(
          <DockerDetailPanel
            selection={selectedDockerResource}
            onClose={() => setSelectedDockerResource(null)}
            /* Preserved verbatim from the layer this replaces — the panel
               reports its own actions and expects the toast from here. */
            onAction={async (fn, label) => {
              await fn();
              toast({ title: label, variant: "success" });
            }}
          />,
          "Docker",
        )
      : contextOpen
        ? <ContextPanel />
        : null;

  return (
    <div
      ref={workspaceRef}
      data-dock-visible={showDock || undefined}
      data-dock-column={showDock && dockContainerRef === workspaceRef || undefined}
      className="precision-panels flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      {/* The layers, and a preview beside them (PreviewWorkspace). */}
      <div className="workspace-primary-view flex min-h-0 min-w-0 flex-1">
      <div className="relative flex min-h-0 min-w-0 flex-1">
        {/* Terminal layer */}
        <div
          className={cn(
            "absolute inset-0 flex flex-col",
            /* Only the active tab decides this now. It used to also hide when a
               k8s or docker resource was selected, because detail rendered as a
               full-workspace overlay — so opening a pod hid the shell you wanted
               to run commands in. Detail lives in the inspector below instead. */
            activeKind !== "term" && "invisible pointer-events-none",
          )}
          data-workspace-layer aria-hidden={activeKind !== "term"}
        >
          <div className="precision-surface-row relative flex min-h-0 min-w-0 flex-1 flex-row">
            <div ref={terminalColumnRef} data-dock-column={showDock && dockContainerRef === terminalColumnRef || undefined} className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="workspace-primary-view relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <ErrorBoundary
                fallback={
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
                    <div className="text-[13px] font-medium text-destructive">Terminal crashed</div>
                    <div className="text-[11px] text-muted-foreground">
                      Switch to another tab or restart the app to recover.
                    </div>
                  </div>
                }
              >
                <TerminalStack term={term} viewActive={activeKind === "term"} onOpenLogs={openLogs} />
              </ErrorBoundary>
            </div>
            <div ref={terminalDockRef} style={{ display: "contents" }} />
            </div>
            {/* One composer for both sides: switching the dock moves it with CSS
                `order` (Precision.css) instead of mounting another instance, so
                drafts, attachments, pending approvals and running tasks stay. */}
            <Suspense fallback={null}>
              <TerminalAiComposer
                sessionId={tabSessionId(term.activeId)}
                onOpenInAiTab={onOpenAi}
                registerSend={true}
                onDockChat={onDockChat}
                dock={aiLeft ? "left" : "right"}
              />
            </Suspense>
          </div>
          <FailureStrip
            leafId={activeLeafId}
          />
          <EnvironmentWarningStrip leafId={activeLeafId} />
          <SensitiveOutputStrip leafId={activeLeafId} />
          {/* Suggestions step aside in Focus Mode (FocusMode.css); the failure,
              environment and sensitive-output strips above always stay. */}
          <div className="precision-focus-optional">
            <PortDetectedStrip leafId={activeLeafId} onOpenBrowser={onOpenBrowser} />
            <GitActivityStrip leafId={activeLeafId} onOpenSourceControl={onOpenSourceControl} />
            {prefs.workflowSuggestionsEnabled ? <WorkflowSuggestionStrip leafId={activeLeafId} /> : null}
          </div>
        </div>

        {/* Editor + AI pane row — AI panel overlays editor so nothing resizes when the panel toggles. */}
        <div
          className={cn(
            "relative min-h-0 min-w-0 flex-1",
            activeKind !== "file" && "invisible pointer-events-none",
          )}
          data-workspace-layer aria-hidden={activeKind !== "file"}
        >
          {openFiles.length > 0 ? (
            /* Row, matching the terminal view. The composer defaults to
               dock="bottom", so leaving it in a flex-col put the AI panel under
               the editor here while the terminal had it on the right — the same
               panel in two places depending on which tab you were on. */
            <div className="precision-surface-row relative flex h-full w-full flex-row">
              <div ref={fileColumnRef} data-dock-column={showDock && dockContainerRef === fileColumnRef || undefined} className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div className="workspace-primary-view flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
                  {fullTabNote && <div className="notes-full-tab-header"><NotesEditorControls notes={notesDock} path={fullTabNote.path} fullTab onMove={() => onOpenNote(fullTabNote.path, fullTabNote.name, undefined, "panel")} /></div>}
                  <div ref={fullEditorRef} className="min-h-0 flex-1 overflow-hidden" />
                </div>
                <div ref={fileDockRef} style={{ display: "contents" }} />
              </div>
              <Suspense fallback={null}>
                <TerminalAiComposer
                  sessionId={tabSessionId(term.activeId)}
                  onOpenInAiTab={onOpenAi}
                  onDockChat={onDockChat}
                  dock={aiLeft ? "left" : "right"}
                />
              </Suspense>
            </div>
          ) : (
            <div className="h-full w-full flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <HugeiconsIcon icon={PencilEdit02Icon} size={32} strokeWidth={1.5} className="opacity-40" />
              <p className="text-sm font-medium">No files open</p>
              <p className="text-xs opacity-60">Open a file from the sidebar or press Ctrl+O</p>
            </div>
          )}
        </div>

        {/* AI layer */}
        {activeKind === "ai" && (
          <div
            className="absolute inset-0 z-10"
            data-workspace-layer aria-hidden={activeKind !== "ai"}
          >
            <ErrorBoundary>
              {lazyPanel(
                <AiTabPanel onReturnToTerminal={onReturnFromAi} onClose={onCloseAi} maximized={focusMode} onToggleMaximize={onToggleFocus} />,
                BRAND.ask,
              )}
            </ErrorBoundary>
          </div>
        )}

        {/* Settings layer */}
        {settingsOpen ? (
          <div
            className={cn(
              "precision-settings-layer absolute inset-0 bg-background",
              activeKind !== "settings" && "invisible pointer-events-none",
            )}
            data-active={activeKind === "settings"}
            data-workspace-layer aria-hidden={activeKind !== "settings"}
          >
            {lazyPanel(<SettingsPage onClose={closeSettings} active={activeKind === "settings"} />, "Settings")}
          </div>
        ) : null}

        {/* Commit history layer */}
        {openPanel === "git-graph" && (
          <div
            className={cn(
              "absolute inset-0",
              activeKind !== "git-graph" && "invisible pointer-events-none",
            )}
            data-workspace-layer aria-hidden={activeKind !== "git-graph"}
          >
            <ErrorBoundary>
              {lazyPanel(<GitGraphPanel onClose={closeGitGraph} />, "Commit history")}
            </ErrorBoundary>
          </div>
        )}

        {/* Issues layer */}
        {openPanel === "issues" && (
          <div
            className={cn(
              "absolute inset-0",
              activeKind !== "issues" && "invisible pointer-events-none",
            )}
            aria-hidden={activeKind !== "issues"}
          >
            <ErrorBoundary>
              {lazyPanel(<IssuesPanel onClose={closeIssues} />, "Issues")}
            </ErrorBoundary>
          </div>
        )}

        {/* Pull requests layer (PHASE10B §13) */}
        {openPanel === "pull-requests" && (
          <div
            className={cn(
              "absolute inset-0",
              activeKind !== "pull-requests" && "invisible pointer-events-none",
            )}
            data-workspace-layer aria-hidden={activeKind !== "pull-requests"}
          >
            <ErrorBoundary>
              {lazyPanel(<PullRequestsPanel onClose={closePullRequests} active={activeKind === "pull-requests"} />, "Pull requests")}
            </ErrorBoundary>
          </div>
        )}

        {/* Preview layer: the active preview tab's surface moves in here
            (PreviewWorkspace). Its native page is shown only while this
            layer is active and nothing covers it. */}
        {previews.length > 0 && (
          <div
            ref={previewTabRef}
            className={cn(
              "absolute inset-0 flex",
              (activeKind !== "web" || !activePreviewId) && "invisible pointer-events-none",
            )}
            data-workspace-layer aria-hidden={activeKind !== "web" || !activePreviewId}
          />
        )}

        {/* SFTP layers — one per tab, only active one visible */}
        {term.tabs.map((tab) =>
          tab.sftpHost ? (
            <div
              key={tab.id}
              className={cn(
                "absolute inset-0",
                (term.activeId !== tab.id || activeKind !== "sftp") && "invisible pointer-events-none",
              )}
              aria-hidden={term.activeId !== tab.id || activeKind !== "sftp"}
            >
              <ErrorBoundary>
                {lazyPanel(<SftpView key={tab.sftpHost!} host={tab.sftpHost!} active={term.activeId === tab.id && activeKind === "sftp" && !!tab.sftpOpen} onClose={closeSftp} />, "SFTP")}
              </ErrorBoundary>
            </div>
          ) : null
        )}
      </div>

      <div ref={previewSideRef} style={{ display: "contents" }} />
      </div>

      <div ref={otherDockRef} style={{ display: "contents" }} />
      <div ref={parkingRef} hidden inert />
      {previews.length > 0 && <Suspense fallback={null}>
        <PreviewWorkspace
          previews={previews}
          activeId={activeKind === "web" ? activePreviewId : null}
          tabSlotRef={previewTabRef}
          sideSlotRef={previewSideRef}
          parkingRef={parkingRef}
          occluded={chromeOccluded}
          focusMode={focusMode}
          uiZoom={prefs.zoomLevel}
          onOpenPreview={(source, options) => onOpenPreview?.(source, options)}
          onClosePreview={(id) => onClosePreview?.(id)}
          onSideShowing={onSidePreviewShowing}
        />
      </Suspense>}
      {hasDock && <PersistentEditor targetRef={dockTargetRef} layout="contents">
        <WorkspaceDock contextSummary={showingContext} containerRef={dockContainerRef} terminalRoot={activeKind === "term" ? activeRoot ?? fileRoot : fileRoot} collapsed={dockCollapsed} onCollapsedChange={setDockCollapsed} onExpandedChange={setDockExpanded} onUserCollapse={() => { if (activeKind === "term") focusActiveTerminal(); }} header={({ cramped, expanded }) => <>
          <div className="workspace-tool-tabs" data-with-note={activeDockTab === "notes"} role="group" aria-label="Workspace tools">
            {notesDock.activePath && <WorkspaceToolTab label="Notes" selected={activeDockTab === "notes"} onClick={() => selectDockTab("notes")} />}
            {logsLeafId !== null && <WorkspaceToolTab label="Logs" selected={activeDockTab === "logs"} onClick={() => selectDockTab("logs")} />}
            {hasDetails && <WorkspaceToolTab
              label={selectedK8sResource ? "Kubernetes" : selectedDockerResource ? "Docker" : "Context"}
              selected={activeDockTab === "details"}
              onClick={() => selectDockTab("details")}
            />}
          </div>
          {expanded && showingContext && <>
            <span className="workspace-dock__context">Inspection stays on this device</span>
            <button
              type="button" className="workspace-dock__close panel-header-action" aria-label="Close context" title="Close context"
              onClick={() => { closeContextInspector(); if (activeKind === "term") focusActiveTerminal(); }}
            >
              <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </>}
          {activeDockTab === "notes" && notesDock.activePath && <NotesEditorControls notes={notesDock} path={notesDock.activePath} cramped={cramped} onClose={() => closeDockNote(notesDock.activePath!)} onMove={() => {
            const file = notesDock.files.find((item) => item.path === notesDock.activePath)!;
            onOpenNote(file.path, file.name, undefined, "tab");
          }} />}
        </>}>
          <div className="workspace-dock-page" hidden={activeDockTab !== "notes"} inert={activeDockTab !== "notes"}>
            <NotesOpenTabs notes={notesDock} onSelect={(path, name) => onOpenNote(path, name, undefined, "panel")} onClose={closeDockNote} />
            <div ref={noteEditorRef} className="min-h-0 flex-1 overflow-hidden" />
          </div>
          <div className="workspace-dock-page" hidden={activeDockTab !== "logs"} inert={activeDockTab !== "logs"}>
            {logsLeafId !== null && <ErrorBoundary><TerminalLogs leafId={logsLeafId} onClose={() => { setLogsLeafId(null); focusActiveTerminal(); }} /></ErrorBoundary>}
          </div>
          <div className="workspace-dock-page" hidden={activeDockTab !== "details"} inert={activeDockTab !== "details"}><ErrorBoundary>{inspected}</ErrorBoundary></div>
        </WorkspaceDock>
      </PersistentEditor>}
      {editorStarted.current && <PersistentEditor targetRef={activeKind === "file" && openFiles.length ? fullEditorRef : hasDock ? noteEditorRef : parkingRef}>
        {lazyPanel(<EditorArea files={editorFiles} activePath={editorPath} visible={editorVisible} revealTarget={revealTarget} placementKey={activeKind === "file" ? "full-tab" : "panel"} />, "Editor")}
      </PersistentEditor>}
      {contextPanel}
    </div>
  );
}

const NO_PREVIEWS: readonly Preview[] = [];
const NO_PATHS: string[] = [];
