import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ITheme } from "@xterm/xterm";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  getPromptPosition,
  isCommandRunning,
  getActiveTerminalDraft,
  type CommandRun,
} from "./ai/terminalContext";
import { getShellHistory, mergeShellHistory, type HistoryRow } from "./shellHistory";
import { usePrefs } from "./settings/preferences";
import { buildTerminalTheme } from "./styles/terminalTheme";
import { useExitPresence } from "./styles/useExitPresence";
import { captureTerminalTarget } from "./ai/terminalTarget";
import type { ScreenAiSelection } from "./ai/ScreenAiPopover";
import { captureScreenCommandTarget, stageScreenCommand, type ScreenCommandTarget } from "./terminal/stageScreenCommand";
import { TerminalSelectionActions, type TerminalSelectionSnapshot } from "./terminal/TerminalSelectionActions";
import { TerminalSessionNotice } from "./terminal/TerminalSessionNotice";
import { TerminalWelcome } from "./terminal/TerminalWelcome";
import { TerminalNavigation } from "./terminal/TerminalNavigation";
import { dismissTerminalWelcome } from "./terminal/terminalWelcomeState";
import { useAutocomplete } from "./terminal/useAutocomplete";
import { AutocompleteBar } from "./terminal/AutocompleteBar";
import {
  createSession,
  attachSession,
  detachSession,
  setSessionVisible,
  setSessionFocused,
  setSessionActive,
  getSessionHandle,
  setSessionCallbacks,
  registerTerminalLogsOpener,
  getSessionStatus,
  subscribeSessionStatus,
  checkSessionHealth,
  restartSession,
  type TerminalHandle,
} from "./terminal/registry";
import type { TerminalCheckpoint } from "./terminalPanes";
import { AiNoteCaptureMenu, type AiNoteCaptureTarget } from "./notes/AiNoteCaptureMenu";
import { createAiNote } from "./notes/aiCapture";
import { showVaultCaptureToast } from "./notes/captureToast";
import { formatTerminalRun, formatTerminalSelection } from "./notes/terminalCapture";
import { toast } from "./toast";
import { copyMenuText } from "./components/copyMenuText";
import { HuskContextMenuShortcut } from "./components/HuskContextMenu";
import { useMenuPosition } from "./components/useMenuPosition";
import { commandCenterShortcut, historyShortcut, useOpenCommandCenter } from "./shell/menuShortcuts";
import { clearMenuTypeahead, createMenuTypeahead, handleMenuKey } from "./components/menuNavigation";
import { AppearanceMenuTrigger, AppearanceSubmenu } from "./terminal/TerminalAppearanceMenu";
import { requestWorkflowCapture } from "./workflows/captureRequest";
import { captureSavedCommand } from "./workflows/savedCommandCapture";
import "@xterm/xterm/css/xterm.css";

const ScreenAiPopover = lazy(() => import("./ai/ScreenAiPopover").then((module) => ({ default: module.ScreenAiPopover })));
const TerminalHistoryPanel = lazy(() => import("./TerminalHistory").then((module) => ({ default: module.TerminalHistoryPanel })));
let screenSelectionSequence = 0;

function synchronizeTerminalTheme(term: ReturnType<TerminalHandle["getTerm"]>, theme: ITheme): void {
  if (!term) return;
  const current = term.options.theme;
  // Reusing a registry session must not keep its old renderer colours after
  // the surrounding React surface has updated (including a development hot
  // refresh). Avoid resetting xterm's palette on unrelated view renders.
  for (const key in theme) {
    if (current?.[key as keyof ITheme] !== theme[key as keyof ITheme]) {
      term.options.theme = theme;
      break;
    }
  }
}

/** A single xterm.js terminal backed by a Rust PTY session.
 *  Terminal lifecycle is managed by the registry; this component only
 *  handles DOM attachment and UI overlays (search, history, menu, autocomplete). */
