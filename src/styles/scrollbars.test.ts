import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

function read(relative: string) {
  return readFileSync(new URL(relative, import.meta.url), "utf8");
}

it("keeps native scrollbar paint scoped to app-owned scroll regions", () => {
  const shared = read("./scrollbars.css");
  const entry = read("../main.tsx");
  expect(entry).toContain('import "./styles/scrollbars.css"');
  const ports = shared.match(/:root\[data-glyph\] :is\(([\s\S]*?)\) \{/);
  expect(ports).not.toBeNull();
  for (const port of [".files-tree", ".composer-messages", ".k8s-body", ".working-set-groups", ".husk-modal-body"]) {
    expect(ports![1]).toContain(port);
  }
  expect(ports![1]).not.toMatch(/monaco|xterm|textarea|\*/);
  for (const legacy of [read("./tailwind.css"), read("../App.css")]) {
    expect(legacy).not.toMatch(/(?:^|\n)(?:html \*)?::-webkit-scrollbar\s*\{/);
  }
});

it("expands paint inside a fixed gutter and retains platform accessibility overrides", () => {
  const css = read("./scrollbars.css");
  expect(css).toContain("--glyph-scroll-width: 4px;");
  expect(css).toContain("--glyph-scroll-width-hover: 8px;");
  expect(css).toContain("--glyph-scroll-gutter: 12px;");
  expect(css).toMatch(/&::-webkit-scrollbar \{[^}]*width: var\(--glyph-scroll-gutter\)/);
  expect(css).toMatch(/&::-webkit-scrollbar-thumb:hover[^}]+border-width: calc\(\(var\(--glyph-scroll-gutter\) - var\(--glyph-scroll-width-hover\)\)/);
  expect(css).toMatch(/@media \(forced-colors: active\) \{\s*scrollbar-color: auto;\s*scrollbar-width: auto;/);
  expect(css).toMatch(/@media \(prefers-contrast: more\)[\s\S]*?--glyph-scroll-width: 8px;/);
});
