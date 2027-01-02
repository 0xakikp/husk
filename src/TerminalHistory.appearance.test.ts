import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./TerminalHistory.css", import.meta.url), "utf8");

it("leaves the frame, its motion and the selected row to the shared search dialog", () => {
  expect(css).not.toMatch(/\.term-hist(?:\[data-state="(?:open|closed)"\])?\s*\{[^}]*\b(?:position|width|top|animation):/);
  expect(css).not.toMatch(/transition:\s*(?:all|height|max-height)/);
  expect(css).not.toMatch(/backdrop-filter|animation:/);
  // The row's surface is the only selection marker: no stripe beside it.
  expect(css).not.toMatch(/border-(?:left|inline-start)|\.term-hist-item[^{]*::before/);
  expect(css).not.toMatch(/\.term-hist-item(?:\[[^\]]*\]|:[a-z-]+)*\s*\{[^}]*background/);
  // Its rules live here, not in the global sheet.
  expect(readFileSync(new URL("./App.css", import.meta.url), "utf8")).not.toContain("term-hist");
});

it("opens Recall and its dim over the other terminal surfaces", () => {
  expect(css).toMatch(/\.search-dialog\.term-hist \{[^}]*z-index: 100;/);
  expect(css).toMatch(/\.search-dialog-backdrop\.term-hist-backdrop \{ z-index: 99; \}/);
});

it("keeps mode labels readable in equal hit areas with reduced motion and a forced-color selection", () => {
  expect(css).toMatch(/\.term-hist-mode-switch \{[^}]*grid-template-columns: repeat\(2, 1fr\);[^}]*border-radius: var\(--glyph-radius-round/);
  expect(css).toMatch(/\.term-hist-mode-switch > button \{[^}]*min-height: 24px;[^}]*var\(--glyph-type-small, 12px\)/);
  expect(css).toContain('.term-hist-mode-switch[data-mode="ai"]::before { transform: translateX(100%); }');
  expect(css).toContain('html[data-motion="off"] .term-hist-mode-switch::before { transition: none; }');
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?transition: none !important/);
  expect(css).toMatch(/@media \(forced-colors: active\)[\s\S]*?background: Highlight;[\s\S]*?color: HighlightText;/);
});

it("keeps terminal typography for commands, shows the highlighted one in full and wraps details when narrow", () => {
  expect(css).toMatch(/\.term-hist-item \{[^}]*var\(--history-command-font, var\(--font-mono\)\)/);
  expect(css).toMatch(/\.term-hist-command \{[^}]*overflow-wrap: anywhere;[^}]*-webkit-line-clamp: 2;/);
  expect(css).toMatch(/\.term-hist-item\[aria-selected="true"\] \.term-hist-command \{[^}]*overflow: visible;[^}]*line-clamp: unset;/);
  expect(css).toMatch(/\.term-hist-row-body \{[^}]*flex-wrap: wrap;/);
  expect(css).toMatch(/\.term-hist-metadata \{[^}]*var\(--font-sans\)/);
  expect(css).toContain(".term-hist-metadata .is-failed { color: var(--glyph-status-danger");
  expect(css).not.toMatch(/\.term-hist-metadata[^{]*\{[^}]*display: none/);
});

it("keeps results reachable on short windows and notices as plain lines", () => {
  expect(css).toMatch(/\.term-hist-results \{ overflow-y: auto; \}/);
  expect(css).toMatch(/\.term-hist-list \{[^}]*min-height: calc\(var\(--hist-row\) \+ 12px\);/);
  const notice = css.slice(css.indexOf("\n.term-hist-notice {"), css.indexOf("}", css.indexOf("\n.term-hist-notice {")));
  expect(notice).not.toMatch(/border|background/);
  expect(css).toMatch(/\.term-hist-notice > svg \{[^}]*var\(--glyph-status-warning/);
});
