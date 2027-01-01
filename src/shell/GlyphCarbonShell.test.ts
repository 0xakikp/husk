import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./GlyphCarbonShell.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const keyframes = css.match(/@keyframes [\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g) ?? [];
const plain = keyframes.reduce((text, block) => text.replace(block, ""), css);
const rules = Array.from(plain.matchAll(/([^{}]+)\{([^{}]*)\}/g), m => ({ selectors: m[1].split(",").map(s => s.trim()), body: m[2] }));
const SCOPE = ":root[data-glyph] ";

it("applies the CORE shell under data-glyph, which every appearance sets", () => {
  expect(rules.length).toBeGreaterThan(10);
  for (const rule of rules) for (const selector of rule.selectors) expect(selector.startsWith(SCOPE), selector).toBe(true);
  // Colours come from the appearance tokens, never from Carbon literals.
  expect(plain).not.toMatch(/data-dark-theme|carbon-selection|#[0-9a-fA-F]{3,8}\b/);
});

it("never restyles the terminal grid, its typography or its padding", () => {
  for (const rule of rules) for (const selector of rule.selectors) {
    expect(selector).not.toMatch(/xterm|terminal-host|\.term(?:-|\b)/);
  }
  expect(css).not.toMatch(/--font-mono|line-height/);
  // Tracking belongs to CORE chrome labels only (identity, section labels).
  for (const rule of rules) if (/letter-spacing/.test(rule.body)) {
    for (const selector of rule.selectors) expect(selector).toMatch(/\.workspace-identity|\.panel-header-title/);
  }
});

it("uses the Glyph motion and size tokens instead of new timings", () => {
  expect(css).toContain("var(--glyph-header)");
  expect(css).toContain("var(--glyph-footer)");
  expect(css).not.toMatch(/\b\d+ms\b|\b0?\.\d+s\b/);
  // Motion only on Glyph tokens, which collapse to 0s for reduced motion.
  const animations = [...plain.matchAll(/animation:\s*([^;]+);/g)].map(m => m[1]);
  expect(animations.length).toBeGreaterThan(0);
  for (const value of animations) expect(value).toMatch(/^glyph-[\w-]+ var\(--glyph-(?:change|panel|arrival)\) var\(--glyph-ease\)$/);
  for (const value of animations) expect(keyframes.some(block => block.startsWith(`@keyframes ${value.split(" ")[0]} `))).toBe(true);
  // Accent lines only (tab underline, focused pane key); no glows or glass.
  expect(css).not.toMatch(/backdrop-filter|filter:|text-shadow|blur\(/);
  for (const match of css.matchAll(/box-shadow:\s*([^;]+);/g)) {
    expect(match[1]).toMatch(/^inset (?:0 -2px 0|2px 0 0) var\(--chrome-accent\)$/);
  }
});

it("gives the Focus Mode tab bar on macOS the title bar's traffic-light inset", () => {
  const inset = (selector: string) => rules.find(rule => rule.selectors.includes(selector))?.body.match(/padding-left:\s*(\d+)px/)?.[1];
  expect(Number(inset(`${SCOPE}.husk-app-header-mac`))).toBeGreaterThanOrEqual(78);
  expect(inset(`${SCOPE}.husk-tab-bar.husk-tab-bar-focus-mac`)).toBe(inset(`${SCOPE}.husk-app-header-mac`));
});

it("drops the Tab Navigator from the Focus Capsule in Focus Mode, just under the pill, and holds it hidden once it has risen", () => {
  const body = (selector: string) => rules.find(rule => rule.selectors.includes(`${SCOPE}${selector}`))?.body ?? "";
  const anchored = body(".launcher-palette.launcher-palette-anchored");
  expect(anchored).toMatch(/top:\s*calc\(2 \* var\(--glyph-capsule-inset\) \+ var\(--glyph-capsule-size\) \+ \d+px\);/);
  expect(anchored).toMatch(/transform-origin:\s*50% 0;/);
  expect(body('.launcher-palette.launcher-palette-anchored[data-state="open"]')).toMatch(/animation:\s*glyph-capsule-drop /);
  const closed = body('.launcher-palette.launcher-palette-anchored[data-state="closed"]');
  expect(closed).toMatch(/animation:\s*glyph-capsule-rise /);
  // Without a fill mode, the end state must already be hidden, or it flashes back before unmounting.
  expect(closed).toMatch(/opacity:\s*0;/);
});

it("lets a shown wallpaper through the workspace fills, in the dark themes only", () => {
  const through = rules.filter((rule) => rule.selectors.some((selector) => selector.includes(".precision-app[data-wallpaper]")));
  expect(through.flatMap((rule) => rule.selectors)).toEqual([
    ":root[data-glyph] .precision-app[data-wallpaper] .precision-workspace",
    ":root[data-glyph] .precision-app[data-wallpaper] .precision-content",
  ]);
  expect(through[0].body.trim()).toBe("background: transparent;");
  // The flag is set only while an image is shown in a dark theme, so Light keeps its opaque canvas.
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  expect(app).toMatch(/className="precision-app[^"]*"[^>]*data-wallpaper=\{bgDataUrl && appearance\.theme === "dark" \? "" : undefined\}/);
});
