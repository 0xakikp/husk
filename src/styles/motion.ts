export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Read the live OS setting as well as the app policy, including before React mounts. */
export function motionEnabled(target = typeof document === "undefined" ? undefined : document): boolean {
  return !!target && target.documentElement.dataset.motion !== "off"
    && !target.defaultView?.matchMedia?.(REDUCED_MOTION_QUERY).matches;
}

/** Reconcile presentation only; an OS override must never change saved preferences. */
export function applyMotionPreference(enabled: boolean, target = document): void {
  const reduced = target.defaultView?.matchMedia?.(REDUCED_MOTION_QUERY).matches;
  target.documentElement.dataset.motion = enabled && !reduced ? "on" : "off";
}

type TransitionDocument = Document & { startViewTransition?: (update: () => void) => unknown };

/** Run a presentation change as a short cross-fade where the engine supports
 *  view transitions and motion is on (app setting and the OS), otherwise at
 *  once. The layout itself changes in one step either way, so nothing is
 *  fitted or resized twice. `update` must commit synchronously (flushSync). */
export function crossFade(update: () => void, target: TransitionDocument | undefined = typeof document === "undefined" ? undefined : document): void {
  if (!target || typeof target.startViewTransition !== "function" || !motionEnabled(target)) { update(); return; }
  target.startViewTransition(update);
}
