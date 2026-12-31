import type { IDecoration, IDisposable, IMarker, Terminal } from "@xterm/xterm";
import { safeTimelineCommand } from "../timeline/commandMetadata";

export type ScrollNavigationCommand = {
  id: number;
  line: number;
  label: string;
  exitCode: number | null;
  at: number;
  /** Set when the command finished and its end is still retained. */
  endLine: number | null;
  /** Rows the command produced, from its start to where it finished. */
  outputRows: number | null;
  durationMs: number | null;
  /** The exact command, only when safeTimelineCommand found it safe, whole
   *  and single-line. Used for reviewed workflow capture; never displayed. */
  command?: string;
};

export type ScrollNavigationSnapshot = {
  enabled: boolean;
  viewportRow: number;
  baseRow: number;
  rows: number;
  atBottom: boolean;
  hasNewOutput: boolean;
  commands: readonly ScrollNavigationCommand[];
  currentCommandId: number | null;
  canGoBack: boolean;
  notice: string | null;
  peek: null | {
    line: number;
    lines: readonly string[];
    ratio: number;
    spanRows: number;
    expired: boolean;
  };
};

type CommandAnchor = Omit<ScrollNavigationCommand, "line" | "endLine" | "outputRows" | "durationMs">
  & { marker: IMarker; end: IMarker | null; finishedAt: number | null; block?: IDecoration };
type PeekAnchor = { end: IMarker; target: IMarker | null; spanRows: number; offset: number };
const UPDATE_INTERVAL_MS = 100;
const COMMAND_LIMIT = 200;
const EXPIRED_NOTICE = "That output is no longer retained in terminal scrollback. Choose a newer position.";
const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
const describeCommand = (raw: string) => {
  if (!raw.trim()) return { label: "Command" };
  const safe = safeTimelineCommand(raw);
  return safe.command ? { label: safe.display, command: safe.command } : { label: safe.display };
};
const disposeCommand = (command: CommandAnchor) => { command.block?.dispose(); command.marker.dispose(); command.end?.dispose(); };
/** Failed blocks taller than this keep only their first rows marked. */
const BLOCK_ROW_LIMIT = 500;
/** Copy and Ask Glyph take at most this much of a command's output. */
const OUTPUT_ROW_LIMIT = 2_000;
const OUTPUT_CHAR_LIMIT = 64 * 1024;

export type CommandOutput = { label: string; output: string; exitCode: number | null; at: number; truncated: boolean };

/** Viewport-only navigation. No input, file reads, or unbounded transcript copy.
 * Markers follow xterm's retained rows, not a guessed total number of lines. */
export class TerminalScrollNavigation {
  private active = true;
  private disposed = false;
  private listeners = new Set<() => void>();
  private disposables: IDisposable[];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private commands: CommandAnchor[] = [];
  private nextCommandId = 1;
  private runningCommandId: number | null = null;
  private peek: PeekAnchor | null = null;
  private backAnchor: IMarker | null = null;
  private readingAnchor: IMarker | null = null;
  private readingExpired = false;
  private following = true;
  private newOutput = false;
  private notice: string | null = null;
  private movingViewport = false;
  private outputAnchor: IMarker | null = null;
  private observedOutputRow = 0;
  private observedBaseRow = 0;
  private snapshot: ScrollNavigationSnapshot;

  constructor(private readonly term: Terminal) {
    this.following = term.buffer.normal.viewportY >= term.buffer.normal.baseY;
    if (!this.following) this.captureReadingAnchor();
    this.observeOutputPosition();
    this.snapshot = this.buildSnapshot();
    this.disposables = [
      term.onScroll(() => this.onScroll()),
      term.onWriteParsed(() => this.onOutput()),
      term.onResize(() => {
        if (this.peek) this.notice = "Preview closed because the terminal size changed.";
        this.dropPeek();
        this.preserveReadingPosition();
        this.publish();
      }),
      term.buffer.onBufferChange(() => {
        this.dropPeek();
        if (this.isNormal()) this.preserveReadingPosition();
        this.publish();
      }),
    ];
  }

  subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): ScrollNavigationSnapshot => this.snapshot;

  private isNormal() { return this.term.buffer.active.type === "normal"; }
  private mayNavigate() { return !this.disposed && this.active && this.isNormal(); }
  private markerAt(line: number): IMarker | null {
    if (!this.isNormal() || line < 0 || line >= this.term.buffer.normal.length) return null;
    const buffer = this.term.buffer.normal;
    return this.term.registerMarker(line - buffer.baseY - buffer.cursorY) ?? null;
  }

  private captureReadingAnchor() {
    this.readingAnchor?.dispose();
    this.readingAnchor = this.markerAt(this.term.buffer.normal.viewportY);
    this.readingExpired = false;
  }

  private observeOutputPosition() {
    if (!this.outputAnchor || this.outputAnchor.isDisposed) {
      this.outputAnchor?.dispose();
      this.outputAnchor = this.markerAt(this.term.buffer.normal.baseY);
    }
    this.observedOutputRow = this.outputAnchor?.line ?? 0;
    this.observedBaseRow = this.term.buffer.normal.baseY;
  }

  private onScroll() {
    if (this.disposed || this.movingViewport || !this.isNormal()) return;
    const buffer = this.term.buffer.normal;
    const outputMoved = buffer.baseY !== this.observedBaseRow
      || this.outputAnchor?.isDisposed || this.outputAnchor?.line !== this.observedOutputRow;
    this.observeOutputPosition();
    if (this.following) {
      if (buffer.viewportY < buffer.baseY) {
        this.following = false;
        this.captureReadingAnchor();
      }
    } else {
      // Output scrolling shifts both marker and viewport equally. Comparing to
      // that anchor distinguishes it from a reader moving the viewport. An
      // expired anchor remains paused at row 0, even if baseY also becomes 0.
      const expected = this.readingAnchor && !this.readingAnchor.isDisposed
        ? clamp(this.readingAnchor.line, buffer.baseY) : 0;
      if (!outputMoved && buffer.viewportY !== expected) {
        this.following = buffer.viewportY >= buffer.baseY;
        if (this.following) {
          this.readingAnchor?.dispose();
          this.readingAnchor = null;
          this.newOutput = false;
        } else this.captureReadingAnchor();
      }
    }
    this.schedule();
  }

  private onOutput() {
    if (this.disposed || !this.isNormal()) return;
    if (!this.following) {
      this.newOutput = true;
      if (this.readingAnchor?.isDisposed && !this.readingExpired) {
        this.readingExpired = true;
        this.notice = "The output you were reading has left the retained scrollback. Showing the oldest available output.";
      }
      // A resize can temporarily make the reading position equal the bottom,
      // which xterm treats as following. Restore the marker after subsequent
      // output rather than allowing that coincidence to resume live mode.
      const row = this.readingAnchor && !this.readingAnchor.isDisposed ? this.readingAnchor.line : 0;
      if (this.term.buffer.normal.viewportY !== clamp(row, this.term.buffer.normal.baseY)) {
        this.movingViewport = true;
        try { this.term.scrollToLine(clamp(row, this.term.buffer.normal.baseY)); }
        finally { this.movingViewport = false; }
      }
    }
    this.schedule();
  }

  private schedule() {
    if (this.disposed || this.timer !== undefined) return;
    this.timer = setTimeout(() => { this.timer = undefined; this.publish(); }, UPDATE_INTERVAL_MS);
  }

  private preserveReadingPosition() {
    if (!this.isNormal() || this.following) return;
    const row = this.readingAnchor && !this.readingAnchor.isDisposed ? this.readingAnchor.line : 0;
    this.movingViewport = true;
    try { this.term.scrollToLine(clamp(row, this.term.buffer.normal.baseY)); }
    finally { this.movingViewport = false; }
    this.observeOutputPosition();
  }

  private buildSnapshot(): ScrollNavigationSnapshot {
    const buffer = this.term.buffer.normal;
    // Only the bounded marker list is visited; never scan terminal output.
    this.commands = this.commands.filter(command => !command.marker.isDisposed);
    const commands = this.commands.map(({ marker, end, finishedAt, ...command }) => {
      const endLine = end && !end.isDisposed ? end.line : null;
      return { ...command, line: marker.line, endLine,
        outputRows: endLine === null ? null : Math.max(0, endLine - marker.line),
        durationMs: finishedAt === null ? null : Math.max(0, finishedAt - command.at) };
    });
    let currentCommandId: number | null = null;
    for (const command of commands) if (command.line <= buffer.viewportY) currentCommandId = command.id;
    let peek: ScrollNavigationSnapshot["peek"] = null;
    if (this.peek) {
      const expired = this.peek.end.isDisposed || !this.peek.target || this.peek.target.isDisposed;
      const line = expired ? -1 : this.peek.target!.line;
      const lines: string[] = [];
      if (!expired) {
        for (let row = line; row < Math.min(line + 5, buffer.length); row++) {
          lines.push((buffer.getLine(row)?.translateToString(true, 0, 500) ?? "").slice(0, 500));
        }
      }
      peek = { line, lines, ratio: this.peek.spanRows ? this.peek.offset / this.peek.spanRows : 0,
        spanRows: this.peek.spanRows, expired };
    }
    return {
      enabled: this.active && this.isNormal() && buffer.baseY > 0,
      viewportRow: buffer.viewportY, baseRow: buffer.baseY, rows: this.term.rows,
      atBottom: this.following, hasNewOutput: this.newOutput,
      commands, currentCommandId, canGoBack: Boolean(this.backAnchor && !this.backAnchor.isDisposed),
      notice: this.notice, peek,
    };
  }

  private publish() {
    if (this.disposed) return;
    if (this.timer !== undefined) { clearTimeout(this.timer); this.timer = undefined; }
    const next = this.buildSnapshot();
    const previous = this.snapshot;
    const sameCommands = previous.commands.length === next.commands.length
      && previous.commands.every((command, index) => {
        const other = next.commands[index];
        return command.id === other.id && command.line === other.line && command.exitCode === other.exitCode
          && command.endLine === other.endLine && command.durationMs === other.durationMs;
      });
    const samePeek = previous.peek === next.peek || Boolean(previous.peek && next.peek
      && previous.peek.line === next.peek.line && previous.peek.ratio === next.peek.ratio
      && previous.peek.spanRows === next.peek.spanRows && previous.peek.expired === next.peek.expired
      && previous.peek.lines.length === next.peek.lines.length
      && previous.peek.lines.every((line, index) => line === next.peek!.lines[index]));
    if (sameCommands && samePeek && previous.enabled === next.enabled && previous.viewportRow === next.viewportRow
      && previous.baseRow === next.baseRow && previous.rows === next.rows && previous.atBottom === next.atBottom
      && previous.hasNewOutput === next.hasNewOutput && previous.currentCommandId === next.currentCommandId
      && previous.canGoBack === next.canGoBack && previous.notice === next.notice) return;
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  private dropPeek() {
    this.peek?.end.dispose();
    this.peek?.target?.dispose();
    this.peek = null;
  }

  beginPeek(ratio?: number) {
    if (!this.mayNavigate() || this.term.buffer.normal.baseY === 0) return;
    this.dropPeek();
    const buffer = this.term.buffer.normal;
    const end = this.markerAt(buffer.baseY);
    if (!end) return;
    this.notice = null;
    this.peek = { end, target: null, spanRows: buffer.baseY, offset: 0 };
    this.movePeekTo(ratio !== undefined && Number.isFinite(ratio) ? ratio : buffer.viewportY / buffer.baseY);
  }

  movePeekTo(ratio: number) {
    if (!this.mayNavigate() || !this.peek || !Number.isFinite(ratio)) return;
    this.peek.offset = clamp(ratio, 1) * this.peek.spanRows;
    this.updatePeekTarget();
  }

  movePeekBy(deltaRows: number) {
    if (!this.mayNavigate() || !this.peek || !Number.isFinite(deltaRows)) return;
    this.peek.offset = clamp(this.peek.offset + deltaRows, this.peek.spanRows);
    this.updatePeekTarget();
  }

  private updatePeekTarget() {
    if (!this.peek) return;
    this.peek.target?.dispose();
    // The captured end marker moves with trimming, but the captured span never
    // grows. Incoming tail output therefore cannot remap a drag destination.
    const row = this.peek.end.line - this.peek.spanRows + Math.round(this.peek.offset);
    this.peek.target = this.peek.end.isDisposed ? null : this.markerAt(row);
    this.publish();
  }

  private saveBackAnchor() {
    this.backAnchor?.dispose();
    this.backAnchor = this.markerAt(this.term.buffer.normal.viewportY);
  }

  private moveViewport(row: number, follow: boolean) {
    this.movingViewport = true;
    try {
      // scrollToLine is a no-op when already at that row, leaving xterm's
      // user-scrolling flag set after clear/resize. scrollToBottom explicitly
      // restores follow mode even when its scroll distance is zero.
      if (follow) this.term.scrollToBottom();
      else this.term.scrollToLine(clamp(row, this.term.buffer.normal.baseY));
    }
    finally { this.movingViewport = false; }
    this.following = follow;
    if (follow) {
      this.readingAnchor?.dispose();
      this.readingAnchor = null;
      this.readingExpired = false;
      this.newOutput = false;
    } else this.captureReadingAnchor();
    this.observeOutputPosition();
  }

  /** Ordinary scrolling moves immediately and does not replace a saved jump
   * destination. Preview/command jumps keep their separate Back history. */
  scrollToRatio(ratio: number) {
    if (!this.mayNavigate() || !Number.isFinite(ratio)) return;
    this.scrollToRow(Math.round(clamp(ratio, 1) * this.term.buffer.normal.baseY));
  }

  scrollBy(deltaRows: number) {
    if (!this.mayNavigate() || !Number.isFinite(deltaRows)) return;
    this.scrollToRow(Math.round(this.term.buffer.normal.viewportY + deltaRows));
  }

  private scrollToRow(row: number) {
    const destination = clamp(row, this.term.buffer.normal.baseY);
    this.dropPeek();
    this.moveViewport(destination, destination >= this.term.buffer.normal.baseY);
    this.notice = null;
    this.publish();
  }

  commitPeek() {
    if (!this.mayNavigate() || !this.peek) return;
    if (this.peek.end.isDisposed || !this.peek.target || this.peek.target.isDisposed) {
      this.notice = EXPIRED_NOTICE;
      this.dropPeek();
      this.publish();
      return;
    }
    const row = this.peek.target.line;
    this.saveBackAnchor();
    this.dropPeek();
    this.moveViewport(row, row >= this.term.buffer.normal.baseY);
    this.notice = null;
    this.publish();
  }

  cancelPeek() {
    if (this.disposed) return;
    this.dropPeek();
    this.publish();
  }

  latest() {
    if (!this.mayNavigate()) return;
    if (!this.following) this.saveBackAnchor();
    this.dropPeek();
    this.moveViewport(this.term.buffer.normal.baseY, true);
    this.notice = null;
    this.publish();
  }

  back() {
    if (!this.mayNavigate() || !this.backAnchor) return;
    const row = this.backAnchor.line;
    const expired = this.backAnchor.isDisposed;
    this.backAnchor.dispose();
    this.backAnchor = null;
    this.dropPeek();
    if (expired) this.notice = EXPIRED_NOTICE;
    else {
      this.moveViewport(row, row >= this.term.buffer.normal.baseY);
      this.notice = null;
    }
    this.publish();
  }

  jumpCommand(id: number) {
    if (!this.mayNavigate()) return;
    const command = this.commands.find(candidate => candidate.id === id && !candidate.marker.isDisposed);
    if (!command) { this.notice = EXPIRED_NOTICE; this.publish(); return; }
    const row = command.marker.line;
    this.saveBackAnchor();
    this.dropPeek();
    this.moveViewport(row, row >= this.term.buffer.normal.baseY);
    this.notice = null;
    this.publish();
  }

  /** Command-to-output navigation: show where a finished command's output
   *  ends, with as much of that output above it as the viewport holds. */
  jumpCommandEnd(id: number) {
    if (!this.mayNavigate()) return;
    const command = this.commands.find(candidate => candidate.id === id && !candidate.marker.isDisposed);
    if (!command?.end || command.end.isDisposed) { this.notice = EXPIRED_NOTICE; this.publish(); return; }
    const row = Math.max(command.marker.line, command.end.line - this.term.rows + 1);
    this.saveBackAnchor();
    this.dropPeek();
    this.moveViewport(row, row >= this.term.buffer.normal.baseY);
    this.notice = null;
    this.publish();
  }

  adjacentCommand(direction: -1 | 1) {
    if (!this.mayNavigate()) return;
    const row = this.term.buffer.normal.viewportY;
    const candidates = this.commands.filter(command => !command.marker.isDisposed);
    const command = direction === -1
      ? candidates.slice().reverse().find(candidate => candidate.marker.line < row)
      : candidates.find(candidate => candidate.marker.line > row);
    if (command) this.jumpCommand(command.id);
  }

  clearNotice() { if (!this.disposed) { this.notice = null; this.publish(); } }

  startCommand(label: string, at = Date.now()) {
    if (this.disposed || !this.isNormal()) return;
    const buffer = this.term.buffer.normal;
    const marker = this.markerAt(buffer.baseY + buffer.cursorY);
    if (!marker) return;
    const command: CommandAnchor = { id: this.nextCommandId++, marker,
      ...describeCommand(label), exitCode: null, at, end: null, finishedAt: null };
    this.commands.push(command);
    this.runningCommandId = command.id;
    while (this.commands.length > COMMAND_LIMIT) disposeCommand(this.commands.shift()!);
    this.publish();
  }

  finishCommand(exitCode: number | null, at = Date.now()) {
    if (this.disposed) return;
    const command = this.commands.find(candidate => candidate.id === this.runningCommandId);
    if (command) {
      command.exitCode = exitCode;
      command.finishedAt = at;
      // Marks the row the shell is on when the command ends: the output
      // lies between the start marker and this one. Markers only; no text.
      if (this.isNormal() && !command.end) {
        const buffer = this.term.buffer.normal;
        command.end = this.markerAt(buffer.baseY + buffer.cursorY);
      }
      if (exitCode !== null && exitCode !== 0) this.markFailedBlock(command);
    }
    this.runningCommandId = null;
    this.publish();
  }

  /** Command block (Phase 10A): a thin edge rule beside a failed command's
   *  rows. An xterm decoration, so nothing is written into terminal text; it
   *  is disposed with the command's markers when scrollback trims them. */
  private markFailedBlock(command: CommandAnchor) {
    if (command.block || !command.end || command.marker.isDisposed || command.end.isDisposed) return;
    const span = command.end.line - command.marker.line;
    // A failure with no output has no block to mark.
    if (span <= 0) return;
    const rows = Math.min(BLOCK_ROW_LIMIT, span);
    const block = this.term.registerDecoration?.({ marker: command.marker, x: 0, width: 1, height: rows, layer: "top" });
    if (!block) return;
    command.block = block;
    block.onRender((element) => {
      element.classList.add("terminal-command-block", "is-failed");
      element.setAttribute("aria-hidden", "true");
    });
  }

  /** A finished command's retained output, for Copy and Ask Glyph in the
   *  command picker. Bounded to its first OUTPUT_ROW_LIMIT rows and
   *  OUTPUT_CHAR_LIMIT characters; null once scrollback has dropped it. The
   *  label is the redacted display, never a sensitive command. */
  commandOutput(id: number): CommandOutput | null {
    if (this.disposed) return null;
    const command = this.commands.find(candidate => candidate.id === id);
    if (!command?.end || command.marker.isDisposed || command.end.isDisposed) return null;
    const buffer = this.term.buffer.normal;
    const start = command.marker.line;
    const end = Math.min(command.end.line, start + OUTPUT_ROW_LIMIT);
    const lines: string[] = [];
    let size = 0;
    let truncated = command.end.line > end;
    for (let row = start; row < end; row++) {
      const line = buffer.getLine(row);
      if (!line) break;
      // Trimming drops only cells nothing was written to: a space printed at
      // a wrap survives, and the empty cell a wide character wraps past does not.
      const text = line.translateToString(true);
      size += text.length + 1;
      if (size > OUTPUT_CHAR_LIMIT) { truncated = true; break; }
      if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
      else lines.push(text);
    }
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return { label: command.label, output: lines.join("\n"), exitCode: command.exitCode, at: command.at, truncated };
  }

  /** The last rows of a finished command's retained output, for the Session
   *  outline's summary of what a tool printed at the end. Bounded like
   *  commandOutput; null once scrollback has dropped either marker. */
  commandOutputTail(id: number, maxRows = 400): string | null {
    if (this.disposed) return null;
    const command = this.commands.find(candidate => candidate.id === id);
    if (!command?.end || command.marker.isDisposed || command.end.isDisposed) return null;
    const buffer = this.term.buffer.normal;
    const end = command.end.line;
    let start = Math.max(command.marker.line, end - Math.max(1, Math.min(OUTPUT_ROW_LIMIT, Math.floor(maxRows))));
    // Begin at a row's start, not in the middle of a wrapped line.
    while (start > command.marker.line && buffer.getLine(start)?.isWrapped) start--;
    const lines: string[] = [];
    let size = 0;
    for (let row = end - 1; row >= start; row--) {
      const line = buffer.getLine(row);
      if (!line) break;
      const text = line.translateToString(true);
      size += text.length + 1;
      if (size > OUTPUT_CHAR_LIMIT) break;
      lines.unshift(text);
    }
    // Join wrapped rows to their logical line, as commandOutput does.
    const joined: string[] = [];
    for (let index = 0; index < lines.length; index++) {
      const wrapped = buffer.getLine(end - lines.length + index)?.isWrapped;
      if (wrapped && joined.length) joined[joined.length - 1] += lines[index];
      else joined.push(lines[index]!);
    }
    while (joined.length && !joined[joined.length - 1]!.trim()) joined.pop();
    return joined.join("\n");
  }

  setActive(active: boolean) {
    if (this.disposed || active === this.active) return;
    this.active = active;
    if (!active) this.dropPeek();
    this.publish();
  }

  reset() {
    if (this.disposed) return;
    this.dropPeek();
    for (const command of this.commands) disposeCommand(command);
    this.commands = [];
    this.runningCommandId = null;
    this.backAnchor?.dispose();
    this.backAnchor = null;
    this.readingAnchor?.dispose();
    this.readingAnchor = null;
    this.outputAnchor?.dispose();
    this.outputAnchor = null;
    this.following = this.term.buffer.normal.viewportY >= this.term.buffer.normal.baseY;
    if (!this.following) this.captureReadingAnchor();
    this.newOutput = false;
    this.notice = null;
    this.observeOutputPosition();
    this.publish();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.readingAnchor?.dispose();
    this.readingAnchor = null;
    this.outputAnchor?.dispose();
    this.outputAnchor = null;
    this.backAnchor?.dispose();
    this.backAnchor = null;
    this.dropPeek();
    for (const command of this.commands) disposeCommand(command);
    this.commands = [];
    for (const disposable of this.disposables) disposable.dispose();
    this.disposables = [];
    this.listeners.clear();
    this.snapshot = { ...this.snapshot, enabled: false, commands: [], currentCommandId: null,
      canGoBack: false, peek: null, notice: null, hasNewOutput: false };
  }
}
