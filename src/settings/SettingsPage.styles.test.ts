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
    expect(row).toContain("padding: 10px 0");
  }
  expect(rule(".settings-shell")).toContain("--settings-row: 52px");
  expect(rule('[data-density="compact"] .settings-shell')).toContain("--settings-row: 44px");
});

it("uses the CORE type scale: 20px page, 13px group, 14px label, 13px help clamped to two lines", () => {
  expect(rule(".settings-native-heading h1")).toMatch(/font-size: 20px; font-weight: 580/);
  expect(rule(".settings-native-form .cfg-sec")).toMatch(/font-size: 13px; font-weight: 570/);
  expect(rule(".settings-native-form .cfg-key")).toMatch(/font-size: 14px; font-weight: 520/);
  expect(rule(".settings-native-form .cfg-comment")).toMatch(/font-size: 13px; line-height: 1.5/);
  expect(rule(".settings-native-form .cfg-help:not([data-expanded])")).toContain("-webkit-line-clamp: 2");
  // Sentence case without tracking, one heading voice with the sidebar (2026-12-23).
  expect(rule(".settings-navigation-group")).not.toContain("uppercase");
  expect(rule(".settings-navigation-group")).toContain("letter-spacing: 0");
  expect(rule(".cfgx-tree-item")).toContain("min-height: var(--settings-nav-row)");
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

it("keeps disclosure help aligned below its label in narrow panes", () => {
  const responsive = stylesheet.slice(stylesheet.indexOf("@container settings-content (max-width: 600px)"));
  expect(responsive).toContain("padding: 4px 18px 28px");
  expect(responsive).toContain("grid-template-columns: 8px minmax(0, 1fr)");
  expect(responsive).toContain(`${disclosures} > summary small { grid-column: 2; }`);
  expect(rule(`${disclosures} > summary:focus-visible`)).toContain("outline: 1px solid var(--primary)");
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
  expect(rule("#api-provider-access:focus-visible")).toContain("outline: 1px solid var(--primary)");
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
