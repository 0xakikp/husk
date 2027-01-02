import { toggleContextInspector } from "./workspace/contextInspector";
import { lazy, Suspense, useState, useEffect, useRef, useCallback, useMemo } from "react";
import { flushSync } from "react-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppHeader, headerContext } from "./shell/AppHeader";
import type { PaneControls } from "./shell/TabBar";
import { leafIds } from "./terminal/paneUtils";
import { focusShortcutAllowed, isFocusModeShortcut, settleFocusAfterFocusMode } from "./shell/focusMode";
import { crossFade } from "./styles/motion";
import { getSessionOutline, showSessionOutlineView, toggleSessionOutline, useSessionOutlineShown } from "./outline/outlineStore";
import "./shell/FocusMode.css";
import { usePendingReviewCount } from "./ai/pendingReviewCount";
import { appModifier, globalTabShortcutAllowed, isReopenClosedShortcut } from "./shell/shortcutScope";
import { CommandCenterContext } from "./shell/menuShortcuts";
import { SPLIT_YIELD_QUERY, showSidebarState, sidebarVisible, sidebarYields, toggleSidebarState } from "./shell/sidebarYield";
import { TabBar } from "./shell/TabBar";
import { useCompactWorkspace, useMediaQuery } from "./shell/useCompactWorkspace";
import { DialogHost } from "./shell/DialogHost";
import { SidebarHost } from "./shell/SidebarHost";
import { WorkspacePanels } from "./shell/WorkspacePanels";
import { WorkspaceFooter } from "./shell/WorkspaceFooter";
import { typeInActiveTerminal } from "./ai/terminalContext";
import { setWindowFocused } from "./windowFocus";
import { useTerminalTabs } from "./useTerminalTabs";
import { openBubble, openComposer, toggleComposer, askAboutFocusedTerminal, isComposerOpen, registerComposerOpen, focusComposer } from "./ai/bubbleStore";
import { setActiveSessionId, tabSessionId, type AiSession } from "./ai/sessionStore";
import { resolveTerminalReturn } from "./ai/terminalReturn";
import { closeEditorFindWidget } from "./ai/editorStore";
import { checkForUpdates } from "./updater";
import { setAiQueryListener } from "./ai/terminalInput";
import { detachedChat } from "./ai/popout";
import type { OpenFile } from "./editor/EditorArea";
import { registerLocalFileOpener } from "./editor/navigation";
import { usePrefs, setPrefs, getPrefs } from "./settings/preferences";
import { applyClosedTerminalRetention, endRetainedTerminals, getClosedTerminals, MAX_LIVE, useClosedTerminals } from "./terminal/closedTerminals";
import { QuitConfirmDialog } from "./shell/QuitConfirmDialog";
import { UnsavedCloseDialog } from "./editor/UnsavedCloseDialog";
import { confirmUnsavedClose, readyToClose } from "./editor/closeGuard";
import { getFileState } from "./editor/dirtyStore";
import { bulkCloseTargets, closeFilesInBulk, closeTerminalsInBulk, requestCloseConfirmation, type BulkCloseMode } from "./shell/bulkClose";
import { CloseTabsDialog } from "./shell/CloseTabsDialog";
import { installQuitRequestHandler } from "./shell/quitGuard";
import { useWindowChrome } from "./settings/windowChrome";
import { confirmSettingsNavigation } from "./settings/settingsDrafts";
import { flushNativeConfig } from "./settings/nativeConfig";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { readDir } from "./fs";
import { continuedEditorTabs, createEditorTabsRecorder, restorableEditorTabs } from "./workspace/editorContinuation";
import { useWallpaperLayer } from "./settings/wallpaperImage";
import { ICON_CHOICES, THEME_CHOICES, chooseWallpaperImage, cycleWallpaper, openAppearanceStudio, setIconChoice, setThemeChoice, setWallpaperShown, shuffleWallpaper, themeChoiceOf } from "./settings/quickAppearance";
import { ToastContainer, toast } from "./toast";
import { setBridgeHandler } from "./bridge";
import { openSettingsWindow } from "./settingsWindow";
import { useEffectivePrefs } from "./settings/appearancePreview";
import { focusSettings, openSettingsTo } from "./settings/settingsNavigation";
import type { Command } from "./command-palette/CommandPalette";
import { useClipboardListener } from "./clipboard/useClipboardListener";
import { getWorkspaceRoot, pickWorkspaceFolder, setWorkspaceRoot, useWorkspaceRoot } from "./workspace/store";
import { useStartupWelcome } from "./welcome/useStartupWelcome";
import { HomeView, type HomeActions } from "./home/HomeView";
import { HomeSidebarContext } from "./home/HomeContext";
import { SHOW_WALKTHROUGH_EVENT, type WalkthroughDestination } from "./onboarding/walkthrough";
import type { SettingsAreaId } from "./settings/settingsSearch";
import { normalizeWorkspacePath, resolveWorkspacePath } from "./ai/workspaceScope";
import { useActiveSshHost, setActiveSshHost } from "./remote/store";
import { remoteLabelForHost } from "./remote/remoteTarget";
import type { OpenPanelKind } from "./git/types";
import { readActiveTerminal, getActiveTerminalExit, subscribeTerminalState, focusActiveTerminal } from "./ai/terminalContext";
import { listTerminalWork, openActiveTerminalLogs, openTerminalHistory } from "./terminal/registry";
import { loadAccounts as loadTotpAccounts } from "./totp/store";
import { useLauncherItems, type LauncherCtx } from "./command-palette/useLauncherItems";
import { legacySavedFixCommands } from "./workflows/legacySavedFixes";
import { captureLauncherTerminalTarget, stageLauncherCommand } from "./command-palette/terminalActions";
import { assertLauncherFileSource } from "./command-palette/fileTargets";
import { getNotesDirectory, pinNote, unpinNote } from "./notes/store";
import { isVaultPathWithin, replaceVaultPath } from "./notes/vaultPaths";
import { useNotesDock, type NotesOpeningMode } from "./notes/useNotesDock";
import { isExplorerPathWithin, replaceExplorerPath } from "./explorer/pathOperations";
import { useK8sNavigation } from "./kubernetes/useK8sNavigation";
import { requestWorkflowRun } from "./workflows/runRequest";
import { WorkflowWorkspace } from "./workflows/WorkflowWorkspace";
import { useWorkflowCaptureRequest } from "./workflows/captureRequest";
import type { Workflow } from "./workflows/store";
import type { SidebarViewId } from "./sidebar/SidebarRail";
import { toggleRailLabels, useRailLabels } from "./sidebar/railLabels";
import { PathBar } from "./header/PathBar";
import { useDialogDrag } from "./components/dialogDrag";
import type { ActiveTab, ActiveKind } from "./shell/types";
import { stripFiles } from "./shell/tabOrder";
import { stepWorkspaceTab, tabBefore, workspaceActiveRef, workspaceTabKey, workspaceTabOrder, type WorkspaceTabRef } from "./browser/previewTabs";
import { closePreview, getPreviews, isSidePreviewShowing, openPreview, requestPreviewAttention, usePreviews, type OpenPreviewOptions, type PreviewSource } from "./browser/previewStore";
import { classifyPreviewRequest } from "./preview/previewRequests";
import { browserLocalCheck } from "./browser/client";
import { closeStalePreviews } from "./browser/previewNative";
import { fileUrlPath, withoutCredentials } from "./browser/address";
import { useTabIndicators } from "./shell/tabIndicators";
import { noteTabVisit, tabVisitRank } from "./shell/tabHistory";
import { tabNavigatorItems } from "./command-palette/tabNavigator";
import { terminalTask } from "./ai/taskOverview";
import { loadConfig } from "./ai/store";
import { parseQuery, scopeQuery } from "./command-palette/query";
import { observedHeadFor } from "./git/observedHeads";
import { getTerminalStatus } from "./terminal/statusBarState";
import { onAiReviewRequest, takeAiReviewRequest } from "./git/aiReviewRequests";
import { requestCommitIdentity } from "./git/identityRequests";
import { requestPullRequests, type PullRequestRequest } from "./git/pullRequestRequests";
import type { K8sResourceSelection } from "./kubernetes/KubernetesView";
import type { DockerResourceSelection } from "./docker/DockerDetailPanel";
import "./App.css";
import "./shell/Precision.css";

/* ── Main App ─────────────────────────────────────────────────────────── */

export type { ActiveTab } from "./shell/types";

export type { OpenPanelKind } from "./git/types";

// CORE aside width at a 1280px window (clamp(216px, 19vw, 292px)); stored widths win.
const SIDEBAR_DEFAULT_WIDTH = 240;
const WorkflowCapture = lazy(() => import("./workflows/WorkflowCapture").then((module) => ({ default: module.WorkflowCapture })));
const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 480;
const SIDEBAR_WIDTH_STORAGE_KEY = "husk.sidebar.width";
const SIDEBAR_VIEW_STORAGE_KEY = "husk.sidebar.view";
/** The Command Center query that opens the Tab Navigator. */
const TABS_QUERY = scopeQuery("tab", "");
/** No subscriptions while the Tab Navigator is closed. */
const NO_TERMINAL_TABS: never[] = [];
const NO_PATHS: never[] = [];

function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
}

function readSidebarWidth(): number {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    const parsed = stored ? Number.parseInt(stored, 10) : NaN;
    return Number.isFinite(parsed) ? clampSidebarWidth(parsed) : SIDEBAR_DEFAULT_WIDTH;
  } catch {
    return SIDEBAR_DEFAULT_WIDTH;
  }
}

function readSidebarView(): SidebarViewId {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_VIEW_STORAGE_KEY);
    const valid: SidebarViewId[] = [
      "explorer", "source-control", "remotes", "workflows", "tools-hub",
      "kubernetes", "docker", "tailscale", "sftp", "bookmarks", "timeline",
    ];
    if (stored && valid.includes(stored as SidebarViewId)) return stored as SidebarViewId;
  } catch (e) { console.error("Failed to read sidebar view", e); }
  return "explorer";
}

