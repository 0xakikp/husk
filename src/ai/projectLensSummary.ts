import type { ProjectLensSnapshot } from "./projectLens";

/* Plain-language Project Lens lines (Phase 08B redesign). Built only from the
   local snapshot: no inference, no AI, and nothing is claimed that the
   snapshot does not contain. */

function list(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function projectLensGitLine(snapshot: ProjectLensSnapshot): string {
  if (!snapshot.git.isRepository) return "Not a Git repository";
  const branch = snapshot.git.branch ? `On ${snapshot.git.branch}` : "Detached HEAD";
  const changed = snapshot.git.changedFiles;
  return `${branch}, ${changed ? `${changed} changed file${changed === 1 ? "" : "s"}` : "no changes"}`;
}

/** One sentence for the discovery state. */
export function projectLensSummary(snapshot: ProjectLensSnapshot): string {
  const parts: string[] = [];
  if (snapshot.stack.length) parts.push(`${list(snapshot.stack.slice(0, 3))}${snapshot.stack.length > 3 ? " and more" : ""}`);
  parts.push(projectLensGitLine(snapshot).replace(/^On /, "on ").replace(/^Not/, "not").replace(/^Detached/, "detached"));
  const scripts = snapshot.scripts.length;
  if (scripts) parts.push(`${scripts} script${scripts === 1 ? "" : "s"}`);
  const sentence = parts.join(" · ");
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/** The compact line shown once a conversation is under way. */
export function projectLensCompactLine(snapshot: ProjectLensSnapshot): string {
  if (!snapshot.git.isRepository) return snapshot.name;
  const changed = snapshot.git.changedFiles;
  return `${snapshot.name} · ${snapshot.git.branch || "detached"}${changed ? ` · ${changed} changed` : ""}`;
}
