import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
describe("Precision utility surfaces", () => {
  it.each(["src/tools-hub/UtilityPanel.css", "src/tools-hub/ToolsHubView.css", "src/tools-hub/ToolsHubDialog.css", "src/plugins/PluginPanel.css", "src/totp/TotpDialog.css"])("keeps %s theme-token based and UI sans-serif", (path) => {
    const css = readFileSync(path, "utf8");
    expect(css).toContain("var(--font-sans)"); expect(css).toContain("var(--muted-foreground)");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i); expect(css).not.toContain("text-shadow");
  });
  it.each(["src/tools-hub/UtilityPanel.css", "src/tools-hub/ToolsHubDialog.css", "src/tools-hub/ToolsHubView.css"])("leaves %s focus to the one shared ring", (path) => {
    // An outside ring restated at the shared rule's specificity won by load
    // order and could be clipped by the scrolling utility body.
    const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/:focus-visible[^{]*\{[^}]*outline/);
  });
  it("marks the open Dev Tools mode as the shared selected row, without an accent key", () => {
    const css = readFileSync("src/tools-hub/UtilityPanel.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const pressed = css.match(/\.dev-tools-modes button\[aria-pressed=true\] \{([^}]*)\}/)![1];
    expect(pressed).toContain("background: var(--glyph-side-row-selected, var(--muted));");
    expect(pressed).toContain("color: var(--glyph-side-row-selected-ink, var(--foreground));");
    expect(pressed).not.toMatch(/box-shadow|border-left/);
    // Without its fill, forced colours keep it marked, beneath the focus ring.
    expect(css).toMatch(/@media \(forced-colors: active\) \{\s*:where\(\.dev-tools-modes button\[aria-pressed=true\]\) \{ outline: 1px solid Highlight;/);
  });
  it("keeps utilities scrollable and readable without card glows", () => {
    const css = readFileSync("src/tools-hub/UtilityPanel.css", "utf8");
    expect(css).toContain("scrollbar-width: thin"); expect(css).toContain("overscroll-behavior: contain");
    expect(css).toContain("font: var(--glyph-type-small, 12px)/1.6 var(--font-mono)"); expect(css).toContain("var(--glyph-status-success, var(--status-success))");
    expect(css).not.toContain("text-shadow"); expect(css).not.toMatch(/box-shadow:\s*0\s+0/);
  });
  it.each(["src/tools-hub/UtilityPanel.css", "src/tools-hub/ToolsHubDialog.css"])("sets %s on the shared type scale and status tokens", (path) => {
    const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    // Sizes come from the scale (meta 11, small 12), never literal or off-scale.
    expect(css).not.toMatch(/font(?:-size)?:\s*(?:\d+(?:\.\d+)?px)/);
    expect(css).not.toMatch(/\b1[01]\.5px\b/);
    // Danger and success speak the shared status colours, with --destructive only as a fallback.
    expect(css.replace(/var\(--glyph-status-danger, var\(--destructive\)\)/g, "")).not.toContain("--destructive");
  });
  it("bounds authenticator dialogs in narrow and short viewports", () => {
    const css = readFileSync("src/totp/TotpDialog.css", "utf8");
    expect(css).toContain("width: min(420px, calc(100vw - 24px))"); expect(css).toContain("max-height: calc(88dvh - 16px)");
    expect(css).toContain("max-height: calc(100dvh - 56px)"); expect(css).toContain("scrollbar-width: thin");
  });
  it("draws authenticator search focus on its capsule without a second inner rectangle", () => {
    const css = readFileSync("src/totp/TotpDialog.css", "utf8");
    // The capsule is a field surface (glyph.css data-field); the shared ring covers the rest.
    expect(readFileSync("src/totp/TotpDialog.tsx", "utf8")).toContain("<div className={PALETTE_CAPSULE} data-field=\"\">");
    expect(css).not.toMatch(/:focus-visible/);
  });
});
