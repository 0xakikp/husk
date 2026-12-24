import { expect, it } from "vitest";
import { changesLabel, headLabel, sharedHistoryPath, shortHash, syncLabel, upstreamDetail, upstreamLabel } from "./repositoryWording";

it("names the branch, a detached HEAD by its 8-character hash, and a branch without commits", () => {
  expect(headLabel({ branch: "main", detached: false })).toBe("main");
  expect(headLabel({ branch: "1a2b3c4d5e6f", detached: true })).toBe("Detached at 1a2b3c4d");
  expect(headLabel({ branch: "1a2b3c4d", detached: true, unborn: false })).toBe("Detached at 1a2b3c4d");
  expect(headLabel({ branch: "main", detached: false, unborn: true })).toBe("main · no commits yet");
  expect(shortHash("0123456789abcdef")).toBe("01234567");
});

it("counts changes as changed files, in one word", () => {
  expect(changesLabel(0)).toBe("No changes");
  expect(changesLabel(1)).toBe("1 change");
  expect(changesLabel(12)).toBe("12 changes");
});

it("describes the upstream from the last fetch only, and says when there is none", () => {
  const tracked = { upstream: "origin/main", upstreamGone: false, ahead: 1, behind: 0 };
  expect(upstreamLabel(tracked)).toBe("origin/main · ↑1 ↓0");
  expect(upstreamDetail(tracked)).toBe("origin/main · ↑1 ↓0 as of the last fetch");
  expect(upstreamLabel({ ...tracked, upstreamGone: true })).toBe("origin/main · unavailable");
  expect(upstreamDetail({ ...tracked, upstreamGone: true })).toBe("origin/main · unavailable");
  const none = { upstream: null, upstreamGone: false, ahead: 0, behind: 0 };
  expect(upstreamLabel(none)).toBe("No upstream"); expect(upstreamDetail(none)).toBe("No upstream");
  expect(upstreamLabel({ ...none, hasRemote: false })).toBe("Local only · no remote");
  expect(upstreamLabel({ ...none, hasRemote: true })).toBe("No upstream");
});

it("puts the counts beside a named upstream, and names a missing one", () => {
  expect(syncLabel({ upstream: "origin/main", upstreamGone: false, ahead: 2, behind: 3 })).toBe("↑2 ↓3");
  expect(syncLabel({ upstream: "origin/main", upstreamGone: true, ahead: 0, behind: 0 })).toBe("Upstream unavailable");
  expect(syncLabel({ upstream: null, upstreamGone: false, ahead: 0, behind: 0 })).toBe("No upstream");
});

it("names the folder a linked worktree shares its history with", () => {
  expect(sharedHistoryPath("/work/app/.git")).toBe("/work/app");
  expect(sharedHistoryPath("C:\\work\\app\\.git")).toBe("C:\\work\\app");
  expect(sharedHistoryPath("/srv/app.git")).toBe("/srv/app.git");
});
