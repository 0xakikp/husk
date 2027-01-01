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
  expect(surface).toContain("max-width: 580px");
  expect(surface).toContain("top: 7dvh");
  expect(surface).toContain("max-height: calc(93dvh - 12px)");
  expect(surface).toContain("width: calc(100vw - 24px)");
  expect(surface).toContain("background: var(--glyph-search-surface, var(--bg))");
  // One search card: the shared 16px corner (glyph.css) on a hairline edge.
  expect(surface).toContain("border-radius: var(--glyph-search-radius, 16px) !important");
  expect(surface).toContain("border: 1px solid var(--glyph-edge, var(--chrome-border))");
  expect(surface).toContain("backdrop-filter: none");
  expect(surface).toContain("font-family: var(--font-sans)");
  const input = rule(".launcher-palette .command-capsule");
  expect(input).toContain("border-radius: 0");
  expect(input).toContain("box-shadow: none");
  const focus = rule(".launcher-palette .command-capsule:focus-within");
  expect(focus).toContain("box-shadow: none");
  // The field shows focus once, on its inset hairline, never as a box.
  expect(rule(".launcher-palette .command-capsule:focus-within::after")).toContain("var(--glyph-field-ring, var(--chrome-accent))");
  expect(rule(".launcher-palette .command-capsule::after")).toContain("background: var(--glyph-edge-faint, var(--chrome-border))");
  expect(surface).toContain("box-shadow: var(--glyph-shadow-dialog)");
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
  expect(rule('.launcher-palette [data-slot="command-list"]')).toContain("max-height: min(74dvh, 680px)");
  // The selected row is the selection material with the menus' short accent marker, not an edge.
  expect(rule('.launcher-palette [cmdk-item][data-selected="true"]')).toContain("background: var(--glyph-search-selected, var(--hover))");
  expect(rule('.launcher-palette [cmdk-item][data-selected="true"]::before')).toContain("opacity: 1");
  expect(rule('.launcher-palette [cmdk-item]::before')).toContain("background: var(--chrome-accent)");
  expect(stylesheet).not.toContain("border-left");
  expect(stylesheet).toContain("@media (prefers-reduced-motion: reduce)");
});

it("pairs restrained entry and exit without scaling or animating list dimensions", () => {
  expect(rule('.launcher-palette[data-state="open"]')).toContain("husk-surface-in var(--motion-normal)");
  expect(rule('.launcher-palette[data-state="closed"]')).toContain("husk-surface-out var(--motion-exit)");
  expect(rule('.launcher-palette[data-state="closed"]')).toContain("pointer-events: none");
  expect(stylesheet).not.toContain("scale(");
  expect(rule('.launcher-palette [data-slot="command-list"]')).not.toContain("transition:");
});

it("sizes the field and results from the shared search tokens while preserving coarse-pointer touch targets", () => {
  expect(rule('.launcher-palette [cmdk-item]')).toContain("min-height: var(--glyph-search-row, 40px)");
  expect(rule('.launcher-palette [cmdk-item]')).toContain("padding: 7px 12px");
  expect(rule('.launcher-palette [cmdk-item]')).toContain("border-radius: var(--glyph-radius-md) !important");
  expect(rule('.launcher-palette [data-slot="command-input"]')).toContain("450 var(--glyph-search-text, 16px)/1.4");
  expect(rule(".launcher-palette .command-capsule")).toContain("height: var(--glyph-search-field, 56px)");
  expect(rule(".launcher-palette .command-capsule > span:first-child")).toContain("width: var(--glyph-search-icon, 20px)");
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
  // The file name keeps its width; the folder takes the rest and truncates.
  expect(rule(".launcher-palette .launcher-file-name")).toContain("flex: 0 0 auto");
  expect(rule(".launcher-palette .launcher-file-directory")).toContain("flex: 1 1 0%");
});

it("shares one search geometry with Recall, from tokens in both densities", () => {
  const glyph = readFileSync(new URL("../styles/glyph.css", import.meta.url), "utf8");
  const recall = readFileSync(new URL("../TerminalHistory.css", import.meta.url), "utf8");
  const command = readFileSync(new URL("../components/ui/command.tsx", import.meta.url), "utf8");
  // 16px outer corner over an 8px inset keeps the 8px rows concentric.
  expect(glyph).toContain("--glyph-search-radius: var(--glyph-radius-xl);");
  expect(glyph).toContain("--glyph-search-inset: 8px;");
  expect(glyph).toMatch(/:root\[data-density="compact"\] \{\s*--glyph-search-pad: 14px;\s*--glyph-search-field: 50px;/);
  for (const appearance of ["pitch-black", "light"]) expect(glyph).toContain(`[data-glyph="${appearance}"] { --glyph-search-surface:`);
  // The dialog's own Tailwind corner is the token too, or it would win over this stylesheet.
  expect(command).toContain("rounded-[var(--glyph-search-radius,16px)]!");
  for (const token of ["var(--glyph-search-radius, 16px)", "var(--glyph-search-field, 56px)", "var(--glyph-search-row, 40px)", "var(--glyph-search-selected", "var(--glyph-search-band"]) {
    expect(stylesheet).toContain(token);
    expect(recall).toContain(token);
  }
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
