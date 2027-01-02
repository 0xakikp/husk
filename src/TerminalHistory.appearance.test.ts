import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./TerminalHistory.css", import.meta.url), "utf8");

it("lets the shared capsule and results surface own the frame and its motion", () => {
  expect(css).not.toMatch(/\.term-hist(?:\[data-state="(?:open|closed)"\])?\s*\{[^}]*\b(?:position|width|top|animation):/);
  expect(css).not.toContain(".term-hist-input-wrap::after");
  expect(css).not.toMatch(/transition:\s*(?:all|height|max-height)/);
  expect(css).toContain('.term-hist-backdrop[data-state="closed"]');
  expect(css).toContain("pointer-events: none");
});

it("keeps mode labels readable in equal hit areas with reduced motion and a forced-color selection", () => {
  expect(css).toMatch(/\.term-hist-mode-switch \{[^}]*grid-template-columns: repeat\(2, 1fr\);[^}]*border-radius: var\(--glyph-radius-round/);
  expect(css).toMatch(/\.term-hist-mode-switch > button \{[^}]*min-height: 24px;[^}]*var\(--glyph-type-small, 12px\)/);
  expect(css).toContain('.term-hist-mode-switch[data-mode="ai"]::before { transform: translateX(100%); }');
  expect(css).toContain('html[data-motion="off"] .term-hist-mode-switch::before { transition: none; }');
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?transition: none !important/);
  expect(css).toMatch(/@media \(forced-colors: active\)[\s\S]*?background: Highlight;[\s\S]*?color: HighlightText;/);
});

it("keeps terminal typography for commands and wraps secondary metadata at narrow widths", () => {
  expect(css).toMatch(/\.term-hist \.term-hist-command \{[^}]*overflow-wrap: anywhere;[^}]*var\(--history-command-font, var\(--font-mono\)\);[^}]*-webkit-line-clamp: 3;/);
  expect(css).toMatch(/\.term-hist-item\[aria-selected="true"\] \.term-hist-command \{[^}]*overflow: visible;[^}]*line-clamp: unset;/);
  expect(css).toMatch(/\.term-hist-metadata \{[^}]*var\(--font-sans\)/);
  expect(css).toContain(".term-hist-recall-stat.is-failed { color: var(--glyph-status-danger");
  expect(css).toMatch(/@container recall-results \(max-width: 520px\)[\s\S]*?\.term-hist-metadata \{[^}]*flex-wrap: wrap;/);
  expect(css).not.toMatch(/\.term-hist-(?:date|recall-stat|metadata)[^{]*\{[^}]*display: none/);
  expect(css).toMatch(/@media \(max-height: 520px\)[\s\S]*?\.term-hist-results \{[^}]*overflow-y: auto;/);
});

it("retains the selected result marker and readable history icons", () => {
  expect(css).toContain(".term-hist .term-hist-item.active { background: var(--glyph-search-selected");
  expect(css).toMatch(/\.term-hist \.term-hist-item\.active::before \{ opacity: 1;/);
  expect(css).toContain("color: var(--glyph-icon-neutral, var(--text-muted))");
  expect(css).toMatch(/\.term-hist \.term-hist-item:is\(:hover, \.active\) \.term-hist-item-icon \{ color: var\(--glyph-icon-strong/);
});
