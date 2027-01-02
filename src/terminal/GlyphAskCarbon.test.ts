import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { carbonTokens } from "../styles/carbonTokens.fixture";

const css = readFileSync(new URL("./GlyphAskCarbon.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const geometry = readFileSync(new URL("../styles/geometry.css", import.meta.url), "utf8");
const body = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
const rules = [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, block]) => ({ selector: selector.trim(), block }));

describe("Ask Glyph Carbon treatment", () => {
  it("applies to every appearance through data-glyph, with colours from its tokens", () => {
    expect(rules.length).toBeGreaterThan(30);
    for (const { selector } of rules) {
      if (selector.startsWith("@media")) continue;
      for (const part of selector.split(/,(?![^(]*\))/)) {
        expect(part.trim(), selector).toMatch(/^:root\[data-glyph\]/);
      }
    }
    expect(body).not.toMatch(/#[0-9a-fA-F]{3,8}\b|data-dark-theme/);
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

  it("sets the question on a quiet rounded surface at the column's end, with no rule or visible label", () => {
    const block = (selector: string) => rules.find((rule) => rule.selector === selector)?.block ?? "";
    expect(block(":root[data-glyph] .msg-block-user")).toContain("align-self: flex-end");
    const question = block(":root[data-glyph] .msg-block-user .msg-block-body");
    expect(question).toContain("border-radius: var(--glyph-radius-lg)");
    expect(question).toContain("background: var(--glyph-field)");
    expect(question).toContain("overflow-wrap: anywhere");
    expect(question).not.toMatch(/border-left|inset 2px/);
    expect(css).not.toContain(".msg-role-user");
    // Code is contained by an edge on every canvas, not a left rule.
    expect(block(":root[data-glyph] .composer-code-block")).not.toContain("inset 2px");
  });

  it("follows the CORE composer reference", () => {
    const field = rules.find((rule) => rule.selector.endsWith(" .wb-composer"))!.block;
    // Symmetric since the geometry brief (2026-12-31): the composer is the
    // one prominent field, on the scale's largest corner.
    expect(field).toContain("border-radius: var(--glyph-radius-xl)");
    expect(geometry).toMatch(/--glyph-radius-xl: 16px;/);
    expect(field).toContain("background: var(--glyph-field)");
    expect(rules.find((rule) => rule.selector.endsWith(".wb-composer:focus-within"))!.block).toContain("inset 0 0 0 1px var(--glyph-field-ring)");
    // Carbon keeps the CORE reference values through its tokens.
    expect(carbonTokens["--glyph-field"]).toBe("#202425");
    expect(carbonTokens["--glyph-field-ring"]).toBe("#819b8e");
    expect(rules.find((rule) => rule.selector.endsWith(" .composer-textarea"))!.block).toContain("min-height: 51px");
    expect(rules.find((rule) => rule.selector.endsWith(".composer-textarea:focus"))!.block).toContain("min-height: 76px");
    expect(css).not.toMatch(/blur\(|backdrop-filter|glow/);
  });
});

describe("Ask Glyph identity, states and type", () => {
  const block = (selector: string) => rules.find((rule) => rule.selector === selector)?.block ?? "";
  it("marks Ask's identity in the signature mint while reply authors keep the accent", () => {
    expect(block(':root[data-glyph] .composer-title .glyph-activity:not([data-state="review"])')).toContain("color: var(--glyph-hue-glyph)");
    expect(block(":root[data-glyph] .wb-empty-glyph")).toContain("color: var(--glyph-hue-glyph)");
    expect(block(":root[data-glyph] .msg-role-ai")).toContain("color: var(--glyph-accent)");
  });

  it("titles the panel in the shared identity capsule: the mark over the workspace line's, the name cut short inside it", () => {
    const title = block(":root[data-glyph] .composer-title");
    expect(title).toContain("justify-self: start;");
    expect(title).toContain("max-width: 100%;");
    expect(title).toContain("margin-inline-start: calc(-1 * var(--glyph-space-1));");
    expect(title).toContain("letter-spacing: 0;");
    expect(title).toContain("color: var(--glyph-text);");
    const name = block(":root[data-glyph] .composer-title > .composer-title-text");
    for (const declaration of ["min-width: 0;", "overflow: hidden;", "color: inherit;", "font: inherit;", "text-overflow: ellipsis;", "white-space: nowrap;"]) expect(name).toContain(declaration);
    // The capsule itself is the shell's, shared with every docked panel's header.
    const shell = readFileSync(new URL("../shell/GlyphCarbonShell.css", import.meta.url), "utf8");
    expect(shell).toMatch(/:root\[data-glyph\] \.composer-header \.composer-title,\s*:root\[data-glyph\] :is\(\.precision-sidebar-body, \.session-outline, \.context-panel\) \.panel-header-identity \{[^}]*box-shadow: var\(--glyph-capsule-edge\);/);
  });

  it("shows a stopped or failed reply's notice in words beside the warning mark, not as a coloured card", () => {
    const notice = block(":root[data-glyph] .msg-block .msg-notice");
    expect(notice).toContain("color: var(--glyph-text)");
    expect(notice).not.toMatch(/background|border/);
    expect(block(":root[data-glyph] .msg-block .msg-notice svg")).toContain("color: var(--glyph-status-warning)");
  });

  it("sets transcript chrome on the shared type scale, with the off-scale sizes retired", () => {
    // The Ask panel's title is a docked panel's identity capsule: the capsule's title type.
    expect(block(":root[data-glyph] .composer-title")).toContain("var(--glyph-weight-strong) var(--glyph-type-small)");
    expect(block(":root[data-glyph] .wb-empty-title")).toContain("var(--glyph-type-title)");
    expect(block(":root[data-glyph] .msg-time")).toContain("var(--glyph-type-meta)");
    expect(block(":root[data-glyph] .composer-code-header .lang")).toContain("text-transform: none");
    expect(body).not.toMatch(/\b(?:11\.5|17)px|\b(?:560|580|620)\b/);
  });
});
