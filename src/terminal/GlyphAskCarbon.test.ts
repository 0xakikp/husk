import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./GlyphAskCarbon.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const body = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
const rules = [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, block]) => ({ selector: selector.trim(), block }));

describe("Ask Glyph Carbon treatment", () => {
  it("only applies to dark Carbon", () => {
    expect(rules.length).toBeGreaterThan(30);
    for (const { selector } of rules) {
      if (selector.startsWith("@media")) continue;
      for (const part of selector.split(/,(?![^(]*\))/)) {
        expect(part.trim(), selector).toMatch(/^:root\[data-theme="dark"\]\[data-dark-theme="carbon"\]/);
      }
    }
  });

  it("uses glyph motion tokens only and never animates the panel's size", () => {
    expect(css).not.toMatch(/\d(?:ms|s)\b(?![^{]*@keyframes)/);
    for (const { selector, block } of rules) {
      const transition = block.match(/transition:\s*([^;]+);/)?.[1];
      if (transition) {
        expect(transition).toMatch(/var\(--glyph-(?:press|change|panel)\)/);
        if (/composer-(?:panel|dock-side|full)\s*$/.test(selector)) throw new Error(`panel transition: ${selector}`);
        expect(transition).not.toMatch(/\b(?:width|max-height|flex|all)\b/);
      }
      const animation = block.match(/animation:\s*([^;]+);/)?.[1];
      if (animation && animation !== "none") expect(animation).toMatch(/^glyph-ask-[a-z-]+ var\(--glyph-(?:change|panel)\) var\(--glyph-ease\)$/);
    }
  });

  it("follows the CORE composer reference", () => {
    const field = rules.find((rule) => rule.selector.endsWith(" .wb-composer"))!.block;
    expect(field).toContain("border-radius: 15px 15px 15px 4px");
    expect(field).toContain("background: #202425");
    expect(rules.find((rule) => rule.selector.endsWith(".wb-composer:focus-within"))!.block).toContain("inset 0 0 0 1px #819b8e");
    expect(rules.find((rule) => rule.selector.endsWith(" .composer-textarea"))!.block).toContain("min-height: 51px");
    expect(rules.find((rule) => rule.selector.endsWith(".composer-textarea:focus"))!.block).toContain("min-height: 76px");
    expect(css).not.toMatch(/blur\(|backdrop-filter|glow/);
  });
});
