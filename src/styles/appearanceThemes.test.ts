import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./appearanceThemes.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = Object.fromEntries(Array.from(css.matchAll(/(--[\w-]+):\s*([^;]+);/g), match => [match[1], match[2].trim()]));
function resolve(token: string): string {
  const value = tokens[token];
  return value.startsWith("var(") ? resolve(value.slice(4, -1)) : value;
}
function luminance(hex: string): number {
  const rgb = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

describe("Pitch Black surface tokens", () => {
  it("is opt-in and requires dark mode, without selector overrides that leak into light or graphite", () => {
    const selectors = Array.from(css.matchAll(/([^{}]+)\{[^{}]*\}/g), match => match[1].trim());
    expect(selectors.length).toBeGreaterThan(1);
    for (const selector of selectors) expect(selector.startsWith(':root[data-theme="dark"][data-dark-theme="pitch-black"]')).toBe(true);
    expect(css.trim().startsWith(':root[data-theme="dark"][data-dark-theme="pitch-black"] {')).toBe(true);
    expect(tokens).not.toHaveProperty("--accent");
    expect(tokens).not.toHaveProperty("--font-mono");
    expect(tokens).not.toHaveProperty("--chrome-accent");
  });

  it("softens ordinary text and separators without adding glows or changing personal accent colours", () => {
    expect(luminance(resolve("--text"))).toBeLessThan(luminance("#e6eaf0"));
    expect(luminance(resolve("--text-strong"))).toBeLessThan(luminance("#f2f5f8"));
    expect(luminance(resolve("--border"))).toBeLessThan(luminance("#262b31"));
    expect(tokens["--pitch-selection"]).toBe("color-mix(in srgb, var(--chrome-accent) 8%, var(--bg))");
    expect(css).toMatch(/\.husk-tab-chip\[data-active-tab="true"\] \{\s*--tab-selected-surface: color-mix\(in srgb, var\(--text\) 13%, var\(--bg\)\);/);
    expect(css).not.toMatch(/box-shadow|text-shadow|filter|animation|--accent\s*:/);
    expect(css).not.toContain(".files-entry-name");
  });

  it("makes the canvas and sidebar truly black while lifting cards, menus and controls", () => {
    for (const token of ["--bg", "--bg-2", "--background", "--sidebar", "--chrome-surface"]) expect(resolve(token)).toBe("#000000");
    for (const token of ["--card", "--popover", "--input", "--hover"]) expect(luminance(resolve(token))).toBeGreaterThan(0);
    expect(resolve("--popover")).toBe(resolve("--bg-elev"));
    expect(resolve("--sidebar-border")).toBe(resolve("--border"));
    expect(resolve("--muted-foreground")).toBe(resolve("--text-muted"));
  });

  it("keeps even secondary text above WCAG AA contrast on all main surfaces", () => {
    for (const foreground of ["--text", "--text-strong", "--text-muted", "--text-faint"]) {
      for (const background of ["--bg", "--card", "--popover", "--input", "--hover"]) {
        const contrast = (luminance(resolve(foreground)) + 0.05) / (luminance(resolve(background)) + 0.05);
        expect(contrast, `${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
