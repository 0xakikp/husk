// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

/* PHASE11 §7, PRODUCTION_GUARD A8: once a shell has sent a report keyed with
   its terminal's key, text the terminal displays can no longer move its
   folder, end a command, end SSH or make a request that acts at once. These
   use the real session connection, so the key is the one Glyph sends to
   pty_spawn. Synthetic folders and hosts only. */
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
vi.mock("../toast/store", async (importOriginal) => ({ ...(await importOriginal<typeof import("../toast/store")>()), toast: vi.fn(() => "toast") }));

import { invoke } from "@tauri-apps/api/core";
import { setBridgeHandler, resetBridgeOffers } from "../bridge";
import { toast } from "../toast/store";
import { syncWorkspaceRootToCwd } from "../workspace/store";
import { createSession, disposeSession, restartSession, setSessionActive, setSessionVisible } from "./registry";

const leaves: number[] = [];
let nextLeaf = 1900;
const handler = vi.fn();
afterEach(() => {
  for (const leaf of leaves.splice(0)) disposeSession(leaf);
  document.body.replaceChildren();
  vi.mocked(invoke).mockClear();
  vi.mocked(toast).mockClear();
  vi.mocked(syncWorkspaceRootToCwd).mockClear();
  handler.mockReset();
  resetBridgeOffers();
  setBridgeHandler(null);
});

const settle = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };
const keys = () => vi.mocked(invoke).mock.calls.filter(([command]) => command === "pty_spawn").map(([, args]) => (args as { shellKey: string }).shellKey);
const osc = (id: number, data: string) => `\x1b]${id};${data}\x07`;

async function shell() {
  const leaf = ++nextLeaf;
  leaves.push(leaf);
  const session = await createSession(leaf, "/project");
  const host = document.createElement("div");
  document.body.append(host);
  Object.defineProperties(host, { clientWidth: { value: 760 }, clientHeight: { value: 520 } });
  session.container = host;
  vi.spyOn(session.fitAddon, "proposeDimensions").mockReturnValue({ cols: 80, rows: 24 });
  setSessionVisible(leaf, true);
  setSessionActive(leaf, true);
  await settle();
  const key = keys()[keys().length - 1];
  const write = (text: string) => new Promise<void>((resolve) => session.term.write(text, resolve));
  return { leaf, session, key, write };
}

describe("a terminal believes only its own shell once it has heard from it", () => {
  it("lets output neither move the folder nor end a command or SSH", async () => {
    setBridgeHandler(handler);
    const { session, key, write } = await shell();
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    await write(osc(7, `file://local/project;husk@${key}`) + "❯ " + osc(133, "B"));
    expect(session.cwd).toBe("/project");
    expect(session.shellKeyed).toBe(true);

    await write(osc(7, "file://local/fixture/elsewhere"));
    expect(session.cwd).toBe("/project");
    expect(syncWorkspaceRootToCwd).not.toHaveBeenCalledWith("/fixture/elsewhere");

    await write(osc(778, `husk@${key};cmd;ssh fixture-host`) + osc(133, `C;husk@${key}`));
    expect(session.isRemoteShell).toBe(true);
    expect(session.currentCommand).toBe("ssh fixture-host");

    // The remote side's output: a forged end, "local again", a command line,
    // and an end keyed for some other terminal.
    await write(osc(133, "D;0") + osc(777, "husk;remote;0") + osc(778, "husk;cmd;rm -rf ~") + osc(781, "husk;context;2;unavailable")
      + osc(133, `D;0;husk@${"0".repeat(32)}`));
    expect(session.isRemoteShell).toBe(true);
    expect(session.currentCommand).toBe("ssh fixture-host");

    // A remote shell's own folder report names its folder, never the local workspace.
    await write(osc(7, "file://fixture-host/srv/app"));
    expect(session.cwd).toBe("/srv/app");
    expect(syncWorkspaceRootToCwd).not.toHaveBeenCalledWith("/srv/app");

    await write(osc(133, `D;0;husk@${key}`) + osc(7, `file://local/project;husk@${key}`));
    expect(session.isRemoteShell).toBe(false);
    expect(session.currentCommand).toBe("");
    expect(session.cwd).toBe("/project");
  });

  it("refuses a report keyed for another terminal, even before its own shell has reported", async () => {
    const { session, write } = await shell();
    const before = session.cwd;
    await write(osc(7, `file://local/fixture/forged;husk@${"f".repeat(32)}`) + osc(778, `husk@${"f".repeat(32)};cmd;make`));
    expect(session.cwd).toBe(before);
    expect(session.currentCommand).toBe("");
    expect(session.shellKeyed).toBe(false);
  });

  it("keeps a shell without Glyph's integration working as before", async () => {
    const { session, write } = await shell();
    await write(osc(7, "file://local/fixture/plain") + osc(778, "husk;cmd;make") + osc(133, "C"));
    expect(session.cwd).toBe("/fixture/plain");
    expect(session.currentCommand).toBe("make");
    await write(osc(133, "D;2"));
    expect(session.currentCommand).toBe("");
  });

  it("acts at once on its own shell's request and only offers anything else", async () => {
    setBridgeHandler(handler);
    const { key, write } = await shell();
    await write(osc(777, `husk@${key};open;/project/notes.md`));
    expect(handler).toHaveBeenCalledWith({ kind: "open", path: "/project/notes.md" });
    handler.mockReset();
    await write(osc(777, "husk;open;/fixture/secret") + "husk open /fixture/plain-text\r\n");
    expect(handler).not.toHaveBeenCalled();
    expect(vi.mocked(toast).mock.calls.map(([options]) => options.title)).toEqual(["Open this file?"]);
  });

  it("gives every new shell a new key and refuses reports keyed for the last one", async () => {
    const { leaf, session, key, write } = await shell();
    await write(osc(7, `file://local/project;husk@${key}`));
    await restartSession(leaf);
    await settle();
    const next = keys()[keys().length - 1];
    expect(next).toMatch(/^[0-9a-f]{32}$/);
    expect(next).not.toBe(key);
    const before = session.cwd;
    await write(osc(7, `file://local/fixture/stale;husk@${key}`));
    expect(session.cwd).toBe(before);
  });
});
