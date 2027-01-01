import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
const view = read("TimelineView.tsx");
const row = read("TimelineEventRow.tsx");
const css = read("TimelineView.css");

it("uses readable sans metadata and monospace command details", () => {
  expect(view).toContain("flex-col font-sans text-[12px]");
  expect(view + row).not.toMatch(/text-\[(?:8|9|10)(?:\.\d+)?px\]/);
  expect(row).toContain("font-mono text-[12px]");
  expect(view + row).not.toMatch(/text-muted-foreground\/\d/);
});

it("keeps filters and recording calm without perpetual animation or selection glow", () => {
  expect(view).not.toMatch(/animate-ping|zoom-in|scale-110|boxShadow|shadow-black|bg-zinc/);
  expect(view).toContain("Recording</span>");
  expect(view).toContain('aria-pressed={filter === f.id}');
  expect(view).toContain('className="timeline-filter"');
  expect(css).toContain('.timeline-filter[aria-pressed="true"]');
  // Focus is the one shared ring (glyph.css), never a thinner restated one.
  expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/:focus-visible[^{]*\{[^}]*outline/);
  expect(css).toContain("var(--motion-fast)");
  expect(css).not.toMatch(/box-shadow|transform:/);
});

it("draws events as the shared sidebar rows, with filters as the search chips and the shared search field", () => {
  expect(css).toContain(".timeline-event-toggle { gap: 6px; padding: var(--glyph-side-row-pad-block, 6px) var(--glyph-side-row-pad-inline, 6px); }");
  expect(css).toContain("font: var(--glyph-weight-text, 400) var(--glyph-type-row, 13px)/20px var(--font-sans);");
  expect(css).toMatch(/\.timeline-event-time \{[^}]*font: var\(--glyph-type-meta, 11px\)\/16px var\(--font-sans\);[^}]*tabular-nums/);
  expect(css).toMatch(/\.timeline-filter \{[^}]*min-height: 24px;[^}]*border: 0;[^}]*font: var\(--glyph-weight-medium, 500\) var\(--glyph-type-small, 12px\)\/1\.2 var\(--font-sans\);/);
  expect(css).toContain('.timeline-filter[aria-pressed="true"] { background: var(--glyph-search-selected, var(--hover)); color: var(--text-strong, var(--foreground)); }');
  expect(view).toContain('<div className="glyph-search timeline-search">');
  expect(view).toContain('className="glyph-search-input" />');
  expect(view).not.toContain("focus:outline-none");
  // The selection bar's buttons take its type, not the native control size.
  expect(view).toContain('<div className="timeline-selection ');
  expect(css).toContain(".timeline-selection button { font: inherit; }");
  // The footer's words start on the sidebars' content edge.
  expect(css).toContain(".timeline-footer { padding: 8px calc(var(--glyph-space-2, 8px) + var(--glyph-side-row-pad-inline, 6px));");
  // Actions are quiet outlined buttons, not accent-tinted ones.
  expect(css).toMatch(/\.timeline-action \{[^}]*border: 1px solid var\(--glyph-edge, var\(--border\)\);[^}]*background: transparent;/);
  expect(css).not.toMatch(/--primary: var\(--destructive\)|color-mix\(in srgb, var\(--primary\) 7%/);
});

it("uses shared popover elevation, and marks outcomes in the status colours beside their shape", () => {
  expect(view).toContain("bg-popover");
  expect(view).toContain("text-popover-foreground");
  expect(view).toContain("shadow-[var(--elev-2)]");
  // Timeline is slate (glyph.css, semantic colour); outcomes take a status
  // colour, and each keeps its mark: ✓ or ✕. Appearance tokens, so
  // Light and the dark appearances need no fixed inks of their own.
  expect(row).toContain('command: { glyph: "✓", tone: "success" }');
  expect(row).toContain('command_failed: { glyph: "✕", tone: "danger" }');
  expect(css).toMatch(/\.timeline-event-mark \{[^}]*flex: 0 0 12px;[^}]*color: var\(--glyph-icon-neutral, var\(--muted-foreground\)\);/);
  expect(css).toContain('.timeline-event-mark[data-tone="success"] { color: var(--glyph-status-success, var(--status-success)); }');
  expect(css).toContain('.timeline-event-mark[data-tone="danger"] { color: var(--glyph-status-danger, var(--destructive)); }');
  // Ask Glyph's mark in mint and Git's in lavender: the quiet mix at rest,
  // the full hue on the row's hover, focus or while open.
  expect(row).toContain('ai: { glyph: "✦", hue: "glyph" }');
  expect(row).toContain('git: { glyph: "⌥", hue: "scm" }');
  expect(row).toContain("data-tone={tone} data-hue={hue}");
  expect(css).toContain('.timeline-event-mark[data-hue="glyph"] { --mark-hue: var(--glyph-hue-glyph); }');
  expect(css).toContain('.timeline-event-mark[data-hue="scm"] { --mark-hue: var(--glyph-hue-scm); }');
  expect(css).toMatch(/\.timeline-event-mark\[data-hue\] \{ color: color-mix\(in srgb, var\(--mark-hue\) var\(--glyph-hue-quiet, 62%\), var\(--glyph-icon-neutral, var\(--muted-foreground\)\)\);/);
  expect(css).toContain('.timeline-event-toggle:is(:hover, :focus-visible, [aria-expanded="true"]) .timeline-event-mark[data-hue] { color: var(--mark-hue); }');
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  expect(row).not.toMatch(/text-primary/);
  expect(view).not.toMatch(/red-400/);
  expect(row).toContain("text-destructive");
});
