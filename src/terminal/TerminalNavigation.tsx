import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import type { ScrollNavigationCommand, TerminalScrollNavigation } from "./scrollNavigation";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { requestWorkflowStepsCapture } from "../workflows/captureRequest";
import { toast } from "../toast";
import { investigateCommand } from "./investigateCommand";
import "./TerminalNavigation.css";

const HELP_DISMISSED_KEY = "husk.terminal.scroll-navigation.help-dismissed.v2";
const RANGE_STEPS = 10_000;
const clampRatio = (value: number) => Math.max(0, Math.min(1, value));
const number = (value: number) => Math.round(value).toLocaleString();

/** Workflow from observed commands: finished, successful commands whose exact
 *  text is known, oldest first, without immediate repeats. Sensitive,
 *  truncated, multiline and failed commands never qualify. */
export function observedWorkflowSteps(commands: readonly ScrollNavigationCommand[]): string[] {
  const steps: string[] = [];
  for (const command of [...commands].sort((left, right) => left.at - right.at)) {
    if (!command.command || command.exitCode !== 0) continue;
    if (steps[steps.length - 1] !== command.command) steps.push(command.command);
  }
  return steps.slice(-20);
}

/** "12 lines · 2.4s" for a finished command; nothing while it runs. */
export function commandSummary(command: { outputRows: number | null; durationMs: number | null }): string {
  const parts: string[] = [];
  if (command.outputRows !== null) parts.push(`${number(command.outputRows)} ${command.outputRows === 1 ? "line" : "lines"}`);
  if (command.durationMs !== null) {
    const seconds = command.durationMs / 1000;
    parts.push(seconds < 10 ? `${seconds.toFixed(1)}s` : seconds < 60 ? `${Math.round(seconds)}s` : `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`);
  }
  return parts.join(" · ");
}

function wasHelpDismissed(): boolean {
  try { return localStorage.getItem(HELP_DISMISSED_KEY) === "1"; }
  catch { return false; }
}

type Gesture = {
  mode: "scroll" | "preview";
  id: number;
  element: HTMLInputElement;
  startX: number;
  lastY: number;
  height: number;
  ratio: number;
};

