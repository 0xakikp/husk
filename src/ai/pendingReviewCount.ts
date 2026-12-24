import { useSyncExternalStore } from "react";
import { getPendingMcpActions, subscribePendingMcpActions } from "./pendingActions";
import { getPendingEdits, subscribePendingEdits } from "./pendingEdits";
import { getPendingTerminalRuns, subscribePendingTerminalRuns } from "./pendingTerminalRuns";
import { pendingReviewCount } from "./reviewIndicatorItems";
import { useSessionReviewQueue } from "./reviewQueue";

/** Live reviews across conversations: Focus Mode's cue while the docked
 *  Ask Glyph, which lists them, is hidden. */
export function usePendingReviewCount(): number {
  const edits = useSessionReviewQueue(getPendingEdits, subscribePendingEdits);
  const integrations = useSessionReviewQueue(getPendingMcpActions, subscribePendingMcpActions);
  const runs = useSyncExternalStore(subscribePendingTerminalRuns, getPendingTerminalRuns);
  return pendingReviewCount(edits, integrations, runs);
}
