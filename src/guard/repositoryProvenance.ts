/* Production Guard · task provenance and the repository check (Phase 10C;
 * roadmap §5b).
 *
 * Every approval is bound to the repository, worktree and HEAD its folder was
 * in at the review (executionReview.ts), so a branch switch or another
 * worktree before the run makes it stale. A Task Mode task, and a Pilot
 * session, records the same at its start, kept in its history. While it
 * runs, a command whose folder is in another repository, worktree or branch
 * waits for approval even at Trusted development, with the difference
 * stated. Approving continues the work there, and the task records that too.
 *
 * Evidence only: a state Glyph could not read is "unknown", never a guess.
 * Once a task has a record, a command whose repository cannot be read waits
 * for approval, and is never adopted as the task's. When Git could be read
 * neither at the start nor now, nothing is known to have changed, and nothing
 * more is asked: Git that cannot read a repository cannot switch it either.
 * Pure, so saved tasks can restore it. */

import { headLabel, LINKED_WORKTREE } from "../git/repositoryWording";

export type RepositoryState =
  | {
    kind: "repository";
    /** The worktree's top folder. */
    root: string;
    /** This worktree's Git directory. */
    gitDir: string;
    /** The repository's shared Git directory: the same in all its worktrees. */
    commonDir: string;
    linked: boolean;
    /** The branch, or the commit (8 characters) a detached HEAD is at. */
    branch: string;
    detached: boolean;
  }
  | { kind: "none" }
  | { kind: "unknown" };

export const UNKNOWN_REPOSITORY: RepositoryState = Object.freeze({ kind: "unknown" });

/** Equal for the same repository, worktree and HEAD. A first commit on a
 *  branch does not change it; moving a detached HEAD does. */
export function repositoryKey(state: RepositoryState): string {
  return state.kind === "repository"
    ? JSON.stringify([state.commonDir, state.gitDir, state.root, state.detached, state.branch])
    : state.kind;
}

/** "/projects/api · main", "/projects/api-fix · Detached at 1a2b3c4d · Linked worktree". */
export function repositoryLabel(state: RepositoryState): string {
  if (state.kind === "none") return "Not in a Git repository";
  if (state.kind === "unknown") return "Repository not read";
  return [state.root, headLabel(state), ...(state.linked ? [LINKED_WORKTREE] : [])].join(" · ");
}

export type RepositoryChange = { label: string; message: string };

/** How the repository a command runs in differs from the one the work
 *  recorded, or null when it is the same (or neither could ever be read).
 *  The message is the approval's reason, so it says what approving does. */
export function repositoryChange(expected: RepositoryState, current: RepositoryState): RepositoryChange | null {
  if (repositoryKey(expected) === repositoryKey(current)) return null;
  if (current.kind === "unknown") {
    return {
      label: "Repository not read",
      message: expected.kind === "repository"
        ? `Glyph could not read the repository here, so it cannot confirm that this command runs in the task’s repository (${repositoryLabel(expected)}).`
        : "Glyph could not read whether this folder is in a Git repository, so it cannot confirm that this command runs where the task works.",
    };
  }
  const continues = current.kind === "repository" ? ` If you approve, the task continues in ${repositoryLabel(current)}.` : " If you approve, the task continues outside a repository.";
  if (expected.kind === "unknown") {
    return { label: "Repository recorded", message: `Glyph has no record of the repository this task works in.${continues}` };
  }
  if (expected.kind === "none") {
    return { label: "Repository changed", message: `This command runs in a Git repository, and the task has been working outside one.${continues}` };
  }
  if (current.kind === "none") {
    return { label: "Repository changed", message: `This command’s folder is not in the task’s repository (${expected.root}).${continues}` };
  }
  if (current.commonDir !== expected.commonDir) {
    return { label: "Repository changed", message: current.root === expected.root
      ? `The repository at ${current.root} was replaced while the task ran: its Git directory is not the one the task recorded.${continues}`
      : `This command runs in another repository (${current.root}), not the task’s (${expected.root}).${continues}` };
  }
  if (current.gitDir !== expected.gitDir || current.root !== expected.root) {
    return { label: "Worktree changed", message: `This command runs in another worktree of the task’s repository (${current.root}), not the task’s (${expected.root}).${continues}` };
  }
  return {
    label: "Branch changed",
    message: `The branch changed while the task ran: it was ${inSentence(expected)}, and it is now ${inSentence(current)}. If you approve, the task continues ${current.detached ? "there" : `on ${current.branch}`}.`,
  };
}

/** "main", or "detached at 1a2b3c4d" within a sentence. */
function inSentence(state: Extract<RepositoryState, { kind: "repository" }>): string {
  return state.detached ? headLabel(state).replace(/^D/, "d") : state.branch;
}

const text = (value: unknown, max = 4_096): value is string => typeof value === "string" && value.length > 0 && value.length <= max;

/** A saved state, or unknown when it is missing or malformed: a damaged
 *  record never passes for the real repository. */
export function restoreRepositoryState(raw: unknown): RepositoryState {
  if (!raw || typeof raw !== "object") return UNKNOWN_REPOSITORY;
  const value = raw as Record<string, unknown>;
  if (value.kind === "none") return { kind: "none" };
  if (value.kind !== "repository") return UNKNOWN_REPOSITORY;
  const { root, gitDir, commonDir, linked, branch, detached } = value;
  if (!text(root) || !text(gitDir) || !text(commonDir) || !text(branch, 1_024) || typeof linked !== "boolean" || typeof detached !== "boolean") return UNKNOWN_REPOSITORY;
  return { kind: "repository", root, gitDir, commonDir, linked, branch, detached };
}
