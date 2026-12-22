import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./config/config-theme.css", import.meta.url), "utf8");
const cleanCss = css.replace(/\/\*[\s\S]*?\*\//g, "");
const disclosures = ":is(.settings-advanced-group, .mcp-advanced, .appearance-custom-css)";

function rule(selector: string) {
  const start = css.indexOf("\n" + selector + " {");
  expect(start, `Missing selector ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start) + 1);
}

describe("Settings motion", () => {
  it("uses shared timings for controls and disclosure chevrons", () => {
    expect(rule(".cfg-bool-thumb")).toContain("transform var(--motion-normal) var(--motion-ease)");
    expect(rule(".cfg-segment")).toContain("background var(--motion-fast) var(--motion-ease)");
    expect(rule(`${disclosures} > summary::before`)).toContain("transform var(--motion-normal) var(--motion-ease)");
    for (const [, value] of cleanCss.matchAll(/\btransition:\s*([^;]+);/g)) {
      if (value === "none") continue;
      expect(value).toMatch(/var\(--motion-(?:fast|normal)\)/);
      expect(value).toContain("var(--motion-ease)");
      expect(value).not.toMatch(/\d(?:ms|s)\b/);
    }
  });

  it("reveals page contents without moving controls or animating layout", () => {
    expect(css).toContain(".settings-native-form > :not([data-settings-loading]),");
    expect(rule(".mcp-inspector")).toContain("animation: husk-fade-in var(--motion-normal) var(--motion-ease) both");
    expect(cleanCss).not.toMatch(/transition:\s*(?:all|height|max-height|width)/);
    for (const selector of [".cfg-wallpaper-card:hover", ".model-provider-card:hover", ".settings-entity-card:hover"]) {
      expect(rule(selector)).not.toContain("transform:");
    }
  });

  it("retains native disclosures and uses the same reveal for advanced and About details", () => {
    for (const selector of [`${disclosures}[open] > :not(summary)`, ".about-trust-details", ".about-guide-details"]) {
      expect(rule(selector)).toContain("animation: husk-surface-in var(--motion-normal) var(--motion-ease) both");
    }
    expect(css).not.toContain("@keyframes settings-disclosure-reveal");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
