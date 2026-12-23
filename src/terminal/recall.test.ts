import { describe, expect, it } from "vitest";
import { EXACT_TIMELINE_COMMAND_FORMAT } from "../timeline/commandMetadata";
import type { TimelineEvent } from "../timeline/store";
import type { HistoryMatch } from "./historySearch";
import { applyRecall, buildRecallStats, recallLabel } from "./recall";

let id = 0;
const event = (command: string, failed: boolean, ts: number, extra: Record<string, unknown> = {}, sensitivity = 0): TimelineEvent => ({
  id: id++, ts, workspace_id: "/repo", event_type: failed ? "command_failed" : "command", summary: "",
  metadata_json: JSON.stringify({ command, commandFormat: EXACT_TIMELINE_COMMAND_FORMAT, ...extra }), sensitivity,
});
const match = (command: string, recencyIndex: number): HistoryMatch => ({ command, recencyIndex, kind: "recent", matchIndices: [] });

describe("Glyph Recall", () => {
  const stats = buildRecallStats([
    event("pnpm test", true, 30), event("pnpm test", false, 10), event("pnpm test", true, 20),
    event("git status", false, 5),
    event("deploy --token x", false, 40, {}, 1),
    event("cat notes", false, 50, { redacted: true }),
  ]);

  it("counts runs and failures per exact command, newest outcome last, skipping sensitive records", () => {
    expect(stats.get("pnpm test")).toEqual({ runs: 3, failures: 2, lastFailed: true, lastAt: 30 });
    expect(stats.get("git status")).toMatchObject({ runs: 1, lastFailed: false });
    expect(stats.has("deploy --token x")).toBe(false);
    expect(stats.has("cat notes")).toBe(false);
  });

  it("filters by workspace and last outcome, and orders by frequency without losing recency ties", () => {
    const matches = [match("ls", 0), match("git status", 1), match("pnpm test", 2)];
    expect(applyRecall(matches, stats, "all", "newest").map((m) => m.command)).toEqual(["ls", "git status", "pnpm test"]);
    expect(applyRecall(matches, stats, "workspace", "newest").map((m) => m.command)).toEqual(["git status", "pnpm test"]);
    expect(applyRecall(matches, stats, "failed", "newest").map((m) => m.command)).toEqual(["pnpm test"]);
    expect(applyRecall(matches, stats, "succeeded", "newest").map((m) => m.command)).toEqual(["git status"]);
    expect(applyRecall(matches, stats, "all", "frequent").map((m) => m.command)).toEqual(["pnpm test", "git status", "ls"]);
  });

  it("labels rows quietly", () => {
    expect(recallLabel(stats.get("pnpm test"))).toBe("3 runs here · last failed");
    expect(recallLabel(stats.get("git status"))).toBe("1 run here");
    expect(recallLabel(undefined)).toBeNull();
  });
});
