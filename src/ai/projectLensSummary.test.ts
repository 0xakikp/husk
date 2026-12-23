import { expect, it } from "vitest";
import type { ProjectLensSnapshot } from "./projectLens";
import { projectLensCompactLine, projectLensGitLine, projectLensSummary } from "./projectLensSummary";

const snap = (over: Partial<ProjectLensSnapshot> = {}): ProjectLensSnapshot => ({
  root: "/w/relay", name: "relay", generatedAt: 0, stack: ["TypeScript", "React", "Vite", "Tauri"],
  scripts: [{ name: "test", command: "vitest" }, { name: "build", command: "vite build" }], topLevel: [],
  git: { isRepository: true, branch: "main", changedFiles: 2 }, sources: [], context: "", ...over,
});

it("summarises only what the local snapshot contains", () => {
  expect(projectLensSummary(snap())).toBe("TypeScript, React and Vite and more · on main, 2 changed files · 2 scripts");
  expect(projectLensSummary(snap({ stack: [], scripts: [], git: { isRepository: false, branch: "", changedFiles: 0 } }))).toBe("Not a Git repository");
  expect(projectLensGitLine(snap({ git: { isRepository: true, branch: "", changedFiles: 1 } }))).toBe("Detached HEAD, 1 changed file");
  expect(projectLensGitLine(snap({ git: { isRepository: true, branch: "dev", changedFiles: 0 } }))).toBe("On dev, no changes");
});

it("keeps the compact line short", () => {
  expect(projectLensCompactLine(snap())).toBe("relay · main · 2 changed");
  expect(projectLensCompactLine(snap({ git: { isRepository: true, branch: "main", changedFiles: 0 } }))).toBe("relay · main");
  expect(projectLensCompactLine(snap({ git: { isRepository: false, branch: "", changedFiles: 0 } }))).toBe("relay");
});
