import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const css = (name: string) => readFileSync(new URL(`./${name}.css`, import.meta.url), "utf8");

it("keeps compact Git icon controls legible with 28px padded-reset targets", () => {
  const source = css("SourceControlPanel");
  for (const selector of [".git-icon-button", ".git-file-action", ".git-more > summary"]) {
    const block = source.slice(source.indexOf(`${selector} {`)).split("}")[0];
    expect(block).toContain("width:28px"); expect(block).toContain("height:28px"); expect(block).toContain("padding:0");
  }
  expect(source).toContain(".git-icon-button svg { width:16px; height:16px;");
  expect(css("RepositoryActions")).toMatch(/\.git-repository-actions > header > button \{[^}]*width:28px; height:28px; padding:0/);
  expect(css("GitReviewPanel")).toMatch(/\.git-review-patch > header button \{[^}]*width:28px; height:28px; padding:0/);
});

it("uses readable sans chrome without changing monospace patches", () => {
  for (const name of ["SourceControlPanel", "GitReviewPanel", "RepositoryActions", "GitAuxPanels", "GitDiffView"]) {
    const source = css(name);
    expect(source.split("}")[0]).toContain("var(--font-sans)");
    expect(source.split("}")[0]).toMatch(/(?:font-size:\s*12px|font:12px)/);
    expect(source).not.toMatch(/font-size:\s*(?:8|9|10)(?:\.\d+)?px/);
  }
  expect(css("GitDiffView")).toMatch(/\.git-diff-code pre\s*\{[^}]*font: 12px\/1\.65 var\(--font-mono\)/);
  expect(css("SourceControlPanel")).toMatch(/\.git-diff > pre\s*\{[^}]*font-family:var\(--font-mono\)/);
  expect(css("GitReviewPanel")).toMatch(/\.git-review-patch > pre\s*\{[^}]*font-family:var\(--font-mono\)/);
});

it("uses neutral theme surfaces for Git menus and expanded diffs", () => {
  const menu = css("SourceControlPanel").match(/\.git-more-items\s*\{([^}]+)\}/)![1];
  expect(menu).toContain("background:var(--popover)");
  expect(menu).toContain("box-shadow:var(--elev-2)");
  expect(menu).toContain("max-width:calc(100vw - 24px)");
  const expanded = css("GitDiffView").match(/\.git-diff-expanded\s*\{([^}]+)\}/)![1];
  expect(expanded).toContain("border: 1px solid var(--border)");
  expect(expanded).toContain("box-shadow: var(--elev-3)");
});

