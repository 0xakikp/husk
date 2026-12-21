import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { cn } from "../lib/utils";
import { buttonVariants } from "./ui/button";

it("overrides the base rem-sized SVG rule for compact icon buttons", () => {
  for (const size of ["icon", "icon-xs", "icon-sm", "icon-lg"] as const) {
    const classes = cn(buttonVariants({ size }));
    expect(classes).toContain("[&_svg:not([class*='size-'])]:size-[16px]");
    expect(classes).not.toContain("[&_svg:not([class*='size-'])]:size-4");
    expect(classes).toContain("p-0");
    expect(classes).toContain("box-border");
  }
});

it("keeps shared popover row padding inside its width and exposes keyboard actions", () => {
  const css = readFileSync(new URL("../App.css", import.meta.url), "utf8");
  expect(css).toMatch(/\.husk-popover-item \{\s*box-sizing: border-box/);
  expect(css).toContain(".husk-popover-item:focus-within .husk-popover-delete");
  for (const selector of [".husk-popover-close", ".husk-popover-delete", ".ai-icon", ".rb-run", ".pane-close"]) {
    const rule = css.slice(css.indexOf(`${selector} {`)).split("}")[0];
    expect(rule, selector).toContain("width: 28px");
    expect(rule, selector).toContain("height: 28px");
    expect(rule, selector).toContain("padding: 0");
  }
});

it("keeps text-symbol compact icons as readable as their SVG equivalents", () => {
  const css = readFileSync(new URL("./compact-form.css", import.meta.url), "utf8");
  const rule = css.match(/\.compact-button\.compact-icon-button\s*\{([^}]+)\}/)![1];
  expect(rule).toContain("font-size: 16px");
  expect(rule).toContain("line-height: 1");
});
