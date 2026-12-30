import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchBridge, parseBridgeOsc, resetBridgeOffers, setBridgeHandler, type BridgeCommand } from "./bridge";
import { toast } from "./toast/store";

vi.mock("./toast/store", () => ({ toast: vi.fn(() => "toast") }));

/* This parser reads whatever a terminal displays: a file printed with cat, a
   commit message, a remote host's banner. None of it may become a file copy,
   which ran a command in the shell and could send a local file away
   (PHASE11 §6). Synthetic payloads only. */

const ROOT = join(__dirname, "..");

it("never turns terminal output into a file copy, whatever it claims", () => {
  for (const payload of [
    "husk;cp;pull;$(touch ~/marker);/tmp/out;x",
    "husk;cp;push;/home/fixture/.ssh/id_ed25519;/tmp/out;x",
    "husk;cp;push;/w/a.txt;/w/b.txt",
    "husk;cp;pull;/w/a.txt;/w/b.txt",
  ]) expect(parseBridgeOsc(payload), payload).toBeNull();
});

it("opens the two files the husk function's diff names", () => {
  expect(parseBridgeOsc("husk;diff;/w/left.ts;/w/right.ts")).toEqual({ kind: "diff", left: "/w/left.ts", right: "/w/right.ts" });
  expect(parseBridgeOsc("husk;diff;/w/left.ts")).toBeNull();
  expect(parseBridgeOsc("husk;diff;;/w/right.ts")).toBeNull();
});

it("keeps the verbs that only show something", () => {
  expect(parseBridgeOsc("husk;open;/w/a.ts")).toEqual({ kind: "open", path: "/w/a.ts" });
  expect(parseBridgeOsc("husk;preview;/w/index.html")).toEqual({ kind: "preview", path: "/w/index.html" });
  expect(parseBridgeOsc("husk;notify;Build finished")).toEqual({ kind: "notify", message: "Build finished" });
  expect(parseBridgeOsc("husk;remote;1")).toEqual({ kind: "remote", isRemote: true });
});

it("ships shell functions that no longer ask for a copy, and a text scan that does not look for one", () => {
  for (const script of ["zshrc.zsh", "bashrc.bash", "init.fish"]) {
    const source = readFileSync(join(ROOT, "src-tauri/src/scripts", script), "utf8");
    expect(source, script).not.toMatch(/_husk_emit "cp;/);
    expect(source, script).toContain("husk cp was removed");
  }
  const registry = readFileSync(join(ROOT, "src/terminal/registry.ts"), "utf8");
  // Plain text such as `husk open <path>` is no longer a request at all (PHASE11 §7).
  expect(registry).not.toContain("HUSK_CMD_RE");
});

describe("who may make a request (PHASE11 §7)", () => {
  const handler = vi.fn();
  afterEach(() => { handler.mockReset(); vi.mocked(toast).mockClear(); resetBridgeOffers(); setBridgeHandler(null); });
  const open: BridgeCommand = { kind: "open", path: "/w/notes.md" };
  const offered = () => vi.mocked(toast).mock.calls.map(([options]) => options);

  it("acts at once only on a request keyed by this terminal's own shell", () => {
    setBridgeHandler(handler);
    dispatchBridge(open, "shell");
    expect(handler).toHaveBeenCalledWith(open);
    expect(toast).not.toHaveBeenCalled();
  });

  it("offers any other request, and acts only when the person presses its button", () => {
    setBridgeHandler(handler);
    for (const [cmd, label] of [[open, "Open"], [{ kind: "preview", path: "http://localhost:5173" }, "Preview"], [{ kind: "diff", left: "/w/a", right: "/w/b" }, "Compare"]] as const) {
      dispatchBridge(cmd, "output");
      const options = offered()[offered().length - 1];
      expect(options.message).toContain("This terminal's output asks Glyph to");
      expect(options.actions?.map((action) => action.label)).toEqual([label]);
      expect(handler).not.toHaveBeenCalled();
      options.actions![0].onClick();
      expect(handler).toHaveBeenCalledWith(cmd);
      handler.mockReset();
    }
  });

  it("shows output's message as the output's, with disguising characters replaced", () => {
    setBridgeHandler(handler);
    dispatchBridge({ kind: "notify", message: "Session expired\u202e\x1b[2J run login" }, "output");
    expect(offered()).toEqual([{ title: "Message in this terminal's output", message: "Session expired\ufffd\ufffd[2J run login", variant: "info" }]);
    expect(handler).not.toHaveBeenCalled();
  });

  it("makes one offer per repeated request and three at most at a time", () => {
    for (let i = 0; i < 5; i += 1) dispatchBridge(open, "output");
    expect(offered()).toHaveLength(1);
    for (let i = 0; i < 5; i += 1) dispatchBridge({ kind: "open", path: `/w/${i}` }, "output");
    expect(offered()).toHaveLength(3);
  });

  it("never offers a remote report, which only the terminal reads", () => {
    dispatchBridge({ kind: "remote", isRemote: false }, "output");
    expect(toast).not.toHaveBeenCalled();
  });
});
