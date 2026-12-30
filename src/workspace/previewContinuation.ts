/* Preview continuation (Phase 10D): reopen the previews that were open.
 *
 * Stores, on this device only: each preview's address (http, https or a
 * local file path), title, viewport and whether it was a quick preview, plus
 * a short list of recently previewed addresses for the start page. Never page
 * content, console output, screenshots, cookies or form data. Addresses are
 * kept without `user:password@` and without query or fragment values whose
 * names look like secrets (address.ts). A detached window comes back as a
 * tab: windows are reopened only when someone asks. */

import { persistableAddress } from "../browser/address";
import { clampSize } from "../browser/viewport";

export const PREVIEW_CONTINUATION_KEY = "huskv2.previews.v1";
export const MAX_PREVIEWS = 12;
export const MAX_RECENT = 8;

export type ContinuedSource = { kind: "start" } | { kind: "web"; url: string } | { kind: "local"; path: string };
export type ContinuedViewport = { preset: "fill" | "desktop" | "tablet" | "mobile" | "custom"; width: number; height: number };
export type ContinuedPreview = {
  id: string;
  source: ContinuedSource;
  title: string;
  quick: boolean;
  side: boolean;
  viewport: ContinuedViewport;
};
export type RecentPreview = { source: Exclude<ContinuedSource, { kind: "start" }>; title: string; at: number };
export type ContinuedPreviews = { previews: ContinuedPreview[]; recent: RecentPreview[] };

const ID = /^[a-z0-9]{1,24}$/;
const PRESETS = new Set(["fill", "desktop", "tablet", "mobile", "custom"]);

function cleanTitle(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200) : "";
}

/** A local path worth keeping: absolute, no NUL, not hidden at any level. */
function cleanPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.includes("\u0000") || value.length > 4096) return null;
  if (value.split("/").some((part) => part.startsWith("."))) return null;
  return value;
}

export function cleanSource(value: unknown): ContinuedSource | null {
  if (!value || typeof value !== "object") return null;
  const source = value as { kind?: unknown; url?: unknown; path?: unknown };
  if (source.kind === "start") return { kind: "start" };
  if (source.kind === "web") {
    const url = persistableAddress(typeof source.url === "string" ? source.url : null);
    return url && /^https?:/.test(url) ? { kind: "web", url } : null;
  }
  if (source.kind === "local") {
    const path = cleanPath(source.path);
    return path ? { kind: "local", path } : null;
  }
  return null;
}

function cleanViewport(value: unknown): ContinuedViewport {
  const viewport = (value && typeof value === "object" ? value : {}) as { preset?: unknown; width?: unknown; height?: unknown };
  const preset = typeof viewport.preset === "string" && PRESETS.has(viewport.preset) ? viewport.preset as ContinuedViewport["preset"] : "fill";
  const number = (n: unknown) => (typeof n === "number" ? n : Number.NaN);
  return { preset, ...clampSize(number(viewport.width), number(viewport.height)) };
}

export function readPreviews(): ContinuedPreviews {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PREVIEW_CONTINUATION_KEY) ?? "null");
    if (!value || typeof value !== "object") return { previews: [], recent: [] };
    const stored = value as { previews?: unknown; recent?: unknown };
    const seen = new Set<string>();
    const previews: ContinuedPreview[] = [];
    for (const entry of Array.isArray(stored.previews) ? stored.previews : []) {
      if (!entry || typeof entry !== "object") continue;
      const candidate = entry as Record<string, unknown>;
      const id = typeof candidate.id === "string" && ID.test(candidate.id) && !seen.has(candidate.id) ? candidate.id : null;
      const source = cleanSource(candidate.source);
      if (!id || !source) continue;
      seen.add(id);
      previews.push({ id, source, title: cleanTitle(candidate.title), quick: candidate.quick === true, side: candidate.side === true, viewport: cleanViewport(candidate.viewport) });
      if (previews.length >= MAX_PREVIEWS) break;
    }
    // One preview at most is beside the workspace.
    let side = false;
    for (const preview of previews) {
      if (preview.side && side) preview.side = false;
      side ||= preview.side;
    }
    const recent: RecentPreview[] = [];
    for (const entry of Array.isArray(stored.recent) ? stored.recent : []) {
      if (!entry || typeof entry !== "object") continue;
      const candidate = entry as Record<string, unknown>;
      const source = cleanSource(candidate.source);
      if (!source || source.kind === "start") continue;
      recent.push({ source, title: cleanTitle(candidate.title), at: typeof candidate.at === "number" && Number.isFinite(candidate.at) ? candidate.at : 0 });
      if (recent.length >= MAX_RECENT) break;
    }
    return { previews, recent };
  } catch {
    return { previews: [], recent: [] };
  }
}

export function writePreviews(state: ContinuedPreviews): void {
  const previews = state.previews
    .map((preview) => ({ ...preview, source: cleanSource(preview.source), title: cleanTitle(preview.title) }))
    .filter((preview): preview is ContinuedPreview => !!preview.source && ID.test(preview.id))
    .slice(0, MAX_PREVIEWS);
  const recent = state.recent
    .map((entry) => ({ ...entry, source: cleanSource(entry.source), title: cleanTitle(entry.title) }))
    .filter((entry): entry is RecentPreview => !!entry.source && entry.source.kind !== "start")
    .slice(0, MAX_RECENT);
  try {
    localStorage.setItem(PREVIEW_CONTINUATION_KEY, JSON.stringify({ previews, recent }));
  } catch {
    /* Continuation is a convenience; a full or blocked store loses nothing else. */
  }
}