export function TerminalView({
  leafId,
  active = true,
  visible = active,
  initialCwd,
  checkpoint,
  restored = false,
  historyKey,
  onSplit,
  onClose,
  canClose = false,
  maximized,
  onToggleMaximize,
  onMoveToTab,
  onFocus,
  onOpenLogs,
  onCwd,
  onCommandComplete,
  onFocusDirection: _onFocusDirection,
}: {
  leafId: number;
  /** The focused terminal: keyboard focus, the active-terminal readers. */
  active?: boolean;
  /** On screen, which every pane of the shown tab is, focused or not. It
   *  gates fitting, so an unfocused split pane still follows its size. */
  visible?: boolean;
  initialCwd?: string;
  checkpoint?: TerminalCheckpoint;
  restored?: boolean;
  historyKey?: string;
  onSplit?: (dir: "row" | "col") => void;
  onClose?: () => void;
  canClose?: boolean;
  maximized?: boolean;
  onToggleMaximize?: () => void;
  onMoveToTab?: () => void;
  onFocus?: () => void;
  onOpenLogs?: (leafId: number) => void;
  onCwd?: (cwd: string) => void;
  onCommandComplete?: (run: { command: string; cwd: string; exitCode: number | null; at: number }) => void;
  onFocusDirection?: (dir: "left" | "right" | "up" | "down") => void;
}) {
  void _onFocusDirection; // used by parent key handler, not directly here
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<TerminalHandle | null>(null);
  /* `initialCwd` is a launch seed, not live terminal state. OSC 7 updates the
     persisted pane cwd after every `cd`; treating that update as an effect
     dependency detached and reattached the running xterm at each directory
     change. Keep the value from this leaf's first render instead. */
  const initialCwdRef = useRef(initialCwd);
  const restoredRef = useRef(restored);
  const historyKeyRef = useRef(historyKey);
  const [sessionReady, setSessionReady] = useState(false);
  const sessionStatus = useSyncExternalStore(
    (listener) => subscribeSessionStatus(leafId, listener),
    () => getSessionStatus(leafId),
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyPresent = useExitPresence(historyOpen);
  const historyGenerationRef = useRef(0);
  /* xterm's native key handler is registered once per terminal session. Keep
     these values in refs so it immediately sees an overlay opened by that
     same native key event, rather than a stale render's state value. */
  const searchOpenRef = useRef(false);
  const historyOpenRef = useRef(false);
  const [historyEntries, setHistoryEntries] = useState<string[]>([]);
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const historyTargetRef = useRef<ScreenCommandTarget | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoadError, setHistoryLoadError] = useState<string | null>(null);
  const historyRequestRef = useRef(0);
  const historyPtyRef = useRef<number | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    selectedText: string;
    exactSelectedText: string;
    recentRun: CommandRun | null;
    draft: string;
  } | null>(null);
  const prefs = usePrefs();
  const openCommandCenter = useOpenCommandCenter();
  const terminalTheme = useMemo(
    () => buildTerminalTheme(prefs.terminalTheme, prefs.theme === "dark", prefs.background?.enabled, prefs.accentColor, prefs.darkTheme),
    [prefs.terminalTheme, prefs.theme, prefs.background?.enabled, prefs.accentColor, prefs.darkTheme],
  );
  const terminalThemeRef = useRef(terminalTheme);
  terminalThemeRef.current = terminalTheme;
  const [screenSelection, setScreenSelection] = useState<{ selection: ScreenAiSelection; target: ScreenCommandTarget | null } | null>(null);
  const screenOpenRef = useRef(false);
  const [noteCaptureTarget, setNoteCaptureTarget] = useState<AiNoteCaptureTarget | null>(null);
  const [restoreNoticeOpen, setRestoreNoticeOpen] = useState(restored);
  useEffect(() => {
    if (!restoreNoticeOpen || sessionStatus.state !== "ready") return;
    const timer = window.setTimeout(() => setRestoreNoticeOpen(false), 5000);
    return () => window.clearTimeout(timer);
  }, [restoreNoticeOpen, sessionStatus.state]);
  const hostRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLElement | null>(null);
  const mouseDownOnOverlayRef = useRef(false);
  const navigationBusyRef = useRef(false);
  const [navigationBusy, setNavigationBusy] = useState(false);
  const [navigationFocusRequested, setNavigationFocusRequested] = useState(false);
  const onNavigationBusyChange = useCallback((busy: boolean) => {
    navigationBusyRef.current = busy;
    setNavigationBusy(busy);
  }, []);
  const openNavigation = useCallback(() => {
    // Like Find/History, own subsequent keys before the overlay focus commits.
    navigationBusyRef.current = true;
    setNavigationBusy(true);
    setNavigationFocusRequested(true);
  }, []);
  const returnFromNavigation = useCallback(() => {
    navigationBusyRef.current = false;
    setNavigationBusy(false);
    handleRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!navigationFocusRequested) return;
    // Closing the context menu first reactivates the controller. Wait for its
    // subscribed overlay to commit before looking up the keyboard target.
    const frame = requestAnimationFrame(() => {
      setNavigationFocusRequested(false);
      if (active && !menu && !historyOpen && !searchOpen && !screenSelection && !noteCaptureTarget) {
        const rail = hostRef.current?.querySelector<HTMLInputElement>(".terminal-navigation input[type=range]");
        if (rail) { rail.focus(); return; }
      }
      onNavigationBusyChange(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [navigationFocusRequested, active, menu, historyOpen, searchOpen, screenSelection, noteCaptureTarget, onNavigationBusyChange]);

  const openSearch = useCallback((initialQuery?: string) => {
    // The native xterm key handler runs before React commits the search field.
    // Block any following keystroke from reaching the shell in that interval.
    searchOpenRef.current = true;
    setSearchOpen(true);
    if (initialQuery !== undefined) setQuery(initialQuery);
  }, []);

  const closeSearch = useCallback((restoreFocus = true) => {
    searchOpenRef.current = false;
    setSearchOpen(false);
    setQuery("");
    handleRef.current?.clearSearch();
    if (restoreFocus) handleRef.current?.focus();
  }, []);

  /* The global launcher resolves this opener from the focused leaf; the shared
     workspace Inspector owns the visible Logs panel, not this xterm surface. */
  useEffect(() => registerTerminalLogsOpener(leafId, () => onOpenLogs?.(leafId)), [leafId, onOpenLogs]);

  // ── Create session on mount (registry handles terminal + PTY) ────────────
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        await createSession(leafId, initialCwdRef.current, { key: historyKeyRef.current, restored: restoredRef.current });
        if (restoredRef.current) dismissTerminalWelcome(leafId);
        if (cancelled) return;

        const container = containerRef.current;
        if (!container) {
          console.error("[husk] Terminal container not found for leaf", leafId);
          return;
        }

        attachSession(leafId, container);
        handleRef.current = getSessionHandle(leafId);

        // Get screen element for click-to-position
        const term = handleRef.current?.getTerm();
        synchronizeTerminalTheme(term ?? null, terminalThemeRef.current);
        if (term?.element) {
          screenRef.current = term.element.querySelector(".xterm-screen") as HTMLElement | null;
        }
        /* Active/focus effects can run before the asynchronous PTY/session is
           registered. Trigger them again now so a freshly opened terminal is
           never left visible but disconnected from keyboard focus. */
        setSessionReady(true);
        console.log("[husk] Terminal session created for leaf", leafId);
      } catch (e) {
        console.error("[husk] Failed to create terminal session:", e);
      }
    })();

    return () => {
      cancelled = true;
      detachSession(leafId);
      handleRef.current = null;
    };
  }, [leafId]);

  useEffect(() => {
    // Read the live instance rather than only watching preference keys. A
    // parked/remounted session can outlive the code that built its theme.
    synchronizeTerminalTheme(handleRef.current?.getTerm() ?? null, terminalTheme);
  });

  // ── Track visibility / focus / active state ───────────────────────────────
  useEffect(() => {
    if (!sessionReady) return;
    setSessionVisible(leafId, visible);
  }, [leafId, visible, sessionReady]);

  // Layout updates replace the parent callbacks without changing the active
  // terminal. Only an actual activation should move DOM focus; otherwise a
  // keyboard resize would steal focus from its separator after every step.
  useEffect(() => {
    if (!sessionReady) return;
    setSessionFocused(leafId, active);
    setSessionActive(leafId, active);
  }, [leafId, active, sessionReady]);

  // True while the user is cycling shell history with arrow keys; used to
  // suppress the autocomplete dropdown so it doesn't block history navigation.
  const historyNavigatingRef = useRef(false);
  const historyNavTimerRef = useRef<number>(0);

  useEffect(() => {
    if (!sessionReady) return;
    if (active) {
      setSessionCallbacks(leafId, {
        onCwd,
        onCommandComplete,
        onFocus: () => onFocus?.(),
        onData: () => {
          // Don't trigger autocomplete if the user is cycling shell history;
          // the shell recalled command would otherwise open the dropdown and
          // block further Up arrow presses.
          if (!historyNavigatingRef.current) {
            scheduleAutoRef.current();
          }
        },
        onSplit: (dir) => onSplit?.(dir),
        onFocusDirection: (dir) => _onFocusDirection?.(dir),
        onHistoryOpen: () => openHistory(),
        onSearchOpen: openSearch,
        onNavigationOpen: openNavigation,
        onKey: (e) => {
          // An HTML overlay owns input while it is open. Returning false here
          // prevents xterm from receiving keystrokes during the small window
          // before React has committed the state update and moved DOM focus.
          // Cancel every phase: otherwise a later native keypress can bypass a
          // blocked keydown and send a character to the shell before focus moves.
          if (historyOpenRef.current || searchOpenRef.current || screenOpenRef.current || navigationBusyRef.current) {
            e.preventDefault();
            e.stopPropagation();
            return false;
          }
          if (e.type !== "keydown") return undefined;

          const isHistoryArrow = e.key === "ArrowUp" || e.key === "ArrowDown";
          if (autoStateRef.current.visible && isHistoryArrow) {
            // The visible menu explicitly advertises arrow navigation. Keep the
            // event out of the shell so it cannot recall a history entry while
            // the user is choosing a completion. Esc dismisses the menu and
            // restores the shell's usual ↑/↓ history behaviour.
            e.preventDefault();
            e.stopPropagation();
            navigateAutoRef.current(e.key === "ArrowUp" ? -1 : 1);
            return false;
          }

          if (isHistoryArrow) {
            // Mark that the user is navigating shell history. Suppress
            // autocomplete for a short window so the dropdown doesn't open
            // from the recalled command.
            historyNavigatingRef.current = true;
            window.clearTimeout(historyNavTimerRef.current);
            historyNavTimerRef.current = window.setTimeout(() => {
              historyNavigatingRef.current = false;
            }, 300);

            // While arrow keys are for shell history, dismiss any open dropdown
            // and let the shell handle the key.
            if (autoStateRef.current.visible) {
              dismissAutoRef.current();
            }
            return undefined;
          }

          if (!autoStateRef.current.visible) return undefined;
          if (e.key === "Tab") {
            e.preventDefault();
            acceptAutoRef.current();
            return false;
          }
          if (e.key === "Enter" || e.key === "Return") {
            // Dismiss the autocomplete panel and let Enter run the typed command.
            // Tab is the dedicated accept shortcut; Enter should not silently
            // replace the user's input with the first suggestion.
            e.preventDefault();
            dismissAutoRef.current();
            return true;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            dismissAutoRef.current();
            return false;
          }
          return undefined;
        },
      });
    }
  }, [leafId, active, onFocus, onCwd, onCommandComplete, onSplit, _onFocusDirection, sessionReady, openSearch, openNavigation]);

  useEffect(() => {
    if (!active || !prefs.aiEnabled) { setScreenSelection(null); screenOpenRef.current = false; }
    if (!active) {
      setHistoryOpen(false);
      historyOpenRef.current = false;
      historyRequestRef.current++;
      // A hidden tab must not keep rejecting keys when it becomes active again.
      // Do not restore focus here: another tab or an editor now owns it.
      if (searchOpenRef.current) closeSearch(false);
    }
  }, [active, prefs.aiEnabled, closeSearch]);

  // ── Autocomplete ──────────────────────────────────────────────────────────
  const {
    state: autoState,
    stateRef: autoStateRef,
    scheduleCheck: scheduleAutoCheck,
    accept: acceptAuto,
    navigate: navigateAuto,
    dismiss: dismissAuto,
  } = useAutocomplete(handleRef);

  const scheduleAutoRef = useRef(scheduleAutoCheck);
  const acceptAutoRef = useRef(acceptAuto);
  const navigateAutoRef = useRef(navigateAuto);
  const dismissAutoRef = useRef(dismissAuto);
  useEffect(() => {
    scheduleAutoRef.current = scheduleAutoCheck;
    acceptAutoRef.current = acceptAuto;
    navigateAutoRef.current = navigateAuto;
    dismissAutoRef.current = dismissAuto;
  });

  // ── Search ────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!searchOpen || !query) return;
    handleRef.current?.search(query);
  }, [query, searchOpen]);

  // ── History ───────────────────────────────────────────────────────────────
  useEffect(() => () => {
    historyRequestRef.current++;
    historyOpenRef.current = false;
  }, [leafId]);

  useEffect(() => {
    if (historyOpenRef.current && historyPtyRef.current !== getSessionHandle(leafId)?.getPtyId()) {
      historyRequestRef.current++;
      historyOpenRef.current = false;
      setHistoryOpen(false);
      setHistoryLoading(false);
    }
  }, [leafId, sessionStatus]);

  const selectHistory = async (command: string): Promise<void> => {
    const target = historyTargetRef.current;
    await stageScreenCommand(leafId, target, command);
    // An older write must not close a picker reopened for a new target.
    if (historyTargetRef.current !== target) return;
    historyRequestRef.current++;
    historyOpenRef.current = false;
    setHistoryOpen(false);
  };

  const loadHistory = () => {
    const request = ++historyRequestRef.current;
    const ptyId = getSessionHandle(leafId)?.getPtyId() ?? null;
    historyPtyRef.current = ptyId;
    const liveRows = () => getSessionHandle(leafId)?.getRecentHistory?.() ?? [];
    const publish = (rows: HistoryRow[]) => {
      setHistoryEntries(rows.map((row) => row.command));
      setHistoryRows(rows);
    };
    const current = () => historyOpenRef.current && historyRequestRef.current === request
      && (getSessionHandle(leafId)?.getPtyId() ?? null) === ptyId;
    publish(liveRows());
    setHistoryLoading(true);
    setHistoryLoadError(null);
    void getShellHistory()
      .then((rows) => { if (current()) publish(mergeShellHistory(liveRows(), rows)); })
      .catch(() => {
        if (!current()) return;
        publish(liveRows());
        setHistoryLoadError("Could not read saved shell history. Commands observed in this terminal are still available.");
      })
      .finally(() => { if (current()) setHistoryLoading(false); });
  };

  const openHistory = () => {
    historyGenerationRef.current++;
    historyTargetRef.current = captureScreenCommandTarget(leafId);
    // Keep the buffer and prompt marker intact. Clearing xterm does not clear
    // readline input and would make subsequent empty-prompt checks unreliable.
    // Set the ref before React renders the picker. Otherwise a fast next
    // keystroke can still reach xterm and appear behind the history popup.
    historyOpenRef.current = true;
    setHistoryOpen(true);
    loadHistory();
  };

  // ── Context menu ──────────────────────────────────────────────────────────
  const menuCopy = () => {
    const sel = menu?.exactSelectedText || handleRef.current?.getSelection();
    setMenu(null);
    if (sel) void writeText(sel);
    handleRef.current?.clearSelection();
  };
  const menuPaste = () => {
    setMenu(null);
    void readText()
      .then((t) => {
        if (t) handleRef.current?.paste(t);
        handleRef.current?.focus();
      })
      .catch(() => {});
  };

  const saveTerminalSelection = (text?: string) => {
    const selectedText = (text ?? menu?.selectedText)?.trim() || "";
    if (!selectedText) return;
    const capture = formatTerminalSelection(selectedText);
    setMenu(null);
    void createAiNote(capture.content, {
      kind: "selection",
      source: "husk-terminal",
      title: capture.title,
    })
      .then((result) => showVaultCaptureToast(result, "Saved"))
      .catch((error) => toast({
        title: "Could not save terminal selection",
        message: error instanceof Error ? error.message : String(error),
        variant: "error",
      }));
  };

  const appendTerminalSelection = () => {
    const selectedText = menu?.selectedText.trim() || "";
    if (!selectedText || !menu) return;
    const capture = formatTerminalSelection(selectedText);
    const appendContent = capture.content.replace(/^## Terminal selection\n\n/, "");
    setNoteCaptureTarget({
      x: menu.x,
      y: menu.y,
      content: appendContent,
      selectedText: appendContent,
      source: "husk-terminal",
      captureTitle: capture.title,
    });
    setMenu(null);
  };

  const saveRecentTerminalRun = () => {
    const run = menu?.recentRun;
    if (!run) return;
    const capture = formatTerminalRun(run);
    setMenu(null);
    void createAiNote(capture.content, {
      kind: "commands",
      source: "husk-terminal",
      title: capture.title,
    })
      .then((result) => showVaultCaptureToast(result, "Saved"))
      .catch((error) => toast({
        title: "Could not save recent command",
        message: error instanceof Error ? error.message : String(error),
        variant: "error",
      }));
  };

  const openScreenAction = (kind: ScreenAiSelection["kind"], snapshot?: TerminalSelectionSnapshot) => {
    if (!menu && !snapshot) return;
    const text = snapshot?.text ?? (kind === "peek" ? menu!.selectedText : menu!.selectedText || menu!.draft);
    if (!text.trim()) return;
    const target = captureTerminalTarget();
    if (target.ptyId == null || target.ptyId !== handleRef.current?.getPtyId()) {
      toast({ title: "Focus this terminal first", message: "Then select the text and try again.", variant: "info" });
      setMenu(null); return;
    }
    screenOpenRef.current = true;
    const stagedTarget = captureScreenCommandTarget(leafId);
    setScreenSelection({ selection: {
      id: ++screenSelectionSequence, kind, text,
      source: stagedTarget ? `${stagedTarget.isRemote ? stagedTarget.host || "SSH" : "Terminal"} · ${stagedTarget.cwd}` : "Unverified terminal scope",
      reviewScope: stagedTarget ? { cwd: stagedTarget.cwd, host: stagedTarget.host, isRemote: stagedTarget.isRemote } : undefined,
      x: snapshot?.x ?? menu!.x, y: snapshot?.y ?? menu!.y,
    }, target: stagedTarget });
    setMenu(null);
  };

  const closeScreenAction = (restoreFocus = true) => {
    screenOpenRef.current = false;
    setScreenSelection(null);
    if (restoreFocus) handleRef.current?.focus();
  };

  // ── Click-to-position cursor ──────────────────────────────────────────────
  const handleTerminalMouseDown = (e: React.MouseEvent) => {
    // Track if mousedown started on an overlay — if so, skip click-to-position
    const target = e.target as HTMLElement;
    mouseDownOnOverlayRef.current = !target.closest(".terminal-host");
  };

  const handleTerminalClick = (e: React.MouseEvent) => {
    const handle = handleRef.current;
    if (!handle) return;
    if (isCommandRunning()) return;
    if (handle.hasSelection()) return;

    // Skip if the click started on an overlay (autocomplete, search, history, menu)
    // This prevents cursor movement when clicking just to dismiss an overlay
    if (mouseDownOnOverlayRef.current) return;

    // Only activate on direct terminal screen clicks
    const target = e.target as HTMLElement;
    if (!target.closest(".terminal-host")) return;

    const term = handle.getTerm();
    if (!term) return;

    const buf = term.buffer.active;
    if (buf.type !== "normal") return;

    const prompt = getPromptPosition();
    if (!prompt) return;

    const screenEl = screenRef.current;
    if (!screenEl) return;

    const screenRect = screenEl.getBoundingClientRect();
    const style = window.getComputedStyle(screenEl);
    const padL = parseFloat(style.paddingLeft) || 0;
    const padR = parseFloat(style.paddingRight) || 0;
    const contentW = screenRect.width - padL - padR;
    const cellW = contentW / term.cols;
    const cellH = screenRect.height / term.rows;
    if (!Number.isFinite(cellW) || !Number.isFinite(cellH) || cellW <= 0 || cellH <= 0) return;

    const x = e.clientX - screenRect.left - padL;
    const y = e.clientY - screenRect.top;

    let col = Math.floor(x / cellW);
    const row = Math.floor(y / cellH) + buf.viewportY;

    const curCol = buf.cursorX;
    const curRow = buf.cursorY + buf.viewportY;

    // Only handle clicks on the cursor's own row. Moving between rows would
    // require up/down arrow keys — but shells (zsh/bash/fish) interpret those
    // as history navigation, which recalls a previously-run command onto the
    // prompt and looks like a random paste of old text (phantom paste bug,
    // typically triggered by clicking anywhere after the terminal sat idle).
    if (row !== curRow) return;
    if (row === prompt.row && col < prompt.col) return;
    if (col < 0 || col >= term.cols) return;

    // Don't move right past the current input end: sending right arrows beyond
    // the typed command can cause zsh-autosuggestions/fish to accept a history
    // suggestion and paste a previous command (phantom paste bug).
    const line = buf.getLine(curRow)?.translateToString(true) ?? "";
    const inputEnd = Math.max(curCol, line.trimEnd().length);
    col = Math.min(col, inputEnd);

    if (col === curCol) return;

    const colDelta = col - curCol;

    const arrows: string[] = [];
    for (let i = 0; i < Math.abs(colDelta); i++) {
      arrows.push(colDelta < 0 ? "\x1b[D" : "\x1b[C");
    }
    const seq = arrows.join("");
    if (seq) handle.write(seq);
  };

  const handleTerminalMouseMove = (e: React.MouseEvent) => {
    const handle = handleRef.current;
    const host = hostRef.current;
    if (!handle || !host) {
      host && (host.style.cursor = "");
      return;
    }
    if (isCommandRunning() || handle.hasSelection()) {
      host.style.cursor = "";
      return;
    }

    const term = handle.getTerm();
    if (!term) {
      host.style.cursor = "";
      return;
    }

    const buf = term.buffer.active;
    if (buf.type !== "normal") {
      host.style.cursor = "";
      return;
    }

    const prompt = getPromptPosition();
    if (!prompt) {
      host.style.cursor = "";
      return;
    }

    const screenEl = screenRef.current;
    if (!screenEl) {
      host.style.cursor = "";
      return;
    }

    const screenRect = screenEl.getBoundingClientRect();
    const style = window.getComputedStyle(screenEl);
    const padL = parseFloat(style.paddingLeft) || 0;
    const padR = parseFloat(style.paddingRight) || 0;
    const contentW = screenRect.width - padL - padR;
    const cellW = contentW / term.cols;
    const cellH = screenRect.height / term.rows;
    if (!Number.isFinite(cellW) || !Number.isFinite(cellH) || cellW <= 0 || cellH <= 0) {
      host.style.cursor = "";
      return;
    }

    const x = e.clientX - screenRect.left - padL;
    const y = e.clientY - screenRect.top;

    const col = Math.floor(x / cellW);
    const row = Math.floor(y / cellH) + buf.viewportY;

    const curRow = buf.cursorY + buf.viewportY;

    const inCommandArea =
      row >= prompt.row &&
      row <= curRow &&
      !(row === prompt.row && col < prompt.col) &&
      col >= 0 &&
      col < term.cols;

    host.style.cursor = inCommandArea ? "text" : "";
  };

  const menuRef = useMenuPosition(menu);
  /* The menu takes the keyboard while it is open, so arrow keys, letters and
     Escape move through it instead of reaching the shell. Closing returns
     focus to this terminal unless an action put it somewhere else. */
  const [appearanceMenu, setAppearanceMenu] = useState<{ focusFirst: boolean } | null>(null);
  const appearanceTriggerRef = useRef<HTMLButtonElement>(null);
  const menuTypeaheadRef = useRef(createMenuTypeahead());
  const menuKeepFocusRef = useRef(false);
  const submenuCloseTimerRef = useRef<number | undefined>(undefined);
  const menuOpen = menu !== null;
  useEffect(() => {
    if (!menuOpen) return;
    const element = menuRef.current;
    menuKeepFocusRef.current = false;
    element?.focus({ preventScroll: true });
    const inMenu = (node: Node | null) => Boolean(node && (element?.contains(node) || (node instanceof Element && node.closest(".ectx-submenu"))));
    const onFocusIn = (event: FocusEvent) => {
      if (inMenu(event.target as Node | null)) return;
      menuKeepFocusRef.current = true;
      setMenu(null);
    };
    document.addEventListener("focusin", onFocusIn);
    const typing = menuTypeaheadRef.current;
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      clearMenuTypeahead(typing);
      window.clearTimeout(submenuCloseTimerRef.current);
      setAppearanceMenu(null);
      const activeElement = document.activeElement;
      const stranded = !activeElement || activeElement === document.body || inMenu(activeElement);
      if (stranded && !menuKeepFocusRef.current && hostRef.current?.checkVisibility?.() !== false) handleRef.current?.focus();
    };
  }, [menuOpen]);
  const closeMenu = useCallback((keepFocus = false) => {
    menuKeepFocusRef.current = keepFocus;
    setMenu(null);
  }, []);
  const closeAppearanceMenu = useCallback(() => {
    window.clearTimeout(submenuCloseTimerRef.current);
    setAppearanceMenu(null);
    appearanceTriggerRef.current?.focus({ preventScroll: true });
  }, []);
  const openAppearanceMenu = (focusFirst: boolean) => {
    window.clearTimeout(submenuCloseTimerRef.current);
    setAppearanceMenu((open) => (open && !focusFirst ? open : { focusFirst }));
  };
  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    handleMenuKey(event, menuTypeaheadRef.current, { onClose: () => closeMenu(), holdTab: true });
  };
  const onMenuPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    const item = (event.target as Element).closest?.<HTMLButtonElement>("button");
    if (!item || !event.currentTarget.contains(item)) return;
    if (!item.disabled && document.activeElement !== item) item.focus({ preventScroll: true });
    // Another item closes the submenu after a short grace period, so a
    // diagonal move towards it does not snap it shut.
    if (item !== appearanceTriggerRef.current && appearanceMenu) {
      window.clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = window.setTimeout(() => setAppearanceMenu(null), 180);
    }
  };
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const exactSelectedText = handleRef.current?.getSelection() || "";
    const selectedText = exactSelectedText.trim();
    const ptyId = handleRef.current?.getPtyId();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      selectedText,
      exactSelectedText,
      recentRun: handleRef.current?.getLastCommandRun() ?? null,
      draft: ptyId != null && captureTerminalTarget().ptyId === ptyId ? getActiveTerminalDraft() : "",
    });
  };

  const navigation = sessionReady ? handleRef.current?.getNavigation?.() : undefined;
  const navigationBuffer = handleRef.current?.getTerm()?.buffer.active;

  return (
    <div
      ref={hostRef}
      className="terminal-host-wrap"
      style={{ backgroundColor: terminalTheme.background }}
      onMouseDown={(e) => {
        handleTerminalMouseDown(e);
        // Search and other overlays own their inputs. Focusing xterm for every
        // descendant mousedown could leave its key handler suppressing typing.
        if (mouseDownOnOverlayRef.current) return;
        // Returning to the terminal is explicit input intent. A navigation
        // button removed after a jump may not have emitted a native blur.
        onNavigationBusyChange(false);
        onFocus?.();
        if (searchOpenRef.current) closeSearch();
        else handleRef.current?.focus();
        dismissAuto();
      }}
      onFocus={(event) => {
        /* The pane takes the active role whenever its terminal gets the
           keyboard, by any route: a click, Tab, a pane command or assistive
           technology. Ask Glyph reads and runs in the active pane, so that
           must be the pane the user is in (PRODUCTION_GUARD.md §5). The
           pane's overlays sit outside the terminal and do not count. */
        if (!active && containerRef.current?.contains(event.target as Node)) onFocus?.();
      }}
      onClick={handleTerminalClick}
      onMouseMove={handleTerminalMouseMove}
      onMouseLeave={() => {
        const host = hostRef.current;
        if (host) host.style.cursor = "";
      }}
      onContextMenu={handleContextMenu}
    >
      <div className="terminal-surface">
        <TerminalWelcome leafId={leafId} restored={restored} status={sessionStatus}
          getRowHeight={() => containerRef.current?.querySelector<HTMLElement>(".xterm-rows > div")?.getBoundingClientRect().height || prefs.terminalFontSize * 1.2}
          onDismiss={() => { onFocus?.(); handleRef.current?.focus(); }} />
        <div ref={containerRef} className="terminal-host" />
        {navigation && <TerminalNavigation
          navigation={navigation}
          active={active && !menu && !screenSelection && !historyOpen && !searchOpen && !noteCaptureTarget}
          onFocus={onFocus}
          onReturnFocus={returnFromNavigation}
          onBusyChange={onNavigationBusyChange}
        />}
      </div>
      {active && <TerminalSessionNotice
        key={leafId}
        status={sessionStatus}
        onCheck={() => checkSessionHealth(leafId)}
        onRestart={() => restartSession(leafId)}
      />}
      <TerminalSelectionActions
        terminal={sessionReady ? handleRef.current?.getTerm() ?? null : null}
        enabled={active && !navigationBusy && !menu && !screenSelection && !historyOpen && !searchOpen && !noteCaptureTarget}
        aiEnabled={prefs.aiEnabled}
        onAction={(action, snapshot) => {
          if (action === "save") saveTerminalSelection(snapshot.text);
          else if (action === "workflow") requestWorkflowCapture(snapshot.text, "terminal-selection");
          else if (action === "command") captureSavedCommand(snapshot.text, "terminal-selection");
          else openScreenAction(action, snapshot);
        }}
      />
      {restoreNoticeOpen && sessionStatus.state === "ready" && (
        <div className="terminal-restore-note" role="status">
          <span className="terminal-restore-dot" aria-hidden="true">●</span>
          <span>{handleRef.current?.hasRestoredHistory?.() ? "output restored · fresh shell" : "layout restored · fresh shell"}</span>
          {checkpoint?.cwd && <code title={checkpoint.cwd}>{checkpoint.cwd}</code>}
          {checkpoint?.command && (
            <>
              <span className="terminal-restore-sep">·</span>
              <span className="terminal-restore-last" title={checkpoint.command}>last: {checkpoint.command}</span>
              {checkpoint.exitCode != null && (
                <span className={checkpoint.exitCode === 0 ? "terminal-restore-ok" : "terminal-restore-bad"}>
                  exit {checkpoint.exitCode}
                </span>
              )}
            </>
          )}
        </div>
      )}
      <AutocompleteBar
        visible={autoState.visible}
        suggestions={autoState.suggestions}
        selectedIndex={autoState.selectedIndex}
        position={autoState.position}
        onSelect={(i) => acceptAuto(i)}
      />
      {searchOpen ? (
        <div className="term-search">
          <input
            autoFocus
            value={query}
            placeholder="Find in terminal…"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (query) {
                  if (e.shiftKey) handleRef.current?.searchPrevious(query);
                  else handleRef.current?.searchNext(query);
                }
              } else if (e.key === "Escape") {
                e.preventDefault();
                closeSearch();
              }
            }}
          />
          <button
            type="button"
            className="term-search-close"
            aria-label="Close search"
            onClick={() => closeSearch()}
          >
            ×
          </button>
        </div>
      ) : null}
      {historyPresent && active && historyPtyRef.current === (getSessionHandle(leafId)?.getPtyId() ?? null) ? (
        <Suspense fallback={null}>
        <TerminalHistoryPanel
          key={historyGenerationRef.current}
          open={historyOpen}
          entries={historyEntries}
          rows={historyRows}
          terminalId={leafId}
          loading={historyLoading}
          loadError={historyLoadError}
          onRetry={loadHistory}
          onSelect={selectHistory}
          onClose={() => {
            historyRequestRef.current++;
            historyOpenRef.current = false;
            setHistoryOpen(false);
            handleRef.current?.focus();
          }}
        />
        </Suspense>
      ) : null}
      {menu ? (
        <>
          <div
            className="ectx-backdrop"
            onClick={() => setMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu(null);
            }}
          />
          <div className="ectx-menu" ref={menuRef} style={{ minWidth: 220 }} role="menu" aria-label="Terminal" tabIndex={-1}
            onKeyDown={onMenuKeyDown} onPointerMove={onMenuPointerMove}>
            {prefs.aiEnabled && menu.selectedText && <button type="button" role="menuitem" className="ectx-item" onClick={() => openScreenAction("peek")}>Explain here</button>}
            {prefs.aiEnabled && (menu.selectedText || menu.draft) && <button type="button" role="menuitem" className="ectx-item" disabled={/[\r\n]/.test(menu.selectedText || menu.draft)} title="Propose a change to one command; nothing runs automatically" onClick={() => openScreenAction("tweak")}>Modify command with AI…</button>}
            {prefs.aiEnabled && (menu.selectedText || menu.draft) && <button type="button" role="menuitem" className="ectx-item" disabled={/[\r\n]/.test(menu.selectedText || menu.draft)} title="Text-only review; nothing runs or is sent until requested" onClick={() => openScreenAction("review")}>Review before running…</button>}
            {menu.selectedText && <button type="button" role="menuitem" className="ectx-item" title="Review this exact selection; nothing runs" onClick={() => { requestWorkflowCapture(menu.exactSelectedText, "terminal-selection"); setMenu(null); }}>Add to workflow…</button>}
            {menu.selectedText && <button type="button" role="menuitem" className="ectx-item" title="Review and save this command; nothing runs" onClick={() => { if (captureSavedCommand(menu.exactSelectedText, "terminal-selection")) setMenu(null); }}>Save command…</button>}
            <button type="button" role="menuitem" className="ectx-item" onClick={menuCopy}>
              Copy
            </button>
            {menu.recentRun?.command && <button type="button" role="menuitem" className="ectx-item" onClick={() => {
              setMenu(null);
              if (menu.recentRun) void copyMenuText(menu.recentRun.command, "Last command");
            }}>Copy last command</button>}
            <button type="button" role="menuitem" className="ectx-item" onClick={menuPaste}>
              Paste
            </button>
            <button type="button" role="menuitem" className="ectx-item" onClick={() => { setMenu(null); handleRef.current?.selectAll(); }}>
              Select all
            </button>
            <button type="button" role="menuitem" className="ectx-item" disabled={handleRef.current?.canClearScreen?.() === false}
              title="Clear the screen, keeping scrollback. Available at a verified shell prompt; your draft is preserved."
              onClick={() => { setMenu(null); handleRef.current?.clear(); handleRef.current?.focus(); }}>
              Clear screen
            </button>
            <button type="button" role="menuitem" className="ectx-item" onClick={() => {
              setMenu(null);
              const reviewed = handleRef.current;
              let submitted = false;
              toast({ title: "Erase this terminal’s scrollback?", message: "Removes this pane’s visible scrollback and saved output. The current prompt line and shell command history remain. This cannot be undone.", variant: "warning", duration: 0,
                action: { label: "Erase scrollback", onClick: () => {
                  if (submitted || !reviewed || handleRef.current !== reviewed) return;
                  submitted = true;
                  void reviewed.eraseScrollback().then(() => toast({ title: "Scrollback erased", variant: "success" }))
                    .catch(() => toast({ title: "Could not erase scrollback", message: "Return to the normal terminal screen and retry. Saved output deletion was not fully confirmed.", variant: "error" }));
                } },
              });
            }}>Erase scrollback…</button>
            <div className="ectx-separator" role="separator" />
            <button type="button" role="menuitem" className="ectx-item" onClick={() => { setMenu(null); openSearch(); }}>
              Find…
            </button>
            <button type="button" role="menuitem" className="ectx-item"
              disabled={!navigation || navigationBuffer?.type !== "normal" || navigationBuffer.baseY === 0}
              title="Browse retained output without running anything · F6"
              onClick={() => { setMenu(null); openNavigation(); }}>
              Navigate output…
            </button>
            <button type="button" role="menuitem" className="ectx-item flex items-center gap-2" aria-keyshortcuts={historyShortcut().aria}
              onClick={() => { setMenu(null); openHistory(); }}>
              Search command history…<HuskContextMenuShortcut>{historyShortcut().label}</HuskContextMenuShortcut>
            </button>
            {onOpenLogs && <button type="button" role="menuitem" className="ectx-item" onClick={() => { setMenu(null); onOpenLogs(leafId); }}>Open terminal logs</button>}
            {menu.selectedText || menu.recentRun ? (
              <>
                <div className="ectx-separator" role="separator" />
                <div className="ectx-label" aria-hidden="true">VAULT</div>
                {menu.selectedText && <>
                <button type="button" role="menuitem" className="ectx-item is-vault" onClick={() => saveTerminalSelection()}>
                  Save selection to Vault
                </button>
                <button type="button" role="menuitem" className="ectx-item is-vault" onClick={appendTerminalSelection}>
                  Append selection to existing note…
                </button>
                </>}
                <button
                  type="button"
                  role="menuitem"
                  className="ectx-item is-vault"
                  disabled={!menu.recentRun}
                  title={menu.recentRun ? "Save this pane's most recent completed command and its output" : "Run a command in this terminal first"}
                  onClick={saveRecentTerminalRun}
                >
                  Save recent command + output
                </button>
              </>
            ) : null}
            {onToggleMaximize && <button type="button" role="menuitem" className="ectx-item" onClick={() => {
              setMenu(null);
              onToggleMaximize();
              handleRef.current?.focus();
            }}>{maximized ? "Restore split layout" : "Maximize pane"}</button>}
            {onMoveToTab && <button type="button" role="menuitem" className="ectx-item" onClick={() => {
              setMenu(null);
              onMoveToTab();
            }}>Move to new tab</button>}
            <div className="ectx-separator" role="separator" />
            <AppearanceMenuTrigger open={appearanceMenu !== null} triggerRef={appearanceTriggerRef}
              onOpen={openAppearanceMenu}
              onToggle={() => (appearanceMenu ? setAppearanceMenu(null) : openAppearanceMenu(false))} />
            {onSplit ? (
              <>
                <div className="ectx-separator" role="separator" />
                <button type="button" role="menuitem" className="ectx-item" onClick={() => { setMenu(null); onSplit("row"); }}>
                  Split right
                </button>
                <button type="button" role="menuitem" className="ectx-item" onClick={() => { setMenu(null); onSplit("col"); }}>
                  Split down
                </button>
              </>
            ) : null}
            {onClose && canClose ? (
              <button type="button" role="menuitem" className="ectx-item" onClick={() => { setMenu(null); onClose(); }}>
                Close pane
              </button>
            ) : null}
            {openCommandCenter ? (
              <>
                <div className="ectx-separator" role="separator" />
                <button type="button" role="menuitem" className="ectx-item flex items-center gap-2" aria-keyshortcuts={commandCenterShortcut().aria}
                  onClick={() => { setMenu(null); openCommandCenter(); }}>
                  Command Center…<HuskContextMenuShortcut>{commandCenterShortcut().label}</HuskContextMenuShortcut>
                </button>
              </>
            ) : null}
          </div>
          {appearanceMenu ? (
            <AppearanceSubmenu triggerRef={appearanceTriggerRef} focusFirst={appearanceMenu.focusFirst}
              onBack={closeAppearanceMenu} onDone={closeMenu} />
          ) : null}
        </>
      ) : null}
      {noteCaptureTarget ? (
        <AiNoteCaptureMenu
          target={noteCaptureTarget}
          initialView="append"
          onClose={() => setNoteCaptureTarget(null)}
        />
      ) : null}
      {screenSelection && <Suspense fallback={null}><ScreenAiPopover
        key={screenSelection.selection.id}
        selection={screenSelection.selection}
        onClose={closeScreenAction}
        onStage={(command) => stageScreenCommand(leafId, screenSelection.target, command)}
      /></Suspense>}
    </div>
  );
}
