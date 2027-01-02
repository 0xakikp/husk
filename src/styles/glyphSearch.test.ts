// One search-input language: the floating search islands (Command Center and
// Recall) and the inline field used by conversation, Settings, file and
// Tailscale search, plus the sidebar-row material shared by the tool sidebars.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const glyph = read("./glyph.css");

it("keeps the search field anchored and gives both surfaces the full dialog width", () => {
  const css = read("../components/SearchIslands.css");
  const frame = css.match(/\.search-islands \{([^}]+)\}/)?.[1];
  expect(frame).toContain("width: min(600px, calc(100vw - 24px))");
  expect(frame).toContain("max-height: min(640px, calc(100dvh - var(--search-top) - 12px))");
  expect(frame).toContain("background: transparent;");
  expect(frame).toContain("box-shadow: none;");
  expect(css).toMatch(/\.search-islands-layout \{[^}]*gap: 7px/);
  expect(css).toMatch(/\.search-islands-field, \.search-islands-results \{[^}]*width: 100%/);
  expect(css).toContain(".search-islands-field:has(.search-islands-input:focus)");
});

it("defines one inline search field that keeps the shared focus ring", () => {
  const field = glyph.slice(glyph.indexOf("[data-glyph] .glyph-search-input {"));
  expect(field).toMatch(/^[^}]*height: var\(--glyph-search-inline\);[^}]*border-radius: var\(--glyph-radius-md\);[^}]*background: var\(--glyph-field\);[^}]*box-shadow: var\(--glyph-field-edge\);/);
  // Not a data-field: the input draws the shared inset ring on its own corners.
  expect(glyph).not.toMatch(/\.glyph-search-input[^{]*:focus/);
  expect(glyph).toContain("[data-glyph] .glyph-search-icon ~ .glyph-search-input { padding-inline-start: 34px; }");
});

it("sizes search and sidebar rows for both densities", () => {
  expect(glyph).toMatch(/:root \{\s*--glyph-search-radius: var\(--glyph-radius-xl\);[^}]*--glyph-search-inline: 32px;/);
  expect(glyph).toMatch(/:root\[data-density="compact"\] \{\s*--glyph-search-pad: 14px;[^}]*--glyph-search-inline: 28px;/);
  // The tree's corner, so every sidebar row shares it.
  expect(glyph).toMatch(/:root \{\s*--glyph-side-row-radius: var\(--glyph-radius-sm\);\s*--glyph-side-row-pad-block: 6px;/);
  expect(glyph).toMatch(/:root\[data-density="compact"\] \{\s*--glyph-side-row-pad-block: 4px;/);
});

it("gives sidebar rows the pointer's shared hover tone and one selection, black-based on Pitch Black", () => {
  expect(glyph).toMatch(/\[data-glyph\] \{\s*--glyph-side-row-hover: var\(--row-hover-fill, [^;]+\);\s*--glyph-side-row-selected: var\(--glyph-selection\);/);
  expect(glyph).toContain('[data-glyph="pitch-black"] { --glyph-side-row-selected: var(--pitch-selection, var(--glyph-selection)); }');
  expect(read("./appearanceThemes.css")).toMatch(/--pitch-selection: color-mix\(in srgb, var\(--chrome-accent\) 8%, var\(--bg\)\);/);
});

it("puts conversation, Settings, file and Tailscale search on the shared field", () => {
  expect(read("../explorer/FilesSearch.tsx")).toContain('className="glyph-search-input"');
  expect(read("../settings/SettingsPage.tsx")).toContain('className="settings-search-input glyph-search-input"');
  const ai = read("../ai/AiTabPanel.css");
  expect(ai).toMatch(/\.ai-session-search input \{[^}]*height: var\(--glyph-search-inline, 32px\);[^}]*border-radius: var\(--glyph-radius-md\);[^}]*background: var\(--glyph-field, var\(--muted\)\);/);
  const tailscale = read("../tailscale/tailscale.css");
  expect(tailscale).toMatch(/\.tailscale-search \{[^}]*height: var\(--glyph-search-inline, 32px\);[^}]*border-radius: var\(--glyph-radius-md\);[^}]*background: var\(--glyph-field, var\(--background\)\);/);
  for (const source of [ai, tailscale]) expect(source).not.toMatch(/search[^{}]*:focus[^{]*\{[^}]*outline: none/);
});

it("gives the Tailscale and pod-log searches the shared field with its glyph", () => {
  for (const path of ["../tailscale/TailscaleView.tsx", "../kubernetes/PodDetailPanel.tsx"]) {
    const view = read(path);
    const field = view.slice(view.indexOf('<div className="glyph-search'), view.indexOf("</div>", view.indexOf('<div className="glyph-search')));
    expect(field, path).toMatch(/<HugeiconsIcon icon=\{Search01Icon\} size=\{16\}[^>]*className="glyph-search-icon" aria-hidden="true" \/>/);
    expect(field, path).toMatch(/<input[\s\S]*?className="[^"]*glyph-search-input"/);
  }
  // The pod-log field is no longer a one-off bordered box.
  expect(read("../kubernetes/PodDetailPanel.tsx")).not.toContain("h-7 rounded border border-border/40 bg-muted/20 px-2 text-[12px]");
});

it("gives Docker, Kubernetes and Tailscale rows the shared row material", () => {
  for (const [path, selector] of [["../docker/docker.css", ".docker-resource-row"], ["../kubernetes/kubernetes.css", ".k8s-browse-row"], ["../tailscale/tailscale.css", ".tailscale-device-row"]]) {
    const source = read(path);
    expect(source, path).toMatch(new RegExp(`\\${selector} \\{[^}]*border-radius: var\\(--glyph-side-row-radius`));
    expect(source, path).toMatch(new RegExp(`\\${selector}:hover[^{]*\\{[^}]*var\\(--glyph-side-row-hover`));
  }
});
