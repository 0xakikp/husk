import { WorkspaceIdentity } from "./WorkspaceIdentity";
import { lazy, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FileExplorer } from "../explorer/FileExplorer";
import { SidebarRail, type SidebarViewId } from "../sidebar/SidebarRail";
import { RAIL_EDGE, RAIL_GAP } from "../sidebar/railGeometry";
import { railLabelsRoom, reportRailLabelsRoom, toggleRailLabels, useRailLabels, type RailLabelsRoom } from "../sidebar/railLabels";
import { stageLocalToolCommandWithNotice } from "../tools-hub/stageLocalToolCommand";
import { shq } from "../lib/shellQuote";
import { lazyPanel } from "./lazy";
import { SHEET_HOST_ID, SidebarSheetContext } from "../components/sheetHost";
import type { Prefs } from "../settings/preferences";
import type { K8sResourceSelection } from "../kubernetes/KubernetesView";
import type { K8sBrowseRequest } from "../kubernetes/useK8sNavigation";
import type { DockerResourceSelection } from "../docker/DockerDetailPanel";
import type { PullRequestRequest } from "../git/pullRequestRequests";
import "./SidebarHost.css";

const SourceControlPanel = lazy(() => import("../git/SourceControlPanel").then((m) => ({ default: m.SourceControlPanel })));
const RemotesView = lazy(() => import("../remotes/RemotesView").then((m) => ({ default: m.RemotesView })));
const RunbooksDialog = lazy(() => import("../workflows/RunbooksDialog").then((m) => ({ default: m.RunbooksDialog })));
const ToolsHubView = lazy(() => import("../tools-hub/ToolsHubView").then((m) => ({ default: m.ToolsHubView })));
const KubernetesView = lazy(() => import("../kubernetes/KubernetesView").then((m) => ({ default: m.KubernetesView })));
const DockerView = lazy(() => import("../docker/DockerView").then((m) => ({ default: m.DockerView })));
const TailscaleView = lazy(() => import("../tailscale/TailscaleView").then((m) => ({ default: m.TailscaleView })));
const NotesView = lazy(() => import("../notes/NotesView").then((m) => ({ default: m.NotesView })));
const TimelineView = lazy(() => import("../timeline/TimelineView").then((m) => ({ default: m.TimelineView })));

/** Every view the rail can select, in a stable order. */
const VIEW_IDS: SidebarViewId[] = [
  "explorer",
  "source-control",
  "remotes",
  "workflows",
  "tools-hub",
  "kubernetes",
  "docker",
  "tailscale",
  "vault",
  "timeline",
];

