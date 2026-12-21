// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Terminal } from "@xterm/xterm";

const fixture = vi.hoisted(() => ({ writes: [] as { ptyId: number; data: string }[], nextPtyId: 130 }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined), convertFileSrc: (path: string) => path }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ readText: vi.fn(), writeText: vi.fn() }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => "", syncWorkspaceRootToCwd: vi.fn() }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => undefined) }));
vi.mock("./sessionWake", () => ({ installTerminalWakeChecks: () => () => {}, mayRestoreTerminalFocus: () => false }));
vi.mock("./sessionLifecycle", async importOriginal => {
  const original = await importOriginal<typeof import("./sessionLifecycle")>();
  return {
    ...original,
    TerminalSessionConnection: class {
      id = ++fixture.nextPtyId;
      status = { state: "ready" };
      constructor(_transport: unknown, _onData: unknown, private onChange: () => void) {}
      async start() { this.onChange(); }
      async check() {}
      write(data: string) { fixture.writes.push({ ptyId: this.id, data }); return true; }
      async restart(beforeStart?: () => void) { beforeStart?.(); this.id = ++fixture.nextPtyId; this.onChange(); }
      dispose() {}
    },
  };
});

import { invoke } from "@tauri-apps/api/core";
import {
  createSession, detachSession, disposeSession, getSessionHandle, restartSession,
  setSessionActive, setSessionCallbacks, setSessionVisible,
} from "./registry";
import { TerminalScrollbackPersistence } from "./scrollbackPersistence";
import { getPrefs, setPrefs } from "../settings/preferences";

const leaves: number[] = [];
const subscriptions: (() => void)[] = [];
let nextLeaf = 700;
afterEach(() => {
  for (const unsubscribe of subscriptions.splice(0)) unsubscribe();
  for (const leaf of leaves.splice(0)) disposeSession(leaf);
  expect(fixture.writes).toEqual([]);
  expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === "pty_write")).toEqual([]);
  fixture.writes = [];
  vi.mocked(invoke).mockReset().mockResolvedValue(undefined);
});

const osc = (id: number, data: string) => `\x1b]${id};${data}\x07`;
const output = (prefix: string, count = 30) => Array.from({ length: count }, (_, i) => `${prefix} ${i}`).join("\r\n") + "\r\n";
async function setup({ integrated = true, scrollback = 100 } = {}) {
  const leaf = ++nextLeaf;
  leaves.push(leaf);
  const session = await createSession(leaf, "/project");
  session.term.options.scrollback = scrollback;
  session.term.resize(48, 5);
  const write = (text: string) => new Promise<void>(resolve => session.term.write(text, resolve));
  const handle = getSessionHandle(leaf)!;
  const navigation = handle.getNavigation();
  navigation.setActive(true);
  setSessionActive(leaf, true);
  const prompt = () => write(osc(7, "file://local/project") + "❯ " + osc(133, "B"));
  const start = (command: string) => write(osc(778, `husk;cmd;${command}`) + osc(133, "C") + "\r\n");
  const finish = (code = 0) => write(osc(133, `D;${code}`) + "❯ " + osc(133, "B"));
  if (integrated) await prompt();
  return { leaf, session, handle, navigation, write, prompt, start, finish };
}

