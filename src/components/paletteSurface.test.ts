import { expect, it } from "vitest";
import { PALETTE_SURFACE, PALETTE_BACKDROP, PALETTE_CAPSULE, PALETTE_INPUT, PALETTE_ESC, PALETTE_ROW, PALETTE_CHIP, PALETTE_FOOTER } from "./paletteSurface";

it("shares opaque theme-token surfaces rather than wallpaper, fixed dark paint or neon glows", () => {
  expect(PALETTE_SURFACE).toContain("bg-background");
  expect(PALETTE_SURFACE).toContain("border-border");
  expect(PALETTE_SURFACE).toContain("shadow-[var(--elev-2)]");
  for (const classes of [PALETTE_SURFACE, PALETTE_BACKDROP, PALETTE_CAPSULE, PALETTE_INPUT, PALETTE_ESC, PALETTE_ROW, PALETTE_CHIP, PALETTE_FOOTER]) {
    expect(classes).not.toMatch(/bg-black|bg-white|bg-\[|rgba\(|#[0-9a-f]{3,8}|glow|backdrop-blur|drop-shadow/i);
  }
});

it("keeps utility search, rows and footer usable within a narrow panel", () => {
  expect(PALETTE_SURFACE).toContain("w-full");
  expect(PALETTE_SURFACE).toContain("max-w-[520px]");
  expect(PALETTE_BACKDROP).toContain("px-4");
  expect(PALETTE_INPUT).toContain("min-w-0");
  expect(PALETTE_ROW).toContain("min-w-0");
  expect(PALETTE_ROW).toContain("text-[13px]");
  expect(PALETTE_FOOTER).toContain("flex-wrap");
  expect(PALETTE_CAPSULE).toContain("focus-within:border-ring");
  expect(PALETTE_ROW).toContain("focus-visible:outline-ring");
});
