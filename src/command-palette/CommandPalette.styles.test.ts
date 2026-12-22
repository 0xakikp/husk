import { expect, it } from "vitest";
import { readFileSync } from "node:fs";

const stylesheet = readFileSync(new URL("./CommandPalette.css", import.meta.url), "utf8");

function rule(selector: string) {
  const start = stylesheet.indexOf(selector + " {");
  expect(start, `Missing CSS rule: ${selector}`).toBeGreaterThanOrEqual(0);
  return stylesheet.slice(start, stylesheet.indexOf("}", start) + 1);
}

it("uses the Precision surface without colored focus glow or a frosted capsule", () => {
  const surface = rule(".launcher-palette");
  expect(surface).toContain("max-width: 550px");
  expect(surface).toContain("top: 7dvh");
  expect(surface).toContain("max-height: calc(93dvh - 12px)");
  expect(surface).toContain("width: calc(100vw - 24px)");
  expect(surface).toContain("background: var(--bg)");
  expect(surface).toContain("backdrop-filter: none");
  expect(surface).toContain("font-family: var(--font-sans)");
  const input = rule(".launcher-palette .command-capsule");
  expect(input).toContain("border-radius: 0");
  expect(input).toContain("box-shadow: none");
  const focus = rule(".launcher-palette .command-capsule:focus-within");
  expect(focus).toContain("box-shadow: none");
  expect(focus).toContain("var(--chrome-accent)");
});

it("keeps footer controls available on narrow windows and long result lists bounded", () => {
  expect(rule(".launcher-palette .launcher-footer-actions")).toContain("flex-wrap: wrap");
  expect(rule(".launcher-palette .launcher-footer-tools")).toContain("flex-wrap: wrap");
  expect(rule('.launcher-palette [data-slot="command-list"]')).toContain("max-height: min(74dvh, 680px)");
  expect(rule('.launcher-palette [cmdk-item][data-selected="true"]')).toContain("border-left-color: var(--chrome-accent)");
  expect(stylesheet).toContain("@media (prefers-reduced-motion: reduce)");
});

it("pairs restrained entry and exit without scaling or animating list dimensions", () => {
  expect(rule('.launcher-palette[data-state="open"]')).toContain("husk-surface-in var(--motion-normal)");
  expect(rule('.launcher-palette[data-state="closed"]')).toContain("husk-surface-out var(--motion-exit)");
  expect(rule('.launcher-palette[data-state="closed"]')).toContain("pointer-events: none");
  expect(stylesheet).not.toContain("scale(");
  expect(rule('.launcher-palette [data-slot="command-list"]')).not.toContain("transition:");
});

it("tightens desktop results while preserving coarse-pointer touch targets", () => {
  expect(rule('.launcher-palette [cmdk-item]')).toContain("min-height: 36px");
  expect(rule('.launcher-palette [cmdk-item]')).toContain("padding: 6px 10px");
  expect(rule('.launcher-palette [data-slot="command-input"]')).toContain("500 15px/1.4");
  const touch = stylesheet.slice(stylesheet.indexOf("@media (pointer: coarse)"));
  expect(touch).toContain("min-height: 44px");
  expect(touch).toContain("font-size: 16px");
});

it("keeps directory context visible and secondary actions quiet until a row is active", () => {
  expect(rule(".launcher-palette .launcher-file-copy")).toContain("min-width: 0");
  expect(rule(".launcher-palette .launcher-file-directory")).toContain("color: var(--text-muted)");
  expect(rule(".launcher-palette .launcher-secondary-hint")).toContain("visibility: hidden");
  expect(rule('.launcher-palette [cmdk-item]:is([data-selected="true"], :hover, :focus-within) .launcher-secondary-hint')).toContain("visibility: visible");
  expect(rule(".launcher-palette .launcher-item-hint")).not.toContain("visibility: hidden");
  expect(rule(".launcher-palette .launcher-footer kbd")).toContain("font: 10px/1.4");
});