export function SidebarHost({
  onOpenSettings,
  settingsActive = false,
  onOpenHome,
  homeActive = false,
  homeContext = null,
  onSelectViewFromHome,
  onOpenCommandCenter,
  explorerOpen,
  explorerWidth,
  sidebarView,
  compact = false,
  onCloseSidebar,
  activeFile,
  remoteHost,
  openFile,
  openLocalFile,
  openNote,
  openGitGraph,
  openIssues,
  openPullRequests,
  openSftp,
  openTotp,
  openBrowser,
  setSelectedK8sResource,
  selectedK8sResource = null,
  lastK8sResource = null,
  k8sBrowseRequest = null,
  onK8sBrowseSelectionChange,
  setSelectedDockerResource,
  persistSidebarView,
  cycleSidebarView,
  setExplorerWidth,
  persistSidebarWidth,
  sidebarMinWidth,
  sidebarMaxWidth,
}: {
  explorerOpen: boolean;
  explorerWidth: number;
  sidebarView: SidebarViewId;
  compact?: boolean;
  onCloseSidebar?: () => void;
  prefs: Prefs;
  bgDataUrl: string | null;
  activeFile: string | null;
  remoteHost: string | null;
  openFile: (path: string, name: string) => void;
  openLocalFile?: (path: string, name: string) => void;
  openNote?: (path: string, name: string, line?: number) => void;
  openGitGraph: () => void;
  openIssues: () => void;
  /** With the request Source Control makes: a filter, or this branch's pull request. */
  openPullRequests: (request?: PullRequestRequest) => void;
  openSftp: (host: string) => void;
  openTotp: () => void;
  openBrowser: (url: string) => void;
  setSelectedK8sResource: (sel: K8sResourceSelection | null) => void;
  selectedK8sResource?: K8sResourceSelection | null;
  lastK8sResource?: K8sResourceSelection | null;
  k8sBrowseRequest?: K8sBrowseRequest | null;
  onK8sBrowseSelectionChange?: () => void;
  setSelectedDockerResource: (sel: DockerResourceSelection | null) => void;
  persistSidebarView: (view: SidebarViewId) => void;
  cycleSidebarView: (view: SidebarViewId) => void;
  setExplorerWidth: (width: number) => void;
  persistSidebarWidth: (width: number) => void;
  sidebarMinWidth: number;
  sidebarMaxWidth: number;
  typeInActiveTerminal: (text: string) => boolean;
  onOpenSettings?: () => void;
  settingsActive?: boolean;
  onOpenHome?: () => void;
  homeActive?: boolean;
  /** What the panel shows while Home is in front: its workspaces, connections
      and workflows. The workspace's own views stay mounted underneath. */
  homeContext?: ReactNode;
  /** A rail view chosen on Home: back to the workspace with that view. */
  onSelectViewFromHome?: (view: SidebarViewId) => void;
  /** The rail's More menu offers the Command Center. */
  onOpenCommandCenter?: () => void;
}) {
  const regionRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const compactWasOpen = useRef(false);
  const overlayWasOpen = useRef(compact && explorerOpen);
  const [leaving, setLeaving] = useState(false);
  /* The labels' room is held here too, so the first measurement draws them
     before the first paint; the store (railLabels.ts) gets the same answer
     for the toggle and the Command Center. */
  const labelsWanted = useRailLabels().wanted;
  const [labelsRoom, setLabelsRoom] = useState<RailLabelsRoom>("narrow");
  const labelsShown = labelsWanted && labelsRoom === "fits";
  const labelsShownRef = useRef(labelsShown);
  labelsShownRef.current = labelsShown;
  const dragCleanup = useRef<(() => void) | null>(null);
  const [compactRoom, setCompactRoom] = useState<{ width: number; gap: number } | null>(null);
  const focusRail = useCallback(() => {
    const region = regionRef.current;
    (region?.querySelector<HTMLButtonElement>('.sidebar-rail-button[aria-pressed="true"], .sidebar-rail-button.is-active')
      ?? region?.querySelector<HTMLButtonElement>("[data-rail-button]"))?.focus();
  }, []);

  useLayoutEffect(() => {
    const wasOpen = compactWasOpen.current;
    const isOpen = compact && explorerOpen;
    compactWasOpen.current = isOpen;
    const active = document.activeElement as HTMLElement | null;
    // Navigation is not modal: keep the rail reachable and let an existing
    // dialog/menu keep its own focus. Otherwise do not leave typing in a
    // terminal that has just been covered by a compact panel.
    if (isOpen && !active?.closest('[role="dialog"], [role="menu"], [role="listbox"]')) {
      closeButtonRef.current?.focus();
    } else if (!isOpen && wasOpen && (active === document.body || active?.closest(".precision-sidebar-panel"))) {
      focusRail();
    }
  }, [compact, explorerOpen, focusRail]);
  // A narrow window overlays the panel instead of squeezing the terminal. Use
  // the containing workspace, not screen pixels, so webview zoom is respected.
  // The sheet starts the shell gap (Precision.css) after the rail card and
  // keeps the window-edge gap; its backdrop covers everything past the card.
  useLayoutEffect(() => {
    if (!compact) return;
    const workspace = regionRef.current?.parentElement;
    if (!workspace) return;
    const measure = () => {
      const width = workspace.clientWidth;
      const gap = parseFloat(getComputedStyle(workspace).getPropertyValue("--shell-gap")) || 0;
      if (width > 0) setCompactRoom((old) => old?.width === width && old.gap === gap ? old : { width, gap });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(workspace);
    return () => observer.disconnect();
  }, [compact]);

  /* Navigation labels widen the rail card only while the terminal keeps its
     minimum beside it (railLabels.ts), measured on the well as it resizes;
     the compact overlay never expands. A resize is answered in the next
     frame: the answer resizes the well it observes. */
  useLayoutEffect(() => {
    const report = (room: RailLabelsRoom) => { setLabelsRoom(room); reportRailLabelsRoom(room); };
    if (compact) { report("compact"); return; }
    const well = regionRef.current?.parentElement?.querySelector<HTMLElement>(".precision-content") ?? null;
    const measure = () => report(railLabelsRoom(well, labelsShownRef.current));
    measure();
    if (!well || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(well);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [compact]);

  /* The compact sheet lies over the well, so it leaves the way it came:
     shown but inert, with its backdrop, until its exit animation ends
     (SidebarHost.css). Nothing in the layout moves. The docked panel hides at
     once: the terminal takes the space back in one refit. Without an
     animation to wait for, the sheet hides at once too; reduced motion and
     motion off collapse the timing, so the end still comes. */
  useLayoutEffect(() => {
    const open = compact && explorerOpen;
    const wasOpen = overlayWasOpen.current;
    overlayWasOpen.current = open;
    if (open || !compact) { setLeaving(false); return; }
    const panel = panelRef.current;
    if (!wasOpen || !panel) return;
    const name = getComputedStyle(panel).animationName;
    if (name && name !== "none") setLeaving(true);
  }, [compact, explorerOpen]);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!leaving || !panel) return;
    const done = (event: AnimationEvent) => {
      if (event.target === panel && event.animationName === "glyph-sidebar-sheet-out") setLeaving(false);
    };
    panel.addEventListener("animationend", done);
    panel.addEventListener("animationcancel", done);
    return () => {
      panel.removeEventListener("animationend", done);
      panel.removeEventListener("animationcancel", done);
    };
  }, [leaving]);

  useEffect(() => () => {
    dragCleanup.current?.();
    dragCleanup.current = null;
  }, [explorerOpen, compact]);

  const closeSidebar = () => {
    // Keep focus in visible navigation when a panel is hidden. In particular,
    // an Escape used to dismiss compact navigation must never reach the shell.
    focusRail();
    if (onCloseSidebar) onCloseSidebar();
    else cycleSidebarView(sidebarView);
  };
  /* Retain only views that have actually been opened. In particular, restoring
     a closed sidebar must not start tools in its remembered view. Home covers
     the views rather than replacing them: each keeps its state, layout and
     scroll, and a view nobody has opened yet is not started underneath it. */
  const homeLayer = homeActive && homeContext !== null;
  const [visited, setVisited] = useState<Set<SidebarViewId>>(() => new Set(explorerOpen && !homeLayer ? [sidebarView] : []));
  useEffect(() => {
    if (!explorerOpen || homeLayer) return;
    setVisited((prev) => (prev.has(sidebarView) ? prev : new Set(prev).add(sidebarView)));
  }, [explorerOpen, homeLayer, sidebarView]);
  /* Tools pause their own work while Home covers them. Files stays live, so
     its Git badges are current, not reloading, on the way back. */
  const shown = explorerOpen && !homeLayer;
  const overlay = compact && (explorerOpen || leaving);

  return (
    <div ref={regionRef} className={`precision-sidebar-region${compact ? " is-compact" : explorerOpen ? " is-docked" : ""}${overlay ? " is-overlay-open" : ""}`}
      onKeyDown={(event) => {
        if (!compact || !explorerOpen || event.key !== "Escape" || event.defaultPrevented) return;
        // A portalled sheet/menu owns its Escape before the containing panel.
        if ((event.target as HTMLElement).closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
        event.preventDefault();
        event.stopPropagation();
        closeSidebar();
      }}>
      <SidebarRail view={sidebarView} panelOpen={explorerOpen && !homeLayer}
        onSelectView={homeLayer && onSelectViewFromHome ? onSelectViewFromHome : cycleSidebarView}
        onOpenSettings={onOpenSettings} settingsActive={settingsActive}
        onOpenHome={onOpenHome} homeActive={homeActive}
        labels={labelsShown}
        onToggleLabels={compact ? undefined : toggleRailLabels}
        onOpenCommandCenter={onOpenCommandCenter} />
      {overlay && <button
        type="button"
        className="precision-sidebar-backdrop"
        aria-label="Dismiss sidebar"
        tabIndex={-1}
        data-leaving={leaving || undefined}
        style={compactRoom === null ? undefined : { width: Math.max(0, compactRoom.width - RAIL_EDGE) }}
        onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); if (!leaving) closeSidebar(); }}
      />}
      <div
        ref={panelRef}
        /* Positioned + identified so sidebar-launched forms can portal in here
           and fill the panel instead of floating over the app — see
           components/sheetHost. */
        id={SHEET_HOST_ID}
        className="precision-sidebar-panel"
        data-home-context={homeLayer || undefined}
        data-leaving={leaving || undefined}
        inert={leaving || undefined}
        role="complementary"
        aria-label="Workspace sidebar"
        style={{
          display: explorerOpen || leaving ? undefined : "none",
          width: explorerWidth,
          minWidth: compact ? 0 : sidebarMinWidth,
          maxWidth: compact
            ? (compactRoom ? Math.max(0, compactRoom.width - RAIL_EDGE - compactRoom.gap - RAIL_GAP) : `calc(100vw - ${RAIL_EDGE + RAIL_GAP}px - var(--shell-gap, 0px))`)
            : sidebarMaxWidth,
        }}
      >
        {compact && <div className="precision-sidebar-compact-toolbar">
          <button ref={closeButtonRef} type="button" className="precision-sidebar-close" onClick={closeSidebar} aria-label="Close sidebar">
            <span aria-hidden="true">×</span> Close panel
          </button>
        </div>}
        <div className="precision-sidebar-stack">
        {/* Hidden, not removed, while Home is in front: layout and scroll
            positions stay exactly where they were. */}
        <div className="precision-sidebar-body" style={homeLayer ? { visibility: "hidden" } : undefined} inert={homeLayer || undefined}>
        {/* Everything in here is "inside the sidebar", so any Modal a view
            opens renders as a panel sheet rather than a centred dialog. */}
        <WorkspaceIdentity remoteHost={remoteHost} />
        <SidebarSheetContext.Provider value={true}>
        {/* Every visited view stays mounted and is hidden with display:none when
            another is selected or the entire sidebar is collapsed.

            This was a single ternary, so only the active view existed — clicking
            Notes did not hide Kubernetes, it destroyed it. Coming back re-ran
            every kubectl and threw away the context, namespace, tab and scroll
            position you had. TerminalStack already solves this one layer up for
            terminal tabs ("so its PTYs and scrollback survive switching"); the
            sidebar simply never got the same treatment.

            Mounted on first visit rather than all at once, so opening Husk does
            not shell out to Docker or Kubernetes before you ask for them. */}
        <div className="min-h-0 flex-1 overflow-hidden">
          {VIEW_IDS.filter((id) => visited.has(id)).map((id) => (
            <div
              key={id}
              className="h-full"
              /* display:none, not `invisible`: hidden views must not take
                 layout, and their state has to survive untouched. */
              style={id === sidebarView ? undefined : { display: "none" }}
            >
              {id === "explorer" ? (
                <div className="h-full min-h-0 overflow-hidden">
                  <FileExplorer onOpenFile={openFile} activeFile={activeFile} remoteHost={remoteHost}
                    active={explorerOpen && sidebarView === "explorer"}
                    onOpenFileAtLine={(path, name, line) => {
                      // Search is local-only; never borrow an SSH editor source.
                      (openLocalFile ?? openFile)(path, name);
                      window.dispatchEvent(new CustomEvent("husk:reveal-line", { detail: { path, line } }));
                    }} />
                </div>
              ) : id === "source-control" ? (
                lazyPanel(<SourceControlPanel inline active={shown && sidebarView === "source-control"} onOpenGitGraph={openGitGraph} onOpenIssues={openIssues} onOpenPullRequests={openPullRequests} onOpenFile={openLocalFile ?? (!remoteHost ? openFile : undefined)} />, "Source Control")
              ) : id === "remotes" ? (
                lazyPanel(<RemotesView inline onSftp={(h) => openSftp(h)} />, "Remotes")
              ) : id === "workflows" ? (
                lazyPanel(<RunbooksDialog inline active={shown && sidebarView === "workflows"} onOpenScript={openLocalFile} />, "Workflows")
              ) : id === "tools-hub" ? (
                lazyPanel(
                  <ToolsHubView
                    active={shown && sidebarView === "tools-hub"}
                    onSelectView={(v) => persistSidebarView(v)}
                    onTypeCommand={(cmd) => { void stageLocalToolCommandWithNotice(cmd); }}
                    onOpenTotp={openTotp}
                    onOpenBrowser={openBrowser}
                  />,
                  "Tools",
                )
              ) : id === "kubernetes" ? (
                lazyPanel(
                  <KubernetesView
                    inline
                    onBack={() => persistSidebarView("tools-hub")}
                    onInspectResource={setSelectedK8sResource}
                    selectedResource={selectedK8sResource}
                    lastResource={lastK8sResource}
                    browseRequest={k8sBrowseRequest}
                    onBrowseSelectionChange={onK8sBrowseSelectionChange}
                  />,
                  "Kubernetes",
                )
              ) : id === "docker" ? (
                lazyPanel(
                  <DockerView
                    inline
                    onBack={() => persistSidebarView("tools-hub")}
                    /* The only view with a timer. Kept mounted it would poll
                       `docker ps` every 5s while you were reading Notes. */
                    active={shown && sidebarView === "docker"}
                    onInspectResource={(sel) => setSelectedDockerResource(sel)}
                  />,
                  "Docker",
                )
              ) : id === "tailscale" ? (
                lazyPanel(
                  <TailscaleView
                    inline
                    onBack={() => persistSidebarView("tools-hub")}
                    onConnect={(device) => {
                      const sshUser = device.user || "root";
                      void stageLocalToolCommandWithNotice(`ssh -l ${shq(sshUser)} -- ${shq(device.ipv4)}`);
                    }}
                  />,
                  "Tailscale",
                )
              ) : id === "vault" ? (
                lazyPanel(<NotesView inline onOpenNote={openNote} onOpenFile={openLocalFile ?? openFile} />, "Notes")
              ) : id === "timeline" ? (
                lazyPanel(<TimelineView inline />, "Timeline")
              ) : null}
            </div>
          ))}
        </div>
        </SidebarSheetContext.Provider>
        </div>
        {homeLayer ? <div className="precision-sidebar-home">{homeContext}</div> : null}
        </div>
      </div>
      {/* Sidebar resize handle */}
      {explorerOpen && !compact && <div
        className="precision-sidebar-resize husk-resize-seam husk-resize-seam-vertical"
        role="separator"
        tabIndex={0}
        aria-label="Resize sidebar"
        aria-orientation="vertical"
        aria-valuemin={sidebarMinWidth}
        aria-valuemax={sidebarMaxWidth}
        aria-valuenow={explorerWidth}
        title="Drag or use arrow keys to resize sidebar"
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault(); event.stopPropagation();
          const next = event.key === "Home" ? sidebarMinWidth : event.key === "End" ? sidebarMaxWidth
            : Math.min(sidebarMaxWidth, Math.max(sidebarMinWidth, explorerWidth + (event.key === "ArrowRight" ? 24 : -24)));
          setExplorerWidth(next); persistSidebarWidth(next);
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          dragCleanup.current?.();
          const startX = e.clientX;
          const startW = explorerWidth;
          let final = startW;
          const onMove = (ev: globalThis.MouseEvent) => {
            final = Math.min(sidebarMaxWidth, Math.max(sidebarMinWidth, startW + (ev.clientX - startX)));
            setExplorerWidth(final);
          };
          const onUp = () => {
            cleanup();
            persistSidebarWidth(final);
          };
          const cleanup = () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            window.removeEventListener("blur", onUp);
            dragCleanup.current = null;
          };
          dragCleanup.current = cleanup;
          window.addEventListener("mousemove", onMove);
          window.addEventListener("mouseup", onUp);
          window.addEventListener("blur", onUp);
        }}
      />}
    </div>
  );
}
