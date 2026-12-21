import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./App.css", import.meta.url), "utf8");
const historyCss = readFileSync(new URL("./TerminalHistory.css", import.meta.url), "utf8");
function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start) + 1);
}

it("shares the flat Precision search design without blurred focus glows", () => {
  expect(rule(".term-hist")).toContain("width: min(590px, calc(100vw - 24px))");
  expect(rule(".term-hist")).toContain("--hist-surface: var(--bg)");
  expect(rule(".term-hist")).not.toContain("backdrop-filter");
  expect(rule(".term-hist-input-wrap")).toContain("height: 51px");
  for (const selector of [".term-hist-input-wrap:focus-within", ".command-capsule:focus-within"]) {
    expect(rule(selector)).toContain("var(--chrome-accent)");
    expect(rule(selector)).toContain("box-shadow: none");
  }
  expect(rule(".term-hist-item.active")).toContain("border-left-color: var(--chrome-accent)");
});

it("keeps terminal fonts confined to commands and supports short windows", () => {
  expect(rule(".term-hist")).toContain("font-family: var(--font-sans)");
  expect(rule(".term-hist-item")).toContain("font-family: var(--history-command-font, var(--font-mono))");
  expect(historyCss).toContain("box-sizing: border-box");
  expect(historyCss).toContain("max-height: calc(100dvh - 24px)");
  expect(historyCss).toContain("overflow-y: auto");
  expect(historyCss).toContain(".term-hist :is(button, select, summary):focus-visible");
  expect(historyCss).toContain("box-shadow: none !important");
  expect(historyCss).toContain("prefers-reduced-motion: reduce");
});

it("uses matching surface/backdrop entry and exit, without a layout transition", () => {
  expect(historyCss).toContain('.term-hist[data-state="open"] { animation: husk-surface-in var(--motion-normal)');
  expect(historyCss).toContain('.term-hist[data-state="closed"] { animation: husk-surface-out var(--motion-exit)');
  expect(historyCss).toContain('.term-hist-backdrop[data-state="closed"] { animation: husk-fade-out var(--motion-exit)');
  expect(historyCss).not.toMatch(/transition:\s*(?:all|height|max-height)/);
});
