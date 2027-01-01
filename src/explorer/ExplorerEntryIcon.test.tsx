import { existsSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ExplorerEntryIcon, explorerEntryKind } from "./ExplorerEntryIcon";

it.each([
  ["App.tsx", "code"], ["Main.RS", "code"], ["src/styles.css", "code"],
  ["package.json", "data"], ["pnpm-lock.yaml", "data"], ["Cargo.lock", "data"],
  [".env.local", "config"], [".gitignore", "config"], ["vite.config.ts", "config"],
  ["Dockerfile", "config"], ["Cargo.toml", "config"],
  ["README.md", "document"], ["LICENSE", "document"], ["notes.txt", "document"],
  ["image.SVG", "image"], ["archive.unknown", "file"], ["", "file"],
] as const)("identifies %s by shape as %s", (name, kind) => {
  expect(explorerEntryKind(name)).toBe(kind);
});

it("keeps decorative outline artwork and exposes the colored alternative without changing filenames", () => {
  for (const name of ["App.tsx", "package.json", ".env", "README.md", "logo.png", "unknown"]) {
    const markup = renderToStaticMarkup(<ExplorerEntryIcon name={name} />);
    expect(markup).toContain('<svg');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('focusable="false"');
    expect(markup).toContain('stroke="currentColor"');
    expect(markup).not.toContain("<img");
    expect(markup).toContain('class="explorer-entry-outline"');
    expect(markup).toContain('class="explorer-entry-color"');
    expect(markup).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  }
});

it("keeps both outline and colored open/closed folder states distinct", () => {
  const closed = renderToStaticMarkup(<ExplorerEntryIcon name="src" directory />);
  const open = renderToStaticMarkup(<ExplorerEntryIcon name="src" directory expanded />);
  expect(closed).toContain('data-entry-icon="folder"');
  expect(open).toContain('data-entry-icon="folder-open"');
  expect(closed).toContain("/icons/folder-src.svg");
  expect(open).toContain("/icons/folder-src-open.svg");
  expect(open).not.toBe(closed);
});

it.each([
  ["index.ts", "typescript.svg"],
  ["scripts/build.js", "javascript.svg"],
  ["App.tsx", "react.svg"],
  ["App.JSX", "react.svg"],
  ["C:\\work\\atlas\\index.ts", "typescript.svg"],
  ["C:\\work\\atlas\\App.tsx", "react.svg"],
  ["archive.husk-unknown-extension", "file.svg"],
  ["", "file.svg"],
])("resolves %s to the bundled %s artwork", (name, artwork) => {
  const markup = renderToStaticMarkup(<ExplorerEntryIcon name={name} />);
  expect(markup).toContain(`/icons/${artwork}`);
  expect(existsSync(new URL(`../../public/icons/${artwork}`, import.meta.url))).toBe(true);
});

it.each(["/workspace/src/", "C:\\workspace\\src\\"])("resolves folder paths safely: %s", name => {
  const closed = renderToStaticMarkup(<ExplorerEntryIcon name={name} directory />);
  const open = renderToStaticMarkup(<ExplorerEntryIcon name={name} directory expanded />);
  expect(closed).toContain("/icons/folder-src.svg");
  expect(open).toContain("/icons/folder-src-open.svg");
});

it("falls back to bundled generic folder artwork for unrecognized folders", () => {
  const closed = renderToStaticMarkup(<ExplorerEntryIcon name="unknown-husk-folder" directory />);
  const open = renderToStaticMarkup(<ExplorerEntryIcon name="unknown-husk-folder" directory expanded />);
  expect(closed).toContain("/icons/folder.svg");
  expect(open).toContain("/icons/folder-open.svg");
});

it("limits colored artwork to Pitch Black and preserves forced-color outline visibility", () => {
  const css = readFileSync(new URL("./ExplorerEntryIcon.css", import.meta.url), "utf8");
  expect(css).toContain(".explorer-entry-outline { display: block; }");
  expect(css).toContain(".explorer-entry-color { display: none; }");
  const imageRule = css.match(/([^{}]+)\{[^{}]*background: var\(--explorer-colored-icon\)[^{}]*\}/);
  expect(imageRule?.[1].trim()).toBe(':root[data-theme="dark"][data-dark-theme="pitch-black"] .explorer-entry-color');
  expect(css).toContain("@media (forced-colors: active)");
  expect(css).not.toMatch(/box-shadow|drop-shadow|animation:/);
  expect(css).not.toContain("files-entry-name");
});

it("draws Pitch Black's folders as outlines in the Files hue, and every icon as an outline in Monochrome", () => {
  const css = readFileSync(new URL("./ExplorerEntryIcon.css", import.meta.url), "utf8");
  const rule = (property: string) => css.match(new RegExp(`([^{}]+)\\{\\s*display: ${property};\\s*\\}`, "g")) ?? [];
  const outlines = rule("block").join("\n");
  const artwork = rule("none").join("\n");
  for (const text of [outlines, artwork]) {
    expect(text).toContain(':root[data-theme="dark"][data-dark-theme="pitch-black"] .explorer-entry-icon:is([data-entry-icon="folder"], [data-entry-icon="folder-open"])');
    expect(text).toContain(':root[data-theme="dark"][data-dark-theme="pitch-black"][data-icons="mono"]');
  }
  // The folder colour itself is the sidebar's (SidebarHost.css): the neutral folder silver, the same in every appearance.
  const host = readFileSync(new URL("../shell/SidebarHost.css", import.meta.url), "utf8");
  expect(host).toContain('.precision-sidebar-panel .explorer-entry-icon:where([data-entry-icon="folder"], [data-entry-icon="folder-open"]) {\n  color: var(--glyph-icon-folder');
});

it("draws a 14px icon beside tab labels from the same box, artwork included", () => {
  const small = renderToStaticMarkup(<ExplorerEntryIcon name="index.ts" size={14} />);
  expect(small).toContain("--explorer-entry-size:14px");
  expect(small).toContain('width="14"');
  const row = renderToStaticMarkup(<ExplorerEntryIcon name="index.ts" />);
  expect(row).not.toContain("--explorer-entry-size");
  expect(row).toContain('width="16"');
  const css = readFileSync(new URL("./ExplorerEntryIcon.css", import.meta.url), "utf8");
  expect(css.match(/var\(--explorer-entry-size, 16px\)/g)).toHaveLength(5);
});
