// Tauri bindings for the native language-server commands (src-tauri/src/lsp.rs).
// Trust and executable approval are decided natively; nothing here can grant
// either without the person answering a native confirmation.

import type { NativeBridge, NativeEvent, NativeStart } from "./client";
import type { TrustService } from "./manager";

async function core() {
  return import("@tauri-apps/api/core");
}

export function tauriNativeBridge(): NativeBridge {
  return {
    async start(root, serverId, command, args, onEvent) {
      const { invoke, Channel } = await core();
      const channel = new Channel<NativeEvent>();
      channel.onmessage = onEvent;
      return invoke<NativeStart>("lsp_start", { root, serverId, command, args, onEvent: channel });
    },
    async send(id, bodies) { const { invoke } = await core(); await invoke("lsp_send", { id, bodies }); },
    async stop(id) { const { invoke } = await core(); await invoke("lsp_stop", { id }); },
  };
}

export const tauriTrust: TrustService = {
  async status(dirs) {
    const { invoke } = await core();
    const result = await invoke<Array<{ root: string; canonical: string | null; trustedRoot: string | null }>>("lsp_trust_status", { roots: dirs });
    return result.map((item) => ({ canonical: item.canonical, trustedRoot: item.trustedRoot }));
  },
};

export interface ApprovedCommand { serverId: string; path: string; args: string[] }

export async function trustList(): Promise<{ roots: string[]; approved: ApprovedCommand[] }> {
  const { invoke } = await core();
  return invoke("lsp_trust_list");
}

/** Sent when trust changed outside the language service (a pull request's
 *  checkout, PHASE10B §16), so cached placements are forgotten. */
export const TRUST_CHANGED = "glyph:language-server-trust-changed";

/** Shows the native confirmation; rejects when the person declines. */
export async function setTrust(root: string, trusted: boolean): Promise<string> {
  const { invoke } = await core();
  return invoke<string>("lsp_set_trust", { root, trusted });
}

export async function revokeCommand(command: ApprovedCommand): Promise<void> {
  const { invoke } = await core();
  await invoke("lsp_revoke_command", { serverId: command.serverId, path: command.path, args: command.args });
}

export async function resolveCommands(commands: string[], root: string | null): Promise<Array<{ command: string; path: string | null }>> {
  const { invoke } = await core();
  return invoke("lsp_resolve", { commands, root });
}

export async function serverVersion(serverId: string, command: string, args: string[]): Promise<string> {
  const { invoke } = await core();
  return invoke<string>("lsp_version", { serverId, command, args });
}

export interface NativeSession {
  id: number; root: string; serverId: string; program: string; pid: number | null; uptimeMs: number;
  memoryBytes: number | null; cpuPercent: number | null; stderr: string[];
}

export async function nativeSessions(): Promise<NativeSession[]> {
  const { invoke } = await core();
  return invoke("lsp_sessions");
}

/** End servers a previous page load started (a reload must start clean). */
export async function resetNative(): Promise<number> {
  const { invoke } = await core();
  return invoke<number>("lsp_reset");
}
