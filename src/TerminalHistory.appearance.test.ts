import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./App.css", import.meta.url), "utf8");
const historyCss = readFileSync(new URL("./TerminalHistory.css", import.meta.url), "utf8");
function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start) + 1);
}

it("shares the flat Precision search design without blurred focus glows", () => {
  // The Command Center's frame (CommandPalette.css): one search-dialog design.
  expect(rule(".term-hist")).toContain("width: min(550px, calc(100vw - 24px))");
  expect(rule(".term-hist")).toContain("top: 7dvh");
  expect(rule(".term-hist")).toContain("box-shadow: var(--glyph-shadow-dialog)");
  expect(rule(".term-hist")).toContain("--hist-surface: var(--bg)");
  expect(rule(".term-hist")).not.toContain("backdrop-filter");
  expect(rule(".term-hist-input-wrap")).toContain("height: 48px");
  expect(rule(".term-hist-input")).toContain("font: 500 15px/1.4 var(--font-sans)");
  expect(rule(".term-hist-item")).toContain("min-height: 36px");
  for (const selector of [".term-hist-input-wrap:focus-within", ".command-capsule:focus-within"]) {
    expect(rule(selector)).toContain("var(--chrome-accent)");
    expect(rule(selector)).toContain("box-shadow: none");
  }
  expect(rule(".term-hist-item.active")).toContain("border-left-color: var(--chrome-accent)");
});

it("keeps terminal fonts confined to commands and supports short windows", () => {
  expect(rule(".term-hist")).toContain("font-family: var(--font-sans)");
  expect(rule(".term-hist-item")).toContain("font-family: var(--history-command-font, var(--font-mono))");
  expect(historyCss).toContain("box-sizing: border-box");
  expect(historyCss).toContain("max-height: calc(100dvh - 24px)");
  expect(historyCss).toContain("overflow-y: auto");
  // Focus is the shared ring (glyph.css), with no local restatement or override.
  expect(historyCss).not.toContain(":focus-visible");
  expect(css).not.toContain(".term-hist-footer kbd");
  expect(css).not.toContain(".term-hist-footer-divider");
  expect(historyCss).toContain("prefers-reduced-motion: reduce");
});

it("uses matching surface/backdrop entry and exit, without a layout transition", () => {
  expect(historyCss).toContain('.term-hist[data-state="open"] { animation: husk-surface-in var(--motion-normal)');
  expect(historyCss).toContain('.term-hist[data-state="closed"] { animation: husk-surface-out var(--motion-exit)');
  expect(historyCss).toContain('.term-hist-backdrop[data-state="closed"] { animation: husk-fade-out var(--motion-exit)');
  expect(historyCss).not.toMatch(/transition:\s*(?:all|height|max-height)/);
});

it("refines the base into the Command Center's search card without changing its behavior", () => {
  // TerminalHistory.css refines App.css's base with the shared search tokens (glyph.css).
  expect(historyCss).toContain("[data-glyph] .term-hist {\n  width: min(580px, calc(100vw - 24px));");
  expect(historyCss).toContain("border-radius: var(--glyph-search-radius, 16px);");
  expect(historyCss).toContain("background: var(--glyph-search-surface, var(--bg));");
  expect(historyCss).toContain(".term-hist .term-hist-input-wrap {\n  height: var(--glyph-search-field, 56px);");
  expect(historyCss).toContain(".term-hist .term-hist-input-wrap:focus-within::after { height: var(--glyph-focus-width); background: var(--glyph-field-ring, var(--chrome-accent)); }");
  expect(historyCss).toContain(".term-hist .term-hist-input { font: 450 var(--glyph-search-text, 16px)/1.4 var(--font-sans);");
  expect(historyCss).toContain("min-height: var(--glyph-search-row, 40px)");
  // The active row is the selection material with the accent marker; the base's edge stays hidden.
  expect(historyCss).toContain(".term-hist .term-hist-item.active { background: var(--glyph-search-selected, var(--hist-fill-2)); }");
  expect(historyCss).toContain(".term-hist .term-hist-item.active::before { opacity: 1; transform: none; }");
  expect(historyCss).toMatch(/\.term-hist \.term-hist-item \{[^}]*border: 0;/);
  // Local search and Ask AI are one segmented switch, kept at the start of the row.
  expect(historyCss).toContain(".term-hist-mode-switch { display: inline-flex;");
  expect(historyCss).toContain(".term-hist-modes > span:not(.term-hist-mode-switch) { margin-left: auto;");
  expect(historyCss).toContain(".term-hist *, .term-hist *::before, .term-hist *::after { transition: none !important; }");
});

it("keeps history entries slate, outcomes in words with the status ink, long commands bounded and type on the shared scale", () => {
  expect(historyCss).toContain(".term-hist .term-hist-item-icon { width: var(--glyph-icon-md, 16px); height: var(--glyph-icon-md, 16px); min-width: var(--glyph-icon-md, 16px); margin-top: 0; color: var(--glyph-icon-neutral");
  // The base's accent icon on the active row gives way to the brighter slate; the accent stays the marker.
  expect(historyCss).toContain(".term-hist .term-hist-item:is(:hover, .active) .term-hist-item-icon { color: var(--glyph-icon-strong");
  expect(historyCss).not.toMatch(/--glyph-hue-/);
  expect(historyCss).toContain(".term-hist-recall-stat.is-failed { color: var(--glyph-status-danger");
  expect(historyCss).toMatch(/\.term-hist \.term-hist-command \{[^}]*-webkit-line-clamp: 3;/);
  expect(historyCss).not.toMatch(/font(?:-size)?:[^;]*\b(?:10|10\.5|11\.5|12\.5)px/);
});
