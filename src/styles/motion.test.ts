// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyMotionPreference, crossFade, motionEnabled, REDUCED_MOTION_QUERY } from "./motion";

let reduced = false;
beforeEach(() => {
  reduced = false;
  delete document.documentElement.dataset.motion;
  vi.spyOn(window, "matchMedia").mockImplementation((media) => ({
    media,
    get matches() { return reduced; },
  }) as MediaQueryList);
});
afterEach(() => { delete document.documentElement.dataset.motion; });

describe("motion policy", () => {
  it("uses the app preference without changing any persisted settings", () => {
    const stored = localStorage.getItem("husk.preferences");
    applyMotionPreference(false);
    expect(document.documentElement.dataset.motion).toBe("off");
    expect(motionEnabled()).toBe(false);
    applyMotionPreference(true);
    expect(document.documentElement.dataset.motion).toBe("on");
    expect(motionEnabled()).toBe(true);
    expect(localStorage.getItem("husk.preferences")).toBe(stored);
  });

  it("checks live OS preferences even before the root policy has reconciled", () => {
    document.documentElement.dataset.motion = "on";
    reduced = true;
    expect(motionEnabled()).toBe(false);
    expect(window.matchMedia).toHaveBeenCalledWith(REDUCED_MOTION_QUERY);
    applyMotionPreference(true);
    expect(document.documentElement.dataset.motion).toBe("off");
    reduced = false;
    applyMotionPreference(true);
    expect(motionEnabled()).toBe(true);
  });

  it("keeps user-disabled motion off after the OS override is removed", () => {
    reduced = true;
    applyMotionPreference(false);
    reduced = false;
    applyMotionPreference(false);
    expect(motionEnabled()).toBe(false);
  });

  it("uses the target document rather than another window's root", () => {
    const detached = document.implementation.createHTMLDocument();
    applyMotionPreference(false, detached);
    expect(motionEnabled(detached)).toBe(false);
    expect(document.documentElement.dataset.motion).toBeUndefined();
    applyMotionPreference(true, detached);
    expect(motionEnabled(detached)).toBe(true);
  });

  it("gracefully supports a host without matchMedia", () => {
    Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: undefined });
    applyMotionPreference(true);
    expect(motionEnabled()).toBe(true);
  });
});

describe("shared motion stylesheet", () => {
  const css = readFileSync("src/styles/motion.css", "utf8");

  it("defines consistent surface timing without scaling or animating layout", () => {
    // Interaction timings sit in the 120–220ms band (glyph.css --glyph-press/change/panel).
    expect(css).toContain("--motion-fast: 120ms");
    expect(css).toContain("--motion-normal: 160ms");
    expect(css).toContain("--motion-exit: 120ms");
    expect(css).toContain("--motion-distance: 4px");
    for (const name of ["husk-surface-in", "husk-surface-out", "husk-fade-in", "husk-fade-out"]) {
      expect(css).toContain(`@keyframes ${name}`);
    }
    expect(css).not.toMatch(/\bscale\(|(?:height|width|padding|margin):/);
  });

  it("covers portals, pseudo-elements, delayed and repeating animation for both overrides", () => {
    expect(css).toContain('html[data-motion="off"] *');
    expect(css).toContain('html[data-motion="off"] *)::before');
    expect(css).toContain('html[data-motion="off"] *)::after');
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain(":root *::before, :root *::after");
    for (const rule of [
      "animation-duration: 0.01ms !important", "animation-delay: 0ms !important",
      "animation-iteration-count: 1 !important", "transition-duration: 0ms !important",
      "transition-delay: 0ms !important", "scroll-behavior: auto !important",
    ]) expect(css.split(rule)).toHaveLength(3);
    expect(css).not.toContain("animation: none");
  });
});

describe("cross-fade for Maximize and Restore", () => {
  it("fades only where the engine can and motion is on, and always applies the change", () => {
    const start = vi.fn((update: () => void) => update());
    const doc = Object.assign(document, { startViewTransition: start });
    const update = vi.fn();
    crossFade(update, doc);
    expect(start).toHaveBeenCalledOnce(); expect(update).toHaveBeenCalledOnce();
    reduced = true;
    crossFade(update, doc);
    expect(start).toHaveBeenCalledOnce(); expect(update).toHaveBeenCalledTimes(2);
    reduced = false; applyMotionPreference(false);
    crossFade(update, doc);
    expect(start).toHaveBeenCalledOnce(); expect(update).toHaveBeenCalledTimes(3);
    delete (document as { startViewTransition?: unknown }).startViewTransition;
    applyMotionPreference(true);
    crossFade(update);
    expect(update).toHaveBeenCalledTimes(4);
  });
});
