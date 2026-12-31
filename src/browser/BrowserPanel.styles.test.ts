import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const css = readFileSync(new URL("./BrowserPanel.css", import.meta.url), "utf8");

it("uses Precision typography and shared theme/status surfaces without fixed dark paint or glows", () => {
  expect(css).toMatch(/\.browser-panel\s*\{[^}]*font-family: var\(--font-sans\)/);
  expect(css).toContain("background: var(--background)");
  expect(css).toContain("background: var(--popover)");
  expect(css).toContain("var(--status-warning)");
  expect(css).toContain("var(--status-error)");
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba\(|filter:\s*blur/i);
  const shadows = [...css.matchAll(/box-shadow:\s*([^;]+);/g)].map((match) => match[1]);
  expect(shadows.every((value) => value === "none" || value === "var(--elev-2)")).toBe(true);
});

it("puts the toolbar, the address field and the floating cards on the geometry scale", () => {
  const rule = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]+)\\}`))?.[1] ?? "";
  expect(rule(".browser-icon-button")).toContain("height: var(--glyph-control-md)");
  expect(rule(".browser-icon-button svg")).toContain("width: var(--glyph-icon-sm)");
  expect(rule(".browser-icon-button:focus-visible")).toContain("var(--glyph-focus-width) solid var(--glyph-focus-color)");
  expect(rule(".browser-location")).toContain("height: var(--glyph-control-md)");
  expect(rule(".browser-location")).toContain("background: var(--glyph-field");
  expect(rule(".browser-location")).toContain("border: var(--glyph-border-width) solid var(--glyph-edge");
  expect(rule(".browser-location:focus-within")).toContain("var(--glyph-field-ring");
  const card = rule(".browser-window-note, .browser-error");
  expect(card).toContain("border-radius: var(--glyph-radius-lg)");
  expect(card).toContain("border: var(--glyph-border-width) solid var(--glyph-edge");
  // The error is a short rule beside its label, never a red border.
  expect(css).not.toMatch(/\.browser-error\s*\{[^}]*border-color/);
  expect(rule(".browser-error > span::before")).toContain("var(--status-error)");
  expect(rule(".browser-error button, .browser-window-note button")).toContain("height: var(--glyph-control-sm)");
});

it("adapts chrome to the panel width while leaving the native page viewport unpadded and flexible", () => {
  expect(css).toContain("container: browser-panel / inline-size");
  expect(css).toContain("@container browser-panel (max-width: 420px)");
  expect(css).toMatch(/\.browser-chrome\s*\{[^}]*flex-wrap: wrap/);
  expect(css).toMatch(/\.browser-location\s*\{[^}]*flex-basis: 100%;[^}]*min-width: 0/);
  expect(css).toMatch(/\.browser-alert p\s*\{[^}]*white-space: normal;[^}]*overflow-wrap: anywhere/);
  const viewport = css.match(/\.browser-viewport\s*\{([^}]+)\}/)![1];
  expect(viewport).toContain("min-height: 0"); expect(viewport).toContain("flex: 1 1 auto");
  expect(viewport).not.toMatch(/padding|border|transform|filter/);
});

it("keeps keyboard focus visible and disables loading motion when reduced motion is requested", () => {
  expect(css).toMatch(/\.browser-icon-button:focus-visible\s*\{[^}]*outline:/);
  const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"), css.indexOf("@container browser-panel"));
  expect(reduced).toContain("transition: none"); expect(reduced).toContain("animation: none");
  expect(reduced).toContain(".browser-placeholder span");
});
