import { describe, expect, it } from "vitest";
import { showSidebarState, sidebarVisible, sidebarYields, toggleSidebarState } from "./sidebarYield";

describe("sidebar yield (CORE responsive priority)", () => {
  it("yields only for a visible split in a narrow, non-compact window", () => {
    expect(sidebarYields(true, false, true)).toBe(true);
    expect(sidebarYields(false, false, true)).toBe(false);
    expect(sidebarYields(true, true, true)).toBe(false); // compact uses the overlay
    expect(sidebarYields(true, false, false)).toBe(false);
  });

  it("yields while Settings is active at any width, but never in compact layouts", () => {
    expect(sidebarYields(false, false, false, true)).toBe(true);
    expect(sidebarYields(true, false, false, true)).toBe(true);
    expect(sidebarYields(false, true, false, true)).toBe(false);
    expect(sidebarYields(false, false, false, false)).toBe(false);
  });

  it("restores the previous state on leaving Settings: open returns, closed stays closed", () => {
    const open = { open: true, override: false };
    const closed = { open: false, override: false };
    const inSettings = sidebarYields(false, false, false, true);
    expect(sidebarVisible(open, inSettings)).toBe(false);
    expect(sidebarVisible(open, sidebarYields(false, false, false, false))).toBe(true);
    expect(sidebarVisible(closed, inSettings)).toBe(false);
    expect(sidebarVisible(closed, sidebarYields(false, false, false, false))).toBe(false);
  });

  it("hides an open sidebar while yielding without changing its stored state", () => {
    const open = { open: true, override: false };
    expect(sidebarVisible(open, true)).toBe(false);
    expect(sidebarVisible(open, false)).toBe(true);
  });

  it("lets an explicit request show it during a yield, and hide it again", () => {
    const shown = toggleSidebarState({ open: true, override: false }, true);
    expect(shown).toEqual({ open: true, override: true });
    expect(sidebarVisible(shown, true)).toBe(true);
    expect(toggleSidebarState(shown, true)).toEqual({ open: false, override: false });
    expect(showSidebarState(true)).toEqual({ open: true, override: true });
    expect(toggleSidebarState({ open: true, override: false }, false)).toEqual({ open: false, override: false });
    expect(toggleSidebarState({ open: false, override: false }, false)).toEqual({ open: true, override: false });
  });
});
