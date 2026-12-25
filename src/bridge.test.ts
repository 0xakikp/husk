import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { parseBridgeOsc } from "./bridge";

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
  expect(registry).toMatch(/const HUSK_CMD_RE = \/husk\\s\+\(open\|preview\|notify\|diff\)/);
});
