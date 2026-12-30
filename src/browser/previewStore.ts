import { useSyncExternalStore } from "react";
import { addressTitle, persistableAddress } from "./address";
import { FILL } from "./viewport";
import {
  MAX_PREVIEWS,
  MAX_RECENT,
  readPreviews,
  writePreviews,
  type ContinuedPreview,
  type RecentPreview,
} from "../workspace/previewContinuation";

/**
 * The open previews: one workspace tab each. A preview is a quick preview
 * (italic tab) until someone keeps it; the next quick preview replaces it, so
 * quick looks never pile up tabs, the way the old preview dialog showed one
 * thing at a time. Typing an address, keeping the tab, putting it beside the
 * workspace or in its own window keeps it.
 */

export type PreviewSource =
  | { kind: "start" }
  | { kind: "web"; url: string }
  | { kind: "local"; path: string };

export type ViewportPreset = "fill" | "desktop" | "tablet" | "mobile" | "custom";
export type Viewport = { preset: ViewportPreset; width: number; height: number };
export type Presentation = "tab" | "side" | "window";

export type Preview = {
  id: string;
  source: PreviewSource;
  /** Bumped when someone asks for a new address in this preview. */
  sourceVersion: number;
  /** The page's title, or a short name for its address. */
  title: string;
  quick: boolean;
  presentation: Presentation;
  viewport: Viewport;
};

type State = { previews: Preview[]; recent: RecentPreview[] };

function sourceTitle(source: PreviewSource): string {
  if (source.kind === "web") return addressTitle(source.url);
  if (source.kind === "local") return source.path.split("/").filter(Boolean).pop() ?? "Local file";
  return "New preview";
}

let state: State = { previews: [], recent: [] };
let loaded = false;
const subscribers = new Set<() => void>();

function persist(): void {
  writePreviews({
    previews: state.previews.map((preview): ContinuedPreview => ({
      id: preview.id,
      source: preview.source,
      title: preview.title,
      quick: preview.quick,
      side: preview.presentation === "side",
      viewport: preview.viewport,
    })),
    recent: state.recent,
  });
}

function set(next: State, save = true): void {
  state = next;
  if (save) persist();
  for (const listener of subscribers) listener();
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  const stored = readPreviews();
  state = {
    previews: stored.previews.map((preview) => ({
      id: preview.id,
      source: preview.source,
      sourceVersion: 0,
      title: preview.title || sourceTitle(preview.source),
      quick: preview.quick,
      presentation: preview.side ? "side" : "tab",
      viewport: preview.viewport,
    })),
    recent: stored.recent,
  };
}

/** A preview id: lowercase letters and digits, as native labels require. */
export function newPreviewId(random: () => number = Math.random): string {
  let id = "";
  while (id.length < 10) id += Math.floor(random() * 36).toString(36);
  return id.slice(0, 10);
}

export function getPreviews(): readonly Preview[] {
  ensureLoaded();
  return state.previews;
}

export function getRecentPreviews(): readonly RecentPreview[] {
  ensureLoaded();
  return state.recent;
}

