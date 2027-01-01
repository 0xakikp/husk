import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("keeps Files search and parent-folder actions compact without shrinking icons", () => {
  const css = readFileSync(new URL("./FileExplorer.css", import.meta.url), "utf8");
  const rule = css.match(/\.files-search-modes \.files-search-close, \.files-parent-action \{([^}]+)\}/)?.[1] ?? "";
  for (const geometry of ["box-sizing:border-box", "width:28px", "height:28px", "flex:0 0 28px", "padding:0"]) {
    expect(rule).toContain(geometry);
  }
  expect(css).toContain(".files-search-close > svg, .files-parent-action > svg { width:16px; height:16px; flex:0 0 16px;");
});

it("sets the Files search modes in the small type at the medium weight, as the Command Center's filters", () => {
  const css = readFileSync(new URL("./FileExplorer.css", import.meta.url), "utf8");
  const rule = css.match(/\.files-search-modes button:not\(\.files-search-close\) \{([^}]+)\}/)?.[1] ?? "";
  expect(rule).toContain("font:var(--glyph-weight-medium, 500) var(--glyph-type-small, 12px)/1.2 var(--font-sans);");
  expect(css).not.toContain("11.5px");
});

it("fits 28px tab actions inside the existing compact 32px bar", () => {
  const css = readFileSync(new URL("../shell/TabBar.css", import.meta.url), "utf8");
  expect(css).toContain("height: 32px");
  for (const selector of [".husk-tab-chip .husk-tab-close", ".husk-tab-bar .husk-tab-new"]) {
    const rule = css.slice(css.indexOf(`${selector} {`)).split("}")[0];
    for (const geometry of ["box-sizing: border-box", "width: 28px", "height: 28px", "flex: 0 0 28px", "padding: 0"]) {
      expect(rule).toContain(geometry);
    }
  }
  expect(css).toContain(".husk-tab-bar .husk-tab-new > svg { flex: 0 0 16px; width: 16px; height: 16px;");
  expect(css).toContain("margin-bottom: 0");
});