function App() {
  const compactWorkspace = useCompactWorkspace();
  const workflowCapture = useWorkflowCaptureRequest();
  // One listener for every dialog in the app — drag any of them by its header.
  useDialogDrag();

  const [explorerOpen, setExplorerOpen] = useState(true);
  /* CORE responsive priority (shell/sidebarYield.ts). The yield inputs are
     known only after the terminal state below, so callbacks read refs. */
  const splitYieldWidth = useMediaQuery(SPLIT_YIELD_QUERY);
  const [sidebarOverride, setSidebarOverride] = useState(false);
  const sidebarYieldRef = useRef(false);
  const sidebarStateRef = useRef({ open: true, override: false });
  sidebarStateRef.current = { open: explorerOpen, override: sidebarOverride };
  const applySidebarState = useCallback((next: { open: boolean; override: boolean }) => {
    setExplorerOpen(next.open);
    setSidebarOverride(next.override);
  }, []);
  const [explorerWidth, setExplorerWidth] = useState(readSidebarWidth);
  const sidebarWidthWriteTimerRef = useRef(0);
  const [sidebarView, setSidebarView] = useState<SidebarViewId>(readSidebarView);
  /* True terminal Focus Mode (shell/focusMode.ts) is presentation only: it
     never changes the sidebar, dock, composer or pane state it hides, so
     leaving it restores the layout exactly. Callbacks read the ref. */
  const [focusMode, setFocusModeState] = useState(false);
  const focusModeRef = useRef(false);
  const setFocusMode = useCallback((on: boolean) => {
    focusModeRef.current = on;
    setFocusModeState(on);
  }, []);


  // Track window focus for long-running command notifications
  useEffect(() => {
    let unsubFocus: (() => void) | undefined;
    let unsubBlur: (() => void) | undefined;
    const setup = async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      unsubFocus = await win.listen("tauri://focus", () => setWindowFocused(true));
      unsubBlur = await win.listen("tauri://blur", () => setWindowFocused(false));
    };
    setup();
    return () => {
      unsubFocus?.();
      unsubBlur?.();
    };
  }, []);

  const persistSidebarView = useCallback((view: SidebarViewId) => {
    setSidebarView(view);
    try {
      window.localStorage.setItem(SIDEBAR_VIEW_STORAGE_KEY, view);
    } catch (e) { console.error("Failed to save sidebar view", e); }
  }, []);

  const toggleSidebar = useCallback(() => {
    // In Focus the sidebar is out of sight, so the toggle ends Focus and shows it.
    if (focusModeRef.current) {
      setFocusMode(false);
      applySidebarState(showSidebarState(sidebarYieldRef.current));
      return;
    }
    applySidebarState(toggleSidebarState(sidebarStateRef.current, sidebarYieldRef.current));
  }, [applySidebarState, setFocusMode]);

  const cycleSidebarView = useCallback(
    (view: SidebarViewId) => {
      const yielding = sidebarYieldRef.current;
      const focused = focusModeRef.current;
      if (focused) setFocusMode(false);
      if (!focused && view === sidebarView && sidebarVisible(sidebarStateRef.current, yielding)) {
        applySidebarState({ open: false, override: false });
      } else {
        applySidebarState(showSidebarState(yielding));
        if (view !== sidebarView) persistSidebarView(view);
      }
    },
    [applySidebarState, persistSidebarView, setFocusMode, sidebarView],
  );

  /** Show a sidebar view unconditionally (never toggles it closed). */
  const showSidebarView = useCallback(
    (view: SidebarViewId) => {
      if (focusModeRef.current) setFocusMode(false);
      applySidebarState(showSidebarState(sidebarYieldRef.current));
      persistSidebarView(view);
    },
    [applySidebarState, persistSidebarView, setFocusMode],
  );

  /* In Focus the docked composer may be open but out of sight, so ⌘⇧L and the
     Command Center end Focus and show it rather than close it unseen. Any
     other request to open it (Investigate, Ask about this pane, Ask more)
     also ends Focus, so the composer it opens is seen. */
  /* Ending Focus to show Ask Glyph: commit the layout first, so an already
     open composer is on screen when it takes the keyboard. */
  const revealComposer = useCallback(() => {
    flushSync(() => setFocusMode(false));
    if (isComposerOpen()) focusComposer();
    else toggleComposer();
  }, [setFocusMode]);
  const toggleOrRevealComposer = useCallback(() => {
    if (!focusModeRef.current) { toggleComposer(); return; }
    revealComposer();
  }, [revealComposer]);
  useEffect(() => registerComposerOpen(() => { if (focusModeRef.current) setFocusMode(false); }), [setFocusMode]);

  /* An AI review asked for elsewhere (an editor selection) opens in Source
     Control, which takes the request when it mounts or is already showing.
     One asked for while AI is off is dropped, so it never opens later. */
  useEffect(() => onAiReviewRequest(() => {
    if (getPrefs().aiEnabled) showSidebarView("source-control");
    else takeAiReviewRequest();
  }), [showSidebarView]);

  /* Suggestions/Timeline drafts share the Workflows rail. Revealing that editor
     never remounts the terminal/chat that supplied its commands. */
  useEffect(() => {
    const openWorkflowDraft = () => {
      void Promise.all([import("./workflows/draftStore"), import("./workflows/editorActions"), import("./workflows/store")]).then(([drafts, editor, workflows]) => {
        const draft = drafts.getWorkflowDraft();
        if (!draft) return;
        editor.openWorkflowEditor(draft.targetWorkflowId ? workflows.loadWorkflows().find((workflow) => workflow.id === draft.targetWorkflowId) ?? null : null, draft);
        drafts.clearWorkflowDraft();
      }).catch((reason) => toast({ title: "Could not open workflow draft", message: String(reason), variant: "error" }));
    };
    window.addEventListener("husk:open-workflow-draft", openWorkflowDraft);
    return () => window.removeEventListener("husk:open-workflow-draft", openWorkflowDraft);
  }, []);

  const persistSidebarWidth = useCallback((next: number) => {
    if (sidebarWidthWriteTimerRef.current) window.clearTimeout(sidebarWidthWriteTimerRef.current);
    sidebarWidthWriteTimerRef.current = window.setTimeout(() => {
      sidebarWidthWriteTimerRef.current = 0;
      try {
        window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(next));
      } catch (e) { console.error("Failed to save sidebar width", e); }
    }, 200);
  }, []);

  useEffect(() => {
    return () => {
      if (sidebarWidthWriteTimerRef.current) window.clearTimeout(sidebarWidthWriteTimerRef.current);
    };
  }, []);

  /* ── Dialog state (unchanged from huskv2) ── */
  const [totpOpen, setTotpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { isOpen: welcomeOpen, show: showWelcome, dismiss: dismissWelcome, pause: pauseWelcome, startsAtHome } = useStartupWelcome();
  const welcomeWorkspacePath = useWorkspaceRoot();
  const [paletteOpen, setPaletteOpen] = useState(false);
  /* One stable opener for the context menus (shell/menuShortcuts.ts). */
  const openCommandCenter = useCallback(() => setPaletteOpen(true), []);
  const [paletteInput, setPaletteInput] = useState("");
  /* What the field holds when the palette next opens: `tabs: ` for the Tab
     Navigator, otherwise nothing. Cleared on close, so Cmd+K opens empty. */
  const [paletteSeed, setPaletteSeed] = useState("");
  useEffect(() => { if (!paletteOpen) setPaletteSeed(""); }, [paletteOpen]);
  const paletteRef = useRef({ open: paletteOpen, input: paletteInput });
  paletteRef.current = { open: paletteOpen, input: paletteInput };
  /* The Tab Navigator is the Command Center scoped to open tabs. Opened again
     by its shortcut while showing, it closes (toggle); from elsewhere in the
     palette it only changes the scope. */
  const showAllTabs = useCallback((toggle = false) => {
    const { open, input } = paletteRef.current;
    if (open && parseQuery(input).kind === "tab") {
      if (toggle) setPaletteOpen(false);
    } else if (open) {
      setPaletteInput(TABS_QUERY);
    } else {
      setPaletteSeed(TABS_QUERY);
      setPaletteOpen(true);
    }
  }, []);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [explainCtx, setExplainCtx] = useState<{
    command: string;
    output: string;
    exitCode: number | null;
    /** A focused failure can identify possible credentials before analysis. */
    sensitive?: boolean;
  } | null>(null);

  const explainLastError = () => setExplainCtx({ command: "", output: readActiveTerminal(), exitCode: getActiveTerminalExit() });
  const [dockerOpen, setDockerOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [diffPaths, setDiffPaths] = useState<{ left: string; right: string } | null>(null);
  const [cloudSyncOpen, setCloudSyncOpen] = useState(false);
  const [gitHistoryOpen, setGitHistoryOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /* Previews: one workspace tab each (src/browser/previewStore.ts). */
  const previews = usePreviews();
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const [sidePreviewShowing, setSidePreviewShowing] = useState(false);
  useEffect(() => {
    // Pages a previous copy of this interface left open (a reload or a
    // renderer crash) would float over the new one: close them first.
    void closeStalePreviews();
    // The old single browser kept its last address here, unfiltered.
    try { localStorage.removeItem("husk.browser.url"); } catch { /* nothing kept */ }
  }, []);
  /* Handlers the bridge and shortcuts reach through a ref, set each render. */
  const previewNavRef = useRef<{ request: (raw: string) => void; close: (id: string) => void; activeId: string | null }>({ request: () => {}, close: () => {}, activeId: null });
  const [openPanel, setOpenPanel] = useState<OpenPanelKind>(null);

  /* One inspector slot, so opening a container replaces the pod you were reading
     rather than stacking a second panel on top of it — which is what the two
     independent overlays used to do. The setters keep their original signatures,
     so every caller (sidebar views, dialogs) is unchanged. */
  const { selectedResource: selectedK8sResource, lastResource: lastK8sResource, selectResource: setK8sSelection, browseRequest: k8sBrowseRequest, browseContext: browseK8sContext, cancelBrowseRequest: cancelK8sBrowseRequest } = useK8sNavigation();
  const [selectedDockerResource, setDockerSelection] = useState<DockerResourceSelection | null>(null);

  const setSelectedK8sResource = useCallback((sel: K8sResourceSelection | null) => {
    setK8sSelection(sel);
    if (sel) setDockerSelection(null);
  }, [setK8sSelection]);
  const setSelectedDockerResource = useCallback((sel: DockerResourceSelection | null) => {
    setDockerSelection(sel);
    if (sel) setK8sSelection(null);
  }, [setK8sSelection]);

  const prefs = usePrefs();
  // Wallpaper follows an Appearance Studio preview until it is applied.
  const appearance = useEffectivePrefs();
  useClipboardListener();

  // ── Wallpaper: bundled art, or a local image read through Rust. A file
  // that cannot be read or decoded is reported, not left as a blank layer.
  const wallpaper = useWallpaperLayer(appearance.background);
  const bgDataUrl = wallpaper.src;


  useWindowChrome();

  // Auto-check for updates on app start (non-blocking)
  useEffect(() => {
    void checkForUpdates(false);
  }, []);

  useEffect(() => {
    setBridgeHandler((cmd) => {
      switch (cmd.kind) {
        case "open":
          openFile(cmd.path, cmd.path.split("/").pop() || cmd.path);
          break;
        case "preview":
          // Reached only from this terminal's own shell, or after someone
          // chose Preview on the offer for a request in its output (bridge.ts).
          previewNavRef.current.request(cmd.path);
          break;
        case "notify":
          toast({ title: cmd.message, variant: "info" });
          break;
        case "diff":
          setDiffPaths({ left: cmd.left, right: cmd.right });
          setDiffOpen(true);
          break;
      }
    });
    return () => setBridgeHandler(null);
  }, []);

  useEffect(() => {
    // `/ai question` at a shell prompt stages the question for review in the
    // composer; it is sent only when the user presses Enter there.
    setAiQueryListener((query) => {
      openComposer(query);
    });
    return () => setAiQueryListener(null);
  }, []);

  useEffect(() => {
    getCurrentWebview().setZoom(prefs.zoomLevel).catch(() => {});
  }, [prefs.zoomLevel]);

  // Auto-trigger AI error assistance toast when a command fails.
  // Only toasts when the exit code transitions to a new non-zero value
  // (avoids re-toasting when cwd changes while exit stays non-zero).
  useEffect(() => {
    if (!prefs.aiEnabled || !prefs.terminalAiErrorAssist) return;
    let lastSeenExit: number | null = null;
    const unsub = subscribeTerminalState(() => {
      const exit = getActiveTerminalExit();
      if (exit === null || exit === 0) {
        lastSeenExit = exit;
        return;
      }
      if (exit === lastSeenExit) return; // same error, don't re-toast
      lastSeenExit = exit;
      if (detachedChat()?.privacy) return;
      const output = readActiveTerminal();
      toast({
        title: `Command failed (exit ${exit})`,
        message: "Get an AI explanation of what went wrong.",
        variant: "error",
        duration: 8000,
        action: {
          label: "Explain",
          onClick: () => {
            setExplainCtx({ command: "", output, exitCode: exit });
          },
        },
      });
    });
    return unsub;
  }, [prefs.aiEnabled, prefs.terminalAiErrorAssist]);

  useEffect(() => {
    const clamp = (z: number) => Math.min(3, Math.max(0.5, Math.round(z * 10) / 10));
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest(".terminal-navigation")) return;
      if (!appModifier(e)) return;
      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        setPrefs({ zoomLevel: clamp(getPrefs().zoomLevel + 0.1) });
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        setPrefs({ zoomLevel: clamp(getPrefs().zoomLevel - 0.1) });
      } else if (e.key === "0") {
        e.preventDefault();
        setPrefs({ zoomLevel: 1 });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  /* Registered in the CAPTURE phase on window. These are global shortcuts, so
     they must fire before anything downstream can swallow the event: xterm's
     custom key handler, a React onKeyDown calling stopPropagation (React listens
     on the root container, so a synthetic stopPropagation kills the native event
     before it ever reaches a bubble-phase window listener), or a focused input.
     As a bubble listener this was reachable by window.dispatchEvent but not
     always by a real keypress — which is exactly the asymmetry we hit. */
  useEffect(() => {
    /* Match the PHYSICAL key as well as e.key.
       e.key is layout- and IME-dependent: on a non-US layout, or with an input
       method active, the K key can report something other than "k" (an IME can
       report "Process" or "Dead" outright), so a key-only test silently fails on
       some machines while passing on others running identical code. e.code is the
       physical position and does not vary. */
    const hit = (e: KeyboardEvent, key: string, code: string) =>
      e.key.toLowerCase() === key || e.code === code;

    const onKey = (e: KeyboardEvent) => {
      if (welcomeOpen) return;
      if (e.target instanceof Element && e.target.closest(".terminal-navigation")) return;
      if (appModifier(e) && !e.shiftKey && hit(e, "b", "KeyB")) {
        /* Cmd/Ctrl+B for the sidebar — VS Code, Zed, Cursor and Sublime all use
           it, and until now the sidebar had no shortcut at all: the title-bar
           icon and a palette command were the only ways to reach it. */
        e.preventDefault();
        e.stopPropagation();
        toggleSidebar();
      } else if (appModifier(e) && hit(e, "k", "KeyK")) {
        e.preventDefault();
        e.stopPropagation();
        setPaletteOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && hit(e, "b", "KeyB")) {
        e.preventDefault();
        void cycleWallpaper(1);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && hit(e, "l", "KeyL")) {
        if (!prefs.aiEnabled) return;
        e.preventDefault();
        toggleOrRevealComposer();
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && hit(e, "a", "KeyA")) {
        e.preventDefault();
        showAllTabs(true);
      } else if (isFocusModeShortcut(e) && focusShortcutAllowed(e.target)) {
        // ⌘⇧Enter / Ctrl+Shift+Enter. Escape is never taken from the terminal.
        e.preventDefault();
        e.stopPropagation();
        toggleFocusModeRef.current();
      } else if (isReopenClosedShortcut(e)) {
        // Reopen the most recently closed terminal. With nothing to reopen it
        // keeps its earlier meaning: bring keyboard focus to the terminal.
        e.preventDefault();
        setActiveKind("term");
        if (!terminalTabsApiRef.current.reopenClosed()) focusActiveTerminal();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [prefs.aiEnabled, welcomeOpen]);

  const remoteHost = useActiveSshHost();
  const totpAccountCount = loadTotpAccounts().length;
  const [openFiles, setOpenFiles] = useState<OpenFile[]>([]);
  const notesDock = useNotesDock();
  const notesDockFilesRef = useRef(notesDock.files);
  notesDockFilesRef.current = notesDock.files;
  const openFilesRef = useRef<OpenFile[]>(openFiles);
  openFilesRef.current = openFiles;
  // Local editor tabs, for the explorer's working set.
  const localOpenPaths = useMemo(() => openFiles.filter((file) => !file.remoteHost).map((file) => file.path), [openFiles]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const activeFileRef = useRef<string | null>(activeFile);
  activeFileRef.current = activeFile;
  const term = useTerminalTabs();
  const closedTerminals = useClosedTerminals();
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void installQuitRequestHandler().then((unlisten) => { if (cancelled) unlisten(); else stop = unlisten; });
    return () => { cancelled = true; stop?.(); };
  }, []);
  useEffect(() => { applyClosedTerminalRetention(prefs.closedTerminalRetention); }, [prefs.closedTerminalRetention]);
  const terminalTabsApiRef = useRef(term);
  terminalTabsApiRef.current = term;
  /* The strip's tabs in visual order, the active one, and how to select one;
     set each render, so shortcuts and palette commands act on what is shown. */
  const tabNavRef = useRef<{ order: WorkspaceTabRef[]; current: WorkspaceTabRef | null; activate: (ref: WorkspaceTabRef) => void }>({ order: [], current: null, activate: () => {} });
  const stepTabs = (delta: 1 | -1) => {
    const { order, current, activate } = tabNavRef.current;
    const next = stepWorkspaceTab(order, current, delta);
    if (next) activate(next);
  };
  // Home opens in front at launch when the startup preference says so.
  const [activeKind, setActiveKind] = useState<ActiveKind>(() => (startsAtHome ? "home" : "term"));
  const activeKindRef = useRef(activeKind);
  activeKindRef.current = activeKind;
  /* What Home returns to: the view that was in front when it opened. */
  const homeReturnRef = useRef<ActiveKind>("term");

  /* Workspace continuation: reopen the starting workspace's editor tabs once
     per launch (paths only; missing files are skipped and the terminal stays
     in front), then keep the record current. Saving waits for the restore so
     the empty initial tab list cannot erase it. */
  const editorRestore = useRef<"idle" | "pending" | "done">("idle");
  useEffect(() => {
    if (editorRestore.current !== "idle" || !welcomeWorkspacePath) return;
    editorRestore.current = "pending";
    const saved = continuedEditorTabs(welcomeWorkspacePath);
    if (!saved) { editorRestore.current = "done"; return; }
    const parents = new Map<string, Promise<Set<string>>>();
    const exists = (path: string) => {
      const parent = path.replace(/[\\/][^\\/]+$/, "");
      if (!parents.has(parent)) parents.set(parent, readDir(parent).then((entries) => new Set(entries.filter((entry) => !entry.is_dir).map((entry) => entry.path)), () => new Set<string>()));
      return parents.get(parent)!.then((files) => files.has(path));
    };
    void restorableEditorTabs(saved, exists).then((restored) => {
      setOpenFiles((current) => {
        const known = new Set(current.map((file) => file.path));
        const added = restored.files.filter((file) => !known.has(file.path)).map((file) => ({
          path: file.path, name: file.path.split(/[\\/]/).pop() || file.path, remoteHost: null, pinned: !!file.pinned,
        }));
        return added.length ? [...current, ...added] : current;
      });
      if (restored.active) setActiveFile((current) => current ?? restored.active);
    }).finally(() => { editorRestore.current = "done"; });
  }, [welcomeWorkspacePath]);
  // A folder's tabs are recorded when they change, never on arriving there.
  const [recordEditorTabs] = useState(createEditorTabsRecorder);
  useEffect(() => {
    if (editorRestore.current !== "done") return;
    recordEditorTabs(welcomeWorkspacePath, openFiles, activeFile);
  }, [recordEditorTabs, welcomeWorkspacePath, openFiles, activeFile]);
  const [aiOpen, setAiOpen] = useState(true);

  const openAi = useCallback(() => {
    if (detachedChat()) { detachedChat()?.focus(); return; }
    setAiOpen(true);
    setActiveKind("ai");
  }, []);

  const returnFromAi = useCallback((session: AiSession) => {
    const target = resolveTerminalReturn(session, term.tabs, term.activeId);

    if (target.kind === "reconnect-remote") {
      toast({
        title: "SSH terminal was closed",
        message: `Reconnect to ${target.host} from Remotes, then return to this chat. Glyph did not open an unrelated terminal.`,
        variant: "warning",
        duration: 6000,
        action: {
          label: "Open Remotes",
          onClick: () => {
            showSidebarView("remotes");
            setActiveKind("term");
          },
        },
      });
      return;
    }

    if (target.kind === "tab") {
      term.setActiveId(target.tabId);
      term.focusLeaf(target.tabId, target.leafId);
      setActiveKind("term");
      requestAnimationFrame(() => focusActiveTerminal());
      return;
    }

    term.addTab(target.cwd);
    setActiveKind("term");
    requestAnimationFrame(() => focusActiveTerminal());
    if (target.cwd) {
      toast({
        title: "Opened a fresh terminal",
        message: `Started a new shell in ${target.cwd}. The closed shell process was not restored.`,
        variant: "info",
        duration: 5000,
      });
    }
  }, [showSidebarView, term]);

  const closeAi = useCallback(() => {
    setAiOpen(false);
    setActiveKind("term");
    requestAnimationFrame(() => focusActiveTerminal());
  }, []);

  const homeOpen = activeKind === "home";
  const showTerminal = () => {
    setActiveKind("term");
    requestAnimationFrame(() => focusActiveTerminal());
  };
  /* Back to what was in front when Home opened, if it is still there. */
  const leaveHome = () => {
    const back = homeReturnRef.current;
    const there = back === "file" ? !!activeFile : back === "settings" ? settingsOpen : back === "ai" ? aiOpen : back !== "home";
    if (!there || back === "term") showTerminal();
    else setActiveKind(back);
  };

  // Close Monaco find widget when leaving the file editor tab
  useEffect(() => {
    if (activeKind !== "file") {
      closeEditorFindWidget();
    }
  }, [activeKind]);

  /* True terminal Focus Mode: the terminals keep their splits and get the
     whole window. The keyboard stays with the terminal either way; on another
     tab, a key focus left inside hidden chrome moves to the selected tab. */
  const toggleFocusMode = () => {
    const apply = () => {
      // Focus Mode is for terminals: entering it from Home goes to the terminal.
      if (!focusModeRef.current && activeKindRef.current === "home") setActiveKind("term");
      setFocusMode(!focusModeRef.current);
    };
    // Maximizing or restoring Ask Glyph cross-fades where motion is on; the
    // layout still changes once. Terminals change in one frame (FocusMode.css).
    if (activeKindRef.current === "ai") crossFade(() => flushSync(apply));
    else apply();
    const terminal = activeKind === "term" ? focusActiveTerminal : null;
    requestAnimationFrame(() => settleFocusAfterFocusMode(document, terminal));
  };
  const leaveFocusMode = useCallback(() => { if (focusModeRef.current) setFocusMode(false); }, [setFocusMode]);
  /* Home (Phase 12) sits in front of the tabs like a workspace layer and
     can open at any time; returning goes back to what was in front. */
  const openHome = useCallback(() => {
    const kind = activeKindRef.current;
    if (kind !== "home") homeReturnRef.current = kind;
    leaveFocusMode();
    setActiveKind("home");
  }, [leaveFocusMode]);
  const pendingReviews = usePendingReviewCount();
  const reviewFromFocus = revealComposer;
  const toggleFocusModeRef = useRef(toggleFocusMode);
  toggleFocusModeRef.current = toggleFocusMode;

  const activeTermTab = term.tabs.find((t) => t.id === term.activeId);
  const yieldingSidebar = sidebarYields(
    splitYieldWidth,
    compactWorkspace,
    activeKind === "term" && activeTermTab?.root.kind === "split" && !activeTermTab.maximized,
    activeKind === "settings",
  );
  sidebarYieldRef.current = yieldingSidebar;
  useEffect(() => { if (!yieldingSidebar) setSidebarOverride(false); }, [yieldingSidebar]);
  const sidebarShown = sidebarVisible({ open: explorerOpen, override: sidebarOverride }, yieldingSidebar);
  const sessionOutlineShown = useSessionOutlineShown();
  const railLabelsShown = useRailLabels().shown;
  const [contextSlot, setContextSlot] = useState<HTMLDivElement | null>(null);
  const paneControls: PaneControls | null = activeKind === "term" && activeTermTab ? {
    panes: leafIds(activeTermTab.root).length,
    outlineOpen: sessionOutlineShown,
    onSplit: () => term.splitLeaf(activeTermTab.id, activeTermTab.focused, "row"),
    onSwitchPane: () => {
      const ids = leafIds(activeTermTab.root);
      const next = ids[(ids.indexOf(activeTermTab.focused) + 1) % ids.length];
      term.focusLeaf(activeTermTab.id, next);
    },
    onToggleFocus: toggleFocusMode,
    onToggleOutline: toggleSessionOutline,
  } : null;

  const commands: Command[] = useMemo(
    () => [
      { id: "explorer", label: "Toggle file explorer", keywords: "sidebar panel files", run: () => toggleSidebar() },
      { id: "focus-mode", label: focusMode ? "Exit Focus Mode" : "Enter Focus Mode", hint: "Cmd/Ctrl+Shift+Enter", keywords: "focus mode toggle distraction free zen terminal hide sidebar chrome status bar", run: () => toggleFocusModeRef.current() },
      {
        id: "wall-next",
        label: "Next wallpaper",
        hint: "Cmd/Ctrl+Shift+B",
        group: "Appearance",
        keywords: "background image cycle switch appearance",
        run: () => cycleWallpaper(1),
      },
      {
        id: "wall-prev",
        label: "Previous wallpaper",
        group: "Appearance",
        keywords: "background image cycle switch appearance",
        run: () => cycleWallpaper(-1),
      },
      {
        id: "wall-random",
        label: "Random wallpaper",
        group: "Appearance",
        keywords: "background image shuffle appearance",
        run: () => shuffleWallpaper(),
      },
      {
        id: "wall-choose",
        label: "Choose wallpaper image…",
        group: "Appearance",
        keywords: "background image custom picture photo file png jpeg webp appearance",
        run: () => chooseWallpaperImage(),
      },
      {
        id: "wall-toggle",
        label: prefs.background.enabled ? "Hide wallpaper" : "Show wallpaper",
        group: "Appearance",
        keywords: "background image wallpaper on off enable disable toggle appearance",
        run: () => setWallpaperShown(!prefs.background.enabled),
      },
      ...THEME_CHOICES.map((choice) => ({
        id: `theme-${choice.value}`,
        label: `Theme: ${choice.label}`,
        hint: themeChoiceOf(prefs) === choice.value ? "current" : undefined,
        group: "Appearance",
        keywords: `theme appearance colour color ${choice.keywords}`,
        run: () => setThemeChoice(choice.value),
      })),
      ...ICON_CHOICES.map((choice) => ({
        id: `icons-${choice.value}`,
        label: `Icons: ${choice.label}`,
        hint: prefs.interfaceIcons === choice.value ? "current" : undefined,
        group: "Appearance",
        keywords: `icons icon appearance ${choice.keywords}`,
        run: () => setIconChoice(choice.value),
      })),
      {
        id: "appearance-studio",
        label: "Open Appearance Studio",
        group: "Appearance",
        keywords: "appearance theme wallpaper accent font cursor colours colors customise customize settings",
        run: () => openAppearanceStudio(),
      },
      { id: "browser", label: "New preview tab", keywords: "browser web internet page url localhost server preview open browser", run: () => openBrowser() },
      { id: "preview-file", label: "Preview an HTML file…", keywords: "local html file page open preview browser", run: () => pickLocalPreview() },
      { id: "open-folder", label: "Open folder…", run: async () => { await pickWorkspaceFolder(); } },
      { id: "welcome", label: "Show the walkthrough", keywords: "welcome getting started onboarding tour first launch startup help introduction", run: showWelcome },
      { id: "home", label: "Open Home", keywords: "dashboard start overview continue recent workspaces sessions pick up", run: openHome },
      { id: "settings", label: "Open settings", run: () => { setSettingsOpen(true); setActiveKind("settings"); } },
      { id: "settings-window", label: "Open settings (new window)", run: () => openSettingsWindow() },
      { id: "runbooks", label: "Open workflows", run: () => { showSidebarView("workflows"); } },
      {
        id: "workflow-from-recent",
        label: "Create workflow from recent commands",
        hint: "review first",
        keywords: "routine automation runbook terminal history",
        run: () => {
          void Promise.all([
            import("./workflows/suggestions"),
            import("./workflows/draftStore"),
          ]).then(async ([{ recentWorkflowSteps }, { stageWorkflowDraft }]) => {
            const steps = await recentWorkflowSteps();
            if (steps.length < 2) {
              toast({ title: "Not enough recent commands", message: "Run at least two safe commands in a workspace, then try again.", variant: "info" });
              return;
            }
            const first = steps[0].split(/\s+/).slice(0, 2).join(" ");
            stageWorkflowDraft({
              name: `${first || "Recent"} workflow`,
              description: `Created from ${steps.length} recent successful commands.`,
              steps,
              stopOnError: true,
              source: "recent",
            });
          }).catch((error) => toast({ title: "Could not prepare workflow", message: String(error), variant: "error" }));
        },
      },
      {
        id: totpAccountCount ? "totp" : "setup-totp",
        /* Keywords because nobody types "authenticator". The palette ranks over
           label + id + keywords, so totp/otp/2fa/mfa/code/token all land here. */
        label: totpAccountCount ? "Open 2FA Codes" : "Set up 2FA Codes",
        hint: totpAccountCount ? `${totpAccountCount} account${totpAccountCount === 1 ? "" : "s"}` : "authenticator",
        keywords: "totp otp 2fa mfa auth code token verification",
        run: () => setTotpOpen(true),
      },
      { id: "tools", label: "Open tools", keywords: "integrations plugins extensions tools kubernetes docker tailscale ports dev tools", run: () => { showSidebarView("tools-hub"); } },
      { id: "cli-tools", label: "Install CLI tools", run: () => setToolsOpen(true) },
      { id: "jobs", label: "Open background jobs", run: () => setJobsOpen(true) },
      { id: "open-clipboard", label: "Open clipboard history", hint: "Ctrl/Cmd+Shift+V", run: () => setClipboardOpen(true) },
      { id: "context-inspector", label: "Show context", keywords: "inspector details pane project conversation focus", run: () => toggleContextInspector() },
      { id: "session-outline", label: "Toggle session outline", keywords: "outline commands jump output failed changed files pane session", run: () => { if (toggleSessionOutline() && getSessionOutline().view === "outline") setActiveKind("term"); } },
      { id: "working-set", label: "Show Working Set", keywords: "working set pinned open changed recent files notes conversations", run: () => showSessionOutlineView("working-set") },
      { id: "navigation-labels", label: railLabelsShown ? "Hide navigation labels" : "Show navigation labels", keywords: "rail sidebar navigation labels names destinations expand collapse icons", run: () => { toggleRailLabels(); } },
      ...(prefs.aiEnabled
        ? [
            { id: "suggest", label: "Suggest command (AI)", run: () => setSuggestOpen(true) },
            { id: "explain", label: "Explain last error (AI)", run: explainLastError },
            { id: "ai-bubble", label: "Toggle AI composer", hint: "Ctrl/Cmd+Shift+L", run: () => toggleOrRevealComposer() },
            { id: "ai-ask-pane", label: "Ask about this pane", run: () => askAboutFocusedTerminal() },
            { id: "ai-rebuild-index", label: "AI: Rebuild codebase index", run: async () => {
              const root = getWorkspaceRoot();
              if (!root) throw new Error("Open a workspace folder before rebuilding its index.");
              const { buildCodebaseIndex } = await import("./ai/codebaseSearch");
              await buildCodebaseIndex(root);
              toast({ title: "Codebase index rebuilt", variant: "success", duration: 2000 });
            }},
          ]
        : []),
      { id: "docker", label: "Open Docker", run: () => setDockerOpen(true) },
      { id: "k8s", label: "Open Kubernetes", run: () => showSidebarView("kubernetes") },
      { id: "remotes", label: "Open Remotes / SSH", run: () => { showSidebarView("remotes"); } },
      { id: "github", label: "Open GitHub", run: () => setGithubOpen(true) },
      { id: "diff", label: "Open diff viewer", run: () => { setDiffPaths(null); setDiffOpen(true); } },
      { id: "cloud-sync", label: "Cloud sync (export/import)", run: () => setCloudSyncOpen(true) },
      { id: "source-control", label: "Open source control", run: () => { showSidebarView("source-control"); } },
      { id: "git-commit-identity", label: "Show repository identity", group: "Git", keywords: "commit identity author name email signing remote push credentials token github account transport ssh https", run: () => { showSidebarView("source-control"); requestCommitIdentity("details"); } },
      { id: "git-github-account", label: "Switch GitHub account for this repository…", group: "Git", keywords: "github account gh user login choose assign repository identity", run: () => { showSidebarView("source-control"); requestCommitIdentity("account"); } },
      { id: "git-change-commit-identity", label: "Change Git commit identity…", group: "Git", keywords: "commit author name email repository identity", run: () => { showSidebarView("source-control"); requestCommitIdentity("form"); } },
      { id: "git-pull-requests", label: "Open pull requests", group: "Git", keywords: "pull request pr review github merge request code review list open draft", run: () => openPullRequests() },
      { id: "git-pull-requests-review", label: "Pull requests: needs my review", group: "Git", keywords: "pull request pr review requested reviewer awaiting github", run: () => openPullRequests({ filter: { state: "open", involvement: "review-requested" } }) },
      { id: "git-pull-requests-authored", label: "Pull requests: created by me", group: "Git", keywords: "pull request pr mine authored author github", run: () => openPullRequests({ filter: { state: "open", involvement: "authored" } }) },
      { id: "git-pull-requests-assigned", label: "Pull requests: assigned to me", group: "Git", keywords: "pull request pr assigned assignee github", run: () => openPullRequests({ filter: { state: "open", involvement: "assigned" } }) },
      { id: "git-history", label: "Open git history", run: () => setGitHistoryOpen(true) },
      { id: "shortcuts", label: "Keyboard shortcuts", run: () => setShortcutsOpen(true) },
      { id: "check-updates", label: "Check for updates", run: async () => { await checkForUpdates(true); } },
      {
        id: "theme",
        label: "Toggle light / dark theme",
        group: "Appearance",
        keywords: "theme appearance",
        run: () => setThemeChoice(prefs.theme === "dark" ? "light" : prefs.darkTheme),
      },
      // Terminal tab commands
      { id: "new-tab", label: "New terminal tab", hint: "Ctrl/Cmd+T", run: () => { terminalTabsApiRef.current.addTab(); setActiveKind("term"); } },
      {
        id: "open-live-logs",
        label: "Open beautiful logs",
        hint: "active terminal",
        keywords: "beautiful logs formatted output info warn warning error terminal",
        run: () => {
          setActiveKind("term");
          if (!openActiveTerminalLogs()) {
            toast({ title: "Focus a terminal to open its logs", variant: "warning", duration: 2000 });
          }
        },
      },
      { id: "close-tab", label: "Close terminal tab", hint: "Ctrl/Cmd+Shift+W", primaryLabel: "Close tab",
        confirmation: { title: "Close terminal tab?", description: `Close ${term.tabs.find((tab) => tab.id === term.activeId)?.title ?? "this terminal"}? Its shells and running jobs may be terminated.`, confirmLabel: "Close tab" },
        run: () => terminalTabsApiRef.current.closeTab(term.activeId) },
      ...closedTerminals.map((closed, index) => ({
        id: `reopen-closed-${closed.id}`,
        label: `Reopen ${closed.title}`,
        hint: [closed.live ? "running · reattach" : "new shell in same folder", closed.panes > 1 ? `${closed.panes} panes` : "", index === 0 ? "Ctrl/Cmd+Shift+T" : ""].filter(Boolean).join(" · "),
        keywords: `reopen closed terminal undo restore recent ${closed.cwd ?? ""}`,
        run: () => { setActiveKind("term"); terminalTabsApiRef.current.reopenClosed(closed.id); },
      })),
      ...(closedTerminals.some((closed) => closed.live) ? [{
        id: "end-closed-terminals", label: "End closed terminals now", hint: `${closedTerminals.filter((closed) => closed.live).length} still running`,
        keywords: "terminate kill closed terminals background shells retained",
        primaryLabel: "End now",
        confirmation: { title: "End closed terminals?", description: "Shells from recently closed terminals are still running. Ending them stops their jobs now. They can still be reopened later as new shells in the same folders.", confirmLabel: "End now" },
        run: () => { endRetainedTerminals(); },
      }] : []),
      { id: "next-tab", label: "Next tab", hint: "Ctrl+Tab", keywords: "next terminal file tab", run: () => stepTabs(1) },
      { id: "prev-tab", label: "Previous tab", hint: "Ctrl+Shift+Tab", keywords: "previous terminal file tab", run: () => stepTabs(-1) },
      { id: "show-all-tabs", label: "Show all tabs", hint: "Ctrl/Cmd+Shift+A", keepOpen: true,
        keywords: "tab navigator switcher switch open tabs list terminals files overflow hidden",
        run: () => showAllTabs() },
    ],
    // The tab API object changes on each render. Only actual tab state should
    // rebuild source items; handlers use its latest methods through the ref.
    [prefs.aiEnabled, prefs.theme, prefs.darkTheme, prefs.background.enabled, prefs.interfaceIcons, term.tabs, term.activeId, totpAccountCount, showSidebarView, showWelcome, closedTerminals, focusMode, toggleOrRevealComposer, openHome, railLabelsShown],
  );

  // ── Terminal tab universal shortcuts ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (welcomeOpen) return;
      if (e.target instanceof Element && e.target.closest(".terminal-navigation")) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      // Terminal shortcuts work from xterm's textarea; form fields keep their
      // keys; Monaco lets only ⌘1–9 tab switching through (shortcutScope.ts).
      // e.target is not always an Element — a programmatically dispatched
      // event targets window — and the helper handles that.
      if (!globalTabShortcutAllowed(e.target, e)) return;

      const key = e.key.toLowerCase();
      if (key === "t" && !e.shiftKey && appModifier(e)) {
        e.preventDefault();
        term.addTab();
        setActiveKind("term");
      } else if (key === "w" && e.shiftKey) {
        // Ctrl+Shift+W → close tab (Ctrl+W passes through to shell for word delete)
        if (activeKind === "term" || activeKind === "git-graph" || activeKind === "issues" || activeKind === "sftp") {
          e.preventDefault();
          term.closeTab(term.activeId);
        } else if (activeKind === "web" && previewNavRef.current.activeId) {
          e.preventDefault();
          previewNavRef.current.close(previewNavRef.current.activeId);
        }
      } else if (key === "tab") {
        // Every tab in the strip, in the order it shows them.
        e.preventDefault();
        stepTabs(e.shiftKey ? -1 : 1);
      } else if (key === "v" && e.shiftKey) {
        e.preventDefault();
        setClipboardOpen(true);
      } else if (/^Digit[1-9]$/.test(e.code)) {
        // The Nth tab the strip shows, pinned and Settings tabs included.
        e.preventDefault();
        const { order, activate } = tabNavRef.current;
        const target = order[parseInt(e.code.replace("Digit", ""), 10) - 1];
        if (target) activate(target);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [term, activeKind, openFiles, welcomeOpen]);

  // Listen for internal "open settings" events from panels like the AI tab
  useEffect(() => {
    const onOpenSettings = () => {
      setSettingsOpen(true);
      setActiveKind("settings");
    };
    window.addEventListener("husk:open-settings", onOpenSettings);
    return () => window.removeEventListener("husk:open-settings", onOpenSettings);
  }, []);

  const openSettings = () => {
    setSettingsOpen(true);
    setActiveKind("settings");
    focusSettings();
  };
  const closingSettings = useRef(false);
  const closeSettings = async (confirmed = false) => {
    if (closingSettings.current) return;
    closingSettings.current = true;
    try {
      if (!confirmed && !await confirmSettingsNavigation()) return;
      await flushNativeConfig();
      setSettingsOpen(false);
      setActiveKind((k) => (k === "settings" ? "term" : k));
    } catch {
      toast({ title: "Settings stayed open", message: "Your changes could not be saved. Retry from the Settings save status before closing.", variant: "error" });
    } finally {
      closingSettings.current = false;
    }
  };
  /* The walkthrough: finishing or skipping completes it; leaving it for
     Settings pauses it, so the next launch resumes at the same stage. */
  const finishWalkthrough = useCallback((destination: WalkthroughDestination) => {
    dismissWelcome();
    if (destination === "home") openHome();
    else {
      setActiveKind("term");
      requestAnimationFrame(() => focusActiveTerminal());
    }
  }, [dismissWelcome, openHome]);
  const skipWalkthrough = useCallback(() => {
    dismissWelcome();
    // At launch nothing else holds focus: resume typing in the terminal.
    if (activeKindRef.current === "term") requestAnimationFrame(() => focusActiveTerminal());
  }, [dismissWelcome]);
  const openWalkthroughFolder = useCallback(async () => !!(await pickWorkspaceFolder()), []);
  const leaveWalkthroughForSettings = useCallback((area: SettingsAreaId) => {
    pauseWelcome();
    openSettingsTo(area);
  }, [pauseWelcome]);
  useEffect(() => {
    window.addEventListener(SHOW_WALKTHROUGH_EVENT, showWelcome);
    return () => window.removeEventListener(SHOW_WALKTHROUGH_EVENT, showWelcome);
  }, [showWelcome]);
  const openGitGraph = () => {
    setActiveKind("git-graph");
    setOpenPanel("git-graph");
  };
  const closeGitGraph = () => {
    setOpenPanel(null);
    setActiveKind((k) => (k === "git-graph" ? "term" : k));
  };
  const openIssues = () => {
    setActiveKind("issues");
    setOpenPanel("issues");
  };
  /** The pull request workspace (PHASE10B §13). A request, if any, waits
   *  until the workspace takes it. */
  const openPullRequests = (request?: PullRequestRequest) => {
    if (request) requestPullRequests(request);
    setActiveKind("pull-requests");
    setOpenPanel("pull-requests");
  };
  const closePullRequests = () => {
    setOpenPanel((p) => (p === "pull-requests" ? null : p));
    setActiveKind((k) => (k === "pull-requests" ? "term" : k));
  };
  /* A preview's tab shows it; one beside the workspace takes the keyboard. */
  const activatePreview = (id: string) => {
    const preview = getPreviews().find((item) => item.id === id);
    if (!preview) return;
    if (preview.presentation === "side" && isSidePreviewShowing()) {
      requestPreviewAttention(id);
      return;
    }
    setActivePreviewId(id);
    setActiveKind("web");
  };
  const showPreview = (id: string | null) => {
    if (id) activatePreview(id);
    else toast({ title: "Too many previews", message: "Glyph keeps at most 12 previews open. Close one, then try again.", variant: "info" });
  };
  const openPreviewSource = (source: PreviewSource, options?: OpenPreviewOptions) => showPreview(openPreview(source, options));
  /* Utilities (a detected server, Ports) open a quick preview; with no
     address, a start page that loads nothing until an address is chosen. */
  const openBrowser = (target?: string) => {
    if (target) {
      openPreviewSource({ kind: "web", url: target }, { quick: true });
      return;
    }
    const start = getPreviews().find((preview) => preview.source.kind === "start");
    showPreview(start ? start.id : openPreview({ kind: "start" }));
  };
  /* Leaving a preview's tab (closed, or moved beside the workspace) shows
     the tab visited last. */
  const leavePreviewTab = (id: string) => {
    const recent = tabBefore(tabNavRef.current.order, id, tabVisitRank);
    if (recent) tabNavRef.current.activate(recent);
    else setActiveKind("term");
  };
  const closePreviewTab = (id: string) => {
    const showing = activeKind === "web" && activePreviewId === id;
    closePreview(id);
    if (showing) leavePreviewTab(id);
  };
  /* A local page: checked natively first (a regular, previewable file that
     is not hidden, outside Library and not the home folder itself). */
  const openLocalPreview = async (path: string, options?: OpenPreviewOptions) => {
    try {
      const opened = await browserLocalCheck(path);
      const checked = fileUrlPath(opened.url);
      if (checked) openPreviewSource({ kind: "local", path: checked }, options);
    } catch (error) {
      toast({ title: "Glyph did not preview that file", message: String(error).replace(/^Error:\s*/, ""), variant: "warning" });
    }
  };
  const pickLocalPreview = async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const chosen = await open({
      multiple: false,
      directory: false,
      title: "Choose a page to preview",
      filters: [{ name: "Web pages and images", extensions: ["html", "htm", "xhtml", "svg", "png", "jpg", "jpeg", "gif", "webp", "avif", "pdf", "txt"] }],
    });
    if (typeof chosen === "string") await openLocalPreview(chosen);
  };
  /* `husk preview <path|url>`: a web address or a local page opens as a
     quick preview; anything else is explained, never guessed at. */
  const requestPreview = (raw: string) => {
    const request = classifyPreviewRequest(raw, term.home || null);
    if (request.kind === "web") openPreviewSource(request.source, { quick: true });
    else if (request.kind === "local") void openLocalPreview(request.source.path, { quick: true });
    else if (request.kind === "relative") {
      toast({ title: "Use the file’s full path", message: `Glyph cannot tell which folder ${request.shown} is in. Try husk preview "$PWD/${request.shown}".`, variant: "info", duration: 8000 });
    } else {
      toast({ title: "Nothing to preview", message: `Glyph previews web addresses (http and https) and local web pages, not ${request.shown || "that"}.`, variant: "info", duration: 8000 });
    }
  };
  const closeIssues = () => {
    setOpenPanel(null);
    setActiveKind((k) => (k === "issues" ? "term" : k));
  };
  const selectTerm = (id: number) => {
    term.setActiveId(id);
    // Restore SFTP view if this tab has it open
    const tab = term.tabs.find((t) => t.id === id);
    setActiveKind(tab?.sftpOpen ? "sftp" : "term");
  };

  const openSftp = useCallback((host: string) => {
    term.updateTab(term.activeId, (t) => ({ ...t, sftpHost: host, sftpOpen: true }));
    setActiveKind("sftp");
  }, [term]);

  const closeSftp = useCallback(() => {
    term.updateTab(term.activeId, (t) => ({ ...t, sftpOpen: false }));
    setActiveKind((k) => (k === "sftp" ? "term" : k));
  }, [term]);

  const openFile = useCallback((path: string, name: string, sourceHost: string | null = remoteHost) => {
    // Retained local note drafts share Monaco's path namespace with file tabs.
    // Never attach one to a same-named file from a remote host.
    try {
      assertLauncherFileSource([...openFilesRef.current, ...notesDockFilesRef.current], path, sourceHost ?? undefined);
    } catch (error) {
      toast({ title: "File already open from another source", message: String(error), variant: "error" });
      return;
    }
    setOpenFiles((prev) => {
      if (prev.some((f) => f.path === path)) return prev;
      return [...prev, { path, name, remoteHost: sourceHost, pinned: false }];
    });
    setActiveFile(path);
    setActiveKind("file");
  }, [remoteHost]);

  const openLauncherFile = useCallback((path: string, name: string, sourceHost?: string) => {
    assertLauncherFileSource([...openFilesRef.current, ...notesDockFilesRef.current], path, sourceHost);
    // Local workspace/vault searches stay local even when Remotes is selected.
    openFile(path, name, sourceHost ?? null);
  }, [openFile]);

  const openNote = useCallback((path: string, name: string, line?: number, mode?: NotesOpeningMode) => {
    try {
      assertLauncherFileSource(openFilesRef.current, path);
      const openingMode = notesDock.open(path, name, line, mode);
      if (openingMode === "tab") openFile(path, name, null);
      else setActiveKind("term");
    } catch (error) {
      toast({ title: "Could not open note", message: String(error), variant: "error" });
    }
  }, [notesDock.open, openFile]);

  /* Assistant replies can turn a verified workspace-relative `path:line`
     reference into a normal editor navigation. The composer validates the
     reference before emitting this event; App owns the actual editor action so
     the behavior matches Spotlight and file explorer navigation. */
  useEffect(() => {
    const openAiFile = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: string; line?: number }>).detail;
      if (!detail?.path) return;
      const root = getWorkspaceRoot()?.replace(/\/+$/, "");
      /* The event is UI glue, not an authority boundary. Re-checking here keeps
         an arbitrary page script or devtools event from opening a file outside
         the currently open workspace. */
      if (!root || !detail.path.startsWith(`${root}/`)) return;
      const name = detail.path.split("/").pop() || detail.path;
      openFile(detail.path, name);
      if (detail.line && detail.line > 0) {
        window.dispatchEvent(new CustomEvent("husk:reveal-line", { detail: { path: detail.path, line: detail.line } }));
      }
    };
    window.addEventListener("husk:open-ai-file", openAiFile);
    return () => window.removeEventListener("husk:open-ai-file", openAiFile);
  }, [openFile]);

  /* A new local terminal tab in a folder, for example a Git worktree. It
     never types into an existing terminal. */
  useEffect(() => {
    const openTerminalAt = (event: Event) => {
      const cwd = (event as CustomEvent<{ cwd?: unknown }>).detail?.cwd;
      if (typeof cwd !== "string" || !/^(?:\/|[A-Za-z]:[\\/])/.test(cwd) || /[\u0000-\u001f\u007f]/.test(cwd)) return;
      terminalTabsApiRef.current.addTab(cwd);
      setActiveKind("term");
      requestAnimationFrame(() => focusActiveTerminal());
    };
    window.addEventListener("husk:open-terminal-at", openTerminalAt);
    return () => window.removeEventListener("husk:open-terminal-at", openTerminalAt);
  }, []);

  /* Editor navigation (go to definition, references, links in hovers) opens
     local files through a registered function rather than a window event: a
     target may be a library source outside the workspace, and only editor
     code can ask for one. The tab is always local, never the remote host. */
  useEffect(() => registerLocalFileOpener((path, { line, column }) => {
    openFile(path, path.split(/[\\/]/).pop() || path, null);
    window.dispatchEvent(new CustomEvent("husk:reveal-line", { detail: { path, line, column } }));
  }), [openFile]);

  /* Vault capture actions live inside the AI composer, while App owns editor
     navigation and the sidebar. Keep that boundary event-based, and verify the
     requested file still belongs to the configured Vault before opening it. */
  useEffect(() => {
    const openCapturedNote = (event: Event) => {
      const path = (event as CustomEvent<{ path?: string }>).detail?.path?.replace(/\/+$/, "");
      if (!path) return;
      void getNotesDirectory()
        .then((directory) => {
          const root = normalizeWorkspacePath(directory);
          const safePath = resolveWorkspacePath(path, root);
          if (!safePath || safePath === root) return;
          showSidebarView("vault");
          openNote(safePath, safePath.split("/").pop() || safePath);
        })
        .catch((error: unknown) => {
          toast({
            title: "Could not open the Vault note",
            message: error instanceof Error ? error.message : String(error),
            variant: "error",
          });
        });
    };
    window.addEventListener("husk:open-vault-note", openCapturedNote);
    return () => window.removeEventListener("husk:open-vault-note", openCapturedNote);
  }, [openNote, showSidebarView]);

  /* Vault rename/move/delete operations happen in the sidebar, while App owns
     editor tabs. Keep clean open notes attached to their new path and close
     deleted paths instead of leaving a tab that points at a file that no
     longer exists. NotesView refuses to relocate unsaved editor models. */
  useEffect(() => {
    const validateVaultPath = async (path: string) => {
      const root = normalizeWorkspacePath(await getNotesDirectory());
      const normalized = normalizeWorkspacePath(path);
      return isVaultPathWithin(normalized, root) && normalized !== root ? normalized : null;
    };
    const onVaultPathMoved = (event: Event) => {
      const detail = (event as CustomEvent<{ from?: string; to?: string }>).detail;
      if (!detail?.from || !detail.to) return;
      void Promise.all([validateVaultPath(detail.from), validateVaultPath(detail.to)])
        .then(([from, to]) => {
          if (!from || !to) return;
          notesDock.movePath(from, to);
          const next = openFilesRef.current.map((file) => {
            if (!isVaultPathWithin(file.path, from)) return file;
            const path = replaceVaultPath(file.path, from, to);
            return { ...file, path, name: path.split("/").pop() || path };
          });
          openFilesRef.current = next;
          setOpenFiles(next);
          const current = activeFileRef.current;
          if (current && isVaultPathWithin(current, from)) {
            const moved = replaceVaultPath(current, from, to);
            activeFileRef.current = moved;
            setActiveFile(moved);
          }
        })
        .catch(() => {});
    };
    const onVaultPathDeleted = (event: Event) => {
      const requested = (event as CustomEvent<{ path?: string }>).detail?.path;
      if (!requested) return;
      void validateVaultPath(requested)
        .then((path) => {
          if (!path) return;
          notesDock.deletePath(path);
          const next = openFilesRef.current.filter((file) => !isVaultPathWithin(file.path, path));
          openFilesRef.current = next;
          setOpenFiles(next);
          const active = activeFileRef.current;
          if (!active || !isVaultPathWithin(active, path)) return;
          const fallback = next[next.length - 1]?.path ?? null;
          activeFileRef.current = fallback;
          setActiveFile(fallback);
          if (!fallback) setActiveKind("term");
        })
        .catch(() => {});
    };
    window.addEventListener("husk:vault-path-moved", onVaultPathMoved);
    window.addEventListener("husk:vault-path-deleted", onVaultPathDeleted);
    return () => {
      window.removeEventListener("husk:vault-path-moved", onVaultPathMoved);
      window.removeEventListener("husk:vault-path-deleted", onVaultPathDeleted);
    };
  }, [notesDock.movePath, notesDock.deletePath]);

  /* Files can rename or move both local and SSH-backed paths. Keep editor tabs
     attached to the same item, and close tabs whose path was deleted. These
     events include the remote host so identical paths on two machines never
     affect one another. */
  useEffect(() => {
    type ExplorerPathDetail = { from?: string; to?: string; path?: string; remoteHost?: string | null };
    const sameLocation = (file: OpenFile, remoteHost: string | null | undefined) => (
      (file.remoteHost ?? null) === (remoteHost ?? null)
    );
    const onExplorerPathMoved = (event: Event) => {
      const detail = (event as CustomEvent<ExplorerPathDetail>).detail;
      if (!detail?.from || !detail.to) return;
      if (!detail.remoteHost) notesDock.movePath(detail.from, detail.to);
      const next = openFilesRef.current.map((file) => {
        if (!sameLocation(file, detail.remoteHost) || !isExplorerPathWithin(file.path, detail.from!)) return file;
        const path = replaceExplorerPath(file.path, detail.from!, detail.to!);
        return { ...file, path, name: path.split("/").pop() || path };
      });
      openFilesRef.current = next;
      setOpenFiles(next);
      const active = activeFileRef.current;
      const activeFileEntry = active ? openFilesRef.current.find((file) => file.path === active) : undefined;
      if (active && (!activeFileEntry || sameLocation(activeFileEntry, detail.remoteHost)) && isExplorerPathWithin(active, detail.from)) {
        const moved = replaceExplorerPath(active, detail.from, detail.to);
        activeFileRef.current = moved;
        setActiveFile(moved);
      }
    };
    const onExplorerPathDeleted = (event: Event) => {
      const detail = (event as CustomEvent<ExplorerPathDetail>).detail;
      if (!detail?.path) return;
      if (!detail.remoteHost) notesDock.deletePath(detail.path);
      const removedActive = openFilesRef.current.some((file) => (
        file.path === activeFileRef.current
        && sameLocation(file, detail.remoteHost)
        && isExplorerPathWithin(file.path, detail.path!)
      ));
      const next = openFilesRef.current.filter((file) => (
        !sameLocation(file, detail.remoteHost) || !isExplorerPathWithin(file.path, detail.path!)
      ));
      openFilesRef.current = next;
      setOpenFiles(next);
      if (!removedActive) return;
      const fallback = next[next.length - 1]?.path ?? null;
      activeFileRef.current = fallback;
      setActiveFile(fallback);
      if (!fallback) setActiveKind("term");
    };
    window.addEventListener("husk:explorer-path-moved", onExplorerPathMoved);
    window.addEventListener("husk:explorer-path-deleted", onExplorerPathDeleted);
    return () => {
      window.removeEventListener("husk:explorer-path-moved", onExplorerPathMoved);
      window.removeEventListener("husk:explorer-path-deleted", onExplorerPathDeleted);
    };
  }, [notesDock.movePath, notesDock.deletePath]);

  const selectFile = (path: string) => {
    setActiveFile(path);
    setActiveKind("file");
  };

  // ── Launcher (Spotlight): merge static commands with live sources ──
  // Deliberately freeze the reviewed terminal identity for this palette visit.
  // Changes while searching/confirming are rejected, never retargeted silently.
  const launcherTerminalTarget = useMemo(() => paletteOpen
    ? captureLauncherTerminalTarget(term.tabs.find((tab) => tab.id === term.activeId)?.title)
    : null, [paletteOpen]);
  const launcherCtx = useMemo<LauncherCtx>(
    () => ({
      openNote: (path, name) => {
        openNote(path, name);
        showSidebarView("vault");
      },
      pinNote: (path) => pinNote(path),
      unpinNote: (path) => unpinNote(path),
      openFile: (path, name, sourceHost) => openLauncherFile(path, name, sourceHost),
      openFileAtLine: (path, name, line, sourceHost) => {
        openLauncherFile(path, name, sourceHost);
        // EditorArea holds the reveal until the model for `path` is active, so
        // this is safe to fire before the file has finished loading.
        window.dispatchEvent(new CustomEvent("husk:reveal-line", { detail: { path, line } }));
      },
      typeInTerminal: (text) => stageLauncherCommand(launcherTerminalTarget, text),
      terminalTargetLabel: launcherTerminalTarget?.label ?? "No verified terminal target — return to a shell prompt and reopen Cmd+K",
      openDocker: () => setDockerOpen(true),
      openK8s: () => showSidebarView("kubernetes"),
      switchK8sContext: (name) => {
        void browseK8sContext(name)
          .then((accepted) => { if (accepted) showSidebarView("kubernetes"); })
          .catch((e: unknown) =>
            toast({ title: "Could not open Kubernetes context", message: e instanceof Error ? e.message : String(e), variant: "error" }),
          );
      },
      runWorkflow: (wf: Workflow) => {
        requestWorkflowRun(wf);
        showSidebarView("workflows");
      },
      openWorkflows: () => showSidebarView("workflows"),
      openJobs: () => setJobsOpen(true),
      connectRemote: (host) => {
        setActiveSshHost(remoteLabelForHost(host));
        showSidebarView("remotes");
      },
      openBookmarks: () => showSidebarView("bookmarks"),
      selectAiSession: (id) => {
        setActiveSessionId(id);
        openAi();
      },
      askAi: (q) => openBubble(q),
      setQuery: (v) => setPaletteInput(v),
      openFiles: openFiles.map((f) => ({ path: f.path, name: f.name, remoteHost: f.remoteHost ?? undefined })),
    }),
    [showSidebarView, openLauncherFile, openNote, openFiles, openAi, browseK8sContext, launcherTerminalTarget],
  );

  // Fixes saved by the removed "Remember this fix" feature stay reachable,
  // read-only, as workflow drafts to review. Read only while the palette is open.
  const paletteCommands = useMemo(
    () => paletteOpen ? [...commands, ...legacySavedFixCommands()] : commands,
    [commands, paletteOpen],
  );
  const launcherItems = useLauncherItems(paletteOpen, paletteInput, paletteCommands, launcherCtx);

  const removeFileTab = (path: string) => {
    const current = openFilesRef.current;
    const idx = current.findIndex((f) => f.path === path);
    if (idx < 0) return;
    const next = current.filter((f) => f.path !== path);
    openFilesRef.current = next;
    setOpenFiles(next);
    if (activeFileRef.current === path) {
      const fallback = next.length ? next[Math.max(0, idx - 1)].path : null;
      activeFileRef.current = fallback;
      setActiveFile(fallback);
      if (!fallback) setActiveKind("term");
    }
  };
  /* Closing a tab disposes its editor model, so unsaved text asks first. */
  const closeFile = async (path: string) => {
    const file = openFilesRef.current.find((f) => f.path === path);
    if (!file || file.pinned) return; // Cannot close pinned files
    if (await readyToClose(file)) removeFileTab(path);
  };

  /* Close other files / files to the right (the tab's menu): one question
     about unsaved text among them, and nothing closes on Cancel. */
  const closeFileTabs = async (path: string, mode: BulkCloseMode) => {
    const files = stripFiles(openFilesRef.current);
    const targets = bulkCloseTargets(files, files.findIndex((file) => file.path === path), mode);
    if (!targets.length) return;
    const viewing = activeKind === "file";
    const activeBefore = activeFileRef.current;
    // Monaco loads only when a target is marked unsaved, as for one tab.
    const unsavedFiles = targets.some((file) => getFileState(file.path) !== "clean") ? await import("./editor/unsavedFiles") : null;
    const closed = await closeFilesInBulk(targets, {
      unsaved: (target) => unsavedFiles && getFileState(target) !== "clean" ? unsavedFiles.unsavedStateOf(target) : null,
      confirm: confirmUnsavedClose,
      save: (file) => unsavedFiles!.saveEditorFile(file.path, file.remoteHost),
      remove: removeFileTab,
      failed: (file, error) => toast({ title: `Could not save ${file.name}`, message: String(error), variant: "error" }),
    });
    // The current file closed: the tab acted on takes over, shown only if files were.
    if (closed && activeBefore && !openFilesRef.current.some((file) => file.path === activeBefore)) {
      if (viewing) selectFile(path);
      else { activeFileRef.current = path; setActiveFile(path); }
    }
  };
  /* Close other terminals / terminals to the right: asks first when any of
     them runs observed work, saying what the retention window keeps. */
  const closeTerminalTabs = async (id: number, mode: BulkCloseMode) => {
    const tabs = terminalTabsApiRef.current.tabs;
    const targets = bulkCloseTargets(tabs, tabs.findIndex((tab) => tab.id === id), mode);
    const viewing = activeKind === "term" || activeKind === "sftp";
    const activeBefore = terminalTabsApiRef.current.activeId;
    const closed = await closeTerminalsInBulk(targets.map((tab) => ({ id: tab.id, title: tab.title, leaves: leafIds(tab.root) })), {
      work: listTerminalWork,
      retained: () => getClosedTerminals().filter((entry) => entry.live).map((entry) => ({ id: entry.id, title: entry.title, leaves: leafIds(entry.root) })),
      retention: getPrefs().closedTerminalRetention,
      maxLive: MAX_LIVE,
      confirm: requestCloseConfirmation,
      close: (order) => terminalTabsApiRef.current.closeTabs(order),
    });
    // The current terminal closed: the tab acted on takes over, shown only if terminals were.
    if (closed && targets.some((tab) => tab.id === activeBefore)) {
      if (viewing) selectTerm(id);
      else terminalTabsApiRef.current.setActiveId(id);
    }
  };

  const pinFile = (path: string) => {
    setOpenFiles((prev) => {
      const file = prev.find((f) => f.path === path);
      if (!file || file.pinned) return prev;
      const next = prev.filter((f) => f.path !== path);
      const pinnedCount = next.filter((f) => f.pinned).length;
      next.splice(pinnedCount, 0, { ...file, pinned: true });
      return next;
    });
  };

  const unpinFile = (path: string) => {
    setOpenFiles((prev) => {
      const file = prev.find((f) => f.path === path);
      if (!file || !file.pinned) return prev;
      const next = prev.filter((f) => f.path !== path);
      const pinnedCount = next.filter((f) => f.pinned).length;
      next.splice(pinnedCount, 0, { ...file, pinned: false });
      return next;
    });
  };

  const moveFile = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= openFiles.length || toIndex >= openFiles.length) return;
    const next = [...openFiles];
    const [removed] = next.splice(fromIndex, 1);
    const pinnedCount = next.filter((f) => f.pinned).length;
    if (removed.pinned && toIndex > pinnedCount) {
      next.splice(pinnedCount, 0, removed);
    } else if (!removed.pinned && toIndex < pinnedCount) {
      next.splice(pinnedCount, 0, removed);
    } else {
      next.splice(toIndex, 0, removed);
    }
    setOpenFiles(next);
  };

  const activePreview = activeKind === "web" && activePreviewId && previews.some((preview) => preview.id === activePreviewId) ? activePreviewId : null;
  // A preview tab that closed while it showed hands the view back.
  useEffect(() => { if (activeKind === "web" && !activePreview) setActiveKind("term"); }, [activeKind, activePreview]);
  // The showing preview moved beside the workspace: the workspace shows the
  // tab visited before it, with the preview beside it.
  const activeBeside = !!activePreview && sidePreviewShowing && previews.some((preview) => preview.id === activePreview && preview.presentation === "side");
  useEffect(() => {
    if (activeBeside && activePreview) leavePreviewTab(activePreview);
    // leavePreviewTab reads the current tab order through tabNavRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBeside]);
  const active: ActiveTab =
    activeKind === "settings"
      ? { kind: "settings" }
      : activeKind === "file" && activeFile
        ? { kind: "file", path: activeFile }
        : activeKind === "ai"
          ? { kind: "ai" }
          : activePreview
            ? { kind: "preview", id: activePreview }
            : { kind: "term", id: term.activeId };
  const activateTab = (ref: WorkspaceTabRef) => {
    if (ref.kind === "term") selectTerm(ref.id);
    else if (ref.kind === "file") selectFile(ref.path);
    else if (ref.kind === "settings") setActiveKind("settings");
    else if (ref.kind === "preview") activatePreview(ref.id);
    else openAi();
  };
  const currentTab = workspaceActiveRef(active);
  const currentTabKey = currentTab ? workspaceTabKey(currentTab) : null;
  tabNavRef.current = {
    order: workspaceTabOrder({ termTabs: term.tabs, openFiles, settingsOpen, aiOpen, aiPinned: prefs.aiTabPinned, previews }),
    current: currentTab,
    activate: activateTab,
  };
  previewNavRef.current = { request: requestPreview, close: closePreviewTab, activeId: activePreview };
  // The Tab Navigator's recent-tab order. In memory, for this run only.
  useEffect(() => { if (currentTabKey) noteTabVisit(currentTabKey); }, [currentTabKey]);

  /* A terminal takes focus the moment it becomes active, which the open
     Command Center's focus trap refuses; on closing, the palette would return
     focus to the terminal that was active before, now hidden. So after a tab
     switch made from the palette, focus the terminal that is showing. */
  const tabAtPaletteOpen = useRef<string | null>(null);
  useEffect(() => {
    if (paletteOpen) {
      tabAtPaletteOpen.current = currentTabKey;
      return;
    }
    const before = tabAtPaletteOpen.current;
    tabAtPaletteOpen.current = null;
    if (before !== null && before !== currentTabKey && activeKind === "term") requestAnimationFrame(() => focusActiveTerminal());
    // Only the palette closing matters here; the values are this render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteOpen]);

  // Running and unsaved states keep the navigator's rows current while it is
  // open; with the palette closed this subscribes to nothing.
  const navigatorIndicators = useTabIndicators(
    paletteOpen ? term.tabs : NO_TERMINAL_TABS,
    paletteOpen ? openFiles.map((file) => file.path) : NO_PATHS,
  );
  const tabNavigatorRows = useMemo(() => paletteOpen ? tabNavigatorItems({
    order: workspaceTabOrder({ termTabs: term.tabs, openFiles, settingsOpen, aiOpen, aiPinned: prefs.aiTabPinned, previews }),
    current: currentTab,
    terminals: new Map(term.tabs.map((tab) => [tab.id, tab])),
    files: new Map(openFiles.map((file) => [file.path, file])),
    home: term.home,
    workspace: welcomeWorkspacePath || null,
    status: getTerminalStatus,
    unsaved: (path) => navigatorIndicators.unsaved.get(path) ?? null,
    head: observedHeadFor,
    visit: tabVisitRank,
    activate: (ref) => tabNavRef.current.activate(ref),
    task: (tabId) => terminalTask(tabId, loadConfig().providerId),
    previews: new Map(previews.map((preview) => [preview.id, {
      title: preview.title,
      address: preview.source.kind === "web" ? withoutCredentials(preview.source.url) : preview.source.kind === "local" ? preview.source.path : null,
      local: preview.source.kind === "local",
      quick: preview.quick,
      presentation: preview.presentation,
    }])),
  }) : [],
  // currentTab is derived from currentTabKey, which is listed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [paletteOpen, term.tabs, term.home, openFiles, previews, settingsOpen, aiOpen, prefs.aiTabPinned, currentTabKey, welcomeWorkspacePath, navigatorIndicators]);
  const paletteRows = useMemo(
    () => tabNavigatorRows.length ? [...launcherItems, ...tabNavigatorRows] : launcherItems,
    [launcherItems, tabNavigatorRows],
  );

  /* A sidebar destination chosen on Home goes back to the workspace with
     that view showing. Settings hides the sidebar, so from there it goes to
     the terminal instead. */
  const leaveHomeTo = (view: SidebarViewId) => {
    if (homeReturnRef.current === "settings") showTerminal();
    else leaveHome();
    showSidebarView(view);
  };
  const homeActions: HomeActions = {
    onReturn: leaveHome,
    onNewTerminal: () => { term.addTab(); showTerminal(); },
    onOpenFolder: async () => {
      const path = await pickWorkspaceFolder();
      if (path) showTerminal();
      return !!path;
    },
    onOpenCommandCenter: () => setPaletteOpen(true),
    onAskGlyph: openAi,
    onOpenWorkspace: (path) => { setWorkspaceRoot(path); term.addTab(path); showTerminal(); },
    onSelectPane: (tabId, leafId) => { term.setActiveId(tabId); term.focusLeaf(tabId, leafId); showTerminal(); },
    onReopenClosed: (id) => { setActiveKind("term"); term.reopenClosed(id); },
    onOpenConversation: (id) => { setActiveSessionId(id); openAi(); },
    onOpenNote: (path) => openNote(path, path.split(/[\\/]/).pop() || path),
    onOpenWorkflows: () => leaveHomeTo("workflows"),
    onOpenRemote: (host) => { if (host) setActiveSshHost(remoteLabelForHost(host)); leaveHomeTo("remotes"); },
    onOpenSourceControl: () => leaveHomeTo("source-control"),
    onChangeStartup: () => openSettingsTo("config", "openAtStartup"),
    onShowWalkthrough: showWelcome,
  };

  return (
    <TooltipProvider>
      <div className="precision-app relative isolate flex h-screen flex-col overflow-hidden text-foreground" data-focus-mode={focusMode ? "" : undefined}
        data-wallpaper={bgDataUrl && appearance.theme === "dark" ? "" : undefined}>
        {/* The isolated root keeps this negative layer behind Husk's surfaces
            without letting it fall behind the opaque document canvas. */}
        {bgDataUrl && (
          <>
            <img
              src={bgDataUrl}
              alt=""
              decoding="async"
              onLoad={wallpaper.onLoad}
              onError={wallpaper.onError}
              className={`pointer-events-none fixed inset-0 size-full ${
                appearance.background.fit === "contain" ? "object-contain" : "object-cover"
              }`}
              style={{
                zIndex: -2,
                opacity: appearance.background.opacity / 100,
                filter: `blur(${appearance.background.blur}px)`,
              }}
            />
          </>
        )}

        <AppHeader
          onOpenSearch={() => setPaletteOpen(true)}
          onOpenAi={openAi}
          aiEnabled={prefs.aiEnabled}
          activeKind={activeKind}
          sidebarOpen={sidebarShown}
          onToggleSidebar={toggleSidebar}
          context={headerContext(activeKind, activeFile, remoteHost)}
        />

        {/* The context menus in the workspace end with the Command Center; the
            dialogs outside <main> keep their own focus and offer none. */}
        <CommandCenterContext.Provider value={openCommandCenter}>
        <main className="precision-workspace zoom-content relative flex min-h-0 flex-1 overflow-hidden">
          <SidebarHost
            onOpenSettings={openSettings}
            settingsActive={activeKind === "settings"}
            onOpenHome={openHome}
            homeActive={activeKind === "home"}
            homeContext={homeOpen ? <HomeSidebarContext {...homeActions} /> : null}
            onSelectViewFromHome={leaveHomeTo}
            compact={compactWorkspace}
            onCloseSidebar={() => setExplorerOpen(false)}
            explorerOpen={sidebarShown}
            explorerWidth={explorerWidth}
            sidebarView={sidebarView}
            prefs={prefs}
            bgDataUrl={bgDataUrl}
            activeFile={activeFile}
            remoteHost={remoteHost}
            openFile={openFile}
            openLocalFile={openLauncherFile}
            openNote={openNote}
            openGitGraph={openGitGraph}
            openIssues={openIssues}
            openPullRequests={openPullRequests}
            openSftp={openSftp}
            openTotp={() => setTotpOpen(true)}
            openBrowser={openBrowser}
            setSelectedK8sResource={setSelectedK8sResource}
            selectedK8sResource={selectedK8sResource}
            lastK8sResource={lastK8sResource}
            k8sBrowseRequest={k8sBrowseRequest}
            onK8sBrowseSelectionChange={cancelK8sBrowseRequest}
            setSelectedDockerResource={setSelectedDockerResource}
            persistSidebarView={persistSidebarView}
            cycleSidebarView={cycleSidebarView}
            setExplorerWidth={setExplorerWidth}
            persistSidebarWidth={persistSidebarWidth}
            sidebarMinWidth={SIDEBAR_MIN_WIDTH}
            sidebarMaxWidth={SIDEBAR_MAX_WIDTH}
            typeInActiveTerminal={typeInActiveTerminal}
          />
          {/* Moving chrome never replaces the persistent terminal/editor layers. */}
          <WorkflowWorkspace editorVisible={sidebarShown && !focusMode && sidebarView === "workflows"} onRevealEditor={() => showSidebarView("workflows")}><div
            className="precision-content relative flex min-h-0 min-w-0 flex-1 flex-col"
          >
            {/* Home covers the tabs and panels without unmounting them: shells
                keep running, unseen and out of the keyboard's reach. */}
            <div className="contents" style={homeOpen ? { visibility: "hidden" } : undefined} inert={homeOpen || undefined}>
            <div className="workspace-tab-cap">
            <TabBar
              termTabs={term.tabs}
              openFiles={openFiles}
              active={active}
              onSelectTerm={selectTerm}
              onSelectFile={selectFile}
              onCloseTerm={term.closeTab}
              onCloseFile={closeFile}
              onNewTerm={() => { term.addTab(); setActiveKind("term"); }}
              onRenameTerm={term.renameTab}
              onSetTabColor={term.setTabColor}
              onPinTerm={term.pinTab}
              onUnpinTerm={term.unpinTab}
              onPinFile={pinFile}
              onUnpinFile={unpinFile}
              onMoveTerm={term.moveTab}
              onMoveFile={moveFile}
              settingsOpen={settingsOpen}
              onSelectSettings={() => setActiveKind("settings")}
              onCloseSettings={closeSettings}
              onSelectAi={openAi}
              onCloseAi={closeAi}
              aiOpen={aiOpen}
              onPinAi={() => setPrefs({ aiTabPinned: true })}
              onUnpinAi={() => setPrefs({ aiTabPinned: false })}
              onSetAiTabColor={(color) => setPrefs({ aiTabColor: color })}
              aiPinned={prefs.aiTabPinned}
              aiColor={prefs.aiTabColor}
              animationsEnabled={prefs.animationsEnabled}
              onShowAllTabs={() => showAllTabs()}
              onCloseTerms={closeTerminalTabs}
              onCloseFiles={closeFileTabs}
              onOpenTermHistory={openTerminalHistory}
              paneControls={paneControls}
              focusMode={focusMode}
              focusNavigatorOpen={paletteOpen && parseQuery(paletteInput).kind === "tab"}
              onExitFocus={toggleFocusMode}
              focusReviewCount={pendingReviews}
              onFocusReview={reviewFromFocus}
              previews={previews}
              onSelectPreview={activatePreview}
              onClosePreview={closePreviewTab}
            />
            </div>
            {activeKind === "file" && activeFile && (
              <div className="precision-file-path">
                <PathBar activeFile={activeFile} />
              </div>
            )}
          <WorkspacePanels
            term={term}
            activeKind={activeKind}
            selectedK8sResource={selectedK8sResource}
            setSelectedK8sResource={setSelectedK8sResource}
            selectedDockerResource={selectedDockerResource}
            setSelectedDockerResource={setSelectedDockerResource}
            prefs={prefs}
            bgDataUrl={bgDataUrl}
            openFiles={openFiles}
            activeFile={activeFile}
            notesDock={notesDock}
            onOpenNote={openNote}
            contextSlot={contextSlot}
            openFilePaths={localOpenPaths}
            onOpenFile={(path, name) => openFile(path, name, null)}
            settingsOpen={settingsOpen}
            openPanel={openPanel}
            closeSettings={() => { void closeSettings(true); }}
            closeGitGraph={closeGitGraph}
            closeIssues={closeIssues}
            closePullRequests={closePullRequests}
            closeSftp={closeSftp}
            onOpenBrowser={openBrowser}
            previews={previews}
            activePreviewId={activePreview}
            onOpenPreview={openPreviewSource}
            onClosePreview={closePreviewTab}
            onSidePreviewShowing={setSidePreviewShowing}
            onOpenSourceControl={() => showSidebarView("source-control")}
            onDockChat={(route, kind) => {
              const original = term.tabs.find(tab => tabSessionId(tab.id) === route);
              if (original) term.setActiveId(original.id);
              setActiveKind(kind);
            }}
            onOpenAi={openAi}
            onReturnFromAi={returnFromAi}
            onCloseAi={closeAi}
            chromeOccluded={welcomeOpen || homeOpen || paletteOpen || !!workflowCapture || (compactWorkspace && explorerOpen && !focusMode)}
            focusMode={focusMode}
            onExitFocus={leaveFocusMode}
            onToggleFocus={toggleFocusMode}
          />
            </div>
            {homeOpen && (
              <HomeView
                tabs={term.tabs}
                closed={closedTerminals}
                contextInSidebar={sidebarShown && !compactWorkspace}
                {...homeActions}
              />
            )}
          </div><div ref={setContextSlot} className="precision-context-slot" style={{ display: "contents" }} /></WorkflowWorkspace>
        </main>
        </CommandCenterContext.Provider>
        <WorkspaceFooter
          activeKind={activeKind}
          activeLeafId={term.tabs.find((tab) => tab.id === term.activeId)?.focused ?? null}
          onSendToTerminal={typeInActiveTerminal}
          onOpenSourceControl={() => showSidebarView("source-control")}
          onExplainError={prefs.aiEnabled ? explainLastError : undefined}
        />
        {workflowCapture && <Suspense fallback={null}><WorkflowCapture /></Suspense>}

        <QuitConfirmDialog />
        <CloseTabsDialog />
        <UnsavedCloseDialog />
        <DialogHost
          aiEnabled={prefs.aiEnabled}
          welcomeOpen={welcomeOpen}
          welcomeWorkspacePath={welcomeWorkspacePath || undefined}
          onWelcomeOpenFolder={openWalkthroughFolder}
          onWelcomeFinish={finishWalkthrough}
          onWelcomeSkip={skipWalkthrough}
          onWelcomeOpenSettings={leaveWalkthroughForSettings}
          gitHistoryOpen={gitHistoryOpen}
          setGitHistoryOpen={setGitHistoryOpen}
          shortcutsOpen={shortcutsOpen}
          setShortcutsOpen={setShortcutsOpen}
          totpOpen={totpOpen}
          setTotpOpen={setTotpOpen}
          jobsOpen={jobsOpen}
          setJobsOpen={setJobsOpen}
          onReopenClosedTerminal={(id) => { setJobsOpen(false); setActiveKind("term"); terminalTabsApiRef.current.reopenClosed(id); }}
          suggestOpen={suggestOpen}
          setSuggestOpen={setSuggestOpen}
          explainCtx={explainCtx}
          setExplainCtx={setExplainCtx}
          dockerOpen={dockerOpen}
          setDockerOpen={setDockerOpen}
          githubOpen={githubOpen}
          setGithubOpen={setGithubOpen}
          toolsOpen={toolsOpen}
          setToolsOpen={setToolsOpen}
          diffOpen={diffOpen}
          setDiffOpen={setDiffOpen}
          diffPaths={diffPaths}
          cloudSyncOpen={cloudSyncOpen}
          setCloudSyncOpen={setCloudSyncOpen}
          paletteOpen={paletteOpen}
          setPaletteOpen={setPaletteOpen}
          paletteInput={paletteInput}
          setPaletteInput={setPaletteInput}
          paletteSeed={paletteSeed}
          paletteAnchored={focusMode}
          commands={paletteRows}
          clipboardOpen={clipboardOpen}
          setClipboardOpen={setClipboardOpen}
        />
        <ToastContainer />
      </div>
    </TooltipProvider>
  );
}

export default App;
