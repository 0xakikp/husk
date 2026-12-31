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
 *  the page zoom that makes the chosen size fit. A cropped frame did not fit
 *  even at the minimum scale: the page lays out smaller than chosen. */
export type Frame = { x: number; y: number; width: number; height: number; zoom: number; scaled: boolean; cropped: boolean };

/**
 * Fit `viewport` into an area of `available` CSS pixels of Glyph's interface,
 * which is itself zoomed by `uiZoom` (⌘+ and ⌘−). The page keeps its own
 * size: it is drawn at actual size whatever Glyph's zoom, and a chosen size
 * that does not fit is scaled down, never laid out narrower.
 */
export function fitViewport(available: { width: number; height: number }, viewport: Viewport, uiZoom = 1): Frame {
  const zoom = Number.isFinite(uiZoom) && uiZoom > 0 ? uiZoom : 1;
  const size = viewportSize(viewport);
  if (!size) return { x: 0, y: 0, width: available.width, height: available.height, zoom: 1, scaled: false, cropped: false };
  // The area in native points; a page at zoom 1 draws one CSS pixel per point.
  const points = { width: available.width * zoom, height: available.height * zoom };
  const fit = Math.min(1, points.width / size.width, points.height / size.height);
  const whole = fit >= 1 ? { across: size.width, down: size.height, scale: 1 } : wholeFit(size, points, fit);
  const width = Math.min(available.width, whole.across / zoom);
  const height = Math.min(available.height, whole.down / zoom);
  return {
    x: Math.max(0, (available.width - width) / 2),
    y: Math.max(0, (available.height - height) / 2),
    width,
    height,
    zoom: whole.scale,
    scaled: fit < 1,
    cropped: whole.across > points.width + 1e-6 || whole.down > points.height + 1e-6,
  };
}

/**
 * The frame, in whole native points, and the page zoom at which WebKit lays a
 * scaled page out at exactly `size`. The native view is sized in whole points
 * (wry rounds its bounds), WebKit keeps page zoom in single precision, and a
 * page's innerWidth and innerHeight are the frame over the zoom, truncated.
 * So the frame is a whole number of points across, the zoom is the
 * single-precision value at most that over the chosen width, and the frame is
 * the fewest whole points that reach the chosen height. When those points
 * would lay out a CSS pixel more, or not fit, one point less across is tried,
 * down to 5% smaller. A fractional frame or a rounded zoom cost a CSS pixel
 * (767 for Tablet's 768, 843 for Mobile's 844), enough to cross a media
 * query's breakpoint. Near the minimum scale there is little room to try:
 * when nothing is found the height rounds down, a few CSS pixels short but
 * never taller than chosen. Below the minimum the frame is cropped.
 */
function wholeFit(
  size: { width: number; height: number },
  points: { width: number; height: number },
  fit: number,
): { across: number; down: number; scale: number } {
  const least = Math.ceil(MIN_SCALE * size.width);
  const most = Math.max(least, Math.floor(fit * size.width));
  const at = (across: number) => {
    const scale = singleAtMost(across / size.width);
    return { across, down: Math.ceil(size.height * scale), scale };
  };
  for (let across = most; across >= Math.max(least, Math.floor(most * 0.95)); across -= 1) {
    const whole = at(across);
    if (whole.down <= points.height + 1e-6 && whole.down / whole.scale < size.height + 0.99) return whole;
  }
  const whole = at(most);
  return { ...whole, down: Math.floor(size.height * whole.scale) };
}

const single = new Float32Array(1);
const singleBits = new Uint32Array(single.buffer);

/** The largest single-precision number not above `value`, which is positive.
 *  A zoom rounded up by a hair lays a page out a hair narrower than chosen,
 *  a whole CSS pixel once WebKit truncates. */
export function singleAtMost(value: number): number {
  single[0] = value;
  if (single[0] > value) singleBits[0] -= 1;
  return single[0];
}

export function viewportLabel(viewport: Viewport): string {
  const size = viewportSize(viewport);
  if (!size) return "Fill";
  const name = viewport.preset === "custom" ? "Custom" : PRESETS[viewport.preset as SizedPreset].label;
  return `${name} ${size.width} × ${size.height}`;
}