it("gives additions and deletions readable ink on graphite, black and light surfaces", () => {
  const source = css("GitDiffView");
  const light = source.match(/\[data-theme="light"\] \.git-diff-view\s*\{([^}]+)\}/)![1];
  const dark = source.match(/\.git-diff-view\s*\{([^}]+)\}/)![1];
  const rgb = (hex: string) => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
  const luminance = (values: number[]) => values.map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
  for (const [block, surface] of [[dark, "#101317"], [dark, "#000000"], [light, "#fafbfc"]]) {
    for (const token of ["addition", "deletion"]) {
      const ink = rgb(block.match(new RegExp(`--git-${token}: (#[0-9a-f]{6})`))![1]);
      const background = rgb(surface).map((value, index) => value * .92 + ink[index] * .08);
      const values = [luminance(ink), luminance(background)].sort((a, b) => b - a);
      expect((values[0] + .05) / (values[1] + .05), `${token} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(source).toContain("color: var(--git-addition)");
  expect(source).toContain("color: var(--git-deletion)");
  expect(source).not.toContain("opacity: .6");
});

it("loads the shared Git tool styles from every panel that uses them", () => {
  // Each panel is lazy, and any one can be the first opened (10B §6: the AI
  // review opened unstyled because only the other panels imported these).
  for (const name of ["RepositoryActions", "CheckpointsPanel", "WorktreesPanel", "AiReviewPanel"]) {
    const source = readFileSync(new URL(`./${name}.tsx`, import.meta.url), "utf8");
    expect(source, name).toContain("git-repository-actions");
    expect(source, name).toMatch(/^import "\.\/RepositoryActions\.css";$/m);
  }
});

it("draws a changes row as the Working set's: shared row padding, a 14px file icon, a fixed status column", () => {
  const source = css("SourceControlPanel");
  const block = (selector: string) => {
    const start = source.indexOf(`\n${selector} {`);
    expect(start, `Missing CSS rule: ${selector}`).toBeGreaterThanOrEqual(0);
    return source.slice(start, source.indexOf("}", start) + 1);
  };
  expect(block(".git-file-name")).toContain("padding:0 var(--glyph-side-row-pad-inline, 8px)");
  expect(block(".git-file-name")).toContain("font-size:var(--glyph-type-row, 13px)");
  expect(block(".git-file-name > .explorer-entry-icon, .git-folder-head > .explorer-entry-icon")).toContain("width:14px; height:14px");
  expect(block(".git-files")).toContain("calc(var(--git-pad) - var(--glyph-side-row-pad-inline, 8px))");
  // The status letter stands in one 16px column, centred, as .working-set-git does.
  const status = block(".git-file-status");
  expect(status).toContain("flex:0 0 16px");
  expect(status).toContain("margin-inline-start:auto");
  expect(status).toContain("text-align:center");
  expect(status).toContain("font:var(--glyph-weight-strong, 600) var(--glyph-type-meta, 11px)/1 var(--font-sans)");
  for (const [code, token] of [["M", "modified"], ["!", "conflict"]]) expect(block(`.git-file-status[data-code="${code}"]`)).toBe(`\n.git-file-status[data-code="${code}"] { color:var(--glyph-git-${token}); }`);
  // Section headings in the panel: meta strong, as every sidebar's.
  expect(block(".git-file-group > header")).toContain("font-size:var(--glyph-type-meta, 11px); font-weight:var(--glyph-weight-strong, 600)");
  expect(block(".git-folder-head")).toContain("font-size:var(--glyph-type-row, 13px)");
});

it("gives Source Control's identity glyphs the feature's hue and keeps Git colours for status", () => {
  const source = css("SourceControlPanel");
  for (const selector of [".git-repo-name svg", ".git-branch > svg", ".git-identity-toggle > svg", ".git-repositories .git-file-name svg"]) {
    expect(source, selector).toMatch(new RegExp(`\\n${selector.replace(/[.>*+?^${}()|[\]\\]/g, "\\$&")} \\{[^}]*color:var\\(--glyph-hue-scm, var\\(--git-secondary\\)\\)`));
  }
  expect(css("PullRequests")).toMatch(/\.pr-heading \{[^}]*color: var\(--glyph-hue-scm, var\(--pr-quiet\)\)/);
  expect(css("PullRequests")).toMatch(/\.pr-placeholder > svg \{[^}]*color: var\(--glyph-hue-scm, var\(--pr-quiet\)\)/);
  // The hue never leaves a glyph: nothing but color reads a hue token.
  for (const name of ["SourceControlPanel", "PullRequests", "RepositoryActions", "GitReviewPanel", "GitAuxPanels"]) {
    for (const line of css(name).split("\n")) {
      if (line.includes("--glyph-hue-")) expect(line, `${name}: ${line}`).not.toMatch(/(?:background|border|box-shadow|outline)[^;]*--glyph-hue-/);
    }
  }
  // State reads from the status tokens (with the theme's own fallbacks), never the accent.
  const pr = css("PullRequests");
  expect(pr).toContain("--pr-pass: var(--glyph-status-success, var(--status-success))");
  expect(pr).toContain("--pr-fail: var(--glyph-status-danger, var(--status-error))");
  expect(pr).toContain("--pr-warn: var(--glyph-status-warning, var(--glyph-warn))");
  expect(pr).not.toContain("--pr-pass: var(--pr-accent)");
  expect(css("SourceControlPanel")).toMatch(/\.git-worktree-state\[data-state="changed"\]::before \{ background:var\(--glyph-git-modified/);
  expect(css("RepositoryActions")).toMatch(/\.git-checkpoint-status\.is-created \{ color:var\(--glyph-git-added/);
  expect(css("GitReviewPanel")).toMatch(/\.git-check-fail \{ color:var\(--glyph-status-danger/);
});

it("takes type, controls and the focus ring from the shared scale in every Git stylesheet", () => {
  for (const name of ["SourceControlPanel", "PullRequests", "RepositoryActions", "GitReviewPanel", "GitAuxPanels"]) {
    const source = css(name);
    expect(source, name).not.toMatch(/font(?:-size)?:\s*(?:10\.5|11\.5|12\.5|13\.5)px/);
    expect(source, name).not.toMatch(/outline:\s*1px solid/);
    expect(source, name).not.toMatch(/font-weight:\s*(?:550|560)\b/);
  }
  // Only the diff's contrast-checked ink (RepositoryActions evidence, PullRequests merged) keeps a literal.
  for (const name of ["SourceControlPanel", "GitReviewPanel", "GitAuxPanels"]) expect(css(name), name).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  expect(css("RepositoryActions")).toMatch(/\.git-repository-actions button \{[^}]*min-height:var\(--glyph-control-md, 28px\)/);
  expect(css("GitReviewPanel")).toMatch(/\.git-review-panel button \{[^}]*background:var\(--glyph-chip/);
  expect(css("GitAuxPanels")).toMatch(/\.git-aux \.git-aux-action \{[^}]*min-height:var\(--glyph-control-md, 28px\)/);
  expect(css("PullRequests")).toMatch(/\.pr-tabs > button \{[^}]*height: var\(--glyph-control-lg, 32px\)/);
  expect(css("PullRequests")).toMatch(/\.pr-heading h2 \{[^}]*font-size: var\(--glyph-type-small, 12px\); font-weight: var\(--glyph-weight-strong, 600\)/);
  expect(css("RepositoryActions")).toMatch(/\.git-repository-actions > header strong \{[^}]*font-size:var\(--glyph-type-small, 12px\); font-weight:var\(--glyph-weight-strong, 600\)/);
});

it("keeps a long line of review evidence inside the sidebar", () => {
  /* A grid item keeps min-width:auto, so an auto column let one long evidence line
     (white-space:pre) widen its card past the sidebar. Found natively, PHASE10B §6. */
  expect(css("RepositoryActions")).toMatch(/\.git-ai-findings \{[^}]*grid-template-columns:minmax\(0,1fr\)/);
  expect(css("RepositoryActions")).toMatch(/\.git-ai-evidence \{[^}]*overflow-x:auto/);
});
