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

export function dispatchBridge(cmd: BridgeCommand): void {
  handler?.(cmd);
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
