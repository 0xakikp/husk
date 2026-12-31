import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { HugeiconsIcon } from "@hugeicons/react";
import "./terminalControls.css";
import "./FailureStrip.css";
import { ArrowDown01Icon, Cancel01Icon, Copy01Icon, RepeatIcon, SparklesIcon } from "@hugeicons/core-free-icons";

import {
  FAILURE_KIND_LABEL,
  clearFailure,
  expandFailure,
  useFailure,
} from "./failureStore";
import { investigateCommand } from "./investigateCommand";
import { toast } from "../toast";
import { retryFailure } from "./retryFailure";
import { getSessionHandle } from "./registry";
import { motionEnabled } from "../styles/motion";

const LEAVE_MS = 120;
/** Space between the note and the failed pane's edges. */
const INSET = 8;
/** The widest the note grows, however wide the pane is. */
const MAX_WIDTH = 640;
/** Room the single-line layout needs besides the command and its hints: the
 *  label, the exit code, the actions and the padding between them. */
const SINGLE_LINE_FIXED = 392;
/** Approximate advances of one 12 px monospace and one 12 px interface character. */
const MONO_ADVANCE = 7.25;
const SANS_ADVANCE = 6.6;

/** Below this much visible pane, a cover such as Ask Glyph's overlay leaves
 *  no honest room for the note: it waits, kept in the failure store. */
const MIN_ROOM = 220;

export type FailurePlace = { right: number; bottom: number; room: number; covered?: boolean };
export type FailureLayout = "single" | "two-line";
export type FailureRoom = "wide" | "compact" | "narrow";

/** Show a command honestly: control, zero-width and bidirectional formatting
 *  characters become a visible marker, so what the note shows (and what Retry
 *  would send) cannot be disguised. Newlines stay only where asked for. */
export function visibleCommand(command: string, keepNewlines = false): string {
  const marked = command.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "\ufffd");
  return keepNewlines ? marked : marked.replace(/\s*\n\s*/g, " ").trim();
}

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom" | "width" | "height">;

/** The failed pane's bottom-right corner, relative to the note's anchor: the
 *  note floats there and takes no layout space, so the terminal keeps its size.
 *  Covers are surfaces drawn over the pane, such as Ask Glyph docked as an
 *  overlay: the note keeps to the part of the pane they leave visible, so it
 *  never sits on the composer, and waits while they hide the pane. */
export function measurePlace(anchor: Box, screen: Box | null, covers: readonly Box[] = []): FailurePlace | null {
  if (!screen || screen.width < 2 || screen.height < 2) return null;
  let left = screen.left;
  let right = screen.right;
  for (const cover of covers) {
    if (cover.width < 2 || cover.height < 2) continue;
    // Only a cover over the pane's bottom edge, where the note sits, matters.
    if (cover.top >= screen.bottom - INSET || cover.bottom <= screen.bottom - INSET) continue;
    if (cover.right <= left || cover.left >= right) continue;
    if (cover.left <= left + INSET && cover.right >= right - INSET) { left = right; break; }
    if (cover.left > left && cover.right >= right - INSET) right = cover.left;
    else if (cover.right < right && cover.left <= left + INSET) left = cover.right;
  }
  const room = Math.round(Math.max(0, right - left - INSET * 2));
  return {
    right: Math.round(Math.max(0, anchor.right - right) + INSET),
    bottom: Math.round(Math.max(0, anchor.top - screen.bottom) + INSET),
    room,
    ...(room < MIN_ROOM ? { covered: true } : {}),
  };
}

/** Surfaces that can be drawn over a pane in this workspace layer: Ask Glyph's
 *  side dock (an overlay when the terminal is too narrow beside it). Looked
 *  for anywhere in the layer: the row sits inside the Session outline's frame. */
function coversNear(anchor: HTMLElement): HTMLElement[] {
  const layer = anchor.parentElement;
  return layer ? [...layer.querySelectorAll<HTMLElement>(".precision-surface-row > .composer-dock-side")] : [];
}

export function roomFor(width: number): FailureRoom {
  return width >= 520 ? "wide" : width >= 340 ? "compact" : "narrow";
}

/** One line while the command fits beside the label, the hints shown and the
 *  actions; otherwise the command takes a second line of its own (always, in
 *  compact and narrow panes, but for the shortest commands). Decided from the
 *  text, never from a measurement of the note, so it cannot flicker. */
export function layoutFor(command: string, width: number, hints = ""): FailureLayout {
  const room = Math.min(width, MAX_WIDTH) - SINGLE_LINE_FIXED - (hints ? hints.length * SANS_ADVANCE + 16 : 0);
  return visibleCommand(command).length * MONO_ADVANCE <= room ? "single" : "two-line";
}

const sentence = (text: string) => text ? text[0].toUpperCase() + text.slice(1) : text;

/** One key per failure record (each failure is a new record; collapsing keeps it),
 *  so two failures in the same millisecond are still two failures. */
const recordKeys = new WeakMap<object, number>();
let lastRecordKey = 0;
function keyFor(record: object): number {
  let key = recordKeys.get(record);
  if (key === undefined) { key = ++lastRecordKey; recordKeys.set(record, key); }
  return key;
}

