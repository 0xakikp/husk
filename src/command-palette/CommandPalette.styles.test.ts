import { expect, it } from "vitest";
import { readFileSync } from "node:fs";

const stylesheet = readFileSync(new URL("./CommandPalette.css", import.meta.url), "utf8");

function rule(selector: string) {
  const start = stylesheet.indexOf(selector + " {");
  expect(start, `Missing CSS rule: ${selector}`).toBeGreaterThanOrEqual(0);
  return stylesheet.slice(start, stylesheet.indexOf("}", start) + 1);
}

it("leaves dialog geometry, material and field focus to the shared search dialog", () => {
  const primitive = readFileSync(new URL("../components/ui/command.tsx", import.meta.url), "utf8");
  expect(primitive).toContain('<SearchDialogHeader data-slot="command-input-wrapper">');
  expect(primitive).toContain('className="search-dialog-icon" aria-hidden="true"');
  expect(primitive).toContain('className="search-dialog-esc"');
  expect(primitive).not.toMatch(/PALETTE_SURFACE|PALETTE_CAPSULE/);
  expect(primitive).toContain('"search-dialog-row ');
  expect(stylesheet).not.toMatch(/^\.launcher-palette\s*\{|\.command-capsule|\.launcher-palette\[data-state/m);
});

it("leaves focus to the shared ring and keys to the shared keycap", () => {
  // glyph.css draws the one focus ring; the search field (data-field) draws its own edge.
  expect(stylesheet).not.toContain(":focus-visible");
  expect(stylesheet).not.toContain(".command-capsule > kbd");
  for (const [, selector, body] of stylesheet.matchAll(/([^{}]*\bkbd) \{([^}]*)\}/g)) expect(body, selector).not.toMatch(/font|padding|background|border-radius/);
});

it("keeps the footer on one line, whatever is selected, and long result lists bounded", () => {
  expect(rule(".launcher-palette .launcher-footer .search-dialog-footer-end")).toContain("flex-wrap: nowrap");
  expect(rule(".launcher-palette .launcher-footer .search-dialog-action")).toContain("flex: none");
  // The context gives way first; it starts from nothing, so it never wraps or pushes.
  expect(rule(".launcher-palette .launcher-footer-context")).toMatch(/flex: 1 1 0%;\s*min-width: 0/);
  expect(rule('.launcher-palette [data-slot="command-list"]')).toContain("min-height: 0");
  expect(rule('.launcher-palette [data-slot="command-list"]')).toContain("flex: 1 1 auto");
  expect(stylesheet).toContain("@media (prefers-reduced-motion: reduce)");
});

it("leaves row geometry and selection to the shared row, with no marker of its own", () => {
  expect(stylesheet).not.toMatch(/\[cmdk-item\](?:\[[^\]]*\])?(?:::before)? \{[^}]*(?:background|min-height|border-radius|box-shadow)/);
  expect(stylesheet).not.toMatch(/::before \{|border-left|--glyph-search-(?:selected|hover|band)/);
});

it("keeps the results and footer reachable when filters or errors fill a short window", () => {
  const short = stylesheet.slice(stylesheet.indexOf("@media (max-height: 460px)"), stylesheet.indexOf("@media (pointer: coarse)"));
  const full = ".search-dialog-body:has(.launcher-filters:not([hidden]), .launcher-target, .launcher-error)";
  expect(short).toContain(full + " {\n    overflow-y: auto;");
  expect(short).toContain(full + ' [data-slot="command-list"] {\n    flex: none;\n    overflow: visible;');
});

it("keeps result movement lightweight and uses usable coarse-pointer targets", () => {
  expect(rule('.launcher-palette [cmdk-item]')).not.toMatch(/transition:[^;]*(?:width|height|padding)/);
  expect(stylesheet.slice(stylesheet.indexOf("@media (pointer: coarse)"))).toContain("min-height: 44px");
});

it("gives a row one quiet right-hand column, which keeps its width while the name truncates", () => {
  const column = rule(".launcher-palette .launcher-item-hint,\n.launcher-palette .launcher-file-place");
  expect(column).toContain("flex: 0 0 auto");
  expect(column).toContain("max-width: 45%");
  expect(column).toContain("margin-inline-start: auto");
  expect(column).toContain("color: var(--text-muted)");
  expect(rule(".launcher-palette .launcher-file-name")).toMatch(/flex: 0 1 auto;\s*min-width: 0/);
  expect(stylesheet).not.toMatch(/launcher-secondary-hint|command-shortcut/);
});

it("draws errors as a quiet hairline and the source filters as one row of words", () => {
  expect(rule(".launcher-palette .launcher-error")).toContain("border-top: 1px solid var(--glyph-edge-faint, var(--chrome-border))");
  expect(rule(".launcher-palette .launcher-filters")).toContain("overflow-x: auto");
  // Arrow keys bring a filter clear of the 32px fade, not under it.
  expect(rule(".launcher-palette .launcher-filters")).toMatch(/scroll-padding-inline: [^;]+ 32px;/);
  expect(rule(".launcher-palette .launcher-filters")).not.toMatch(/border-bottom|flex-wrap/);
  expect(rule(".launcher-palette .launcher-filters button")).toMatch(/border: 0;[^}]*background: transparent/);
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
  expect(rule(".launcher-palette [cmdk-group-heading]")).toContain("var(--glyph-type-meta, 11px)");
  expect(rule(".launcher-palette [cmdk-item]")).toContain("font: var(--glyph-type-row, 13px)/1.4");
  expect(stylesheet).not.toMatch(/\b(?:10\.5|11\.5|13\.5)px|font-weight: 560/);
});
