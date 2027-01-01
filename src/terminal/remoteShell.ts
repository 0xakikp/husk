import { parseSshShellCommand, type SshShellCommand } from "../remote/remoteTarget";

/** Whether a command starts an interactive ssh/mosh shell, and the target label
 * the explorer and Ask Glyph may use for it. A remote session whose command
 * Glyph can't reproduce exactly has no label, and `reason` says why. */
export function parseRemoteShell(command: string): SshShellCommand {
  return parseSshShellCommand(command);
}

/** The target label of a direct interactive ssh/mosh command, or null. */
export function parseRemoteShellTarget(command: string): string | null {
  const parsed = parseSshShellCommand(command);
  return parsed.remote ? parsed.label : null;
}
