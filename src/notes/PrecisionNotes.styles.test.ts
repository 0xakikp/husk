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
  // Tree rows take the Files tree's node height in both densities.
  expect(css).toMatch(/\.notes-tree-row\s*\{[^}]*height: var\(--glyph-node, 31px\)/);
  // Every glyph is at least 16px, save the tree's disclosure caret: the Files tree's 12px one.
  expect(view.match(/size=\{(?:8|9|10|11|12|13|14)\}/g)).toEqual(["size={12}"]);
  expect(view).toContain('<span className="notes-tree-caret" aria-hidden="true"><HugeiconsIcon icon={isExpanded ? ArrowDown01Icon : ArrowRight01Icon} size={12} /></span>');
  expect(view).not.toContain("size-6");
});

it("lays the vault out on the Files tree's columns and type, with its icons in the Notes hue", () => {
  const css = read("NotesView.css").replace(/\/\*[\s\S]*?\*\//g, "");
  // The rows' inset and 12px a level, as FileExplorer.tsx indents.
  expect(view).toContain("const indent = { paddingLeft: `calc(var(--glyph-side-row-pad-inline, 6px) + ${depth * 12}px)` };");
  expect(view).not.toMatch(/paddingLeft: 7 \+ depth/);
  expect(css).toMatch(/\.notes-tree-row \{[^}]*gap: 6px;[^}]*font: var\(--glyph-weight-text, 400\) var\(--glyph-type-row, 13px\)\/20px var\(--font-sans\);/);
  expect(css).toMatch(/\.notes-tree-caret \{[^}]*flex: 0 0 12px;[^}]*margin-inline-end: -2px;/);
  // Notes and the vault's folders in sand; other files slate; an AI mark in the Glyph hue.
  expect(css).toContain('.notes-view .notes-entry-icon { flex: none; color: var(--glyph-icon-neutral, var(--muted-foreground)); }');
  expect(css).toContain('.notes-view .notes-entry-icon[data-hue="notes"],\n.notes-view .notes-tree-row .explorer-entry-icon:where([data-entry-icon="folder"], [data-entry-icon="folder-open"]) { color: var(--glyph-hue-notes, var(--muted-foreground)); }');
  expect(css).toContain(".notes-view :is(.notes-ai-action, .notes-search-lens) > svg { color: var(--glyph-hue-glyph, currentColor); }");
  // A content match is a quiet chip, not an accent badge.
  expect(view).toContain('<span className="notes-match-chip">content</span>');
  // Quick rows, results and the footer speak the shared type; nothing fixed in hex.
  expect(css).toMatch(/\.notes-view \.notes-quick-open \{[^}]*padding: var\(--glyph-side-row-pad-block, 6px\) 0 var\(--glyph-side-row-pad-block, 6px\) var\(--glyph-side-row-pad-inline, 6px\);/);
  expect(css).toContain(".notes-row-detail, .notes-row-time { color: var(--glyph-secondary, var(--muted-foreground)); font: var(--glyph-type-meta, 11px)/16px var(--font-sans); }");
  expect(css).toMatch(/\.notes-search-input \{[^}]*font-size: var\(--glyph-type-row, 13px\);/);
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  expect(css).not.toMatch(/uppercase|letter-spacing: \.04em|11\.5px/);
  // Buttons in hints and the footer take their type, not the native control size.
  expect(css).toContain(".notes-search-hint button, .notes-footer button { font: inherit; }");
  // Row actions: the Working Set's trailing size, slate until the pointer, the pin's accent only when pinned.
  expect(css).toMatch(/\.notes-view :is\(\.notes-tree-actions > \.notes-icon-action, \.notes-quick-pin\) \{[^}]*width: var\(--glyph-control-sm, 24px\);[^}]*height: var\(--glyph-control-sm, 24px\);[^}]*color: var\(--glyph-icon-neutral/);
  expect(view).not.toMatch(/notes-icon-action rounded bg-\[var\(--bg-2\)\]|isNotePinned\(node\.path\) && "text-primary/);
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
