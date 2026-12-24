import { expect, it } from "vitest";
import type { ProjectLensSnapshot } from "./projectLens";
import { conversationStarters } from "./conversationStarters";

const snapshot = (changedFiles: number, scripts: { name: string; command: string }[] = []): ProjectLensSnapshot => ({
  root: "/w/relay", name: "relay", generatedAt: 0, stack: [], scripts, topLevel: [],
  git: { isRepository: true, branch: "main", changedFiles }, sources: [], context: "",
});

it("offers only starters backed by observed local evidence", () => {
  expect(conversationStarters({ cwdName: "relay", lastExit: 0, snapshot: snapshot(0), aiEnabled: true })).toEqual([]);
  const ids = conversationStarters({ cwdName: "relay", lastExit: 2, snapshot: snapshot(3, [{ name: "build", command: "tsc" }, { name: "test", command: "vitest run" }]), aiEnabled: true });
  expect(ids.map((s) => [s.id, s.attach])).toEqual([["explain-failure", "terminal"], ["review-changes", "project"], ["run-tests", "project"]]);
  expect(ids[0].detail).toContain("Exited with 2 in relay");
  expect(ids[1].label).toBe("Review my 3 changes"); expect(ids[1].detail).toBe("On main · attaches the project summary");
  const detached = { ...snapshot(1), git: { isRepository: true, branch: "1a2b3c4d", detached: true, changedFiles: 1 } };
  const review = conversationStarters({ cwdName: "relay", lastExit: 0, snapshot: detached, aiEnabled: true })[0];
  expect([review.label, review.detail]).toEqual(["Review my 1 change", "Detached at 1a2b3c4d · attaches the project summary"]);
  expect(ids[2].label).toBe("Work through the test script");
});

it("falls back to the terminal only without a project, and offers nothing when AI is off", () => {
  expect(conversationStarters({ cwdName: "tmp", lastExit: null, snapshot: null, aiEnabled: true }).map((s) => s.id)).toEqual(["ask-terminal"]);
  expect(conversationStarters({ cwdName: null, lastExit: null, snapshot: null, aiEnabled: true })).toEqual([]);
  expect(conversationStarters({ cwdName: "relay", lastExit: 1, snapshot: snapshot(4), aiEnabled: false })).toEqual([]);
});
