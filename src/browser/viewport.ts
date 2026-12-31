import type { Viewport, ViewportPreset } from "./previewStore";

/**
 * Viewport sizes for a preview. A size is the width and height the page lays
 * out at, in CSS pixels. When that is larger than the space the preview has,
 * the whole page is scaled down to fit (WebKit page zoom), so media queries
 * still see the chosen width. Nothing else about a device is imitated: the
 * user agent, touch input, pixel ratio and fonts stay those of this Mac's
 * WebKit. Glyph calls this a viewport size, never device emulation.
 */

export type SizedPreset = Exclude<ViewportPreset, "fill" | "custom">;

export const PRESETS: Record<SizedPreset, { label: string; width: number; height: number }> = {
  desktop: { label: "Desktop", width: 1440, height: 900 },
  tablet: { label: "Tablet", width: 768, height: 1024 },
  mobile: { label: "Mobile", width: 390, height: 844 },
};

export const PRESET_ORDER: readonly ViewportPreset[] = ["fill", "desktop", "tablet", "mobile", "custom"];

export const MIN_SIZE = 200;
export const MAX_WIDTH = 7680;
export const MAX_HEIGHT = 4320;
/** Below this scale a page is unreadable; the frame is cropped instead. */
export const MIN_SCALE = 0.25;

export const FILL: Viewport = { preset: "fill", width: 1280, height: 800 };

/** A size someone typed, made whole and kept within bounds. */
export function clampSize(width: number, height: number): { width: number; height: number } {
  const clamp = (value: number, max: number, fallback: number) =>
    Number.isFinite(value) ? Math.round(Math.min(max, Math.max(MIN_SIZE, value))) : fallback;
  return { width: clamp(width, MAX_WIDTH, FILL.width), height: clamp(height, MAX_HEIGHT, FILL.height) };
}

/** The size the page lays out at, or null when it fills the preview. */
export function viewportSize(viewport: Viewport): { width: number; height: number } | null {
  if (viewport.preset === "fill") return null;
  if (viewport.preset === "custom") return clampSize(viewport.width, viewport.height);
  return { width: PRESETS[viewport.preset].width, height: PRESETS[viewport.preset].height };
}

/** The viewport for a preset; Fill and Custom keep the last custom size. */
export function presetViewport(preset: ViewportPreset, custom: { width: number; height: number } = FILL): Viewport {
  const kept = clampSize(custom.width, custom.height);
  if (preset === "fill" || preset === "custom") return { preset, ...kept };
  return { preset, width: PRESETS[preset].width, height: PRESETS[preset].height };
}

/** Where the page goes inside the preview's area, in Glyph's CSS pixels, and
 *  the page zoom that makes the chosen size fit. */
export type Frame = { x: number; y: number; width: number; height: number; zoom: number; scaled: boolean };

/**
 * Fit `viewport` into an area of `available` CSS pixels of Glyph's interface,
 * which is itself zoomed by `uiZoom` (⌘+ and ⌘−). The page keeps its own
 * size: it is drawn at actual size whatever Glyph's zoom, and a chosen size
 * that does not fit is scaled down, never laid out narrower.
 */
export function fitViewport(available: { width: number; height: number }, viewport: Viewport, uiZoom = 1): Frame {
  const zoom = Number.isFinite(uiZoom) && uiZoom > 0 ? uiZoom : 1;
  const size = viewportSize(viewport);
  if (!size) return { x: 0, y: 0, width: available.width, height: available.height, zoom: 1, scaled: false };
  // The area in native points; a page at zoom 1 draws one CSS pixel per point.
  const points = { width: available.width * zoom, height: available.height * zoom };
  const fit = Math.min(1, points.width / size.width, points.height / size.height);
  // A whole number of points across, and a page zoom of exactly that over the
  // chosen width, so WebKit lays the page out at that width. A fractional
  // frame or a rounded zoom cost a CSS pixel (767 for Tablet's 768), enough
  // to cross a media query's breakpoint.
  const across = fit >= 1 ? size.width : Math.max(Math.ceil(MIN_SCALE * size.width), Math.floor(fit * size.width));
  const scale = across / size.width;
  const width = Math.min(available.width, across / zoom);
  const height = Math.min(available.height, (size.height * scale) / zoom);
  return {
    x: Math.max(0, (available.width - width) / 2),
    y: Math.max(0, (available.height - height) / 2),
    width,
    height,
    zoom: scale,
    scaled: fit < 1,
  };
}

export function viewportLabel(viewport: Viewport): string {
  const size = viewportSize(viewport);
  if (!size) return "Fill";
  const name = viewport.preset === "custom" ? "Custom" : PRESETS[viewport.preset as SizedPreset].label;
  return `${name} ${size.width} × ${size.height}`;
}
