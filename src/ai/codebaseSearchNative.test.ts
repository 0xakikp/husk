import { describe, expect, it, vi } from "vitest";
import type { WorkspaceSearchOptions, WorkspaceSearchOutcome, WorkspaceSearchResult } from "../explorer/search";

const calls: WorkspaceSearchOptions[] = [];
const hit = (rel: string, line: number | null, text: string | null = null): WorkspaceSearchResult =>
  ({ path: `/repo/${rel}`, rel, name: rel.split("/").pop()!, line, column: line ? 1 : null, text });
const outcome = (results: WorkspaceSearchResult[], extra: Partial<WorkspaceSearchOutcome> = {}): WorkspaceSearchOutcome =>
  ({ results, truncated: false, timedOut: false, scannedFiles: 1200, skippedFiles: 3, errors: 0, reason: null, ...extra });

vi.mock("../explorer/search", () => ({
  searchWorkspace: vi.fn(async (options: WorkspaceSearchOptions) => {
    calls.push(options);
    if (options.query !== "router") return outcome([]);
    return options.mode === "files"
      ? outcome([hit("src/router.ts", null), hit(".env.router", null)])
      : outcome([
        hit("src/router.ts", 3, "export function createRouter() {"),
        hit("src/app.ts", 10, "const r = router();"),
        hit("node_modules/x/router.js", 1, "router"),
        hit("config/credentials.json", 2, "\"router\": 1"),
      ], { truncated: true });
  }),
}));

import { searchCodebaseNative } from "./codebaseSearch";

describe("AI search on the native engine", () => {
  it("merges content and file-name hits, scores definitions and excludes ignored or sensitive paths", async () => {
    const { results, coverage } = await searchCodebaseNative("/repo", "the router", 10);
    expect(results.map((r) => r.path)).toEqual(["src/router.ts", "src/app.ts"]);
    expect(results[0]).toMatchObject({ score: 25 + 3 + 20, matches: [{ line: 3, text: "export function createRouter() {" }] });
    expect(coverage).toEqual({ partial: true, reasons: ["Some terms matched more lines than were collected"], indexedFiles: 1200, skippedFiles: 3 });
    expect(calls.every((c) => c.root === "/repo" && !c.includeIgnored && !c.includeHidden)).toBe(true);
  });

  it("does not search for stop words alone", async () => {
    calls.length = 0;
    expect((await searchCodebaseNative("/repo", "the and of")).results).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});
