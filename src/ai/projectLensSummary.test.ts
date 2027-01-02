import { expect, it } from "vitest";
import type { ProjectLensSnapshot } from "./projectLens";
import { projectLensCompactLine, projectLensGitLine, projectLensSummary } from "./projectLensSummary";

const snap = (over: Partial<ProjectLensSnapshot> = {}): ProjectLensSnapshot => ({
  root: "/w/relay", name: "relay", generatedAt: 0, stack: ["TypeScript", "React", "Vite", "Tauri"],
  scripts: [{ name: "test", command: "vitest" }, { name: "build", command: "vite build" }], topLevel: [],
  git: { isRepository: true, branch: "main", changedFiles: 2 }, sources: [], context: "", ...over,
});

it("summarises only what the local snapshot contains", () => {
  expect(projectLensSummary(snap())).toBe("TypeScript, React and Vite and more · on main, 2 changes · 2 scripts");
  expect(projectLensSummary(snap({ stack: [], scripts: [], git: { isRepository: false, branch: "", changedFiles: 0 } }))).toBe("Not a Git repository");
  // Git's own state, in the wording of the other Git views; never a hash passed off as a branch.
  expect(projectLensGitLine(snap({ git: { isRepository: true, branch: "1a2b3c4d", detached: true, changedFiles: 1 } }))).toBe("Detached at 1a2b3c4d, 1 change");
  expect(projectLensSummary(snap({ git: { isRepository: true, branch: "1a2b3c4d", detached: true, changedFiles: 0 } }))).toBe("TypeScript, React and Vite and more · detached at 1a2b3c4d, no changes · 2 scripts");
  expect(projectLensGitLine(snap({ git: { isRepository: true, branch: "main", unborn: true, changedFiles: 3 } }))).toBe("On main · no commits yet, 3 changes");
  expect(projectLensGitLine(snap({ git: { isRepository: true, branch: "", changedFiles: 1 } }))).toBe("Unknown branch, 1 change");
  expect(projectLensSummary(snap({ stack: [], scripts: [], git: { isRepository: true, branch: "", changedFiles: 0 } }))).toBe("Unknown branch, no changes");
  expect(projectLensGitLine(snap({ git: { isRepository: true, branch: "dev", changedFiles: 0 } }))).toBe("On dev, no changes");
});

it("keeps the compact line short", () => {
  expect(projectLensCompactLine(snap())).toBe("relay · main · 2 changes");
  expect(projectLensCompactLine(snap({ git: { isRepository: true, branch: "main", changedFiles: 0 } }))).toBe("relay · main");
  expect(projectLensCompactLine(snap({ git: { isRepository: false, branch: "", changedFiles: 0 } }))).toBe("relay");
  expect(projectLensCompactLine(snap({ git: { isRepository: true, branch: "1a2b3c4d", detached: true, changedFiles: 1 } }))).toBe("relay · Detached at 1a2b3c4d · 1 change");
});

it("does not call a folder unversioned when Git was never read", () => {
  const remote = snap({ stack: ["Go"], scripts: [], git: { isRepository: false, inspected: false, branch: "", changedFiles: 0 } });
  expect(projectLensGitLine(remote)).toBe("Git not read over SSH");
  expect(projectLensSummary(remote)).toBe("Go · Git not read over SSH");
  expect(projectLensCompactLine(remote)).toBe("relay");
});
