// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(resolve("src/terminal/TerminalNavigation.css"), "utf8");
const sheet = new CSSStyleSheet();
sheet.replaceSync(css);
const rules = [...sheet.cssRules].filter((rule): rule is CSSStyleRule => rule.type === CSSRule.STYLE_RULE);

function ruleFor(selector: string) {
  const rule = rules.find((candidate) => candidate.selectorText === selector) ?? rules.find((candidate) => candidate.selectorText.split(",").map((part) => part.trim()).includes(selector));
  expect(rule, `Missing scrollbar rule: ${selector}`).toBeDefined();
  return rule!;
}

// happy-dom drops color-mix and misparses variable-based outline shorthand;
// assert their source here and verify computed styles in a real browser.
function declarationFor(selector: string, property: "background" | "outline" = "background") {
  const blocks = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((match) => match[1].split(",").some((part) => part.trim() === selector));
  const block = blocks.find((match) => match[1].trim() === selector) ?? blocks[0];
  expect(block, `Missing color rule: ${selector}`).toBeDefined();
  return block![2].match(new RegExp(`${property}:\\s*([^;]+);`))?.[1].trim();
}

it("keeps the scrollbar neutral at rest and on hover with a wide invisible grab area", () => {
  const thumb = ruleFor(".terminal-navigation-thumb").style;
  expect(thumb.width).toBe("var(--glyph-scroll-width)");
  expect(declarationFor(".terminal-navigation-thumb")).toBe("var(--glyph-scroll-thumb)");
  expect(thumb.transform).toBe("translateX(-50%)");
  expect(declarationFor(".terminal-navigation-track")).toBe("var(--glyph-scroll-track)");
  expect(ruleFor(".terminal-navigation-mark").style.width).toBe("2px");
  expect(declarationFor(".terminal-navigation-mark.is-failed")).toContain("--glyph-status-danger");
  expect(declarationFor(".terminal-navigation-origin")).toBe("var(--text-strong)");
  expect(ruleFor(".terminal-navigation-rail:hover .terminal-navigation-thumb").style.width).toBe("var(--glyph-scroll-width-hover)");
  expect(declarationFor(".terminal-navigation-rail[data-scrollback] .terminal-navigation-thumb")).toBe("var(--glyph-scroll-hover)");
  const rail = ruleFor(".terminal-navigation-rail").style;
  expect(rail.width).toBe("23px");
  expect(rail.opacity).toBe(""); // No extra opacity dimming the neutral thumb/markers.
  expect(declarationFor(".terminal-navigation-rail:hover .terminal-navigation-thumb")).toBe("var(--glyph-scroll-hover)");
});

it("does not brighten the scrollbar when hovering the terminal or opening navigation help", () => {
  for (const rule of rules) {
    for (const selector of rule.selectorText.split(",").map((part) => part.trim())) {
      if (!/terminal-navigation-(rail|track|thumb)/.test(selector)) continue;
      expect(selector).not.toContain(".terminal-host-wrap:hover");
      expect(selector).not.toContain(".terminal-navigation.is-revealed");
      expect(selector).not.toContain(".terminal-navigation:focus-within");
    }
  }
  expect(ruleFor(".terminal-host-wrap:hover .terminal-navigation-tools").style.opacity).toBe("1");
});

it("reserves the strongest thumb for direct interaction and retains keyboard focus visibility", () => {
  for (const state of ['[data-dragging="true"]', ":focus-visible"]) {
    expect(declarationFor(`.terminal-navigation-rail:has(.terminal-navigation-range${state}) .terminal-navigation-thumb`))
      .toBe("var(--glyph-scroll-active)");
  }
  expect(declarationFor(".terminal-navigation-rail:has(.terminal-navigation-range:focus-visible)", "outline"))
    .toBe("2px solid var(--chrome-accent)");
  const reducedMotion = [...sheet.cssRules].find((rule) => rule instanceof CSSMediaRule && rule.conditionText === "(prefers-reduced-motion: reduce)") as CSSMediaRule;
  expect(reducedMotion).toBeDefined();
  const thumbRule = [...reducedMotion.cssRules].find((rule) => rule instanceof CSSStyleRule && rule.selectorText.includes(".terminal-navigation-thumb")) as CSSStyleRule;
  expect(thumbRule.style.transition).toBe("none");
});
