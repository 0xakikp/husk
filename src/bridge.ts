// Terminal → GUI bridge. The injected shell scripts expose a `husk` command
// that emits OSC 777 (`husk;<verb>;<args>`); the active terminal parses it and
// dispatches here, and App registers a handler that drives the editor / preview
// / notifications / diff.
//
// IMPORTANT: The `husk` command is a shell FUNCTION injected by Husk into
// locally-spawned terminals (bash/zsh/fish). It does NOT exist on remote hosts
// accessed via SSH, docker exec, kubectl exec, etc. — unless you manually add
// the function to the remote shell's rc file (e.g. ~/.bashrc).
//
// Anything a terminal displays can produce these sequences: a file shown with
// cat, a commit message, a remote host's banner. So no verb may run a
// command, read a file to send it anywhere, or write one. `husk cp` did all
// three (any output line could run a command in the shell and send a local
// file to a remote host) and was removed (PHASE11 §6). Use scp, rsync or
// the SFTP panel.
//
// Only a request keyed by this terminal's own shell (src/terminal/shellKey.ts)
// acts at once: that is the person typing `husk …`. Any other request, from
// output or from a `husk` function someone added on a remote host, is offered
// in a notification with a button, and nothing happens unless they press it.
// A message is shown as the output's, not as Glyph's (PHASE11 §7). Plain text
// such as `husk open <path>` is no longer read as a request at all.

import { toast } from "./toast/store";

export type BridgeCommand =
  | { kind: "open"; path: string }
  | { kind: "preview"; path: string }
  | { kind: "notify"; message: string }
  | { kind: "diff"; left: string; right: string }
  | { kind: "remote"; isRemote: boolean };

let handler: ((cmd: BridgeCommand) => void) | null = null;

export function setBridgeHandler(fn: ((cmd: BridgeCommand) => void) | null): void {
  handler = fn;
}

/** shell: keyed by this terminal's own shell. output: anything else. */
export type BridgeSource = "shell" | "output";

export function dispatchBridge(cmd: BridgeCommand, from: BridgeSource): void {
  if (from === "shell") handler?.(cmd);
  else offer(cmd);
}

// Output can repeat a request in a loop: one offer per request at a time,
// and a few at most.
const OFFER_MS = 10_000;
const OFFERS_MAX = 3;
const offers = new Map<string, number>();
// Controls and direction overrides could disguise a path or a message.
const DISGUISE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const shown = (text: string) => {
  const plain = text.replace(DISGUISE, "\ufffd");
  return plain.length > 300 ? `${plain.slice(0, 299)}…` : plain;
};

function offer(cmd: BridgeCommand): void {
  if (cmd.kind === "remote") return;
  const now = Date.now();
  for (const [request, at] of offers) if (now - at >= OFFER_MS) offers.delete(request);
  const request = JSON.stringify(cmd);
  if (offers.has(request) || offers.size >= OFFERS_MAX) return;
  offers.set(request, now);
  const act = (label: string) => ({ label, onClick: () => { offers.delete(request); handler?.(cmd); } });
  const ask = "Open it only if you expected this.";
  switch (cmd.kind) {
    case "notify":
      toast({ title: "Message in this terminal's output", message: shown(cmd.message), variant: "info" });
      break;
    case "open":
      toast({ title: "Open this file?", message: `This terminal's output asks Glyph to open ${shown(cmd.path)}. ${ask}`, variant: "info", duration: OFFER_MS, actions: [act("Open")] });
      break;
    case "preview":
      toast({ title: "Preview this?", message: `This terminal's output asks Glyph to preview ${shown(cmd.path)}. ${ask}`, variant: "info", duration: OFFER_MS, actions: [act("Preview")] });
      break;
    case "diff":
      toast({ title: "Compare these files?", message: `This terminal's output asks Glyph to compare ${shown(cmd.left)} with ${shown(cmd.right)}. ${ask}`, variant: "info", duration: OFFER_MS, actions: [act("Compare")] });
      break;
  }
}

/** For tests: forget the offers made so far. */
export function resetBridgeOffers(): void {
  offers.clear();
}

/** Parse an OSC 777 payload (`husk;<verb>;<args>`) into a command. */
export function parseBridgeOsc(data: string): BridgeCommand | null {
  if (!data.startsWith("husk;")) return null;
  const payload = data.slice("husk;".length);
  const semi = payload.indexOf(";");
  const verb = semi < 0 ? payload : payload.slice(0, semi);
  const rest = semi < 0 ? "" : payload.slice(semi + 1);
  switch (verb) {
    case "open":
      return rest ? { kind: "open", path: rest } : null;
    case "preview":
      return rest ? { kind: "preview", path: rest } : null;
    case "notify":
      return rest ? { kind: "notify", message: rest } : null;
    case "diff": {
      // The husk function sends "diff;<left>;<right>".
      const parts = rest.split(";");
      if (parts.length < 2 || !parts[0] || !parts[1]) return null;
      return { kind: "diff", left: parts[0], right: parts.slice(1).join(";") };
    }
    case "remote":
      return { kind: "remote", isRemote: rest === "1" };
    default:
      return null;
  }
}
