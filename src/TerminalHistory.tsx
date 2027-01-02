import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { HugeiconsIcon } from "@hugeicons/react";
import { Alert02Icon, ArrowLeft01Icon, ArrowRight01Icon, Clock01Icon } from "@hugeicons/core-free-icons";
import { captureSavedCommand } from "./workflows/savedCommandCapture";
import { usePrefs } from "./settings/preferences";
import { fontStack } from "./styles/fonts";
import { requestScreenAssist } from "./ai/screenAssist";
import { HISTORY_SEARCH_HINT, historyAge } from "./terminal/historyPresentation";
import { searchHistory } from "./terminal/historySearch";
import { applyRecall, buildRecallStats, recallLabel, type RecallFilter, type RecallSort, type RecallStat } from "./terminal/recall";
import { queryTimeline } from "./timeline/store";
import {
  HISTORY_RECALL_SYSTEM, historyRecallMetadata, historyRecallPrompt, parseHistoryRecall, prepareHistoryRecall,
  type HistoryRecallCandidate, type HistoryRecallRow,
} from "./ai/historyRecall";
import { keepSearchFocus, SearchDialogBackdrop, SearchDialogBody, SearchDialogFooter, SearchDialogHeader } from "./components/SearchDialog";
import "./TerminalHistory.css";

const HISTORY_PAGE_SIZE = 50;

/**
 * Highlight a matched substring within `text` using <mark> spans.
 * Uses greedy longest-highlight — merges overlapping/adjacent runs.
 */
function highlightText(text: string, matches: number[]): React.ReactNode[] {
  if (matches.length === 0) return [text];

  // Build run-lengths: contiguous or overlapping matches become single runs
  const runs: [number, number][] = [];
  for (const idx of matches) {
    if (runs.length > 0 && idx <= runs[runs.length - 1][1]) {
      // Extend last run
      runs[runs.length - 1][1] = idx + 1;
    } else {
      runs.push([idx, idx + 1]);
    }
  }

  const parts: React.ReactNode[] = [];
  let pos = 0;
  for (const [start, end] of runs) {
    if (start > pos) parts.push(text.slice(pos, start));
    parts.push(<mark key={start}>{text.slice(start, end)}</mark>);
    pos = end;
  }
  if (pos < text.length) parts.push(text.slice(pos));
  return parts;
}

type CommandType =
  | "comment"
  | "git"
  | "ssh"
  | "fs"
  | "pkg"
  | "docker"
  | "cargo"
  | "python"
  | "node"
  | "default";

function getCommandType(cmd: string): CommandType {
  const trimmed = cmd.trimStart();
  if (trimmed.startsWith("#")) return "comment";
  const first = trimmed.split(/\s+/)[0].toLowerCase();
  if (["git", "gh"].includes(first)) return "git";
  if (["ssh", "scp", "sftp"].includes(first)) return "ssh";
  if (["cd", "ls", "pwd", "mkdir", "rm", "cp", "mv", "find", "cat", "less", "touch"].includes(first)) return "fs";
  if (["pnpm", "npm", "yarn", "bun"].includes(first)) return "pkg";
  if (first === "docker") return "docker";
  if (first === "cargo") return "cargo";
  if (["python", "python3", "py"].includes(first)) return "python";
  if (first === "node") return "node";
  return "default";
}

const ICONS: Record<CommandType, React.ReactNode> = {
  comment: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 17h10M7 12h10M7 7h10" />
    </svg>
  ),
  git: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M6 9v6" />
      <path d="M9 6a3 3 0 0 1 3-3h0a3 3 0 0 1 3 3v12a3 3 0 0 0 3 3h0a3 3 0 0 0 3-3" />
    </svg>
  ),
  ssh: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  ),
  fs: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  ),
  pkg: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m7.5 4.27 9 5.15M21 8.24v7.52M3 8.24v7.52m9 5.27-9-5.15M12 21.11V12" />
      <path d="M12 12 3 6.89 7.5 4.27 16.5 9.42 12 12z" />
    </svg>
  ),
  docker: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 10h12M4 14h12M4 18h8M8 6h4" />
      <rect x="2" y="10" width="20" height="8" rx="2" />
    </svg>
  ),
  cargo: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  ),
  python: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a5 5 0 0 1 5 5v2a5 5 0 0 1-5 5H9a5 5 0 0 0-5 5v2" />
      <path d="M12 22a5 5 0 0 1-5-5v-2a5 5 0 0 1 5-5h3a5 5 0 0 0 5-5V3" />
    </svg>
  ),
  node: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2 2 7v10l10 5 10-5V7l-10-5z" />
      <path d="M12 22V12" />
      <path d="m12 12-7-3.5" />
      <path d="m12 12 7-3.5" />
    </svg>
  ),
  default: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18l6-6-6-6" />
    </svg>
  ),
};

