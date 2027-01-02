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

it("gives every row a 16px glyph in the Connections hue, a row-type name and an ellipsized small detail line", () => {
  expect(rule(".remote-row-icon")).toContain("color: var(--glyph-hue-connect, var(--glyph-secondary, var(--muted-foreground)))");
  expect(rule(".remote-row-icon > svg")).toContain("width: var(--glyph-icon-md, 16px); height: var(--glyph-icon-md, 16px)");
  expect(view).toContain("<HugeiconsIcon icon={icon} size={16} strokeWidth={1.6} />");
  expect(rule(".remote-connection-name")).toContain("font-size: var(--glyph-type-row, 13px)");
  expect(rule(".remote-connection-name")).toContain("text-overflow: ellipsis");
  const detail = rule(".remote-connection-address, .remote-connection-detail");
  expect(detail).toContain("font-size: var(--glyph-type-small, 12px)");
  expect(detail).toContain("text-overflow: ellipsis");
  expect(rule(".remote-empty-icon")).toContain("color: var(--glyph-hue-connect, var(--glyph-secondary, var(--muted-foreground)))");
  // The hue marks identity on icon glyphs only; state keeps the status tokens,
  // always beside the words that name it, and no size is off the scale.
  for (const line of css.split("\n").filter((line) => line.includes("--glyph-hue-connect"))) {
    expect(line).toMatch(/^\.remote-(?:row-icon|empty-icon) \{/);
  }
  expect(rule(".remote-row-open")).toContain("background: var(--glyph-status-success, var(--status-success))");
  expect(view).toContain('className="sr-only">SFTP session open</span>');
  expect(css).not.toMatch(/font-size: \d|font-weight: \d|font: 560/);
});

it("speaks the sidebar heading voice: meta type at the strong weight, sentence case, no tracking", () => {
  expect(rule(".remote-section-heading")).toContain("font: var(--glyph-weight-strong, 600) var(--glyph-type-small, 12px)/16px var(--font-sans); letter-spacing: 0;");
  // Icon actions keep the PanelHeader's pixel geometry (tools-hub/ToolbarActions.styles.test.ts).
  expect(rule(".remote-connection-action, .remote-host-action")).toContain("flex: 0 0 28px; width: 28px; height: 28px; padding: 0");
});

it("keeps actions and names apart at narrow widths and on touch, with the shared focus ring and reduced motion", () => {
  expect(css).toContain(".remote-view { container: remotes / inline-size; }");
  expect(css).toMatch(/@container remotes \(max-width: 200px\) \{[^@]*\[data-optional\] \{ display: none; \}/);
  expect(css).toMatch(/@media \(hover: none\) \{[^@]*opacity: 1; pointer-events: auto;/);
  expect(css).not.toContain(":focus-visible");
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*transition: none;/);
});
