import { describe, expect, it, vi } from "vitest";
import { isComposerOpen, registerComposerToggle, reportComposerOpen, subscribeComposerOpen, toggleComposer } from "./bubbleStore";

describe("docked composer visibility", () => {
  it("notifies subscribers only when the reported state changes", () => {
    const seen = vi.fn();
    const stop = subscribeComposerOpen(seen);
    reportComposerOpen(true);
    reportComposerOpen(true);
    expect(isComposerOpen()).toBe(true);
    reportComposerOpen(false);
    expect(seen).toHaveBeenCalledTimes(2);
    stop();
    reportComposerOpen(true);
    expect(seen).toHaveBeenCalledTimes(2);
    reportComposerOpen(false);
  });

  it("leaves toggling to the registered composers", () => {
    const toggle = vi.fn();
    const stop = registerComposerToggle(toggle);
    toggleComposer();
    expect(toggle).toHaveBeenCalledOnce();
    expect(isComposerOpen()).toBe(false);
    stop();
  });
});
