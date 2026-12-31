import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./TerminalAiComposer.css", import.meta.url), "utf8");
function rule(selector: string) {
  const start = css.indexOf(`\n${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start) + 1);
}

it("bounds suggestions by both available panel space and viewport height", () => {
  const menu = rule(".composer-slash-palette");
  expect(menu).toContain("max-height: min(var(--composer-slash-max-height, 280px), 40dvh)");
  expect(menu).toContain("overflow-y: auto");
  expect(menu).toContain("overscroll-behavior: contain");
  expect(menu).toContain("box-sizing: border-box");
});

it("keeps the latest-response recovery button out of transcript layout", () => {
  const button = rule(".composer-latest-response");
  expect(button).toContain("position: absolute");
  expect(button).toContain("bottom: calc(100% + 8px)");
  expect(button).toContain("max-width: calc(100% - 16px)");
  expect(button).not.toContain("animation:");
});

it("adapts full-chat controls to the actual pane without shrinking the chosen reading font", () => {
  expect(rule(".composer-full")).toContain("container: full-chat / inline-size");
  const responsive = css.slice(css.indexOf("@container full-chat"), css.indexOf("/* ── Agent accent"));
  // The switcher stays its menus' containing block: ModelSwitcher measures
  // their shift from it, so a static switcher would push them off the pane.
  expect(responsive).toContain(".composer-full .model-switcher { flex: 1; }");
  expect(responsive).not.toMatch(/\.model-switcher \{[^}]*position: static/);
  expect(responsive).toContain(".composer-full .model-switcher-limits { width: min(320px, calc(100cqw - 32px)); min-width: 0;");
  expect(responsive).toContain(".composer-full .composer-workspace-scope-wrap { position: static;");
  expect(responsive).not.toMatch(/\.composer-dock|\.msg-block-body|\.composer-textarea/);
});

it("puts the model menus on the opaque popover surface, like the other composer menus", () => {
  const block = css.slice(css.indexOf("/* These surfaces live inside a single-line status row"));
  expect(block.slice(0, block.indexOf("}"))).toContain("background: var(--popover, var(--bg-elev));");
});
