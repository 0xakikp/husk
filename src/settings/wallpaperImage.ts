import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readFileBase64 } from "../fs";
import { IS_MAC } from "../lib/platform";
import { toast } from "../toast/store";
import type { Prefs } from "./preferences";
import { openSettingsTo } from "./settingsNavigation";
import { getBuiltInWallpaper, isWallpaperImage, wallpaperName } from "./wallpapers";

/**
 * Wallpaper loading, shared by the window's wallpaper layer, the Appearance
 * Studio and the quick Appearance menu.
 *
 * Built-in art loads from the app bundle. A local image is read once through
 * the native side (size-limited, off the UI thread) and cached for the last
 * two paths, so the Studio's preview card and a Cancel back to the saved
 * image reuse the same read. When an image cannot be shown, the failure is
 * reported once, in words, instead of leaving an empty background.
 */

/** Larger images are refused before they are read: a wallpaper this size
 *  would hold tens of megabytes in memory for a background. */
export const WALLPAPER_MAX_BYTES = 50 * 1024 * 1024;

export type WallpaperProblem = "unsupported" | "missing" | "permission" | "blocked" | "too-large" | "unreadable" | "undecodable";

export class WallpaperLoadError extends Error {
  constructor(readonly problem: WallpaperProblem, detail?: string) {
    super(detail ?? problem);
    this.name = "WallpaperLoadError";
  }
}

/** Map a native read failure to what the person can act on. */
export function classifyWallpaperError(error: unknown): WallpaperProblem {
  if (error instanceof WallpaperLoadError) return error.problem;
  const text = String(error instanceof Error ? error.message : error);
  if (/too large/i.test(text)) return "too-large";
  if (/os error 2\b|no such file|not found|cannot find/i.test(text)) return "missing";
  // EPERM is what macOS privacy protection returns for Desktop, Documents,
  // Downloads and removable volumes an app has not been allowed to read.
  if (/os error 1\b|operation not permitted/i.test(text)) return "blocked";
  if (/os error 13\b|permission denied|access is denied/i.test(text)) return "permission";
  return "unreadable";
}

export function describeWallpaperProblem(problem: WallpaperProblem, path: string): string {
  const name = `“${wallpaperName(path)}”`;
  switch (problem) {
    case "unsupported": return `${name} is not an image type Glyph can show. Choose a PNG, JPEG, WebP, GIF, BMP or AVIF image.`;
    case "missing": return `${name} is no longer at its saved location. Choose it again, or pick another wallpaper.`;
    case "permission": return `Glyph is not allowed to read ${name}. Check its permissions, or choose another image.`;
    case "blocked": return IS_MAC
      ? `macOS is not letting Glyph read ${name}. Allow Glyph under System Settings → Privacy & Security → Files and Folders, or choose an image from another folder.`
      : `Glyph is not allowed to read ${name}. Check its permissions, or choose another image.`;
    case "too-large": return `${name} is larger than ${WALLPAPER_MAX_BYTES / 1024 / 1024} MB. Choose a smaller image, or save a smaller copy.`;
    case "undecodable": return `${name} could not be decoded. The file may be damaged, or its format is not supported here.`;
    case "unreadable": return `Glyph could not read ${name}. Choose it again, or pick another wallpaper.`;
  }
}

const CACHE_LIMIT = 2;
const pending = new Map<string, Promise<string>>();
const ready = new Map<string, string>();

function remember(path: string, url: string): void {
  ready.delete(path);
  ready.set(path, url);
  while (ready.size > CACHE_LIMIT) {
    const oldest = ready.keys().next().value as string;
    ready.delete(oldest);
  }
}

/** A data or bundle URL for the wallpaper at `path`. Rejects with a
 *  WallpaperLoadError that says why it cannot be shown. */
export function loadWallpaperImage(path: string): Promise<string> {
  const builtIn = getBuiltInWallpaper(path);
  if (builtIn) return Promise.resolve(builtIn.src);
  const cached = ready.get(path);
  if (cached) {
    remember(path, cached);
    return Promise.resolve(cached);
  }
  if (!isWallpaperImage(path)) return Promise.reject(new WallpaperLoadError("unsupported"));
  const inFlight = pending.get(path);
  if (inFlight) return inFlight;
  const read = readFileBase64(path, WALLPAPER_MAX_BYTES)
    .then((url) => { remember(path, url); return url; })
    .catch((error: unknown) => { throw new WallpaperLoadError(classifyWallpaperError(error), String(error)); })
    .finally(() => { pending.delete(path); });
  pending.set(path, read);
  return read;
}

