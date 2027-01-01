import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const stylesheet = readFileSync(new URL("./config/config-theme.css", import.meta.url), "utf8");
const disclosures = ":is(.settings-advanced-group, .mcp-advanced, .appearance-custom-css)";

function rule(selector: string) {
  const start = stylesheet.indexOf("\n" + selector + " {");
  expect(start, `Missing CSS rule: ${selector}`).toBeGreaterThanOrEqual(0);
  return stylesheet.slice(start, stylesheet.indexOf("}", start) + 1);
}

it("keeps a readable left-aligned column rather than centering or stretching the form", () => {
  const frame = rule(".settings-native-frame");
  expect(frame).toContain("width: min(100%, 760px)");
  expect(frame).toContain("margin-inline: 0");
  expect(frame).toContain("padding: 4px 32px 40px");
  expect(rule(".settings-native-form .cfg-comment")).toContain("max-width: 640px");
});

it("includes padding in density-aware row heights across standard and Appearance controls", () => {
  for (const selector of [".settings-native-form .cfg-setting", ".appearance-control"]) {
    const row = rule(selector);
    expect(row).toContain("box-sizing: border-box");
    expect(row).toContain("min-height: var(--settings-row)");
    // The inset lets a run of rows share one rounded surface (see below).
    expect(row).toContain("padding: 10px var(--settings-inset)");
    expect(row).toContain("background: var(--settings-surface)");
  }
  expect(rule(".settings-shell")).toContain("--settings-row: 52px");
  expect(rule('[data-density="compact"] .settings-shell')).toContain("--settings-row: 44px");
});

it("uses the shared type scale: 26px page, title-strong group, row-medium label, small help clamped to two lines", () => {
  // The page title has no token role; everything under it is on the scale (geometry.css).
  expect(rule(".settings-native-heading h1")).toMatch(/font-size: 26px; font-weight: 620/);
  expect(rule(".settings-native-heading p")).toContain("font-size: var(--glyph-type-row)");
  expect(rule(".settings-native-form .cfg-sec")).toMatch(/font-size: var\(--glyph-type-title\); font-weight: var\(--glyph-weight-strong\)/);
  expect(rule(".settings-native-form .cfg-key")).toMatch(/font-size: var\(--glyph-type-row\); font-weight: var\(--glyph-weight-medium\)/);
  expect(rule(".settings-native-form .cfg-comment")).toMatch(/font-size: var\(--glyph-type-small\); line-height: 1.5/);
  expect(rule(".settings-native-form .cfg-help:not([data-expanded])")).toContain("-webkit-line-clamp: 2");
  // Sentence case without tracking; sidebar section headings are meta strong, panel titles small strong.
  expect(rule(".settings-navigation-group")).not.toContain("uppercase");
  expect(rule(".settings-navigation-group")).toContain("letter-spacing: 0");
  expect(rule(".settings-navigation-group")).toContain("font-size: var(--glyph-type-meta); font-weight: var(--glyph-weight-strong)");
  expect(rule(".model-provider-group-label")).toContain("font-size: var(--glyph-type-meta); font-weight: var(--glyph-weight-strong)");
  expect(rule(".settings-panel-title")).toContain("font-size: var(--glyph-type-small); font-weight: var(--glyph-weight-strong)");
  expect(rule(".cfgx-tree-item")).toContain("min-height: var(--settings-nav-row)");
  // No off-scale sizes or weights remain.
  expect(stylesheet).not.toMatch(/font-size: (?:11\.5|12\.5|13\.5|17)px/);
  expect(stylesheet).not.toMatch(/font-weight: (?:450|520|550|560|580|650)\b/);
});

