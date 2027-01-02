import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./GlyphCarbonShell.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const keyframes = css.match(/@keyframes [\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g) ?? [];
const plain = keyframes.reduce((text, block) => text.replace(block, ""), css);
// Selector lists split on their own commas, not on those inside :is().
const rules = Array.from(plain.matchAll(/([^{}]+)\{([^{}]*)\}/g), m => ({ selectors: m[1].split(/,(?![^(]*\))/).map(s => s.trim()), body: m[2] }));
const SCOPE = ":root[data-glyph] ";

it("applies the CORE shell under data-glyph, which every appearance sets", () => {
  expect(rules.length).toBeGreaterThan(10);
  // Compact density is an attribute on the same root, beside data-glyph.
  for (const rule of rules) for (const selector of rule.selectors) expect(/^:root\[data-glyph\](?:\[data-density="compact"\])? /.test(selector), selector).toBe(true);
  // Colours come from the appearance tokens, never from Carbon literals.
  expect(plain).not.toMatch(/data-dark-theme|carbon-selection|#[0-9a-fA-F]{3,8}\b/);
});

it("never restyles the terminal grid, its typography or its padding", () => {
  for (const rule of rules) for (const selector of rule.selectors) {
    expect(selector).not.toMatch(/xterm|terminal-host|\.term(?:-|\b)/);
  }
  expect(css).not.toMatch(/--font-mono|line-height/);
  // Tracking belongs to CORE chrome labels only (identity, section labels).
  for (const rule of rules) if (/letter-spacing/.test(rule.body)) {
    for (const selector of rule.selectors) expect(selector).toMatch(/\.workspace-identity|\.panel-header-title/);
  }
});

it("uses the Glyph motion and size tokens instead of new timings", () => {
  expect(css).toContain("var(--glyph-header)");
  expect(css).toContain("var(--glyph-footer)");
  expect(css).not.toMatch(/\b\d+ms\b|\b0?\.\d+s\b/);
  // Motion only on Glyph tokens, which collapse to 0s for reduced motion.
  const animations = [...plain.matchAll(/animation:\s*([^;]+);/g)].map(m => m[1]);
  expect(animations.length).toBeGreaterThan(0);
  for (const value of animations) expect(value).toMatch(/^glyph-[\w-]+ var\(--glyph-(?:change|panel|arrival)\) var\(--glyph-ease\)$/);
  for (const value of animations) expect(keyframes.some(block => block.startsWith(`@keyframes ${value.split(" ")[0]} `))).toBe(true);
  // Accent lines only (tab underline, focused pane key), and a docked
  // panel's identity capsule on the Focus Capsule's edge; no glows or glass.
  expect(css).not.toMatch(/backdrop-filter|filter:|text-shadow|blur\(/);
  for (const rule of rules) for (const match of rule.body.matchAll(/box-shadow:\s*([^;]+);/g)) {
    if (match[1] === "var(--glyph-capsule-edge)") {
      for (const selector of rule.selectors) expect(selector).toMatch(/ \.panel-header-identity$| \.composer-title$/);
    } else if (match[1] === "var(--glyph-island-lift)") {
      expect(rule.selectors).toEqual([`${SCOPE}.precision-content`]);
    } else expect(match[1]).toMatch(/^inset (?:0 -2px 0|2px 0 0) var\(--chrome-accent\)$/);
  }
});

describe("Docked panel headers · the Floating Capsule", () => {
  const DOCKED = ":root[data-glyph] :is(.precision-sidebar-body, .session-outline)";
  const body = (selector: string) => rules.filter(rule => rule.selectors.includes(selector)).map(rule => rule.body).join("\n");
  const declarations = (text: string) => text.split(";").map(part => part.trim()).filter(Boolean);

  it("sets one identity capsule at a docked header's start, on the Focus Capsule's material and edge, in the control height", () => {
    const capsule = body(`${DOCKED} .panel-header-identity`);
    expect(body(":root[data-glyph] .composer-header .composer-title")).toBe(capsule);
    for (const declaration of [
      "height: var(--glyph-control-md)", "padding: 0 10px 0 8px", "gap: var(--glyph-space-2)", "min-width: 0",
      "border-radius: var(--glyph-radius-round)", "background: var(--shell-capsule, var(--glyph-capsule))",
      "box-shadow: var(--glyph-capsule-edge)",
    ]) expect(declarations(capsule)).toContain(declaration);
    // Compact density takes the smaller control height, and nothing else.
    const compact = body(`:root[data-glyph][data-density="compact"] ${DOCKED.slice(SCOPE.length)} .panel-header-identity`);
    expect(declarations(compact)).toEqual(["height: var(--glyph-control-sm)"]);
    expect(body(`:root[data-glyph][data-density="compact"] .composer-header .composer-title`)).toBe(compact);
    // The glyph alone on the icon scale in the identity hue (PanelHeader.css), the title in full ink.
    expect(declarations(body(`${DOCKED} .panel-header-icon`))).toEqual(["width: var(--glyph-icon-md)", "height: var(--glyph-icon-md)", "border-radius: 0", "background: none"]);
    const title = declarations(body(`${DOCKED} .panel-header-title`));
    for (const declaration of ["color: var(--glyph-text)", "font-size: var(--glyph-type-small)", "font-weight: var(--glyph-weight-strong)"]) expect(title).toContain(declaration);
    // A view's header starts its capsule the capsule's own 8px before the rows' icon column (8px + inset).
    expect(declarations(body(`${SCOPE}.precision-sidebar-body .panel-header`))).toEqual(["padding-left: var(--glyph-side-row-pad-inline)"]);
    // Forced colours keep an outline where the fill and edge drop out.
    expect(css).toMatch(/@media \(forced-colors: active\) \{[^}]*\.composer-title,[^}]*\.panel-header-identity \{\s*border: 1px solid CanvasText;/);
  });

  it("gives the capsule to docked panels only: the header row keeps no band, and no rule hides the icon the capsule now carries", () => {
    const capsules = rules.filter(rule => /var\(--glyph-capsule-edge\)/.test(rule.body)).flatMap(rule => rule.selectors);
    expect(capsules).toEqual([":root[data-glyph] .composer-header .composer-title", `${DOCKED} .panel-header-identity`]);
    // Sheets (dialogs over a view) portal beside the views' body, so they keep their plain title.
    expect(readFileSync(new URL("./SidebarHost.css", import.meta.url), "utf8")).toContain(".precision-sidebar-panel :is(.sidebar-sheet, .sidebar-sheet-panel) .panel-header-icon { display: none; }");
    for (const rule of rules) if (rule.selectors.some(selector => selector.includes(".panel-header-icon"))) expect(rule.body).not.toMatch(/display:\s*none/);
    const row = declarations(body(`${SCOPE}.precision-sidebar-panel .panel-header`));
    expect(row).toContain("border-bottom: 0");
    expect(row).toContain("background: transparent");
    expect(row).toContain("min-height: calc(var(--glyph-control-md) + 6px)");
  });

  it("never lifts a docked capsule: the lift belongs to the floating Focus Capsule and the rail card", () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const path of [
      "./GlyphCarbonShell.css", "./SidebarHost.css", "./PanelHeader.css", "./Precision.css", "./WorkspaceDock.css", "./ContextPanel.css",
      "../outline/SessionOutline.css", "../terminal/TerminalAiComposer.css", "../terminal/GlyphAskCarbon.css",
    ]) expect(read(path), path).not.toContain("--glyph-capsule-lift");
    expect(read("./FocusBar.css")).toContain("box-shadow: var(--glyph-capsule-edge), var(--glyph-capsule-lift);");
  });
});

it("gives the Focus Mode tab bar on macOS the title bar's traffic-light inset", () => {
  const inset = (selector: string) => rules.find(rule => rule.selectors.includes(selector))?.body.match(/padding-left:\s*(\d+)px/)?.[1];
  expect(Number(inset(`${SCOPE}.husk-app-header-mac`))).toBeGreaterThanOrEqual(78);
  expect(inset(`${SCOPE}.husk-tab-bar.husk-tab-bar-focus-mac`)).toBe(inset(`${SCOPE}.husk-app-header-mac`));
});

it("drops the Tab Navigator from the Focus Capsule in Focus Mode, just under the pill, and holds it hidden once it has risen", () => {
  const body = (selector: string) => rules.find(rule => rule.selectors.includes(`${SCOPE}${selector}`))?.body ?? "";
  const anchored = body(".launcher-palette.launcher-palette-anchored");
  expect(anchored).toMatch(/top:\s*calc\(2 \* var\(--glyph-capsule-inset\) \+ var\(--glyph-capsule-size\) \+ \d+px\);/);
  expect(anchored).toMatch(/transform-origin:\s*50% 0;/);
  expect(body('.launcher-palette.launcher-palette-anchored[data-state="open"]')).toMatch(/animation:\s*glyph-capsule-drop /);
  const closed = body('.launcher-palette.launcher-palette-anchored[data-state="closed"]');
  expect(closed).toMatch(/animation:\s*glyph-capsule-rise /);
  // Without a fill mode, the end state must already be hidden, or it flashes back before unmounting.
  expect(closed).toMatch(/opacity:\s*0;/);
});

it("lets a shown wallpaper through the workspace fills, in the dark themes only", () => {
  const through = rules.filter((rule) => rule.selectors.some((selector) => selector.includes(".precision-app[data-wallpaper]")));
  expect(through.flatMap((rule) => rule.selectors)).toEqual([
    ":root[data-glyph] .precision-app[data-wallpaper] .precision-workspace",
    ":root[data-glyph] .precision-app[data-wallpaper] .precision-content",
  ]);
  expect(through[0].body.trim()).toBe("background: transparent;");
  // The flag is set only while an image is shown in a dark theme, so Light keeps its opaque canvas.
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  expect(app).toMatch(/className="precision-app[^"]*"[^>]*data-wallpaper=\{bgDataUrl && appearance\.theme === "dark" \? "" : undefined\}/);
});

it("parts the rail, the sidebar, the well and the contextual panel by one shell gap, with one corner and a hairline only where tones meet", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const precision = read("./Precision.css");
  const host = read("./SidebarHost.css");
  const outline = read("../outline/SessionOutline.css");
  const focus = read("./FocusBar.css");
  // One gap: the surface gap, 4px between surfaces in a narrow window.
  expect(precision).toMatch(/\.precision-workspace \{\s*--shell-gap: var\(--glyph-surface-gap, 8px\);/);
  expect(precision).toMatch(/@media \(max-width: 900px\) \{\s*\.precision-workspace \{ --shell-gap: var\(--glyph-space-1, 4px\); \}/);
  // After the rail card, as the sidebar's seam, and between the well and the contextual panel.
  expect(host).toContain(".precision-sidebar-region > .sidebar-rail { margin-inline-end: var(--shell-gap, var(--glyph-surface-gap)); }");
  expect(host).toMatch(/\.precision-sidebar-resize \{\s*flex: 0 0 var\(--shell-gap, var\(--glyph-surface-gap\)\);\s*width: var\(--shell-gap, var\(--glyph-surface-gap\)\);[^}]*background: transparent;/);
  expect(host).not.toMatch(/pitch-black"\] \.precision-sidebar-resize/);
  expect(host).toMatch(/\.is-compact \.precision-sidebar-panel \{[^}]*left: calc\(var\(--sidebar-rail-edge\) \+ var\(--shell-gap, var\(--glyph-surface-gap\)\)\);/);
  expect(precision).toMatch(/\.precision-workspace \.workflow-workspace-content \{\s*column-gap: var\(--shell-gap\);\s*padding-inline-end: var\(--glyph-surface-gap, 8px\);\s*\}/);
  // The Ask dock keeps the gap on its inner side (chatWidth.ts reserves it), none over the row.
  expect(precision).toMatch(/\.precision-surface-row > \.composer-dock-side \{[^}]*margin-inline: var\(--shell-gap, var\(--glyph-surface-gap, 8px\)\) 0;/);
  expect(precision).toMatch(/\.precision-surface-row > \.composer-dock-left \{[^}]*margin-inline: 0 var\(--shell-gap, var\(--glyph-surface-gap, 8px\)\);/);
  expect(precision).toMatch(/\.composer-dock-side\.composer-dock-overlay \{[^}]*margin: 0;/);
  expect(outline).toMatch(/\.session-outline-resize \{[^}]*left: calc\(-1 \* \(var\(--shell-gap, var\(--glyph-space-2\)\) \+ var\(--glyph-border-width\)\)\);[^}]*width: var\(--shell-gap/);
  // The well keeps no margin of its own, only its corner and (where needed) its edge.
  const well = rules.find((rule) => rule.selectors.includes(`${SCOPE}.precision-content`))!.body;
  expect(well).toMatch(/margin: 0;[\s\S]*border: var\(--glyph-border-width\) solid var\(--shell-well-edge, transparent\);[\s\S]*border-radius: var\(--glyph-island-radius\);/);
  // One corner family: the sidebar and contextual panels take the well's, with the same border and lift.
  for (const panel of [host.match(/\n\.precision-sidebar-panel \{([^}]*)\}/)![1], outline.match(/\n\.session-outline \{([^}]*)\}/)![1]]) {
    expect(panel).toContain("border-radius: var(--glyph-island-radius);");
    expect(panel).toMatch(/border: var\(--glyph-border-width(?:, 1px)?\) solid var\(--shell-edge, var\(--glyph-edge-faint\)\);/);
    expect(panel).toContain("box-shadow: var(--glyph-island-lift);");
  }
  // The hairlines: faint where a panel meets the chrome, none on Carbon's and
  // Graphite's well (its canvas differs), firmer where the tones are one.
  expect(precision).toMatch(/--shell-edge: var\(--glyph-edge-faint\);\s*--shell-well-edge: transparent;/);
  expect(precision).toMatch(/:root\[data-glyph="pitch-black"\] \.precision-workspace \{\s*--shell-edge: var\(--glyph-edge\);\s*--shell-well-edge: var\(--glyph-edge\);/);
  expect(precision).toMatch(/:root\[data-glyph="light"\] \.precision-workspace \{\s*--shell-edge: var\(--glyph-edge\);\s*--shell-well-edge: var\(--glyph-edge-faint\);/);
  const shell = precision.slice(precision.indexOf(".precision-workspace {"), precision.indexOf(".precision-settings-layer"));
  expect(shell).not.toMatch(/#[0-9a-fA-F]{3,8}\b|box-shadow/);
  // Focus Mode's canvas runs to the window's edges.
  expect(precision).toContain(".precision-app[data-focus-mode] .precision-workspace .workflow-workspace-content { padding-inline-end: 0; }");
  expect(focus).toMatch(/\.precision-app\[data-focus-mode\] \.precision-content \{\s*margin: 0;\s*border-width: 0;\s*border-radius: 0;/);
});
