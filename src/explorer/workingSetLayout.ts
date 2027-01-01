/* The split between the Files tree and the Working Set: two surfaces that
 * share the explorer's height below its header, each scrolling on its own.
 * Pure rules, so allocation, minimums, persistence and expansion are testable
 * without layout (WorkingSet.tsx measures and applies them).
 *
 * - Natural: the Working Set is as tall as its rows, up to 40% of the space.
 * - Remembered: a person's drag or key press stores the Working Set's share
 *   of the space, so the proportion holds as the window or sidebar changes.
 * - Expanded (temporary, never stored): the Working Set takes all the space
 *   the tree can give, and Restore returns to the natural or remembered size.
 * In every case the tree keeps TREE_MIN and the set SET_MIN when there is
 * room for both; when there is not, the space is shared in proportion and
 * the set's heading stays visible. */

/** The Working Set's heading and about two rows. */
export const SET_MIN = 88;
/** About three tree rows. */
export const TREE_MIN = 96;
/** The most a natural Working Set takes before it scrolls. */
export const SET_SHARE = 0.4;
/** One arrow key press. */
export const KEY_STEP = 24;

export type SplitLimits = { min: number; max: number; natural: number };
/** What the existing height key holds: a share of the space, or a height in
 *  pixels from earlier versions, which is still honoured. */
export type StoredSplit = { share: number } | { px: number } | null;

const clamp = (value: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, value)));

/** Limits for the Working Set in `available` pixels shared with the tree;
 *  `head` is the set's heading, which it never hides. */
export function splitLimits(available: number, head = 0): SplitLimits {
  const space = Math.max(0, Math.round(available));
  if (space >= SET_MIN + TREE_MIN) {
    const max = space - TREE_MIN;
    return { min: SET_MIN, max, natural: clamp(space * SET_SHARE, SET_MIN, max) };
  }
  const fixed = Math.min(space, Math.max(Math.round(head), Math.round(space * SET_SHARE)));
  return { min: fixed, max: fixed, natural: fixed };
}

export function readSplit(raw: string | null): StoredSplit {
  const value = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (value < 1) return { share: value };
  return value >= SET_MIN ? { px: Math.round(value) } : null;
}

/** The stored form of a share: three decimals, enough for any window. */
export function formatShare(share: number): string {
  return String(Math.round(Math.min(0.999, Math.max(0.001, share)) * 1000) / 1000);
}

export function shareOf(height: number, available: number): number {
  return available > 0 ? height / available : SET_SHARE;
}

/** The Working Set's height, or null for its natural height (capped at
 *  `limits.natural`). */
export function splitHeight(stored: StoredSplit, expanded: boolean, limits: SplitLimits, available: number): number | null {
  if (expanded) return limits.max;
  if (!stored) return null;
  const wanted = "share" in stored ? stored.share * available : stored.px;
  return clamp(wanted, limits.min, limits.max);
}

/** The next height for a key on the boundary: ArrowUp and End grow the set,
 *  ArrowDown and Home shrink it. Null when the key is not the boundary's or
 *  would move it the other way (a natural set shorter than the minimum does
 *  not grow on ArrowDown or Home). */
export function keyedHeight(key: string, now: number, limits: SplitLimits): number | null {
  const next = key === "Home" ? limits.min : key === "End" ? limits.max
    : key === "ArrowUp" ? clamp(now + KEY_STEP, limits.min, limits.max)
    : key === "ArrowDown" ? clamp(now - KEY_STEP, limits.min, limits.max)
    : null;
  if (next === null) return null;
  const grows = key === "ArrowUp" || key === "End";
  return grows ? (next > now ? next : null) : (next < now ? next : null);
}
