const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** How Recall searches, in words: the search field's description and the
 *  empty state. */
export const HISTORY_SEARCH_HINT = "Search words in any order · up to 10,000 recent local commands";

const dayStart = (date: Date, daysBack = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysBack).getTime();

/** When a command ran, in local time: "just now", "2 min ago", "3 h ago",
 *  "yesterday", then the date, with its year when it is not this one. A time
 *  ahead of this clock is shown as its date rather than guessed at. */
export function historyAge(at: Date, now: number): string {
  const time = at.getTime();
  const elapsed = now - time;
  const today = new Date(now);
  if (Math.abs(elapsed) < MINUTE) return "just now";
  if (elapsed > 0) {
    if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)} min ago`;
    if (time >= dayStart(today)) return `${Math.floor(elapsed / HOUR)} h ago`;
    if (time >= dayStart(today, 1)) return "yesterday";
  }
  return at.toLocaleDateString(undefined, {
    day: "numeric", month: "short", ...(at.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}
