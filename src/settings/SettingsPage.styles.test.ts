import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const stylesheet = readFileSync(new URL("./config/config-theme.css", import.meta.url), "utf8");
const disclosures = ":is(.settings-advanced-group, .mcp-advanced, .appearance-custom-css)";

function rule(selector: string) {
  const start = stylesheet.indexOf("\n" + selector + " {");
  expect(start, `Missing CSS rule: ${selector}`).toBeGreaterThanOrEqual(0);
  return stylesheet.slice(start, stylesheet.indexOf("}", start) + 1);
}

it("uses the available pane width without centering a narrow form", () => {
  const frame = rule(".settings-native-frame");
  expect(frame).toContain("width: min(100%, 1040px)");
  expect(frame).toContain("margin-inline: 0");
  expect(frame).toContain("padding: 18px 24px 28px");
  expect(rule(".settings-native-form .cfg-comment")).toContain("max-width: 640px");
});

it("includes padding in compact row heights across standard and Appearance controls", () => {
  for (const selector of [".settings-native-form .cfg-setting", ".appearance-control"]) {
    const row = rule(selector);
    expect(row).toContain("box-sizing: border-box");
    expect(row).toContain("min-height: 44px");
    expect(row).toContain("padding: 6px 0");
  }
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
  const responsive = stylesheet.slice(stylesheet.indexOf("@container settings-content (max-width: 560px)"));
  expect(responsive).toContain("padding: 16px 16px 24px");
  expect(responsive).toContain("grid-template-columns: 8px minmax(0, 1fr)");
  expect(responsive).toContain(`${disclosures} > summary small { grid-column: 2; }`);
  expect(rule(`${disclosures} > summary:focus-visible`)).toContain("outline: 1px solid var(--primary)");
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
