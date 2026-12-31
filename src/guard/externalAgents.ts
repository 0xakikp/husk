/* Production Guard · signed-in CLI agents (PRODUCTION_GUARD gap 6).
 *
 * A signed-in CLI (Claude Code, Codex, Gemini CLI, Kimi Code) is a separate
 * program. Glyph starts it with that CLI's own flags for no tools, and with
 * only the environment it needs (ai_cli.rs), but it cannot confine it: no OS
 * sandbox holds it to those flags, and it runs as the user, with the user's
 * files. So it does not start where the work is Production protected: the
 * folder it would run in, or the terminal the conversation is about. Anywhere
 * else, what it proposes still goes through the broker and the execution
 * review. */

import { getProtectionAssignments } from "./assignments";
import { captureTerminalEvidence, type TerminalEvidence } from "./terminalEvidence";
import { normalizeFolder, resolveProtection, type ProtectionAssignment } from "./policy";

/** Why `agent` must not start, or null when it may. */
export function externalAgentRefusal(
  agent: string,
  workspacePath: string | null | undefined,
  evidence: Pick<TerminalEvidence, "location"> = captureTerminalEvidence(),
  assignments: readonly ProtectionAssignment[] = getProtectionAssignments(),
): string | null {
  const protectedPlaces: string[] = [];
  const workspace = typeof workspacePath === "string" && workspacePath.trim().startsWith("/") ? normalizeFolder(workspacePath) : null;
  if (workspace && resolveProtection({ location: { kind: "local", folder: workspace }, components: [] }, assignments).level === "protected") {
    protectedPlaces.push(`the workspace ${workspace}`);
  }
  const { location } = evidence;
  const terminalFolder = location.kind === "local" && location.folder ? normalizeFolder(location.folder) : null;
  if (!(terminalFolder && terminalFolder === workspace) && resolveProtection({ location, components: [] }, assignments).level === "protected") {
    protectedPlaces.push(location.kind === "ssh" ? `the terminal's SSH host ${location.host}` : `the terminal's folder ${terminalFolder ?? "on this computer"}`);
  }
  if (!protectedPlaces.length) return null;
  return `${agent} did not start: ${protectedPlaces.join(" and ")} ${protectedPlaces.length > 1 ? "are" : "is"} Production protected. `
    + "Glyph cannot hold a signed-in CLI to the flags that turn its tools off, so it does not run one there. "
    + "Use an API or local model, whose requests Glyph makes itself, or change the assignment in Settings → Permissions.";
}
