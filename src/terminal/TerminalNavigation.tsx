import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import type { TerminalScrollNavigation } from "./scrollNavigation";
import "./TerminalNavigation.css";

const HELP_DISMISSED_KEY = "husk.terminal.scroll-navigation.help-dismissed.v1";
const RANGE_STEPS = 10_000;
const clampRatio = (value: number) => Math.max(0, Math.min(1, value));
const number = (value: number) => Math.round(value).toLocaleString();

function wasHelpDismissed(): boolean {
  try { return localStorage.getItem(HELP_DISMISSED_KEY) === "1"; }
  catch { return false; }
}

type Gesture = {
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
  const [panel, setPanel] = useState<"commands" | "help" | null>(null);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(wasHelpDismissed);
  const [hint, setHint] = useState(false);
  const [precision, setPrecision] = useState(1);
  const gesture = useRef<Gesture | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const range = useRef<HTMLInputElement>(null);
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
    }
  }, [navigation, usable]);

  useEffect(() => {
    if (usable && !state.atBottom && !dismissed) setHint(true);
  }, [usable, state.atBottom, dismissed]);

  useEffect(() => {
    if (!state.peek && gesture.current) { releasePointer(); setPrecision(1); }
  }, [state.peek]);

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
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = clampRatio((event.clientY - rect.top) / Math.max(1, rect.height));
    gesture.current = { id: event.pointerId, element: event.currentTarget, startX: event.clientX, lastY: event.clientY, height: Math.max(1, rect.height), ratio };
    navigation.beginPeek(ratio);
    try { event.currentTarget.setPointerCapture(event.pointerId); }
    catch { cancel(); }
  }

  function movePointer(event: PointerEvent<HTMLInputElement>) {
    event.stopPropagation();
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    event.preventDefault();
    const finer = Math.pow(2, Math.min(8, Math.max(0, current.startX - event.clientX) / 42));
    current.ratio = clampRatio(current.ratio + (event.clientY - current.lastY) / current.height / finer);
    current.lastY = event.clientY;
    setPrecision(finer);
    navigation.movePeekTo(current.ratio);
  }

  function finishPointer(event: PointerEvent<HTMLInputElement>) {
    event.stopPropagation();
    if (gesture.current?.id !== event.pointerId) return;
    event.preventDefault();
    releasePointer();
    setPrecision(1);
    navigation.commitPeek();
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
    if (event.key === "Enter") { event.preventDefault(); releasePointer(); navigation.commitPeek(); return; }
    const steps: Record<string, number> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1, PageUp: -state.rows, PageDown: state.rows };
    if (!(event.key in steps) && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    releasePointer();
    introduce();
    setPanel(null);
    setPrecision(1);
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
      <button ref={helpButton} type="button" className="terminal-navigation-icon" aria-label="Output navigation help" title="Output navigation help" aria-expanded={panel === "help"} aria-controls={`${id}-help`}
        onClick={() => togglePanel("help")}>?</button>
    </div>

    {state.baseRow > 0 && <div className="terminal-navigation-rail">
      <div className="terminal-navigation-track" aria-hidden="true">
        {commands.slice(-60).map((command) => <span key={command.id} className={`terminal-navigation-mark${command.exitCode !== null && command.exitCode !== 0 ? " is-failed" : ""}`}
          style={{ top: `${clampRatio(command.line / Math.max(1, state.baseRow)) * 100}%` }} />)}
        {state.peek && <span className="terminal-navigation-origin" style={{ top: `${clampRatio(state.viewportRow / state.baseRow) * 100}%` }} />}
        <span className="terminal-navigation-thumb" style={{ top: `${clampRatio(ratio) * 100}%` }} />
      </div>
      <input ref={range} data-terminal-navigation-rail="true" className="terminal-navigation-range" type="range" min={0} max={RANGE_STEPS} step={1} value={Math.round(clampRatio(ratio) * RANGE_STEPS)}
        aria-label="Browse retained terminal output" aria-orientation="vertical" aria-describedby={`${id}-keys`}
        aria-valuetext={`Retained row ${number(previewLine + 1)}${state.peek ? ", preview only; Enter to jump, Escape to cancel" : ""}`}
        title="Drag to preview · pull left for precision · release to jump · Esc cancels"
        onPointerDown={startPointer} onPointerMove={movePointer} onPointerUp={finishPointer}
        onPointerCancel={(event) => { event.stopPropagation(); cancel(); }}
        onLostPointerCapture={(event) => { if (gesture.current?.id === event.pointerId) cancel(); }}
        onKeyDown={rangeKey} onBlur={() => cancel()}
        onChange={(event) => { introduce(); if (!navigation.getSnapshot().peek) navigation.beginPeek(); navigation.movePeekTo(Number(event.currentTarget.value) / RANGE_STEPS); }} />
    </div>}

    <span id={`${id}-keys`} className="terminal-navigation-sr">Arrow keys preview one row. Page Up and Page Down preview one screen. Home and End preview retained limits. Enter jumps. Escape or Tab cancels. Browsing does not pause jobs.</span>

    {state.peek && <aside className="terminal-navigation-card terminal-navigation-preview" aria-label="Output destination preview">
      <div className="terminal-navigation-card-heading"><strong>Peek · row {number(state.peek.line + 1)}</strong><span>{precision >= 1.5 ? `${number(precision)}× finer` : "Retained output"}</span></div>
      {state.peek.expired ? <p className="terminal-navigation-warning">This output is no longer retained. Cancel and choose another position.</p>
        : <pre>{state.peek.lines.join("\n") || "(blank output)"}</pre>}
      <div className="terminal-navigation-preview-tip">Release / Enter: jump · Esc: cancel</div>
      <div className="terminal-navigation-muted">Pull left to slow down. Jobs keep running.</div>
    </aside>}

    {panel === "commands" && <section id={`${id}-commands`} className="terminal-navigation-card terminal-navigation-commands" aria-label="Jump to command output">
      <div className="terminal-navigation-card-heading"><strong>Command output</strong><button type="button" className="terminal-navigation-icon" aria-label="Close command picker" onClick={closePanel}>×</button></div>
      <input ref={search} type="search" aria-label="Filter retained commands" placeholder="Find a command…" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
      <div className="terminal-navigation-command-list">
        {matches.map((command) => <button key={command.id} type="button" className="terminal-navigation-command" aria-current={command.id === state.currentCommandId ? "location" : undefined}
          title={`Jump to output: ${command.label}`} onClick={() => { navigation.jumpCommand(command.id); closePanel(); }}>
          <span className="terminal-navigation-command-label">{command.label}</span>
          {command.exitCode !== null && command.exitCode !== 0 && <span className="terminal-navigation-failure">exit {command.exitCode}</span>}
        </button>)}
        {!matches.length && <p className="terminal-navigation-muted">No matching retained commands.</p>}
      </div>
      <p className="terminal-navigation-muted">Jump only; nothing runs. Up to 200 retained command starts.</p>
    </section>}

    {panel === "help" && <section id={`${id}-help`} className="terminal-navigation-card terminal-navigation-help" aria-label="How to navigate terminal output">
      <div className="terminal-navigation-card-heading"><strong>Browse without losing your place</strong><button type="button" className="terminal-navigation-icon" aria-label="Close navigation help" onClick={closePanel}>×</button></div>
      <p>Drag the right edge to preview output. Pull left for finer movement. Release to jump; <kbd>Esc</kbd> cancels.</p>
      <p>Press <kbd>F6</kbd> from the terminal (without a text selection) to focus the edge slider: <kbd>↑</kbd>/<kbd>↓</kbd> move a row, <kbd>Page Up</kbd>/<kbd>Page Down</kbd> move a screen, <kbd>Home</kbd>/<kbd>End</kbd> reach retained limits. <kbd>Enter</kbd> jumps; <kbd>Esc</kbd> or <kbd>Tab</kbd> cancels. Press <kbd>Esc</kbd> again to return to typing.</p>
      <p><strong>Latest</strong> follows new output. <strong>Reading place</strong> returns after a jump. Browsing does not pause jobs or execute commands.</p>
      <p className="terminal-navigation-muted">Only output still in this terminal’s scrollback can be visited. Older output and reading places may expire. Command jumps need tracked starts; restored output may not have them.</p>
      {!dismissed && <button type="button" onClick={() => { dismissHint(); closePanel(); }}>Got it</button>}
    </section>}

    {hint && !dismissed && !panel && !state.peek && <aside className="terminal-navigation-card terminal-navigation-hint" aria-label="Terminal navigation tip">
      <div className="terminal-navigation-card-heading"><strong>Explore earlier output</strong><button type="button" className="terminal-navigation-icon" aria-label="Dismiss navigation tip" onClick={dismissHint}>×</button></div>
      <p>Drag the right edge; pull left for precision. Release to jump, <kbd>Esc</kbd> to cancel. Jobs keep running.</p>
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
