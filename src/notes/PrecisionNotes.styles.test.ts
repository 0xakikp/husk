import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
const view = read("NotesView.tsx");

it("uses sans note titles and retains monospace only for authored Markdown", () => {
  expect(view).toContain('notes-view box-border flex h-full min-h-0 flex-col font-sans text-[12px]');
  expect(view).not.toMatch(/font-mono text-\[(?:8|9|10|11)px\]/);
  expect(view.match(/<textarea[\s\S]*?\/>/g)).toHaveLength(2);
  for (const editor of view.match(/<textarea[\s\S]*?\/>/g)!) expect(editor).toContain("font-mono");
  expect(view).not.toMatch(/text-\[(?:8|9|10)(?:\.\d+)?px\]/);
});

it("uses theme surfaces in portalled tooltips and sheets, and leaves long content scrollable", () => {
  expect(view).not.toMatch(/bg-zinc|text-zinc|text-slate|hover:text-white|scrollbar-width:none|::-webkit-scrollbar\]:hidden/);
  expect(view).toContain("bg-popover text-popover-foreground");
  expect(view).toContain("shadow-[var(--elev-3)]");
  expect(view).toContain("[scrollbar-width:thin]");
  const menu = read("AiNoteCaptureMenu.css");
  expect(menu).toContain("background: var(--popover)");
  expect(menu).toContain("box-shadow: var(--elev-2)");
  expect(menu).toContain("font-family: var(--font-sans)");
});

it("reveals row actions on hover, keyboard focus and touch without a decorative pulse", () => {
  const css = read("NotesView.css");
  expect(view.match(/notes-item-actions/g)).toHaveLength(3);
  expect(css).toContain(".group:focus-within > .notes-item-actions");
  expect(css).toContain(".notes-item-actions:focus-visible");
  expect(css).toContain("@media (hover: none), (pointer: coarse)");
  expect(css).toContain("opacity: 1");
  expect(view).not.toContain("animate-pulse");
  expect(view).toContain("aria-busy={organizing}");
});

it("prevents native padding and compact rem sizing from shrinking icon controls", () => {
  const css = read("NotesView.css");
  const action = css.match(/\.notes-icon-action\s*\{([^}]+)\}/)![1];
  expect(action).toContain("box-sizing: border-box");
  expect(action).toContain("flex: 0 0 28px");
  expect(action).toContain("width: 28px");
  expect(action).toContain("height: 28px");
  expect(action).toContain("padding: 0");
  expect(css).toMatch(/\.notes-icon-action > svg\s*\{[^}]*flex: 0 0 16px;[^}]*width: 16px;[^}]*height: 16px/);
  expect(css).toMatch(/\.notes-tree-row\s*\{[^}]*height: 28px/);
  expect(view).not.toMatch(/size=\{(?:8|9|10|11|12|13|14)\}/);
  expect(view).not.toContain("size-6");
});

it("extends readable icon sizing to editor tabs and portalled capture controls", () => {
  const editor = read("NotesEditorChrome.css");
  const capture = read("AiNoteCaptureMenu.css");
  for (const selector of ["notes-editor-action", "notes-open-tab__close"]) {
    expect(editor).toMatch(new RegExp(`\\.${selector}\\s*\\{[^}]*flex: 0 0 28px;[^}]*width: 28px|\\.${selector}\\s*\\{[^}]*flex: 0 0 28px;[^}]*height: 28px`));
  }
  expect(editor).toContain("flex: 0 0 16px");
  expect(capture).toMatch(/\.ai-note-picker-head button\s*\{[^}]*width: 28px;[^}]*height: 28px;[^}]*padding: 0/);
  expect(capture).toContain(".ai-note-picker-head button:focus-visible");
  expect(read("AiNoteCaptureMenu.tsx")).not.toMatch(/size=\{(?:11|12)\}/);
});
