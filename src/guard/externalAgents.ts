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
import { canonicalSpellings, hasStricterFolder } from "./canonicalSpellings";
import { captureTerminalEvidence, type TerminalEvidence } from "./terminalEvidence";
import { normalizeFolder, resolveProtection, type ProtectionAssignment } from "./policy";

type Places = { workspace: string | null; terminalFolder: string | null; places: string[] };

/** The places that are Production protected, by their own spelling. */
function protectedPlaces(
  workspacePath: string | null | undefined,
  evidence: Pick<TerminalEvidence, "location">,
  assignments: readonly ProtectionAssignment[],
): Places {
  const places: string[] = [];
  const workspace = typeof workspacePath === "string" && workspacePath.trim().startsWith("/") ? normalizeFolder(workspacePath) : null;
  if (workspace && resolveProtection({ location: { kind: "local", folder: workspace }, components: [] }, assignments).level === "protected") {
    places.push(`the workspace ${workspace}`);
  }
  const { location } = evidence;
  const terminalFolder = location.kind === "local" && location.folder ? normalizeFolder(location.folder) : null;
  if (!(terminalFolder && terminalFolder === workspace) && resolveProtection({ location, components: [] }, assignments).level === "protected") {
    places.push(location.kind === "ssh" ? `the terminal's SSH host ${location.host}` : `the terminal's folder ${terminalFolder ?? "on this computer"}`);
  }
  return { workspace, terminalFolder, places };
}

/** The same places with every spelling compared (canonicalSpellings): a
 *  symbolic link to a Production protected folder is that folder. A folder
 *  the system cannot resolve keeps its own spelling's answer; nothing can
 *  start in a folder that does not exist. */
async function protectedPlacesResolved(
  workspacePath: string | null | undefined,
  evidence: Pick<TerminalEvidence, "location">,
  assignments: readonly ProtectionAssignment[],
): Promise<string[]> {
  const lexical = protectedPlaces(workspacePath, evidence, assignments);
  if (!hasStricterFolder(assignments)) return lexical.places;
  const { workspace, terminalFolder } = lexical;
  const asked = [...new Set([workspace, terminalFolder].filter((folder): folder is string => folder !== null))];
  if (!asked.length) return lexical.places;
  const spellings = await canonicalSpellings(asked, assignments);
  const places = [...lexical.places];
  asked.forEach((folder, index) => {
    const label = folder === workspace ? `the workspace ${folder}` : `the terminal's folder ${folder}`;
    if (places.includes(label)) return;
    const spelled = [folder, spellings.folders[index]].filter((value): value is string => value !== null);
    if (spelled.some((value) => resolveProtection({ location: { kind: "local", folder: value }, components: [] }, spellings.assignments).level === "protected")) {
      places.push(label);
    }
  });
  return places;
}

const where = (places: string[]) => `${places.join(" and ")} ${places.length > 1 ? "are" : "is"} Production protected.`;

function cliRefusal(agent: string, places: string[]): string | null {
  if (!places.length) return null;
  return `${agent} did not start: ${where(places)} `
    + "Glyph cannot hold a signed-in CLI to the flags that turn its tools off, so it does not run one there. "
    + "Use an API or local model, whose requests Glyph makes itself, or change the assignment in Settings → Permissions.";
}

/** Why `agent` must not start, or null when it may. By each folder's own
 *  spelling: for display. Starting a CLI uses externalAgentRefusalChecked. */
export function externalAgentRefusal(
  agent: string,
  workspacePath: string | null | undefined,
  evidence: Pick<TerminalEvidence, "location"> = captureTerminalEvidence(),
  assignments: readonly ProtectionAssignment[] = getProtectionAssignments(),
): string | null {
  return cliRefusal(agent, protectedPlaces(workspacePath, evidence, assignments).places);
}

/** Why `agent` must not start, with symbolic links resolved. */
export async function externalAgentRefusalChecked(
  agent: string,
  workspacePath: string | null | undefined,
  evidence: Pick<TerminalEvidence, "location"> = captureTerminalEvidence(),
  assignments: readonly ProtectionAssignment[] = getProtectionAssignments(),
): Promise<string | null> {
  return cliRefusal(agent, await protectedPlacesResolved(workspacePath, evidence, assignments));
}

/* An MCP integration is a separate program too: it runs as the user, with
   the user's credentials and the ambient Kubernetes, cloud or database
   configuration, and Glyph cannot see or confine what it reaches. So where
   the work is Production protected an integration's tool does not run, even
   when approved. The built-in GitHub integration, which enforces read-only
   access itself, is not asked about here (actionBroker.ts). */

/** Why the integration `server` must not run a tool, or null when it may. */
export async function integrationRefusal(
  server: string,
  workspacePath: string | null | undefined,
  evidence: Pick<TerminalEvidence, "location"> = captureTerminalEvidence(),
  assignments: readonly ProtectionAssignment[] = getProtectionAssignments(),
): Promise<string | null> {
  const places = await protectedPlacesResolved(workspacePath, evidence, assignments);
  if (!places.length) return null;
  return `${server} did not run: ${where(places)} `
    + "An integration is a separate program that runs with your credentials and configuration, and Glyph cannot confine it, so it runs no integration there, even when approved. "
    + "Use the tool yourself, or change the assignment in Settings → Permissions.";
}