/**
 * Reverse-history picker (Ctrl+R): a filterable list of the shell's past
 * commands. Up/Down to move, Enter to drop the command at the prompt, Esc to
 * close. Replaces the shell's built-in reverse-i-search with a GUI list.
 *
 * Newest-first by default, including filtered results. Explicit relevance sort
 * is available; literal terms take priority over approximate fallback matches.
 */
export function TerminalHistoryPanel({
  open = true,
  entries,
  rows,
  terminalId,
  loading,
  loadError,
  onRetry,
  onSelect,
  onClose,
}: {
  open?: boolean;
  entries: string[];
  rows?: HistoryRecallRow[];
  terminalId?: string | number;
  loading: boolean;
  loadError?: string | null;
  onRetry?: () => void;
  onSelect: (command: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [sort, setSort] = useState<RecallSort>("newest");
  const [filter, setFilter] = useState<RecallFilter>("all");
  const [recallStats, setRecallStats] = useState<ReadonlyMap<string, RecallStat>>(() => new Map());
  const listId = useId();
  const [aiMode, setAiMode] = useState(false);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [aiMatches, setAiMatches] = useState<HistoryRecallCandidate[] | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [staging, setStaging] = useState(false);
  const [stageError, setStageError] = useState<{ command: string; message: string } | null>(null);
  const stageErrorRef = useRef(stageError);
  stageErrorRef.current = stageError;
  const [copyState, setCopyState] = useState<"idle" | "copying" | "copied">("idle");
  const [copyError, setCopyError] = useState("");
  const stagingRef = useRef(false);
  const copyingRef = useRef(false);
  const mountedRef = useRef(true);
  const openRef = useRef(open);
  const interactionRef = useRef(0);
  const requestRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const stageErrorNodeRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  /* Every row's age counts from the moment the dialog opened. */
  const now = useMemo(() => Date.now(), [open]);

  function highlightPointerRow(event: ReactMouseEvent, rowIndex: number): void {
    if (!openRef.current) return;
    const previous = pointerRef.current;
    const next = { x: event.clientX, y: event.clientY };
    pointerRef.current = next;
    if (stagingRef.current || (previous?.x === next.x && previous.y === next.y)) return;
    setIndex(rowIndex);
  }

  /* autoFocus is not reliable against xterm's hidden textarea: Ctrl+R starts
     inside a native xterm key handler, which can retain focus until the next
     frame. Claim it synchronously and once more after that handler finishes. */
  useLayoutEffect(() => {
    if (!open) return;
    const focusInput = () => { if (openRef.current) inputRef.current?.focus({ preventScroll: true }); };
    inputRef.current?.focus({ preventScroll: true });
    const frame = window.requestAnimationFrame(focusInput);
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  // Commands retain the terminal typeface; interface labels use the UI font.
  const prefs = usePrefs();
  const fontFamily = fontStack(prefs.fontFamily);
  const historyRows = useMemo(() => rows ?? entries.map((command) => ({ command, timestamp: null, source: "Local shell history" })), [rows, entries]);
  const snapshot = useMemo(() => aiMode ? prepareHistoryRecall(historyRows, query)
    : { candidates: [], sensitiveExcluded: 0, omitted: historyRows.length, total: historyRows.length }, [historyRows, query, aiMode]);
  const liveContextRef = useRef({ snapshot, terminalId, aiMode });
  liveContextRef.current = { snapshot, terminalId, aiMode };
  const reviewedCandidates = snapshot.candidates.filter((candidate) => !excluded.has(candidate.id));

  function cancelRecall(): void {
    requestRef.current?.abort();
    requestRef.current = null;
    setAiBusy(false);
  }
  function close(): void {
    if (!openRef.current) return;
    openRef.current = false;
    interactionRef.current++;
    cancelRecall();
    onClose();
  }

  useLayoutEffect(() => {
    openRef.current = open;
    if (!open) {
      interactionRef.current++;
      cancelRecall();
      stagingRef.current = false;
      copyingRef.current = false;
      setStaging(false);
      setCopyState("idle");
    }
  }, [open]);

  useEffect(() => {
    cancelRecall(); setAiMatches(null); setAiError(""); setExcluded(new Set()); setIndex(0);
  }, [query, entries, rows, terminalId]);
  useEffect(() => {
    if (!prefs.aiEnabled) { cancelRecall(); setAiMode(false); }
  }, [prefs.aiEnabled]);
  useEffect(() => () => { requestRef.current?.abort(); }, []);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useEffect(() => { stageErrorRef.current = null; setStageError(null); setCopyState("idle"); setCopyError(""); }, [terminalId]);

  async function findHistoryMatches(): Promise<void> {
    if (!openRef.current || !prefs.aiEnabled || !aiMode || aiBusy || loading) return;
    const capturedSnapshot = snapshot;
    const capturedTerminal = terminalId;
    const candidates = reviewedCandidates.map((candidate) => ({ ...candidate }));
    const controller = new AbortController();
    requestRef.current = controller;
    setAiBusy(true); setAiError(""); setAiMatches(null);
    try {
      const result = await requestScreenAssist({
        system: HISTORY_RECALL_SYSTEM, prompt: historyRecallPrompt(query, candidates), signal: controller.signal,
      });
      if (!openRef.current || controller.signal.aborted || requestRef.current !== controller || liveContextRef.current.snapshot !== capturedSnapshot
        || liveContextRef.current.terminalId !== capturedTerminal || !liveContextRef.current.aiMode) return;
      setAiMatches(parseHistoryRecall(result, candidates)); setIndex(0);
    } catch (error) {
      if (!controller.signal.aborted && requestRef.current === controller) setAiError(error instanceof Error ? error.message : "Could not search history with AI.");
    } finally {
      if (requestRef.current === controller) { requestRef.current = null; setAiBusy(false); }
    }
  }

  /* Outcome and frequency come from this workspace's local Timeline, read
     once each time the panel opens. A failure to read leaves plain history. */
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void queryTimeline(["command", "command_failed"], 90, 2000)
      .then((events) => { if (alive) setRecallStats(buildRecallStats(events)); })
      .catch(() => { if (alive) setRecallStats(new Map()); });
    return () => { alive = false; };
  }, [open]);

  const search = useMemo(() => searchHistory(entries, query, sort === "relevance" ? "relevance" : "newest"), [entries, query, sort]);
  const scored = useMemo(() => applyRecall(search.matches, recallStats, filter, sort), [search.matches, recallStats, filter, sort]);
  const pageStart = Math.floor(index / HISTORY_PAGE_SIZE) * HISTORY_PAGE_SIZE;
  const page = scored.slice(pageStart, pageStart + HISTORY_PAGE_SIZE);
  const activeCommand = aiMode ? aiMatches?.[index]?.command : scored[index]?.command;
  const copyTargetRef = useRef<string | undefined>(activeCommand);
  copyTargetRef.current = activeCommand;

  useEffect(() => { setCopyState("idle"); setCopyError(""); }, [query, index, aiMode]);

  useEffect(() => {
    setIndex(0);
  }, [query, entries, sort, filter]);

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-history-index="${index}"]`) as HTMLElement | undefined;
    el?.scrollIntoView?.({ block: "nearest" });
  }, [index, query, sort, aiMode]);

  // On a short window the refusal can start below the visible part of the body.
  useEffect(() => { if (stageError) stageErrorNodeRef.current?.scrollIntoView?.({ block: "nearest" }); }, [stageError]);

  /* xterm can retain its hidden textarea as the event target for the first
     keystroke after Ctrl+R, even though this input has already requested focus.
     Capture that event at window level before xterm sees it, then apply the
     edit here. This makes fast typing deterministic instead of depending on a
     browser focus race. Once the input is the target, its normal key handler
     below owns everything. */
  useLayoutEffect(() => {
    if (!open) return;
    const captureEarlyHistoryInput = (event: KeyboardEvent) => {
      if (!openRef.current) return;
      if (event.isComposing || event.keyCode === 229) return;
      const input = inputRef.current;
      if (!input || event.target === input) return;
      if (panelRef.current?.contains(event.target as Node)) return;

      const isPlainCharacter =
        event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey;
      const isBackspace = event.key === "Backspace" && !event.metaKey && !event.ctrlKey && !event.altKey;
      if (!isPlainCharacter && !isBackspace) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      input.focus({ preventScroll: true });
      if (stagingRef.current) return;
      setQuery((current) => isBackspace ? current.slice(0, -1) : `${current}${event.key}`.slice(0, 2000));
    };

    window.addEventListener("keydown", captureEarlyHistoryInput, true);
    return () => window.removeEventListener("keydown", captureEarlyHistoryInput, true);
  }, [open]);

  // Close on click outside or Escape
  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (!panelRef.current?.contains(e.target as Node)) {
        close();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (!openRef.current) return;
      if (e.key === "Escape" && !e.isComposing && e.keyCode !== 229 && !e.defaultPrevented) {
        e.preventDefault();
        close();
      }
    };
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handleClick);
      document.addEventListener("keydown", handleKey);
    }, 100);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose, open]);

  const choose = async (i: number): Promise<void> => {
    if (!openRef.current || stagingRef.current) return;
    const cmd = aiMode ? aiMatches?.[i]?.command : scored[i]?.command;
    if (!cmd) return;
    const selectedTerminal = terminalId;
    const interaction = interactionRef.current;
    stagingRef.current = true;
    stageErrorRef.current = null;
    setStaging(true); setIndex(i); setStageError(null); setCopyState("idle"); setCopyError("");
    try {
      // The terminal owns closing the picker after a confirmed staging write.
      // A refusal must leave both the selected command and search intact.
      await onSelect(cmd);
    } catch (error) {
      if (mountedRef.current && openRef.current && interactionRef.current === interaction && liveContextRef.current.terminalId === selectedTerminal) {
        const failure = { command: cmd, message: error instanceof Error ? error.message
          : typeof error === "string" && error ? error : "Glyph could not stage this command. Return to a fresh shell prompt or copy the command instead." };
        stageErrorRef.current = failure;
        setStageError(failure);
      }
    } finally {
      if (interactionRef.current === interaction) {
        stagingRef.current = false;
        if (mountedRef.current && openRef.current) setStaging(false);
      }
    }
  };

  const copyCommand = async (command: string | undefined, fromError = false): Promise<void> => {
    if (!openRef.current || !command || copyingRef.current) return;
    const selectedError = fromError ? stageError : null;
    const selectedTerminal = terminalId;
    const interaction = interactionRef.current;
    if (!fromError) { stageErrorRef.current = null; setStageError(null); }
    const current = () => mountedRef.current && openRef.current && interactionRef.current === interaction && liveContextRef.current.terminalId === selectedTerminal
      && (selectedError ? stageErrorRef.current === selectedError : copyTargetRef.current === command);
    copyingRef.current = true;
    setCopyState("copying"); setCopyError("");
    try {
      await writeText(command);
      if (current()) setCopyState("copied");
    } catch (error) {
      if (current()) {
        setCopyState("idle");
        setCopyError(error instanceof Error ? `Could not copy command: ${error.message}` : "Could not copy command. Please try again.");
      }
    } finally {
      if (interactionRef.current === interaction) copyingRef.current = false;
    }
  };

  return (
    <>
      <SearchDialogBackdrop
        open={open}
        className="term-hist-backdrop"
        inert={!open}
        onClick={close}
        onMouseDown={(e) => {
          if (!openRef.current) return;
          e.preventDefault();
          close();
        }}
      />
      <div
        className="term-hist search-dialog"
        data-state={open ? "open" : "closed"}
        inert={!open}
        aria-hidden={!open || undefined}
        ref={panelRef}
        role="dialog"
        aria-modal={open || undefined}
        aria-label="Command history"
        style={{ "--history-command-font": fontFamily } as CSSProperties}
        onMouseDown={(event) => { keepSearchFocus(event); event.stopPropagation(); }}
        onKeyDown={(event) => {
          if (!openRef.current) return;
          if (event.key !== "Tab") return;
          const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), select:not(:disabled), summary',
          )].filter((control) => !control.closest('details:not([open])') || control.tagName === "SUMMARY");
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault(); last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault(); first?.focus();
          }
        }}
      >
        <SearchDialogHeader>
          <HugeiconsIcon icon={Clock01Icon} strokeWidth={1.75} className="search-dialog-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            autoFocus={open}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={2000}
            readOnly={staging}
            className="term-hist-input search-dialog-input"
            value={query}
            placeholder={loading ? "Loading history…" : aiMode ? "e.g. The command I used to forward Postgres" : "Search command history…"}
            aria-label={aiMode ? "Describe a saved command" : "Search history"}
            title={aiMode ? undefined : HISTORY_SEARCH_HINT}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={activeCommand ? `${listId}-${index}` : undefined}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (!openRef.current) return;
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (stagingRef.current && e.key !== "Escape") { e.preventDefault(); return; }
              if (e.key === "ArrowDown" || (e.ctrlKey && e.key.toLowerCase() === "r")) {
                e.preventDefault();
                setIndex((i) => Math.min(Math.max((aiMode ? aiMatches?.length ?? 0 : scored.length) - 1, 0), i + 1));
              } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key.toLowerCase() === "p")) {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              } else if (!aiMode && (e.key === "PageDown" || e.key === "PageUp")) {
                e.preventDefault();
                setIndex((i) => Math.max(0, Math.min(scored.length - 1, i + (e.key === "PageDown" ? HISTORY_PAGE_SIZE : -HISTORY_PAGE_SIZE))));
              } else if (e.key === "Enter") {
                e.preventDefault();
                void choose(index);
              } else if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
            }}
          />
          {query.length > 0 && (
            <button
              type="button"
              className="term-hist-input-clear"
              disabled={staging}
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          )}
          <button type="button" className="term-hist-esc search-dialog-esc" aria-label="Close command history" onClick={close}><kbd>Esc</kbd></button>
        </SearchDialogHeader>

        <SearchDialogBody className="term-hist-results">
          <div className="term-hist-modes">
            {prefs.aiEnabled && <span className="term-hist-mode-switch" data-mode={aiMode ? "ai" : "local"} role="group" aria-label="Search with">
            <button type="button" disabled={staging} aria-pressed={!aiMode} onClick={() => { cancelRecall(); setAiMode(false); setIndex(0); setAiError(""); inputRef.current?.focus(); }}>Local search</button>
            <button type="button" disabled={staging} aria-pressed={aiMode} onClick={() => { setAiMode(true); setIndex(0); inputRef.current?.focus(); }}>Ask AI</button>
            </span>}
            {!aiMode ? <div className="term-hist-filters">
              <select aria-label="History order" title="Uses saved file order when timestamps were not recorded" value={sort} disabled={staging} onChange={(event) => { setSort(event.target.value as RecallSort); setIndex(0); }}>
                <option value="newest">Newest first</option>
                <option value="relevance">Best match</option>
                <option value="frequent" disabled={recallStats.size === 0}>Most run here</option>
              </select>
              <select aria-label="History filter" title="Outcomes come from this workspace's Timeline" value={filter} disabled={staging || recallStats.size === 0} onChange={(event) => { setFilter(event.target.value as RecallFilter); setIndex(0); }}>
                <option value="all">All commands</option>
                <option value="workspace">Run in this workspace</option>
                <option value="succeeded">Last run succeeded</option>
                <option value="failed">Last run failed</option>
              </select>
            </div> : <span className="term-hist-review-label">Review before sending</span>}
          </div>
          {!aiMode && search.approximate && <p className="term-hist-notice is-quiet">No literal matches. Showing approximate matches.</p>}
          {loadError && <div className="term-hist-notice" role="alert">
            <HugeiconsIcon icon={Alert02Icon} strokeWidth={1.75} aria-hidden="true" />
            <span>{loadError}</span>
            {onRetry && <button type="button" className="search-dialog-action" disabled={loading || staging} onClick={onRetry}>{loading ? "Loading…" : "Retry"}</button>}
          </div>}

          {aiMode && <div className="term-hist-recall" data-selectable="">
            <p>Review the commands below, then send your question and the checked entries to your selected AI provider. Local shell history is not your remote host’s history.</p>
            <details open={aiMatches === null}>
              <summary>Review {reviewedCandidates.length} of {snapshot.total} recorded commands</summary>
              {(snapshot.sensitiveExcluded > 0 || snapshot.omitted > 0) && <p>{snapshot.sensitiveExcluded} possible sensitive entries excluded · {snapshot.omitted} other entries outside this bounded sample</p>}
              <div className="term-hist-recall-candidates">
                {snapshot.candidates.map((candidate) => <label key={candidate.id}>
                  <input type="checkbox" checked={!excluded.has(candidate.id)} disabled={aiBusy} aria-label={`Include ${candidate.command}`} onChange={() => {
                    setExcluded((current) => { const next = new Set(current); if (next.has(candidate.id)) next.delete(candidate.id); else next.add(candidate.id); return next; });
                    setAiMatches(null); setAiError("");
                  }} />
                  <span><code>{candidate.command}</code><small>{historyRecallMetadata(candidate)}</small></span>
                </label>)}
                {!snapshot.candidates.length && <p>No eligible history entries in this sample.</p>}
              </div>
            </details>
            <div className="term-hist-recall-actions">
              <button type="button" disabled={aiBusy || loading || !query.trim() || !reviewedCandidates.length} onClick={() => { void findHistoryMatches(); }}>{aiBusy ? "Finding matches…" : "Find matches"}</button>
              {aiBusy && <button type="button" onClick={cancelRecall}>Stop</button>}
              <span>No commands are generated or executed.</span>
            </div>
          </div>}
          {aiMode && aiError && <div className="term-hist-notice is-danger" role="alert">
            <HugeiconsIcon icon={Alert02Icon} strokeWidth={1.75} aria-hidden="true" />
            <span>{aiError}</span>
          </div>}

          <div className="term-hist-list" id={listId} role="listbox" aria-label="History results" ref={listRef} aria-busy={staging || loading}>
            {aiMode ? aiMatches && (aiMatches.length ? aiMatches.map((candidate, resultIndex) => <button
              type="button" key={candidate.id} className="term-hist-item term-hist-recall-result search-dialog-row"
              id={`${listId}-${resultIndex}`} data-history-index={resultIndex} role="option" aria-selected={resultIndex === index} tabIndex={-1}
              disabled={staging} title={`Stage this history command: ${candidate.command}`} onMouseMove={(event) => highlightPointerRow(event, resultIndex)} onClick={() => { void choose(resultIndex); }}
            ><span><code>{candidate.command}</code><small>{historyRecallMetadata(candidate)}</small></span></button>)
              : <div className="term-hist-empty">No strong match in this reviewed sample. Try another description or local search.</div>) : <>
            {scored.length === 0 ? (
              <div className="term-hist-empty" role="status">
                {loading ? "Loading history…" : query.trim() || filter !== "all" ? <>
                  <strong>No matching history</strong>
                  <small>{filter !== "all" ? "Show all commands, or try different words."
                    : prefs.aiEnabled ? "Try fewer words, or describe the command with Ask AI." : "Try fewer or different words."}</small>
                  <small>{HISTORY_SEARCH_HINT}</small>
                </> : loadError ? <>
                  <strong>No commands from this terminal yet</strong>
                  <small>Commands you run here still appear. Saved history returns once it can be read.</small>
                </> : <>
                  <strong>No commands yet</strong>
                  <small>Commands you run in this terminal appear here, with your saved zsh or bash history.</small>
                </>}
              </div>
            ) : (
              page.map(({ command, matchIndices, recencyIndex }, pageIndex) => {
                const i = pageStart + pageIndex;
                const type = getCommandType(command);
                const row = rows?.[recencyIndex]?.command === command ? rows[recencyIndex] : undefined;
                const stats = recallStats.get(command);
                // One successful run says nothing the command does not; its count stays in the title.
                const runs = stats && stats.runs > 1 ? stats.runs : null;
                const date = row?.timestamp != null && Number.isFinite(new Date(row.timestamp * 1000).getTime())
                  ? new Date(row.timestamp * 1000) : null;
                return (
                  <button
                    key={`${i}-${command}`}
                    type="button"
                    id={`${listId}-${i}`} data-history-index={i} role="option" aria-selected={i === index}
                    tabIndex={-1}
                    className={`term-hist-item search-dialog-row${type === "comment" ? " comment" : ""}`}
                    disabled={staging}
                    onMouseMove={(event) => highlightPointerRow(event, i)}
                    onClick={() => { void choose(i); }}
                    title={[command, recallLabel(stats), date?.toLocaleString(), row?.source].filter(Boolean).join("\n")}
                  >
                    <span className="term-hist-item-icon" aria-hidden="true">
                      {ICONS[type]}
                    </span>
                    <span className="term-hist-row-body">
                      <span className="term-hist-command">
                        {matchIndices.length > 0 ? highlightText(command, matchIndices) : command}
                      </span>
                      {/* The spaces keep the parts apart in the row's accessible name. */}
                      {(runs || stats?.lastFailed || date) && <span className="term-hist-metadata">
                        {runs && <span> {runs} runs</span>}
                        {stats?.lastFailed && <span className="is-failed"> Failed</span>}
                        {date && <time dateTime={date.toISOString()}> {historyAge(date, now)}</time>}
                      </span>}
                    </span>
                  </button>
                );
              })
            )}
            </>}
          </div>
          {stageError && <div className="term-hist-notice term-hist-stage-error is-danger" role="alert" ref={stageErrorNodeRef}>
            <HugeiconsIcon icon={Alert02Icon} strokeWidth={1.75} aria-hidden="true" />
            <div>
              <strong>Could not stage history command</strong>
              <p>{stageError.message}</p>
              <code>{stageError.command}</code>
              {copyState === "copied" && <p role="status">Copied. Nothing was run.</p>}
              {copyError && <p>{copyError}</p>}
            </div>
            <button type="button" className="search-dialog-action" disabled={copyState === "copying"} onClick={() => { void copyCommand(stageError.command, true); }}>{copyState === "copying" ? "Copying…" : "Copy command"}</button>
          </div>}
          {!stageError && copyError && <div className="term-hist-notice is-danger" role="alert">
            <HugeiconsIcon icon={Alert02Icon} strokeWidth={1.75} aria-hidden="true" />
            <span>{copyError}</span>
          </div>}
        </SearchDialogBody>

        <SearchDialogFooter className="term-hist-footer">
          <span className="sr-only term-hist-footer-count">
            {aiMode ? aiMatches ? `${aiMatches.length} history match${aiMatches.length === 1 ? "" : "es"}` : "" : scored.length > 0
              ? `${scored.length} result${scored.length === 1 ? "" : "s"}`
              : query.trim()
                ? "0 results"
                : ""}
          </span>
          {/* The confirmation takes the hint's place, so nothing moves. */}
          {!stageError && copyState === "copied" ? <span role="status">Copied. Nothing was run.</span>
            : <span className="search-dialog-key"><kbd>↑↓</kbd> Navigate</span>}
          {!aiMode && scored.length > HISTORY_PAGE_SIZE && <span className="term-hist-pagination" role="group" aria-label="History result pages">
            <span>{(pageStart + 1).toLocaleString()}–{Math.min(pageStart + HISTORY_PAGE_SIZE, scored.length).toLocaleString()} of {scored.length.toLocaleString()}</span>
            <button type="button" aria-label="Previous" title="Previous page (Page Up)" disabled={staging || pageStart === 0} onClick={() => { setIndex(Math.max(0, pageStart - HISTORY_PAGE_SIZE)); inputRef.current?.focus(); }}><HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.75} aria-hidden="true" /></button>
            <button type="button" aria-label="Next" title="Next page (Page Down)" disabled={staging || pageStart + HISTORY_PAGE_SIZE >= scored.length} onClick={() => { setIndex(pageStart + HISTORY_PAGE_SIZE); inputRef.current?.focus(); }}><HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.75} aria-hidden="true" /></button>
          </span>}
          <span className="search-dialog-footer-end">
            <button type="button" className="search-dialog-action" disabled={staging || copyState === "copying" || !activeCommand}
              title="Copy the highlighted command without staging or running it" onClick={() => { void copyCommand(activeCommand); }}>Copy</button>
            <button type="button" className="search-dialog-action" disabled={staging || loading || !activeCommand}
              title="Save the highlighted command to Workflows; nothing is staged or run"
              onClick={() => {
                if (!openRef.current || stagingRef.current) return;
                if (activeCommand && captureSavedCommand(activeCommand, "terminal-history")) close();
              }}>Save command…</button>
            <span className={activeCommand || staging ? "search-dialog-key" : "search-dialog-key is-idle"}><kbd>↵</kbd> {staging ? "Staging…" : "Stage"}</span>
          </span>
        </SearchDialogFooter>
      </div>
    </>
  );
}
