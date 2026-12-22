import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import type { Prefs } from "../preferences";
import { terminalOptionsFor } from "../../terminal/terminalOptions";

/* Static, synthetic sample output. The Studio terminal has no PTY, never runs
   a command and accepts no input; it only renders these bytes with exactly
   the options a live terminal would receive after Apply. */
const ESC = "\x1b[";
const prompt = `${ESC}32m❯${ESC}0m ${ESC}36m~/fixture-app${ESC}0m `;
const swatches = (base: number) => Array.from({ length: 8 }, (_, i) => `${ESC}${base + i}m  ${ESC}0m`).join("");
export const STUDIO_LINES = [
  `${prompt}git status -sb`,
  `${ESC}32m## main${ESC}0m...${ESC}31morigin/main${ESC}0m`,
  ` ${ESC}31mM${ESC}0m src/terminal.ts`,
  `${ESC}31m??${ESC}0m notes/draft.md`,
  `${prompt}${ESC}2m# ANSI palette${ESC}0m`,
  `${swatches(40)}  ${ESC}1mbold${ESC}0m ${ESC}3mitalic${ESC}0m`,
  `${swatches(100)}  ${ESC}33mwarn${ESC}0m ${ESC}35mnote${ESC}0m`,
  `${prompt}ls`,
  `README.md  package.json  ${ESC}1;34msrc/${ESC}0m  ${ESC}1;34mnotes/${ESC}0m`,
  `${prompt}`,
];
export const STUDIO_SAMPLE = STUDIO_LINES.join("\r\n");

/** The sample cut to the grid: it always starts at its first line and ends at
 *  a prompt, so large type shows less of it rather than scrolling it away. */
export function studioSampleFor(rows: number): string {
  if (rows >= STUDIO_LINES.length) return STUDIO_SAMPLE;
  const keep = Math.max(1, rows - 1);
  return [...STUDIO_LINES.slice(0, keep), STUDIO_LINES[STUDIO_LINES.length - 1]].slice(0, Math.max(1, rows)).join("\r\n");
}

/** xterm options for the Studio stage: the live builder plus preview-only
 *  settings (no input, and the cursor shape stays visible when unfocused). */
export function studioTerminalOptions(prefs: Prefs) {
  const options = terminalOptionsFor(prefs);
  return { ...options, disableStdin: true, cursorInactiveStyle: options.cursorStyle, scrollback: 0 };
}

/** Grid size each stage terminal was last painted at. */
const paintedSize = new WeakMap<Terminal, string>();

/** Fit the grid to the stage and, on first paint or when its size changed,
 *  write the sample again from a clean screen. */
function paint(term: Terminal, fit: FitAddon) {
  try { fit.fit(); } catch { /* hidden or zero-sized */ }
  const size = `${term.cols}x${term.rows}`;
  if (paintedSize.get(term) === size) return;
  paintedSize.set(term, size);
  term.reset();
  term.write(studioSampleFor(term.rows));
}

export function StudioTerminal({ prefs, padding }: { prefs: Prefs; padding: string }) {
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<{ term: Terminal; fit: FitAddon } | null>(null);
  const options = studioTerminalOptions(prefs);
  const signature = JSON.stringify(options);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const term = new Terminal(studioTerminalOptions(prefs));
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(node);
    terminal.current = { term, fit };
    // Fit first, then paint: shrinking a written grid would push the first
    // sample lines into a zero-line scrollback and lose them.
    const refit = () => { paint(term, fit); };
    refit();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refit);
    observer?.observe(node);
    // Cell metrics change when the chosen webfont finishes loading.
    let live = true;
    void document.fonts?.ready.then(() => { if (live) refit(); });
    return () => { live = false; observer?.disconnect(); term.dispose(); terminal.current = null; };
    // Created once; later option changes are applied in place below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const current = terminal.current;
    if (!current) return;
    const next = studioTerminalOptions(prefs);
    current.term.options = next;
    // Metrics changed: recompute the grid so wrapping matches a real pane.
    requestAnimationFrame(() => paint(current.term, current.fit));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, padding]);

  return (
    <div className="studio-terminal" style={{ padding, backgroundColor: options.theme.background }} data-padding={padding}>
      {/* Inert: xterm's hidden textarea would otherwise be a Tab stop that
          swallows Tab (a keyboard trap) inside a preview that takes no input. */}
      <div ref={host} className="studio-terminal-host" aria-hidden="true" inert />
    </div>
  );
}
