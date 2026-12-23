import { useCallback, useEffect, useRef, useState } from "react";
import { getShellHistory } from "../shellHistory";
import { getPrefs } from "../settings/preferences";
import { getPromptPosition } from "../ai/terminalContext";
import { isSingleLineCommand } from "../ai/terminalContext";
import { loadWorkflows } from "../workflows/store";
import type { TerminalHandle } from "./registry";
import { rankSuggestions, type Suggestion } from "./suggestions/engine";

export type { Suggestion };

/** Shell history is re-read at most this often while suggestions are used,
 * so commands run in other terminals appear without a remount. */
const HISTORY_REFRESH_MS = 30_000;

/** Single-step saved commands without input placeholders. */
function savedCommands(): { name: string; command: string }[] {
  try {
    return loadWorkflows()
      .filter((w) => w.steps.length === 1 && !w.steps[0].includes("{{"))
      .map((w) => ({ name: w.name, command: w.steps[0].trim() }));
  } catch {
    return [];
  }
}

export interface AutocompleteState {
  visible: boolean;
  suggestions: Suggestion[];
  selectedIndex: number;
  position: { x: number; y: number } | null;
}

export function useAutocomplete(
  handleRef: React.MutableRefObject<TerminalHandle | null>,
) {
  const historyRef = useRef<string[]>([]);
  const historyLoadedAtRef = useRef(0);
  const [state, setState] = useState<AutocompleteState>({
    visible: false,
    suggestions: [],
    selectedIndex: 0,
    position: null,
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const checkTimerRef = useRef<number>(0);
  const retryCountRef = useRef(0);

  const loadHistory = useCallback(() => {
    historyLoadedAtRef.current = Date.now();
    getShellHistory(500)
      .then((rows) => {
        const seen = new Set<string>();
        const unique: string[] = [];
        for (const row of rows) {
          if (!seen.has(row.command)) {
            seen.add(row.command);
            unique.push(row.command);
          }
        }
        historyRef.current = unique;
      })
      .catch(() => {});
  }, []);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const calculatePosition = useCallback((): { x: number; y: number } | null => {
    const handle = handleRef.current;
    const term = handle?.getTerm();
    if (!term || !term.element) return null;
    const buf = term.buffer.active;
    const screenEl = (term.element.querySelector(".xterm-screen") as HTMLElement | null) ?? term.element;
    const rect = screenEl.getBoundingClientRect();
    const style = window.getComputedStyle(screenEl);
    const padL = parseFloat(style.paddingLeft) || 0;
    const padR = parseFloat(style.paddingRight) || 0;
    const cellW = (rect.width - padL - padR) / term.cols;
    const cellH = rect.height / term.rows;
    if (!Number.isFinite(cellW) || !Number.isFinite(cellH) || cellW <= 0 || cellH <= 0) return null;

    const x = rect.left + buf.cursorX * cellW + padL;
    const y = rect.top + (buf.cursorY + 1) * cellH;
    return { x, y };
  }, [handleRef]);

  const check = useCallback(() => {
    const handle = handleRef.current;
    const term = handle?.getTerm();
    if (!term) return;

    const buf = term.buffer.active;
    const prompt = getPromptPosition();

    if (!prompt) {
      setState((s) => ({ ...s, visible: false }));
      return;
    }

    // Use current cursor row as source of truth — stored prompt.row can
    // be stale if async prompt output (git status etc.) scrolls after B.
    const curRow = buf.cursorY + buf.viewportY;
    prompt.row = curRow;

    // Same buffer-index bug as the /ai line reader had: cursorY is
    // viewport-relative, getLine() is absolute.
    const line = buf.getLine(buf.baseY + buf.cursorY)?.translateToString(true) ?? "";
    // Only consider text from prompt column to cursor position — the
    // buffer line may have residual characters from previous output
    // or prompt framework artifacts beyond the cursor.
    const input = line.slice(prompt.col, buf.cursorX).trimStart();

    if (!input || input.length < 1) {
      // PTY echo may not have arrived yet — retry once
      if (retryCountRef.current < 1) {
        retryCountRef.current += 1;
        checkTimerRef.current = window.setTimeout(check, 100);
        return;
      }
      retryCountRef.current = 0;
      setState((s) => ({ ...s, visible: false }));
      return;
    }

    retryCountRef.current = 0;

    // Only show autocomplete when cursor is at end of input
    if (buf.cursorX < prompt.col + input.length) {
      setState((s) => ({ ...s, visible: false }));
      return;
    }

    /* Phase 09 audit: accepting appends only the rest of the entry, so the
       typed prefix must match exactly (a case-insensitive match turned "GIT"
       into "GIT status"), and multi-line history entries are never offered:
       their embedded newline would run the first line on Tab. */
    if (Date.now() - historyLoadedAtRef.current > HISTORY_REFRESH_MS) loadHistory();
    const prefs = getPrefs();
    const suggestions = rankSuggestions({
      input,
      session: handle?.getRecentHistory?.().map((row) => row.command) ?? [],
      history: historyRef.current,
      saved: prefs.terminalSavedSuggestions === false ? [] : savedCommands(),
      composer: prefs.terminalCommandSpecs !== false,
    });

    if (suggestions.length === 0) {
      setState((s) => ({ ...s, visible: false }));
      return;
    }

    const position = calculatePosition();
    setState({
      visible: true,
      suggestions,
      selectedIndex: 0,
      position,
    });
  }, [calculatePosition, handleRef, loadHistory]);

  const scheduleCheck = useCallback(() => {
    clearTimeout(checkTimerRef.current);
    retryCountRef.current = 0;
    // Settings → Terminal → Suggestions: Off means no dropdown and no work.
    if (getPrefs().terminalSuggestions === "off") {
      if (stateRef.current.visible) setState((s) => ({ ...s, visible: false }));
      return;
    }
    checkTimerRef.current = window.setTimeout(check, 150);
  }, [check]);

  const accept = useCallback(
    (index?: number) => {
      const idx = index ?? stateRef.current.selectedIndex;
      const suggestion = stateRef.current.suggestions[idx];
      if (!suggestion) return;

      const remaining = suggestion.command.slice(suggestion.highlight.length);
      if (remaining && isSingleLineCommand(suggestion.command)) {
        handleRef.current?.write(remaining);
      }
      setState((s) => ({ ...s, visible: false }));
    },
    [handleRef],
  );

  const navigate = useCallback((delta: number) => {
    setState((s) => {
      if (!s.visible) return s;
      const next = s.selectedIndex + delta;
      if (next < 0 || next >= s.suggestions.length) return s;
      return { ...s, selectedIndex: next };
    });
  }, []);

  const dismiss = useCallback(() => {
    setState((s) => ({ ...s, visible: false }));
  }, []);

  return { state, stateRef, scheduleCheck, accept, navigate, dismiss };
}
