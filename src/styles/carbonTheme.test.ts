import { describe, expect, it } from "vitest";
import { carbonCss as carbon, carbonTokens as tokens, resolveCarbon } from "./carbonTokens.fixture";

function luminance(hex: string): number {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(resolveCarbon(a)), luminance(resolveCarbon(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe("Glyph Carbon theme", () => {
  it("is opt-in: every rule requires dark mode and Carbon, so other themes are untouched", () => {
    const selectors = Array.from(carbon.matchAll(/([^{}]+)\{[^{}]*\}/g), m => m[1].trim());
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) expect(selector.startsWith(':root[data-theme="dark"][data-dark-theme="carbon"]')).toBe(true);
  });

  it("uses the Phase 05 Carbon values for canvas, chrome, raised surfaces and text", () => {
    expect(resolveCarbon("--bg")).toBe("#101213");
    expect(resolveCarbon("--chrome-surface")).toBe("#1c1f20");
    expect(resolveCarbon("--bg-elev")).toBe("#282c2d");
    expect(resolveCarbon("--text")).toBe("#e6e8e6");
    expect(resolveCarbon("--text-muted")).toBe("#a5aeae");
    expect(tokens["--chrome-accent"]).toBe("color-mix(in srgb, var(--accent) 10%, var(--glyph-accent))");
    expect(resolveCarbon("--glyph-accent")).toBe("#b4dbbe");
    expect(tokens["--font-sans"].startsWith('"Geist Variable"')).toBe(true);
  });

  it("reproduces the documented Phase 05 contrast on raised surfaces", () => {
    expect(contrast("--text", "--bg-elev")).toBeCloseTo(11.46, 1);
    expect(contrast("--text-muted", "--bg-elev")).toBeCloseTo(6.23, 1);
    expect(contrast("--glyph-accent", "--bg-elev")).toBeCloseTo(9.28, 1);
  });

  it("keeps every text token at WCAG AA or better on all main surfaces", () => {
    for (const fg of ["--text", "--text-strong", "--text-muted", "--text-faint"]) {
      for (const bg of ["--bg", "--card", "--popover", "--input", "--hover", "--chrome-surface"]) {
        expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("never overrides the personal accent, terminal font or decorative effects", () => {
    expect(tokens).not.toHaveProperty("--accent");
    expect(tokens).not.toHaveProperty("--font-mono");
    expect(carbon).not.toMatch(/box-shadow|text-shadow|filter|animation|backdrop/);
  });
});
