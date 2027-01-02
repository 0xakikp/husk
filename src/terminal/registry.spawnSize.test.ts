// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

/* These tests use the real session connection, so the spawn request is the
   one Glyph sends. The native side is the mocked invoke below. */
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string) => {
    if (command === "pty_spawn") return 7;
    if (command === "pty_attach" || command === "pty_status") return { state: "running" };
    return undefined;
  }),
  convertFileSrc: (path: string) => path,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ readText: vi.fn(), writeText: vi.fn() }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => "", syncWorkspaceRootToCwd: vi.fn() }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => undefined) }));
vi.mock("./sessionWake", () => ({ installTerminalWakeChecks: () => () => {}, mayRestoreTerminalFocus: () => false }));

import { invoke } from "@tauri-apps/api/core";
import { getPrefs, setPrefs } from "../settings/preferences";
import { attachSession, createSession, disposeSession, restartSession, setSessionVisible } from "./registry";

const leaves: number[] = [];
let nextLeaf = 900;
afterEach(() => {
  for (const leaf of leaves.splice(0)) disposeSession(leaf);
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.mocked(invoke).mockClear();
});

const spawns = () => vi.mocked(invoke).mock.calls.filter(([command]) => command === "pty_spawn");
// Every shell gets its own key (shellKey.ts, registry.shellKey.test.ts).
const KEY = expect.stringMatching(/^[0-9a-f]{32}$/);
const settle = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };

async function newSession() {
  const leaf = ++nextLeaf;
  leaves.push(leaf);
  const session = await createSession(leaf, "/project");
  const host = document.createElement("div");
  document.body.append(host);
  Object.defineProperties(host, { clientWidth: { value: 760 }, clientHeight: { value: 520 } });
  session.container = host;
  return { leaf, session };
}

describe("a new shell starts at its pane's measured size", () => {
  it("waits for the pane to be measured, then spawns at that grid, not xterm's 80×24", async () => {
    const { leaf, session } = await newSession();
    vi.spyOn(session.fitAddon, "proposeDimensions").mockReturnValue({ cols: 63, rows: 31 });
    await settle();
    expect(spawns()).toEqual([]);

    setSessionVisible(leaf, true);
    await settle();
    expect(spawns()).toEqual([["pty_spawn", { cols: 63, rows: 31, cwd: "/project", shellKey: KEY }]]);
  });

  it("spawns after the single fit of a pane attached once it is already shown", async () => {
    const leaf = ++nextLeaf;
    leaves.push(leaf);
    const session = await createSession(leaf, "/project");
    setSessionVisible(leaf, true);
    await settle();
    const host = document.createElement("div");
    document.body.append(host);
    Object.defineProperties(host, { clientWidth: { value: 760 }, clientHeight: { value: 520 } });
    const fit = vi.spyOn(session.fitAddon, "proposeDimensions").mockReturnValue({ cols: 63, rows: 31 });
    attachSession(leaf, host);
    await settle();
    expect(fit).toHaveBeenCalledTimes(1);
    expect(spawns()).toEqual([["pty_spawn", { cols: 63, rows: 31, cwd: "/project", shellKey: KEY }]]);
  });

  it("counts a pane whose measured grid is already xterm's own", async () => {
    const { leaf, session } = await newSession();
    vi.spyOn(session.fitAddon, "proposeDimensions").mockReturnValue({ cols: session.term.cols, rows: session.term.rows });
    setSessionVisible(leaf, true);
    await settle();
    expect(spawns()).toEqual([["pty_spawn", { cols: 80, rows: 24, cwd: "/project", shellKey: KEY }]]);
  });

  it("starts a shell that is never measured at the default grid after a short wait", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { leaf, session } = await newSession();
    // A grid too small to use does not count as a measurement.
    vi.spyOn(session.fitAddon, "proposeDimensions").mockReturnValue({ cols: 2, rows: 1 });
    setSessionVisible(leaf, true);
    await vi.advanceTimersByTimeAsync(1_400);
    expect(spawns()).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(spawns()).toEqual([["pty_spawn", { cols: 80, rows: 24, cwd: "/project", shellKey: KEY }]]);
  });

  it("never starts the shell of a terminal closed while it waits", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { leaf } = await newSession();
    disposeSession(leaf);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(spawns()).toEqual([]);
  });

  it("restarts a measured shell at once, at the pane's current grid", async () => {
    const { leaf, session } = await newSession();
    const measure = vi.spyOn(session.fitAddon, "proposeDimensions").mockReturnValue({ cols: 63, rows: 31 });
    setSessionVisible(leaf, true);
    await settle();
    measure.mockReturnValue({ cols: 90, rows: 30 });
    setSessionVisible(leaf, false);
    setSessionVisible(leaf, true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    void restartSession(leaf);
    await settle();
    expect(spawns().slice(-1)).toEqual([["pty_spawn", { cols: 90, rows: 30, cwd: "/project", shellKey: KEY }]]);
  });
});

