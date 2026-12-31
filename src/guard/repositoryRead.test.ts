import { beforeEach, expect, it, vi } from "vitest";

const git = vi.hoisted(() => ({ repositoryIdentity: vi.fn() }));
vi.mock("../git/client", () => git);

import { readRepositoryState } from "./repositoryRead";

/* The repository read behind provenance: Git's answer, mapped; outside a
 * repository "none"; any failure "unknown", never a guess. Git is mocked. */

beforeEach(() => git.repositoryIdentity.mockReset());

it("maps Git's identity, and outside a repository says none", async () => {
  git.repositoryIdentity.mockResolvedValueOnce({ root: "/srv/app", gitDir: "/srv/app/.git", commonDir: "/srv/app/.git", linked: false, branch: "main", detached: false, unborn: true });
  expect(await readRepositoryState("/srv/app/src")).toEqual({ kind: "repository", root: "/srv/app", gitDir: "/srv/app/.git", commonDir: "/srv/app/.git", linked: false, branch: "main", detached: false });
  expect(git.repositoryIdentity).toHaveBeenCalledWith("/srv/app/src");
  git.repositoryIdentity.mockResolvedValueOnce(null);
  expect(await readRepositoryState("/srv/plain")).toEqual({ kind: "none" });
});

it("a failed read is unknown", async () => {
  git.repositoryIdentity.mockRejectedValueOnce(new Error("Git timed out or was interrupted."));
  expect(await readRepositoryState("/srv/app")).toEqual({ kind: "unknown" });
});
