import { expect, it } from "vitest";
import { readFileSync } from "node:fs";

const stylesheet = readFileSync(new URL("./CommandPalette.css", import.meta.url), "utf8");

function rule(selector: string) {
  const start = stylesheet.indexOf(selector + " {");
  expect(start, `Missing CSS rule: ${selector}`).toBeGreaterThanOrEqual(0);
  return stylesheet.slice(start, stylesheet.indexOf("}", start) + 1);
}

it("leaves dialog geometry, material and field focus to the shared search islands", () => {
  const primitive = readFileSync(new URL("../components/ui/command.tsx", import.meta.url), "utf8");
  expect(primitive).toContain('<SearchIslandField data-slot="command-input-wrapper">');
  expect(primitive).toContain('className="search-islands-icon" aria-hidden="true"');
  expect(primitive).toContain('className="search-islands-esc"');
  expect(primitive).not.toMatch(/PALETTE_SURFACE|PALETTE_CAPSULE/);
  expect(stylesheet).not.toMatch(/^\.launcher-palette\s*\{|\.command-capsule|\.launcher-palette\[data-state/m);
});

it("leaves focus to the shared ring and keys to the shared keycap", () => {
  // glyph.css draws the one focus ring; the search field (data-field) draws its own edge.
  expect(stylesheet).not.toContain(":focus-visible");
  expect(stylesheet).not.toContain(".command-capsule > kbd");
  expect(rule(".launcher-palette .launcher-footer kbd")).not.toMatch(/font|border|padding/);
});

it("keeps footer controls available on narrow windows and long result lists bounded", () => {
  expect(rule(".launcher-palette .launcher-footer-actions")).toContain("flex-wrap: wrap");
  expect(rule(".launcher-palette .launcher-footer-tools")).toContain("flex-wrap: wrap");
  expect(rule('.launcher-palette [data-slot="command-list"]')).toContain("min-height: 0");
  expect(rule('.launcher-palette [data-slot="command-list"]')).toContain("flex: 1 1 auto");
  // The selected row is the selection material with the menus' short accent marker, not an edge.
  expect(rule('.launcher-palette [cmdk-item][data-selected="true"]')).toContain("background: var(--glyph-search-selected, var(--hover))");
  expect(rule('.launcher-palette [cmdk-item][data-selected="true"]::before')).toContain("opacity: 1");
  expect(rule('.launcher-palette [cmdk-item]::before')).toContain("background: var(--chrome-accent)");
  expect(stylesheet).not.toContain("border-left");
  expect(stylesheet).toContain("@media (prefers-reduced-motion: reduce)");
});

it("keeps the results and footer reachable when filters or errors fill a short window", () => {
  const short = stylesheet.slice(stylesheet.indexOf("@media (max-height: 460px)"), stylesheet.indexOf("@media (pointer: coarse)"));
  const full = ".search-islands-results:has(.launcher-filters:not([hidden]), .launcher-error)";
  expect(short).toContain(full + " {\n    overflow-y: auto;");
  expect(short).toContain(full + ' [data-slot="command-list"] {\n    flex: none;\n    overflow: visible;');
});

it("keeps result movement lightweight and uses usable coarse-pointer targets", () => {
  const row = rule('.launcher-palette [cmdk-item]');
  expect(row).toContain("min-height: var(--glyph-search-row, 40px)");
  expect(row).toContain("border-radius: var(--glyph-radius-md) !important");
  expect(row).toContain("transition: background-color");
  expect(row).not.toMatch(/transition:[^;]*(?:width|height|padding)/);
  expect(stylesheet.slice(stylesheet.indexOf("@media (pointer: coarse)"))).toContain("min-height: 44px");
});

it("keeps directory context visible and secondary actions quiet until a row is active", () => {
  expect(rule(".launcher-palette .launcher-file-copy")).toContain("min-width: 0");
  expect(rule(".launcher-palette .launcher-file-directory")).toContain("color: var(--text-muted)");
  expect(rule(".launcher-palette .launcher-secondary-hint")).toContain("visibility: hidden");
  expect(rule('.launcher-palette [cmdk-item]:is([data-selected="true"], :hover, :focus-within) .launcher-secondary-hint')).toContain("visibility: visible");
  expect(rule(".launcher-palette .launcher-item-hint")).not.toContain("visibility: hidden");
  // The file name keeps its width; the folder takes the rest and truncates.
  expect(rule(".launcher-palette .launcher-file-name")).toContain("flex: 0 0 auto");
  expect(rule(".launcher-palette .launcher-file-directory")).toContain("flex: 1 1 0%");
});

it("draws errors and the footer as quiet hairlines on the card", () => {
  expect(rule(".launcher-palette .launcher-error")).toContain("border-top: 1px solid var(--glyph-edge-faint, var(--chrome-border))");
  expect(stylesheet).toMatch(/\.launcher-palette \.launcher-footer \{\n  border-top: 1px solid var\(--glyph-edge-faint, var\(--chrome-border\)\);[^}]*background: var\(--glyph-search-band, transparent\);/);
  expect(rule(".launcher-palette .launcher-filters")).not.toContain("border-bottom");
  expect(rule(".launcher-palette .launcher-filters button")).toContain("border: 0");
});

it("gives each result's leading glyph its feature's identity, quiet at rest and full when selected, on the shared type scale", () => {
  for (const hue of ["glyph", "files", "scm", "connect", "flow", "notes"]) {
    expect(stylesheet).toContain(`.launcher-palette .launcher-kind-icon[data-hue="${hue}"] { --launcher-hue: var(--glyph-hue-${hue}); }`);
  }
  expect(rule(".launcher-palette .launcher-kind-icon[data-hue]")).toContain("var(--glyph-hue-quiet");
  expect(rule(".launcher-palette .launcher-kind-icon")).toContain("color: var(--glyph-icon-neutral");
  expect(rule('.launcher-palette [cmdk-item][data-selected="true"] .launcher-kind-icon')).toContain("color: var(--launcher-hue)");
  // Status lines are read in full at full contrast.
  expect(rule(".launcher-palette [cmdk-item].launcher-status-row")).toContain("opacity: 1");
  expect(rule(".launcher-palette [cmdk-group-heading]")).toContain("font-size: var(--glyph-type-meta, 11px)");
  expect(rule(".launcher-palette [cmdk-item]")).toContain("font: var(--glyph-type-row, 13px)/1.4");
  expect(stylesheet).not.toMatch(/\b(?:10\.5|11\.5|13\.5)px|font-weight: 560/);
});