it("takes controls, radii, edges and the focus ring from the shared scale", () => {
  const shell = rule(".settings-shell");
  expect(shell).toContain("--settings-control: var(--glyph-control-lg)");
  expect(shell).toContain("--settings-nav-row: var(--glyph-control-lg)");
  expect(shell).toContain("--settings-radius: var(--glyph-radius-md)");
  expect(shell).toContain("--settings-hairline: var(--glyph-edge,");
  expect(shell).toContain("--settings-surface-edge: var(--glyph-edge,");
  // Density changes heights through the tokens, never type.
  expect(rule('[data-density="compact"] .settings-shell')).not.toMatch(/--settings-control|--settings-nav-row|font/);
  expect(rule(".cfg-act")).toContain("min-height: var(--glyph-control-md)");
  expect(rule(".cfg-enum, .cfg-text, .settings-native-form .mcp-inline-input")).toContain("height: var(--settings-control)");
  expect(rule(".cfg-swatch")).toContain("width: var(--glyph-control-md); height: var(--glyph-control-md)");
  const focus = "outline: var(--glyph-focus-width) solid var(--glyph-focus-color); outline-offset: var(--glyph-focus-offset)";
  expect(rule('.settings-shell :is(button, input, select, textarea, summary, [tabindex="0"]):focus-visible')).toContain(focus);
  expect(rule(".cfg-wallpaper-card:focus-visible")).toContain(focus);
  expect(stylesheet).not.toMatch(/:focus-visible[^{]*\{[^}]*outline: [12]px solid/);
  // Colour comes from tokens: no hex literals, status told through the status tokens.
  expect(stylesheet).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  expect(shell).toContain("--settings-ok: var(--glyph-status-success,");
  expect(shell).toContain("--settings-danger: var(--glyph-status-danger,");
  expect(rule(".model-provider-dot.is-ready")).toContain("background: var(--settings-ok)");
  expect(rule(".settings-save-status::before")).toContain("background: var(--settings-ok)");
});

it("hues section and page icons by feature, on the glyph only, quiet until current", () => {
  expect(rule(".settings-navigation-icon")).toContain("color: var(--glyph-icon-neutral, var(--muted-foreground))");
  expect(rule('.settings-navigation-icon[data-hue="files"]')).toContain("color: color-mix(in srgb, var(--glyph-hue-files) var(--glyph-hue-quiet), var(--glyph-icon-neutral))");
  expect(rule('.cfgx-tree-item:is(:hover, .active) .settings-navigation-icon[data-hue="glyph"]')).toContain("color: var(--glyph-hue-glyph)");
  const plate = rule(".settings-page-icon");
  expect(plate).toContain("color: var(--glyph-icon-neutral, var(--muted-foreground))");
  expect(plate).toContain("background: var(--settings-surface)");
  expect(plate).not.toContain("var(--primary)");
  expect(rule('.settings-page-icon[data-hue="connect"]')).toContain("color: var(--glyph-hue-connect)");
  // The hue never leaves the glyph: no hue token on a background, border or shadow.
  for (const line of stylesheet.split("\n")) {
    if (!line.includes("--glyph-hue-")) continue;
    expect(line, line).not.toMatch(/(?:background|border|box-shadow|outline)[^;]*--glyph-hue-/);
  }
  const page = readFileSync(new URL("./SettingsPage.tsx", import.meta.url), "utf8");
  expect(page).toContain('const SECTION_HUES: Record<string, "files" | "glyph"> = { editor: "files", ai: "glyph" }');
  expect(page).toContain("connections: { icon: ConnectIcon, hue: \"connect\" }");
  expect(page).toMatch(/className="settings-navigation-icon" data-hue=\{SECTION_HUES\[section\]\}/);
  expect(page).toMatch(/className="settings-page-icon" data-hue=\{PAGE_ICONS\[active\]\?\.hue \?\? SECTION_HUES\[activeDef\.section\]\}/);
});

it("drops the config-file fiction: no line gutter, syntax colours, quotes or bracket actions", () => {
  expect(stylesheet).not.toMatch(/\.cfg-line::before|counter-increment: cfg|#7dd3fc|#bef264|cfg-art/);
  expect(rule(".cfg-bool")).toMatch(/width: 34px; height: 20px/);
  expect(rule(".cfg-segment[aria-checked=\"true\"]")).toContain("background: var(--background)");
});

it("replaces the sidebar with a native area picker in narrow windows", () => {
  const narrow = stylesheet.slice(stylesheet.indexOf("@container settings-shell (max-width: 720px)"));
  expect(narrow).toContain(".settings-area-navigation:not(.is-searching), .settings-utilities { display: none; }");
  expect(narrow).toContain(".settings-area-select { position: relative; display: block;");
  expect(rule(".settings-area-select")).toContain("display: none");
});

it("groups settings and advanced controls without stacked separator lines", () => {
  for (const selector of [
    ".settings-native-form .cfg-section",
    ".settings-native-form > .cfg-file + .cfg-file",
    ".appearance-workbench > .appearance-workbench-section + .appearance-workbench-section",
    ".settings-advanced-group", ".mcp-advanced", ".appearance-custom-css",
    `${disclosures} > summary`,
  ]) expect(rule(selector)).toContain("border: 0");
  expect(stylesheet).not.toMatch(/(?:settings-advanced-group|appearance-custom-css)\[open\]\s*>?\s*summary\s*\{[^}]*border-bottom/);
  expect(stylesheet).not.toContain('content: "expand"');
  expect(stylesheet).not.toContain('content: "collapse"');
});

it("draws a run of rows as one rounded surface with inset dividers, not stacked full-width lines", () => {
  const rows = ":is(.cfg-setting, .appearance-control, .studio-palette)";
  expect(stylesheet).toContain(`.settings-native-form ${rows}:not(${rows} + *) { border-top-width: 1px; border-start-start-radius: var(--settings-radius);`);
  expect(stylesheet).toContain(`.settings-native-form ${rows}:not(:has(+ ${rows})) { border-bottom-width: 1px; border-end-start-radius: var(--settings-radius);`);
  const divider = rule(`.settings-native-form ${rows} + ${rows}`);
  expect(divider).toContain("background-size: calc(100% - 2 * var(--settings-inset)) 1px");
  expect(divider).not.toMatch(/border-top|box-shadow/);
  expect(stylesheet).not.toMatch(/\.cfg-setting \+ \.cfg-setting \{[^}]*box-shadow/);
  // Each appearance's own card material, so Light gets white surfaces on its grey canvas.
  expect(rule(".settings-shell")).toContain("--settings-surface: var(--card, var(--bg-2, var(--background)))");
});

it("places a preview or summary beside the controls only when the settings pane can hold both", () => {
  expect(rule(".settings-split")).toContain("grid-template-columns: minmax(0, 1fr)");
  const wide = stylesheet.slice(stylesheet.indexOf("@container settings-content (min-width: 1040px)"));
  expect(wide).toContain("grid-template-columns: minmax(0, 1fr) minmax(288px, 360px)");
  expect(wide).toContain("position: sticky; top: calc(var(--settings-sticky-top) + 16px)");
  // Only a side-by-side page widens; stacked, the controls keep the 760px measure.
  expect(wide).toContain(".settings-native-frame:has(.settings-split) { width: min(100%, 1180px); }");
  expect(stylesheet.slice(0, stylesheet.indexOf("@container settings-content (min-width: 1040px)"))).not.toContain(".settings-native-frame:has(.settings-split)");
  // Where the heading scrolls away, nothing sticks under where it was.
  const narrow = stylesheet.slice(stylesheet.indexOf("@container settings-shell (max-width: 720px)"));
  expect(narrow).toContain(".settings-native-content { --settings-sticky-top: 0px; }");
  expect(rule(".cfg-cards")).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
  const compact = stylesheet.slice(stylesheet.indexOf("@container settings-content (max-width: 600px)"));
  expect(compact).toContain(".cfg-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }");
});

it("keeps disclosure help aligned below its label in narrow panes", () => {
  const responsive = stylesheet.slice(stylesheet.indexOf("@container settings-content (max-width: 600px)"));
  expect(responsive).toContain("padding: 4px 18px 28px");
  expect(responsive).toContain("grid-template-columns: 8px minmax(0, 1fr)");
  expect(responsive).toContain(`${disclosures} > summary small { grid-column: 2; }`);
  expect(rule(`${disclosures} > summary:focus-visible`)).toContain("outline: var(--glyph-focus-width) solid var(--glyph-focus-color)");
  expect(stylesheet).toContain("@container settings-shell (max-width: 720px)");
  expect(stylesheet).toContain("@media (prefers-reduced-motion: reduce)");
});

it("allows long wallpaper names to shrink and wrap inside disclosure titles", () => {
  const title = rule(`${disclosures} > summary > span`);
  expect(title).toContain("min-width: 0");
  expect(title).toContain("flex: 0 1 auto");
  expect(title).toContain("overflow-wrap: anywhere");
});

it("presents subscription access as neutral settings information rather than an alert", () => {
  const notice = rule(".settings-subscription-notice");
  expect(notice).toContain("border: 0");
  expect(notice).toContain("padding: 0");
  expect(notice).not.toMatch(/#f59e0b|#fbbf24|box-shadow/);
  expect(stylesheet).not.toContain(".settings-subscription-dot");
  expect(rule(".settings-subscription-heading")).toContain("flex-wrap: wrap");
  expect(rule(".settings-subscription-heading > div")).toContain("min-width: 0");
  expect(rule("#api-provider-access:focus-visible")).toContain("outline: var(--glyph-focus-width) solid var(--glyph-focus-color)");
});

it("keeps preset deletion large enough without native padding squeezing its icon", () => {
  const control = rule(".appearance-preset-delete");
  expect(control).toContain("box-sizing: border-box");
  expect(control).toContain("flex: 0 0 28px");
  expect(control).toContain("min-height: 28px");
  expect(control).toContain("padding: 0");
  expect(rule(".appearance-preset-delete svg")).toContain("width: 16px; height: 16px");
});

it("reuses shared usable icon controls in both setup layouts and its banner", () => {
  const setup = readFileSync(new URL("./SetupAssistantDialog.tsx", import.meta.url), "utf8");
  const actions = setup.match(/<CompactButton\b[\s\S]*?<\/CompactButton>/g)!;
  expect(actions).toHaveLength(3);
  for (const action of actions) {
    expect(action).toMatch(/\sicon\s/);
    expect(action).toContain("aria-label=");
    expect(action).toContain("size={16}");
  }
  expect(rule(".setup-inline-command .compact-button")).not.toMatch(/width:|height:|padding:/);
});
