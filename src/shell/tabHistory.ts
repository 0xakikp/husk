/* Recent-tab order for the Tab Navigator: when each tab was last the active
   one, in this run of Glyph. In memory only; tab keys come from tabRefKey. */

/** Far more tabs than a window shows; older visits are forgotten first. */
export const MAX_TAB_VISITS = 256;

// Insertion order is visit order: a revisited key moves to the end.
const visits = new Map<string, number>();
let sequence = 0;

export function noteTabVisit(key: string): void {
  // Re-noting the current tab changes nothing, so re-renders do not reorder.
  if (visits.get(key) === sequence && sequence > 0) return;
  visits.delete(key);
  visits.set(key, ++sequence);
  if (visits.size > MAX_TAB_VISITS) visits.delete(visits.keys().next().value!);
}

/** Larger is more recent; 0 for a tab never active in this run. */
export function tabVisitRank(key: string): number {
  return visits.get(key) ?? 0;
}

export function resetTabVisits(): void {
  visits.clear();
  sequence = 0;
}
