/* Production Guard · the repository read behind task provenance and every
 * approval's binding (repositoryProvenance.ts). Kept apart so a test of a
 * path that reviews commands can stand in for Git in one line. */

import { repositoryIdentity } from "../git/client";
import { UNKNOWN_REPOSITORY, type RepositoryState } from "./repositoryProvenance";

/** The repository, worktree and HEAD `folder` is in, read now through Git's
 *  read-only plumbing (no hooks, filters or fsmonitor run). A failed read is
 *  unknown, never a guess. */
export async function readRepositoryState(folder: string): Promise<RepositoryState> {
  try {
    const identity = await repositoryIdentity(folder);
    if (!identity) return { kind: "none" };
    const { root, gitDir, commonDir, linked, branch, detached } = identity;
    return { kind: "repository", root, gitDir, commonDir, linked, branch, detached };
  } catch {
    return UNKNOWN_REPOSITORY;
  }
}
