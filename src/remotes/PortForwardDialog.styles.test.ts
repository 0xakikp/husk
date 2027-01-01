import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const css = readFileSync(new URL("./PortForwardDialog.css", import.meta.url), "utf8");
const component = readFileSync(new URL("./PortForwardDialog.tsx", import.meta.url), "utf8");

it("uses neutral theme surfaces on the shared scale rather than full accent-colored cards", () => {
  expect(component).not.toContain("bg-accent/");
  expect(component).toContain("<Modal compact");
  expect(component).toContain("CompactSelectContent");
  expect(css).toContain("background: var(--glyph-field, var(--bg-input))");
  expect(css).toContain("background: var(--glyph-canvas, var(--background))");
  expect(css).toContain("border: 1px solid var(--glyph-edge, var(--border))");
  expect(css).toContain("color: var(--glyph-status-danger, var(--status-error))");
  expect(css).not.toMatch(/#[0-9a-f]|box-shadow|blur\(|--destructive|font-size: \d/);
});

it("keeps full endpoints readable and wraps tunnel actions on narrow panels", () => {
  expect(css).toContain("flex-wrap: wrap");
  expect(css).toContain("overflow-wrap: anywhere");
  expect(css).toContain("font-size: var(--glyph-type-small, 12px)");
  expect(css).toContain("font-size: var(--glyph-type-meta, 11px)");
  expect(css).toContain("font-family: var(--font-sans)");
  expect(component).not.toContain("truncate");
});
