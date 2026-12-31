import { afterEach, describe, expect, it, vi } from "vitest";
import { Terminal } from "@xterm/xterm";
import { TerminalScrollNavigation } from "./scrollNavigation";

const fixtures: { term: Terminal; navigation: TerminalScrollNavigation }[] = [];
afterEach(() => {
  for (const { term, navigation } of fixtures.splice(0)) {
    navigation.dispose();
    term.dispose();
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup({ cols = 60, rows = 5, scrollback = 100 } = {}) {
  const term = new Terminal({ cols, rows, scrollback, allowProposedApi: true });
  const navigation = new TerminalScrollNavigation(term);
  const input = vi.fn();
  term.onData(input);
  fixtures.push({ term, navigation });
  const write = (text: string) => new Promise<void>(resolve => term.write(text, resolve));
  // Explicit user actions publish immediately; use one to flush only in tests
  // that are about buffer semantics rather than the publication timer itself.
  const snapshot = () => { navigation.clearNotice(); return navigation.getSnapshot(); };
  const rowText = (row: number) => term.buffer.normal.getLine(row)?.translateToString(true);
  return { term, navigation, input, write, snapshot, rowText };
}
const output = (count = 30, prefix = "line") => Array.from({ length: count }, (_, i) => `${prefix} ${i}`).join("\r\n") + "\r\n";

describe("viewport-only navigation in real xterm buffers", () => {
  it("enables with scrollback without requiring shell integration", async () => {
    const { term, navigation, write, snapshot } = setup();
    expect(navigation.getSnapshot()).toMatchObject({ enabled: false, atBottom: true, commands: [], peek: null });
    await write(output());
    expect(snapshot()).toMatchObject({ enabled: true, baseRow: term.buffer.normal.baseY, atBottom: true, hasNewOutput: false, commands: [] });
  });

  it("scrolls directly to a ratio or by rows without a preview or shell input", async () => {
    const { term, navigation, write, input } = setup();
    await write(output());
    const middle = Math.round(term.buffer.normal.baseY / 2);
    navigation.scrollToRatio(0.5);
    expect(term.buffer.normal.viewportY).toBe(middle);
    expect(navigation.getSnapshot()).toMatchObject({ viewportRow: middle, peek: null, canGoBack: false, atBottom: false });
    navigation.scrollBy(-3);
    expect(navigation.getSnapshot().viewportRow).toBe(middle - 3);
    navigation.scrollBy(1);
    expect(navigation.getSnapshot().viewportRow).toBe(middle - 2);
    expect(input).not.toHaveBeenCalled();
  });

  it("clamps direct scrolling and resumes live following at the bottom", async () => {
    const { term, navigation, write, snapshot } = setup();
    await write(output());
    navigation.scrollToRatio(-2);
    expect(navigation.getSnapshot()).toMatchObject({ viewportRow: 0, atBottom: false });
    navigation.scrollBy(-1000);
    expect(navigation.getSnapshot().viewportRow).toBe(0);
    await write(output(4, "new"));
    expect(snapshot().hasNewOutput).toBe(true);
    navigation.scrollToRatio(2);
    expect(navigation.getSnapshot()).toMatchObject({ viewportRow: term.buffer.normal.baseY, atBottom: true, hasNewOutput: false });
    await write(output(4, "newer"));
    expect(term.buffer.normal.viewportY).toBe(term.buffer.normal.baseY);
    navigation.scrollBy(-10);
    navigation.scrollBy(1000);
    expect(navigation.getSnapshot()).toMatchObject({ viewportRow: term.buffer.normal.baseY, atBottom: true, hasNewOutput: false });
  });

  it.each(["ratio", "rows"] as const)("direct %s scrolling restores zero-distance native follow after a resize", async method => {
    const { term, navigation, write, snapshot } = setup();
    await write(output(12));
    navigation.scrollBy(-6);
    term.resize(60, 20);
    expect(term.buffer.normal.viewportY).toBe(term.buffer.normal.baseY);
    expect(navigation.getSnapshot().atBottom).toBe(false);
    if (method === "ratio") navigation.scrollToRatio(1);
    else navigation.scrollBy(0);
    await write(output(30, "new"));
    expect(term.buffer.normal.viewportY).toBe(term.buffer.normal.baseY);
    expect(snapshot()).toMatchObject({ atBottom: true, hasNewOutput: false });
  });

  it("preserves a direct-scroll reading position as output grows and trims", async () => {
    const { term, navigation, write, rowText, snapshot } = setup({ scrollback: 12 });
    await write(output(20));
    navigation.scrollToRatio(0.5);
    const reading = rowText(term.buffer.normal.viewportY);
    await write(output(3, "new"));
    expect(rowText(term.buffer.normal.viewportY)).toBe(reading);
    expect(snapshot()).toMatchObject({ viewportRow: 3, atBottom: false, hasNewOutput: true, canGoBack: false });
    await write(output(10, "newer"));
    // Do not flush via snapshot(), which deliberately clears notices.
    await vi.waitFor(() => expect(navigation.getSnapshot().viewportRow).toBe(0));
    expect(navigation.getSnapshot()).toMatchObject({ atBottom: false, hasNewOutput: true });
    expect(navigation.getSnapshot().notice).toContain("oldest available output");
  });

  it("cancels previews for direct scrolling without replacing the previous reading-place anchor", async () => {
    const { term, navigation, write } = setup();
    await write(output());
    navigation.scrollBy(-10);
    const reading = term.buffer.normal.viewportY;
    navigation.latest();
    navigation.beginPeek(0.75);
    navigation.scrollToRatio(0.25);
    expect(navigation.getSnapshot()).toMatchObject({ peek: null, canGoBack: true });
    navigation.beginPeek(0.5);
    navigation.scrollBy(1);
    expect(navigation.getSnapshot()).toMatchObject({ peek: null, canGoBack: true });
    navigation.back();
    expect(term.buffer.normal.viewportY).toBe(reading);
  });

  it("ignores non-finite direct-scroll input without cancelling a valid preview", async () => {
    const { term, navigation, write } = setup();
    await write(output());
    navigation.beginPeek(0.5);
    const before = navigation.getSnapshot();
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      navigation.scrollToRatio(value);
      navigation.scrollBy(value);
    }
    expect(navigation.getSnapshot()).toBe(before);
    expect(term.buffer.normal.viewportY).toBe(term.buffer.normal.baseY);
  });

  it("ignores direct scrolling while inactive, in an alternate screen, or disposed", async () => {
    const { term, navigation, write, input } = setup();
    await write(output());
    const original = term.buffer.normal.viewportY;
    navigation.setActive(false);
    navigation.scrollToRatio(0);
    navigation.scrollBy(-3);
    expect(term.buffer.normal.viewportY).toBe(original);
    navigation.setActive(true);
    await write("\x1b[?1049hfull-screen app");
    navigation.scrollToRatio(0);
    navigation.scrollBy(-3);
    expect(term.buffer.active.viewportY).toBe(0);
    expect(term.buffer.normal.viewportY).toBe(original);
    await write("\x1b[?1049l");
    navigation.dispose();
    const disposed = navigation.getSnapshot();
    navigation.scrollToRatio(0);
    navigation.scrollBy(-3);
    expect(navigation.getSnapshot()).toBe(disposed);
    expect(term.buffer.normal.viewportY).toBe(original);
    expect(term.markers).toHaveLength(0);
    expect(input).not.toHaveBeenCalled();
  });

  it("peeks through top, middle and bottom without moving, and cancel keeps the viewport", async () => {
    const { term, navigation, write, rowText } = setup();
    await write(output());
    const base = term.buffer.normal.baseY;
    navigation.beginPeek(0);
    expect(navigation.getSnapshot().peek).toMatchObject({ line: 0, ratio: 0, spanRows: base, expired: false });
    navigation.movePeekTo(0.5);
    expect(navigation.getSnapshot().peek?.lines[0]).toBe(rowText(Math.round(base / 2)));
    navigation.movePeekTo(1);
    expect(navigation.getSnapshot().peek?.line).toBe(base);
    expect(term.buffer.normal.viewportY).toBe(base);
    navigation.cancelPeek();
    expect(navigation.getSnapshot().peek).toBeNull();
    expect(term.buffer.normal.viewportY).toBe(base);
  });

  it("commits a preview, returns to its prior reading anchor, and never writes shell input", async () => {
    const { term, navigation, write, input } = setup();
    await write(output());
    term.scrollToLine(4);
    navigation.beginPeek(0.5);
    const destination = navigation.getSnapshot().peek!.line;
    navigation.commitPeek();
    expect(term.buffer.normal.viewportY).toBe(destination);
    expect(navigation.getSnapshot()).toMatchObject({ atBottom: false, canGoBack: true, peek: null });
    navigation.back();
    expect(term.buffer.normal.viewportY).toBe(4);
    expect(navigation.getSnapshot().canGoBack).toBe(false);
    navigation.latest();
    expect(navigation.getSnapshot()).toMatchObject({ atBottom: true, hasNewOutput: false });
    expect(input).not.toHaveBeenCalled();
  });

  it("uses fractional precision movement, clamps edges, and ignores non-finite input", async () => {
    const { navigation, write } = setup();
    await write(output());
    navigation.beginPeek(0);
    navigation.movePeekBy(0.2);
    navigation.movePeekBy(0.2);
    navigation.movePeekBy(0.2);
    expect(navigation.getSnapshot().peek?.line).toBe(1);
    navigation.movePeekTo(Number.NaN);
    navigation.movePeekBy(Number.POSITIVE_INFINITY);
    expect(navigation.getSnapshot().peek?.line).toBe(1);
    navigation.movePeekBy(-1000);
    expect(navigation.getSnapshot().peek?.line).toBe(0);
    navigation.movePeekTo(20);
    expect(navigation.getSnapshot().peek?.ratio).toBe(1);
  });

  it("bounds previews to five rows and 500 characters per row", async () => {
    const { navigation, write } = setup({ cols: 1200 });
    await write(Array.from({ length: 10 }, () => "x".repeat(1100)).join("\r\n"));
    navigation.beginPeek(0);
    expect(navigation.getSnapshot().peek?.lines).toHaveLength(5);
    for (const line of navigation.getSnapshot().peek!.lines) expect(line).toHaveLength(500);
  });

  it("keeps a drag's original mapping when tail output grows the buffer", async () => {
    const { term, navigation, write } = setup();
    await write(output());
    navigation.beginPeek(0.5);
    const original = navigation.getSnapshot().peek!;
    await write(output(20, "new"));
    navigation.movePeekTo(0.5);
    expect(navigation.getSnapshot().peek).toEqual(original);
    navigation.movePeekTo(1);
    expect(navigation.getSnapshot().peek?.line).toBe(original.spanRows);
    navigation.commitPeek();
    expect(term.buffer.normal.viewportY).toBe(original.spanRows);
    expect(navigation.getSnapshot().atBottom).toBe(false);
    navigation.latest();
    expect(term.buffer.normal.viewportY).toBe(term.buffer.normal.baseY);
  });

  it("keeps selected content stable while a saturated buffer trims older rows", async () => {
    const { navigation, write, snapshot } = setup({ scrollback: 12 });
    await write(output(20));
    navigation.beginPeek(0.75);
    const initial = navigation.getSnapshot().peek!;
    await write(output(3, "new"));
    const moved = snapshot().peek!;
    expect(moved.line).toBe(initial.line - 3);
    expect(moved.ratio).toBe(initial.ratio);
    expect(moved.lines).toEqual(initial.lines);
    navigation.movePeekTo(0.75);
    expect(navigation.getSnapshot().peek).toEqual(moved);
  });

  it("refuses an expired preview, rather than jumping to a different row", async () => {
    const { term, navigation, write, snapshot } = setup({ scrollback: 10 });
    await write(output(20));
    navigation.beginPeek(0);
    await write(output(3, "new"));
    expect(snapshot().peek).toMatchObject({ line: -1, expired: true, lines: [] });
    const before = term.buffer.normal.viewportY;
    navigation.commitPeek();
    expect(term.buffer.normal.viewportY).toBe(before);
    expect(navigation.getSnapshot()).toMatchObject({ peek: null, canGoBack: false });
    expect(navigation.getSnapshot().notice).toContain("no longer retained");
    navigation.clearNotice();
    expect(navigation.getSnapshot().notice).toBeNull();
  });

  it("lets a reader move an expired preview to a surviving point in the same frozen span", async () => {
    const { navigation, write } = setup({ scrollback: 10 });
    await write(output(20));
    navigation.beginPeek(0);
    await write(output(3, "new"));
    navigation.movePeekTo(1);
    expect(navigation.getSnapshot().peek).toMatchObject({ line: 7, ratio: 1, spanRows: 10, expired: false });
    navigation.commitPeek();
    expect(navigation.getSnapshot().viewportRow).toBe(7);
  });

  it("detects new output at the scrollback limit and stays paused after its reading anchor expires", async () => {
    const { term, navigation, write, snapshot } = setup({ scrollback: 8 });
    await write(output(20));
    term.scrollToLine(2);
    expect(snapshot().atBottom).toBe(false);
    const base = term.buffer.normal.baseY;
    await write(output(15, "new"));
    expect(term.buffer.normal.baseY).toBe(base);
    expect(snapshot()).toMatchObject({ atBottom: false, hasNewOutput: true, viewportRow: 0 });
    navigation.latest();
    expect(navigation.getSnapshot()).toMatchObject({ atBottom: true, hasNewOutput: false, viewportRow: base });
  });

  it("resumes following after a native scroll to bottom and clears the new-output indicator", async () => {
    const { term, write, snapshot } = setup();
    await write(output());
    term.scrollToLine(2);
    await write(output(5, "new"));
    expect(snapshot().hasNewOutput).toBe(true);
    term.scrollToBottom();
    expect(snapshot()).toMatchObject({ atBottom: true, hasNewOutput: false });
  });

  it("tracks the back anchor through trimming and refuses it after expiration", async () => {
    const { term, navigation, write, rowText } = setup({ scrollback: 12 });
    await write(output(20));
    term.scrollToLine(4);
    const reading = rowText(4);
    navigation.latest();
    await write(output(2, "new"));
    navigation.back();
    expect(rowText(term.buffer.normal.viewportY)).toBe(reading);
    navigation.latest();
    await write(output(20, "newer"));
    const before = term.buffer.normal.viewportY;
    navigation.back();
    expect(term.buffer.normal.viewportY).toBe(before);
    expect(navigation.getSnapshot().notice).toContain("no longer retained");
  });

  it("cancels preview on resize while preserving surviving reading and command markers through reflow", async () => {
    const { term, navigation, write, rowText } = setup({ cols: 20 });
    await write("long earlier output ".repeat(8) + "\r\n");
    navigation.startCommand("cat build.log", 123);
    await write(output(12));
    const command = navigation.getSnapshot().commands[0];
    navigation.jumpCommand(command.id);
    const reading = rowText(term.buffer.normal.viewportY);
    navigation.beginPeek(0.4);
    term.resize(40, 5);
    expect(navigation.getSnapshot().peek).toBeNull();
    expect(navigation.getSnapshot().notice).toContain("size changed");
    expect(navigation.getSnapshot().commands[0].line).toBeLessThan(command.line);
    expect(rowText(term.buffer.normal.viewportY)).toBe(reading);
    expect(navigation.getSnapshot().atBottom).toBe(false);
  });

  it("does not falsely follow when resize makes a paused viewport temporarily equal the bottom", async () => {
    const { term, navigation, write, snapshot } = setup({ rows: 5 });
    await write(output(12));
    term.scrollToLine(2);
    navigation.beginPeek(0.25);
    term.resize(60, 20);
    expect(navigation.getSnapshot()).toMatchObject({ atBottom: false, peek: null });
    await write(output(25, "new"));
    expect(snapshot()).toMatchObject({ atBottom: false, hasNewOutput: true });
    expect(term.buffer.normal.viewportY).toBe(2);
  });

  it("Latest restores xterm follow mode even when resize has already put the paused viewport at the bottom", async () => {
    const { term, navigation, write, snapshot } = setup({ rows: 5 });
    await write(output(12));
    term.scrollToLine(2);
    term.resize(60, 20);
    expect(term.buffer.normal.viewportY).toBe(term.buffer.normal.baseY);
    expect(navigation.getSnapshot().atBottom).toBe(false);
    navigation.latest();
    expect(navigation.getSnapshot().atBottom).toBe(true);
    await write(output(30, "new"));
    expect(term.buffer.normal.viewportY).toBe(term.buffer.normal.baseY);
    expect(snapshot()).toMatchObject({ atBottom: true, hasNewOutput: false });
  });

  it("does not silently commit an old preview after clear or terminal reset", async () => {
    const { term, navigation, write } = setup();
    await write(output());
    navigation.beginPeek(0.5);
    term.clear();
    const before = term.buffer.normal.viewportY;
    navigation.commitPeek();
    expect(term.buffer.normal.viewportY).toBe(before);
    expect(navigation.getSnapshot().notice).toContain("no longer retained");
    await write(output());
    navigation.beginPeek(0.5);
    term.reset();
    navigation.commitPeek();
    expect(term.buffer.normal.viewportY).toBe(0);
    expect(navigation.getSnapshot().peek).toBeNull();
    expect(navigation.getSnapshot().enabled).toBe(false);
  });

  it("fails closed when widening reflow disposes a wrapped-continuation landmark or back anchor", async () => {
    const { term, navigation, write } = setup({ cols: 10 });
    await write("abcdefghijSECOND");
    navigation.startCommand("wrapped command");
    await write("\r\n" + output(10));
    expect(navigation.getSnapshot().commands[0].line).toBe(1);
    term.scrollToLine(1);
    navigation.latest();
    expect(navigation.getSnapshot().canGoBack).toBe(true);
    navigation.beginPeek(0.5);
    term.resize(30, 5);
    expect(navigation.getSnapshot()).toMatchObject({ peek: null, commands: [], canGoBack: false });
    const before = term.buffer.normal.viewportY;
    navigation.back();
    expect(term.buffer.normal.viewportY).toBe(before);
    expect(navigation.getSnapshot().notice).toContain("no longer retained");
  });

  it("hides and cancels on alternate screens without touching their viewport or losing normal commands", async () => {
    const { term, navigation, write, input } = setup();
    navigation.startCommand("tail -f app.log");
    await write(output());
    term.scrollToLine(3);
    navigation.beginPeek(0.3);
    await write("\x1b[?1049hfull-screen app");
    expect(navigation.getSnapshot()).toMatchObject({ enabled: false, peek: null });
    navigation.beginPeek(0.5);
    navigation.latest();
    navigation.jumpCommand(1);
    navigation.startCommand("untrusted alternate command");
    expect(term.buffer.active.viewportY).toBe(0);
    expect(navigation.getSnapshot().commands).toHaveLength(1);
    await write("\x1b[?1049l");
    expect(navigation.getSnapshot()).toMatchObject({ enabled: true, atBottom: false, viewportRow: 3 });
    expect(input).not.toHaveBeenCalled();
  });

  it("deactivation cancels interaction but allows command tracking for inactive panes", async () => {
    const { term, navigation, write } = setup();
    await write(output());
    navigation.beginPeek(0.5);
    navigation.setActive(false);
    expect(navigation.getSnapshot()).toMatchObject({ enabled: false, peek: null });
    const before = term.buffer.normal.viewportY;
    navigation.beginPeek(0);
    navigation.jumpCommand(100);
    navigation.latest();
    expect(term.buffer.normal.viewportY).toBe(before);
    navigation.startCommand("echo background");
    navigation.finishCommand(0);
    expect(navigation.getSnapshot().commands[0]).toMatchObject({ label: "echo background", exitCode: 0 });
    navigation.setActive(true);
    expect(navigation.getSnapshot().enabled).toBe(true);
  });

  it("redacts complete command labels before retention, including secrets beyond the display limit", () => {
    const { navigation } = setup();
    for (const command of ["curl --token private-value https://host", `echo ${"x".repeat(600)} --password secret`]) navigation.startCommand(command);
    navigation.startCommand("printf 'first\nsecond'");
    navigation.startCommand("  pnpm   test  ", 345);
    navigation.finishCommand(7);
    expect(navigation.getSnapshot().commands.map(command => command.label)).toEqual([
      "[sensitive command]", "[sensitive command]", "[multiline or control-character command]", "pnpm test",
    ]);
    expect(navigation.getSnapshot().commands[3]).toMatchObject({ at: 345, exitCode: 7 });
    expect(JSON.stringify(navigation.getSnapshot())).not.toContain("private-value");
  });

  it("bounds command markers to 200 and releases old markers", () => {
    const { term, navigation } = setup();
    for (let i = 0; i < 240; i++) navigation.startCommand(`echo ${i}`);
    expect(navigation.getSnapshot().commands).toHaveLength(200);
    expect(navigation.getSnapshot().commands[0].label).toBe("echo 40");
    expect(term.markers.length).toBe(201); // 200 commands + output sentinel.
  });

  it("jumps between bounded retained command landmarks and removes expired ones", async () => {
    const { term, navigation, write, snapshot, input } = setup({ scrollback: 20 });
    for (let i = 0; i < 3; i++) {
      navigation.startCommand(`command ${i}`);
      await write(output(5, `run ${i}`));
      navigation.finishCommand(i);
    }
    const commands = navigation.getSnapshot().commands;
    navigation.jumpCommand(commands[0].id);
    expect(navigation.getSnapshot().currentCommandId).toBe(commands[0].id);
    navigation.adjacentCommand(1);
    expect(term.buffer.normal.viewportY).toBe(commands[1].line);
    navigation.adjacentCommand(-1);
    expect(term.buffer.normal.viewportY).toBe(commands[0].line);
    await write(output(40, "new"));
    expect(snapshot().commands).toEqual([]);
    navigation.jumpCommand(commands[0].id);
    expect(navigation.getSnapshot().notice).toContain("no longer retained");
    expect(input).not.toHaveBeenCalled();
  });

  it("reset releases navigation state without erasing output and allows new landmarks", async () => {
    const { term, navigation, write } = setup();
    navigation.startCommand("old");
    await write(output());
    navigation.beginPeek(0.5);
    navigation.commitPeek();
    navigation.beginPeek(0.2);
    const base = term.buffer.normal.baseY;
    navigation.reset();
    expect(navigation.getSnapshot()).toMatchObject({ commands: [], peek: null, canGoBack: false, notice: null, hasNewOutput: false });
    expect(term.buffer.normal.baseY).toBe(base);
    expect(term.markers.length).toBeLessThanOrEqual(2);
    navigation.startCommand("new");
    expect(navigation.getSnapshot().commands).toHaveLength(1);
    term.scrollToBottom();
    expect(navigation.getSnapshot().atBottom).toBe(false); // Native scrolling publishes on its timer.
    await vi.waitFor(() => expect(navigation.getSnapshot().atBottom).toBe(true));
  });

  it("keeps snapshot identity for unchanged output and throttles a burst to one publication", async () => {
    const { term, navigation, write } = setup();
    const initial = navigation.getSnapshot();
    const listener = vi.fn();
    const unsubscribe = navigation.subscribe(listener);
    await write("a small output");
    await new Promise(resolve => setTimeout(resolve, 120));
    expect(navigation.getSnapshot()).toBe(initial);
    expect(listener).not.toHaveBeenCalled();
    vi.useFakeTimers();
    const writes = [write(output(20)), write(output(20)), write(output(20))];
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all(writes);
    expect(listener).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(listener).toHaveBeenCalledOnce();
    expect(navigation.getSnapshot().baseRow).toBe(term.buffer.normal.baseY);
    unsubscribe();
    term.scrollToTop();
    await vi.advanceTimersByTimeAsync(100);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("disposes every owned marker, subscription and pending timer without notifying observers", async () => {
    const { term, navigation, write, input } = setup();
    await write(output());
    navigation.startCommand("cat log");
    navigation.beginPeek(0.5);
    navigation.commitPeek();
    navigation.beginPeek(0.2);
    const listener = vi.fn();
    navigation.subscribe(listener);
    vi.useFakeTimers();
    term.scrollToLine(2);
    navigation.dispose();
    navigation.dispose();
    expect(term.markers).toHaveLength(0);
    expect(navigation.getSnapshot()).toMatchObject({ enabled: false, peek: null, commands: [], canGoBack: false });
    await vi.advanceTimersByTimeAsync(200);
    navigation.latest();
    navigation.startCommand("after disposal");
    navigation.cancelPeek();
    expect(term.markers).toHaveLength(0);
    expect(listener).not.toHaveBeenCalled();
    expect(input).not.toHaveBeenCalled();
    const after = write(output());
    await vi.advanceTimersByTimeAsync(1);
    await after;
    await vi.advanceTimersByTimeAsync(200);
    expect(listener).not.toHaveBeenCalled();
  });

  it("records where a finished command's output ends and jumps there without input", async () => {
    const { term, navigation, write, input, snapshot } = setup({ rows: 5 });
    await write(output(10, "before"));
    navigation.startCommand("pnpm test", 1_000);
    expect(snapshot().commands[0]).toMatchObject({ endLine: null, outputRows: null, durationMs: null });
    await write(output(20, "test"));
    navigation.finishCommand(1, 3_400);
    await write(output(30, "later"));
    const command = snapshot().commands[0];
    expect(command).toMatchObject({ exitCode: 1, outputRows: 20, durationMs: 2_400 });
    expect(command.endLine! - command.line).toBe(20);
    navigation.jumpCommandEnd(command.id);
    expect(term.buffer.normal.viewportY).toBe(command.endLine! - term.rows + 1);
    expect(term.buffer.normal.getLine(command.endLine! - 1)?.translateToString(true)).toBe("test 19");
    expect(navigation.getSnapshot()).toMatchObject({ atBottom: false, canGoBack: true });
    navigation.back();
    expect(navigation.getSnapshot().atBottom).toBe(true);
    expect(input).not.toHaveBeenCalled();
  });

  it("reports an expired end instead of jumping when that output left scrollback", async () => {
    const { navigation, write, snapshot } = setup({ rows: 5, scrollback: 20 });
    navigation.startCommand("make", 0);
    await write(output(3));
    navigation.finishCommand(0, 10);
    const id = snapshot().commands[0].id;
    await write(output(60, "newer"));
    navigation.jumpCommandEnd(id);
    expect(navigation.getSnapshot().notice).toContain("no longer retained");
  });

  it("keeps the exact command only when it is safe, whole and single-line", async () => {
    const { navigation, write, snapshot } = setup();
    await write(output(10));
    for (const raw of ["pnpm  test --filter 'a  b'", "export GITHUB_TOKEN=ghp_0123456789abcdefghijklmnopqrstuvwxyzAB", "", "x".repeat(5000)]) {
      navigation.startCommand(raw);
      navigation.finishCommand(0);
    }
    const commands = snapshot().commands;
    expect(commands[0]).toMatchObject({ label: "pnpm test --filter 'a b'", command: "pnpm  test --filter 'a  b'" });
    expect(commands[1].label).toBe("[sensitive command]");
    expect(commands[1].command).toBeUndefined();
    expect(commands[2]).toMatchObject({ label: "Command" });
    expect(commands[2].command).toBeUndefined();
    expect(commands[3].command).toBeUndefined();
  });
});

describe("command blocks", () => {
  it("decorates only failed commands, spanning their output rows, without writing terminal text", async () => {
    const { term, navigation, write, rowText } = setup({ rows: 10 });
    const register = vi.spyOn(term, "registerDecoration");
    navigation.startCommand("pnpm build");
    await write("ok\r\n");
    navigation.finishCommand(0);
    expect(register).not.toHaveBeenCalled();
    navigation.startCommand("pnpm test");
    await write("one\r\ntwo\r\nthree\r\n");
    navigation.finishCommand(2);
    expect(register).toHaveBeenCalledTimes(1);
    expect(register.mock.calls[0][0]).toMatchObject({ x: 0, width: 1, height: 3, layer: "top" });
    expect([0, 1, 2, 3].map(rowText)).toEqual(["ok", "one", "two", "three"]);
    const block = register.mock.results[0].value;
    navigation.reset();
    expect(block?.isDisposed).toBe(true);
  });
});

describe("command blocks without output", () => {
  it("does not mark a failed command that printed nothing", () => {
    const { term, navigation } = setup({ rows: 10 });
    const register = vi.spyOn(term, "registerDecoration");
    navigation.startCommand("false");
    navigation.finishCommand(1);
    expect(register).not.toHaveBeenCalled();
  });
});

describe("command output for Copy and Ask Glyph", () => {
  it("returns what a finished command printed, rejoining wrapped rows exactly, under its redacted label", async () => {
    const { navigation, write, snapshot } = setup({ cols: 10, rows: 5 });
    await write("$ prompt\r\n");
    navigation.startCommand("pnpm test", 1_000);
    // Ten columns: the first row ends in a printed space, then the line wraps.
    await write("abcd efgh ijk\r\nFAIL one\r\n\r\n\r\n");
    navigation.finishCommand(1, 3_000);
    navigation.startCommand("export GITHUB_TOKEN=ghp_0123456789abcdefghijklmnopqrstuvwxyzAB", 4_000);
    await write("done\r\n");
    navigation.finishCommand(0, 4_500);
    const [first, second] = snapshot().commands;
    expect(navigation.commandOutput(first.id)).toEqual({ label: "pnpm test", output: "abcd efgh ijk\nFAIL one", exitCode: 1, at: 1_000, truncated: false });
    expect(navigation.commandOutput(second.id)).toEqual({ label: "[sensitive command]", output: "done", exitCode: 0, at: 4_000, truncated: false });
  });

  it("does not add a space where a wide character wrapped past the last column", async () => {
    const { navigation, write, snapshot } = setup({ cols: 10, rows: 5 });
    navigation.startCommand("cat names.txt");
    // Nine columns, then a two-column character that cannot fit in the tenth.
    await write("abcdefghi\u6f22\u5b57\r\n");
    navigation.finishCommand(0);
    expect(navigation.commandOutput(snapshot().commands[0].id)?.output).toBe("abcdefghi\u6f22\u5b57");
  });

  it("has nothing for a running, unknown, expired or disposed command", async () => {
    const { navigation, write, snapshot } = setup({ rows: 5, scrollback: 20 });
    navigation.startCommand("make", 0);
    await write(output(3));
    navigation.finishCommand(2, 10);
    const finished = snapshot().commands[0].id;
    expect(navigation.commandOutput(finished)?.output).toBe("line 0\nline 1\nline 2");
    navigation.startCommand("tail -f log", 20);
    await write(output(2, "tail"));
    expect(navigation.commandOutput(snapshot().commands[1].id)).toBeNull();
    expect(navigation.commandOutput(999)).toBeNull();
    await write(output(60, "newer"));
    expect(navigation.commandOutput(finished)).toBeNull();
    navigation.dispose();
    expect(navigation.commandOutput(snapshot().commands[1]?.id ?? 2)).toBeNull();
  });

  it("takes at most 2,000 rows and 64 KiB, and says when it shortened the output", async () => {
    const rows = setup({ cols: 20, rows: 5, scrollback: 2_300 });
    rows.navigation.startCommand("seq 2100");
    await rows.write(output(2_100, "n"));
    rows.navigation.finishCommand(0);
    const byRows = rows.navigation.commandOutput(rows.snapshot().commands[0].id)!;
    expect(byRows.truncated).toBe(true);
    expect(byRows.output.split("\n")).toHaveLength(2_000);
    expect(byRows.output.endsWith("n 1999")).toBe(true);

    const chars = setup({ cols: 200, rows: 5, scrollback: 500 });
    chars.navigation.startCommand("cat wide.log");
    await chars.write(Array.from({ length: 400 }, () => "x".repeat(199)).join("\r\n") + "\r\n");
    chars.navigation.finishCommand(0);
    const byChars = chars.navigation.commandOutput(chars.snapshot().commands[0].id)!;
    expect(byChars.truncated).toBe(true);
    expect(byChars.output.length).toBeLessThanOrEqual(64 * 1024);
    expect(byChars.output.split("\n")).toHaveLength(327);
  });
});

describe("command output tail for the Session outline's summary", () => {
  it("reads the last rows of a long command's output, where tools print their summary", async () => {
    const { navigation, write, snapshot } = setup({ cols: 30, rows: 5, scrollback: 3_000 });
    navigation.startCommand("pnpm test", 1_000);
    await write(output(2_500, "case"));
    await write("      Tests  36 passed (36)\r\n");
    navigation.finishCommand(0, 2_000);
    const id = snapshot().commands[0].id;
    // commandOutput keeps the first 2,000 rows, so the summary lies past its end.
    expect(navigation.commandOutput(id)!.output).not.toContain("Tests  36 passed");
    expect(navigation.commandOutputTail(id, 3)!.split("\n")).toEqual(["case 2498", "case 2499", "      Tests  36 passed (36)"]);
  });

  it("starts at a whole line, and has nothing for a running, unknown or expired command", async () => {
    const { navigation, write, snapshot } = setup({ cols: 10, rows: 5, scrollback: 20 });
    navigation.startCommand("make", 0);
    await write("abcd efgh ijk\r\n");
    navigation.finishCommand(0, 10);
    const finished = snapshot().commands[0].id;
    // One row asked for: the wrapped row's line begins a row earlier.
    expect(navigation.commandOutputTail(finished, 1)).toBe("abcd efgh ijk");
    navigation.startCommand("tail -f log", 20);
    await write(output(2, "tail"));
    expect(navigation.commandOutputTail(snapshot().commands[1].id)).toBeNull();
    expect(navigation.commandOutputTail(999)).toBeNull();
    await write(output(60, "newer"));
    expect(navigation.commandOutputTail(finished)).toBeNull();
  });
});