/** The already-loaded image for `path`, without reading anything. */
export function peekWallpaperImage(path: string): string | null {
  return getBuiltInWallpaper(path)?.thumb ?? ready.get(path) ?? null;
}

/** Forget a failed or replaced image so the next attempt reads it again. */
export function forgetWallpaperImage(path: string): void {
  ready.delete(path);
}

/** Drop every cached image and notice (tests, and a full appearance reset). */
export function clearWallpaperImages(): void {
  ready.clear();
  pending.clear();
  lastReported = "";
  setStatus(null);
}

/* ── What the wallpaper layer is showing ─────────────────────────────── */

export type WallpaperStatus =
  | { path: string; state: "loading" | "ready" }
  | { path: string; state: "failed"; problem: WallpaperProblem; message: string };

let status: WallpaperStatus | null = null;
const listeners = new Set<() => void>();

function sameStatus(a: WallpaperStatus | null, b: WallpaperStatus | null): boolean {
  if (!a || !b) return a === b;
  if (a.path !== b.path || a.state !== b.state) return false;
  return a.state !== "failed" || (b.state === "failed" && a.problem === b.problem);
}

function setStatus(next: WallpaperStatus | null): void {
  if (sameStatus(status, next)) return;
  status = next;
  for (const listener of listeners) listener();
}

export function getWallpaperStatus(): WallpaperStatus | null {
  return status;
}

function subscribeWallpaperStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useWallpaperStatus(): WallpaperStatus | null {
  return useSyncExternalStore(subscribeWallpaperStatus, getWallpaperStatus);
}

/** The failure message for `path` if the wallpaper layer could not show it. */
export function wallpaperFailure(current: WallpaperStatus | null, path: string): string | null {
  return current?.state === "failed" && current.path === path ? current.message : null;
}

let lastReported = "";

function reportFailure(path: string, problem: WallpaperProblem): void {
  const message = describeWallpaperProblem(problem, path);
  setStatus({ path, state: "failed", problem, message });
  // One notice per image and reason: a relaunch, a re-render or a preview
  // that returns to the same broken file does not repeat it.
  const key = `${path}\u0000${problem}`;
  if (key === lastReported) return;
  lastReported = key;
  toast({
    title: "Wallpaper could not be shown",
    message,
    variant: "error",
    duration: 9000,
    action: { label: "Appearance", onClick: () => openSettingsTo("appearance", "appearance.Wallpaper") },
  });
}

/**
 * The image for the window's wallpaper layer. Returns the source to draw and
 * the handlers for the <img> element; a decode failure there is reported the
 * same way as a failed read.
 */
export function useWallpaperLayer(background: Pick<Prefs["background"], "enabled" | "path">): {
  src: string | null;
  onError: () => void;
  onLoad: () => void;
} {
  const { enabled, path } = background;
  const [src, setSrc] = useState<string | null>(null);
  const shown = useRef("");
  useEffect(() => {
    shown.current = "";
    if (!enabled || !path) {
      setSrc(null);
      setStatus(null);
      return;
    }
    let cancelled = false;
    setStatus({ path, state: "loading" });
    loadWallpaperImage(path).then(
      (url) => { if (!cancelled) { shown.current = path; setSrc(url); } },
      (error: unknown) => { if (!cancelled) { setSrc(null); reportFailure(path, classifyWallpaperError(error)); } },
    );
    return () => { cancelled = true; };
  }, [enabled, path]);
  return {
    src,
    onLoad: () => {
      if (!shown.current) return;
      if (lastReported.startsWith(`${shown.current}\u0000`)) lastReported = "";
      setStatus({ path: shown.current, state: "ready" });
    },
    onError: () => {
      const failed = shown.current;
      if (!failed) return;
      shown.current = "";
      forgetWallpaperImage(failed);
      setSrc(null);
      reportFailure(failed, "undecodable");
    },
  };
}
