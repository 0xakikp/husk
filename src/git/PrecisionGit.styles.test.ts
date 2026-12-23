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

it("keeps a long line of review evidence inside the sidebar", () => {
  /* A grid item keeps min-width:auto, so an auto column let one long evidence line
     (white-space:pre) widen its card past the sidebar. Found natively, PHASE10B §6. */
  expect(css("RepositoryActions")).toMatch(/\.git-ai-findings \{[^}]*grid-template-columns:minmax\(0,1fr\)/);
  expect(css("RepositoryActions")).toMatch(/\.git-ai-evidence \{[^}]*overflow-x:auto/);
});
