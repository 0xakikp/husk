import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
it.each(["context-menu", "dropdown-menu"])("keeps shared %s surfaces compact, neutral, and viewport bounded", (name) => {
  const source = readFileSync(`src/components/ui/${name}.tsx`, "utf8");
  // A floating card on the geometry scale (rounded-xl, 12px) whose 6px inset
  // (p-1.5) keeps the rounded-md rows concentric with it.
  expect(source).toContain("rounded-xl border border-border bg-popover p-1.5");
  expect(source).toMatch(/items-center gap-2 rounded-md /);
  expect(source).toContain("font-sans text-popover-foreground shadow-[var(--elev-2)]");
  expect(source).toContain("focus:bg-muted focus:text-foreground");
  // Menu items sit on the row type of the chrome scale (geometry.css).
  expect(source).toContain("text-[13px] font-normal");
  expect(source).not.toContain("text-[12px] font-normal");
  expect(source).toContain("max-w-[calc(100vw-16px)]");
  expect(source).toContain(`max-h-(--radix-${name}-content-available-height)`);
  expect(source).toContain("overflow-x-hidden overflow-y-auto");
  expect(source).toContain("data-[variant=destructive]:text-destructive");
  expect(source).not.toMatch(/rounded-2xl|focus:bg-accent|zoom-in|zoom-out|ring-foreground/);
});