/** Pointer presses on the note never move keyboard focus out of the terminal;
 *  the keyboard reaches the same buttons with Tab. */
const keepTerminalFocus = (event: ReactMouseEvent) => event.preventDefault();

/** Follow the failed pane's corner as panes, the sidebar or the window change size. */
function useFailurePlace(leafId: number | null, active: boolean) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<FailurePlace | null>(null);
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!active || leafId == null || !anchor) return;
    const screen = getSessionHandle(leafId)?.getScreenElement() ?? null;
    let covers = coversNear(anchor);
    const read = () => setPlace((previous) => {
      const next = measurePlace(anchor.getBoundingClientRect(), screen?.getBoundingClientRect() ?? null, covers.map((cover) => cover.getBoundingClientRect()));
      return previous && next && previous.right === next.right && previous.bottom === next.bottom && previous.room === next.room && previous.covered === next.covered ? previous : next;
    });
    read();
    let frame = 0;
    const later = () => {
      if (typeof requestAnimationFrame !== "function") { read(); return; }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(later) : null;
    if (screen) observer?.observe(screen);
    if (anchor.parentElement) observer?.observe(anchor.parentElement);
    for (const cover of covers) observer?.observe(cover);
    // The dock opening, closing or becoming an overlay changes the row's
    // children or the dock's class; neither always resizes what is observed.
    const row = anchor.parentElement?.querySelector(".precision-surface-row");
    const watcher = row && typeof MutationObserver === "function" ? new MutationObserver(() => {
      const next = coversNear(anchor);
      for (const cover of next) {
        if (covers.includes(cover)) continue;
        observer?.observe(cover);
        watcher?.observe(cover, { attributes: true, attributeFilter: ["class", "style"] });
      }
      covers = next;
      later();
    }) : null;
    if (row) watcher?.observe(row, { childList: true });
    for (const cover of covers) watcher?.observe(cover, { attributes: true, attributeFilter: ["class", "style"] });
    window.addEventListener("resize", later);
    return () => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
      observer?.disconnect();
      watcher?.disconnect();
      window.removeEventListener("resize", later);
    };
  }, [leafId, active]);
  return { anchorRef, place };
}

/**
 * Command failure notification (Glyph CORE). Belongs to one pane and appears
 * only after a completed command exited non-zero, using the existing failure
 * store and lifecycle: one note per pane, replaced by the next failure, never
 * stacked. Earlier failures stay in the terminal's own command history.
 *
 * - It floats over the failed pane's bottom-right corner on the Focus
 *   Capsule's raised material and takes no layout space, so showing,
 *   collapsing, expanding or dismissing it never resizes the terminal or its
 *   PTY.
 * - Investigate is the one AI action: it opens Ask Glyph with the command and
 *   output attached and a drafted question. Nothing is sent until the person
 *   reviews it and presses Enter.
 * - Retry keeps every safeguard in retryFailure (prompt readiness, scope).
 * - It never takes focus: pointer presses leave the keyboard in the terminal,
 *   and dismissing returns focus there.
 * - Nothing is written into the terminal's own output.
 */
