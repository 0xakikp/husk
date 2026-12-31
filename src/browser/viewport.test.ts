import { expect, it } from "vitest";
import type { Viewport } from "./previewStore";
import { MIN_SCALE, PRESETS, clampSize, fitViewport, presetViewport, singleAtMost, viewportLabel, viewportSize, type Frame } from "./viewport";

it("sizes presets and keeps custom sizes in bounds", () => {
  expect(viewportSize(presetViewport("mobile"))).toEqual({ width: 390, height: 844 });
  expect(viewportSize(presetViewport("fill"))).toBeNull();
  expect(clampSize(10, 99999)).toEqual({ width: 200, height: 4320 });
  expect(clampSize(Number.NaN, 700.4)).toEqual({ width: 1280, height: 700 });
  expect(viewportLabel(presetViewport("tablet"))).toBe("Tablet 768 × 1024");
  expect(viewportLabel(presetViewport("custom", { width: 1000, height: 640 }))).toBe("Custom 1000 × 640");
});

it("fills the preview at actual size", () => {
  expect(fitViewport({ width: 900, height: 600 }, presetViewport("fill"), 1.5)).toEqual({ x: 0, y: 0, width: 900, height: 600, zoom: 1, scaled: false, cropped: false });
});

it("centres a size that fits, at actual size", () => {
  const frame = fitViewport({ width: 1000, height: 900 }, presetViewport("mobile"));
  expect(frame).toMatchObject({ width: 390, height: 844, zoom: 1, scaled: false });
  expect(frame.x).toBe(305);
});

it("scales a size that does not fit, so the page still lays out at the chosen width", () => {
  const frame = fitViewport({ width: 720, height: 900 }, presetViewport("desktop"));
  expect(frame.zoom).toBe(0.5);
  expect(frame.width).toBe(720);
  expect(frame.height).toBe(450);
  expect(frame.scaled).toBe(true);
  // At Glyph zoom 2 the same area holds twice the points: actual size fits.
  expect(fitViewport({ width: 720, height: 900 }, presetViewport("desktop"), 2)).toMatchObject({ zoom: 1, width: 720, height: 450 });
  // A size that fits takes half the CSS pixels at Glyph zoom 2: the same 390 points.
  expect(fitViewport({ width: 1000, height: 900 }, presetViewport("mobile"), 2)).toMatchObject({ zoom: 1, width: 195, height: 422, x: 402.5 });
});

it("scales to a whole number of points across, at exactly the zoom that keeps the chosen width", () => {
  // 600 × 700 holds 68.4% of Tablet: 525 points across, not 525.0 and a bit.
  const frame = fitViewport({ width: 600, height: 700 }, presetViewport("tablet"));
  expect(frame.width).toBe(525);
  expect(frame.zoom).toBe(525 / 768);
  expect(frame.width / frame.zoom).toBe(768);
  // At Glyph zoom 1.5, 400 CSS pixels are 600 points.
  const zoomed = fitViewport({ width: 400, height: 900 }, presetViewport("tablet"), 1.5);
  expect(zoomed.zoom).toBe(600 / 768);
  expect(zoomed.width * 1.5).toBe(600);
  // Every preset at awkward sizes above the minimum scale (below it the
  // frame is cropped): the page is laid out at its exact width.
  for (const preset of ["desktop", "tablet", "mobile"] as const) {
    for (const area of [{ width: 517.3, height: 611.9 }, { width: 1049, height: 740 }, { width: 371, height: 2000 }]) {
      const fitted = fitViewport(area, presetViewport(preset));
      const across = fitted.width;
      expect(Number.isInteger(across), `${preset} ${area.width}`).toBe(true);
      expect(Math.round(across / fitted.zoom), `${preset} ${area.width}`).toBe(viewportSize(presetViewport(preset))!.width);
    }
  }
});

it("lays a scaled page out at exactly the chosen width and height, as WebKit measures it", () => {
  // The native view is sized in whole points (wry rounds its bounds), WebKit
  // keeps page zoom in single precision, and innerWidth and innerHeight are
  // the frame over the zoom, truncated.
  const laidOut = (frame: Frame, uiZoom: number) => {
    const zoom = Math.fround(frame.zoom);
    return { width: Math.trunc(Math.round(frame.width * uiZoom) / zoom), height: Math.trunc(Math.round(frame.height * uiZoom) / zoom) };
  };
  // Mobile at 86% in the native check: 337 points across and 729.3 down,
  // which WebKit laid out 843 CSS pixels tall. 730 points lay out 844.
  const mobile = fitViewport({ width: 1100, height: 730 }, presetViewport("mobile"));
  expect(mobile).toMatchObject({ width: 337, height: 730, scaled: true, cropped: false });
  expect(laidOut(mobile, 1)).toEqual({ width: 390, height: 844 });
  const sizes = [PRESETS.desktop, PRESETS.tablet, PRESETS.mobile, { width: 1000, height: 640 }, { width: 333, height: 1777 }, { width: 4001, height: 203 }];
  let checked = 0;
  for (const uiZoom of [1, 0.9, 1.1, 1.25, 1.5, 2]) {
    for (const { width, height } of sizes) {
      const viewport: Viewport = { preset: "custom", width, height };
      for (let across = 240; across <= 1600; across += 37.3) {
        for (const down of [311.7, 523, 731.4, 900.2, 1210.5]) {
          const fit = Math.min((across * uiZoom) / width, (down * uiZoom) / height);
          // Near the minimum scale the search has little room; below it the frame is cropped.
          if (fit >= 1 || fit < MIN_SCALE / 0.95) continue;
          const frame = fitViewport({ width: across, height: down }, viewport, uiZoom);
          const where = `${width} × ${height} in ${across.toFixed(1)} × ${down} at ${uiZoom}`;
          expect(frame.width, where).toBeLessThanOrEqual(across + 1e-9);
          expect(frame.height, where).toBeLessThanOrEqual(down + 1e-9);
          expect(frame.zoom, where).toBe(Math.fround(frame.zoom));
          expect(frame.zoom, where).toBeLessThanOrEqual(fit);
          expect(frame.zoom, where).toBeGreaterThan(fit * 0.94);
          expect(laidOut(frame, uiZoom), where).toEqual({ width, height });
          checked += 1;
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(500);
});

it("keeps the zoom in single precision without rounding it up", () => {
  expect(Math.fround(0.1)).toBeGreaterThan(0.1);
  expect(singleAtMost(0.1)).toBeLessThan(0.1);
  expect(Math.fround(singleAtMost(0.1))).toBe(singleAtMost(0.1));
  expect(singleAtMost(0.5)).toBe(0.5);
  expect(singleAtMost(337 / 390)).toBe(Math.fround(337 / 390));
});

it("never scales below a readable minimum", () => {
  const tiny = fitViewport({ width: 100, height: 100 }, presetViewport("desktop"));
  expect(tiny).toMatchObject({ zoom: 0.25, width: 100, height: 100, cropped: true });
  expect(fitViewport({ width: 360, height: 225 }, presetViewport("desktop"))).toMatchObject({ zoom: 0.25, width: 360, height: 225, cropped: false });
  // Too wide even at 25%, where no whole number of points lays out 777: the
  // height rounds down, so the page is never taller than chosen (native: 780).
  const wide = fitViewport({ width: 1049, height: 701 }, { preset: "custom", width: 7680, height: 777 });
  expect(wide).toMatchObject({ zoom: 0.25, width: 1049, height: 194, cropped: true });
  expect(Math.trunc(wide.height / Math.fround(wide.zoom))).toBe(776);
});
