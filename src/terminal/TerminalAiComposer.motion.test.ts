import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./TerminalAiComposer.css", import.meta.url), "utf8");
const cleanCss = css.replace(/\/\*[\s\S]*?\*\//g, "");

function rule(selector: string) {
  const start = css.indexOf("\n" + selector + " {");
  expect(start, `Missing selector ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start) + 1);
}

describe("Ask Husk motion", () => {
  it("uses a short shared reveal and keeps transcript insertion stationary", () => {
    expect(rule(".animate-composer-in")).toContain("husk-surface-in var(--motion-normal) var(--motion-ease) both");
    expect(rule(".msg-block")).toContain("husk-fade-in var(--motion-normal) var(--motion-ease) both");
    for (const oldAnimation of ["composer-in", "message-in", "composer-trace-in", "ctx-inspector-in"]) {
      expect(css).not.toContain(`@keyframes ${oldAnimation}`);
    }
    expect(rule(".ctx-inspector")).toContain("animation: husk-surface-in");
    // Shared by docked, full and detached Ask Glyph, so it lives with ResponseDetails.
    const details = readFileSync(new URL("../ai/ResponseDetails.css", import.meta.url), "utf8");
    expect(details.slice(details.indexOf(".ai-reply-trace-details {"), details.indexOf("}", details.indexOf(".ai-reply-trace-details {")))).toContain("animation: husk-surface-in var(--motion-normal) var(--motion-ease) both");
  });

  it("never interpolates the terminal-facing panel dimensions", () => {
    expect(rule(".composer-panel")).not.toMatch(/transition\s*:/);
    expect(rule(".composer-dock-side")).not.toMatch(/transition\s*:/);
    expect(rule(".composer-full")).not.toMatch(/transition\s*:/);
    expect(cleanCss).not.toMatch(/transition:\s*(?:all|max-height)/);
  });

  it("shares interaction timing instead of independently tuned delays", () => {
    const transitions = [...cleanCss.matchAll(/\btransition:\s*([^;]+);/g)].map(([, value]) => value);
    expect(transitions.length).toBeGreaterThan(30);
    for (const transition of transitions) {
      if (transition === "none") continue;
      expect(transition).toMatch(/var\(--motion-(?:fast|normal)\)/);
      expect(transition).toContain("var(--motion-ease)");
      expect(transition).not.toMatch(/\d(?:ms|s)\b/);
    }
  });

  it("preserves the blur preference without introducing blur by default", () => {
    for (const selector of [".composer-panel", ".composer-session-menu", ".composer-workspace-menu", ".composer-panel :is(.model-switcher-menu, .model-switcher-limits)"]) {
      expect(rule(selector)).toContain("backdrop-filter: blur(var(--composer-bg-blur, 0px))");
    }
    expect(cleanCss).not.toMatch(/backdrop-filter:\s*blur\(\d+px\)/);
  });

  it("keeps progress indicators visible and stationary when motion is disabled", () => {
    const indicators = ":is(.composer-loading-dots span, .composer-pulse-dot, .composer-blob, .terminal-pilot-dot)";
    const appPreference = rule(`html[data-motion="off"] ${indicators}`);
    for (const declaration of ["animation: none !important", "opacity: .65", "transform: none"]) {
      expect(appPreference).toContain(declaration);
    }
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    const start = reduced.indexOf(indicators);
    expect(start).toBeGreaterThanOrEqual(0);
    const indicatorRule = reduced.slice(start, reduced.indexOf("}", start));
    expect(indicatorRule).toContain("animation: none !important");
    expect(indicatorRule).toContain("opacity: .65");
  });
});
