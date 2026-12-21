import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
it.each(["context-menu", "dropdown-menu"])("keeps shared %s surfaces compact, neutral, and viewport bounded", (name) => {
  const source = readFileSync(`src/components/ui/${name}.tsx`, "utf8");
  expect(source).toContain("rounded-md border border-border bg-popover");
  expect(source).toContain("font-sans text-popover-foreground shadow-[var(--elev-2)]");
  expect(source).toContain("focus:bg-muted focus:text-foreground");
  expect(source).toContain("text-[12px] font-normal");
  expect(source).toContain("max-w-[calc(100vw-16px)]");
  expect(source).toContain(`max-h-(--radix-${name}-content-available-height)`);
  expect(source).toContain("overflow-x-hidden overflow-y-auto");
  expect(source).toContain("data-[variant=destructive]:text-destructive");
  expect(source).not.toMatch(/rounded-2xl|focus:bg-accent|zoom-in|zoom-out|ring-foreground/);
});
