import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./RemotesView.css", import.meta.url), "utf8");
const view = readFileSync(new URL("./RemotesView.tsx", import.meta.url), "utf8");
function rule(selector: string) {
  const start = css.indexOf(`${selector} {`);
  expect(start, `Missing CSS rule: ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start) + 1);
}

it("draws rows on the shared sidebar-row material without edge stripes", () => {
  expect(css).not.toMatch(/border-inline-start|border-left/);
  expect(view).not.toContain("borderInlineStartColor");
  expect(rule(".remote-connection-row")).toContain("border-radius: var(--glyph-side-row-radius, var(--glyph-radius-sm))");
  expect(rule(".remote-connection-row:is(:hover, :focus-within)")).toContain("background: var(--glyph-side-row-hover, var(--muted))");
  expect(rule(".remote-connection-row[data-current]")).toContain("background: var(--glyph-side-row-selected, var(--hover))");
  expect(rule(".remote-connection-trigger")).toContain("padding: var(--glyph-side-row-pad-block, 6px) var(--glyph-side-row-pad-inline, 8px)");
});

it("gives every row an 18px glyph, a 13px name and an ellipsized detail line", () => {
  expect(rule(".remote-row-icon > svg")).toContain("width: 18px; height: 18px");
  expect(rule(".remote-connection-name")).toContain("font-size: 13px");
  expect(rule(".remote-connection-name")).toContain("text-overflow: ellipsis");
  const detail = rule(".remote-connection-address, .remote-connection-detail");
  expect(detail).toContain("font-size: 11.5px");
  expect(detail).toContain("text-overflow: ellipsis");
});

it("keeps actions and names apart at narrow widths and on touch, with the shared focus ring and reduced motion", () => {
  expect(css).toContain(".remote-view { container: remotes / inline-size; }");
  expect(css).toMatch(/@container remotes \(max-width: 200px\) \{[^@]*\[data-optional\] \{ display: none; \}/);
  expect(css).toMatch(/@media \(hover: none\) \{[^@]*opacity: 1; pointer-events: auto;/);
  expect(css).not.toContain(":focus-visible");
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*transition: none;/);
});
