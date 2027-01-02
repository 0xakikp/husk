import type { ProjectLensSnapshot } from "./projectLens";
import { changesLabel, headLabel } from "../git/repositoryWording";

/* Plain-language Project Lens lines (Phase 08B redesign). Built only from the
   local snapshot: no inference, no AI, and nothing is claimed that the
   snapshot does not contain. */

function list(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function projectLensGitLine(snapshot: ProjectLensSnapshot): string {
  if (snapshot.git.inspected === false) return "Git not read over SSH";
  if (!snapshot.git.isRepository) return "Not a Git repository";
  return `${whereOnGit(snapshot.git)}, ${changesLabel(snapshot.git.changedFiles).toLowerCase()}`;
}

/** The snapshot's HEAD in the repository wording the other Git views use:
 *  "main", "main · no commits yet" or "Detached at 1a2b3c4d". */
export function lensHead(git: ProjectLensSnapshot["git"]): string {
  return git.branch ? headLabel({ branch: git.branch, detached: !!git.detached, unborn: !!git.unborn }) : "Unknown branch";
}

/** "On main", "On main · no commits yet" or "Detached at 1a2b3c4d". */
export function whereOnGit(git: ProjectLensSnapshot["git"]): string {
  return !git.branch || git.detached ? lensHead(git) : `On ${lensHead(git)}`;
}

/** One sentence for the discovery state. */
export function projectLensSummary(snapshot: ProjectLensSnapshot): string {
  const parts: string[] = [];
  if (snapshot.stack.length) parts.push(`${list(snapshot.stack.slice(0, 3))}${snapshot.stack.length > 3 ? " and more" : ""}`);
  parts.push(projectLensGitLine(snapshot).replace(/^On /, "on ").replace(/^Not/, "not").replace(/^Detached/, "detached").replace(/^Unknown/, "unknown"));
  const scripts = snapshot.scripts.length;
  if (scripts) parts.push(`${scripts} script${scripts === 1 ? "" : "s"}`);
  const sentence = parts.join(" · ");
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/** The compact line shown once a conversation is under way. */
export function projectLensCompactLine(snapshot: ProjectLensSnapshot): string {
  if (!snapshot.git.isRepository) return snapshot.name;
  const changed = snapshot.git.changedFiles;
  return `${snapshot.name} · ${lensHead(snapshot.git)}${changed ? ` · ${changesLabel(changed)}` : ""}`;
}