export function FailureStrip({ leafId }: { leafId: number | null }) {
  const entry = useFailure(leafId);
  const retryLocks = useRef(new Set<number>());
  const [retrying, setRetrying] = useState<ReadonlySet<number>>(() => new Set());
  const [leaving, setLeaving] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const leaveTimer = useRef<number>(0);
  const fullId = useId();
  const { anchorRef, place } = useFailurePlace(leafId, entry != null);
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);
  // A new failure in the same pane always enters fresh, with the command folded:
  // the note is keyed by the failure, so its entry plays again (a repeated
  // failure, after Retry for example, is visibly a new one).
  const recordKey = entry ? keyFor(entry.record) : 0;
  useEffect(() => { setLeaving(false); setShowFull(false); }, [recordKey]);
  if (!entry || leafId == null) return null;
  // Covered by Ask Glyph: keep the anchor to measure from, show nothing over
  // the composer. The failure stays in the store and returns with the pane.
  if (place?.covered) return <div ref={anchorRef} className="failure-anchor" data-covered="true" />;
  const { record, collapsed } = entry;
  const kindLabel = sentence(FAILURE_KIND_LABEL[record.kind]);
  const exit = record.exitCode == null ? null : `exit ${record.exitCode}`;
  const preview = visibleCommand(record.command) || "command";
  const width = place?.room ?? MAX_WIDTH;
  const room = roomFor(width);
  // The hints the note will show beside the command (the kind is hidden below wide).
  const hints = [room === "wide" ? kindLabel : "", record.sensitive ? "Possible secrets" : ""].filter(Boolean).join(" ");
  const layout = layoutFor(record.command, width, hints);
  const style = {
    "--failure-right": `${place?.right ?? 12}px`,
    "--failure-bottom": `${place?.bottom ?? INSET}px`,
    "--failure-room": `${Math.min(width, MAX_WIDTH)}px`,
  } as CSSProperties;

  const investigate = () => investigateCommand({
    command: record.command,
    output: record.output,
    exitCode: record.exitCode,
    at: record.at,
  });

  const copyError = () => {
    const text = `$ ${record.command}\n${record.output}`.trim();
    void writeText(text)
      .then(() => toast({ title: "Command and output copied", variant: "info" }))
      .catch(() => toast({ title: "Could not copy", variant: "error" }));
  };

  /* Retry is always an explicit click. Glyph never retries on its own. */
  const retry = async () => {
    if (retryLocks.current.has(leafId) || !record.command.trim()) return;
    retryLocks.current.add(leafId);
    setRetrying(new Set(retryLocks.current));
    try {
      // Production Guard can leave the command at the prompt instead of
      // running it: say so, since nothing visibly ran.
      if (await retryFailure(leafId, record) === "staged") {
        toast({
          title: "Typed at the prompt, not run",
          message: "Production Guard leaves this command for you to read. Press Enter in the terminal to run it.",
          variant: "info",
        });
      }
    } catch (error) {
      toast({
        title: "Could not retry command",
        message: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    } finally {
      retryLocks.current.delete(leafId);
      setRetrying(new Set(retryLocks.current));
    }
  };

  const dismiss = () => {
    const done = () => {
      clearFailure(leafId);
      getSessionHandle(leafId)?.focus();
    };
    // The OS's reduced motion and Glyph's Animations off both leave at once.
    if (!motionEnabled()) { done(); return; }
    setLeaving(true);
    leaveTimer.current = window.setTimeout(done, LEAVE_MS);
  };

  if (collapsed) {
    return (
      <div ref={anchorRef} className="failure-anchor" style={style}>
        <button
          type="button"
          className="failure-note failure-note--collapsed"
          onMouseDown={keepTerminalFocus}
          onClick={() => expandFailure(leafId)}
          aria-label={`Command failed${exit ? `, ${exit}` : ""}: ${preview}. Show the notification`}
          title={`${preview} failed. Show actions`}
        >
          <span className="failure-note__title">Command failed</span>
          {exit && <span className="failure-note__exit">{exit}</span>}
        </button>
      </div>
    );
  }

  const busy = retrying.has(leafId);
  const commandToggle = (
    <button
      type="button"
      className="failure-note__command"
      onMouseDown={keepTerminalFocus}
      onClick={() => setShowFull((open) => !open)}
      aria-expanded={showFull}
      aria-controls={fullId}
      aria-label={showFull ? "Hide the full command" : "Show the full command"}
      title={visibleCommand(record.command, true)}
    >
      <code>{preview}</code>
      <HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={1.75} className="failure-note__chevron" aria-hidden="true" />
    </button>
  );
  return (
    <div ref={anchorRef} className="failure-anchor" style={style}>
      <div
        key={recordKey}
        className="failure-note terminal-action-strip"
        data-layout={layout}
        data-room={room}
        data-expanded={showFull ? "true" : undefined}
        data-leaving={leaving ? "true" : undefined}
        role="status"
        aria-label={`Command failed${exit ? `, ${exit}` : ""}: ${preview}`}
      >
        <div className="failure-note__summary">
          <span className="failure-note__title">Command failed</span>
          {exit && <span className="failure-note__exit">{exit}</span>}
          {kindLabel && <span className="failure-note__kind">{kindLabel}</span>}
          {record.sensitive && (
            <span className="failure-note__warn" title="The output may contain credentials. Review the attachment before sending it to AI.">
              Possible secrets
            </span>
          )}
          {layout === "single" && commandToggle}
        </div>

        <div className="failure-note__actions">
          <button type="button" className="failure-note__investigate" onMouseDown={keepTerminalFocus} onClick={investigate}
            aria-label="Investigate"
            title="Open Ask Glyph with this command and its output attached. Nothing is sent until you review it.">
            <HugeiconsIcon icon={SparklesIcon} size={14} strokeWidth={1.75} aria-hidden="true" />
            <span className="failure-note__investigate-label">Investigate</span>
          </button>
          {record.command.trim() && (
            <button type="button" className="failure-note__icon" onMouseDown={keepTerminalFocus} onClick={retry} disabled={busy} aria-busy={busy}
              aria-label={busy ? "Retrying" : "Retry"} title={busy ? "Retrying…" : `Run again: ${visibleCommand(record.command)}`}>
              <HugeiconsIcon icon={RepeatIcon} size={14} strokeWidth={1.75} aria-hidden="true" className={busy ? "failure-note__spin" : undefined} />
            </button>
          )}
          <button type="button" className="failure-note__icon" onMouseDown={keepTerminalFocus} onClick={copyError}
            title="Copy the command and its output" aria-label="Copy command and output">
            <HugeiconsIcon icon={Copy01Icon} size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button type="button" className="terminal-strip-dismiss" onMouseDown={keepTerminalFocus} onClick={dismiss}
            title="Dismiss" aria-label="Dismiss">
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {layout === "two-line" && <div className="failure-note__line">{commandToggle}</div>}
        {showFull && (
          <pre id={fullId} className="failure-note__full" aria-label="Full command">{visibleCommand(record.command, true)}</pre>
        )}
      </div>
    </div>
  );
}