describe("local font readiness and retained terminal grids", () => {
  const originalFonts = Object.getOwnPropertyDescriptor(document, "fonts");
  const originalFamily = getPrefs().fontFamily;
  afterEach(() => {
    if (originalFonts) Object.defineProperty(document, "fonts", originalFonts);
    else Reflect.deleteProperty(document, "fonts");
    setPrefs({ fontFamily: originalFamily });
  });

  function coldFont() {
    let finish!: () => void;
    let fail!: () => void;
    const pending = new Promise<void>((resolve, reject) => { finish = resolve; fail = reject; });
    const load = vi.fn(() => pending);
    Object.defineProperty(document, "fonts", { configurable: true, value: { check: () => false, load } });
    setPrefs({ fontFamily: "iosevka" });
    return { finish, fail, load };
  }

  it("fits and spawns once using the selected cell width on cold restore", async () => {
    const { finish, load } = coldFont();
    const { leaf, session } = await newSession();
    const measure = vi.spyOn(session.fitAddon, "proposeDimensions").mockImplementation(() => ({
      cols: session.term.options.fontFamily?.includes('"Iosevka"') ? 130 : 101, rows: 23,
    }));
    setSessionVisible(leaf, true);
    expect(measure).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledWith('14px "Iosevka"', "W");
    finish();
    await settle();
    expect(measure).toHaveBeenCalledTimes(1);
    expect(spawns()).toEqual([["pty_spawn", { cols: 130, rows: 23, cwd: "/project", shellKey: KEY }]]);
  });

  it("starts with fallback if loading stalls and adopts a late face when the pane is shown again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { finish } = coldFont();
    const { leaf, session } = await newSession();
    const measure = vi.spyOn(session.fitAddon, "proposeDimensions").mockImplementation(() => ({
      cols: session.term.options.fontFamily?.includes('"Iosevka"') ? 130 : 101, rows: 23,
    }));
    setSessionVisible(leaf, true);
    await vi.advanceTimersByTimeAsync(310);
    expect(spawns()[0][1]).toMatchObject({ cols: 101 });
    setSessionVisible(leaf, false);
    finish();
    await vi.advanceTimersByTimeAsync(120);
    expect(measure).toHaveBeenCalledTimes(1);
    setSessionVisible(leaf, true);
    expect(session.term.cols).toBe(130);
    expect(measure).toHaveBeenCalledTimes(2);
    expect(spawns()).toHaveLength(1);
  });

  it("keeps the newer font when an earlier request finishes and ignores disposal", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { finish } = coldFont();
    const { leaf, session } = await newSession();
    const measure = vi.spyOn(session.fitAddon, "proposeDimensions").mockReturnValue({ cols: 100, rows: 23 });
    setSessionVisible(leaf, true);
    setPrefs({ fontFamily: "system" });
    await vi.advanceTimersByTimeAsync(100);
    const selected = session.term.options.fontFamily;
    const fitsBeforeStaleLoad = measure.mock.calls.length;
    expect(selected).toContain("Menlo");
    finish();
    await vi.advanceTimersByTimeAsync(350);
    expect(session.term.options.fontFamily).toBe(selected);
    expect(measure).toHaveBeenCalledTimes(fitsBeforeStaleLoad);

    const second = coldFont();
    const another = await newSession();
    const closedFit = vi.spyOn(another.session.fitAddon, "proposeDimensions");
    disposeSession(another.leaf);
    second.finish();
    await vi.advanceTimersByTimeAsync(350);
    expect(closedFit).not.toHaveBeenCalled();
  });

  it("continues to the normal fallback stack if the local asset fails", async () => {
    const { fail } = coldFont();
    const { leaf, session } = await newSession();
    const measure = vi.spyOn(session.fitAddon, "proposeDimensions").mockReturnValue({ cols: 101, rows: 23 });
    setSessionVisible(leaf, true);
    fail();
    await settle();
    expect(measure).toHaveBeenCalledTimes(1);
    expect(spawns()).toHaveLength(1);
  });
});