describe("registry terminal navigation without native shell input", () => {
  it("leaves the renderer palette alone for unrelated changes and updates live colours", async () => {
    const { session } = await setup();
    const { userName, accentColor } = getPrefs();
    const palette = session.term.options.theme;
    try {
      setPrefs({ userName: "Display name" });
      expect(session.term.options.theme).toBe(palette);
      const cursor = accentColor === "#abcdef" ? "#123456" : "#abcdef";
      setPrefs({ accentColor: cursor });
      expect(session.term.options.theme?.cursor).toBe(cursor);
    } finally {
      setPrefs({ userName, accentColor });
    }
  });

  it("applies row spacing to the live grid without replacing the session or its output", async () => {
    const previous = getPrefs().terminalLineHeight;
    const { session, write } = await setup();
    const connection = session.connection;
    await write("preserved output\r\n");
    try {
      expect(session.term.options.lineHeight).toBe(previous);
      setPrefs({ terminalLineHeight: 1.25 });
      expect(session.term.options.lineHeight).toBe(1.25);
      expect(session.connection).toBe(connection);
      const lines = Array.from({ length: session.term.buffer.active.length }, (_, index) => session.term.buffer.active.getLine(index)?.translateToString()).join("\n");
      expect(lines).toContain("preserved output");
    } finally { setPrefs({ terminalLineHeight: previous }); }
  });

  it("observes restored output before attachment while keeping navigation inactive until its pane enables it", async () => {
    const leaf = ++nextLeaf;
    leaves.push(leaf);
    const initialize = vi.spyOn(TerminalScrollbackPersistence.prototype, "initialize").mockImplementationOnce(async restore => {
      expect(restore).toBe(true);
      const handle = getSessionHandle(leaf)!;
      const term = handle.getTerm()!;
      term.resize(48, 5);
      await new Promise<void>(resolve => term.write(output("restored inert output", 12), resolve));
      handle.getNavigation().beginPeek(0.3);
      expect(handle.getNavigation().getSnapshot()).toMatchObject({ enabled: false, peek: null, commands: [] });
    });
    const session = await createSession(leaf, "/project", { key: `navigation-restore-${leaf}`, restored: true });
    expect(initialize).toHaveBeenCalledExactlyOnceWith(true);
    const navigation = getSessionHandle(leaf)!.getNavigation();
    expect(navigation.getSnapshot().enabled).toBe(false);
    expect(session.term.buffer.normal.baseY).toBeGreaterThan(0);
    navigation.setActive(true);
    expect(navigation.getSnapshot()).toMatchObject({ enabled: true, atBottom: true, hasNewOutput: false, commands: [] });
    navigation.beginPeek(0);
    expect(navigation.getSnapshot().peek?.lines.join("\n")).toContain("restored inert output");
  });

  it("keeps completed command landmarks with their pane while another pane is active", async () => {
    const first = await setup();
    const second = await setup();
    await first.start("first observed command");
    await first.write(output("first command output", 12));
    const firstId = first.navigation.getSnapshot().commands[0].id;
    setSessionActive(first.leaf, false);
    setSessionVisible(first.leaf, false);
    detachSession(first.leaf);
    await second.start("second observed command");
    await second.write(output("second command output", 12));
    await second.finish(0);
    const secondSnapshot = second.navigation.getSnapshot();

    await first.finish(7);
    expect(first.navigation.getSnapshot()).toMatchObject({ enabled: false, commands: [
      { id: firstId, label: "first observed command", exitCode: 7 },
    ] });
    expect(second.navigation.getSnapshot()).toBe(secondSnapshot);
    expect(secondSnapshot.commands).toEqual([expect.objectContaining({ label: "second observed command", exitCode: 0 })]);
    setSessionActive(first.leaf, true);
    first.navigation.setActive(true);
    first.navigation.jumpCommand(firstId);
    expect(first.session.term.buffer.normal.viewportY).toBe(first.navigation.getSnapshot().commands[0].line);
    expect(first.navigation.getSnapshot().canGoBack).toBe(true);
    first.navigation.back();
    first.navigation.adjacentCommand(-1);
    expect(first.navigation.getSnapshot().currentCommandId).toBe(firstId);
    expect(second.navigation.getSnapshot()).toBe(secondSnapshot);
  });

  it("browses generic output and keeps a peek anchored while saturated scrollback receives more output", async () => {
    const pane = await setup({ integrated: false, scrollback: 20 });
    await pane.write(output("retained generic row", 40));
    await vi.waitFor(() => expect(pane.navigation.getSnapshot().enabled).toBe(true));
    const baseRow = pane.session.term.buffer.normal.baseY;
    pane.session.term.scrollToLine(5);
    await vi.waitFor(() => expect(pane.navigation.getSnapshot().atBottom).toBe(false));
    pane.navigation.beginPeek(0.6);
    const peek = pane.navigation.getSnapshot().peek!;
    const readingRow = pane.session.term.buffer.normal.viewportY;
    expect(peek.lines.length).toBeGreaterThan(0);
    expect(pane.navigation.getSnapshot().commands).toEqual([]);
    expect(pane.session.term.buffer.normal.viewportY).toBe(readingRow);
    await pane.write(output("fresh generic row", 3));
    await vi.waitFor(() => expect(pane.navigation.getSnapshot().hasNewOutput).toBe(true));
    expect(pane.session.term.buffer.normal.baseY).toBe(baseRow);
    expect(pane.navigation.getSnapshot().peek).toMatchObject({ line: peek.line - 3, lines: peek.lines, expired: false });
    expect(pane.session.term.buffer.normal.viewportY).toBe(readingRow - 3);
    pane.navigation.commitPeek();
    expect(pane.session.term.buffer.normal.viewportY).toBe(peek.line - 3);
    expect(pane.navigation.getSnapshot().peek).toBeNull();
    pane.navigation.back();
    expect(pane.session.term.buffer.normal.viewportY).toBe(readingRow - 3);
    pane.navigation.latest();
    expect(pane.navigation.getSnapshot()).toMatchObject({ atBottom: true, hasNewOutput: false });
    expect(pane.session.term.buffer.normal.viewportY).toBe(baseRow);
    await pane.write("still generic\r\n");
    expect(pane.session.term.buffer.normal.viewportY).toBe(pane.session.term.buffer.normal.baseY);
    expect(pane.navigation.getSnapshot().commands).toEqual([]);
  });

  it.each([false, true])("preserves paused reading through an expanded then contracted pane (reactivated: %s)", async reactivated => {
    const pane = await setup({ integrated: false });
    await pane.write(output("retained resize row", 12));
    pane.navigation.beginPeek(2 / pane.session.term.buffer.normal.baseY);
    pane.navigation.commitPeek();
    const reading = pane.session.term.buffer.normal.getLine(2)?.translateToString(true);
    expect(pane.navigation.getSnapshot()).toMatchObject({ viewportRow: 2, atBottom: false });
    const host = document.createElement("div");
    document.body.append(host);
    Object.defineProperties(host, { clientWidth: { value: 800 }, clientHeight: { value: 500 } });
    pane.session.container = host;
    const measure = vi.spyOn(pane.session.fitAddon, "proposeDimensions").mockReturnValue({ cols: 48, rows: 20 });
    try {
      setSessionVisible(pane.leaf, true);
      expect(pane.navigation.getSnapshot()).toMatchObject({ baseRow: 0, viewportRow: 0, atBottom: false });
      if (reactivated) setSessionVisible(pane.leaf, false);
      measure.mockReturnValue({ cols: 48, rows: 5 });
      if (reactivated) {
        setSessionVisible(pane.leaf, true);
        pane.navigation.setActive(true);
      } else pane.handle.resize();
      expect(pane.navigation.getSnapshot()).toMatchObject({ viewportRow: 2, atBottom: false });
      expect(pane.session.term.buffer.normal.getLine(pane.session.term.buffer.normal.viewportY)?.translateToString(true)).toBe(reading);
      await pane.write(output("new resize output", 12));
      await vi.waitFor(() => expect(pane.navigation.getSnapshot().hasNewOutput).toBe(true));
      expect(pane.navigation.getSnapshot()).toMatchObject({ viewportRow: 2, atBottom: false });
    } finally { host.remove(); }
  });

  it("preserves native follow intent during resize before the scroll snapshot timer publishes", async () => {
    const pane = await setup({ integrated: false });
    await pane.write(output("retained rows", 12));
    pane.navigation.beginPeek(0.2);
    pane.navigation.commitPeek();
    pane.session.term.scrollToBottom();
    expect(pane.navigation.getSnapshot().atBottom).toBe(false); // The UI snapshot is still throttled.
    const host = document.createElement("div");
    document.body.append(host);
    Object.defineProperties(host, { clientWidth: { value: 800 }, clientHeight: { value: 500 } });
    pane.session.container = host;
    vi.spyOn(pane.session.fitAddon, "proposeDimensions").mockReturnValue({ cols: 48, rows: 8 });
    try {
      setSessionVisible(pane.leaf, true);
      expect(pane.navigation.getSnapshot().atBottom).toBe(true);
      await pane.write(output("still following", 12));
      expect(pane.session.term.buffer.normal.viewportY).toBe(pane.session.term.buffer.normal.baseY);
      expect(pane.navigation.getSnapshot().atBottom).toBe(true);
    } finally { host.remove(); }
  });

  it("closes preview and leaves full-screen applications untouched through an alternate-buffer round trip", async () => {
    const pane = await setup();
    await pane.start("observed full-screen application");
    await pane.write(output("normal history", 12));
    pane.navigation.beginPeek(0.3);
    expect(pane.navigation.getSnapshot().peek).not.toBeNull();
    const command = pane.navigation.getSnapshot().commands[0];
    await pane.write("\x1b[?1049hfull-screen application");
    expect(pane.navigation.getSnapshot()).toMatchObject({ enabled: false, peek: null });
    const screen = pane.session.term.buffer.active.getLine(0)?.translateToString(true);
    pane.navigation.beginPeek(0);
    pane.navigation.latest();
    pane.navigation.jumpCommand(command.id);
    pane.navigation.adjacentCommand(-1);
    expect(pane.session.term.buffer.active.type).toBe("alternate");
    expect(pane.session.term.buffer.active.getLine(0)?.translateToString(true)).toBe(screen);
    expect(pane.navigation.getSnapshot().peek).toBeNull();
    await pane.write("\x1b[?1049l");
    await pane.finish(0);
    expect(pane.navigation.getSnapshot()).toMatchObject({ enabled: true, commands: [
      { id: command.id, label: command.label, exitCode: 0 },
    ] });
  });

  it("resets process landmarks on restart without replaying commands or removing retained output", async () => {
    const pane = await setup();
    await pane.start("old observed process");
    await pane.write(output("retained before restart", 12));
    await pane.finish(0);
    pane.navigation.jumpCommand(pane.navigation.getSnapshot().commands[0].id);
    pane.navigation.beginPeek(0.5);
    expect(pane.navigation.getSnapshot().canGoBack).toBe(true);
    const oldPty = pane.handle.getPtyId();
    await restartSession(pane.leaf);
    expect(pane.handle.getPtyId()).not.toBe(oldPty);
    expect(pane.navigation.getSnapshot()).toMatchObject({ commands: [], canGoBack: false, peek: null, notice: null });
    await vi.waitFor(() => expect(pane.handle.getBuffer()).toContain("Starting a new shell"));
    expect(pane.handle.getBuffer()).toContain("retained before restart");
    await pane.prompt();
    await pane.start("new observed process");
    await pane.finish(0);
    expect(pane.navigation.getSnapshot().commands).toEqual([expect.objectContaining({ label: "new observed process", exitCode: 0 })]);
  });

  it("clears navigation only after saved scrollback deletion succeeds", async () => {
    const pane = await setup();
    await pane.start("observed command before erase");
    await pane.write(output("output before erase", 12));
    await pane.finish(0);
    pane.navigation.beginPeek(0.4);
    const erase = vi.spyOn(TerminalScrollbackPersistence.prototype, "erase").mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(pane.handle.eraseScrollback()).rejects.toThrow("storage unavailable");
    expect(pane.navigation.getSnapshot().commands).toHaveLength(1);
    expect(pane.navigation.getSnapshot().peek).not.toBeNull();
    expect(pane.handle.getBuffer()).toContain("output before erase");
    erase.mockResolvedValue(undefined);
    await pane.handle.eraseScrollback();
    await vi.waitFor(() => expect(pane.navigation.getSnapshot()).toMatchObject({ enabled: false, baseRow: 0, viewportRow: 0 }));
    expect(pane.navigation.getSnapshot()).toMatchObject({ commands: [], peek: null, canGoBack: false });
    expect(pane.handle.getBuffer()).not.toContain("output before erase");
  });

  it("resumes live output after erasing scrollback from a paused reading position", async () => {
    const pane = await setup();
    await pane.start("observed command before paused erase");
    await pane.write(output("older paused output", 20));
    await pane.finish(0);
    pane.navigation.beginPeek(0.2);
    pane.navigation.commitPeek();
    expect(pane.navigation.getSnapshot()).toMatchObject({ atBottom: false, canGoBack: true });
    await pane.write(output("new output while paused", 3));
    await vi.waitFor(() => expect(pane.navigation.getSnapshot().hasNewOutput).toBe(true));
    vi.spyOn(TerminalScrollbackPersistence.prototype, "erase").mockResolvedValue(undefined);

    await pane.handle.eraseScrollback();
    expect(pane.navigation.getSnapshot()).toMatchObject({
      enabled: false, baseRow: 0, viewportRow: 0, atBottom: true,
      hasNewOutput: false, commands: [], canGoBack: false, peek: null,
    });
    await pane.write(output("live output after erase", 12));
    await vi.waitFor(() => expect(pane.navigation.getSnapshot().enabled).toBe(true));
    expect(pane.navigation.getSnapshot()).toMatchObject({ atBottom: true, hasNewOutput: false, notice: null });
    expect(pane.session.term.buffer.normal.viewportY).toBe(pane.session.term.buffer.normal.baseY);
    expect(pane.handle.getBuffer()).not.toContain("older paused output");
    expect(pane.handle.getBuffer()).toContain("live output after erase");
  });

  it("disposes pane navigation once and makes retained controller references inert", async () => {
    const pane = await setup();
    await pane.start("observed command before close");
    await pane.write(output("output before close", 12));
    await pane.finish(0);
    pane.navigation.beginPeek(0.2);
    const commandId = pane.navigation.getSnapshot().commands[0].id;
    const disposed = vi.spyOn(pane.navigation, "dispose");
    const changed = vi.fn();
    subscriptions.push(pane.navigation.subscribe(changed));
    disposeSession(pane.leaf);
    expect(disposed).toHaveBeenCalledOnce();
    expect(getSessionHandle(pane.leaf)).toBeNull();
    const snapshot = pane.navigation.getSnapshot();
    changed.mockClear();
    pane.navigation.beginPeek(0.5);
    pane.navigation.commitPeek();
    pane.navigation.latest();
    pane.navigation.back();
    pane.navigation.jumpCommand(commandId);
    pane.navigation.startCommand("stale command");
    pane.navigation.finishCommand(1);
    pane.navigation.reset();
    pane.navigation.setActive(true);
    disposeSession(pane.leaf);
    expect(disposed).toHaveBeenCalledOnce();
    expect(pane.navigation.getSnapshot()).toBe(snapshot);
    expect(changed).not.toHaveBeenCalled();
  });

  it("routes unmodified F6 only from an active normal terminal with scrollback and no selection", async () => {
    const keySpy = vi.spyOn(Terminal.prototype, "attachCustomKeyEventHandler");
    const pane = await setup();
    const handler = keySpy.mock.lastCall![0];
    const opened = vi.fn();
    setSessionCallbacks(pane.leaf, { onNavigationOpen: opened });
    const press = (options: KeyboardEventInit = {}) => {
      const key = new KeyboardEvent("keydown", { key: "F6", bubbles: true, cancelable: true, ...options });
      const stop = vi.spyOn(key, "stopPropagation");
      return { key, stop, result: handler(key) };
    };

    expect(press().result).toBe(true);
    expect(opened).not.toHaveBeenCalled();
    await pane.write(output("searchable output"));
    await vi.waitFor(() => expect(pane.navigation.getSnapshot().enabled).toBe(true));
    const accepted = press();
    expect(accepted.result).toBe(false);
    expect(accepted.key.defaultPrevented).toBe(true);
    expect(accepted.stop).toHaveBeenCalledOnce();
    expect(opened).toHaveBeenCalledOnce();

    for (const options of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }]) {
      const modified = press(options);
      expect(modified.result).toBe(true);
      expect(modified.key.defaultPrevented).toBe(false);
    }
    setSessionActive(pane.leaf, false);
    expect(press().result).toBe(true);
    setSessionActive(pane.leaf, true);
    const selection = vi.spyOn(pane.session.term, "hasSelection").mockReturnValue(true);
    expect(press().result).toBe(true);
    selection.mockRestore();
    await pane.write("\x1b[?1049h");
    expect(press().result).toBe(true);
    expect(opened).toHaveBeenCalledOnce();
    await pane.write("\x1b[?1049l");
    setSessionCallbacks(pane.leaf, {});
    expect(press().result).toBe(true);
  });
});
