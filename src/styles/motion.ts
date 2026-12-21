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