/** View-only navigation. This component has no terminal write or command execution API. */
export function TerminalNavigation({ navigation, active, onFocus, onBusyChange, onReturnFocus }: {
  navigation: TerminalScrollNavigation;
  active: boolean;
  onFocus?: () => void;
  onBusyChange?: (busy: boolean) => void;
  onReturnFocus?: () => void;
}) {
  const state = useSyncExternalStore(navigation.subscribe, navigation.getSnapshot);
  const lastRows = useRef(state.rows);
  const [panel, setPanel] = useState<"commands" | "help" | null>(null);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(wasHelpDismissed);
  const [hint, setHint] = useState(false);
  const [precision, setPrecision] = useState(1);
  const [previewMode, setPreviewMode] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const range = useRef<HTMLInputElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const commandButton = useRef<HTMLButtonElement>(null);
  const helpButton = useRef<HTMLButtonElement>(null);
  const busyCallback = useRef(onBusyChange);
  busyCallback.current = onBusyChange;
  const id = useId();
  const usable = active && state.enabled;
  const busy = usable && (focused || state.peek !== null || panel !== null);

  // Removing a focused button does not reliably dispatch blur in WebViews.
  // Never leave the terminal input guard latched after conditional UI disappears.
  useLayoutEffect(() => {
    if (focused && !surface.current?.contains(document.activeElement)) setFocused(false);
  });

  function releasePointer() {
    const previous = gesture.current;
    gesture.current = null;
    if (previous) {
      delete previous.element.dataset.dragging;
      try {
        if (previous.element.hasPointerCapture(previous.id)) previous.element.releasePointerCapture(previous.id);
      } catch { /* The pointer or element may already have been detached. */ }
    }
  }

  function cancel() {
    releasePointer();
    setPrecision(1);
    navigation.cancelPeek();
  }

  useEffect(() => {
    navigation.setActive(active);
  }, [navigation, active]);

  useEffect(() => {
    if (!usable) {
      releasePointer();
      navigation.cancelPeek();
      setPanel(null);
      setFocused(false);
      setHint(false);
      setPrecision(1);
      setPreviewMode(false);
    }
  }, [navigation, usable]);

  useEffect(() => {
    if (usable && !state.atBottom && !dismissed) setHint(true);
  }, [usable, state.atBottom, dismissed]);

  useEffect(() => {
    if (!state.peek && gesture.current?.mode === "preview") { releasePointer(); setPrecision(1); }
  }, [state.peek]);

  useEffect(() => {
    if (lastRows.current !== state.rows) cancel();
    lastRows.current = state.rows;
  }, [navigation, state.rows]);

  useEffect(() => {
    const input = range.current;
    if (!input || !usable) return;
    let remainder = 0;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || !Number.isFinite(event.deltaY) || event.deltaY === 0
        || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const rows = navigation.getSnapshot().rows;
      const rowHeight = Math.max(1, (surface.current?.getBoundingClientRect().height || rows * 16) / Math.max(1, rows));
      const delta = event.deltaMode === 1 ? event.deltaY : event.deltaMode === 2 ? event.deltaY * rows : event.deltaY / rowHeight;
      // Trackpads emit sub-row deltas; preserve them rather than rounding every
      // event to zero. Reversing direction should respond immediately.
      if (Math.sign(delta) !== Math.sign(remainder)) remainder = 0;
      remainder += delta;
      const step = Math.trunc(remainder);
      remainder -= step;
      event.preventDefault();
      event.stopPropagation();
      cancel();
      if (step) navigation.scrollBy(step);
    };
    input.addEventListener("wheel", onWheel, { passive: false });
    return () => input.removeEventListener("wheel", onWheel);
  }, [navigation, usable]);

  // A live scrollbar gesture has no preview marker for the controller to
  // invalidate. Stop it when the pane's geometry changes instead of retaining
  // an obsolete pixel-to-row mapping.
  useEffect(() => {
    const element = surface.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    let previous = element.getBoundingClientRect();
    const observer = new ResizeObserver(() => {
      const next = element.getBoundingClientRect();
      if (previous.width !== next.width || previous.height !== next.height) cancel();
      previous = next;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [navigation, usable]);

  useEffect(() => { busyCallback.current?.(busy); }, [busy, onBusyChange]);
  useEffect(() => () => {
    releasePointer();
    navigation.cancelPeek();
    busyCallback.current?.(false);
  }, [navigation]);

  useEffect(() => {
    if (panel === "commands" && usable) search.current?.focus({ preventScroll: true });
  }, [panel, usable]);

  if (!usable) return null;

  function introduce() {
    if (!dismissed) setHint(true);
  }

  function dismissHint() {
    setHint(false);
    setDismissed(true);
    // Only this preference is persisted. Output, command labels and reading places stay in memory.
    try { localStorage.setItem(HELP_DISMISSED_KEY, "1"); } catch { /* In-memory dismissal still works. */ }
    helpButton.current?.focus({ preventScroll: true });
  }

  function startPointer(event: PointerEvent<HTMLInputElement>) {
    event.stopPropagation();
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    cancel();
    onFocus?.();
    introduce();
    setPanel(null);
    event.currentTarget.focus({ preventScroll: true });
    const rect = track.current!.getBoundingClientRect();
    const thumbRect = thumb.current!.getBoundingClientRect();
    const height = Math.max(1, rect.height - thumbRect.height);
    const current = navigation.getSnapshot();
    // Grabbing the thumb keeps its position; clicking the track centres the
    // thumb there. Subsequent movement keeps the original grab offset.
    const onThumb = event.clientY >= thumbRect.top && event.clientY <= thumbRect.bottom;
    const ratio = onThumb ? clampRatio(current.viewportRow / Math.max(1, current.baseRow))
      : clampRatio((event.clientY - rect.top - thumbRect.height / 2) / height);
    const mode = previewMode || event.altKey ? "preview" : "scroll";
    gesture.current = { mode, id: event.pointerId, element: event.currentTarget, startX: event.clientX, lastY: event.clientY, height, ratio };
    try { event.currentTarget.setPointerCapture(event.pointerId); }
    catch { cancel(); return; }
    // Preventing native range interaction can suppress :active in WebViews.
    // Tie the visual highlight to our captured gesture, including cancellation.
    event.currentTarget.dataset.dragging = "true";
    if (mode === "preview") navigation.beginPeek(ratio);
    else if (!onThumb) navigation.scrollToRatio(ratio);
  }

  function movePointer(event: PointerEvent<HTMLInputElement>) {
    event.stopPropagation();
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    event.preventDefault();
    const finer = current.mode === "preview" ? Math.pow(2, Math.min(8, Math.max(0, current.startX - event.clientX) / 42)) : 1;
    current.ratio = clampRatio(current.ratio + (event.clientY - current.lastY) / current.height / finer);
    current.lastY = event.clientY;
    setPrecision(finer);
    if (current.mode === "preview") navigation.movePeekTo(current.ratio);
    else navigation.scrollToRatio(current.ratio);
  }

  function finishPointer(event: PointerEvent<HTMLInputElement>) {
    event.stopPropagation();
    if (gesture.current?.id !== event.pointerId) return;
    event.preventDefault();
    const mode = gesture.current.mode;
    releasePointer();
    setPrecision(1);
    if (mode === "preview") navigation.commitPeek();
    // A normal scrollbar does not take keyboard ownership after the drag.
    // Restore typing only on an explicit completed gesture, never on cleanup.
    else onReturnFocus?.();
  }

  function rangeKey(event: KeyboardEvent<HTMLInputElement>) {
    event.stopPropagation();
    if (event.key === "Tab") { cancel(); return; }
    if (event.key === "Escape") {
      event.preventDefault();
      const wasPeeking = navigation.getSnapshot().peek !== null;
      cancel();
      if (!wasPeeking) { setHint(false); onReturnFocus?.(); }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      releasePointer();
      if (navigation.getSnapshot().peek) navigation.commitPeek();
      return;
    }
    const steps: Record<string, number> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1, PageUp: -state.rows, PageDown: state.rows };
    if (!(event.key in steps) && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    releasePointer();
    introduce();
    setPanel(null);
    setPrecision(1);
    if (!previewMode && !event.altKey && !navigation.getSnapshot().peek) {
      if (event.key === "Home" || event.key === "End") navigation.scrollToRatio(event.key === "Home" ? 0 : 1);
      else navigation.scrollBy(steps[event.key]);
      return;
    }
    if (!navigation.getSnapshot().peek) navigation.beginPeek();
    if (event.key === "Home" || event.key === "End") navigation.movePeekTo(event.key === "Home" ? 0 : 1);
    else navigation.movePeekBy(steps[event.key]);
  }

  function togglePanel(next: "commands" | "help") {
    cancel();
    setQuery("");
    setPanel(panel === next ? null : next);
  }

  function closePanel() {
    setPanel(null);
    (panel === "commands" ? commandButton : helpButton).current?.focus({ preventScroll: true });
  }

  /* Block actions (10A §20): the picker is the keyboard path to a command's
     output, so Copy and Ask Glyph live on its rows rather than on the
     decorative edge rule beside the output. */
  function retained(id: number) {
    const run = navigation.commandOutput(id);
    if (!run) toast({ title: "That output is no longer retained", message: "It has left terminal scrollback.", variant: "info" });
    return run;
  }
  function copyCommand(id: number) {
    const run = retained(id);
    if (!run) return;
    const text = `$ ${run.label}\n${run.output}${run.truncated ? "\n… (output shortened)" : ""}`.trim();
    void writeText(text)
      .then(() => toast({ title: run.truncated ? "Command and the first part of its output copied" : "Command and output copied", variant: "info" }))
      .catch(() => toast({ title: "Could not copy", variant: "error" }));
  }
  function askAbout(id: number) {
    const run = retained(id);
    if (!run) return;
    investigateCommand({ command: run.label, output: run.output, exitCode: run.exitCode, at: run.at });
    closePanel();
  }

  function jumpAndFocusRail(action: () => void) {
    cancel();
    action();
    // Latest and Reading place may remove the clicked button. Preserve a real,
    // visible keyboard destination instead of stranding focus on document.body.
    range.current?.focus({ preventScroll: true });
  }

  const commands = state.commands.slice(-200);
  const matches = [...commands].reverse().filter((command) => command.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const ratio = state.peek?.ratio ?? (state.baseRow ? state.viewportRow / state.baseRow : 1);
  const thumbHeight = `min(100%, max(16px, ${100 * state.rows / Math.max(1, state.baseRow + state.rows)}%))`;
  const previewLine = state.peek?.line ?? state.viewportRow;
  const previous = commands.some((command) => command.line < state.viewportRow);
  const next = commands.some((command) => command.line > state.viewportRow);
  const open = !state.atBottom || busy || hint || state.notice !== null;

  return <div ref={surface} className={`terminal-navigation${open ? " is-revealed" : ""}${state.peek ? " is-peeking" : ""}`}
    data-terminal-navigation="true" aria-label="Terminal output navigation"
    onPointerDown={(event) => { event.stopPropagation(); onFocus?.(); introduce(); }}
    onPointerUp={(event) => event.stopPropagation()}
    onMouseDown={(event) => event.stopPropagation()}
    onMouseUp={(event) => event.stopPropagation()}
    onMouseMove={(event) => event.stopPropagation()}
    onClick={(event) => event.stopPropagation()}
    onDoubleClick={(event) => event.stopPropagation()}
    onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}
    onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        const wasPeeking = navigation.getSnapshot().peek !== null;
        cancel();
        if (panel) closePanel();
        else if (!wasPeeking) { setHint(false); onReturnFocus?.(); }
      }
    }}
    onKeyUp={(event) => event.stopPropagation()}
    onFocusCapture={() => { setFocused(true); introduce(); }}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { setFocused(false); setPanel(null); cancel(); }
    }}>
    <div className="terminal-navigation-tools" role="group" aria-label="Output navigation controls">
      {commands.length > 1 && <>
        <button type="button" className="terminal-navigation-icon" title="Previous command output" aria-label="Previous command output" disabled={!previous}
          onClick={() => { cancel(); navigation.adjacentCommand(-1); }}>↑</button>
        <button type="button" className="terminal-navigation-icon" title="Next command output" aria-label="Next command output" disabled={!next}
          onClick={() => { cancel(); navigation.adjacentCommand(1); }}>↓</button>
      </>}
      {commands.length > 0 && <button ref={commandButton} type="button" aria-expanded={panel === "commands"} aria-controls={`${id}-commands`} title="Jump to retained command output; nothing runs"
        onClick={() => togglePanel("commands")}>Commands <span aria-hidden="true">⌄</span></button>}
      <button type="button" aria-label="Preview output before jumping" aria-pressed={previewMode}
        title="Optional preview mode · Alt/Option-drag also previews"
        onClick={() => { cancel(); setPanel(null); setPreviewMode(!previewMode); range.current?.focus({ preventScroll: true }); }}>Preview</button>
      <button ref={helpButton} type="button" className="terminal-navigation-icon" aria-label="Output navigation help" title="Output navigation help" aria-expanded={panel === "help"} aria-controls={`${id}-help`}
        onClick={() => togglePanel("help")}>?</button>
    </div>

    {state.baseRow > 0 && <div className="terminal-navigation-rail" data-scrollback={!state.atBottom || undefined}>
      <div ref={track} data-terminal-navigation-track="true" className="terminal-navigation-track" aria-hidden="true">
        {commands.slice(-60).map((command) => <span key={command.id} className={`terminal-navigation-mark${command.exitCode !== null && command.exitCode !== 0 ? " is-failed" : ""}`}
          style={{ top: `${clampRatio(command.line / Math.max(1, state.baseRow)) * 100}%` }} />)}
        {state.peek && <span className="terminal-navigation-origin" style={{ top: `${clampRatio(state.viewportRow / state.baseRow) * 100}%` }} />}
        <span ref={thumb} data-terminal-navigation-thumb="true" className="terminal-navigation-thumb"
          style={{ height: thumbHeight, top: `calc(${clampRatio(ratio) * 100}% - ${clampRatio(ratio)} * ${thumbHeight})` }} />
      </div>
      <input ref={range} data-terminal-navigation-rail="true" className="terminal-navigation-range" type="range" min={0} max={RANGE_STEPS} step={1} value={Math.round(clampRatio(ratio) * RANGE_STEPS)}
        aria-label="Browse retained terminal output" aria-orientation="vertical" aria-describedby={`${id}-keys`}
        aria-valuetext={`Retained row ${number(previewLine + 1)}${state.peek ? ", preview only; Enter to jump, Escape to cancel" : ""}`}
        title={previewMode ? "Preview mode · pull left for precision · release to jump · Esc cancels" : "Drag to scroll · Alt/Option-drag to preview"}
        onPointerDown={startPointer} onPointerMove={movePointer} onPointerUp={finishPointer}
        onPointerCancel={(event) => { event.stopPropagation(); cancel(); }}
        onLostPointerCapture={(event) => { if (gesture.current?.id === event.pointerId) cancel(); }}
        onKeyDown={rangeKey} onBlur={() => cancel()}
        onChange={(event) => {
          introduce();
          const value = Number(event.currentTarget.value) / RANGE_STEPS;
          if (previewMode || navigation.getSnapshot().peek) {
            if (!navigation.getSnapshot().peek) navigation.beginPeek();
            navigation.movePeekTo(value);
          } else navigation.scrollToRatio(value);
        }} />
    </div>}

    <span id={`${id}-keys`} className="terminal-navigation-sr">Arrow keys scroll one row. Page Up and Page Down scroll one screen. Home and End reach retained limits. Enable Preview to browse without moving output, then Enter jumps and Escape cancels. Escape returns to typing when no preview is open. Browsing does not pause jobs.</span>

    {state.peek && <aside className="terminal-navigation-card terminal-navigation-preview" aria-label="Output destination preview">
      <div className="terminal-navigation-card-heading"><strong>Peek · row {number(state.peek.line + 1)}</strong><span>{precision >= 1.5 ? `${number(precision)}× finer` : "Retained output"}</span></div>
      {state.peek.expired ? <p className="terminal-navigation-warning">This output is no longer retained. Cancel and choose another position.</p>
        : <pre>{state.peek.lines.join("\n") || "(blank output)"}</pre>}
      <div className="terminal-navigation-preview-tip">Release / Enter: jump · Esc: cancel</div>
      <div className="terminal-navigation-muted">Pull left to slow down. Jobs keep running.</div>
    </aside>}

    {panel === "commands" && <section id={`${id}-commands`} className="terminal-navigation-card terminal-navigation-commands" aria-label="Command output">
      <div className="terminal-navigation-card-heading"><strong>Command output</strong><button type="button" className="terminal-navigation-icon" aria-label="Close command picker" onClick={closePanel}>×</button></div>
      <input ref={search} type="search" aria-label="Filter retained commands" placeholder="Find a command…" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
      <div className="terminal-navigation-command-list">
        {matches.map((command) => <div key={command.id} className="terminal-navigation-command-row">
          <button type="button" className="terminal-navigation-command" aria-current={command.id === state.currentCommandId ? "location" : undefined}
            title={`Jump to output: ${command.label}`} onClick={() => { navigation.jumpCommand(command.id); closePanel(); }}>
            <span className="terminal-navigation-command-label">{command.label}</span>
            {command.exitCode !== null && command.exitCode !== 0 && <span className="terminal-navigation-failure">exit {command.exitCode}</span>}
          </button>
          {commandSummary(command) && <span className="terminal-navigation-command-meta">{commandSummary(command)}</span>}
          {command.endLine !== null && <button type="button" className="terminal-navigation-command-end"
            aria-label={`Jump to end of output: ${command.label}`} title="Jump to where this output ends"
            onClick={() => { navigation.jumpCommandEnd(command.id); closePanel(); }}>End</button>}
          {command.endLine !== null && <button type="button" className="terminal-navigation-command-end"
            aria-label={`Copy command and output: ${command.label}`} title="Copy the command and its retained output"
            onClick={() => copyCommand(command.id)}>Copy</button>}
          {command.endLine !== null && command.exitCode !== null && command.exitCode !== 0 && <button type="button" className="terminal-navigation-command-end"
            aria-label={`Ask Glyph about: ${command.label}`} title="Open Ask Glyph with this command and its output attached. Nothing is sent until you review it."
            onClick={() => askAbout(command.id)}>Ask</button>}
        </div>)}
        {!matches.length && <p className="terminal-navigation-muted">No matching retained commands.</p>}
      </div>
      {observedWorkflowSteps(matches).length > 0 && <button type="button" className="terminal-navigation-workflow"
        title="Review these successful commands as a workflow draft; nothing runs or saves until you choose"
        onClick={() => { requestWorkflowStepsCapture(observedWorkflowSteps(matches), "terminal-history"); closePanel(); }}>
        Save as workflow… <span>{observedWorkflowSteps(matches).length} {observedWorkflowSteps(matches).length === 1 ? "command" : "commands"}</span>
      </button>}
      <p className="terminal-navigation-muted">Nothing runs from this list. Up to 200 retained command starts.</p>
    </section>}

    {panel === "help" && <section id={`${id}-help`} className="terminal-navigation-card terminal-navigation-help" aria-label="How to navigate terminal output">
      <div className="terminal-navigation-card-heading"><strong>Browse without losing your place</strong><button type="button" className="terminal-navigation-icon" aria-label="Close navigation help" onClick={closePanel}>×</button></div>
      <p>Drag the right-edge scrollbar to move through output immediately. Mouse-wheel and two-finger trackpad scrolling work normally too.</p>
      <p>Want to look before jumping? Enable <strong>Preview</strong>, or hold <kbd>Alt/Option</kbd> when starting a drag. Pull left for finer movement. Release to jump; <kbd>Esc</kbd> cancels the preview. Ordinary scrolling stays where you leave it.</p>
      <p>Press <kbd>F6</kbd> from the terminal (without a text selection) to focus the scrollbar: <kbd>↑</kbd>/<kbd>↓</kbd> scroll a row, <kbd>Page Up</kbd>/<kbd>Page Down</kbd> scroll a screen, <kbd>Home</kbd>/<kbd>End</kbd> reach retained limits. In Preview mode these keys only preview; <kbd>Enter</kbd> jumps and <kbd>Esc</kbd> or <kbd>Tab</kbd> cancels. Press <kbd>Esc</kbd> without an open preview to return to typing.</p>
      <p><strong>Latest</strong> follows new output. <strong>Reading place</strong> returns after a jump. Browsing does not pause jobs or execute commands.</p>
      <p className="terminal-navigation-muted">Only output still in this terminal’s scrollback can be visited. Older output and reading places may expire. Command jumps need tracked starts; restored output may not have them.</p>
      {!dismissed && <button type="button" onClick={() => { dismissHint(); closePanel(); }}>Got it</button>}
    </section>}

    {hint && !dismissed && !panel && !state.peek && <aside className="terminal-navigation-card terminal-navigation-hint" aria-label="Terminal navigation tip">
      <div className="terminal-navigation-card-heading"><strong>Explore earlier output</strong><button type="button" className="terminal-navigation-icon" aria-label="Dismiss navigation tip" onClick={dismissHint}>×</button></div>
      <p>Drag the scrollbar to scroll immediately. Enable <strong>Preview</strong> or <kbd>Alt/Option</kbd>-drag to look before jumping. Jobs keep running.</p>
      <div className="terminal-navigation-hint-actions"><button type="button" onClick={() => setPanel("help")}>Keyboard &amp; help</button><button type="button" onClick={dismissHint}>Got it</button></div>
    </aside>}

    <div className="terminal-navigation-bottom">
      {state.notice && <div className="terminal-navigation-notice" role="status"><span>{state.notice}</span><button type="button" className="terminal-navigation-icon" aria-label="Dismiss navigation notice" onClick={() => { navigation.clearNotice(); helpButton.current?.focus({ preventScroll: true }); }}>×</button></div>}
      <div className="terminal-navigation-return">
        {state.canGoBack && <button type="button" title="Return to your previous reading place" onClick={() => jumpAndFocusRail(() => navigation.back())}>← Reading place</button>}
        {!state.atBottom && <button type="button" className="terminal-navigation-latest" title="Jump to latest output; jobs are already running" onClick={() => jumpAndFocusRail(() => navigation.latest())}>↓ Latest{state.hasNewOutput && <span className="terminal-navigation-new"> · new</span>}</button>}
      </div>
    </div>
  </div>;
}
