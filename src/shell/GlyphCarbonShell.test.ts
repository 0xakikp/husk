import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./GlyphCarbonShell.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), m => ({ selectors: m[1].split(",").map(s => s.trim()), body: m[2] }));
const SCOPE = ':root[data-theme="dark"][data-dark-theme="carbon"] ';

it("applies the CORE shell only in dark Carbon so other themes keep their rendering", () => {
  expect(rules.length).toBeGreaterThan(10);
  for (const rule of rules) for (const selector of rule.selectors) expect(selector.startsWith(SCOPE), selector).toBe(true);
});

it("never restyles the terminal grid, its typography or its padding", () => {
  for (const rule of rules) for (const selector of rule.selectors) {
    expect(selector).not.toMatch(/xterm|terminal-host|\.term(?:-|\b)/);
  }
  expect(css).not.toMatch(/--font-mono|line-height|letter-spacing/);
});

it("uses the Glyph motion and size tokens instead of new timings", () => {
  expect(css).toContain("var(--glyph-header)");
  expect(css).toContain("var(--glyph-footer)");
  expect(css).not.toMatch(/\b\d+ms\b|\b0?\.\d+s\b|animation/);
  // Accent cap only; no glows or glass layers.
  expect(css).not.toMatch(/backdrop-filter|filter:|text-shadow|blur\(/);
  for (const match of css.matchAll(/box-shadow:\s*([^;]+);/g)) expect(match[1]).toMatch(/^inset 0 2px 0 var\(--chrome-accent\)$/);
});
