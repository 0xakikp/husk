import { expect, it } from "vitest";
import { clampSize, fitViewport, presetViewport, viewportLabel, viewportSize } from "./viewport";

it("sizes presets and keeps custom sizes in bounds", () => {
  expect(viewportSize(presetViewport("mobile"))).toEqual({ width: 390, height: 844 });
  expect(viewportSize(presetViewport("fill"))).toBeNull();
  expect(clampSize(10, 99999)).toEqual({ width: 200, height: 4320 });
  expect(clampSize(Number.NaN, 700.4)).toEqual({ width: 1280, height: 700 });
  expect(viewportLabel(presetViewport("tablet"))).toBe("Tablet 768 × 1024");
  expect(viewportLabel(presetViewport("custom", { width: 1000, height: 640 }))).toBe("Custom 1000 × 640");
});

it("fills the preview at actual size", () => {
  expect(fitViewport({ width: 900, height: 600 }, presetViewport("fill"), 1.5)).toEqual({ x: 0, y: 0, width: 900, height: 600, zoom: 1, scaled: false });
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

it("never scales below a readable minimum", () => {
  expect(fitViewport({ width: 100, height: 100 }, presetViewport("desktop")).zoom).toBe(0.25);
});
