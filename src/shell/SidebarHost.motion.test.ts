import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./SidebarHost.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

it("animates the sidebar's paint only, never the width the terminal refits to", () => {
  expect(css).not.toMatch(/transition:[^;]*\b(?:width|min-width|max-width|flex|all)\b/);
  for (const [, frames] of css.matchAll(/@keyframes glyph-sidebar[\w-]*\s*\{([\s\S]*?\})\s*\}/g)) {
    expect(frames).not.toMatch(/\b(?:width|margin|left|flex)\s*:/);
  }
  for (const [, selector, block] of css.matchAll(/([^{}]+)\{([^{}]*animation[^{}]*)\}/g)) {
    expect(selector.trim(), selector).toMatch(/^:root\[data-glyph\]/);
    if (/animation:/.test(block)) expect(block).toMatch(/var\(--glyph-(?:panel|change)\)/);
  }
});
