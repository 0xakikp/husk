// One search-input language: the floating search dialog (Command Center and
// Recall) and the inline field used by conversation, Settings, file and
// Tailscale search, plus the sidebar-row material shared by the tool sidebars.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const glyph = read("./glyph.css");

it("draws the search row, results and footer on one anchored floating surface", () => {
  const css = read("../components/SearchDialog.css");
  const rule = (selector: string) => css.slice(css.indexOf(`\n${selector} {`), css.indexOf("}", css.indexOf(`\n${selector} {`)) + 1);
  const frame = rule(".search-dialog");
  // The top edge is fixed, so the search row stays put as results change height.
  expect(frame).toContain("--search-top: clamp(64px, 14dvh, 160px)");
  expect(frame).toContain("width: min(600px, calc(100vw - 24px))");
  expect(frame).toContain("max-height: min(66dvh, 640px, calc(100dvh - var(--search-top) - 12px))");
  expect(frame).toContain("background: var(--glyph-search-surface, var(--bg))");
  expect(frame).toContain("box-shadow: var(--glyph-shadow-dialog)");
  expect(frame).not.toMatch(/\n\s*height:/);
  // The parts are divided by hairlines; none is a card of its own.
  for (const part of [".search-dialog-header", ".search-dialog-body", ".search-dialog-footer"]) expect(rule(part), part).not.toMatch(/border-radius|box-shadow|background/);
  // The dim is flat colour: a full-window blur is expensive while terminals stream.
  expect(css).not.toContain("backdrop-filter");
});

it("keeps the footer on a short window, also under the Focus Capsule's own offset", () => {
  const css = read("../components/SearchDialog.css");
  const short = css.slice(css.indexOf("@media (max-height: 520px)"), css.indexOf("@media (pointer: coarse)"));
  // The anchored palette overrides --search-top, so the height is measured from it.
  expect(short).toContain("--search-top: 12px; max-height: calc(100dvh - var(--search-top) - 12px)");
});

it("ends result rows in the same place whether or not the list scrolls", () => {
  const css = read("../components/SearchDialog.css");
  // The list's own scrollbar lane is always there and is the end padding. WebKit
  // sizes an idle stable gutter for the platform's wider scrollbar instead.
  expect(css).toMatch(/\.term-hist-list\) \{\s*--glyph-scroll-gutter: 8px;\s*padding-inline: calc\([^;]+\) var\(--search-list-end, 0px\);/);
  expect(css).not.toMatch(/^\s*scrollbar-gutter:/m);
  const palette = read("../command-palette/CommandPalette.css"), recall = read("../TerminalHistory.css");
  expect(palette).toMatch(/\.launcher-palette \[data-slot="command-list"\] \{[^}]*overflow-y: scroll;/);
  expect(recall).toMatch(/\n\.term-hist-list \{[^}]*overflow: hidden scroll;/);
  // A list whose parent scrolls has no lane, so it pads its own end.
  expect(palette).toMatch(/overflow: visible;\s*--search-list-end: calc\(/);
  expect(recall).toMatch(/\.term-hist-recall ~ \.term-hist-list \{ --search-list-end: calc\([^}]*overflow: visible; \}/);
});

it("shows focus once inside the search row and marks a selected row with its surface alone", () => {
  const css = read("../components/SearchDialog.css");
  expect(css).toMatch(/\.search-dialog-header:has\(\.search-dialog-input:focus\) \{\s*border-bottom-color:/);
  expect(css).toMatch(/\.search-dialog-header:has\(\.search-dialog-input:focus\) \.search-dialog-icon \{ color: var\(--glyph-icon-strong\)/);
  expect(css).toMatch(/\.search-dialog-row\[aria-selected="true"\] \{\s*background: var\(--glyph-search-row-selected\)/);
  expect(css).not.toContain("::before {");
  const forced = css.slice(css.indexOf("@media (forced-colors: active)"));
  expect(forced).toContain("border-bottom: 2px solid Highlight");
  expect(forced).toMatch(/\.search-dialog-row\[aria-selected="true"\] \{ outline: 2px solid Highlight/);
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