export function subscribePreviews(listener: () => void): () => void {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

export function usePreviews(): readonly Preview[] {
  return useSyncExternalStore(subscribePreviews, getPreviews);
}

export function useRecentPreviews(): readonly RecentPreview[] {
  return useSyncExternalStore(subscribePreviews, getRecentPreviews);
}

function update(id: string, change: (preview: Preview) => Preview, save = true): void {
  ensureLoaded();
  let changed = false;
  const previews = state.previews.map((preview) => {
    if (preview.id !== id) return preview;
    const next = change(preview);
    changed ||= next !== preview;
    return next;
  });
  if (changed) set({ ...state, previews }, save);
}

export type OpenPreviewOptions = {
  /** Replace the current quick preview instead of adding a tab. */
  quick?: boolean;
  /** Open in this preview (it is kept, since someone chose its address). */
  into?: string;
};

/**
 * Open `source` and return the preview that shows it. A quick preview reuses
 * the current quick tab; anything else opens a new kept tab. Past the limit,
 * the oldest quick preview makes room, and failing that nothing is opened.
 */
export function openPreview(source: PreviewSource, options: OpenPreviewOptions = {}): string | null {
  ensureLoaded();
  const target = options.into
    ? state.previews.find((preview) => preview.id === options.into)
    : options.quick
      ? state.previews.find((preview) => preview.quick && preview.presentation === "tab")
      : undefined;
  if (target) {
    update(target.id, (preview) => ({
      ...preview,
      source,
      sourceVersion: preview.sourceVersion + 1,
      title: sourceTitle(source),
      quick: options.into ? false : preview.quick,
    }));
    return target.id;
  }
  let previews = state.previews;
  if (previews.length >= MAX_PREVIEWS) {
    const spare = previews.find((preview) => preview.quick);
    if (!spare) return null;
    previews = previews.filter((preview) => preview !== spare);
  }
  const preview: Preview = {
    id: newPreviewId(),
    source,
    sourceVersion: 0,
    title: sourceTitle(source),
    quick: !!options.quick,
    presentation: "tab",
    viewport: FILL,
  };
  set({ ...state, previews: [...previews, preview] });
  return preview.id;
}

export function closePreview(id: string): void {
  ensureLoaded();
  if (!state.previews.some((preview) => preview.id === id)) return;
  set({ ...state, previews: state.previews.filter((preview) => preview.id !== id) });
}

export function keepPreview(id: string): void {
  update(id, (preview) => (preview.quick ? { ...preview, quick: false } : preview));
}

/** Beside the workspace, in its own window, or back in its tab. One preview
 *  at most is beside the workspace; the previous one returns to its tab. */
export function setPresentation(id: string, presentation: Presentation): void {
  ensureLoaded();
  const previews = state.previews.map((preview) => {
    if (preview.id === id) {
      return preview.presentation === presentation && !preview.quick
        ? preview
        : { ...preview, presentation, quick: presentation === "tab" ? preview.quick : false };
    }
    if (presentation === "side" && preview.presentation === "side") return { ...preview, presentation: "tab" as const };
    return preview;
  });
  set({ ...state, previews });
}

/** A chosen viewport size. Choosing one keeps a quick preview. */
export function setViewport(id: string, viewport: Viewport): void {
  update(id, (preview) => (
    preview.viewport.preset === viewport.preset && preview.viewport.width === viewport.width && preview.viewport.height === viewport.height
      ? preview
      : { ...preview, viewport, quick: false }
  ));
}

const attention = new Set<(id: string) => void>();

/** Ask the preview `id` to take the keyboard (its address field): its tab
 *  was chosen while it shows beside the workspace. */
export function requestPreviewAttention(id: string): void {
  for (const listener of attention) listener(id);
}

export function onPreviewAttention(listener: (id: string) => void): () => void {
  attention.add(listener);
  return () => attention.delete(listener);
}

/** Whether a preview beside the workspace is showing now (wide enough, not
 *  in Focus Mode). Set by the workspace that shows it. */
let sideShowing = false;
export function setSidePreviewShowing(showing: boolean): void {
  sideShowing = showing;
}
export function isSidePreviewShowing(): boolean {
  return sideShowing;
}

/** What the page reports: where it is now and its title. Keeps the tab's
 *  name current and lets a restored preview reopen where it was. */
export function notePreviewPage(id: string, page: { url?: string; title?: string }): void {
  ensureLoaded();
  const current = state.previews.find((preview) => preview.id === id);
  if (!current) return;
  let source = current.source;
  if (page.url && current.source.kind === "web" && /^https?:/.test(page.url)) {
    const kept = persistableAddress(page.url);
    if (kept && kept !== current.source.url) source = { kind: "web", url: kept };
  } else if (page.url && current.source.kind === "local" && page.url.startsWith("file:")) {
    try {
      const path = decodeURIComponent(new URL(page.url).pathname);
      if (path && path !== current.source.path) source = { kind: "local", path };
    } catch {
      /* Not a file URL the preview could reopen. */
    }
  }
  const title = page.title?.trim() || (source !== current.source ? sourceTitle(source) : current.title);
  if (source === current.source && title === current.title) return;
  update(id, (preview) => ({ ...preview, source, title }));
  if (page.url) noteRecent(source, title);
}

function noteRecent(source: PreviewSource, title: string): void {
  if (source.kind === "start") return;
  const key = source.kind === "web" ? source.url : source.path;
  const recent = [
    { source, title, at: Date.now() },
    ...state.recent.filter((entry) => (entry.source.kind === "web" ? entry.source.url : entry.source.path) !== key),
  ].slice(0, MAX_RECENT);
  set({ ...state, recent });
}

export function forgetRecentPreviews(): void {
  ensureLoaded();
  set({ ...state, recent: [] });
}

/** Tests only: start from a clean, unloaded store. */
export function resetPreviewStoreForTests(): void {
  state = { previews: [], recent: [] };
  loaded = false;
  sideShowing = false;
  for (const listener of subscribers) listener();
}
