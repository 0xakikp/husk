// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
vi.mock("./draftStore", () => ({ stageWorkflowDraft: vi.fn() }));
import { stageWorkflowDraft } from "./draftStore";
import {
  LEGACY_SAVED_FIXES_KEY, legacyFixWorkflowDraft, legacySavedFixCommands, parseLegacySavedFixes, readLegacySavedFixes,
} from "./legacySavedFixes";

const fix = {
  id: "fix-1", title: "Fix: npm test", summary: "Installed the missing fixture dependency.",
  cwd: "/fixtures/relay", remoteHost: null, failedCommand: "npm test", kind: "dependency",
  errorKey: "24:1a2b3c:4d5e6f", errorExcerpt: "Error: Cannot find module 'fixture-lib'",
  commands: ["npm install fixture-lib", "npm test"], failureAt: 1, resolvedAt: 2, savedAt: 3,
};
const raw = (fixes: unknown[]) => JSON.stringify({ version: 1, fixes });

beforeEach(() => { localStorage.clear(); vi.mocked(stageWorkflowDraft).mockClear(); });

it("reads fixes saved by the removed feature without rewriting or deleting them", () => {
  localStorage.setItem(LEGACY_SAVED_FIXES_KEY, raw([fix]));
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  const removeItem = vi.spyOn(Storage.prototype, "removeItem");
  expect(readLegacySavedFixes()).toEqual([{
    id: "fix-1", title: "Fix: npm test", summary: "Installed the missing fixture dependency.", cwd: "/fixtures/relay",
    remoteHost: null, failedCommand: "npm test", commands: ["npm install fixture-lib", "npm test"], savedAt: 3,
  }]);
  legacySavedFixCommands()[0].run();
  expect(setItem).not.toHaveBeenCalled(); expect(removeItem).not.toHaveBeenCalled();
  expect(localStorage.getItem(LEGACY_SAVED_FIXES_KEY)).toBe(raw([fix]));
  setItem.mockRestore(); removeItem.mockRestore();
});

it("rejects corrupt, oversized, duplicate and secret-bearing records", () => {
  expect(parseLegacySavedFixes(null)).toEqual([]);
  expect(parseLegacySavedFixes("{")).toEqual([]);
  expect(parseLegacySavedFixes(JSON.stringify({ version: 2, fixes: [fix] }))).toEqual([]);
  expect(parseLegacySavedFixes(raw([fix, fix]))).toHaveLength(1);
  expect(parseLegacySavedFixes(raw([{ ...fix, commands: ["echo hi"] }]))).toEqual([]);
  expect(parseLegacySavedFixes(raw([{ ...fix, id: "fix-2", summary: "token ghp_" + "a".repeat(36) }]))).toEqual([]);
});

it("offers each fix in the Command Center as a workflow draft for review only", () => {
  localStorage.setItem(LEGACY_SAVED_FIXES_KEY, raw([fix]));
  const [entry] = legacySavedFixCommands();
  expect(entry).toMatchObject({ label: "Fix: npm test", group: "Saved fixes (legacy)", primaryLabel: "Review as workflow", hint: "2 steps" });
  entry.run();
  expect(stageWorkflowDraft).toHaveBeenCalledExactlyOnceWith(legacyFixWorkflowDraft(readLegacySavedFixes()[0]));
  expect(legacyFixWorkflowDraft(readLegacySavedFixes()[0])).toEqual({
    name: "Fix: npm test",
    description: "Installed the missing fixture dependency. Moved from a saved fix (/fixtures/relay).",
    steps: ["npm install fixture-lib", "npm test"], stopOnError: true, source: "manual",
  });
});

it("adds nothing to the Command Center when no legacy fixes exist", () => {
  expect(legacySavedFixCommands()).toEqual([]);
});
