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

it("never scales below a readable minimum", () => {
  expect(fitViewport({ width: 100, height: 100 }, presetViewport("desktop")).zoom).toBe(0.25);
});
