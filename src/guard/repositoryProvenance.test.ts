import { describe, expect, it } from "vitest";
import { repositoryChange, repositoryKey, repositoryLabel, restoreRepositoryState, type RepositoryState } from "./repositoryProvenance";

/* Task provenance (Phase 10C): what makes two repository states the same,
 * how they read, and how a saved one comes back. Fixture paths only. */

const repo = (over: Partial<Extract<RepositoryState, { kind: "repository" }>> = {}): RepositoryState =>
  ({ kind: "repository", root: "/srv/app", gitDir: "/srv/app/.git", commonDir: "/srv/app/.git", linked: false, branch: "main", detached: false, ...over });

describe("repository provenance", () => {
  it("is the same only for the same repository, worktree and HEAD", () => {
    expect(repositoryKey(repo())).toBe(repositoryKey(repo()));
    for (const other of [repo({ branch: "feature" }), repo({ detached: true }), repo({ gitDir: "/srv/app/.git/worktrees/fix" }), repo({ commonDir: "/srv/x/.git" }), repo({ root: "/srv/moved" }), { kind: "none" } as const, { kind: "unknown" } as const]) {
      expect(repositoryKey(other)).not.toBe(repositoryKey(repo()));
    }
    // A branch name that spells a detached commit is still a branch.
    expect(repositoryKey(repo({ branch: "1a2b3c4d" }))).not.toBe(repositoryKey(repo({ branch: "1a2b3c4d", detached: true })));
  });

  it("reads in the one wording for repository state", () => {
    expect(repositoryLabel(repo())).toBe("/srv/app · main");
    expect(repositoryLabel(repo({ root: "/srv/fix", branch: "1a2b3c4d5e6f", detached: true, linked: true }))).toBe("/srv/fix · Detached at 1a2b3c4d · Linked worktree");
    expect(repositoryLabel({ kind: "none" })).toBe("Not in a Git repository");
    expect(repositoryLabel({ kind: "unknown" })).toBe("Repository not read");
  });

  it("finds no change for the same state, or where Git was never read", () => {
    expect(repositoryChange(repo(), repo())).toBeNull();
    expect(repositoryChange({ kind: "none" }, { kind: "none" })).toBeNull();
    expect(repositoryChange({ kind: "unknown" }, { kind: "unknown" })).toBeNull();
    expect(repositoryChange({ kind: "none" }, { kind: "unknown" })?.label).toBe("Repository not read");
  });

  it("restores a saved state, and anything damaged as unknown", () => {
    for (const state of [repo(), repo({ linked: true, detached: true, branch: "1a2b3c4d" }), { kind: "none" } as const]) {
      expect(restoreRepositoryState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    }
    expect(restoreRepositoryState({ ...repo(), extra: "dropped" })).toEqual(repo());
    for (const raw of [undefined, null, "repository", 7, {}, { kind: "repository" }, { ...repo(), branch: "" }, { ...repo(), root: 1 }, { ...repo(), linked: "no" }, { ...repo(), branch: "b".repeat(1_025) }, { kind: "maybe" }]) {
      expect(restoreRepositoryState(raw)).toEqual({ kind: "unknown" });
    }
  });
});
