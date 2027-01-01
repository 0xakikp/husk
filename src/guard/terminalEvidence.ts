/* Production Guard · the terminal a command would run in (Phase 10C).
 *
 * What Glyph already observes about a terminal: its session and PTY
 * generation, the staging scope that proves local or SSH, the folder its shell
 * reported and the prompt revision. Synchronous, and it calls no native
 * command, so a window without terminals (Settings) can import it without
 * being granted any. executionTarget.ts adds the contexts and paths. */

import { getActiveTerminalLeafId, getSessionHandle } from "../terminal/registry";
import { getTerminalStatus } from "../terminal/statusBarState";
import type { ProtectionLocation } from "./policy";

export type TerminalEvidence = {
  leafId: number | null;
  ptyId: number | null;
  /** session:pty:generation. A reconnect or restart issues a new one. */
  scopeToken: string | null;
  /** The status bar's scope: changes when the shell enters or leaves SSH. */
  scopeKey: string | null;
  /** Increases at every new prompt, so a command run in between shows. */
  promptRevision: number | null;
  atPrompt: boolean;
  location: ProtectionLocation;
  /** The folder the shell reported. Over SSH, the remote shell's own report. */
  folder: string | null;
  /** The terminal's keyed integration proved local or SSH, and the local
   *  folder. An unkeyed shell's reports still name them, so assignments on
   *  that folder or host still apply, but nothing is proved. */
  verified: boolean;
  /** Why the location is not verified. */
  reason: string | null;
};

const unknownEvidence = (leafId: number | null, reason: string, extra: Partial<TerminalEvidence> = {}): TerminalEvidence => ({
  leafId, ptyId: null, scopeToken: null, scopeKey: null, promptRevision: null, atPrompt: false,
  location: { kind: "unknown", reason }, folder: null, verified: false, reason, ...extra,
});

/** Synchronous: the terminal as it is now. */
export function captureTerminalEvidence(leafId: number | null = getActiveTerminalLeafId()): TerminalEvidence {
  if (leafId === null) return unknownEvidence(null, "no terminal is selected");
  const handle = getSessionHandle(leafId);
  const ptyId = handle?.getPtyId() ?? null;
  if (!handle || ptyId === null) return unknownEvidence(leafId, "the terminal is not running");
  const status = getTerminalStatus(leafId);
  const scope = handle.getStagingScope();
  const base = {
    leafId, ptyId, scopeKey: status?.scopeKey ?? null, promptRevision: status?.promptRevision ?? null,
    atPrompt: status?.atPrompt === true,
  };
  if (!scope || scope.ptyId !== ptyId) {
    return unknownEvidence(leafId, "the terminal has not reported its folder and connection; shell integration may be missing", {
      ...base, folder: status?.cwd ?? null,
    });
  }
  const statusRemote = status?.scope === "remote" ? true : status?.scope === "local" ? false : null;
  if (statusRemote !== null && statusRemote !== scope.isRemote) {
    return unknownEvidence(leafId, "the terminal’s connection reports disagree", { ...base, scopeToken: scope.token, folder: null });
  }
  // Fakes in tests may leave the method out; every real handle has it.
  const proved = handle.isShellKeyed?.() !== false;
  const unproved = proved ? null : "this terminal’s shell does not use Glyph’s shell integration, so its folder and connection reports are not proved";
  if (scope.isRemote) {
    if (!scope.host) return unknownEvidence(leafId, "the SSH host is unknown", { ...base, scopeToken: scope.token });
    return {
      ...base, scopeToken: scope.token, location: { kind: "ssh", host: scope.host },
      folder: status?.scope === "remote" ? status.cwd : null, verified: proved, reason: unproved,
    };
  }
  return { ...base, scopeToken: scope.token, location: { kind: "local", folder: scope.cwd }, folder: scope.cwd, verified: proved, reason: unproved };
}
