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
  expect(css).toContain(".timeline-filter:focus-visible");
  expect(css).toContain("var(--motion-fast)");
  expect(css).not.toMatch(/box-shadow|transform:/);
});

it("uses shared popover elevation and light-specific semantic event ink", () => {
  expect(view).toContain("bg-popover");
  expect(view).toContain("text-popover-foreground");
  expect(view).toContain("shadow-[var(--elev-2)]");
  expect(css).toContain('[data-theme="light"] .timeline-event-success');
  expect(css).toContain('[data-theme="light"] .timeline-event-git');
  expect(row).toContain("text-destructive");
});
