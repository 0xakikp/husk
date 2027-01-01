import { useSyncExternalStore } from "react";
import { getPrefs, subscribePrefs, type Prefs } from "./preferences";

/** Interface keys the Appearance Studio may preview on the real window before
 * they are applied. Terminal typography, cursor and palette are previewed on
 * the Studio's own terminal only, so live sessions are never refitted while
 * someone drags a slider. Nothing here is written to storage or config. */
export const WINDOW_PREVIEW_KEYS = [
  "theme", "darkTheme", "accentColor", "animationsEnabled",
  "interfaceFont", "interfaceDensity", "interfaceIcons", "background", "editorWallpaperOpacity",
] as const satisfies readonly (keyof Prefs)[];
export type WindowPreview = Partial<Pick<Prefs, typeof WINDOW_PREVIEW_KEYS[number]>>;

let preview: WindowPreview | null = null;
let effective: Prefs = getPrefs();
let base: Prefs = getPrefs();
const listeners = new Set<() => void>();

function recompute(): void {
  base = getPrefs();
  effective = preview ? { ...base, ...preview } : base;
  for (const listener of listeners) listener();
}
subscribePrefs(recompute);

/** Replace the window preview; null restores the saved appearance. */
export function setWindowPreview(next: WindowPreview | null): void {
  const filtered: WindowPreview = {};
  for (const key of WINDOW_PREVIEW_KEYS) if (next && key in next) (filtered as Record<string, unknown>)[key] = next[key];
  preview = next && Object.keys(filtered).length ? filtered : null;
  recompute();
}

export function hasWindowPreview(): boolean { return preview !== null; }

/** Saved preferences with any window preview on top. */
export function getEffectivePrefs(): Prefs {
  const saved = getPrefs();
  if (saved !== base) {
    // Pure refresh: render-time reads must not notify subscribers.
    base = saved;
    effective = preview ? { ...saved, ...preview } : saved;
  }
  return effective;
}

export function subscribeEffectivePrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useEffectivePrefs(): Prefs {
  return useSyncExternalStore(subscribeEffectivePrefs, getEffectivePrefs);
}
