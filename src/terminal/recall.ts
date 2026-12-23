import { readTimelineCommand } from "../timeline/commandMetadata";
import type { TimelineEvent } from "../timeline/store";
import type { HistoryMatch } from "./historySearch";

/**
 * Glyph Recall (Phase 10A): Ctrl+R history with outcome, workspace and
 * frequency awareness. The extra knowledge comes from the workspace Timeline
 * that already records each command's outcome locally (sensitive, redacted
 * or truncated commands are never returned by readTimelineCommand). Nothing
 * new is stored and nothing leaves the machine.
 */
export type RecallStat = { runs: number; failures: number; lastFailed: boolean; lastAt: number };
export type RecallFilter = "all" | "workspace" | "succeeded" | "failed";
export type RecallSort = "newest" | "relevance" | "frequent";

/** Events may arrive in any order; the newest event decides lastFailed. */
export function buildRecallStats(events: readonly TimelineEvent[]): Map<string, RecallStat> {
  const stats = new Map<string, RecallStat>();
  for (const event of events) {
    const parsed = readTimelineCommand(event);
    if (!parsed?.exact) continue;
    const failed = event.event_type === "command_failed";
    const stat = stats.get(parsed.command) ?? { runs: 0, failures: 0, lastFailed: false, lastAt: -Infinity };
    stat.runs += 1;
    if (failed) stat.failures += 1;
    if (event.ts >= stat.lastAt) { stat.lastAt = event.ts; stat.lastFailed = failed; }
    stats.set(parsed.command, stat);
  }
  return stats;
}

export function applyRecall(matches: readonly HistoryMatch[], stats: ReadonlyMap<string, RecallStat>, filter: RecallFilter, sort: RecallSort): HistoryMatch[] {
  const kept = matches.filter((match) => {
    if (filter === "all") return true;
    const stat = stats.get(match.command);
    if (!stat) return false;
    return filter === "workspace" || (filter === "failed" ? stat.lastFailed : !stat.lastFailed);
  });
  if (sort !== "frequent") return kept;
  return kept
    .map((match, order) => ({ match, order, runs: stats.get(match.command)?.runs ?? 0 }))
    .sort((a, b) => b.runs - a.runs || a.order - b.order)
    .map((item) => item.match);
}

export function recallLabel(stat: RecallStat | undefined): string | null {
  if (!stat) return null;
  const runs = `${stat.runs} run${stat.runs === 1 ? "" : "s"} here`;
  return stat.lastFailed ? `${runs} · last failed` : runs;
}
